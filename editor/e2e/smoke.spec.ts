import { test } from "@playwright/test";
test("smoke", async ({ page }) => {
  page.on("console", (m) => console.log("[console]", m.type(), m.text().slice(0, 300)));
  page.on("pageerror", (e) => console.log("[pageerror]", e.message));
  page.on("worker", (w) => w.on("console" as any, (m: any) => console.log("[worker]", m.text?.().slice(0, 300))));
  await page.goto("/editar/");
  await page.setInputFiles("#f-elegir", new URL("../fixtures/vertical-15.mp4", import.meta.url).pathname);
  await page.waitForTimeout(3000);
  console.log("info:", await page.locator("#info-original").textContent());
  await page.click("#b-editar");
  await page.waitForTimeout(500);
  if (await page.locator("#permiso-modelo").isVisible()) await page.click(process.env.SUBS ? "#b-bajar" : "#b-sin-subs");
  for (let i = 0; i < 120; i++) {
    const s = await page.evaluate(() => document.body.dataset.pantalla);
    const paso = await page.locator("#paso").textContent();
    const det = await page.locator("#detalle").textContent();
    if (i % 4 === 0) console.log(i, s, paso, det);
    if (s === "listo" || s === "error") { console.log("END", s, await page.locator("#error-texto").textContent(), JSON.stringify(await page.evaluate(() => (window as any).__ruben.timings))); break; }
    await page.waitForTimeout(500);
  }
});
test("capabilities", async ({ page }) => {
  await page.goto("/editar/");
  await page.waitForTimeout(1500);
  console.log("UA", await page.evaluate(() => navigator.userAgent));
  console.log(await page.locator("#diag").textContent());
  console.log("isolated", await page.evaluate(() => crossOriginIsolated));
  console.log("enc avc", await page.evaluate(async () => (await (window as any).VideoEncoder?.isConfigSupported({ codec: "avc1.640028", width: 1080, height: 1920 }))?.supported));
  console.log("enc aac", await page.evaluate(async () => (await (window as any).AudioEncoder?.isConfigSupported({ codec: "mp4a.40.2", sampleRate: 48000, numberOfChannels: 1, bitrate: 128000 }))?.supported));
  console.log("dec hevc", await page.evaluate(async () => (await (window as any).VideoDecoder?.isConfigSupported({ codec: "hvc1.1.6.L120.90" }))?.supported));
});
