// Builds the editor into the door (puerta/puerta/editar/, served at turuben.cl/editar by puerta/src/worker.js).
// The dev server answers like the Worker: same privacy headers, same pinned downloads (puerta/src/editar.js).
import { defineConfig, type Plugin } from "vite";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Readable } from "node:stream";
// @ts-expect-error plain JS module shared with the Worker
import { editar, cabeceras } from "../puerta/src/editar.js";

const ORT_DIR = new URL("./node_modules/onnxruntime-web/dist/", import.meta.url);
const ORT_LOADERS = ["ort-wasm-simd-threaded.mjs", "ort-wasm-simd-threaded.asyncify.mjs"];

function puerta(): Plugin {
  return {
    name: "puerta",
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        const url = new URL(req.url ?? "/", "http://127.0.0.1");
        // headers from the Worker on every response (the dev page gets the same CSP and isolation)
        const h = cabeceras(new Headers());
        // (here a pretend owner's computer on this machine may serve the plan: npm run e2e)
        h.forEach((v, k) => { if (k !== "cache-control") res.setHeader(k, k === "content-security-policy" ? v.replace("connect-src 'self'", "connect-src 'self' http://127.0.0.1:*") : v); });
        const loader = url.pathname.match(/^\/editar\/ort\/(.+\.mjs)$/);
        if (loader && ORT_LOADERS.includes(loader[1])) {
          res.setHeader("content-type", "text/javascript");
          return res.end(readFileSync(new URL(loader[1], ORT_DIR)));
        }
        const r: Response | null = await editar(new Request(url, { method: req.method }), null);
        if (!r) return next();
        res.statusCode = r.status;
        r.headers.forEach((v, k) => res.setHeader(k, v));
        if (!r.body) return res.end();
        Readable.fromWeb(r.body as any).pipe(res);
      });
    },
    // ONNX Runtime's small loaders ship with the page; the big wasm comes through /editar/ort/ (editar.js)
    generateBundle(_opts, bundle) {
      // Transformers.js points at ONNX Runtime's 27 MB wasm, which Vite would copy in (and Cloudflare can't host);
      // the worker loads it from /editar/ort/ instead (wasmPaths), so the copy is dropped
      for (const k of Object.keys(bundle)) if (k.endsWith(".wasm")) delete bundle[k];
      for (const f of ORT_LOADERS) this.emitFile({ type: "asset", fileName: `ort/${f}`, source: readFileSync(new URL(f, ORT_DIR)) });
    },
    // the service worker precaches exactly what this build produced
    writeBundle(opts, bundle) {
      const files = Object.keys(bundle).filter((f) => !f.endsWith(".map") && f !== "sw.js");
      const sw = readFileSync(new URL("./src/sw.js", import.meta.url), "utf8")
        .replace("self.__PRECACHE__", JSON.stringify(["./", ...files]))
        .replace("__VERSION__", String(Date.now()));
      writeFileSync(join(opts.dir!, "sw.js"), sw);
    },
  };
}

export default defineConfig({
  base: "/editar/",
  plugins: [puerta()],
  worker: { format: "es" },
  build: {
    outDir: "../puerta/puerta/editar",
    emptyOutDir: true,
    target: "es2022",
    chunkSizeWarningLimit: 3000,
  },
  optimizeDeps: { exclude: ["@huggingface/transformers"] },
  server: { port: 5199, strictPort: true },
});
