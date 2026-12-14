// Spanish speech → words with their times, on the device (Whisper through Transformers.js / ONNX Runtime Web).
// Nothing here can reach the network except the model download through our own origin (see models.ts and the CSP).
import "../guard";
import { env, pipeline, type AutomaticSpeechRecognitionPipeline } from "@huggingface/transformers";
import { serve } from "../rpc";
import { MODELS, type SpeechModel } from "../models";
import type { EdlWord } from "../edl";

let asr: AutomaticSpeechRecognitionPipeline | null = null;
let loaded = "";
let device: "webgpu" | "wasm" = "wasm";

function configure(base: string) {
  env.allowLocalModels = false;
  env.allowRemoteModels = true;
  env.useBrowserCache = true;
  env.remoteHost = new URL("modelos/", base).href;
  env.remotePathTemplate = "{model}/resolve/{revision}/";
  const onnx = env.backends.onnx as any;
  // ONNX Runtime's wasm comes from our origin too (and, once cached, works offline)
  const suffix = device === "webgpu" ? ".asyncify" : "";
  onnx.wasm.wasmPaths = { mjs: new URL(`ort/ort-wasm-simd-threaded${suffix}.mjs`, base).href, wasm: new URL(`ort/ort-wasm-simd-threaded${suffix}.wasm`, base).href };
  onnx.wasm.numThreads = self.crossOriginIsolated ? Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 4) - 1)) : 1;
}

async function load(key: SpeechModel["key"], base: string, want: "webgpu" | "wasm", progress: (s: string, d: number, t: number) => void) {
  const m = MODELS[key];
  if (asr && loaded === key + want) return;
  if (asr) { await asr.dispose(); asr = null; }
  device = want;
  configure(base);
  const files: Record<string, { loaded: number; total: number }> = {};
  asr = (await pipeline("automatic-speech-recognition", m.id, {
    // "main" on purpose: the server (puerta/src/editar.js) pins it to m.revision, for every file
    device,
    dtype: { encoder_model: device === "webgpu" ? "fp32" : "q8", decoder_model_merged: "q8" } as any,
    progress_callback: (p: any) => {
      if (p.status === "progress" && p.file) {
        files[p.file] = { loaded: p.loaded ?? 0, total: p.total ?? 0 };
        const v = Object.values(files);
        progress("download", v.reduce((s, f) => s + f.loaded, 0), Math.max(m.bytes, v.reduce((s, f) => s + f.total, 0)));
      }
    },
  })) as AutomaticSpeechRecognitionPipeline;
  loaded = key + want;
}

// what Whisper says over nothing (credits it learned from subtitled videos)
const HALLUCINATIONS = [/subt[ií]tulos (realizados )?por/i, /amara\.org/i, /suscr[ií]bete/i, /gracias por ver/i];

function clean(words: EdlWord[]): EdlWord[] {
  const text = words.map((w) => w.text).join("");
  if (HALLUCINATIONS.some((r) => r.test(text))) {
    // drop just the offending sentence
    const out: EdlWord[] = [];
    let sentence: EdlWord[] = [];
    for (const w of words) {
      sentence.push(w);
      if (/[.!?]$/.test(w.text.trim())) { if (!HALLUCINATIONS.some((r) => r.test(sentence.map((x) => x.text).join("")))) out.push(...sentence); sentence = []; }
    }
    if (!HALLUCINATIONS.some((r) => r.test(sentence.map((x) => x.text).join("")))) out.push(...sentence);
    words = out;
  }
  // a loop ("y y y y y", the same phrase over and over) is cut after the second repetition
  const out: EdlWord[] = [];
  for (const w of words) {
    const n = out.length;
    if (n >= 2 && out[n - 1].text.trim() === w.text.trim() && out[n - 2].text.trim() === w.text.trim()) continue;
    out.push(w);
  }
  return out;
}

serve({
  load: async ({ model, base, device: want }: { model: SpeechModel["key"]; base: string; device: "webgpu" | "wasm" }, { progress }) => {
    await load(model, base, want, progress);
    return { device };
  },
  transcribe: async ({ pcm, windows }: { pcm: Float32Array; windows: [number, number][] }, { progress, signal }) => {
    if (!asr) throw Object.assign(new Error("modelo sin cargar"), { code: "modelo" });
    const words: EdlWord[] = [];
    const total = windows.reduce((s, [a, b]) => s + (b - a), 0);
    let done = 0;
    progress("transcribe", 0, total);
    for (const [a, b] of windows) {
      if (signal.aborted) throw Object.assign(new Error("cancelado"), { name: "Cancelled" });
      const piece = pcm.subarray(Math.floor(a * 16000), Math.ceil(b * 16000));
      const r: any = await asr(piece, { language: "spanish", task: "transcribe", return_timestamps: "word", chunk_length_s: 30 } as any);
      const chunk: EdlWord[] = [];
      for (const c of r.chunks ?? []) {
        const [s, e] = c.timestamp ?? [];
        if (typeof s !== "number") continue;
        const end = typeof e === "number" ? e : s + 0.3;
        chunk.push({ text: c.text, start: +(a + s).toFixed(3), end: +(a + Math.max(end, s + 0.02)).toFixed(3) });
      }
      words.push(...clean(chunk).filter((w) => w.start < b + 0.5));
      done += b - a;
      progress("transcribe", done, total);
    }
    return { words, device };
  },
});
