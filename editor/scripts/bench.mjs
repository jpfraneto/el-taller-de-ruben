// Repeatable benchmark: the full e2e suite in Chrome and in WebKit on this computer, then one table
// (resultados/benchmark.md). Times are measured inside the page (performance.now around each real step).
// Usage: npm run build && npm run bench   (BROWSERS=chrome,webkit by default)
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import os from "node:os";

const browsers = (process.env.BROWSERS ?? "chrome,webkit").split(",");
const root = new URL("../", import.meta.url).pathname;
const rows = [];
for (const b of browsers) {
  const env = { ...process.env, ...(b === "chrome" ? {} : { PW_BROWSER: b }) };
  try { execFileSync("npx", ["playwright", "test", "e2e/editor.spec.ts"], { cwd: root, env, stdio: "inherit" }); }
  catch { console.error(`(${b}: some tests failed; the table shows what finished)`); }
  const f = `${root}resultados/${b}/informe.json`;
  if (!existsSync(f)) continue;
  const d = JSON.parse(readFileSync(f, "utf8"));
  for (const [k, v] of Object.entries(d)) {
    if (!v.timings?.render) continue;
    const t = v.timings, s = (x) => (x ? (x / 1000).toFixed(1) : "–");
    const src = k === "primera" ? "vertical-30.mp4 (1ª vez)" : k;
    rows.push(`| ${b} | ${src} | ${s(t.total)} | ${s(t.listen)} | ${s(t.model)} | ${s(t.transcribe)} | ${s(t.render)} | ${v.probe?.video?.duration?.toFixed(1) ?? "–"} | ${v.render ? (v.render.bytes / 1e6).toFixed(1) : "–"} | ${v.captions ? (v.captions.wer * 100).toFixed(1) + " %" : "–"} | ${v.captions ? Math.round(v.captions.meanOnsetError * 1000) + " ms" : "–"} | ${v.maxSkew !== undefined ? Math.round(v.maxSkew * 1000) + " ms" : "–"} |`);
  }
}
const md = `# Benchmark del editor (${new Date().toISOString().slice(0, 16).replace("T", " ")})

Equipo: ${os.cpus()[0]?.model ?? "?"} · ${Math.round(os.totalmem() / 2 ** 30)} GB · ${os.platform()} ${os.release()}
Material: \`npm run fixtures\` (voz sintética de macOS con pausas conocidas). Segundos medidos dentro de la página.
«modelo» = cargar el oído (la 1ª vez incluye bajar ~80 MB por wrangler dev desde Hugging Face).

| navegador | video | total s | escuchar | modelo | transcribir | armar | salida s | MB | WER | inicio subtítulo | desfase A/V máx |
|---|---|---|---|---|---|---|---|---|---|---|---|
${rows.join("\n")}
`;
writeFileSync(`${root}resultados/benchmark.md`, md);
console.log(md);
