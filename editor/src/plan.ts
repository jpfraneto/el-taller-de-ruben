// Rubén's plan (2026-12-14): the owner sent a video by WhatsApp, which compresses it. Their computer heard that copy
// (the words, with times) and Rubén chose the reels in it. The phone brings only that plan (a few KB, from the
// owner's own computer), the owner picks the ORIGINAL from their gallery, and the reels are cut from the original
// here, in full quality. The original never leaves the phone.
//
// The plan's times are on the WhatsApp copy's timeline. The original may start a little earlier or later (trimmed
// before sending), so the copy's loudness (its «huella») is matched against the original's to find the offset, and
// to notice when the owner picked a different video.
import { EDL_VERSION, type EditDecisionList, type EdlCaption, type EdlWord } from "./edl";
import { keepRegions, loudnessGain } from "./decide";
import { groupCaptions } from "./captions";
import { defaultFraming } from "./framing";
import type { EnergyAnalysis, Region } from "./silence";

export const PLAN_VERSION = 1 as const;

export interface PlanReel {
  titulo: string;
  /** stretches of the copy to keep, in order, seconds */
  tramos: Region[];
}

export interface Plan {
  version: typeof PLAN_VERSION;
  video: { nombre: string; duracion: number };
  palabras: EdlWord[];
  /** the copy's loudness: one byte per step (dB + 100, 0..255), base64 */
  huella: { hop: number; db: string };
  reels: PlanReel[];
}

export class PlanError extends Error {}

/** Where a plan may come from: the owner's computer, behind its own address (and, while developing, this machine). */
export function planUrl(hash: string, dev = false): string | null {
  const m = hash.match(/(?:^#|&)r=([^&]+)/);
  if (!m) return null;
  let u: URL;
  try { u = new URL(decodeURIComponent(m[1])); } catch { return null; }
  if (!/^\/app\/e\/[\w-]{20,40}$/.test(u.pathname) || u.search || u.username || u.password) return null;
  if (u.protocol === "https:" && /^[a-z0-9-]+\.turuben\.cl$/.test(u.hostname) && !u.port) return u.href;
  if (dev && u.protocol === "http:" && (u.hostname === "127.0.0.1" || u.hostname === "localhost")) return u.href;
  return null;
}

const num = (v: unknown, min: number, max: number): v is number => typeof v === "number" && Number.isFinite(v) && v >= min && v <= max;

/** Checks a plan before anything uses it (it comes over the network). */
export function validatePlan(x: unknown): Plan {
  const p = x as Record<string, any>;
  if (!p || typeof p !== "object" || p.version !== PLAN_VERSION) throw new PlanError("plan de otra versión");
  const dur = p.video?.duracion;
  if (!num(dur, 0.1, 6 * 3600) || typeof p.video.nombre !== "string") throw new PlanError("video");
  if (!Array.isArray(p.palabras) || p.palabras.length > 50000) throw new PlanError("palabras");
  for (const w of p.palabras) if (typeof w?.text !== "string" || !num(w.start, 0, dur + 1) || !num(w.end, 0, dur + 1)) throw new PlanError("palabra");
  if (!num(p.huella?.hop, 0.005, 1) || typeof p.huella.db !== "string") throw new PlanError("huella");
  if (!Array.isArray(p.reels) || !p.reels.length || p.reels.length > 8) throw new PlanError("reels");
  for (const r of p.reels) {
    if (typeof r?.titulo !== "string" || !Array.isArray(r.tramos) || !r.tramos.length || r.tramos.length > 20) throw new PlanError("reel");
    for (const t of r.tramos) if (!Array.isArray(t) || !num(t[0], 0, dur) || !num(t[1], t[0] + 0.1, dur + 0.5)) throw new PlanError("tramo");
  }
  return p as Plan;
}

export function decodeHuella(b64: string): Float32Array {
  const bin = atob(b64);
  const out = new Float32Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i) - 100;
  return out;
}

/** Same loudness, resampled to another step (the copy and the original are compared step by step). */
export function rehop(db: Float32Array, hop: number, want: number): Float32Array {
  if (Math.abs(hop - want) < 1e-9) return db;
  const n = Math.floor((db.length * hop) / want);
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const a = Math.floor((i * want) / hop), b = Math.max(a + 1, Math.floor(((i + 1) * want) / hop));
    let s = 0;
    for (let j = a; j < b && j < db.length; j++) s += db[j];
    out[i] = s / Math.max(1, Math.min(b, db.length) - a);
  }
  return out;
}

