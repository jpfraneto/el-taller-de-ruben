// Reading and writing video on the device, with WebCodecs through Mediabunny: what the file is (probe), what it
// sounds like (listen: 16 kHz mono for the volume and Whisper), and the edit itself (render: EDL → MP4).
// Streaming everywhere: frames are decoded one at a time into a small pool of canvases, drawn, encoded and let go.
import {
  ALL_FORMATS, AudioSample, AudioSampleSink, AudioSampleSource, BlobSource, BufferTarget, CanvasSink, CanvasSource, Input,
  Mp4OutputFormat, Output, Quality, canEncodeAudio, canEncodeVideo, type InputAudioTrack, type InputVideoTrack,
} from "mediabunny";
import { captionsOnOutput, timeline, validateEdl, type EditDecisionList } from "./edl";
import { compose, drawComposition } from "./framing";
import { CaptionPainter, captionLayout } from "./captions";
import { Resampler } from "./resample";

export class Cancelled extends Error { constructor() { super("cancelado"); this.name = "Cancelled"; } }

/** Errors the UI turns into plain words (never shown raw). */
export class MediaProblem extends Error {
  constructor(public code: "formato" | "sin-video" | "codec-video" | "codec-audio" | "exportar" | "memoria", message: string) { super(message); this.name = "MediaProblem"; }
}

export type Progress = (done: number, total: number) => void;

export interface ProbeResult {
  duration: number;
  mime: string;
  video: { codec: string | null; width: number; height: number; rotation: number; canDecode: boolean } | null;
  audio: { codec: string | null; sampleRate: number; channels: number; canDecode: boolean } | null;
}

const open = (file: Blob) => new Input({ source: new BlobSource(file), formats: ALL_FORMATS });

export async function probe(file: Blob): Promise<ProbeResult> {
  const input = open(file);
  try {
    if (!(await input.canRead())) throw new MediaProblem("formato", "no es un video que se pueda leer");
    const [vt, at] = [await input.getPrimaryVideoTrack(), await input.getPrimaryAudioTrack()];
    const duration = await input.computeDuration();
    return {
      duration,
      mime: await input.getMimeType().catch(() => ""),
      video: vt ? { codec: await vt.getCodec(), width: await vt.getDisplayWidth(), height: await vt.getDisplayHeight(), rotation: await vt.getRotation(), canDecode: await vt.canDecode() } : null,
      audio: at ? { codec: await at.getCodec(), sampleRate: await at.getSampleRate(), channels: await at.getNumberOfChannels(), canDecode: await at.canDecode() } : null,
    };
  } finally {
    input.dispose();
  }
}

/** The audio as 16 kHz mono, from `start` to `end` (source seconds); index 0 is `start`. */
export async function listen(file: Blob, start: number, end: number, onProgress: Progress, signal: AbortSignal): Promise<Float32Array> {
  const input = open(file);
  try {
    const at = await input.getPrimaryAudioTrack();
    if (!at) return new Float32Array(Math.round((end - start) * 16000));
    if (!(await at.canDecode())) throw new MediaProblem("codec-audio", "este navegador no sabe leer el audio de este video");
    const r = new Resampler(await at.getSampleRate(), 16000);
    const sink = new AudioSampleSink(at);
    for await (const s of sink.samples(start, end)) {
      try {
        if (signal.aborted) throw new Cancelled();
        const from = Math.max(0, Math.round((start - s.timestamp) * s.sampleRate));
        const until = Math.min(s.numberOfFrames, Math.round((end - s.timestamp) * s.sampleRate));
        if (until <= from) continue;
        r.padTo(Math.round((s.timestamp + from / s.sampleRate - start) * 16000));
        r.push(planes(s, from, until - from));
        onProgress(Math.min(end, s.timestamp + s.duration) - start, end - start);
      } finally {
        s.close();
      }
    }
    r.padTo(Math.round((end - start) * 16000));
    return r.finish();
  } finally {
    input.dispose();
  }
}

function planes(s: AudioSample, frameOffset: number, frameCount: number, maxChannels = 8): Float32Array[] {
  const out: Float32Array[] = [];
  for (let c = 0; c < Math.min(s.numberOfChannels, maxChannels); c++) {
    const p = new Float32Array(frameCount);
    s.copyTo(p, { planeIndex: c, format: "f32-planar", frameOffset, frameCount });
    out.push(p);
  }
  return out;
}

