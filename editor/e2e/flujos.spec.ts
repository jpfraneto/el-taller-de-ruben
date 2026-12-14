// The other ways through: recording with the page's own camera (Chrome's fake camera), and cancelling halfway.
import { test, expect } from "@playwright/test";

test("record in the page → edit → MP4", async ({ page, browserName }) => {
  test.skip(browserName !== "chromium", "fake camera flags are Chrome's");
  await page.goto("/editar/");
  await page.click("#b-grabar");
  await expect(page.locator("#s-grabar.activa")).toBeVisible();
  await page.waitForFunction(() => (document.getElementById("v-camara") as HTMLVideoElement).readyState >= 2);
  await page.click("#b-disparar");
  await page.waitForTimeout(4200);
  await page.click("#b-disparar");
  await expect(page.locator("#info-original")).toContainText("Dura 0:0", { timeout: 20_000 });
  await page.click("#b-editar");
  await page.waitForTimeout(400);
  if (await page.locator("#permiso-modelo").isVisible()) await page.click("#b-sin-subs");
  await expect(page.locator("#s-listo.activa")).toBeVisible({ timeout: 120_000 });
  const r = await page.evaluate(() => (window as any).__ruben.lastRender);
  expect(r.width).toBe(1080);
  expect(r.bytes).toBeGreaterThan(10_000);
});

test("cancel while putting it together, then edit again", async ({ page }) => {
  await page.goto("/editar/");
  await page.setInputFiles("#f-elegir", new URL("../fixtures/vertical-60.mp4", import.meta.url).pathname);
  await expect(page.locator("#info-original")).toContainText("Dura", { timeout: 20_000 });
  await page.click("#b-editar");
  await page.waitForTimeout(400);
  if (await page.locator("#permiso-modelo").isVisible()) await page.click("#b-sin-subs");
  await expect(page.locator("#paso")).toHaveText("Estoy armando tu video…", { timeout: 60_000 });
  await page.waitForTimeout(500);
  await page.click("#b-cancelar");
  await expect(page.locator("#s-revisar.activa")).toBeVisible({ timeout: 10_000 });
  await page.click("#b-editar");
  await page.waitForTimeout(400);
  if (await page.locator("#permiso-modelo").isVisible()) await page.click("#b-sin-subs");
  await expect(page.locator("#s-listo.activa")).toBeVisible({ timeout: 120_000 });
});

test("a reload keeps the work: «Seguir» brings back the finished video", async ({ page }) => {
  await page.goto("/editar/");
  await page.setInputFiles("#f-elegir", new URL("../fixtures/vertical-15.mp4", import.meta.url).pathname);
  await expect(page.locator("#info-original")).toContainText("Dura", { timeout: 20_000 });
  await page.click("#b-editar");
  await page.waitForTimeout(400);
  if (await page.locator("#permiso-modelo").isVisible()) await page.click("#b-sin-subs");
  await expect(page.locator("#s-listo.activa")).toBeVisible({ timeout: 120_000 });
  await page.reload();
  await expect(page.locator("#seguir")).toBeVisible();
  await page.click("#b-seguir");
  await expect(page.locator("#s-listo.activa")).toBeVisible({ timeout: 20_000 });
  await expect(page.locator("#resumen")).toContainText("Quedó de");
});
