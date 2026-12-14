// The Edit Decision List: what the edit IS, independent of who decided it (today the local heuristic in decide.ts,
// tomorrow a Rubén agent with the business context) and of what renders it (render.ts, or the live preview).
// Plain JSON, versioned. Every time is in seconds on the SOURCE timeline; the renderer maps it onto the output.

export const EDL_VERSION = 1 as const;

export interface EdlClip {
  /** inclusive start in the source, seconds */
  sourceStart: number;
  /** exclusive end in the source, seconds */
  sourceEnd: number;
}

export interface EdlWord {
  text: string;
  /** source seconds */
  start: number;
  end: number;
}

export interface EdlCaption {
  /** source seconds */
  start: number;
  end: number;
  text: string;
  /** present when the transcription gave per-word times: the renderer highlights the word being said */
  words?: EdlWord[];
}

export interface EdlFraming {
  /** fill: crop to cover 9:16 · fit: the whole frame, over a blurred copy of itself */
  mode: "fill" | "fit";
  /** where the subject is, 0..1 of the source's displayed width / height (fill uses it to place the crop) */
  centerX: number;
  centerY: number;
  /** extra zoom over the minimum needed, ≥ 1 */
  zoom: number;
}

export interface EdlStyle {
  preset: "ruben";
  /** whether captions are burned in */
  captions: boolean;
}

export interface EdlAudio {
  /** applied to the whole edit (loudness), dB */
  gainDb: number;
  /** fade at every cut, ms (avoids clicks) */
  fadeMs: number;
}

export interface EditDecisionList {
  version: typeof EDL_VERSION;
  aspectRatio: "9:16";
  output: { width: number; height: number; fps: number };
  /** what the decisions were made against; never content */
  source: { duration: number; width: number; height: number };
  clips: EdlClip[];
  captions: EdlCaption[];
  framing: EdlFraming;
  style: EdlStyle;
  audio: EdlAudio;
  /** who decided (e.g. "local-heuristic@1"), for debugging and for comparing providers */
  generator: string;
}

export class EdlError extends Error {}

const num = (v: unknown, name: string, min = -Infinity, max = Infinity): number => {
  if (typeof v !== "number" || !Number.isFinite(v) || v < min || v > max) throw new EdlError(`${name} inválido: ${String(v)}`);
  return v;
};

/** Checks an EDL from any provider (including an untrusted one) before it reaches the renderer. Returns it normalized. */
export function validateEdl(x: unknown): EditDecisionList {
  if (!x || typeof x !== "object") throw new EdlError("EDL vacío");
  const e = x as Record<string, any>;
  if (e.version !== EDL_VERSION) throw new EdlError(`versión de EDL no soportada: ${e.version}`);
  if (e.aspectRatio !== "9:16") throw new EdlError("solo 9:16 por ahora");
  const out = e.output ?? {};
  num(out.width, "output.width", 16, 4096);
  num(out.height, "output.height", 16, 4096);
  num(out.fps, "output.fps", 1, 120);
  if (out.width % 2 || out.height % 2) throw new EdlError("output con medidas impares");
  const src = e.source ?? {};
  num(src.duration, "source.duration", 0.01, 24 * 3600);
  num(src.width, "source.width", 1);
  num(src.height, "source.height", 1);
  if (!Array.isArray(e.clips) || e.clips.length === 0) throw new EdlError("sin clips");
  if (e.clips.length > 2000) throw new EdlError("demasiados clips");
  for (const [i, c] of e.clips.entries()) {
    num(c?.sourceStart, `clips[${i}].sourceStart`, 0, src.duration);
    num(c?.sourceEnd, `clips[${i}].sourceEnd`, 0, src.duration + 0.5);
    if (c.sourceEnd - c.sourceStart < 1 / out.fps) throw new EdlError(`clips[${i}] dura menos de un cuadro`);
  }
  if (!Array.isArray(e.captions)) throw new EdlError("captions debe ser una lista");
  for (const [i, c] of e.captions.entries()) {
    num(c?.start, `captions[${i}].start`);
    num(c?.end, `captions[${i}].end`);
    if (typeof c.text !== "string") throw new EdlError(`captions[${i}].text`);
    if (c.words !== undefined) {
      if (!Array.isArray(c.words)) throw new EdlError(`captions[${i}].words`);
      for (const w of c.words) { num(w?.start, "word.start"); num(w?.end, "word.end"); if (typeof w.text !== "string") throw new EdlError("word.text"); }
    }
  }
  const f = e.framing ?? {};
  if (f.mode !== "fill" && f.mode !== "fit") throw new EdlError("framing.mode");
  num(f.centerX, "framing.centerX", 0, 1);
  num(f.centerY, "framing.centerY", 0, 1);
  num(f.zoom, "framing.zoom", 1, 4);
  if (e.style?.preset !== "ruben") throw new EdlError("style.preset");
  if (typeof e.style.captions !== "boolean") throw new EdlError("style.captions");
  num(e.audio?.gainDb, "audio.gainDb", -30, 30);
  num(e.audio?.fadeMs, "audio.fadeMs", 0, 500);
  if (typeof e.generator !== "string") throw new EdlError("generator");
  return e as EditDecisionList;
}

