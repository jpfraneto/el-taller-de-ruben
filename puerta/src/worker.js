// turuben.cl (2026-11-28, Rubén's new name: "tu Rubén"; eltallerderuben.cl before): Rubén's door (JP, 2026-11-18: Rubén is back, with a face; 2026-11-26: open, anyone pastes the line).
// "/" is the door (puerta/), "/instalar" is the one-line installer, /taller/* the package and its signed version (publicar.sh),
// reports go to jpfraneto.com, the rest of the old door (/espacio, /dominio, /pin…) to eltallerconjp,
// and each <marca>.eltallerderuben.cl to its prototype on <marca>.jpfraneto.com.
// staging.turuben.cl (wrangler env "staging"): the same site before it goes live, so JP sees the page, the OG
// preview and everything from his phone. It answers like the root domain and is never indexed.
import { editar } from "./editar.js";

export default {
  async fetch(request, env) {
    const r = await responder(request, env);
    if (!new URL(request.url).hostname.startsWith("staging.")) return r;
    const h = new Headers(r.headers);
    h.set("x-robots-tag", "noindex, nofollow");
    // OG tags need absolute URLs: point them at staging, so the preview shows the image being tested, not the live one.
    if (!(h.get("content-type") || "").includes("text/html")) return new Response(r.body, { status: r.status, headers: h });
    h.delete("content-length");
    const html = (await r.text()).replaceAll("https://turuben.cl/", "https://staging.turuben.cl/");
    return new Response(html, { status: r.status, headers: h });
  },
};

async function responder(request, env) {
  {
    const url = new URL(request.url);
    const host = url.hostname.replace(/^staging\./, "");
    const sub = /eltallerderuben\.(cl|jpfraneto\.com)$/.test(host) ? host.replace(/\.?eltallerderuben\.(cl|jpfraneto\.com)$/, "") : "";
    const resto = url.pathname + url.search;
    if (sub && sub !== "www") return Response.redirect(`https://${sub}.jpfraneto.com${resto}`, 301);
    if (url.hostname.startsWith("www.")) return Response.redirect(`https://${host.slice(4)}${resto}`, 301);
    // eltallerderuben.cl is forgotten (JP, 2026-11-28: "ahora es turuben.cl"): its door sends people there. /instalar and
    // /taller/* keep answering, because the Rubéns already installed update from here.
    if (/^eltallerderuben\.(cl|jpfraneto\.com)$/.test(url.hostname) && url.pathname === "/") return Response.redirect(`https://turuben.cl/${url.search}`, 301);
    // Rubén se publica aquí (publicar.sh escribe puerta/taller.sh y puerta/taller/*): la línea, el paquete y su versión firmada.
    // Con una contraseña de la página (/instalar/<t>, /taller.ps1/<t>) la línea va avisando en qué va (/avance/<t>, abajo).
    const linea = url.pathname.match(/^\/(instalar|taller\.sh|taller\.ps1)(?:\/([a-z0-9]{12}))?$/);
    if (linea) {
      const ps1 = linea[1] === "taller.ps1";
      const r = await env.ASSETS.fetch(new Request(new URL(ps1 ? "/taller.ps1" : "/taller.sh", url), request));
      let txt = await r.text();
      // (la dirección entera: la línea de staging avisa a staging, la de turuben.cl a turuben.cl)
      const aviso = `${url.origin}/avance/${linea[2]}`;
      if (r.ok && linea[2]) txt = ps1 ? txt.replace("\n& {", `\n$env:TALLER_AVISO = '${aviso}'\n& {`) : txt.replace("\nset -euo pipefail\n", `\nset -euo pipefail\nTALLER_AVISO=${aviso}\n`);
      return new Response(txt, { status: r.status, headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" } });
    }
    if (url.pathname.startsWith("/avance/")) {
      const t = url.pathname.slice(8);
      if (!/^[a-z0-9]{12}$/.test(t)) return new Response("{}", { status: 404, headers: { "content-type": "application/json" } });
      return env.AVANCE.get(env.AVANCE.idFromName(t)).fetch(request);
    }
    if (url.pathname.startsWith("/taller/")) {
      const r = await env.ASSETS.fetch(request);
      const h = new Headers(r.headers);
      h.set("cache-control", "no-store");
      if (/\.(sh|ps1|sig)$/.test(url.pathname)) h.set("content-type", "text/plain; charset=utf-8");
      return new Response(r.body, { status: r.status, headers: h });
    }
    // el editor de video de Rubén, todo en el teléfono (src/editar.js, código en editor/)
    const ed = await editar(request, (r) => env.ASSETS.fetch(r));
    if (ed) return ed;
    if (url.pathname === "/" || url.pathname === "/cuentas.json" || url.pathname === "/conversacion.json" || url.pathname.startsWith("/img/")) return env.ASSETS.fetch(request);
    // la escena 3D de la puerta (titere/web, publicada con titere/publicar-escena.sh): Rubén, el bosque y el código de la página
    if (url.pathname.startsWith("/escena/")) return env.ASSETS.fetch(request);
    if (url.pathname.startsWith("/reporte/")) return Response.redirect(`https://jpfraneto.com${resto}`, 301);
    return Response.redirect(`https://eltallerconjp.jpfraneto.com${resto}`, 301);
  }
}

// La misión 0 en vivo (2026-12-03): la página (turuben.cl, «Dale una casa») inventa una contraseña y la pone en la línea que
// copia el dueño; el instalador avisa aquí cada paso y la página lo dibuja (la barra, el «¡Listo!») y sigue sola a la misión 1,
// en el panel de su computador. Un objeto por contraseña: lo último que avisó el instalador y cuándo miró la página por última
// vez (en memoria: si la página no está mirando, el instalador abre el panel él mismo). Solo pasos y el puerto del panel;
// nada del computador. Se borra solo a las dos horas.
const PASOS = ["empezo", "python", "git", "taller", "arranca", "listo", "servidor", "fallo"];
export class Avance {
  constructor(ctx) { this.ctx = ctx; this.visto = 0; }
  async fetch(request) {
    const url = new URL(request.url), s = this.ctx.storage, ahora = Date.now();
    const a = (await s.get("a")) || {};
    const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });
    if (!(await s.getAlarm())) await s.setAlarm(ahora + 2 * 3600e3);
    if (request.method === "POST") {  // el instalador: ?paso=… (&puerto=4747&abre=1 al final)
      const paso = url.searchParams.get("paso");
      if (!PASOS.includes(paso)) return json({ error: "paso" }, 400);
      const mirando = ahora - this.visto < 8000;
      const n = { paso, t: ahora, puerto: a.puerto || null, abrio: false };
      const puerto = Number(url.searchParams.get("puerto"));
      if (Number.isInteger(puerto) && puerto >= 1024 && puerto <= 65535) n.puerto = puerto;
      // listo y nadie mirando: lo abre el instalador (abre=1), y la página, si vuelve a mirar, no abre otra pestaña
      if (paso === "listo") n.abrio = !mirando && url.searchParams.get("abre") === "1";
      await s.put("a", n);
      return json({ mirando });
    }
    this.visto = ahora;  // la página: ¿en qué va?
    return json({ paso: a.paso || null, puerto: a.puerto || null, abrio: !!a.abrio });
  }
  async alarm() { await this.ctx.storage.deleteAll(); }
}
