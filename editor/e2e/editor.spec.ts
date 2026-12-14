// The whole thing, for real: pick a video, «Déjamelo a mí», get an MP4. Then check the MP4 (format, length, A/V sync,
// subtitles against what was said) and that nothing but GETs for the page and the model ever left the browser.
import { test, expect, type Page, type Request, type BrowserContext } from "@playwright/test";
import { readFileSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { probeFile, flashTimes, beepTimes, wer } from "./analyze";
import { timeline, sourceToOutput, captionsOnOutput, type EditDecisionList } from "../src/edl";

const BASE = process.env.E2E_URL ?? "http://127.0.0.1:8787";
const FIX = new URL("../fixtures/", import.meta.url).pathname;
const OUT = new URL(`../resultados/${process.env.PW_BROWSER ?? "chrome"}/`, import.meta.url).pathname;
mkdirSync(OUT, { recursive: true });

interface Truth { segundos: number; frases: { texto: string; inicio: number; voz: number; fin: number }[]; pausas: { desde: number; largo: number }[] }

/** Every request the page and its workers make, with method and body size (reset per test). */
type Seen = { method: string; url: string; body: number; resourceType: string };
let seenNow: Seen[] = [];
function watchNetwork(_page?: Page) {
  seenNow = [];
  return seenNow;
}

async function editFixture(page: Page, name: string, opts: { firstRun?: boolean } = {}) {
  await page.goto("/editar/");
  await page.setInputFiles("#f-elegir", join(FIX, name));
  await expect(page.locator("#info-original")).toContainText("Dura", { timeout: 30_000 });
  await page.click("#b-editar");
  if (opts.firstRun) {
    await expect(page.locator("#permiso-modelo")).toBeVisible();
    await page.click("#b-bajar");
  } else {
    await page.waitForTimeout(400);
    expect(await page.locator("#permiso-modelo").isVisible(), "the ear is already on this device").toBe(false);
  }
  const messages = new Set<string>();
  const t0 = Date.now();
  while (!(await page.locator("#s-listo.activa").count())) {
    if (await page.locator("#s-error.activa").count()) throw new Error("error: " + (await page.locator("#error-texto").textContent()));
    const m = await page.locator("#paso").textContent();
    if (m) messages.add(m);
    if (Date.now() - t0 > 10 * 60_000) throw new Error("timeout");
    await page.waitForTimeout(150);
  }
  const info = await page.evaluate(() => {
    const r = (window as any).__ruben;
    return { timings: r.timings, edl: r.edl, report: r.report, render: r.lastRender, net: (window as any).__rubenNet };
  });
  const [download] = await Promise.all([page.waitForEvent("download"), page.click("#b-guardar")]);
  const file = join(OUT, name.replace(/\.\w+$/, "") + "-editado.mp4");
  await download.saveAs(file);
  return { ...info, file, messages: [...messages], wall: Date.now() - t0 };
}

function checkOutput(file: string, edl: EditDecisionList, truth: Truth) {
  const p = probeFile(file);
  expect(p.video.codec).toBe("h264");
  expect(p.audio?.codec).toBe("aac");
  expect([p.video.width, p.video.height]).toEqual([edl.output.width, edl.output.height]);
  expect(Math.abs(p.video.fps - 30)).toBeLessThan(0.1);
  const segs = timeline(edl);
  const expected = segs.reduce((s, x) => s + x.frames, 0) / 30;
  expect(Math.abs(p.video.duration - expected)).toBeLessThan(0.07);
  expect(Math.abs((p.audio?.duration ?? 0) - expected)).toBeLessThan(0.07);

  // every phrase survives whole (its start beep and its last syllable are in the edit)
  for (const f of truth.frases) {
    expect(sourceToOutput(segs, f.inicio + 0.01, 30), `inicio de «${f.texto}»`).not.toBeNull();
    expect(sourceToOutput(segs, f.fin - 0.02, 30), `fin de «${f.texto}»`).not.toBeNull();
  }
  // long pauses got shorter, short ones stayed
  const kept = (a: number, b: number) => { let s = 0; for (let t = a; t < b; t += 0.01) if (sourceToOutput(segs, t, 30) !== null) s += 0.01; return s; };
  // the pause after the last phrase is the end of the video: trimming it is right
  const pauses = truth.pausas.filter((x) => truth.frases.some((f) => f.inicio >= x.desde + x.largo - 0.01)).map((x) => ({ ...x, kept: kept(x.desde, x.desde + x.largo) }));
  for (const x of pauses) {
    if (x.largo <= 0.45) expect(x.kept, `pausa corta de ${x.largo}s en ${x.desde}`).toBeGreaterThan(x.largo - 0.06);
    if (x.largo >= 1) expect(x.kept, `pausa larga de ${x.largo}s en ${x.desde}`).toBeLessThan(0.5);
  }

  // A/V sync: in the edit, every white flash lands on its beep
  const flashes = flashTimes(file), beeps = beepTimes(file);
  const offsets = flashes.map((f) => { const b = beeps.reduce((best, x) => (Math.abs(x - f) < Math.abs(best - f) ? x : best), Infinity); return b - f; }).filter((d) => Math.abs(d) < 0.5);
  expect(offsets.length).toBeGreaterThanOrEqual(truth.frases.length - 1);
  const maxSkew = Math.max(...offsets.map(Math.abs));
  expect(maxSkew, `desfase audio/video ${offsets.map((o) => o.toFixed(3)).join(", ")}`).toBeLessThan(0.05);
  return { probe: p, maxSkew, offsets, pauses };
}

function checkCaptions(edl: EditDecisionList, truth: Truth) {
  const segs = timeline(edl);
  const caps = captionsOnOutput(edl);
  const words = caps.flatMap((c) => c.words ?? []);
  const said = truth.frases.map((f) => f.texto).join(" ");
  const heard = words.map((w) => w.text).join(" ");
  // subtitle sync: each word sits inside the moment its phrase is spoken in the edit
  const speech = truth.frases.map((f) => [sourceToOutput(segs, f.voz, 30) ?? 0, sourceToOutput(segs, f.fin - 0.01, 30) ?? 0]);
  const inside = words.filter((w) => speech.some(([a, b]) => (w.start + w.end) / 2 >= a - 0.25 && (w.start + w.end) / 2 <= b + 0.25)).length;
  // onset error of each phrase's first word
  const onsets = truth.frases.map((f, i) => {
    const w = words.find((x) => x.start >= speech[i][0] - 0.6 && x.start <= speech[i][1]);
    return w ? w.start - speech[i][0] : null;
  }).filter((x): x is number => x !== null);
  return { wer: wer(said, heard), words: words.length, insideRatio: inside / Math.max(1, words.length), meanOnsetError: onsets.reduce((s, x) => s + Math.abs(x), 0) / Math.max(1, onsets.length), heard };
}

function checkNetwork(seen: { method: string; url: string; body: number; resourceType: string }[], net: { method: string; url: string; allowed: boolean }[]) {
  const offending = seen.filter((r) => {
    const u = new URL(r.url);
    if (u.protocol === "blob:" || u.protocol === "data:") return false;
    return r.method !== "GET" || r.body > 0 || u.origin !== new URL(BASE).origin || !/^\/editar\/(|assets\/.*|ort\/.*|modelos\/.*|index\.html|index\.html|sw\.js|ruben\.jpg|manifest\.webmanifest)$/.test(u.pathname) || u.search !== "";
  });
  expect(offending, JSON.stringify(offending.slice(0, 5))).toEqual([]);
  expect(net.filter((n) => !n.allowed)).toEqual([]);
  return { requests: seen.length, models: seen.filter((r) => r.url.includes("/modelos/")).length };
}

const report: Record<string, unknown> = {};
test.afterAll(() => writeFileSync(join(OUT, "informe.json"), JSON.stringify(report, null, 1)));

// one browser profile for the whole run, like one phone: the second edit finds the ear already downloaded
let context: BrowserContext, shared: Page;
test.beforeAll(async ({ browser }) => {
  context = await browser.newContext({ acceptDownloads: true, baseURL: BASE });
  context.on("request", (r: Request) => seenNow.push({ method: r.method(), url: r.url(), body: r.postDataBuffer()?.length ?? 0, resourceType: r.resourceType() }));
  shared = await context.newPage();
});
test.afterAll(async () => { await context?.close(); });

test.describe.serial("editor", () => {
  test("first run: vertical 30 s, downloads the ear once, edits, exports a valid synced MP4, nothing leaves", async () => {
    const page = shared;
    test.skip(!existsSync(join(FIX, "vertical-30.mp4")), "npm run fixtures");
    const seen = watchNetwork(page);
    const truth: Truth = JSON.parse(readFileSync(join(FIX, "vertical-30.json"), "utf8"));
    const r = await editFixture(page, "vertical-30.mp4", { firstRun: true });
    const out = checkOutput(r.file, r.edl, truth);
    const caps = checkCaptions(r.edl, truth);
    expect(caps.wer).toBeLessThan(0.35);
    expect(caps.insideRatio).toBeGreaterThan(0.9);
    const net = checkNetwork(seen, r.net);
    // the messages shown were the real steps, in order
    expect(r.messages).toContain("Estoy escuchando lo que dijiste…");
    expect(r.messages).toContain("Estoy armando tu video…");
    report.primera = { timings: r.timings, wall: r.wall, ...out, captions: caps, net, render: r.render, messages: r.messages };
  });

  for (const name of ["vertical-15.mp4", "horizontal-30.mp4", "iphone-30.mov", "vertical-60.mp4", "horizontal-60.mp4", "iphone-60.mov"]) {
    test(`cached: ${name}`, async () => {
      const page = shared;
      test.skip(!existsSync(join(FIX, name)), "npm run fixtures");
      const seen = watchNetwork(page);
      const truth: Truth = JSON.parse(readFileSync(join(FIX, name.replace(/\.\w+$/, ".json")), "utf8"));
      const r = await editFixture(page, name);
      const out = checkOutput(r.file, r.edl, truth);
      const caps = checkCaptions(r.edl, truth);
      const net = checkNetwork(seen, r.net);
      expect(net.models, "the model is never downloaded twice").toBe(0);
      if (name.startsWith("horizontal")) expect(r.edl.framing.mode).toBe("fit");
      report[name] = { timings: r.timings, wall: r.wall, ...out, captions: caps, net, render: r.render };
    });
  }

  test("framing finds the subject in a landscape video", async () => {
    const page = shared;
    test.skip(!existsSync(join(FIX, "sujeto-derecha.mp4")), "npm run fixtures");
    const r = await editFixture(page, "sujeto-derecha.mp4");
    expect(r.edl.framing.mode).toBe("fit"); // nothing cropped by default
    expect(r.edl.framing.centerX, "the subject is on the right").toBeGreaterThan(0.65);
    report.sujeto = { centerX: r.edl.framing.centerX, centerY: r.edl.framing.centerY };
  });

  test("offline: with the network cut, the whole edit still works", async () => {
    const page = shared;
    test.skip(!existsSync(join(FIX, "vertical-15.mp4")), "npm run fixtures");
    await page.goto("/editar/");
    await page.waitForFunction(() => navigator.serviceWorker?.controller || new Promise((r) => setTimeout(() => r(false), 3000)));
    await page.reload();
    await context.setOffline(true);
    const seen = watchNetwork(page);
    const truth: Truth = JSON.parse(readFileSync(join(FIX, "vertical-15.json"), "utf8"));
    const r = await editFixture(page, "vertical-15.mp4");
    checkOutput(r.file, r.edl, truth);
    expect(r.edl.captions.length).toBeGreaterThan(0);
    report.offline = { ok: true, timings: r.timings, requestsWhileOffline: seen.filter((x) => !x.url.startsWith("blob:")).length };
    await context.setOffline(false);
  });
});