/** Audio decoded elsewhere (Web Audio on the main thread), for browsers without WebCodecs' AudioDecoder (Safari < 26). */
export interface DecodedAudio { sampleRate: number; planes: Float32Array[] }

export interface RenderOptions {
  /** h264 bitrate, bits/s; default by size */
  bitrate?: number;
  decodedAudio?: DecodedAudio;
  onProgress: Progress;
  signal: AbortSignal;
}

export interface RenderResult {
  data: ArrayBuffer;
  width: number;
  height: number;
  duration: number;
  frames: number;
  /** what actually encoded (for the benchmark and the compatibility matrix) */
  audioEncoder: "webcodecs" | "wasm" | "none";
  ms: number;
}

// H.264 High Profile at the level each size needs (what phone hardware encoders do), with an explicit bitrate:
// Safari's encoder refuses quantizer (CRF-like) mode and very high levels.
const SIZES = [
  { width: 1080, height: 1920, bitrate: 6e6, codec: "avc1.640028" },
  { width: 720, height: 1280, bitrate: 3.5e6, codec: "avc1.64001f" },
];
const sizeFor = (width: number) => SIZES.find((x) => x.width === width) ?? { width, height: Math.round(width * 16 / 9), bitrate: 6e6, codec: "avc1.640028" };

/** Which output size this device can encode: 1080×1920, or 720×1280 when it can't. */
export async function pickOutputSize(): Promise<{ width: number; height: number } | null> {
  for (const s of SIZES) {
    if (await canEncodeVideo("avc", { width: s.width, height: s.height, bitrate: s.bitrate, fullCodecString: s.codec })) return { width: s.width, height: s.height };
  }
  return null;
}

let wasmAac = false;
async function ensureAac(sampleRate: number, numberOfChannels: number): Promise<"webcodecs" | "wasm"> {
  if (await canEncodeAudio("aac", { sampleRate, numberOfChannels, bitrate: 128e3 })) return "webcodecs";
  if (!wasmAac) {
    const { registerAacEncoder } = await import("@mediabunny/aac-encoder");
    registerAacEncoder();
    wasmAac = true;
  }
  return "wasm";
}

