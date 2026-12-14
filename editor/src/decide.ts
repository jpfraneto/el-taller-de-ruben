// The local "intelligence": from what was heard (volume and, when available, words) to an Edit Decision List.
// It only decides; it never touches pixels. A smarter provider (a Rubén agent with the business context) can
// replace this file and hand the same EDL to the same renderer.
import { EDL_VERSION, type EditDecisionList, type EdlCaption, type EdlWord } from "./edl";
import { mergeRegions, type EnergyAnalysis, type Region, speechRegions, SPEECH_DEFAULTS } from "./silence";
import { groupCaptions } from "./captions";
import { defaultFraming } from "./framing";

export interface CutOptions {
  /** silence kept before speech resumes, seconds (so the first word isn't clipped) */
  padBefore: number;
  /** silence kept after speech stops, seconds (the breath, the end of the word) */
  padAfter: number;
  /** pauses shorter than this are rhythm, not dead air: kept whole, seconds */
  minPause: number;
  /** cuts that would leave less than this between two clips are not worth it, seconds */
  minGap: number;
}

export const CUT_DEFAULTS: CutOptions = { padBefore: 0.12, padAfter: 0.2, minPause: SPEECH_DEFAULTS.minPause, minGap: 0.12 };

export interface DecideInput {
  source: { duration: number; width: number; height: number };
  energy: EnergyAnalysis | null;
  words: EdlWord[] | null;
  /** only use this part of the source (e.g. the first 60 s), seconds */
  range?: [number, number];
  output: { width: number; height: number; fps: number };
  captions: boolean;
  face?: { x: number; y: number } | null;
  cut?: Partial<CutOptions>;
}

export interface DecideReport {
  /** seconds of silence taken out */
  removed: number;
  /** number of cuts */
  cuts: number;
  speechFound: boolean;
}

/** Keep-regions: speech (from volume) ∪ words, padded, with long pauses squeezed and short ones kept. */
export function keepRegions(input: DecideInput): Region[] {
  const o = { ...CUT_DEFAULTS, ...input.cut };
  const [r0, r1] = input.range ?? [0, input.source.duration];
  let speech: Region[] = input.energy ? speechRegions(input.energy, { minPause: o.minPause }) : [[r0, r1]];
  if (input.words?.length && input.energy) {
    // A word is never cut, even a quiet one. But Whisper glues its word times together (a word "ends" when the next
    // begins, across a long pause), so a word only protects time near where the volume says someone is talking.
    const near = speech.map(([a, b]) => [a - 0.05, b + 0.05] as Region);
    const pieces: Region[] = [];
    for (const w of input.words) {
      let hit = false;
      for (const [a, b] of near) {
        const x = Math.max(a, w.start), y = Math.min(b, w.end);
        if (y > x) { pieces.push([x, y]); hit = true; }
      }
      if (!hit) pieces.push([w.start - 0.04, Math.min(w.end, w.start + 0.5) + 0.04]); // said too softly to register
    }
    speech = mergeRegions([...speech, ...pieces], 0);
    speech = mergeRegions(speech, o.minPause);
  } else if (input.words?.length) {
    speech = mergeRegions([...speech, ...input.words.map((w) => [w.start - 0.04, w.end + 0.04] as Region)], o.minPause);
  }
  speech = speech.map(([a, b]) => [Math.max(a, r0), Math.min(b, r1)] as Region).filter(([a, b]) => b - a > 0.05);
  if (!speech.length) return [];
  const padded = speech.map(([a, b]) => [Math.max(r0, a - o.padBefore), Math.min(r1, b + o.padAfter)] as Region);
  return mergeRegions(padded, o.minGap);
}

export function decide(input: DecideInput): { edl: EditDecisionList; report: DecideReport } {
  const [r0, r1] = input.range ?? [0, input.source.duration];
  let keep = keepRegions(input);
  const speechFound = keep.length > 0;
  if (!speechFound) keep = [[r0, r1]];
  const fps = input.output.fps;
  // tiny leftovers (a lone bump) are not worth a cut on each side
  keep = keep.filter(([a, b]) => b - a >= 0.3 || keep.length === 1);
  const clips = keep.map(([a, b]) => ({ sourceStart: round(a), sourceEnd: round(Math.max(b, a + 2 / fps)) }));
  let captions: EdlCaption[] = [];
  if (input.words?.length) {
    const inRange = input.words.filter((w) => w.end > r0 && w.start < r1);
    // Whisper's word times run ~0.15 s late; subtitles that land a hair early read better than late ones
    const lead = 0.1;
    captions = groupCaptions(inRange.map((w, i) => ({ ...w, start: Math.max(i ? inRange[i - 1].start : 0, w.start - lead), end: Math.max(w.start - lead + 0.05, w.end - lead) })));
  }
  const kept = clips.reduce((s, c) => s + (c.sourceEnd - c.sourceStart), 0);
  const edl: EditDecisionList = {
    version: EDL_VERSION,
    aspectRatio: "9:16",
    output: { ...input.output },
    source: { ...input.source },
    clips,
    captions,
    framing: defaultFraming(input.source.width, input.source.height, input.face),
    style: { preset: "ruben", captions: input.captions && captions.length > 0 },
    audio: { gainDb: input.energy ? loudnessGain(input.energy) : 0, fadeMs: 12 },
    generator: "local-heuristic@1",
  };
  return { edl, report: { removed: Math.max(0, r1 - r0 - kept), cuts: Math.max(0, clips.length - 1), speechFound } };
}

const round = (v: number) => Math.round(v * 1000) / 1000;

/** Bring the voice to a steady level (≈ -16 dB RMS while talking) without clipping peaks. */
export function loudnessGain(e: EnergyAnalysis): number {
  const voice = e.voiceDb;
  if (voice < -70) return 0;
  const want = -16 - voice;
  const headroom = -1 - e.peakDb;
  return Math.round(Math.max(-12, Math.min(18, want, headroom)) * 10) / 10;
}
