import { describe, expect, it } from "vitest";
import { analyzeEnergy, speechRegions } from "../src/silence";
import { decide, keepRegions } from "../src/decide";
import { captionsOnOutput, outputDuration, sourceToOutput, timeline, validateEdl, EdlError } from "../src/edl";
import { groupCaptions, splitLines, findCaption, cleanWords } from "../src/captions";
import { compose, coverRect, defaultFraming } from "../src/framing";
import { Resampler } from "../src/resample";

const SR = 16000;
/** synthetic voice: bursts of a 220 Hz tone with a syllable-like envelope, over faint noise */
function voice(segments: [number, number][], total: number): Float32Array {
  const x = new Float32Array(Math.round(total * SR));
  let seed = 1;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5);
  for (let i = 0; i < x.length; i++) x[i] = rnd() * 0.004;
  for (const [a, b] of segments) {
    for (let i = Math.round(a * SR); i < Math.round(b * SR); i++) {
      const t = i / SR;
      const syll = 0.55 + 0.45 * Math.abs(Math.sin(Math.PI * 4 * (t - a))); // ~4 syllables/s, never fully silent
      x[i] += 0.3 * syll * Math.sin(2 * Math.PI * 220 * t);
    }
  }
  return x;
}

describe("silence detection", () => {
  const segs: [number, number][] = [[1.0, 3.0], [3.3, 5.0], [7.0, 9.5], [12.5, 14.0]];
  const x = voice(segs, 15);
  const e = analyzeEnergy(x, SR);
  it("finds speech and keeps short pauses inside it", () => {
    const r = speechRegions(e);
    expect(r.length).toBe(3); // the 0.3 s pause is rhythm, not a cut
    expect(r[0][0]).toBeCloseTo(1.0, 1);
    expect(r[0][1]).toBeCloseTo(5.0, 1);
    expect(r[1][0]).toBeCloseTo(7.0, 1);
    expect(r[2][1]).toBeCloseTo(14.0, 1);
  });
  it("silent recording has no speech", () => {
    expect(speechRegions(analyzeEnergy(new Float32Array(SR * 3), SR))).toEqual([]);
  });
  it("cannot-tell recording keeps everything", () => {
    const flat = voice([[0, 5]], 5);
    const r = speechRegions(analyzeEnergy(flat, SR));
    expect(r.length).toBe(1);
    expect(r[0][1] - r[0][0]).toBeGreaterThan(4.9);
  });
});

describe("edit decisions", () => {
  const segs: [number, number][] = [[1.0, 3.0], [3.3, 5.0], [7.0, 9.5], [12.5, 14.0]];
  const e = analyzeEnergy(voice(segs, 15), SR);
  const base = { source: { duration: 15, width: 1080, height: 1920 }, energy: e, words: null, output: { width: 1080, height: 1920, fps: 30 }, captions: true };
  it("cuts long pauses with padding and trims the ends", () => {
    const { edl, report } = decide(base);
    expect(edl.clips.length).toBe(3);
    expect(edl.clips[0].sourceStart).toBeCloseTo(0.88, 1);
    expect(edl.clips[2].sourceEnd).toBeCloseTo(14.2, 1);
    expect(report.removed).toBeGreaterThan(6);
    expect(() => validateEdl(edl)).not.toThrow();
  });
  it("never cuts a word, even a quiet one", () => {
    const words = [{ text: "susurro", start: 10.6, end: 11.1 }];
    const keep = keepRegions({ ...base, words });
    expect(keep.some(([a, b]) => a <= 10.6 && b >= 11.1)).toBe(true);
  });
  it("words glued across a long pause don't keep the pause", () => {
    // whisper says "mano." lasted until the next word, 2 s later; the volume knows better
    const words = [{ text: "a", start: 8.6, end: 9.5 }, { text: "mano.", start: 9.5, end: 12.5 }, { text: "Esta", start: 12.5, end: 12.9 }];
    const keep = keepRegions({ ...base, words });
    const kept = keep.reduce((s, [a, b]) => s + Math.max(0, Math.min(b, 12.3) - Math.max(a, 10.0)), 0);
    expect(kept).toBeLessThan(0.6);
  });
  it("respects a source range (first 60 s)", () => {
    const keep = keepRegions({ ...base, range: [0, 8] });
    expect(Math.max(...keep.map((k) => k[1]))).toBeLessThanOrEqual(8);
  });
  it("no speech: keeps the whole video and says so", () => {
    const { edl, report } = decide({ ...base, energy: analyzeEnergy(new Float32Array(SR * 15), SR) });
    expect(report.speechFound).toBe(false);
    expect(edl.clips).toEqual([{ sourceStart: 0, sourceEnd: 15 }]);
  });
});

