// The editor's screen: one owner, one video, one button. Every message shown while working is tied to work that is
// actually happening (listen → download the ear once → write the subtitles → take out the pauses → put it together).
import "./guard";
import "./ui.css";
import { detect, canEdit, type Capabilities } from "./capabilities";
import { Rpc, RpcError, type RpcProgress } from "./rpc";
import { analyzeEnergy, speechRegions, type EnergyAnalysis } from "./silence";
import { decide, type DecideReport } from "./decide";
import { transcriptionWindows } from "./windows";
import { DEFAULT_MODEL, MODELS, modelCached, forgetModels, type SpeechModel } from "./models";
import { captionsOnOutput, outputDuration, type EditDecisionList, type EdlWord } from "./edl";
import { Recorder } from "./recorder";
import { EdlPreview } from "./preview";
import { clearWork, loadWork, persist, saveWork, type Work } from "./store";
import { Resampler } from "./resample";
import type { ProbeResult, DecodedAudio } from "./media";
import { align, decodeHuella, planUrl, reelEdl, reelLength, rehop, validatePlan, SAME_VIDEO, type Plan } from "./plan";

const MAX_SECONDS = 60;
const PLAN_MAX_SECONDS = 15 * 60; // a video Rubén planned: the original is heard whole (the reels can be anywhere in it)
const BASE = new URL("./", location.href).href; // …/editar/
const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

// ── state ─────────────────────────────────────────────────────────────────────
let caps: Capabilities;
let media: Rpc | null = null;
let ear: Rpc | null = null;
let work: Work | null = null;
let probeInfo: (ProbeResult & { output: { width: number; height: number } | null }) | null = null;
let energy: EnergyAnalysis | null = null;
let report: DecideReport | null = null;
let resultUrl = "", originalUrl = "";
let busy: AbortController | null = null;
let modelKey: SpeechModel["key"] = (localStorage.getItem("ruben.modelo") as SpeechModel["key"]) || DEFAULT_MODEL;
let wantCaptions = true;
let lastCut = { minPause: 0.55 };
let decodedAudio: DecodedAudio | null = null;
let subject: { x: number; y: number } | null = null;
const timings: Record<string, number> = {};
(window as any).__ruben = { timings, get edl() { return work?.edl; }, get report() { return report; } }; // for the benchmark

const mediaRpc = () => (media ??= new Rpc(new Worker(new URL("./workers/media.worker.ts", import.meta.url), { type: "module" })));
const earRpc = () => (ear ??= new Rpc(new Worker(new URL("./workers/transcribe.worker.ts", import.meta.url), { type: "module" })));

// ── screens ───────────────────────────────────────────────────────────────────
function show(id: string) {
  document.querySelectorAll(".pantalla").forEach((s) => s.classList.toggle("activa", s.id === "s-" + id));
  document.body.dataset.pantalla = id;
  window.scrollTo(0, 0);
}

