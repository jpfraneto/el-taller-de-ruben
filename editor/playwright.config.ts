// End-to-end: the built editor served by the real door Worker (wrangler dev), driven in Google Chrome with the local
// test footage. Run `npm run build` first; `npm run e2e` starts the Worker itself.
import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "e2e",
  timeout: 15 * 60_000,
  workers: 1,
  reporter: [["list"]],
  use: {
    baseURL: process.env.E2E_URL ?? "http://127.0.0.1:8787",
    browserName: (process.env.PW_BROWSER as "chromium" | "webkit" | "firefox") ?? "chromium",
    channel: process.env.PW_BROWSER ? undefined : process.env.PW_CHANNEL ?? "chrome",
    headless: process.env.HEADED ? false : true,
    acceptDownloads: true,
    launchOptions: process.env.PW_BROWSER ? {} : { args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", "--enable-unsafe-webgpu"] },
  },
  webServer: process.env.E2E_URL ? undefined : {
    command: "npx wrangler dev --port 8787 --ip 127.0.0.1",
    cwd: "../puerta",
    url: "http://127.0.0.1:8787/editar/",
    reuseExistingServer: true,
    timeout: 60_000,
  },
});
