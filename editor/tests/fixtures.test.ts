// Silence detection accuracy on the local test footage (npm run fixtures), against the exact truth of where each
// phrase starts and ends. Frame-level precision/recall of "someone is talking", boundary error, and the cut decision
// for every pause.
import { describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { analyzeEnergy, speechRegions } from "../src/silence";
import { keepRegions } from "../src/decide";

const FIX = new URL("../fixtures/", import.meta.url).pathname;
const pcm16k = (f: string) => {
  const raw = execFileSync("ffmpeg", ["-v", "error", "-i", f, "-vn", "-ac", "1", "-ar", "16000", "-f", "f32le", "-"], { maxBuffer: 1 << 28 });
  return new Float32Array(raw.buffer, raw.byteOffset, raw.byteLength / 4);
};

for (const name of ["vertical-15", "vertical-30", "vertical-60", "iphone-60"]) {
  const file = FIX + name + (name.startsWith("iphone") ? ".mov" : ".mp4");
  describe.skipIf(!existsSync(file))(`silence on ${name}`, () => {
    const truth = JSON.parse(readFileSync(FIX + name + ".json", "utf8"));
    const x = pcm16k(file);
    const e = analyzeEnergy(x, 16000);
    const found = speechRegions(e);
    const step = 0.01, n = Math.round(truth.segundos / step);
    const isSpeech = (rs: [number, number][], t: number) => rs.some(([a, b]) => t >= a && t < b);
    const truthRegions: [number, number][] = truth.frases.map((f: any) => [f.inicio, f.fin]);
    it("finds talking with high precision and recall", () => {
      let tp = 0, fp = 0, fn = 0;
      for (let i = 0; i < n; i++) {
        const t = i * step, s = isSpeech(truthRegions, t), d = isSpeech(found, t);
        // the short, kept pauses count as speech on both sides (they belong to the phrase)
        const shortPause = truth.pausas.some((p: any) => p.largo < 0.55 && t >= p.desde && t < p.desde + p.largo);
        if (shortPause) continue;
        if (s && d) tp++; else if (d) fp++; else if (s) fn++;
      }
      const precision = tp / (tp + fp), recall = tp / (tp + fn);
      console.log(`${name}: precision ${(precision * 100).toFixed(1)}% recall ${(recall * 100).toFixed(1)}%`);
      expect(precision).toBeGreaterThan(0.95);
      expect(recall).toBeGreaterThan(0.97);
    });
    it("cuts every long pause and keeps every short one", () => {
      const keep = keepRegions({ source: { duration: truth.segundos, width: 1080, height: 1920 }, energy: e, words: null, output: { width: 1080, height: 1920, fps: 30 }, captions: false });
      for (const p of truth.pausas) {
        // the pause after the last phrase is the end of the video: trimming it is right
        if (!truth.frases.some((f: any) => f.inicio >= p.desde + p.largo - 0.01)) continue;
        let kept = 0;
        for (let t = p.desde; t < p.desde + p.largo; t += step) if (isSpeech(keep, t)) kept += step;
        if (p.largo < 0.5) expect(kept, `short pause at ${p.desde}`).toBeGreaterThan(p.largo - 0.03);
        if (p.largo >= 1) expect(kept, `long pause at ${p.desde}`).toBeLessThan(0.45);
      }
      // nothing said is lost
      for (const f of truth.frases) {
        for (let t = f.inicio; t < f.fin; t += 0.05) expect(isSpeech(keep, t), `«${f.texto}» at ${t.toFixed(2)}`).toBe(true);
      }
    });
  });
}