const mb = (b: number) => (b / 1e6 >= 10 ? Math.round(b / 1e6) : (b / 1e6).toFixed(1)) + " MB";
const secs = (s: number) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, "0")}`;
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** Plain words for whatever went wrong. Never a raw error. */
function explain(e: unknown): { title: string; text: string } {
  const code = e instanceof RpcError ? e.code : (e as any)?.code ?? (e as any)?.name;
  switch (code) {
    case "formato": return { title: "No pude abrir ese archivo", text: "No parece un video que este teléfono sepa leer. Prueba con otro, o grábate aquí mismo." };
    case "codec-video": return { title: "Este video viene en un formato que no conozco", text: "Este navegador no sabe leerlo. Si es del iPhone, prueba grabándote aquí mismo, o en Ajustes → Cámara → Formatos elige «Más compatible»." };
    case "codec-audio": return { title: "No pude escuchar el audio", text: "Este navegador no sabe leer el audio de este video. Prueba grabándote aquí mismo." };
    case "sin-video": return { title: "Ese archivo no tiene imagen", text: "Elige un video (no solo audio)." };
    case "memoria": return { title: "Al teléfono se le acabó la memoria", text: "Cierra otras apps y pestañas y probamos de nuevo. Tu video sigue guardado aquí." };
    case "exportar": return { title: "No pude guardar el video", text: "Este teléfono no logró armar el video final. Tu original sigue aquí; probemos otra vez." };
    case "espacio": return { title: "Tu teléfono tiene poco espacio", text: "Necesito un poco de espacio libre para armar el video. Borra algo (fotos, apps) y probamos de nuevo." };
    case "plan-vencido": return { title: "Este link ya no sirve", text: "Pídele a Rubén por WhatsApp que te lo mande de nuevo." };
    case "plan": return { title: "No pude traer tus reels", text: "Están en tu computador: tiene que estar prendido y con internet. Prueba de nuevo en un rato." };
    default: return { title: "Algo se trabó", text: "Tu video sigue guardado aquí, no se perdió nada. Probemos otra vez." };
  }
}

function fail(e: unknown, retry: () => void) {
  // the local console only (nothing here is ever sent anywhere); the message names the step that failed, never content
  console.warn("[ruben]", (e as any)?.code ?? (e as any)?.name ?? "error", String((e as any)?.message ?? "").slice(0, 300));
  const { title, text } = explain(e);
  $("error-titulo").textContent = title;
  $("error-texto").textContent = text;
  $("b-reintentar").onclick = retry;
  show("error");
}

// ── start ─────────────────────────────────────────────────────────────────────
async function init() {
  caps = await detect();
  diag();
  if ("serviceWorker" in navigator && location.protocol === "https:" || location.hostname === "127.0.0.1" || location.hostname === "localhost") {
    navigator.serviceWorker?.register(new URL("sw.js", BASE).href, { scope: BASE }).catch(() => {});
  }
  if (!canEdit(caps)) {
    const p = $("no-se-puede");
    p.hidden = false;
    p.textContent = "Este navegador todavía no me deja editar video aquí en el teléfono. En iPhone usa Safari con iOS 17 o más nuevo; en Android, Chrome. En el computador, Chrome, Edge o Safari al día.";
    $("b-grabar").setAttribute("disabled", "");
    $("b-elegir").classList.add("apagado");
    return;
  }
  if (!caps.camera) $("b-grabar").hidden = true;
  const fromRuben = planUrl(location.hash, import.meta.env.DEV);
  if (fromRuben) return openPlan(fromRuben);
  const saved = await loadWork();
  if (saved?.original) {
    $("seguir").hidden = false;
    $("b-seguir").onclick = () => resume(saved);
    $("b-descartar").onclick = async () => { await clearWork(); $("seguir").hidden = true; };
  }
  updateOfflineNote();
}

async function updateOfflineNote() {
  const ok = await modelCached(MODELS[modelKey], BASE);
  $("sin-internet").textContent = ok ? "Ya tienes todo lo necesario: puedes editar sin internet, en modo avión." : "";
}

function diag() {
  const c = caps;
  const yes = (b: boolean) => (b ? "sí" : "no");
  $("diag").textContent = [
    `video (WebCodecs): ${yes(c.videoCodecs)}`, `audio (WebCodecs): ${yes(c.audioDecoder)}${c.audioDecoder ? "" : " → Web Audio"}`,
    `dibujo en segundo plano: ${yes(c.offscreen)}`, `cámara: ${yes(c.camera)}`, `WebGPU: ${yes(c.webgpu)}`,
    `varios núcleos (aislado): ${yes(c.isolated)}`, `compartir archivos: ${yes(c.shareFiles)}`,
    `espacio libre: ${c.storageFreeMB === null ? "?" : c.storageFreeMB + " MB"}`, `memoria: ${c.memoryGB ?? "?"} GB`,
  ].join("\n");
  const sel = $<HTMLSelectElement>("sel-modelo");
  sel.innerHTML = "";
  for (const m of Object.values(MODELS)) {
    const o = document.createElement("option");
    o.value = m.key; o.textContent = `${m.label} (${mb(m.bytes)})`; o.selected = m.key === modelKey;
    sel.append(o);
  }
}

// ── getting a video ───────────────────────────────────────────────────────────
async function take(file: Blob, name: string) {
  cleanupResult();
  energy = null; report = null; decodedAudio = null; subject = null;
  work = { id: "actual", original: file, name, created: Date.now() };
  const saved = await saveWork(work);
  if (!saved) console.warn("[ruben] no se pudo guardar el original en el dispositivo");
  $("sin-copia").hidden = saved;
  persist();
  await review();
}

async function resume(saved: Work) {
  work = saved;
  cleanupResult();
  if (saved.result && saved.edl) {
    await review(false);
    await showResult(saved.result, saved.edl);
  } else await review();
}

async function review(go = true) {
  if (!work) return;
  if (originalUrl) URL.revokeObjectURL(originalUrl);
  originalUrl = URL.createObjectURL(work.original);
  const v = $<HTMLVideoElement>("v-original");
  v.src = originalUrl;
  $("info-original").textContent = "";
  $("permiso-modelo").hidden = true;
  $("acciones-revisar").hidden = false;
  if (go) show("revisar");
  try {
    probeInfo = await mediaRpc().call("probe", { file: work.original });
  } catch (e) {
    return fail(e, () => show("inicio"));
  }
  const p = probeInfo!;
  if (!p.video) return fail({ code: "sin-video" }, () => show("inicio"));
  if (!p.video.canDecode) return fail({ code: "codec-video" }, () => show("inicio"));
  if (!p.output) return fail({ code: "exportar" }, () => show("inicio"));
  work.duration = p.duration;
  const parts = [`Dura ${secs(p.duration)}.`];
  if (p.duration > MAX_SECONDS + 1) parts.push(`Por ahora edito hasta un minuto: voy a usar el primer minuto.`);
  if (!p.audio) parts.push("No tiene sonido, así que no hay pausas que sacar ni subtítulos.");
  $("info-original").textContent = parts.join(" ");
}

// ── recording ─────────────────────────────────────────────────────────────────
const recorder = new Recorder();
async function openCamera() {
  show("grabar");
  const v = $<HTMLVideoElement>("v-camara");
  v.classList.toggle("trasera", recorder.facing === "environment");
  try {
    await recorder.open(v);
  } catch (e: any) {
    recorder.close();
    show("inicio");
    const p = $("no-se-puede");
    p.hidden = false;
    p.textContent = e?.name === "NotAllowedError"
      ? "No me diste permiso para usar la cámara. Puedes darlo en los ajustes del navegador, o grabarte con la cámara del teléfono y elegir el video."
      : "No pude abrir la cámara. Puedes grabarte con la cámara del teléfono y después elegir el video.";
  }
}

async function toggleRecording() {
  const b = $("b-disparar"), clock = $("reloj");
  if (!recorder.recording) {
    b.classList.add("grabando");
    clock.classList.add("grabando");
    $("b-girar").hidden = true;
    recorder.start((s) => { clock.innerHTML = `${secs(Math.min(s, MAX_SECONDS))} <span>/ 1:00</span>`; }, MAX_SECONDS, () => toggleRecording());
    return;
  }
  b.classList.remove("grabando");
  clock.classList.remove("grabando");
  $("b-girar").hidden = false;
  const rec = await recorder.stop();
  recorder.close();
  clock.innerHTML = `0:00 <span>/ 1:00</span>`;
  const ext = rec.mime.includes("webm") ? "webm" : "mp4";
  await take(rec.blob, `grabacion.${ext}`);
}

// ── the edit ──────────────────────────────────────────────────────────────────
const steps = { el: () => $("hecho") };
function step(text: string, detail = "", fraction: number | null = null) {
  $("paso").textContent = text;
  $("detalle").textContent = detail;
  if (fraction !== null) $<HTMLElement>("avance").style.width = `${Math.round(Math.min(1, fraction) * 100)}%`;
}
function done(text: string, skipped = false) {
  const li = document.createElement("li");
  li.textContent = text;
  if (skipped) li.className = "salto";
  steps.el().append(li);
}

let wakeLock: any = null;
async function keepAwake(on: boolean) {
  try {
    if (on && caps.wakeLock && !wakeLock) wakeLock = await (navigator as any).wakeLock.request("screen");
    if (!on && wakeLock) { await wakeLock.release(); wakeLock = null; }
  } catch { wakeLock = null; }
}
document.addEventListener("visibilitychange", () => { if (!document.hidden && busy) keepAwake(true); });

async function startEdit() {
  if (!work || !probeInfo) return;
  if (probeInfo.audio && wantCaptions && !(await modelCached(MODELS[modelKey], BASE))) {
    $("peso-modelo").textContent = mb(MODELS[modelKey].bytes);
    $("permiso-modelo").hidden = false;
    $("acciones-revisar").hidden = true;
    return;
  }
  await runEdit();
}

/** Audio for browsers without WebCodecs' AudioDecoder: Web Audio decodes the whole (≤ 60 s) track at once. */
async function webAudioDecode(file: Blob, limit = MAX_SECONDS): Promise<DecodedAudio> {
  const Ctx = (window as any).OfflineAudioContext || (window as any).webkitOfflineAudioContext;
  const ctx = new Ctx(1, 1, 48000);
  const buf: AudioBuffer = await ctx.decodeAudioData(await file.arrayBuffer());
  const planes = Array.from({ length: Math.min(2, buf.numberOfChannels) }, (_, c) => buf.getChannelData(c).slice(0, Math.ceil(Math.min(buf.duration, limit) * buf.sampleRate)));
  return { sampleRate: buf.sampleRate, planes };
}

async function runEdit() {
  if (!work || !probeInfo) return;
  const p = probeInfo;
  busy = new AbortController();
  const signal = busy.signal;
  steps.el().innerHTML = "";
  show("trabajo");
  keepAwake(true);
  const end = Math.min(p.duration, MAX_SECONDS);
  const t0 = performance.now();
  let hidden = false;
  const onHide = () => { if (document.hidden) hidden = true; };
  document.addEventListener("visibilitychange", onHide);
  try {
    // where the subject is, in parallel (only matters when the source isn't already vertical)
    const v = p.video!;
    const findingSubject = !subject && v.width / v.height > 0.6
      ? mediaRpc().call<{ x: number; y: number } | null>("subject", { file: work.original, end }, { signal }).then((s) => { subject = s; (window as any).__ruben.subject = s; }).catch((e) => console.warn("[ruben] sin sujeto:", e?.code, String(e?.message).slice(0, 200)))
      : Promise.resolve();
    // 1 · listen
    if (p.audio && (!work.pcm || work.range?.[1] !== end)) {
      step("Estoy escuchando lo que dijiste…", "", 0);
      const t = performance.now();
      if (!caps.audioDecoder || !p.audio.canDecode) {
        decodedAudio = await webAudioDecode(work.original);
        const r = new Resampler(decodedAudio.sampleRate);
        r.push(decodedAudio.planes);
        work.pcm = r.finish();
      } else {
        work.pcm = await mediaRpc().call<Float32Array>("listen", { file: work.original, start: 0, end }, {
          signal, onProgress: (q) => step("Estoy escuchando lo que dijiste…", "", q.done / q.total),
        });
      }
      work.range = [0, end];
      work.words = undefined;
      timings.listen = performance.now() - t;
      saveWork({ pcm: work.pcm, range: work.range, words: undefined, edl: undefined, result: undefined });
    }
    if (work.pcm) energy = analyzeEnergy(work.pcm, 16000);
    if (p.audio) done("Escuché lo que dijiste");

    // 2 · subtitles (download the ear once, then write)
    if (p.audio && wantCaptions && work.words === undefined && energy) {
      work.words = await transcribe(work.pcm!, energy, end, signal);
      saveWork({ words: work.words });
    }
    if (p.audio && wantCaptions) {
      if (work.words?.length) done(`Escribí ${plural(work.words.length, "palabra", "palabras")} para los subtítulos`);
      else if (work.words === null) done("Esta vez sin subtítulos (no pude preparar mi oído)", true);
      else done("No escuché palabras para los subtítulos", true);
    }

    await findingSubject;
    // 3 · pauses → decisions
    if (p.audio) step("Estoy sacando las pausas largas…", "", 1);
    makeEdl();
    if (p.audio) {
      if (report!.removed >= 0.5) done(`Saqué ${Math.round(report!.removed)} segundos de pausas`);
      else if (report!.speechFound) done("Casi no había pausas que sacar");
      else done("No escuché voz, así que dejé el video entero", true);
    }

    // 4 · render
    await renderNow(signal, hidden);
    timings.total = performance.now() - t0;
  } catch (e: any) {
    if (e?.code === "cancelado" || signal.aborted) { show("revisar"); return; }
    // the screen went off mid-way (iOS stops the work): what's done is kept, so trying again picks up from there
    if (hidden) { fail({ code: "interrumpido" }, () => runEdit()); $("error-titulo").textContent = "Se interrumpió cuando se apagó la pantalla"; $("error-texto").textContent = "Lo que ya estaba hecho quedó guardado. Sigo desde ahí si le das a «Probar otra vez» (y deja la pantalla prendida)."; return; }
    fail(e, () => runEdit());
  } finally {
    document.removeEventListener("visibilitychange", onHide);
    busy = null;
    keepAwake(false);
  }
}

async function transcribe(pcm: Float32Array, en: EnergyAnalysis, end: number, signal: AbortSignal): Promise<EdlWord[] | null> {
  const m = MODELS[modelKey];
  const rpc = earRpc();
  try {
    const cached = await modelCached(m, BASE);
    step(cached ? "Estoy preparando mi oído…" : "Estoy bajando mi oído para entenderte (solo esta vez)…", "", 0);
    let t = performance.now();
    await rpc.call("load", { model: modelKey, base: BASE, device: "wasm" }, {
      signal,
      onProgress: (q: RpcProgress) => {
        if (q.stage === "download") step("Estoy bajando mi oído para entenderte (solo esta vez)…", `${mb(q.done)} de ${mb(q.total)}`, q.done / q.total);
      },
    });
    timings.model = performance.now() - t;
    if (!cached) done("Bajé mi oído (ya no lo vuelvo a bajar)");
    updateOfflineNote();
    const speech = speechRegions(en);
    const windows = transcriptionWindows(speech, en, end);
    step("Estoy preparando los subtítulos…", "", 0);
    t = performance.now();
    const r = await rpc.call<{ words: EdlWord[] }>("transcribe", { pcm, windows }, {
      signal, onProgress: (q) => step("Estoy preparando los subtítulos…", "", q.done / Math.max(q.total, 0.01)),
    });
    timings.transcribe = performance.now() - t;
    return r.words;
  } catch (e: any) {
    if (e?.code === "cancelado" || signal.aborted) throw e;
    console.warn("[ruben] sin subtítulos:", e?.code ?? "error");
    // a broken ear never breaks the edit: the pauses and the vertical video still happen
    ear?.terminate(); ear = null;
    return null;
  }
}

function makeEdl(cut = lastCut) {
  if (!work || !probeInfo?.video || !probeInfo.output) return;
  const end = Math.min(probeInfo.duration, MAX_SECONDS);
  const prev = work.edl;
  const r = decide({
    source: { duration: probeInfo.duration, width: probeInfo.video.width, height: probeInfo.video.height },
    energy, words: work.words ?? null, range: [0, end],
    output: { ...probeInfo.output, fps: 30 },
    captions: wantCaptions, cut, face: subject,
  });
  // keep what the owner already chose by hand (framing, fixed words)
  if (prev) {
    r.edl.framing = prev.framing;
    if (prev.captions.length && work.words?.length) r.edl.captions = prev.captions;
    r.edl.style.captions = prev.style.captions && r.edl.captions.length > 0;
  }
  work.edl = r.edl;
  report = r.report;
}

async function renderNow(signal: AbortSignal, _hidden = false) {
  if (!work?.edl) return;
  const need = estimateBytes(work.edl);
  if (caps.storageFreeMB !== null && caps.storageFreeMB * 1e6 < need * 1.5) throw { code: "espacio" };
  step("Estoy armando tu video…", "", 0);
  const t = performance.now();
  const r = await mediaRpc().call<{ data: ArrayBuffer; duration: number; audioEncoder: string; ms: number; width: number; height: number }>(
    "render", { file: work.original, edl: work.edl, decodedAudio: decodedAudio ?? undefined },
    { signal, onProgress: (q) => step("Estoy armando tu video…", `${Math.round((q.done / q.total) * 100)}%`, q.done / q.total) },
  );
  timings.render = performance.now() - t;
  (window as any).__ruben.lastRender = { duration: r.duration, audioEncoder: r.audioEncoder, width: r.width, height: r.height, bytes: r.data.byteLength };
  const blob = new Blob([r.data], { type: "video/mp4" });
  work.result = blob;
  if (plan && planReel >= 0) { planEdls[planReel] = work.edl; planDone[planReel] = blob; }
  const ok = await saveWork({ edl: work.edl, result: blob, resultEdlJson: JSON.stringify(work.edl) });
  if (!ok) console.warn("[ruben] el resultado quedó solo en memoria");
  $("sin-copia-listo").hidden = ok;
  await showResult(blob, work.edl);
}

const estimateBytes = (edl: EditDecisionList) => outputDuration(edl) * (edl.output.width >= 1080 ? 6.3e6 : 3.8e6) / 8;

// ── result ────────────────────────────────────────────────────────────────────
function cleanupResult() {
  if (resultUrl) URL.revokeObjectURL(resultUrl);
  resultUrl = "";
}

async function showResult(blob: Blob, edl: EditDecisionList) {
  cleanupResult();
  resultUrl = URL.createObjectURL(blob);
  const v = $<HTMLVideoElement>("v-resultado");
  v.src = resultUrl;
  setTab("despues");
  const parts = [`Quedó de ${secs(outputDuration(edl))}`];
  if (report && report.removed >= 0.5) parts.push(`${Math.round(report.removed)} s menos de pausas`);
  const caps2 = edl.style.captions ? captionsOnOutput(edl).length : 0;
  if (caps2) parts.push(plural(caps2, "subtítulo", "subtítulos"));
  $("resumen").textContent = parts.join(" · ") + ".";
  $("b-compartir").hidden = !caps.shareFiles;
  $("pista-fotos").hidden = !(caps.shareFiles && /iPhone|iPad/.test(navigator.userAgent));
  $("b-edl").hidden = false;
  $("b-reels").hidden = !plan;
  $("b-nuevo").hidden = !!plan;
  show("listo");
}

function setTab(which: "antes" | "despues") {
  $("t-antes").classList.toggle("activo", which === "antes");
  $("t-despues").classList.toggle("activo", which === "despues");
  const v = $<HTMLVideoElement>("v-resultado");
  v.src = which === "antes" ? originalUrl : resultUrl;
  v.play().catch(() => {});
}

const fileName = () => `ruben-${new Date().toISOString().slice(0, 10)}.mp4`;

function saveVideo() {
  if (!work?.result) return;
  const a = document.createElement("a");
  a.href = resultUrl;
  a.download = fileName();
  document.body.append(a);
  a.click();
  a.remove();
}

async function shareVideo() {
  if (!work?.result) return;
  const file = new File([work.result], fileName(), { type: "video/mp4" });
  try { await navigator.share({ files: [file] }); } catch { /* the owner closed the sheet */ }
}

// ── adjust (live preview, no render) ──────────────────────────────────────────
let preview: EdlPreview | null = null;
let draft: EditDecisionList | null = null;

function openAdjust() {
  if (!work?.edl) return;
  draft = structuredClone(work.edl);
  const hidden = document.createElement("video");
  hidden.src = originalUrl;
  hidden.muted = false;
  const canvas = $<HTMLCanvasElement>("c-vista");
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  canvas.width = Math.round(270 * dpr) * 2; canvas.height = Math.round(canvas.width * 16 / 9 / 2) * 2;
  preview?.dispose();
  preview = new EdlPreview(hidden, canvas);
  hidden.addEventListener("loadeddata", () => { preview!.setEdl(draft!); }, { once: true });
  preview.onTime = (t, total) => { $<HTMLInputElement>("r-tiempo").value = String(Math.round((t / Math.max(total, 0.01)) * 1000)); };
  preview.onEnd = () => $("c-vista").parentElement!.classList.remove("reproduciendo");
  $("a-pausas").hidden = !!plan; // the plan's reels have their pauses taken out stretch by stretch (plan.ts)
  syncAdjustControls();
  fillTexts();
  show("ajustar");
}

function syncAdjustControls() {
  if (!draft) return;
  document.querySelectorAll<HTMLButtonElement>("[data-encuadre]").forEach((b) => b.classList.toggle("activo", b.dataset.encuadre === draft!.framing.mode));
  document.querySelectorAll<HTMLButtonElement>("[data-pausas]").forEach((b) => b.classList.toggle("activo", Number(b.dataset.pausas) === lastCut.minPause));
  document.querySelectorAll<HTMLButtonElement>("[data-subs]").forEach((b) => b.classList.toggle("activo", (b.dataset.subs === "1") === draft!.style.captions));
  document.querySelectorAll<HTMLButtonElement>("[data-subs]").forEach((b) => (b.disabled = !draft!.captions.length));
  $<HTMLInputElement>("r-zoom").value = String(Math.round(draft.framing.zoom * 100));
  $("n-arrastra").hidden = draft.framing.mode !== "fill";
  preview?.setEdl(draft);
}

function fillTexts() {
  const box = $("textos");
  box.innerHTML = "";
  if (!draft?.captions.length) { $("d-textos").hidden = true; return; }
  $("d-textos").hidden = false;
  draft.captions.forEach((c, i) => {
    const input = document.createElement("input");
    input.value = c.text;
    input.setAttribute("aria-label", `Subtítulo ${i + 1}`);
    input.addEventListener("change", () => {
      const words = input.value.trim().split(/\s+/).filter(Boolean);
      if (!words.length) return;
      const cap = draft!.captions[i];
      // same number of words keeps each word's time; a different number spreads them evenly over the same span
      if (cap.words && cap.words.length === words.length) cap.words = cap.words.map((w, k) => ({ ...w, text: words[k] }));
      else {
        const span = (cap.end - cap.start) / words.length;
        cap.words = words.map((text, k) => ({ text, start: cap.start + k * span, end: cap.start + (k + 1) * span }));
      }
      cap.text = words.join(" ");
      preview?.setEdl(draft!);
      preview?.seek(captionsOnOutput(draft!).find((x) => x.text === cap.text)?.start ?? 0);
    });
    input.addEventListener("focus", () => {
      const out = captionsOnOutput(draft!).find((x) => Math.abs(x.text.length - c.text.length) < 4 && x.text.split(" ")[0] === c.text.split(" ")[0]);
      if (out) preview?.seek(out.start + 0.05);
    });
    box.append(input);
  });
}

function setupAdjust() {
  const canvas = $<HTMLCanvasElement>("c-vista");
  $("b-play").onclick = () => {
    if (!preview) return;
    if (preview.playing) { preview.pause(); canvas.parentElement!.classList.remove("reproduciendo"); }
    else { preview.play(); canvas.parentElement!.classList.add("reproduciendo"); }
  };
  canvas.onclick = () => $("b-play").click();
  $<HTMLInputElement>("r-tiempo").oninput = (e) => preview?.seek((Number((e.target as HTMLInputElement).value) / 1000) * preview.duration);
  document.querySelectorAll<HTMLButtonElement>("[data-encuadre]").forEach((b) => (b.onclick = () => { draft!.framing.mode = b.dataset.encuadre as "fill" | "fit"; syncAdjustControls(); }));
  document.querySelectorAll<HTMLButtonElement>("[data-subs]").forEach((b) => (b.onclick = () => { draft!.style.captions = b.dataset.subs === "1"; syncAdjustControls(); }));
  document.querySelectorAll<HTMLButtonElement>("[data-pausas]").forEach((b) => (b.onclick = () => {
    lastCut = { minPause: Number(b.dataset.pausas) };
    const keep = { framing: draft!.framing, captions: draft!.captions, style: draft!.style };
    makeEdl(lastCut);
    draft = { ...structuredClone(work!.edl!), ...structuredClone(keep) };
    work!.edl = undefined; // the saved decisions are replaced only when the owner saves
    syncAdjustControls();
  }));
  $<HTMLInputElement>("r-zoom").oninput = (e) => { draft!.framing.zoom = Number((e.target as HTMLInputElement).value) / 100; preview?.setEdl(draft!); };
  // drag to move the framing (fill): the picture follows the finger
  let drag: { x: number; y: number; cx: number; cy: number } | null = null;
  canvas.addEventListener("pointerdown", (e) => { if (draft?.framing.mode === "fill") { drag = { x: e.clientX, y: e.clientY, cx: draft.framing.centerX, cy: draft.framing.centerY }; canvas.setPointerCapture(e.pointerId); } });
  canvas.addEventListener("pointermove", (e) => {
    if (!drag || !draft) return;
    const r = canvas.getBoundingClientRect();
    const sw = draft.source.width, sh = draft.source.height;
    // a drag across the whole preview moves the window by its own width
    const winW = Math.min(1, (sh * 9 / 16) / sw) / draft.framing.zoom, winH = Math.min(1, (sw * 16 / 9) / sh) / draft.framing.zoom;
    draft.framing.centerX = Math.min(1, Math.max(0, drag.cx - ((e.clientX - drag.x) / r.width) * winW));
    draft.framing.centerY = Math.min(1, Math.max(0, drag.cy - ((e.clientY - drag.y) / r.height) * winH));
    preview?.setEdl(draft);
  });
  canvas.addEventListener("pointerup", (e) => { if (drag && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) > 6) e.stopPropagation(); drag = null; });
  $("b-aplicar").onclick = async () => {
    if (!draft || !work) return;
    preview?.pause();
    work.edl = draft;
    busy = new AbortController();
    steps.el().innerHTML = "";
    show("trabajo");
    keepAwake(true);
    try { await renderNow(busy.signal); }
    catch (e: any) { if (e?.code === "cancelado") openAdjust(); else fail(e, () => $("b-aplicar").click()); }
    finally { busy = null; keepAwake(false); }
  };
  $("b-volver").onclick = () => {
    preview?.pause();
    if (!work!.edl) work!.edl = JSON.parse(work!.resultEdlJson ?? "null") ?? draft;
    show("listo");
  };
}

// ── Rubén's reels (a link from the owner's chat: the plan comes from their computer, the original from here) ──────
let plan: Plan | null = null;
let planEdls: EditDecisionList[] = [];
let planDone: (Blob | null)[] = [];
let planReel = -1;
let planMatch: { offset: number; score: number } | null = null;

async function openPlan(url: string) {
  $("sub").textContent = "te armó tus reels";
  show("plan");
  try {
    const r = await fetch(url, { mode: "cors", credentials: "omit", cache: "no-store", referrerPolicy: "no-referrer" });
    if (r.status === 404 || r.status === 410) throw { code: "plan-vencido" };
    if (!r.ok) throw { code: "plan" };
    plan = validatePlan(await r.json());
  } catch (e: any) {
    console.warn("[ruben] plan:", e?.code ?? e?.name ?? "error");
    return fail(e?.code ? e : { code: "plan" }, () => openPlan(url));
  }
  planEdls = []; planDone = plan.reels.map(() => null);
  $("plan-titulo").textContent = plan.reels.length === 1 ? "Te armé un reel" : `Te armé ${plan.reels.length} reels`;
  $("plan-texto").textContent = `De tu video «${plan.video.nombre}» (${secs(plan.video.duracion)}) que me mandaste por WhatsApp. ` +
    "WhatsApp lo comprime: para que salgan en calidad completa, elige el video original, el que grabaste, de tu galería. No sale de tu teléfono.";
  showPlanList();
}

function showPlanList() {
  if (!plan) return;
  const ol = $("plan-reels");
  ol.innerHTML = "";
  plan.reels.forEach((r, i) => {
    const li = document.createElement("li");
    li.className = planDone[i] ? "hecho" : "";
    const n = document.createElement("span"); n.className = "num"; n.textContent = planDone[i] ? "✓" : String(i + 1);
    const que = document.createElement("div"); que.className = "que";
    const b = document.createElement("b"); b.textContent = r.titulo;
    const sm = document.createElement("small"); sm.textContent = `unos ${Math.round(reelLength(r))} segundos`;
    que.append(b, sm);
    li.append(n, que);
    if (planEdls[i]) {
      const go = document.createElement("button");
      go.className = "boton" + (planDone[i] ? " suave" : "");
      go.textContent = planDone[i] ? "Ver" : "Armar";
      go.onclick = () => planDone[i] ? viewReel(i) : buildReel(i);
      li.append(go);
    }
    ol.append(li);
  });
  const ready = planEdls.length > 0;
  $("b-original").firstChild!.textContent = ready ? "Elegir otro original" : "Elegir el video original";
  $("b-original").classList.toggle("suave", ready);
  $("b-original").classList.toggle("grande", !ready);
  show("plan");
}

async function planOriginal(file: File) {
  if (!plan) return;
  cleanupResult();
  energy = null; report = null; decodedAudio = null; subject = null; planEdls = []; planDone = plan.reels.map(() => null); planMatch = null;
  $("plan-aviso").hidden = true; $("b-igual").hidden = true;
  work = { id: "actual", original: file, name: file.name, created: Date.now() };
  saveWork(work).then((ok) => { if (!ok) console.warn("[ruben] no se pudo guardar el original en el dispositivo"); });
  persist();
  if (originalUrl) URL.revokeObjectURL(originalUrl);
  originalUrl = URL.createObjectURL(file);
  busy = new AbortController();
  const signal = busy.signal;
  steps.el().innerHTML = "";
  show("trabajo");
  keepAwake(true);
  try {
    probeInfo = await mediaRpc().call("probe", { file });
    const p = probeInfo!;
    if (!p.video) throw { code: "sin-video" };
    if (!p.video.canDecode) throw { code: "codec-video" };
    if (!p.output) throw { code: "exportar" };
    const end = Math.min(p.duration, PLAN_MAX_SECONDS);
    if (p.audio) {
      step("Estoy escuchando tu video…", "", 0);
      if (!caps.audioDecoder || !p.audio.canDecode) {
        decodedAudio = await webAudioDecode(file, end);
        const r = new Resampler(decodedAudio.sampleRate);
        r.push(decodedAudio.planes);
        work.pcm = r.finish();
      } else {
        work.pcm = await mediaRpc().call<Float32Array>("listen", { file, start: 0, end }, {
          signal, onProgress: (q) => step("Estoy escuchando tu video…", "", q.done / q.total),
        });
      }
      work.range = [0, end];
      energy = analyzeEnergy(work.pcm!, 16000);
      done("Escuché tu video");
    }
    // is it the same video Rubén heard? (and where the copy starts in it)
    if (energy) {
      const copy = rehop(decodeHuella(plan.huella.db), plan.huella.hop, energy.hop);
      planMatch = align(copy, energy.db, energy.hop);
    } else planMatch = { offset: 0, score: Math.abs(p.duration - plan.video.duracion) < 1 ? 1 : 0 };
    (window as any).__ruben.match = planMatch;
    const v = p.video;
    if (v.width / v.height > 0.6) {
      step("Estoy buscando dónde estás en el cuadro…", "", 1);
      subject = await mediaRpc().call<{ x: number; y: number } | null>("subject", { file, end: Math.min(end, 60) }, { signal }).catch(() => null);
    }
    const source = { duration: p.duration, width: v.width, height: v.height };
    planEdls = plan.reels.map((_, i) => reelEdl(plan!, i, { source, output: { ...p.output!, fps: 30 }, energy, offset: planMatch!.offset, face: subject }));
    (window as any).__ruben.planEdls = planEdls;
    if (planMatch.score < SAME_VIDEO) {
      // probably another video: say so, and let the owner decide (they know what they picked)
      const keep = planEdls;
      planEdls = [];
      showPlanList();
      $("plan-aviso").textContent = `Este video no se parece al que me mandaste por WhatsApp («${plan.video.nombre}», ${secs(plan.video.duracion)}). ¿Seguro que es ese?`;
      $("plan-aviso").hidden = false;
      $("b-igual").hidden = false;
      $("b-igual").onclick = () => { planEdls = keep; $("plan-aviso").hidden = true; $("b-igual").hidden = true; showPlanList(); };
      return;
    }
    $("plan-titulo").textContent = "Listo, elige cuál armo";
    $("plan-texto").textContent = planMatch.offset > 0.3 || planMatch.offset < -0.3
      ? `Encontré tu video (el del chat empezaba ${Math.abs(planMatch.offset).toFixed(1)} s ${planMatch.offset > 0 ? "después" : "antes"}). Los armo de a uno, aquí en tu teléfono.`
      : "Encontré tu video. Los armo de a uno, aquí en tu teléfono, en calidad completa.";
    showPlanList();
  } catch (e: any) {
    if (e?.code === "cancelado" || signal.aborted) { showPlanList(); return; }
    fail(e, () => showPlanList());
  } finally {
    busy = null;
    keepAwake(false);
  }
}

async function buildReel(i: number) {
  if (!work || !planEdls[i]) return;
  planReel = i;
  work.edl = structuredClone(planEdls[i]);
  report = null;
  busy = new AbortController();
  steps.el().innerHTML = "";
  done(`Reel ${i + 1}: ${plan!.reels[i].titulo}`);
  show("trabajo");
  keepAwake(true);
  try { await renderNow(busy.signal); }
  catch (e: any) { if (e?.code === "cancelado") showPlanList(); else fail(e, () => buildReel(i)); }
  finally { busy = null; keepAwake(false); }
}

async function viewReel(i: number) {
  if (!work || !planDone[i]) return;
  planReel = i;
  work.edl = planEdls[i];
  work.result = planDone[i]!;
  report = null;
  await showResult(planDone[i]!, planEdls[i]);
}

// ── wiring ────────────────────────────────────────────────────────────────────
function wire() {
  $("b-grabar").onclick = openCamera;
  $("b-disparar").onclick = toggleRecording;
  $("b-girar").onclick = async () => { recorder.facing = recorder.facing === "user" ? "environment" : "user"; await openCamera(); };
  $("b-cancelar-grab").onclick = () => { recorder.close(); show("inicio"); };
  for (const id of ["f-elegir", "f-camara"]) {
    $<HTMLInputElement>(id).onchange = (e) => {
      const f = (e.target as HTMLInputElement).files?.[0];
      (e.target as HTMLInputElement).value = "";
      if (f) take(f, f.name);
    };
  }
  $("b-editar").onclick = () => { wantCaptions = true; startEdit(); };
  const closeConsent = () => { $("permiso-modelo").hidden = true; $("acciones-revisar").hidden = false; };
  $("b-bajar").onclick = () => { closeConsent(); runEdit(); };
  $("b-sin-subs").onclick = () => { closeConsent(); wantCaptions = false; if (work) work.words = undefined; runEdit(); };
  $("b-otro").onclick = () => show("inicio");
  $("b-cancelar").onclick = () => { busy?.abort(); };
  $("t-antes").onclick = () => setTab("antes");
  $("t-despues").onclick = () => setTab("despues");
  $("b-guardar").onclick = saveVideo;
  $("b-compartir").onclick = shareVideo;
  $("b-ajustar").onclick = openAdjust;
  $("b-nuevo").onclick = async () => { await clearWork(); work = null; cleanupResult(); show("inicio"); $("seguir").hidden = true; };
  $("b-inicio").onclick = () => show("inicio");
  $("b-privado").onclick = () => {
    const more = $("privado-mas");
    more.hidden = !more.hidden;
    $("b-privado").setAttribute("aria-expanded", String(!more.hidden));
  };
  $<HTMLSelectElement>("sel-modelo").onchange = (e) => {
    modelKey = (e.target as HTMLSelectElement).value as SpeechModel["key"];
    try { localStorage.setItem("ruben.modelo", modelKey); } catch { /* private mode */ }
    if (work) work.words = undefined;
    updateOfflineNote();
  };
  $("b-olvidar").onclick = async () => { await forgetModels(); ear?.terminate(); ear = null; updateOfflineNote(); };
  $<HTMLInputElement>("f-original").onchange = (e) => {
    const f = (e.target as HTMLInputElement).files?.[0];
    (e.target as HTMLInputElement).value = "";
    if (f) planOriginal(f);
  };
  $("b-reels").onclick = () => { preview?.pause(); showPlanList(); };
  $("b-edl").onclick = () => {
    if (!work?.edl) return;
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([JSON.stringify(work.edl, null, 1)], { type: "application/json" }));
    a.download = "decisiones.json";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };
  setupAdjust();
  window.addEventListener("pagehide", () => { recorder.close(); });
}

wire();
init();