export async function render(file: Blob, edlIn: EditDecisionList, opts: RenderOptions): Promise<RenderResult> {
  const t0 = performance.now();
  const edl = validateEdl(edlIn);
  const { width: outW, height: outH, fps } = edl.output;
  const size = sizeFor(outW);
  const bitrate = opts.bitrate ?? size.bitrate;
  if (!(await canEncodeVideo("avc", { width: outW, height: outH, bitrate, fullCodecString: size.codec }))) throw new MediaProblem("exportar", `este teléfono no puede guardar video de ${outW}×${outH}`);
  const input = open(file);
  let output: Output | null = null;
  try {
    const vt = await input.getPrimaryVideoTrack();
    if (!vt) throw new MediaProblem("sin-video", "el archivo no tiene video");
    if (!(await vt.canDecode())) throw new MediaProblem("codec-video", "este navegador no sabe leer este video");
    const at = await input.getPrimaryAudioTrack();
    const decoded = opts.decodedAudio && opts.decodedAudio.planes.length ? opts.decodedAudio : null;
    const audioOk = !!decoded || (!!at && (await at.canDecode()));
    const srcW = await vt.getDisplayWidth(), srcH = await vt.getDisplayHeight();

    // Decode straight to the size we need (a 4K frame never sits in memory at 4K): the part we show must reach the
    // output's resolution, and no more.
    const full = compose(srcW, srcH, outW, outH, edl.framing);
    const need = Math.min(1, Math.max(full.dst.w / full.src.w, full.dst.h / full.src.h) * 1.05);
    const decW = Math.max(2, Math.round((srcW * need) / 2) * 2), decH = Math.max(2, Math.round((srcH * need) / 2) * 2);
    const comp = compose(decW, decH, outW, outH, edl.framing);
    const sink = new CanvasSink(vt, { width: decW, height: decH, fit: "fill", poolSize: 2 });

    const canvas = new OffscreenCanvas(outW, outH);
    const ctx = canvas.getContext("2d", { alpha: false })!;
    const tinyCanvas = new OffscreenCanvas(36, 64);
    const tiny = { canvas: tinyCanvas, ctx: tinyCanvas.getContext("2d")! };
    const captions = edl.style.captions ? captionsOnOutput(edl) : [];
    const painter = new CaptionPainter(captionLayout(outW, outH));

    const target = new BufferTarget();
    output = new Output({ format: new Mp4OutputFormat({ fastStart: "in-memory" }), target });
    const video = new CanvasSource(canvas, { codec: "avc", fullCodecString: size.codec, quality: new Quality({ bitrate }), keyFrameInterval: 2, hardwareAcceleration: "prefer-hardware", latencyMode: "quality" });
    output.addVideoTrack(video);
    let audio: AudioSampleSource | null = null;
    let audioEncoder: RenderResult["audioEncoder"] = "none";
    let sr = 48000, ch = 1;
    if (audioOk) {
      sr = decoded ? decoded.sampleRate : await at!.getSampleRate();
      ch = Math.min(2, decoded ? decoded.planes.length : await at!.getNumberOfChannels());
      audioEncoder = await ensureAac(sr, ch);
      audio = new AudioSampleSource({ codec: "aac", quality: new Quality({ bitrate: ch > 1 ? 160e3 : 128e3 }) });
      output.addAudioTrack(audio);
    }
    await output.start();

    const segs = timeline(edl);
    const totalFrames = segs.reduce((s, x) => s + x.frames, 0);
    const firstTs = await vt.getFirstTimestamp();
    let done = 0;
    let haveFrame = false;
    const gain = Math.pow(10, edl.audio.gainDb / 20);
    let audioPos = 0; // output samples written

    for (const seg of segs) {
      // ── video: one output frame every 1/fps, showing the source frame on screen at that moment
      const times: number[] = [];
      for (let k = 0; k < seg.frames; k++) times.push(Math.max(firstTs, seg.sourceStart + k / fps) + 1e-4);
      let k = 0;
      for await (const wc of sink.canvasesAtTimestamps(times)) {
        if (opts.signal.aborted) throw new Cancelled();
        if (wc) { drawComposition(ctx, wc.canvas, comp, outW, outH, tiny); haveFrame = true; }
        else if (!haveFrame) { ctx.fillStyle = "#000"; ctx.fillRect(0, 0, outW, outH); }
        const tOut = (seg.frameStart + k) / fps;
        if (captions.length) painter.draw(ctx, captions, tOut);
        await video.add(tOut, 1 / fps);
        k++;
        opts.onProgress(++done, totalFrames);
      }
      while (k < seg.frames) { // the source ran out early: hold the last picture
        await video.add((seg.frameStart + k) / fps, 1 / fps);
        k++;
        opts.onProgress(++done, totalFrames);
      }

      // ── audio: exactly frames/fps seconds of it, faded in and out at the cut
      if (audio) {
        const want = Math.round(((seg.frameStart + seg.frames) / fps) * sr) - audioPos;
        const startT = seg.sourceStart, endT = seg.sourceStart + want / sr;
        const buf = Array.from({ length: ch }, () => new Float32Array(want));
        if (decoded) {
          const from = Math.round(startT * sr);
          for (let c = 0; c < ch; c++) {
            const src = decoded.planes[c];
            buf[c].set(src.subarray(Math.max(0, from), Math.max(0, Math.min(src.length, from + want))));
          }
        } else for await (const s of new AudioSampleSink(at!).samples(startT, endT)) {
          try {
            if (opts.signal.aborted) throw new Cancelled();
            const from = Math.max(0, Math.round((startT - s.timestamp) * s.sampleRate));
            const until = Math.min(s.numberOfFrames, Math.round((endT - s.timestamp) * s.sampleRate));
            if (until <= from) continue;
            const at0 = Math.round((s.timestamp + from / s.sampleRate - startT) * sr);
            const ps = planes(s, from, until - from, ch);
            for (let c = 0; c < ch; c++) {
              const src = ps[Math.min(c, ps.length - 1)], dst = buf[c];
              for (let i = 0; i < src.length && at0 + i < want; i++) if (at0 + i >= 0) dst[at0 + i] = src[i];
            }
          } finally {
            s.close();
          }
        }
        const fade = Math.min(Math.round((edl.audio.fadeMs / 1000) * sr), want >> 2);
        for (const p of buf) {
          for (let i = 0; i < want; i++) {
            let v = p[i] * gain;
            if (i < fade) v *= i / fade;
            else if (i >= want - fade) v *= (want - 1 - i) / fade;
            p[i] = v > 0.98 ? 0.98 + Math.tanh((v - 0.98) * 20) / 50 : v < -0.98 ? -0.98 + Math.tanh((v + 0.98) * 20) / 50 : v;
          }
        }
        const planar = new Float32Array(want * ch);
        buf.forEach((p, c) => planar.set(p, c * want));
        const sample = new AudioSample({ data: planar, format: "f32-planar", numberOfChannels: ch, sampleRate: sr, timestamp: audioPos / sr });
        try { await audio.add(sample); } finally { sample.close(); }
        audioPos += want;
      }
    }

    await output.finalize();
    const data = target.buffer;
    if (!data) throw new MediaProblem("exportar", "no salió nada al guardar");
    return { data, width: outW, height: outH, duration: totalFrames / fps, frames: totalFrames, audioEncoder, ms: performance.now() - t0 };
  } catch (e) {
    if (output && output.state !== "finalized" && output.state !== "canceled") await output.cancel().catch(() => {});
    if (e instanceof RangeError || (e as Error)?.name === "QuotaExceededError") throw new MediaProblem("memoria", "se acabó la memoria");
    throw e;
  } finally {
    input.dispose();
  }
}

