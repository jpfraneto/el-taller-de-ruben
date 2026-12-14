// The editor's service worker: once a page has loaded, everything it needs (page, code, ONNX Runtime) is kept here,
// so editing works in airplane mode. Model files are kept by Transformers.js in its own cache ("transformers-cache").
// It never touches requests outside /editar/ and never sends anything anywhere.
const VERSION = "1797269839374";
const SHELL = "ruben-editor-" + VERSION;
const PRECACHE = ["./","assets/index-BYTivOw9.js","assets/index-XnYFxq_M.css","assets/media.worker-D0oGytmP.js","assets/transcribe.worker-q6Gx7KFW.js","assets/mediabunny-aac-encoder-ofSKgUf2.js","ort/ort-wasm-simd-threaded.asyncify.mjs","ort/ort-wasm-simd-threaded.mjs","index.html"];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(SHELL).then((c) => c.addAll(PRECACHE.map((f) => new URL(f, self.registration.scope).href))).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k.startsWith("ruben-editor-") && k !== SHELL).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

self.addEventListener("fetch", (e) => {
  const req = e.request;
  const url = new URL(req.url);
  if (req.method !== "GET" || url.origin !== location.origin || !url.pathname.startsWith(new URL(self.registration.scope).pathname)) return;
  if (url.pathname.includes("/modelos/")) return; // Transformers.js caches these itself
  // the page: fresh when online, the kept copy when not
  if (req.mode === "navigate") {
    e.respondWith(fetch(req).then((r) => { const c = r.clone(); caches.open(SHELL).then((s) => s.put(new URL("./", self.registration.scope).href, c)); return r; })
      .catch(() => caches.match(new URL("./", self.registration.scope).href)));
    return;
  }
  // code and wasm: kept copy first (hashed names never change), filled on first use
  e.respondWith(caches.match(req).then((hit) => hit || fetch(req).then((r) => {
    if (r.ok) { const c = r.clone(); caches.open(SHELL).then((s) => s.put(req, c)); }
    return r;
  })));
});