describe("EDL timeline", () => {
  const edl = { output: { width: 1080, height: 1920, fps: 30 }, clips: [{ sourceStart: 1, sourceEnd: 2.5 }, { sourceStart: 4, sourceEnd: 5.01 }] };
  it("is frame-exact", () => {
    const t = timeline(edl);
    expect(t[0].frames).toBe(45);
    expect(t[1].frames).toBe(30);
    expect(t[1].outStart).toBeCloseTo(1.5);
    expect(outputDuration(edl)).toBeCloseTo(2.5);
  });
  it("maps source time to output time and drops cut moments", () => {
    const t = timeline(edl);
    expect(sourceToOutput(t, 1.2, 30)).toBeCloseTo(0.2);
    expect(sourceToOutput(t, 3, 30)).toBeNull();
    expect(sourceToOutput(t, 4.5, 30)).toBeCloseTo(2.0);
  });
  it("moves captions with the cuts", () => {
    const caps = captionsOnOutput({ ...edl, captions: [{ start: 2.2, end: 4.4, text: "a b c", words: [
      { text: "a", start: 2.2, end: 2.4 }, { text: "b", start: 3.0, end: 3.2 }, { text: "c", start: 4.1, end: 4.4 }] }] });
    expect(caps.length).toBe(1);
    expect(caps[0].text).toBe("a c"); // b was said during the cut
    expect(caps[0].words![0].start).toBeCloseTo(1.2);
    expect(caps[0].words![1].start).toBeCloseTo(1.6);
  });
  it("validation rejects broken EDLs from any provider", () => {
    expect(() => validateEdl({ version: 2 })).toThrow(EdlError);
    expect(() => validateEdl(null)).toThrow(EdlError);
  });
});

describe("captions", () => {
  const w = (text: string, start: number, end: number) => ({ text, start, end });
  it("cleans whisper's words", () => {
    expect(cleanWords([w(" Hola", 0, 0.2), w(",", 0.2, 0.2), w(" [Música]", 1, 2)]).map((x) => x.text)).toEqual(["Hola,"]);
  });
  it("pages break at sentences and pauses, and stay short", () => {
    const words = "Hola, soy Fran y hago bombones artesanales en Chiloé. Todo lo hacemos a mano.".split(" ").map((t, i) => w(t, i * 0.3, i * 0.3 + 0.25));
    const pages = groupCaptions(words);
    expect(pages.every((p) => p.text.length <= 36)).toBe(true);
    expect(pages.some((p) => p.text.endsWith("Chiloé."))).toBe(true);
    expect(pages.flatMap((p) => p.words!).length).toBe(words.length);
  });
  it("never ends a line on a weak word when there is a choice", () => {
    const m = (s: string) => s.length * 10;
    const lines = splitLines(["los", "bombones", "de", "murta", "con", "merkén"], m, 200);
    expect(lines.length).toBe(2);
    expect(["de", "con", "los"]).not.toContain(lines[0][lines[0].length - 1]);
  });
  it("finds the caption on screen", () => {
    const caps = [{ start: 0, end: 1, text: "a" }, { start: 1, end: 2, text: "b" }];
    expect(findCaption(caps, 1.5)?.text).toBe("b");
    expect(findCaption(caps, 2.5)).toBeUndefined();
  });
});

describe("framing", () => {
  it("fills a portrait source almost without cropping", () => {
    const r = coverRect(1080, 1920, 1080, 1920);
    expect(r).toEqual({ x: 0, y: 0, w: 1080, h: 1920 });
  });
  it("landscape defaults to fit (no unnecessary crop)", () => {
    expect(defaultFraming(1920, 1080).mode).toBe("fit");
    const c = compose(1920, 1080, 1080, 1920, defaultFraming(1920, 1080));
    expect(c.dst.w).toBeCloseTo(1080);
    expect(c.background).toBeDefined();
  });
  it("fill on landscape follows the subject and stays inside the frame", () => {
    const r = coverRect(1920, 1080, 1080, 1920, 0.95, 0.5);
    expect(r.x + r.w).toBeLessThanOrEqual(1920);
    expect(r.w / r.h).toBeCloseTo(9 / 16);
  });
});

describe("resampler", () => {
  it("48 kHz stereo → 16 kHz mono keeps length and tone", () => {
    const r = new Resampler(48000);
    const n = 48000;
    const tone = Float32Array.from({ length: n }, (_, i) => Math.sin((2 * Math.PI * 440 * i) / 48000));
    for (let o = 0; o < n; o += 1024) r.push([tone.subarray(o, o + 1024), tone.subarray(o, o + 1024)]);
    const out = r.finish();
    expect(Math.abs(out.length - 16000)).toBeLessThanOrEqual(2);
    let s = 0; for (const v of out.subarray(1000)) s += v * v;
    expect(Math.sqrt(s / (out.length - 1000))).toBeCloseTo(Math.SQRT1_2, 1);
  });
  it("removes what can't be represented at 16 kHz", () => {
    const r = new Resampler(48000);
    r.push([Float32Array.from({ length: 48000 }, (_, i) => Math.sin((2 * Math.PI * 15000 * i) / 48000))]);
    const out = r.finish();
    let s = 0; for (const v of out.subarray(1000)) s += v * v;
    expect(Math.sqrt(s / (out.length - 1000))).toBeLessThan(0.05);
  });
});
