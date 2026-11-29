// eltallerderuben.cl and turuben.cl (2026-11-28, Rubén's new name: "tu Rubén"): Rubén's door (JP, 2026-11-18: Rubén is back, with a face; 2026-11-26: open, anyone pastes the line).
// "/" is the door (puerta/), "/instalar" is the one-line installer, /taller/* the package and its signed version (publicar.sh),
// reports go to jpfraneto.com, the rest of the old door (/espacio, /dominio, /pin…) to eltallerconjp,
// and each <marca>.eltallerderuben.cl to its prototype on <marca>.jpfraneto.com.
// staging.eltallerderuben.cl (wrangler env "staging"): the same site before it goes live, so JP sees the page, the OG
// preview and everything from his phone. It answers like the root domain and is never indexed.
export default {
  async fetch(request, env) {
    const r = await responder(request, env);
    if (!new URL(request.url).hostname.startsWith("staging.")) return r;
    const h = new Headers(r.headers);
    h.set("x-robots-tag", "noindex, nofollow");
    // OG tags need absolute URLs: point them at staging, so the preview shows the image being tested, not the live one.
    if (!(h.get("content-type") || "").includes("text/html")) return new Response(r.body, { status: r.status, headers: h });
    h.delete("content-length");
    const html = (await r.text()).replaceAll("https://eltallerderuben.cl/", "https://staging.eltallerderuben.cl/");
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
    // Rubén se publica aquí (publicar.sh escribe puerta/taller.sh y puerta/taller/*): la línea, el paquete y su versión firmada
    if (url.pathname === "/instalar" || url.pathname === "/taller.sh" || url.pathname === "/taller.ps1") {
      const r = await env.ASSETS.fetch(new Request(new URL(url.pathname === "/instalar" ? "/taller.sh" : url.pathname, url), request));
      return new Response(r.body, { status: r.status, headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" } });
    }
    if (url.pathname.startsWith("/taller/")) {
      const r = await env.ASSETS.fetch(request);
      const h = new Headers(r.headers);
      h.set("cache-control", "no-store");
      if (/\.(sh|ps1|sig)$/.test(url.pathname)) h.set("content-type", "text/plain; charset=utf-8");
      return new Response(r.body, { status: r.status, headers: h });
    }
    if (url.pathname === "/" || url.pathname === "/cuentas.json" || url.pathname.startsWith("/img/")) return env.ASSETS.fetch(request);
    if (url.pathname.startsWith("/reporte/")) return Response.redirect(`https://jpfraneto.com${resto}`, 301);
    return Response.redirect(`https://eltallerconjp.jpfraneto.com${resto}`, 301);
  }
}
