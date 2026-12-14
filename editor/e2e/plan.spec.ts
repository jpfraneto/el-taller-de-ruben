// Rubén's reels, end to end (plan.ts): a WhatsApp-like copy of a video (smaller, recompressed, the first 1.5 s
// trimmed) is heard by a pretend owner's computer (e2e/nodo_falso.py, which runs servidor/taller.py's own code), Rubén's
// >> REELS line becomes a link, the page brings the plan from that computer, the owner picks the ORIGINAL, and a reel
// is cut from the original in full quality, where Rubén said, in Rubén's order.
// Runs against the dev server (the built page only talks to *.turuben.cl): needs whisper-cli and its model.
//   npm run dev &   E2E_URL=http://127.0.0.1:5199 npx playwright test plan
import { test, expect } from "@playwright/test";
import { execFileSync, spawn, type ChildProcess } from "node:child_process";
import { mkdirSync, readFileSync, rmSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { probeFile } from "./analyze";

const FIX = new URL("../fixtures/", import.meta.url).pathname;
const NODO_PY = new URL("./nodo_falso.py", import.meta.url).pathname;
const PY = process.env.PYTHON ?? join(homedir(), "ElTaller/.python/bin/python3");
const OUT = new URL(`../resultados/${process.env.PW_BROWSER ?? "chrome"}/`, import.meta.url).pathname;
const TRIM = 1.5;

test.skip(!process.env.E2E_URL?.includes(":5199"), "plan: only against the dev server (E2E_URL=http://127.0.0.1:5199)");

let server: ChildProcess | null = null;
let link = "";
const truth = JSON.parse(readFileSync(join(FIX, "horizontal-30.json"), "utf8"));

test.beforeAll(() => {
  const dir = join(tmpdir(), "ruben-plan-e2e");
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(join(dir, "nodo/negocio/material/whatsapp"), { recursive: true });
  const env = { ...process.env, NODO: join(dir, "nodo"), TALLER_PRIV: join(dir, "priv") };
  // what WhatsApp hands Rubén: 480 px wide, heavily compressed, and (here) the owner trimmed the start before sending
  execFileSync("ffmpeg", ["-v", "error", "-y", "-ss", String(TRIM), "-i", join(FIX, "horizontal-30.mp4"), "-vf", "scale=480:-2",
    "-c:v", "libx264", "-crf", "32", "-c:a", "aac", "-b:a", "48k", join(dir, "nodo/negocio/material/whatsapp/copia.mp4")]);
  // Rubén picks: the promo first, then the hello (times on the copy's timeline, as he reads them)
  const f = truth.frases;
  const tramo = (k: number) => [+(f[k].inicio - TRIM - 0.15).toFixed(2), +(f[k].fin - TRIM + 0.15).toFixed(2)];
  const pedido = JSON.stringify({ video: "negocio/material/whatsapp/copia.mp4", reels: [
    { titulo: "La promo de Navidad", tramos: [tramo(3), tramo(0)] },
    { titulo: "Despachos", tramos: [tramo(4)] },
  ] });
  const said = execFileSync(PY, [NODO_PY, "plan", pedido], { env, encoding: "utf8" });
  link = said.match(/(http:\/\/127\.0\.0\.1:5199\/editar\/#r=\S+)/)![1];
  server = spawn(PY, [NODO_PY], { env, stdio: "ignore" });
});
test.afterAll(() => { server?.kill(); });

test("the reels Rubén chose come out of the original, in full quality", async ({ page }) => {
  await page.waitForTimeout(800); // the pretend computer starting
  await page.goto(link.replace("http://127.0.0.1:5199", ""));
  await expect(page.locator("#plan-titulo")).toHaveText("Te armé 2 reels", { timeout: 15_000 });
  await expect(page.locator("#plan-reels li")).toHaveCount(2);
  await page.setInputFiles("#f-original", join(FIX, "horizontal-30.mp4"));
  await expect(page.locator("#plan-titulo")).toHaveText("Listo, elige cuál armo", { timeout: 120_000 });
  const match = await page.evaluate(() => (window as any).__ruben.match);
  expect(match.offset).toBeCloseTo(TRIM, 1);
  expect(match.score).toBeGreaterThan(0.6);

  await page.locator("#plan-reels li").first().getByRole("button", { name: "Armar" }).click();
  await expect(page.locator("#s-listo")).toHaveClass(/activa/, { timeout: 5 * 60_000 });
  const { edl, net } = await page.evaluate(() => ({ edl: (window as any).__ruben.edl, net: (window as any).__rubenNet }));
  // cut from the original's timeline, promo first
  const f = truth.frases;
  expect(edl.clips[0].sourceStart).toBeGreaterThan(f[3].inicio - 0.4);
  expect(edl.clips[0].sourceStart).toBeLessThan(f[3].voz);
  expect(edl.clips[edl.clips.length - 1].sourceEnd).toBeLessThan(f[0].fin + 0.6);
  expect(edl.captions.map((c: any) => c.text).join(" ")).toMatch(/cajas/i);
  expect(edl.generator).toBe("ruben-plan@1");

  mkdirSync(OUT, { recursive: true });
  const [download] = await Promise.all([page.waitForEvent("download"), page.click("#b-guardar")]);
  const file = join(OUT, "plan-reel-1.mp4");
  await download.saveAs(file);
  const p = probeFile(file);
  expect([p.video.width, p.video.height]).toEqual([1080, 1920]); // full quality, not the 480 px copy
  const want = (f[3].fin - f[3].inicio) + (f[0].fin - f[0].inicio);
  expect(p.duration).toBeGreaterThan(want - 0.3);
  expect(p.duration).toBeLessThan(want + 1.2);

  // nothing went up: only GETs, and only to the page and the owner's computer
  expect(net.every((x: any) => x.method === "GET" || x.method === "HEAD")).toBe(true);
  expect(net.filter((x: any) => !x.allowed)).toEqual([]);
  expect(net.some((x: any) => x.url.startsWith("http://127.0.0.1:4799/app/e/"))).toBe(true);

  // back to the list: the first is done, the second can still be made
  await page.click("#b-reels");
  await expect(page.locator("#plan-reels li").first()).toHaveClass(/hecho/);
  await expect(page.locator("#plan-reels li").nth(1).getByRole("button", { name: "Armar" })).toBeVisible();
});

test("an expired link says so in plain words", async ({ page }) => {
  await page.goto("/editar/#r=" + encodeURIComponent("http://127.0.0.1:4799/app/e/abcdefghijklmnopqrstuvwxyz"));
  await expect(page.locator("#error-titulo")).toHaveText("Este link ya no sirve", { timeout: 15_000 });
});
