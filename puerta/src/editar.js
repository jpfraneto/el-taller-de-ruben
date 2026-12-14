// turuben.cl/editar (2026-12-13): el editor de video de Rubén, que corre entero en el teléfono (código en editor/).
// Aquí solo se sirve la página y se baja lo que necesita una vez (el modelo de voz, el wasm de ONNX Runtime), sin que
// la página pueda hablar con nadie más que con turuben.cl: la CSP solo deja conectar a 'self' y al computador del dueño
// (<nombre>.turuben.cl, para traer el plan de Rubén: palabras y tiempos, nada sube), y lo único que este servidor
// contesta en /editar son GET de archivos fijos. Nunca recibe nada del video: no hay a dónde mandarlo.
// También lo usa el servidor de desarrollo de editor/ (vite.config.ts), para probar lo mismo que sale a producción.

// La versión de ONNX Runtime que trae @huggingface/transformers (editor/package-lock.json); su wasm pesa más de lo que
// deja guardar Cloudflare por archivo (25 MiB), así que se trae de jsDelivr, fijo en esa versión.
export const ORT_VERSION = "1.31.0-dev.20260914-8d85527a0";
const ORT_WASM = /^ort-wasm-simd-threaded(\.asyncify)?\.wasm$/;

// Los modelos de voz que la página puede pedir, cada uno fijo en la revisión que probamos (editor/src/models.ts).
export const MODELOS = {
  "onnx-community/whisper-tiny_timestamped": "517244293732ee2d58139af5814231b7e6830a0d",
  "onnx-community/whisper-base_timestamped": "608c49e61301901684bc36cac8f74b95ff6b5a8e",
  "onnx-community/whisper-small_timestamped": "65caa70f294b46e1c33ff820aae6b16d048ab818",
};
const ARCHIVOS = /^(config|generation_config|preprocessor_config|tokenizer|tokenizer_config)\.json$|^onnx\/(encoder_model|decoder_model_merged)(_quantized|_fp16|_q4)?\.onnx$/;

export const CSP = [
  "default-src 'self'",
  "script-src 'self' 'wasm-unsafe-eval' blob:",
  "worker-src 'self' blob:",
  // the owner's own computer (<name>.turuben.cl): only to bring Rubén's plan for a video (editor/src/plan.ts)
  "connect-src 'self' blob: data: https://*.turuben.cl",
  "img-src 'self' blob: data:",
  "media-src 'self' blob:",
  "style-src 'self' 'unsafe-inline'",
  "font-src 'self'",
  "manifest-src 'self'",
  "object-src 'none'",
  "frame-src 'none'",
  "frame-ancestors 'none'",
  "base-uri 'none'",
  "form-action 'none'",
].join("; ");

/** Headers for everything under /editar: the privacy wall (CSP) and cross-origin isolation (threads for the model). */
export function cabeceras(h) {
  h.set("content-security-policy", CSP);
  h.set("cross-origin-opener-policy", "same-origin");
  h.set("cross-origin-embedder-policy", "require-corp");
  h.set("cross-origin-resource-policy", "same-origin");
  h.set("referrer-policy", "no-referrer");
  h.set("x-content-type-options", "nosniff");
  h.set("permissions-policy", "camera=(self), microphone=(self), geolocation=(), payment=(), usb=()");
  h.delete("set-cookie");
  return h;
}

// Pinned files never change, so the edge keeps them a year and the phone too.
async function traer(destino, tipo) {
  const r = await fetch(destino, { cf: { cacheEverything: true, cacheTtl: 31536000 }, redirect: "follow" });
  if (!r.ok) return new Response("no disponible", { status: 502, headers: cabeceras(new Headers({ "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" })) });
  const h = new Headers({ "content-type": tipo || r.headers.get("content-type") || "application/octet-stream", "cache-control": "public, max-age=31536000, immutable" });
  const largo = r.headers.get("content-length");
  if (largo) h.set("content-length", largo);
  return new Response(r.body, { status: 200, headers: cabeceras(h) });
}

/**
 * /editar/* → a Response, or null if the path isn't the editor's. `assets(request)` serves the built page
 * (env.ASSETS in the Worker); without it (the dev server) only the downloads are answered.
 */
export async function editar(request, assets) {
  const url = new URL(request.url);
  if (url.pathname !== "/editar" && !url.pathname.startsWith("/editar/")) return null;
  if (request.method !== "GET" && request.method !== "HEAD") return new Response(null, { status: 405, headers: cabeceras(new Headers({ allow: "GET, HEAD" })) });
  if (url.pathname === "/editar") return Response.redirect(`${url.origin}/editar/`, 301);

  // the page asks for "main" (Transformers.js 4.3 doesn't pass a revision for every file); here "main" is the pinned one
  const modelo = url.pathname.match(/^\/editar\/modelos\/(onnx-community\/[\w.-]+)\/resolve\/(main|[0-9a-f]{40})\/(.+)$/);
  if (modelo) {
    const [, repo, rev, archivo] = modelo;
    const fijo = MODELOS[repo];
    if (!fijo || (rev !== "main" && rev !== fijo) || !ARCHIVOS.test(archivo)) return new Response("no", { status: 404, headers: cabeceras(new Headers()) });
    return traer(`https://huggingface.co/${repo}/resolve/${fijo}/${archivo}`, archivo.endsWith(".json") ? "application/json" : "application/octet-stream");
  }
  const ort = url.pathname.match(/^\/editar\/ort\/(.+)$/);
  if (ort && ORT_WASM.test(ort[1])) return traer(`https://cdn.jsdelivr.net/npm/onnxruntime-web@${ORT_VERSION}/dist/${ort[1]}`, "application/wasm");
  if (!assets) return null;

  const r = await assets(request);
  const h = cabeceras(new Headers(r.headers));
  // hashed build files never change; the page and the service worker are always checked
  if (/\/editar\/assets\//.test(url.pathname)) h.set("cache-control", "public, max-age=31536000, immutable");
  // no-transform: Cloudflare doesn't inject its analytics beacon into the page (a third-party script, blocked by the CSP
  // anyway, but the page shouldn't even try)
  else h.set("cache-control", "no-cache, no-transform");
  return new Response(r.body, { status: r.status, headers: h });
}