export type { InputAudioTrack, InputVideoTrack };

/**
 * Where the subject probably is (0..1 of the displayed frame): where the picture moves (a face talking, hands),
 * weighted toward the middle. A dozen tiny frames, no model, a fraction of a second. Used to place the 9:16 window.
 */
export async function findSubject(file: Blob, end: number, signal: AbortSignal): Promise<{ x: number; y: number; confidence: number } | null> {
  const input = open(file);
  try {
    const vt = await input.getPrimaryVideoTrack();
    if (!vt || !(await vt.canDecode())) return null;
    const w = 128, h = Math.max(2, Math.round((128 * (await vt.getDisplayHeight())) / (await vt.getDisplayWidth())));
    const sink = new CanvasSink(vt, { width: w, height: h, fit: "fill", poolSize: 1 });
    const first = await vt.getFirstTimestamp();
    const n = 12, times: number[] = [];
    for (let i = 0; i < n; i++) times.push(first + ((i + 0.5) / n) * Math.max(0.5, end - first));
    // pairs a fifth of a second apart: enough for a face or hands to move, too little for a cut
    const pairs = times.flatMap((t) => [t, t + 0.2]);
    const motion = new Float32Array(w * h);
    let prev: Uint8ClampedArray | null = null, k = 0;
    for await (const wc of sink.canvasesAtTimestamps(pairs)) {
      if (signal.aborted) throw new Cancelled();
      if (!wc) { prev = null; k++; continue; }
      const ctx = (wc.canvas as OffscreenCanvas).getContext("2d") as OffscreenCanvasRenderingContext2D;
      const px = ctx.getImageData(0, 0, w, h).data;
      if (k % 2 === 1 && prev) for (let i = 0; i < w * h; i++) motion[i] += Math.abs(px[i * 4] - prev[i * 4]) + Math.abs(px[i * 4 + 1] - prev[i * 4 + 1]);
      prev = k % 2 === 0 ? new Uint8ClampedArray(px) : null;
      k++;
    }
    let sx = 0, sy = 0, s = 0, total = 0, peak = 0;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const m = motion[y * w + x] > 12 * n * 0.1 ? motion[y * w + x] : 0; // below that it's compression noise
      total += m;
      if (m > peak) peak = m;
      const prior = Math.exp(-(((x / w - 0.5) ** 2) / 0.08 + ((y / h - 0.45) ** 2) / 0.12));
      const v = m * prior;
      sx += v * (x + 0.5); sy += v * (y + 0.5); s += v;
    }
    if (s <= 0 || peak < 30) return null; // nothing moves: no opinion
    return { x: sx / s / w, y: sy / s / h, confidence: Math.min(1, total / (w * h * n) / 4) };
  } finally {
    input.dispose();
  }
}
