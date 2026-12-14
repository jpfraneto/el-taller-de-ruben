import { describe, expect, it } from "vitest";
import { analyzeEnergy } from "../src/silence";
import { validateEdl, captionsOnOutput, outputDuration } from "../src/edl";
import { align, decodeHuella, planUrl, reelEdl, rehop, validatePlan, PlanError, SAME_VIDEO, type Plan } from "../src/plan";

const SR = 16000;
/** speech-like bursts at the given times, over faint noise (a different seed is a different room) */
function voice(segments: [number, number][], total: number, seed = 1, start = 0): Float32Array {
  const x = new Float32Array(Math.round(total * SR));
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5);
  for (let i = 0; i < x.length; i++) x[i] = rnd() * 0.004;
  for (const [a, b] of segments) {
    for (let i = Math.round((a - start) * SR); i < Math.round((b - start) * SR); i++) {
      if (i < 0 || i >= x.length) continue;
      const t = i / SR + start;
      x[i] += 0.3 * (0.55 + 0.45 * Math.abs(Math.sin(Math.PI * 4 * (t - a)))) * Math.sin(2 * Math.PI * 220 * t);
    }
  }
  return x;
}
const huella = (db: Float32Array) => btoa(String.fromCharCode(...Array.from(db, (v) => Math.max(0, Math.min(255, Math.round(v + 100))))));

const SEGS: [number, number][] = [[0.8, 2.6], [3.4, 5.9], [6.3, 7.1], [9.0, 12.2], [13.0, 16.5], [18.1, 21.0], [22.4, 26.8]];

describe("plan links", () => {
  it("only the owner's computer (and this machine while developing)", () => {
    const t = "abcdefghijklmnopqrstuvwx";
    expect(planUrl(`#r=https://el-taller.turuben.cl/app/e/${t}`)).toBe(`https://el-taller.turuben.cl/app/e/${t}`);
    expect(planUrl(`#r=${encodeURIComponent(`https://el-taller.turuben.cl/app/e/${t}`)}`)).toBe(`https://el-taller.turuben.cl/app/e/${t}`);
    expect(planUrl(`#r=https://evil.com/app/e/${t}`)).toBeNull();
    expect(planUrl(`#r=https://a.turuben.cl.evil.com/app/e/${t}`)).toBeNull();
    expect(planUrl(`#r=https://el-taller.turuben.cl/app/v/${t}`)).toBeNull();
    expect(planUrl(`#r=http://el-taller.turuben.cl/app/e/${t}`)).toBeNull();
    expect(planUrl(`#r=http://127.0.0.1:4800/app/e/${t}`)).toBeNull();
    expect(planUrl(`#r=http://127.0.0.1:4800/app/e/${t}`, true)).toBe(`http://127.0.0.1:4800/app/e/${t}`);
    expect(planUrl("")).toBeNull();
  });
});

describe("matching the original to the WhatsApp copy", () => {
  const orig = analyzeEnergy(voice(SEGS, 30, 7), SR).db;
  it("finds the copy at the start of the original", () => {
    const copy = decodeHuella(huella(analyzeEnergy(voice(SEGS, 30, 3), SR).db));
    const a = align(copy, orig, 0.01);
    expect(Math.abs(a.offset)).toBeLessThan(0.02);
    expect(a.score).toBeGreaterThan(SAME_VIDEO);
  });
  it("finds the offset when the copy was trimmed before sending", () => {
    const copy = decodeHuella(huella(analyzeEnergy(voice(SEGS, 24, 3, 2.5), SR).db)); // the copy starts 2.5 s in
    const a = align(copy, orig, 0.01);
    expect(a.offset).toBeCloseTo(2.5, 1);
    expect(a.score).toBeGreaterThan(SAME_VIDEO);
  });
  it("says so when it is another video", () => {
    const other = analyzeEnergy(voice([[1.5, 4.0], [5.1, 6.0], [8.2, 9.9], [11.0, 15.0], [17.5, 19.0], [23.0, 28.0]], 30, 5), SR).db;
    expect(align(decodeHuella(huella(other)), orig, 0.01).score).toBeLessThan(SAME_VIDEO);
  });
  it("compares curves made with different steps", () => {
    const fine = analyzeEnergy(voice(SEGS, 30, 3), SR).db;
    const coarse = rehop(fine, 0.01, 0.05);
    expect(coarse.length).toBe(600);
    const a = align(coarse, rehop(orig, 0.01, 0.05), 0.05);
    expect(Math.abs(a.offset)).toBeLessThan(0.06);
  });
});

describe("a reel from the plan", () => {
  const words = SEGS.flatMap(([a, b], k) => [{ text: `palabra${k}a`, start: a, end: (a + b) / 2 }, { text: `palabra${k}b.`, start: (a + b) / 2, end: b }]);
  const plan: Plan = validatePlan({
    version: 1, video: { nombre: "video.mp4", duracion: 30 }, palabras: words,
    huella: { hop: 0.01, db: "AAAA" },
    reels: [{ titulo: "El gancho primero", tramos: [[22.2, 27.0], [8.8, 16.7]] }],
  });
  const energy = analyzeEnergy(voice(SEGS, 30.5, 7, -0.5), SR); // the original starts 0.5 s before the copy
  const edl = reelEdl(plan, 0, { source: { duration: 30.5, width: 1080, height: 1920 }, output: { width: 1080, height: 1920, fps: 30 }, energy, offset: 0.5 });
  it("is a valid EDL on the original, in Rubén's order", () => {
    expect(() => validateEdl(edl)).not.toThrow();
    expect(edl.clips[0].sourceStart).toBeGreaterThan(22.4); // shifted by the offset
    expect(edl.clips[edl.clips.length - 1].sourceEnd).toBeLessThan(17.3);
  });
  it("takes the long pause between the two parts of the middle stretch out", () => {
    // 9.5-12.7 and 13.5-17.0 in the original, with a 0.8 s pause between them
    expect(edl.clips.length).toBe(3);
    expect(outputDuration(edl)).toBeLessThan(4.8 + 7.9 - 0.4);
  });
  it("subtitles only the words that stayed, never across two stretches", () => {
    const caps = captionsOnOutput(edl);
    const text = caps.map((c) => c.text).join(" ");
    expect(text).toContain("palabra6a");
    expect(text).toContain("palabra3a");
    expect(text).not.toContain("palabra0a");
    expect(caps.every((c) => !(c.text.includes("palabra6") && c.text.includes("palabra3")))).toBe(true);
  });
  it("rejects a broken plan", () => {
    expect(() => validatePlan({ ...plan, reels: [{ titulo: "x", tramos: [[5, 4]] }] })).toThrow(PlanError);
    expect(() => validatePlan({ ...plan, reels: [] })).toThrow(PlanError);
    expect(() => validatePlan({ ...plan, version: 2 })).toThrow(PlanError);
  });
});
