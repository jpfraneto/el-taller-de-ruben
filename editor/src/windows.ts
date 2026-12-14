// Pieces of audio for Whisper: only where someone talks (no hallucinated words over silence), each under 30 s,
// split at the quietest moment when someone talks for longer without a pause.
import type { EnergyAnalysis, Region } from "./silence";

export function transcriptionWindows(speech: Region[], energy: EnergyAnalysis | null, total: number, maxLen = 28, pad = 0.25): Region[] {
  const out: Region[] = [];
  let cur: Region | null = null;
  const regions = speech.length ? speech : [[0, total] as Region];
  const pieces: Region[] = [];
  for (const [a, b] of regions) {
    // a long stretch with no pause gets split at its quietest 10 ms near every maxLen
    let s = a;
    while (b - s > maxLen) {
      let cut = s + maxLen - 2;
      if (energy) {
        let best = Infinity;
        for (let t = s + maxLen * 0.6; t < s + maxLen - 0.2; t += energy.hop) {
          const v = energy.db[Math.floor(t / energy.hop)] ?? 0;
          if (v < best) { best = v; cut = t; }
        }
      }
      pieces.push([s, cut]);
      s = cut;
    }
    pieces.push([s, b]);
  }
  for (const [a, b] of pieces) {
    const x = Math.max(0, a - pad), y = Math.min(total, b + pad);
    if (cur && y - cur[0] <= maxLen && x - cur[1] < 3) cur[1] = y;
    else { if (cur) out.push(cur); cur = [x, y]; }
  }
  if (cur) out.push(cur);
  return out;
}