export interface Alignment {
  /** original time = copy time + offset, seconds */
  offset: number;
  /** how alike they sound at that offset, -1..1 (Pearson over the overlap) */
  score: number;
}

/**
 * Where the copy sits inside the original: the shift (within ±maxShift) where their loudness curves agree best.
 * Quiet parts are floored, so room noise (which the copy's codec changes most) counts little.
 */
export function align(copy: Float32Array, orig: Float32Array, hop: number, maxShift = 12): Alignment {
  const floor = (a: Float32Array) => {
    const v = Float32Array.from(a, (x) => Math.max(x, -60));
    let m = 0;
    for (const x of v) m += x;
    m /= v.length || 1;
    for (let i = 0; i < v.length; i++) v[i] -= m;
    return v;
  };
  const a = floor(copy), b = floor(orig);
  const lim = Math.round(maxShift / hop);
  let best = { offset: 0, score: -1 };
  for (let lag = -lim; lag <= lim; lag++) {
    // copy[i] ↔ orig[i + lag]
    const i0 = Math.max(0, -lag), i1 = Math.min(a.length, b.length - lag);
    if (i1 - i0 < Math.min(a.length, 5 / hop)) continue; // need a real overlap (all of the copy, or 5 s)
    let sab = 0, saa = 0, sbb = 0;
    for (let i = i0; i < i1; i++) {
      const x = a[i], y = b[i + lag];
      sab += x * y; saa += x * x; sbb += y * y;
    }
    const s = sab / Math.sqrt(saa * sbb + 1e-9);
    if (s > best.score) best = { offset: lag * hop, score: s };
  }
  return best;
}

/** A match good enough to cut the original from the copy's plan. */
export const SAME_VIDEO = 0.6;

export interface ReelInput {
  source: { duration: number; width: number; height: number };
  output: { width: number; height: number; fps: number };
  /** loudness of the original (the whole video) */
  energy: EnergyAnalysis | null;
  offset: number;
  face?: { x: number; y: number } | null;
}

/**
 * One reel of the plan → an EDL on the original. Each stretch Rubén chose keeps its long pauses out (the same rule
 * as the free editor), and the subtitles are the words heard on the owner's computer.
 */
export function reelEdl(plan: Plan, index: number, input: ReelInput): EditDecisionList {
  const reel = plan.reels[index];
  const d = input.source.duration;
  const words = plan.palabras.map((w) => ({ text: w.text, start: w.start + input.offset, end: w.end + input.offset }))
    .filter((w) => w.end > 0 && w.start < d);
  const fps = input.output.fps;
  const clips: { sourceStart: number; sourceEnd: number }[] = [];
  const captions: EdlCaption[] = [];
  // same subtitle timing as decide(): Whisper's word times run late, so they land a hair early
  const lead = 0.1;
  for (const [a0, b0] of reel.tramos) {
    const a = Math.max(0, a0 + input.offset), b = Math.min(d, b0 + input.offset);
    if (b - a < 0.2) continue;
    const inside = words.filter((w) => w.end > a && w.start < b);
    let keep = keepRegions({ source: input.source, energy: input.energy, words: inside, range: [a, b], output: input.output, captions: true });
    keep = keep.filter(([x, y]) => y - x >= 0.3 || keep.length === 1);
    if (!keep.length) keep = [[a, b]];
    for (const [x, y] of keep) clips.push({ sourceStart: round(x), sourceEnd: round(Math.max(y, x + 2 / fps)) });
    // a subtitle page never spans two stretches (they may come in any order)
    captions.push(...groupCaptions(inside.map((w, i) => ({ ...w, start: Math.max(i ? inside[i - 1].start : a, w.start - lead), end: Math.max(w.start - lead + 0.05, w.end - lead) }))));
  }
  if (!clips.length) throw new PlanError("reel vacío");
  return {
    version: EDL_VERSION,
    aspectRatio: "9:16",
    output: { ...input.output },
    source: { ...input.source },
    clips,
    captions,
    framing: defaultFraming(input.source.width, input.source.height, input.face),
    style: { preset: "ruben", captions: captions.length > 0 },
    audio: { gainDb: input.energy ? loudnessGain(input.energy) : 0, fadeMs: 12 },
    generator: "ruben-plan@1",
  };
}

/** Seconds the reel lasts before its pauses are taken out (to show next to its title). */
export const reelLength = (r: PlanReel) => r.tramos.reduce((s, [a, b]) => s + (b - a), 0);

const round = (v: number) => Math.round(v * 1000) / 1000;