/** Output length of each clip, snapped to whole frames so audio and video always have exactly the same length. */
export function clipFrames(c: EdlClip, fps: number): number {
  return Math.max(1, Math.round((c.sourceEnd - c.sourceStart) * fps));
}

export interface TimelineSegment extends EdlClip {
  /** output seconds where this clip starts */
  outStart: number;
  /** frames this clip contributes */
  frames: number;
  /** first output frame index */
  frameStart: number;
}

/** The clips laid out on the output timeline (frame-exact). */
export function timeline(edl: Pick<EditDecisionList, "clips" | "output">): TimelineSegment[] {
  const fps = edl.output.fps;
  let frame = 0;
  return edl.clips.map((c) => {
    const frames = clipFrames(c, fps);
    const seg = { ...c, outStart: frame / fps, frames, frameStart: frame };
    frame += frames;
    return seg;
  });
}

export function outputDuration(edl: Pick<EditDecisionList, "clips" | "output">): number {
  const t = timeline(edl);
  const last = t[t.length - 1];
  return last ? (last.frameStart + last.frames) / edl.output.fps : 0;
}

/** Source time → output time, or null if that moment was cut out. */
export function sourceToOutput(segs: TimelineSegment[], t: number, fps: number): number | null {
  for (const s of segs) {
    const end = s.sourceStart + s.frames / fps;
    if (t >= s.sourceStart && t < end) return s.outStart + (t - s.sourceStart);
  }
  return null;
}

/** Output time → source time (for the preview player). */
export function outputToSource(segs: TimelineSegment[], t: number, fps: number): { source: number; index: number } | null {
  for (let i = 0; i < segs.length; i++) {
    const s = segs[i];
    if (t >= s.outStart && t < s.outStart + s.frames / fps) return { source: s.sourceStart + (t - s.outStart), index: i };
  }
  return null;
}

export interface OutputCaption {
  start: number;
  end: number;
  text: string;
  words?: EdlWord[];
}

/**
 * Captions mapped onto the output timeline. A caption that spans a cut keeps only what survived; words cut out
 * entirely disappear (and their text with them, when per-word times exist).
 */
export function captionsOnOutput(edl: Pick<EditDecisionList, "clips" | "output" | "captions">): OutputCaption[] {
  const fps = edl.output.fps;
  const segs = timeline(edl);
  const mapRange = (a: number, b: number): [number, number] | null => {
    // first and last surviving output instant within [a, b)
    let lo: number | null = null, hi: number | null = null;
    for (const s of segs) {
      const sEnd = s.sourceStart + s.frames / fps;
      const x = Math.max(a, s.sourceStart), y = Math.min(b, sEnd);
      if (y <= x) continue;
      const ox = s.outStart + (x - s.sourceStart), oy = s.outStart + (y - s.sourceStart);
      lo = lo === null ? ox : Math.min(lo, ox);
      hi = hi === null ? oy : Math.max(hi, oy);
    }
    return lo === null || hi === null ? null : [lo, hi];
  };
  const out: OutputCaption[] = [];
  for (const c of edl.captions) {
    if (c.words?.length) {
      const words: EdlWord[] = [];
      for (const w of c.words) {
        const r = mapRange(w.start, Math.max(w.end, w.start + 0.01));
        if (r) words.push({ text: w.text, start: r[0], end: r[1] });
      }
      if (!words.length) continue;
      const r = mapRange(c.start, c.end);
      out.push({ text: words.map((w) => w.text).join(" "), start: Math.min(words[0].start, r?.[0] ?? Infinity), end: Math.max(words[words.length - 1].end, r?.[1] ?? 0), words });
    } else {
      const r = mapRange(c.start, c.end);
      if (r) out.push({ text: c.text, start: r[0], end: r[1] });
    }
  }
  // never overlapping on screen: each one ends when the next starts
  out.sort((a, b) => a.start - b.start);
  for (let i = 0; i + 1 < out.length; i++) out[i].end = Math.min(out[i].end, out[i + 1].start);
  return out.filter((c) => c.end - c.start > 0.02);
}
