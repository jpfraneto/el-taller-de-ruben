// Where someone is talking, from the volume alone (works without any model, offline, in milliseconds).
// Same idea as servidor/reel_prueba.py (habla): loudness in 10 ms steps, a threshold between the room's floor and
// the voice's level, short pauses kept inside the speech. Whisper's word times are glued together and don't show
// pauses, so cuts come from here; the words only make sure no word is cut (decide.ts).

export interface EnergyAnalysis {
  /** seconds per step */
  hop: number;
  /** loudness of each step, dBFS */
  db: Float32Array;
  floorDb: number;
  voiceDb: number;
  thresholdDb: number;
  /** loudest sample, dBFS */
  peakDb: number;
}

const percentile = (a: Float32Array, p: number): number => {
  if (!a.length) return -100;
  const s = Float32Array.from(a).sort();
  return s[Math.min(s.length - 1, Math.max(0, Math.round((p / 100) * (s.length - 1))))];
};

export function analyzeEnergy(samples: Float32Array, sampleRate: number, hop = 0.01): EnergyAnalysis {
  const n = Math.floor(samples.length / Math.round(sampleRate * hop));
  const step = Math.round(sampleRate * hop);
  const db = new Float32Array(n);
  let peak = 0;
  for (let i = 0; i < n; i++) {
    let s = 0;
    for (let j = i * step, end = j + step; j < end; j++) {
      const v = samples[j];
      s += v * v;
      const a = v < 0 ? -v : v;
      if (a > peak) peak = a;
    }
    db[i] = 10 * Math.log10(s / step + 1e-10);
  }
  const floorDb = percentile(db, 12);
  const voiceDb = percentile(db, 92);
  const thresholdDb = Math.max(floorDb + 6, floorDb + 0.33 * (voiceDb - floorDb));
  return { hop, db, floorDb, voiceDb, thresholdDb, peakDb: 20 * Math.log10(peak + 1e-10) };
}

export interface SpeechOptions {
  /** a quiet stretch shorter than this stays inside the speech (breathing, rhythm), seconds */
  minPause: number;
  /** sounds shorter than this alone (a click, a bump) are not speech, seconds */
  minSpeech: number;
  /** below this voice-vs-floor contrast there is no telling speech from silence: keep everything, dB */
  minContrastDb: number;
}

export const SPEECH_DEFAULTS: SpeechOptions = { minPause: 0.55, minSpeech: 0.08, minContrastDb: 8 };

export type Region = [number, number];

/** Speech regions, in seconds. Empty when the recording is silent; one region covering all when it can't tell. */
export function speechRegions(an: EnergyAnalysis, opts: Partial<SpeechOptions> = {}): Region[] {
  const o = { ...SPEECH_DEFAULTS, ...opts };
  const { db, hop } = an;
  const total = db.length * hop;
  if (!db.length) return [];
  if (an.voiceDb < -60) return []; // nothing audible
  if (an.voiceDb - an.floorDb < o.minContrastDb) return [[0, total]];
  // hysteresis: enter above the threshold, leave 3 dB below it (no flicker on a held vowel)
  const enter = an.thresholdDb, leave = an.thresholdDb - 3;
  const runs: [number, number][] = [];
  let start = -1;
  for (let i = 0; i < db.length; i++) {
    if (start < 0 && db[i] > enter) start = i;
    else if (start >= 0 && db[i] < leave) { runs.push([start, i]); start = -1; }
  }
  if (start >= 0) runs.push([start, db.length]);
  const merged: [number, number][] = [];
  for (const r of runs) {
    const last = merged[merged.length - 1];
    if (last && (r[0] - last[1]) * hop < o.minPause) last[1] = r[1];
    else merged.push([r[0], r[1]]);
  }
  return merged.filter(([a, b]) => (b - a) * hop >= o.minSpeech).map(([a, b]) => [a * hop, b * hop] as Region);
}

/** Merge overlapping or touching regions (gap below `join` seconds). */
export function mergeRegions(rs: Region[], join = 0): Region[] {
  const s = rs.filter(([a, b]) => b > a).map(([a, b]) => [a, b] as Region).sort((x, y) => x[0] - y[0]);
  const out: Region[] = [];
  for (const r of s) {
    const last = out[out.length - 1];
    if (last && r[0] - last[1] <= join) last[1] = Math.max(last[1], r[1]);
    else out.push(r);
  }
  return out;
}
