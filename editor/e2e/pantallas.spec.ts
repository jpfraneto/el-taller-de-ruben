// Screenshots of every screen at iPhone 15 size (for the design pass and the docs). Not a test of behavior.
import { test, devices } from "@playwright/test";
const OUT = new URL("../resultados/pantallas/", import.meta.url).pathname;
test.use({ ...devices["iPhone 15"] });
test("pantallas", async ({ page }) => {
  test.setTimeout(300_000);
  await page.goto("/editar/");
  await page.waitForTimeout(800);
  await page.screenshot({ path: OUT + "1-inicio.png" });
  await page.click("#b-privado");
  await page.screenshot({ path: OUT + "1b-privacidad.png", fullPage: true });
  await page.click("#b-privado");
  await page.setInputFiles("#f-elegir", new URL("../fixtures/horizontal-15.mp4", import.meta.url).pathname);
  await page.waitForTimeout(2500);
  await page.screenshot({ path: OUT + "2-revisar.png" });
  await page.click("#b-editar");
  await page.waitForTimeout(400);
  if (await page.locator("#permiso-modelo").isVisible()) { await page.screenshot({ path: OUT + "2b-permiso.png", fullPage: true }); await page.click("#b-bajar"); }
  let shot = false;
  for (let i = 0; i < 400 && !(await page.locator("#s-listo.activa").count()); i++) {
    if (!shot && (await page.locator("#paso").textContent())?.includes("armando")) { await page.waitForTimeout(600); await page.screenshot({ path: OUT + "3-trabajando.png" }); shot = true; }
    await page.waitForTimeout(150);
  }
  await page.waitForTimeout(1200);
  await page.screenshot({ path: OUT + "4-listo.png" });
  await page.click("#b-ajustar");
  await page.waitForTimeout(1500);
  await page.locator("#r-tiempo").fill("150");
  await page.waitForTimeout(800);
  await page.screenshot({ path: OUT + "5-ajustar.png", fullPage: true });
});
