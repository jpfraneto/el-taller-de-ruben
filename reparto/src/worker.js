// El reparto de Rubén · reparto.turuben.cl: le lleva a cada computador los mensajes de SU dueño.
// Deploy: cd reparto && npx wrangler deploy. Vino de jpfraneto.com/os/web (2026-11-27), con su caja (los Durable Objects
// Caja se transfirieron con todo lo que tenían: dueños, códigos, PINs, colas). eltallerconjp.jpfraneto.com sigue pasándole
// aquí /relay, /ruben/*, /telegram, /conectar y /pin para los computadores que se instalaron antes.
//
// Conectar (desde el teléfono del dueño, abierto por el QR del panel de su computador):
//   GET  /conectar?s=<sesión>&h=<sha256(secreto)>   la página con los dos botones (public/conectar/index.html)
//   GET  /conectar/config                           lo público que necesita la página (app id, configuraciones)
//   GET  /conectar/instagram?s=&h=                  → login unificado de Meta (Instagram), vuelve a /conectar/vuelta
//   GET  /conectar/vuelta?code=&state=              cambia el código por el token de negocio, busca sus cuentas de Instagram
//   POST /conectar/whatsapp {s,h,code,waba_id,phone_number_id,business_id,app}   Embedded Signup (el código dura 30 s);
//                                                   app: el número ya está en la app WhatsApp Business del teléfono
//   POST /conectar/recoger {s,secreto,cliente?,clave?}   el servidor del dueño recoge lo conectado (una vez)
// Mensajes:
//   GET  /relay?desde=N   (Authorization: Bearer <clave del cliente>)   el servidor del dueño recibe SUS avisos (espera hasta 25 s)
//   RPC  meta(aviso, usados)   el webhook de la app de Meta vive en el Worker el-taller (/meta: lo verifica, saca lo que es de
//                              El Taller) y pasa aquí el aviso; aquí se reparte por phone_number_id / cuenta de Instagram.
//   RPC  texto(de, texto, preview)   un texto de Rubén a un número (la bienvenida que manda el espacio de El Taller)
// Rubén (el WhatsApp de El Taller, un número para todos los dueños): ver "Rubén" más abajo.
//
// Entrar con WhatsApp, la línea de misiones y el Plan Rubén (turuben.cl): ver esa sección más abajo.
//   POST /entrar  GET /entrar/estado  GET /yo  POST /salir  POST /stripe
// Secretos del Worker: META_APP_SECRET (conectar), RUBEN_WA_TOKEN, RUBEN_TG_TOKEN, RUBEN_TG_SECRETO, STRIPE_WEBHOOK_SECRET. Nada de tokens de clientes
// queda guardado aquí más allá de lo que tarda el dueño en recogerlos (la sesión vive 30 minutos y se borra al recoger).
import { WorkerEntrypoint } from "cloudflare:workers";

const SESION_TTL = 30 * 60 * 1000;
const json = (d, status = 200) => Response.json(d, { status, headers: { "cache-control": "no-store" } });
const enc = new TextEncoder();

async function sha256hex(t) {
  const b = new Uint8Array(await crypto.subtle.digest("SHA-256", enc.encode(t)));
  return [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
}
async function igual(a, b) {
  const [x, y] = await Promise.all([sha256hex(String(a)), sha256hex(String(b))]);
  let r = 0;
  for (let i = 0; i < x.length; i++) r |= x.charCodeAt(i) ^ y.charCodeAt(i);
  return r === 0;
}
const azar = (n = 24) => {
  const b = crypto.getRandomValues(new Uint8Array(n));
  return btoa(String.fromCharCode(...b)).replace(/[+/=]/g, (c) => ({ "+": "-", "/": "_", "=": "" })[c]);
};
const valido = (s) => typeof s === "string" && /^[A-Za-z0-9_-]{16,64}$/.test(s);
const caja = (env, nombre) => env.CAJA.get(env.CAJA.idFromName(nombre));
async function cajaPedir(env, nombre, ruta, datos) {
  const r = await caja(env, nombre).fetch("https://caja" + ruta, datos === undefined ? {} : { method: "POST", body: JSON.stringify(datos) });
  return r.json();
}

async function graph(env, metodo, ruta, token, cuerpo) {
  const v = env.GRAPH_VERSION || "v27.0";
  const url = `${env.GRAPH_BASE || "https://graph.facebook.com"}/${v}/${ruta}`;  // GRAPH_BASE: solo para pruebas locales
  const r = await fetch(url, {
    method: metodo,
    headers: { ...(token ? { authorization: "Bearer " + token } : {}), ...(cuerpo ? { "content-type": "application/json" } : {}) },
    body: cuerpo ? JSON.stringify(cuerpo) : undefined,
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error((j.error && j.error.message) || "Meta respondió " + r.status);
  return j;
}
async function cambiarCodigo(env, code, redirect) {
  if (!env.META_APP_SECRET) throw new Error("Falta META_APP_SECRET en el Worker");
  const q = new URLSearchParams({ client_id: env.META_APP_ID, client_secret: env.META_APP_SECRET, code });
  if (redirect) q.set("redirect_uri", redirect);
  const j = await graph(env, "GET", "oauth/access_token?" + q);
  if (!j.access_token) throw new Error("Meta no entregó el token");
  return j.access_token;
}

// ───────── conectar ─────────
async function sesionLista(env, s, h) {
  if (!valido(s) || !/^[0-9a-f]{64}$/.test(h || "")) throw new Error("Este enlace no es válido: ábrelo desde el panel de tu computador");
  const d = await cajaPedir(env, "sesion:" + s, "/leer");
  if (d.h && d.h !== h) throw new Error("Este enlace no es válido");
  if (d.creada && Date.now() - d.creada > SESION_TTL) throw new Error("El enlace venció: genera otro en el panel");
  if (!d.h) await cajaPedir(env, "sesion:" + s, "/guardar", { h, creada: Date.now() });
  return d;
}

async function conectar(request, env, url) {
  const p = url.pathname, q = url.searchParams, base = url.origin;
  try {
    if (p === "/conectar/config") {
      return json({ app_id: env.META_APP_ID, ig_config: env.IG_CONFIG_ID || "", wa_config: env.WA_CONFIG_ID || "", version: env.GRAPH_VERSION || "v27.0",
        listo: !!env.META_APP_SECRET });
    }
    if (p === "/conectar/instagram") {
      await sesionLista(env, q.get("s"), q.get("h"));
      if (!env.IG_CONFIG_ID) throw new Error("Instagram todavía no está configurado en El Taller");
      const d = new URLSearchParams({ client_id: env.META_APP_ID, config_id: env.IG_CONFIG_ID, response_type: "code",
        override_default_response_type: "true", redirect_uri: base + "/conectar/vuelta", state: q.get("s") + "." + q.get("h") });
      return Response.redirect("https://www.facebook.com/dialog/oauth?" + d, 302);
    }
    if (p === "/conectar/vuelta") {
      const [s, h] = (q.get("state") || "").split(".");
      const volver = (extra) => Response.redirect(`${base}/conectar?s=${encodeURIComponent(s)}&h=${encodeURIComponent(h)}&${extra}`, 302);
      if (q.get("error")) return volver("error=" + encodeURIComponent(q.get("error_description") || q.get("error")));
      await sesionLista(env, s, h);
      const token = await cambiarCodigo(env, q.get("code") || "", base + "/conectar/vuelta");
      const yo = await graph(env, "GET", "me?fields=client_business_id", token).catch(() => ({}));
      const cuentas = (await graph(env, "GET", "me/assigned_instagram_accounts?fields=id,username", token)).data || [];
      const suscritas = [];
      for (const c of cuentas) {  // que Meta avise de los mensajes de cada cuenta
        try { await graph(env, "POST", `${c.id}/subscribed_apps?subscribed_fields=messages`, token); suscritas.push(c.id); } catch (e) { /* queda en la lista igual */ }
      }
      await cajaPedir(env, "sesion:" + s, "/guardar", { ig: { token, business_id: yo.client_business_id || "", cuentas, suscritas } });
      return volver("listo=instagram");
    }
    if (p === "/conectar/whatsapp" && request.method === "POST") {
      const d = await request.json();
      await sesionLista(env, d.s, d.h);
      const token = await cambiarCodigo(env, d.code || "");
      // The number already lives in the WhatsApp Business app (Meta's "coexistence"): Meta only gives the waba_id, so the
      // number is looked up; and it's NOT registered again (/register is for numbers that aren't on WhatsApp): the app
      // keeps working on the phone and the API answers in parallel.
      const app = d.app === true;
      if (app && /^\d+$/.test(d.waba_id || "") && !/^\d+$/.test(d.phone_number_id || "")) {
        const ns = (await graph(env, "GET", `${d.waba_id}/phone_numbers?fields=id`, token).catch(() => ({}))).data || [];
        d.phone_number_id = ns[0] && ns[0].id;
      }
      if (!/^\d+$/.test(d.waba_id || "") || !/^\d+$/.test(d.phone_number_id || "")) throw new Error("Meta no devolvió el número");
      // el número tiene que ser de esa cuenta de WhatsApp (si no, cualquiera podría pedir el de otro negocio)
      const suyos = (await graph(env, "GET", `${d.waba_id}/phone_numbers?fields=id`, token)).data || [];
      if (!suyos.some((n) => String(n.id) === String(d.phone_number_id))) throw new Error("Ese número no es de esa cuenta de WhatsApp");
      await graph(env, "POST", `${d.waba_id}/subscribed_apps`, token, {});
      const pin = app ? "" : String(100000 + (crypto.getRandomValues(new Uint32Array(1))[0] % 900000));
      let registrado = true;
      if (!app) {
        try { await graph(env, "POST", `${d.phone_number_id}/register`, token, { messaging_product: "whatsapp", pin }); } catch (e) { registrado = String(e.message); }
      }
      const num = await graph(env, "GET", `${d.phone_number_id}?fields=display_phone_number,verified_name`, token).catch(() => ({}));
      await cajaPedir(env, "sesion:" + d.s, "/guardar", { wa: { token, waba_id: d.waba_id, phone_number_id: d.phone_number_id, business_id: d.business_id || "",
        numero: num.display_phone_number || "", nombre: num.verified_name || "", pin, registrado, app } });
      return json({ ok: true, numero: num.display_phone_number || "" });
    }
    if (p === "/conectar/estado") {  // para la página: qué quedó conectado (sin tokens)
      const d = await sesionLista(env, q.get("s"), q.get("h"));
      const h_ = d.hechos || [];
      return json({ instagram: [...h_.filter((x) => x.startsWith("@")), ...(d.ig ? d.ig.cuentas.map((c) => "@" + c.username) : [])],
        whatsapp: d.wa ? d.wa.numero : (h_.find((x) => x.startsWith("+")) || ""), recogido: h_.length > 0 && !d.ig && !d.wa });
    }
    if (p === "/conectar/recoger" && request.method === "POST") {
      const d = await request.json();
      if (!valido(d.s)) return json({ error: "sesión" }, 400);
      const ses = await cajaPedir(env, "sesion:" + d.s, "/leer");
      if (!ses.h || !(await igual(await sha256hex(String(d.secreto || "")), ses.h))) return json({ error: "clave" }, 401);
      if (!ses.ig && !ses.wa) return json({ pendiente: true });
      // El cliente (un negocio = un servidor): nuevo, o el que el servidor ya tiene
      let cliente = d.cliente, clave = "";
      if (cliente) {
        const c = await cajaPedir(env, "cliente:" + cliente, "/leer");
        if (!c.clave_h || !(await igual(await sha256hex(String(d.clave || "")), c.clave_h))) return json({ error: "cliente" }, 401);
      } else {
        cliente = azar(18); clave = azar(32);
        await cajaPedir(env, "cliente:" + cliente, "/guardar", { clave_h: await sha256hex(clave), creado: Date.now() });
      }
      const rutas = [];
      if (ses.wa) rutas.push("wa:" + ses.wa.phone_number_id);
      if (ses.ig) for (const c of ses.ig.cuentas) rutas.push("ig:" + c.id);
      for (const r of rutas) {  // lo que ya es de otro computador no se pisa
        const antes = await env.RUTAS.get("ruta:" + r);
        if (antes && antes !== cliente) return json({ error: "Ese número o esa cuenta ya está conectado a otro computador. Escríbele a JP." }, 409);
      }
      for (const r of rutas) await env.RUTAS.put("ruta:" + r, cliente);
      // Lo entregado se borra de la sesión (los tokens no quedan aquí); la sesión sigue viva para lo que falte conectar.
      const hechos = [...(ses.hechos || []), ...(ses.ig ? ses.ig.cuentas.map((c) => "@" + c.username) : []), ...(ses.wa ? [ses.wa.numero || "+"] : [])];
      await cajaPedir(env, "sesion:" + d.s, "/borrar");
      await cajaPedir(env, "sesion:" + d.s, "/guardar", { h: ses.h, creada: ses.creada, hechos });
      return json({ cliente, clave, ig: ses.ig || null, wa: ses.wa || null, rutas });
    }
    if (p === "/conectar" || p === "/conectar/") return env.ASSETS.fetch(new Request(base + "/conectar/", request));
  } catch (e) {
    if (p === "/conectar/instagram" || p === "/conectar/vuelta") {
      return Response.redirect(`${base}/conectar?error=${encodeURIComponent(e.message)}`, 302);
    }
    return json({ error: e.message }, 400);
  }
  return json({ error: "no existe" }, 404);
}

// ───────── el reparto ─────────
// Un aviso de Meta ya verificado (el webhook es /meta del Worker el-taller). usados: los ids de mensajes que ya atendió
// El Taller (sus códigos, lo que le llega a JP): no van a ningún computador.
async function meta(env, d, usados, ctx) {
  const ya = new Set(usados || []);
  // Cada cliente recibe solo sus entradas: WhatsApp por phone_number_id, Instagram por el id de la cuenta.
  const por = new Map(), rub = new Map();
  const poner = (cliente, entrada) => { if (!por.has(cliente)) por.set(cliente, []); por.get(cliente).push(entrada); };
  for (const e of d.entry || []) {
    if (d.object === "whatsapp_business_account") {
      for (const ch of e.changes || []) {
        const pn = ch.value && ch.value.metadata && ch.value.metadata.phone_number_id;
        if (env.RUBEN_PNID && pn === env.RUBEN_PNID) {  // Rubén: se reparte por quién escribe
          for (const m of ch.value.messages || []) if (!ya.has(m.id)) await rubenRepartir(env, rub, e, ch, m, "wa");
          continue;
        }
        const cliente = pn && (await env.RUTAS.get("ruta:wa:" + pn));
        if (cliente) poner(cliente, { ...e, changes: [ch] });
      }
    } else if (d.object === "instagram") {
      const cliente = await env.RUTAS.get("ruta:ig:" + e.id);
      if (cliente) poner(cliente, e);
    }
  }
  for (const [cliente, entry] of por) await cajaPedir(env, "cliente:" + cliente, "/meter", { object: d.object, entry });
  await rubenEntregar(env, rub, ctx);
}

async function clienteOk(request, env, url) {  // ?c=<cliente> + Bearer <clave> → el cliente, o "" si no
  const clave = (request.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  const cliente = url.searchParams.get("c") || "";
  if (!valido(cliente) || !clave) return "";
  const c = await cajaPedir(env, "cliente:" + cliente, "/leer");
  return c.clave_h && (await igual(await sha256hex(clave), c.clave_h)) ? cliente : "";
}

async function relay(request, env, url, ctx) {
  const cliente = await clienteOk(request, env, url);
  if (!cliente) return json({ error: "clave" }, 401);
  const desde = Number(url.searchParams.get("desde") || 0) || 0;
  // La espera (hasta 25 s) la hace este Worker, que no cobra por esperar. La caja deja un WebSocket que hiberna: se duerme
  // y solo despierta cuando llega un aviso (meter). Antes esperaba la caja misma, despierta las 24 h por computador, y eso
  // se comía la duración de Durable Objects del plan gratis (2026-12-03).
  const r = await caja(env, "cliente:" + cliente).fetch(`https://caja/esperar?desde=${desde}`, { headers: { upgrade: "websocket" } });
  let d;
  if (r.webSocket) {
    const ws = r.webSocket;
    ws.accept();
    d = await new Promise((ok) => {
      const t = setTimeout(() => ok(null), 25e3);
      ws.addEventListener("message", (e) => { clearTimeout(t); try { ok(JSON.parse(e.data)); } catch { ok(null); } });
      ws.addEventListener("close", () => { clearTimeout(t); ok(null); });
    });
    try { ws.close(1000, "listo"); } catch {}
    d = d || { eventos: [], seq: desde };
  } else d = await r.json();
  // 👀 en Telegram: el computador del dueño ya tiene su mensaje (como el bot de Umbral Sur). 👍 cuando Rubén contesta.
  const vistos = new Map();
  for (const ev of d.eventos || []) for (const e of (ev.aviso && ev.aviso.entry) || []) for (const ch of e.changes || []) {
    for (const m of (ch.value && ch.value.messages) || []) {
      const t = String(m.id || "").match(/^tg:(-?\d+):(\d+)$/);
      if (t) { if (!vistos.has(t[1])) vistos.set(t[1], []); vistos.get(t[1]).push(Number(t[2])); }
    }
  }
  if (vistos.size && env.RUBEN_TG_TOKEN) ctx.waitUntil((async () => {
    for (const [chat, ids] of vistos) {
      await cajaPedir(env, "ruben", "/ruben/vistos", { que: "poner", chat, ids });
      for (const id of ids) await tgReaccion(env, chat, id, "👀");
    }
  })());
  return json(d);
}

// Una reacción de Rubén a un mensaje del dueño en Telegram ("" la saca). Si falla, no importa.
async function tgReaccion(env, chat, id, emoji) {
  await tg(env, "setMessageReaction", { chat_id: chat, message_id: id, reaction: emoji ? [{ type: "emoji", emoji }] : [] }).catch(() => {});
}

// ───────── Rubén: el WhatsApp de El Taller, un número para todos los dueños ─────────
// Cada dueño le escribe a Rubén (RUBEN_PNID) desde su WhatsApp personal, y el mensaje va a SU computador según quién
// escribe (no según a qué número llega). El dueño queda atado a su computador cuando manda el código de pareo que ese
// computador dejó aquí. Quien escribe sin estar atado (alguien que quiere saber de El Taller) va al computador de El
// Taller (el último que se instaló con la cuenta RUBEN_CUENTA_PROPIA; antes de eso, RUBEN_CLIENTE_PROPIO). Los computadores nunca tienen el token de Rubén: responden por /ruben/enviar, y solo a
// sus dueños.
//   POST /ruben/alta  [Bearer <llave de su espacio>] {cliente?, clave?}  → {cliente, clave?, phone_number_id, numero}   sin llave: cualquiera (tope por IP)
//   POST /ruben/codigo?c=   (Bearer <clave>) {codigo}                  su código de pareo (30 min, sirve una vez)
//   POST /ruben/enviar?c=   (Bearer <clave>) {to, texto} | {leido} | {reaccion, to, emoji}   texto a un dueño suyo · "leído +
//                           escribiendo…" · un emoji al mensaje que le acaba de llegar de su dueño (el emoji al tiro, 0.19)
//   GET  /ruben/media?c=&id=   (Bearer <clave>)                         un archivo que le llegó a él
//   POST /ruben/archivo?c=&to=&nombre=   (Bearer <clave>, el archivo en el cuerpo)   un archivo a un dueño suyo (o, desde el de El Taller, a un lead de 24 h)
//   POST /ruben/admin/atar  (Bearer RUBEN_ADMIN_CLAVE) {de, cliente, forzar?}   El Taller ata un número a un computador sin código
//   POST /ruben/admin/pruebas  (Bearer RUBEN_ADMIN_CLAVE) {cliente}   el computador que hace los reels de prueba (ver «La prueba»)
// El PIN del dueño (cambiar cómo funciona el sistema, no su negocio): vive aquí, nunca en su computador ni en el chat.
//   POST /ruben/pin/pedir?c=   (Bearer <clave>) {resumen, to}  → {q, crear}   un pedido de PIN (15 min, sirve una vez). El enlace
//        (con r) se lo manda Rubén directo al WhatsApp del dueño `to`: el computador nunca lo ve, así no puede crear ni poner el PIN.
//   GET  /ruben/pin/estado?c=&q=   (Bearer <clave>)        → {estado: pendiente|ok|vencido}   "ok" se entrega una sola vez
//   GET  /ruben/pin/ver?c=&r=      (la página /pin/)       → {resumen, crear, estado}
//   POST /ruben/pin/crear {c, r, pin, pin2}  ·  POST /ruben/pin/probar {c, r, pin}   (la página /pin/, en el teléfono)
// Secreto: RUBEN_WA_TOKEN (usuario del sistema con whatsapp_business_messaging). Vars: RUBEN_PNID, RUBEN_CLIENTE_PROPIO,
// RUBEN_APAGADO_SEG (por defecto 90), RUBEN_PIN_SEG (vida de un pedido de PIN, por defecto 900). Las ataduras y los códigos viven en una sola caja ("ruben"): sin carreras.
const CODIGO_PAREO = /^TALLER-[A-Z0-9]{4}-[A-Z0-9]{4}$/;
const ARCHIVO_MAX = 40 << 20;  // lo que cabe en la memoria del Worker (WhatsApp deja documentos de hasta 100 MB)
function waTipo(mime, n) {  // cómo lo muestra WhatsApp: lo que no cabe como foto/video/audio va como documento
  if ((mime === "image/jpeg" || mime === "image/png") && n <= 5 << 20) return "image";
  if ((mime === "video/mp4" || mime === "video/3gpp") && n <= 16 << 20) return "video";
  if (mime.startsWith("audio/") && n <= 16 << 20) return "audio";
  return "document";
}
const PIN_ITER = 100000;  // el máximo que deja Workers para PBKDF2
const hex = (b) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");
async function pinHash(pin, sal, iter = PIN_ITER) {
  const k = await crypto.subtle.importKey("raw", enc.encode(pin), "PBKDF2", false, ["deriveBits"]);
  return hex(await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: enc.encode(sal), iterations: iter }, k, 256));
}

async function rubenRepartir(env, rub, e, ch, m, canal) {
  if (!m.from) return;
  const de = String(m.from).replace(/\D/g, "");
  const texto = ((m.text && m.text.body) || "").replace(/\s+/g, "").toUpperCase();
  const pareo = CODIGO_PAREO.test(texto);
  const r = await cajaPedir(env, "ruben", "/ruben/ruta", { de, canal, codigo: pareo ? texto : "" });
  const l = pareo ? false : await lineaRuben(env, de, m, r);
  if (l === true) return;  // lo contestó la línea (login, misión, heurística): a ningún computador
  if (l) m = { ...m, ruben_linea: { prueba: l.prueba, plan: l.plan } };  // al Rubén de las pruebas: en qué va
  const cliente = r.cliente || (l && l.pruebas) || r.propio || env.RUBEN_CLIENTE_PROPIO || "";
  if (!cliente) return;
  const v = ch.value || {};
  const contactos = (v.contacts || []).filter((x) => String(x.wa_id || "").replace(/\D/g, "") === de);
  if (!rub.has(cliente)) rub.set(cliente, { entry: [], ids: [], duenos: [], leads: [] });
  const x = rub.get(cliente);
  x.entry.push({ ...e, changes: [{ ...ch, value: { ...v, contacts: contactos, messages: [m] } }] });
  x.ids.push(m.id, ...["image", "audio", "video", "document", "sticker"].map((t) => m[t] && m[t].id).filter(Boolean));
  if (r.cliente) x.duenos.push(de);  // atado: es dueño (el aviso de apagado es solo para dueños)
  if (r.video) {  // recién atado y mandó su video de la misión 1 antes de tener computador: le llega a su Rubén ahora
    const v = videoMision(env, de, r.video);
    x.entry.push(v.entrada);
    x.ids.push(...v.ids);
  }
  else x.leads.push(de);  // no es dueño de nadie: le escribió a El Taller (su Rubén le puede contestar por 24 h)
}

async function rubenEntregar(env, rub, ctx) {
  for (const [cliente, x] of rub) {
    const r = await cajaPedir(env, "cliente:" + cliente, "/ruben/meter", { aviso: { object: "whatsapp_business_account", entry: x.entry }, ids: x.ids,
      leads: x.leads, duenos: x.duenos, limite: Number(env.RUBEN_APAGADO_SEG || 90) * 1000 });
    for (const de of r.avisar || []) ctx.waitUntil(avisarApagado(env, de, r.visto));
  }
}

// El aviso de apagado (el mismo de la pasarela propia, os/servidor/pasarela): solo al dueño, una vez por apagón.
async function avisarApagado(env, de, visto) {
  const min = visto ? Math.max(1, Math.round((Date.now() - visto) / 60000)) : 0;
  const cuando = !visto ? "todavía no se ha conectado" : min < 120 ? `no se conecta hace ${min} min` : `no se conecta hace ${Math.round(min / 60)} h`;
  const texto = `Tu computador ${cuando}: puede estar apagado, dormido o sin internet. Tu mensaje quedó guardado y lo veo apenas vuelva. ` +
    "Si no vuelve solo, revisa que esté prendido y enchufado.";
  await rubenTexto(env, de, texto).catch(() => {});
}

// ───────── Rubén por Telegram (2026-11-21: Meta deshabilitó el WhatsApp de Rubén) ─────────
// El mismo Rubén, otro canal. Quien le escribe al bot comparte su número con el botón de Telegram (contact.user_id ===
// from.id: Telegram prueba que el número es suyo), y desde ahí sus mensajes entran al mismo reparto, convertidos al aviso
// de WhatsApp que los computadores ya leen, con su número como remitente: el teléfono sigue siendo la identidad y ningún
// computador cambia. Rubén contesta por donde le escribieron la última vez (can:<número> en la caja "ruben").
//   POST /telegram   el webhook del bot (cabecera X-Telegram-Bot-Api-Secret-Token = RUBEN_TG_SECRETO)
// Secretos: RUBEN_TG_TOKEN (el bot, de @BotFather), RUBEN_TG_SECRETO. Var de pruebas: TG_BASE.
const PEDIR_NUMERO = { keyboard: [[{ text: "Compartir mi número", request_contact: true }]], resize_keyboard: true, one_time_keyboard: true };

async function tg(env, metodo, cuerpo) {
  const r = await fetch(`${env.TG_BASE || "https://api.telegram.org"}/bot${env.RUBEN_TG_TOKEN}/${metodo}`, cuerpo instanceof FormData
    ? { method: "POST", body: cuerpo } : { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(cuerpo || {}) });
  const j = await r.json().catch(() => ({}));
  if (!j.ok) throw new Error("Telegram: " + (j.description || r.status));
  return j.result;
}

async function tgChat(env, de) {  // el chat de Telegram de ese número, si es por ahí que le escribió la última vez
  return env.RUBEN_TG_TOKEN ? (await cajaPedir(env, "ruben", "/ruben/tg", { que: "chat", de })).chat || "" : "";
}

// Un texto de Rubén a un número: por Telegram si ese número le habla por ahí, si no por WhatsApp.
// RUBEN_WA = "0" (2026-11-24): Meta baneó el WhatsApp de El Taller el 21-nov por ser un asistente de IA (términos §4.7); un
// segundo baneo puede ser para siempre. Rubén solo contesta por Telegram; lo que llega a ese número se lo pasa el-taller a JP.
async function rubenTexto(env, de, texto, preview = false) {
  const chat = await tgChat(env, de);
  if (chat) {
    const m = await tg(env, "sendMessage", { chat_id: chat, text: texto.slice(0, 4096), link_preview_options: { is_disabled: !preview } });
    return { messages: [{ id: `tg:${chat}:${m.message_id}` }] };
  }
  if (env.RUBEN_WA === "0") throw new Error("Rubén ya no contesta por WhatsApp, solo por Telegram");
  return graph(env, "POST", `${env.RUBEN_PNID}/messages`, env.RUBEN_WA_TOKEN,
    { messaging_product: "whatsapp", to: de, type: "text", text: { body: texto.slice(0, 4096), preview_url: preview } });
}

function tgAMeta(msg, de) {  // un mensaje de Telegram → el mensaje de WhatsApp equivalente (ids de archivos: "tg:<file_id>")
  const m = { from: de, id: `tg:${msg.chat.id}:${msg.message_id}`, timestamp: String(msg.date || Math.floor(Date.now() / 1000)) };
  const f = (x, mime, extra = {}) => ({ id: "tg:" + x.file_id, mime_type: x.mime_type || mime, ...extra, ...(msg.caption ? { caption: msg.caption } : {}) });
  if (msg.text) return { ...m, type: "text", text: { body: msg.text } };
  if (msg.photo && msg.photo.length) return { ...m, type: "image", image: f(msg.photo[msg.photo.length - 1], "image/jpeg") };
  if (msg.voice) return { ...m, type: "audio", audio: f(msg.voice, "audio/ogg", { voice: true }) };
  if (msg.audio) return { ...m, type: "audio", audio: f(msg.audio, "audio/mpeg") };
  if (msg.video || msg.video_note) return { ...m, type: "video", video: f(msg.video || msg.video_note, "video/mp4") };
  if (msg.document) return { ...m, type: "document", document: f(msg.document, "application/octet-stream", { filename: msg.document.file_name || "" }) };
  if (msg.sticker) return { ...m, type: "sticker", sticker: f(msg.sticker, "image/webp") };
  if (msg.location) return { ...m, type: "location", location: { latitude: msg.location.latitude, longitude: msg.location.longitude } };
  return null;
}

async function telegram(request, env, ctx) {
  if (!env.RUBEN_TG_TOKEN || !env.RUBEN_TG_SECRETO || !env.RUBEN_PNID) return new Response("no", { status: 404 });
  if (request.method !== "POST") return new Response("no", { status: 405 });
  if (!(await igual(request.headers.get("x-telegram-bot-api-secret-token") || "", env.RUBEN_TG_SECRETO))) return new Response("no", { status: 403 });
  const msg = (await request.json().catch(() => ({}))).message;
  if (!msg || !msg.from || msg.from.is_bot || !msg.chat || msg.chat.type !== "private") return new Response("ok");
  const uid = String(msg.from.id), chat = String(msg.chat.id);
  try {
    if (msg.contact) {
      const de = String(msg.contact.phone_number || "").replace(/\D/g, "");
      const suyo = !!de && String(msg.contact.user_id || "") === uid && !msg.forward_origin;
      if (suyo) await cajaPedir(env, "ruben", "/ruben/tg", { que: "atar", uid, chat, de });
      await tg(env, "sendMessage", suyo
        ? { chat_id: chat, text: "Listo, ya sé quién eres ✓ Escríbeme cuando quieras.", reply_markup: { remove_keyboard: true } }
        : { chat_id: chat, text: "Ese no es tu número. Toca el botón de abajo para compartir el tuyo.", reply_markup: PEDIR_NUMERO });
      return new Response("ok");
    }
    const de = (await cajaPedir(env, "ruben", "/ruben/tg", { que: "de", uid })).de;
    if (!de) {
      await tg(env, "sendMessage", { chat_id: chat, reply_markup: PEDIR_NUMERO,
        text: "Hola, soy Rubén, la IA de El Taller. Para saber quién eres, comparte tu número con el botón de abajo." });
      return new Response("ok");
    }
    if (/^\/start\b/.test(msg.text || "")) {
      await tg(env, "sendMessage", { chat_id: chat, text: "Aquí estoy. Escríbeme o mándame un audio." });
      return new Response("ok");
    }
    const m = tgAMeta(msg, de);
    if (!m) return new Response("ok");
    const nombre = [msg.from.first_name, msg.from.last_name].filter(Boolean).join(" ");
    const ch = { field: "messages", value: { messaging_product: "whatsapp", metadata: { phone_number_id: env.RUBEN_PNID, display_phone_number: "telegram" },
      contacts: [{ wa_id: de, profile: { name: nombre } }] } };
    const rub = new Map();
    await rubenRepartir(env, rub, { id: "telegram", changes: [ch] }, ch, m, "tg");
    await rubenEntregar(env, rub, ctx);
  } catch (e) {
    console.log("telegram", e && e.message);
  }
  return new Response("ok");
}

async function tgArchivo(env, chat, datos, mime, nombre) {
  const tipo = waTipo(mime, datos.byteLength);
  const [metodo, campo] = tipo === "image" ? ["sendPhoto", "photo"] : tipo === "video" ? ["sendVideo", "video"] : ["sendDocument", "document"];
  const f = new FormData();
  f.append("chat_id", chat);
  f.append(campo, new Blob([datos], { type: mime }), nombre);
  const m = await tg(env, metodo, f);
  return { messages: [{ id: `tg:${chat}:${m.message_id}` }] };
}

// ───────── Entrar con WhatsApp, la línea de misiones y el Plan Rubén (2026-12-11) ─────────
// Cualquiera entra a turuben.cl con su WhatsApp: la página le da un código (RUBEN-XXXXXX) y un botón que abre WhatsApp con el
// texto ya escrito. Al mandarlo, Meta firma quién escribe (m.from): ese es el login, sin contraseña. La respuesta de Rubén es
// la confirmación y su misión de ahora. Desde ahí, según quién es:
//   - dueño de un computador: todo va a su Rubén, como siempre.
//   - con el Plan Rubén (pagó en Stripe): inteligencia. Lo suyo va al Rubén de El Taller (su IA) mientras no tenga el suyo.
//   - sin plan: heurística. Rubén le contesta con pasos fijos (su misión y el Plan) y nada llega a ningún computador.
// Las misiones de la línea son iguales para todos y las cierra su prueba, no una IA:
//   1. video: un video hablando de su negocio (@su Instagram, si lo dio). El video que manda es la prueba.
//   2. computador: su Rubén vivo en su computador (se cumple cuando su teléfono queda dueño de uno: de:<número>).
//   3. semana: desde ahí se las propone su Rubén (su mundo, maestro.md).
//   POST /entrar {pago?}            → {codigo, s, negocio}   un login (10 min); pago: la sesión de Stripe que lo trajo. El @ de su
//                                   negocio viaja en el mismo mensaje («Entrar a Rubén: RUBEN-XXXXXX · @su_negocio»)
//   GET  /entrar/estado?s=          → {listo, token?}   el token (30 días) se entrega una sola vez
//   GET  /yo     (Bearer <token>)   → su hoja: número, plan, misiones
//   POST /salir  (Bearer <token>)   cierra esa sesión. Por WhatsApp, «SALIR» cierra todas las de ese número.
//   POST /plan/cancelar (Bearer)    cancela su plan en Stripe ya mismo (STRIPE_KEY)
//   POST /stripe                    el webhook de Stripe (Stripe-Signature; secreto STRIPE_WEBHOOK_SECRET; link STRIPE_PLAN_LINK).
//                                   Al cancelarse: le devuelve lo que no usó, proporcional (devolver), y les avisa a él y a JP.
// Lo que el Plan promete («lo mantenemos andando»): la alarma de la caja (vigilar, cada 10 min) le avisa a JP cuando el computador de
// alguien con el Plan deja de conectarse, y cuando vuelve. El video de la misión 1 de quien no tenía computador le llega a su
// Rubén apenas queda dueño de uno (videoMision).
// En la caja "ruben": ent:<código> {sh, vence, ig, pago, token?} y ents:<sha(s)> → código · ses:<sha(token)> {de, vence} ·
// sesd:<número> sus sesiones · per:<número> {ig, video, saludado, avisado} · pcod:<PLAN-XXXX> el plan {negocio, ig, de, sesion,
// sub, estado: pagado|cancelado} y plan:<número>, pses:<sesión>, psub:<suscripción> → su código.
const LOGIN = /RUBEN-[A-HJ-NP-Z2-9]{6}/;
const PLAN_URL = "https://turuben.cl/#precio";
const MISIONES = (ig) => [
  { id: "video", t: "Tu negocio en video", d: `Grábate un video de un minuto hablando de tu negocio${ig ? ", @" + ig : ""}, y mándaselo a Rubén por WhatsApp.` },
  { id: "computador", t: "Rubén vivo en tu computador", d: "Pega la línea en el Terminal de tu computador. Al terminar te muestra un código (TALLER-…): mándaselo a Rubén por WhatsApp." },
  { id: "semana", t: "Tu misión de la semana", d: "Desde aquí te las propone tu Rubén, una a la vez, para hacer crecer tu negocio." },
];
const MISION_TEXTO = {
  video: (ig) => `Tu misión de ahora: grábate un video de un minuto hablando de tu negocio${ig ? ", @" + ig : ""}, y mándamelo aquí.`,
  computador: () => "Tu misión de ahora: dejar a tu Rubén vivo en tu computador, para que trabaje en tu negocio todos los días. " +
    "Abre turuben.cl en tu computador, entra con tu WhatsApp y pega la línea que aparece. Al terminar te muestra un código " +
    "(TALLER-…): mándamelo aquí. Son unos 10 minutos.",
};
// La prueba (JP, 2026-12-13: «no tenemos que liderar cobrando»). Quien llega sin plan y sin computador (la portada de
// turuben.cl abre WhatsApp con «Hola Ruben, necesito tu ayuda con el instagram de mi empresa») no recibe pasos fijos: lo
// atiende de verdad el Rubén de las pruebas (un computador de El Taller, el de /ruben/admin/pruebas) hasta entregarle su
// reel y una vuelta de cambios (PRUEBA_ENTREGAS videos mandados), o hasta PRUEBA_MSGS mensajes. Ahí la prueba se cierra y
// vuelve la heurística, con la invitación al Plan. Con el Plan, lo suyo sigue en ese mismo Rubén (ya tiene su reel y su
// marca), sin tope. El mensaje le llega a ese computador con ruben_linea: {prueba: {entregas}, plan}, para que sepa en qué va.
const PRUEBA_ENTREGAS = 2, PRUEBA_MSGS = 40;
const PAGAR = "https://buy.stripe.com/5kQ28s6CJ9b6aQg03QaVa03";
const INVITA_PRUEBA = "Tu reel de prueba ya está ✓ Para que te siga haciendo reels cada semana, y conozca tu negocio cada vez mejor: " +
  "Plan Rubén, 88 USD al mes. Se paga aquí: " + PAGAR;
const INVITA = "Por ahora te contesto con estos pasos. Con el Plan Rubén (88 USD al mes) te contesto con inteligencia, todo lo que me mandes: " + PLAN_URL;
const misionDe = (p, dueno) => (!p.video ? "video" : !dueno ? "computador" : "");
const decir = (env, de, t) => rubenTexto(env, de, t).catch((x) => console.log("linea", x && x.message));

// Un mensaje de alguien: ¿lo contesta la línea? true = ya está contestado y no va a ningún computador. false = a su
// computador (o, sin computador, al de El Taller). {pruebas, prueba, plan} = al Rubén de las pruebas.
async function lineaRuben(env, de, m, r) {
  const T = ((m.text && m.text.body) || "").toUpperCase();
  const pedir = (d) => cajaPedir(env, "ruben", "/ruben/linea", { de, ...d });
  if (/^\s*SALIR\s*$/.test(T)) {
    await pedir({ que: "salir_todo" });
    await decir(env, de, "Listo: cerré todas tus sesiones de turuben.cl.");
    return true;
  }
  const login = (T.match(LOGIN) || [""])[0];
  const arroba = login && ((m.text.body || "").match(/@([A-Za-z0-9._]{1,30})/) || [])[1];  // el @ de su negocio, si lo escribió en la página
  const u = login ? await pedir({ que: "usar", codigo: login, ig: limpiarIg(arroba) }) : {};
  const p = await pedir({ que: "ver" });
  const dueno = !!r.cliente, mision = misionDe(p, dueno);
  const pr = p.prueba || {}, entregas = pr.entregas || 0;
  const aPruebas = !dueno && !!r.pruebas && (p.pago || (entregas < PRUEBA_ENTREGAS && (pr.msgs || 0) < PRUEBA_MSGS));
  const pruebas = () => ({ pruebas: r.pruebas, prueba: { entregas, de: PRUEBA_ENTREGAS }, plan: !!p.pago });
  const ahora = mision ? MISION_TEXTO[mision](p.ig) : "Tu Rubén vive en tu computador: háblale aquí mismo.";
  if (login) {
    const cab = !u.ok ? "Ese código venció o ya se usó. En turuben.cl toca «Entrar con WhatsApp» otra vez."
      : u.plan ? `Bienvenido al Plan Rubén${p.negocio ? ", " + p.negocio : ""} ✓ Ya entraste a turuben.cl.` : "Entraste a turuben.cl ✓";
    await decir(env, de, cab + (u.ok ? "\n\n" + ahora + "\n\nSi alguien te pidió mandar ese código, no fuiste tú quien entró: escribe SALIR y cierro esa sesión." : ""));
    return true;
  }
  if (mision === "video" && m.type === "video") {  // su video cumple la misión 1, tenga o no computador
    await pedir({ que: "video", msg: m, dado: dueno });
    if (dueno) return false;  // a su Rubén, que lo mira y le contesta
    if (aPruebas) {  // al Rubén de las pruebas, que le hace su reel
      if (!p.pago) await pedir({ que: "prueba", paso: "msg" });
      return pruebas();
    }
    await decir(env, de, "Tu video quedó ✓\n\n" + MISION_TEXTO.computador());
    return !p.pago;  // con el plan, su video sigue a la IA de El Taller (lo mira y le contesta)
  }
  if (dueno) return false;  // a su Rubén, como siempre
  if (aPruebas && !p.pago) {
    await pedir({ que: "prueba", paso: "msg" });
    return pruebas();
  }
  if (p.pago) {
    if (p.saludado) return aPruebas ? pruebas() : false;  // inteligencia
    await pedir({ que: "saludado" });
    await decir(env, de, `Bienvenido al Plan Rubén${p.negocio ? ", " + p.negocio : ""} ✓\n\n` + ahora);
    return true;
  }
  if (Date.now() - (p.avisado || 0) > 10 * 60e3) {  // heurística: su misión y el plan, a lo más cada 10 minutos
    await pedir({ que: "avisado" });
    await decir(env, de, entregas ? INVITA_PRUEBA : ahora + "\n\n" + INVITA);
  }
  return true;
}

// El video de la misión 1, como el aviso de WhatsApp que su computador ya sabe leer (va después de su código de pareo).
function videoMision(env, de, msg) {
  const m = { ...msg, from: de, video: { ...(msg.video || {}), caption: "Mi video de la misión 1: mi negocio, en un minuto. Te lo mandé antes de que vivieras en mi computador." } };
  const v = { messaging_product: "whatsapp", metadata: { phone_number_id: env.RUBEN_PNID, display_phone_number: "mision1" }, contacts: [{ wa_id: de, profile: { name: "" } }], messages: [m] };
  return { entrada: { id: "mision1", changes: [{ field: "messages", value: v }] }, ids: [m.id, m.video && m.video.id].filter(Boolean) };
}

// Stripe (STRIPE_KEY: una llave restringida de Anky, Inc. con Subscriptions y Refunds en escritura, Charges en lectura).
async function stripeApi(env, metodo, ruta, datos, idem) {
  if (!env.STRIPE_KEY) throw new Error("falta STRIPE_KEY");
  const r = await fetch((env.STRIPE_BASE || "https://api.stripe.com") + "/v1/" + ruta, { method: metodo,  // STRIPE_BASE: solo para pruebas locales
    headers: { authorization: "Bearer " + env.STRIPE_KEY, ...(datos ? { "content-type": "application/x-www-form-urlencoded" } : {}), ...(idem ? { "idempotency-key": idem } : {}) },
    body: datos ? new URLSearchParams(datos) : undefined });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error((j.error && j.error.message) || "Stripe respondió " + r.status);
  return j;
}

// La devolución al cancelar: lo que no usó del período pagado, proporcional al tiempo, contra el último cargo de ese período.
// Una sola vez por suscripción (idempotency-key): Stripe reintenta sus avisos.
async function devolver(env, sub) {
  const it = (sub.items && sub.items.data && sub.items.data[0]) || {};
  const ini = sub.current_period_start || it.current_period_start, fin = sub.current_period_end || it.current_period_end;
  const corte = sub.ended_at || sub.canceled_at || Math.floor(Date.now() / 1000);
  if (!ini || !fin || fin <= ini || !sub.customer) return { monto: 0 };
  const queda = Math.max(0, Math.min(1, (fin - corte) / (fin - ini)));
  const cargos = (await stripeApi(env, "GET", `charges?customer=${encodeURIComponent(sub.customer)}&limit=10`)).data || [];
  const c = cargos.find((x) => x.status === "succeeded" && x.created >= ini - 864e2 && x.amount > x.amount_refunded);
  if (!c) return { monto: 0 };
  const monto = Math.min(c.amount - c.amount_refunded, Math.round(c.amount * queda));
  if (monto < 50) return { monto: 0 };  // menos de 50 centavos: no vale la devolución
  await stripeApi(env, "POST", "refunds", { charge: c.id, amount: String(monto), reason: "requested_by_customer",
    "metadata[plan]": "ruben-88", "metadata[motivo]": "proporcional al cancelar" }, "reembolso-" + sub.id);
  return { monto, moneda: c.currency, dias: Math.round((fin - corte) / 864e2) };
}
const usd = (centavos) => (centavos / 100).toLocaleString("es-CL", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " USD";

// Un aviso para JP: a los números dueños del computador de El Taller, por donde le hablan a Rubén.
async function avisarJP(env, texto) {
  const { numeros } = await cajaPedir(env, "ruben", "/ruben/linea", { que: "jp", propio: env.RUBEN_CLIENTE_PROPIO || "" });
  for (const n of numeros || []) await rubenTexto(env, n, "El Taller · " + texto).catch((x) => console.log("avisarJP", x && x.message));
  if (!(numeros || []).length) console.log("avisarJP sin número:", texto);
}

// Cada 10 min (la alarma de la caja "ruben"): el computador de alguien con el Plan que deja de conectarse. Un aviso por apagón, y otro cuando vuelve.
const APAGON = 20 * 60e3;  // RUBEN_APAGON_MIN: otro margen (pruebas)
const VIGILAR_CADA = 10 * 60e3;
const vigilarCada = (env) => (env.RUBEN_VIGILAR_SEG ? Number(env.RUBEN_VIGILAR_SEG) * 1000 : VIGILAR_CADA);  // RUBEN_VIGILAR_SEG: pruebas
async function vigilar(env) {
  const { lista } = await cajaPedir(env, "ruben", "/ruben/linea", { que: "pagados" });
  for (const p of lista || []) {
    for (const [cliente, numero] of Object.entries(p.clientes)) {
      const { visto } = await cajaPedir(env, "cliente:" + cliente, "/ruben/visto");
      const apagado = !visto || Date.now() - visto > (env.RUBEN_APAGON_MIN ? Number(env.RUBEN_APAGON_MIN) * 60e3 : APAGON), avisado = !!p.apagados[cliente];
      if (apagado === avisado) continue;
      const quien = `${p.negocio || "Un cliente del Plan"} (+${numero}, ${p.codigo})`;
      const hace = visto ? Math.round((Date.now() - visto) / 60e3) : 0;
      await avisarJP(env, apagado
        ? `el computador de ${quien} no se conecta ${visto ? `hace ${hace < 120 ? hace + " min" : Math.round(hace / 60) + " h"}` : "desde que se instaló"}. Puede estar apagado, dormido o sin internet.`
        : `el computador de ${quien} volvió ✓`);
      await cajaPedir(env, "ruben", "/ruben/linea", { que: "apagado", codigo: p.codigo, cliente, valor: apagado });
    }
  }
}

async function stripeFirma(env, cuerpo, cabecera) {  // Stripe-Signature: t=<segundos>,v1=<hmac>[,v1=…]; 5 minutos de margen
  const partes = cabecera.split(",").map((x) => x.split("="));
  const t = (partes.find(([k]) => k === "t") || [])[1] || "";
  if (!/^\d+$/.test(t) || Math.abs(Date.now() / 1000 - Number(t)) > 300) return false;
  const k = await crypto.subtle.importKey("raw", enc.encode(env.STRIPE_WEBHOOK_SECRET), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const firma = hex(await crypto.subtle.sign("HMAC", k, enc.encode(t + "." + cuerpo)));
  for (const [kk, v] of partes) if (kk === "v1" && (await igual(v, firma))) return true;
  return false;
}

const limpiarIg = (x) => String(x || "").trim().replace(/^@+/, "").replace(/^https?:\/\/(www\.)?instagram\.com\//i, "").replace(/[/?#].*$/, "")
  .toLowerCase().replace(/[^a-z0-9._]/g, "").slice(0, 30);

async function stripe(request, env) {
  if (request.method !== "POST" || !env.STRIPE_WEBHOOK_SECRET) return new Response("no", { status: 404 });
  const cuerpo = await request.text();
  if (!(await stripeFirma(env, cuerpo, request.headers.get("stripe-signature") || ""))) return new Response("firma", { status: 400 });
  const ev = JSON.parse(cuerpo), o = (ev.data && ev.data.object) || {};
  if (ev.type === "checkout.session.completed" && o.payment_link === env.STRIPE_PLAN_LINK && o.payment_status === "paid") {
    const campo = (k) => { const f = (o.custom_fields || []).find((x) => x.key === k); return String((f && f.text && f.text.value) || "").trim(); };
    await cajaPedir(env, "ruben", "/ruben/linea", { que: "pago", sesion: o.id, sub: o.subscription || "",
      de: String((o.customer_details && o.customer_details.phone) || "").replace(/\D/g, ""),
      negocio: campo("negocio").slice(0, 80), ig: limpiarIg(campo("instagram")) });
  } else if (ev.type === "customer.subscription.deleted") {
    const p = await cajaPedir(env, "ruben", "/ruben/linea", { que: "cancelar", sub: o.id });
    if (!p.ok || p.ya) return json({ ok: true });  // no era del Plan Rubén, o Stripe repite el aviso: se devuelve y se avisa una vez
    let dev = { monto: 0 }, error = "";
    try { dev = await devolver(env, o); } catch (x) { error = String(x && x.message); }
    await cajaPedir(env, "ruben", "/ruben/linea", { que: "reembolso", sub: o.id, reembolso: { ...dev, error, en: Date.now() } });
    const quien = `${p.negocio || "Un cliente"} (${(p.numeros || []).map((n) => "+" + n).join(", ") || "sin número"})`;
    if (error) await avisarJP(env, `${quien} canceló el Plan Rubén y NO pude devolverle solo (${error}). Devuélvele a mano lo que no usó, en Stripe.`);
    else await avisarJP(env, `${quien} canceló el Plan Rubén. ${dev.monto ? "Le devolví " + usd(dev.monto) + " (" + dev.dias + " días sin usar)." : "No quedaba nada por devolver."}`);
    for (const n of p.numeros || []) await decir(env, n, "Cancelé tu Plan Rubén." + (dev.monto
      ? ` Te devolví ${usd(dev.monto)}, lo que no usaste de este mes; llega a tu tarjeta en 5 a 10 días hábiles.` : "") +
      " Desde ahora te contesto con los pasos de tu misión. Si vuelves, es en " + PLAN_URL);
  }
  return json({ ok: true });
}

// turuben.cl (otro origen): sin cookies, con el token en el header
const CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "authorization, content-type", "access-control-allow-methods": "GET, POST, OPTIONS", "cache-control": "no-store" };
const jsonCors = (d, status = 200) => Response.json(d, { status, headers: CORS });
async function entrar(request, env, url) {
  const p = url.pathname;
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  const token = (request.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  const th = token ? await sha256hex(token) : "";
  if (p === "/entrar" && request.method === "POST") {
    const d = await request.json().catch(() => ({}));
    const s = azar(24);
    const pago = /^cs_(live|test)_[A-Za-z0-9]{10,200}$/.test(d.pago || "") ? d.pago : "";
    const r = await cajaPedir(env, "ruben", "/ruben/linea", { que: "nuevo", sh: await sha256hex(s), ig: limpiarIg(d.ig), pago });
    return jsonCors({ codigo: r.codigo, s, wa: env.ELTALLER_WA, negocio: r.negocio || "" });
  }
  if (p === "/entrar/estado") {
    const s = url.searchParams.get("s") || "";
    if (!valido(s)) return jsonCors({ error: "s" }, 400);
    return jsonCors(await cajaPedir(env, "ruben", "/ruben/linea", { que: "estado", sh: await sha256hex(s) }));
  }
  if (p === "/yo") {
    const r = th ? await cajaPedir(env, "ruben", "/ruben/linea", { que: "yo", th }) : {};
    if (!r.de) return jsonCors({ error: "sesión" }, 401);
    const mision = misionDe(r, r.dueno);
    const lista = MISIONES(r.ig).map((x) => ({ ...x, hecha: x.id === "video" ? !!r.video : x.id === "computador" ? r.dueno : false }));
    return jsonCors({ numero: "+" + r.de.slice(0, -4).replace(/\d/g, (c, i) => (i < 3 ? c : "•")) + r.de.slice(-4),
      ig: r.ig || "", plan: r.pago ? { negocio: r.negocio || "", desde: r.desde, cancelable: !!env.STRIPE_KEY } : null, pagar: "https://buy.stripe.com/5kQ28s6CJ9b6aQg03QaVa03",
      wa: env.ELTALLER_WA, actual: mision || "semana", misiones: lista });
  }
  if (p === "/plan/cancelar" && request.method === "POST") {  // desde su hoja: cancela ya; el webhook devuelve lo que no usó
    const pl = th ? await cajaPedir(env, "ruben", "/ruben/linea", { que: "mi_plan", th }) : {};
    if (!pl.sub) return jsonCors({ error: "No encuentro tu plan." }, 404);
    try { await stripeApi(env, "DELETE", "subscriptions/" + encodeURIComponent(pl.sub)); }
    catch (x) { return jsonCors({ error: "No pude cancelarlo: " + (x && x.message) + ". Escríbele a JP." }, 502); }
    return jsonCors({ ok: true });
  }
  if (p === "/salir" && request.method === "POST") {
    if (th) await cajaPedir(env, "ruben", "/ruben/linea", { que: "salir", th });
    return jsonCors({ ok: true });
  }
  return jsonCors({ error: "no existe" }, 404);
}

async function ruben(request, env, url) {
  const p = url.pathname;
  if (!env.RUBEN_PNID || !env.RUBEN_WA_TOKEN) return json({ error: "Rubén todavía no está en la API de WhatsApp" }, 404);
  try {
    if (p === "/ruben/alta" && request.method === "POST") {
      // La llave de su espacio en El Taller (eltallerconjp): la revisa el Worker el-taller (TALLER.llave → {id, telefono} | null)
      const llave = (request.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
      const cuenta = llave && env.TALLER ? await env.TALLER.llave(llave) : null;
      if (llave && env.TALLER && !cuenta) return json({ error: "llave" }, 401);
      // Sin llave (JP, 2026-11-26: "cualquiera pega la línea"): un computador nuevo se suma igual. Su dueño queda atado
      // cuando le manda al bot el código de pareo de ese computador. Tope por IP para que nadie llene la caja.
      if (!cuenta) {
        const ip = request.headers.get("cf-connecting-ip") || "sin-ip", hora = Math.floor(Date.now() / 3600e3);
        const t = await cajaPedir(env, "alta:" + ip, "/leer");
        const n = t.hora === hora ? (t.n || 0) + 1 : 1;
        if (n > Number(env.RUBEN_ALTAS_HORA || 10)) return json({ error: "Demasiadas instalaciones desde aquí en una hora. Prueba más tarde." }, 429);
        await cajaPedir(env, "alta:" + ip, "/guardar", { hora, n });
      }
      const d = await request.json().catch(() => ({}));
      let cliente = "", clave = "";
      if (valido(d.cliente || "") && d.clave) {  // el computador ya tiene su cliente (Instagram por El Taller): sigue el mismo
        const c = await cajaPedir(env, "cliente:" + d.cliente, "/leer");
        if (c.clave_h && (await igual(await sha256hex(String(d.clave)), c.clave_h))) cliente = d.cliente;
      }
      if (!cliente) {
        cliente = azar(18); clave = azar(32);
        await cajaPedir(env, "cliente:" + cliente, "/guardar", { clave_h: await sha256hex(clave), creado: Date.now() });
      }
      await cajaPedir(env, "cliente:" + cliente, "/guardar", { ruben: true, cuenta: cuenta ? cuenta.id : "" });
      // si el código de instalación se lo mandó Rubén por WhatsApp, ese teléfono ya probó que es suyo: queda atado sin código de pareo
      const dueno = (cuenta && cuenta.telefono) || "";
      if (dueno) {
        const a = await cajaPedir(env, "ruben", "/ruben/atar", { de: dueno, cliente });
        if (a.video) {  // su video de la misión 1, mandado antes de tener computador
          const n = String(dueno).replace(/\D/g, ""), v = videoMision(env, n, a.video);
          await cajaPedir(env, "cliente:" + cliente, "/ruben/meter", { aviso: { object: "whatsapp_business_account", entry: [v.entrada] },
            ids: v.ids, duenos: [n], leads: [], limite: 864e5 });
        }
      }
      // el computador que se instala con la cuenta de El Taller pasa a ser el de El Taller: le llegan los que escriben sin ser dueños
      if (env.RUBEN_CUENTA_PROPIA && cuenta && cuenta.id === env.RUBEN_CUENTA_PROPIA && dueno) await cajaPedir(env, "ruben", "/ruben/propio", { cliente });
      return json({ cliente, clave, phone_number_id: env.RUBEN_PNID, numero: env.ELTALLER_WA ? "+" + env.ELTALLER_WA : "", nombre: "Rubén", dueno });
    }
    if (p === "/ruben/admin/atar" && request.method === "POST") {
      // JP (2026-12-11, después de Fran): el código de pareo es raro para un dueño "cero tecnológico", y si escribe antes de
      // usarlo le contesta otro Rubén. El Taller ata su número a su computador antes: su primer «hola» ya le llega a su Rubén.
      // Solo con RUBEN_ADMIN_CLAVE (vive en el computador de JP). Nunca pisa la ruta de otro computador sin {forzar: true}.
      const k = (request.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
      if (!env.RUBEN_ADMIN_CLAVE || !k || !(await igual(k, env.RUBEN_ADMIN_CLAVE))) return json({ error: "clave" }, 401);
      const d = await request.json().catch(() => ({}));
      const de = String(d.de || "").replace(/\D/g, "");
      if (de.length < 8 || !valido(d.cliente || "")) return json({ error: "falta de (el número) o cliente" }, 400);
      if (!(await cajaPedir(env, "cliente:" + d.cliente, "/leer")).ruben) return json({ error: "ese computador no está con Rubén" }, 404);
      const antes = (await cajaPedir(env, "ruben", "/ruben/ruta", { de })).cliente || "";
      if (antes && antes !== d.cliente && !d.forzar) return json({ error: "ese número ya es dueño de otro computador", antes }, 409);
      await cajaPedir(env, "ruben", "/ruben/atar", { de, cliente: d.cliente });
      return json({ ok: true, de, antes });
    }
    if (p === "/ruben/admin/pruebas" && request.method === "POST") {  // el computador de las pruebas (La prueba)
      const k = (request.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
      if (!env.RUBEN_ADMIN_CLAVE || !k || !(await igual(k, env.RUBEN_ADMIN_CLAVE))) return json({ error: "clave" }, 401);
      const d = await request.json().catch(() => ({}));
      if (d.cliente && (!valido(d.cliente) || !(await cajaPedir(env, "cliente:" + d.cliente, "/leer")).ruben)) return json({ error: "ese computador no está con Rubén" }, 404);
      await cajaPedir(env, "ruben", "/ruben/pruebas", { cliente: d.cliente || "" });
      return json({ ok: true, cliente: d.cliente || "" });
    }
    if (p === "/ruben/pin/ver" || ((p === "/ruben/pin/crear" || p === "/ruben/pin/probar") && request.method === "POST")) {
      // la página del PIN: el pedido (r) es la llave; el PIN va en el cuerpo y nunca vuelve en una respuesta
      const d = p === "/ruben/pin/ver" ? { c: url.searchParams.get("c"), r: url.searchParams.get("r") } : await request.json().catch(() => ({}));
      if (!valido(d.c || "") || !valido(d.r || "")) return json({ error: "Este enlace no es válido" }, 400);
      const r = await cajaPedir(env, "cliente:" + d.c, p, { r: d.r, pin: d.pin, pin2: d.pin2 });
      return json(r, r.error ? 400 : 200);
    }
    const cliente = await clienteOk(request, env, url);
    if (!cliente) return json({ error: "clave" }, 401);
    if (!(await cajaPedir(env, "cliente:" + cliente, "/leer")).ruben) return json({ error: "este computador no está con Rubén" }, 403);
    if (p === "/ruben/pin/pedir" && request.method === "POST") {
      const d = await request.json().catch(() => ({}));
      const resumen = String(d.resumen || "").replace(/\s+/g, " ").trim().slice(0, 300);
      if (!resumen) return json({ error: "falta el resumen" }, 400);
      const a = String(d.to || "").replace(/\D/g, "");
      if (!a || (await cajaPedir(env, "ruben", "/ruben/ruta", { de: a })).cliente !== cliente) return json({ error: "ese número no es dueño de este computador" }, 403);
      const r = await cajaPedir(env, "cliente:" + cliente, "/ruben/pin/pedir", { resumen, vida: Number(env.RUBEN_PIN_SEG || 900) * 1000 });
      const enlace = `${url.origin}/pin/?c=${encodeURIComponent(cliente)}&r=${encodeURIComponent(r.r)}`;
      const texto = r.crear
        ? `Para cambiar cómo funciona el sistema te pido un PIN, que vive en la web de El Taller y solo sabes tú. Créalo aquí (sirve una vez, 15 min):\n${enlace}\n\nApenas lo crees, sigo con: «${resumen}».`
        : `Para cambiar el sistema, pon tu PIN aquí (15 min):\n${enlace}\n\nApenas lo pongas, sigo con: «${resumen}».`;
      await rubenTexto(env, a, texto);
      return json({ q: r.q, crear: r.crear });
    }
    if (p === "/ruben/pin/estado") return json(await cajaPedir(env, "cliente:" + cliente, "/ruben/pin/estado", { q: url.searchParams.get("q") || "" }));
    if (p === "/ruben/codigo" && request.method === "POST") {
      const codigo = String((await request.json().catch(() => ({}))).codigo || "").replace(/\s+/g, "").toUpperCase();
      if (!CODIGO_PAREO.test(codigo)) return json({ error: "código" }, 400);
      return json(await cajaPedir(env, "ruben", "/ruben/codigo", { codigo, cliente }));
    }
    if (p === "/ruben/enviar" && request.method === "POST") {
      const d = await request.json().catch(() => ({}));
      if (d.leido) {  // "leído" + "escribiendo…" de un mensaje que le llegó a él
        if (!(await cajaPedir(env, "cliente:" + cliente, "/ruben/tiene", { id: String(d.leido) })).ok) return json({ error: "no es tuyo" }, 403);
        const t = String(d.leido).match(/^tg:(-?\d+):\d+$/);  // Telegram no tiene "leído" para bots: solo "escribiendo…"
        if (t) return json(await tg(env, "sendChatAction", { chat_id: t[1], action: "typing" }));
        return json(await graph(env, "POST", `${env.RUBEN_PNID}/messages`, env.RUBEN_WA_TOKEN,
          { messaging_product: "whatsapp", status: "read", message_id: String(d.leido), typing_indicator: { type: "text" } }));
      }
      if (d.reaccion) {  // el emoji al tiro: solo a un mensaje que le llegó a él, de un dueño suyo, y un emoji (no texto)
        const e = String(d.emoji || "");
        if (!e || e.length > 8 || /[\p{L}\p{N}\s]/u.test(e)) return json({ error: "emoji" }, 400);
        if (!(await cajaPedir(env, "cliente:" + cliente, "/ruben/tiene", { id: String(d.reaccion) })).ok) return json({ error: "no es tuyo" }, 403);
        const de = String(d.to || "").replace(/\D/g, "");
        if (!de || (await cajaPedir(env, "ruben", "/ruben/ruta", { de })).cliente !== cliente) return json({ error: "ese número no es dueño de este computador" }, 403);
        return json(await graph(env, "POST", `${env.RUBEN_PNID}/messages`, env.RUBEN_WA_TOKEN,
          { messaging_product: "whatsapp", recipient_type: "individual", to: de, type: "reaction", reaction: { message_id: String(d.reaccion), emoji: e } }));
      }
      const a = String(d.to || "").replace(/\D/g, "");
      if (!a || typeof d.texto !== "string" || !d.texto.trim()) return json({ error: "falta to o texto" }, 400);
      // A sus dueños, siempre. El computador de El Taller además contesta a quien le escribió en las últimas 24 h (la
      // ventana de Meta): Rubén nunca le escribe primero a nadie.
      const ru = await cajaPedir(env, "ruben", "/ruben/ruta", { de: a });
      const dueno = ru.cliente === cliente;
      const lead = !dueno && (cliente === (ru.propio || env.RUBEN_CLIENTE_PROPIO) || cliente === ru.pruebas) && (await cajaPedir(env, "cliente:" + cliente, "/ruben/lead", { de: a })).ok;
      if (!dueno && !lead) return json({ error: "ese número no es dueño de este computador" }, 403);
      const r = await rubenTexto(env, a, d.texto);
      const t = String((r.messages && r.messages[0] && r.messages[0].id) || "").match(/^tg:(-?\d+):/);
      if (t) {  // contestó: lo que estaba en 👀 pasa a 👍
        const { ids } = await cajaPedir(env, "ruben", "/ruben/vistos", { que: "sacar", chat: t[1] });
        for (const id of ids || []) await tgReaccion(env, t[1], id, "👍");
      }
      return json(r);
    }
    if (p === "/ruben/archivo" && request.method === "POST") {
      // A sus dueños, siempre. El computador de El Taller (y el de las pruebas) además le devuelve archivos (sus reels) a quien
      // le escribió en las últimas 24 h, igual que el texto: los demás computadores nunca le mandan archivos a un lead.
      const a = String(url.searchParams.get("to") || "").replace(/\D/g, "");
      const ru = a ? await cajaPedir(env, "ruben", "/ruben/ruta", { de: a }) : {};
      const dueno = !!a && ru.cliente === cliente;
      const lead = !!a && !dueno && (cliente === (ru.propio || env.RUBEN_CLIENTE_PROPIO) || cliente === ru.pruebas) && (await cajaPedir(env, "cliente:" + cliente, "/ruben/lead", { de: a })).ok;
      if (!dueno && !lead) return json({ error: "ese número no es dueño de este computador" }, 403);
      if (Number(request.headers.get("content-length") || 0) > ARCHIVO_MAX) return json({ error: `pesa más de ${ARCHIVO_MAX >> 20} MB` }, 413);
      const datos = await request.arrayBuffer();
      if (!datos.byteLength) return json({ error: "el archivo llegó vacío" }, 400);
      if (datos.byteLength > ARCHIVO_MAX) return json({ error: `pesa más de ${ARCHIVO_MAX >> 20} MB` }, 413);
      const mime = (request.headers.get("content-type") || "application/octet-stream").split(";")[0].trim();
      const nombre = String(url.searchParams.get("nombre") || "").replace(/[\x00-\x1f"\\/]+/g, "").slice(0, 120) || "archivo";
      const chat = await tgChat(env, a);
      if (chat) return json(await tgArchivo(env, chat, datos, mime, nombre));
      const f = new FormData();
      f.append("messaging_product", "whatsapp");
      f.append("type", mime);
      f.append("file", new Blob([datos], { type: mime }), nombre);
      const r = await fetch(`${env.GRAPH_BASE || "https://graph.facebook.com"}/${env.GRAPH_VERSION || "v27.0"}/${env.RUBEN_PNID}/media`,
        { method: "POST", headers: { authorization: "Bearer " + env.RUBEN_WA_TOKEN }, body: f });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || !j.id) return json({ error: (j.error && j.error.message) || "Meta no aceptó el archivo (" + r.status + ")" }, 502);
      const tipo = waTipo(mime, datos.byteLength);
      const env_ = await graph(env, "POST", `${env.RUBEN_PNID}/messages`, env.RUBEN_WA_TOKEN,
        { messaging_product: "whatsapp", to: a, type: tipo, [tipo]: { id: j.id, ...(tipo === "document" ? { filename: nombre } : {}) } });
      // un video que el Rubén de las pruebas le entrega a alguien sin plan: cuenta para cerrar su prueba (La prueba)
      if (lead && cliente === ru.pruebas && mime.startsWith("video/") && env_.messages) await cajaPedir(env, "ruben", "/ruben/linea", { de: a, que: "prueba", paso: "entrega" });
      return json(env_);
    }
    if (p === "/ruben/media") {
      const id = url.searchParams.get("id") || "";
      if (!(await cajaPedir(env, "cliente:" + cliente, "/ruben/tiene", { id })).ok) return json({ error: "no es tuyo" }, 403);
      if (id.startsWith("tg:")) {  // Telegram deja bajar hasta 20 MB por bot
        const fl = await tg(env, "getFile", { file_id: id.slice(3) });
        const r = await fetch(`${env.TG_BASE || "https://api.telegram.org"}/file/bot${env.RUBEN_TG_TOKEN}/${fl.file_path}`);
        if (!r.ok) return json({ error: "Telegram no entregó el archivo (" + r.status + ")" }, 502);
        return new Response(r.body, { headers: { "content-type": r.headers.get("content-type") || "application/octet-stream",
          ...(fl.file_size ? { "x-tamano": String(fl.file_size) } : {}) } });
      }
      const j = await graph(env, "GET", encodeURIComponent(id), env.RUBEN_WA_TOKEN);
      const r = await fetch(j.url, { headers: { authorization: "Bearer " + env.RUBEN_WA_TOKEN } });
      if (!r.ok) return json({ error: "Meta no entregó el archivo (" + r.status + ")" }, 502);
      return new Response(r.body, { headers: { "content-type": j.mime_type || r.headers.get("content-type") || "application/octet-stream",
        ...(j.file_size ? { "x-tamano": String(j.file_size) } : {}) } });
    }
  } catch (e) {
    return json({ error: e.message }, 502);
  }
  return json({ error: "no existe" }, 404);
}

// ───────── Las direcciones: <nombre>.turuben.cl → el computador de cada dueño (2026-12-09) ─────────
// La app de Rubén en el teléfono habla directo con SU computador (el nodo): un túnel de Cloudflare por computador, creado
// aquí con la cuenta de El Taller (Anky), que solo deja pasar /app (lo demás: 404). Lo de adentro (su mundo, sus videos)
// nunca pasa por aquí. El computador guarda su clave; con ella cambia el puerto o vuelve a pedir el token del túnel.
//   POST /direccion {nombre, puerto}                 una nueva → {nombre, url, token, clave}
//   POST /direccion {actual, clave, puerto}          la que ya tiene → {nombre, url, token}
//   POST /direccion {borrar, clave}                  la suelta: túnel y nombre fuera
// Secreto: CF_API_TOKEN (cuenta: Cloudflare Tunnel Edit; zona turuben.cl: DNS Edit). Vars: CF_ACCOUNT_ID, CF_ZONE_ID.
const DIRECCION_RESERVADOS = new Set(["www", "staging", "reparto", "api", "app", "mail", "correo", "admin", "ruben", "taller",
  "eltaller", "pin", "conectar", "ayuda", "soporte", "status", "cdn", "static", "ns1", "ns2", "instalar", "install"]);
const DIRECCION_RESERVA = 10 * 60 * 1000;  // una que quedó a medio crear se libera a los 10 minutos

async function cf(env, metodo, ruta, cuerpo) {
  const r = await fetch("https://api.cloudflare.com/client/v4" + ruta, {
    method: metodo, headers: { authorization: "Bearer " + env.CF_API_TOKEN, "content-type": "application/json" },
    body: cuerpo ? JSON.stringify(cuerpo) : undefined,
  });
  const j = await r.json().catch(() => ({}));
  if (!j.success) throw new Error((j.errors && j.errors[0] && j.errors[0].message) || "Cloudflare respondió " + r.status);
  return j.result;
}

async function direccionPuerto(env, tunel, nombre, puerto) {
  const dom = env.DIRECCION_DOMINIO || "turuben.cl";
  await cf(env, "PUT", `/accounts/${env.CF_ACCOUNT_ID}/cfd_tunnel/${tunel}/configurations`, { config: { ingress: [
    { hostname: `${nombre}.${dom}`, path: "^/app(/.*)?$", service: `http://localhost:${puerto}` },
    { service: "http_status:404" },
  ] } });
}

async function direccion(request, env) {
  if (request.method !== "POST") return json({ error: "no existe" }, 404);
  if (!env.CF_API_TOKEN || !env.CF_ACCOUNT_ID || !env.CF_ZONE_ID) return json({ error: "Las direcciones todavía no están encendidas en El Taller" }, 503);
  const d = await request.json().catch(() => ({}));
  const puerto = Number(d.puerto), dom = env.DIRECCION_DOMINIO || "turuben.cl", acc = env.CF_ACCOUNT_ID;
  if (d.borrar) {  // el dueño la suelta (con su clave): se van el túnel, el nombre y lo guardado
    const n = String(d.borrar);
    const t = /^[a-z0-9-]{1,48}$/.test(n) ? await cajaPedir(env, "direccion:" + n, "/leer") : {};
    if (!t.clave_h || !(await igual(await sha256hex(String(d.clave || "")), t.clave_h))) return json({ error: "clave" }, 401);
    try {
      for (const r of await cf(env, "GET", `/zones/${env.CF_ZONE_ID}/dns_records?name=${n}.${dom}`))
        await cf(env, "DELETE", `/zones/${env.CF_ZONE_ID}/dns_records/${r.id}`);
      await cf(env, "DELETE", `/accounts/${acc}/cfd_tunnel/${t.tunel}/connections`).catch(() => {});
      await cf(env, "DELETE", `/accounts/${acc}/cfd_tunnel/${t.tunel}`);
      await cajaPedir(env, "direccion:" + n, "/borrar");
      return json({ ok: true });
    } catch (e) {
      console.log("direccion borrar", e && e.message);
      return json({ error: "No pude borrar la dirección: " + (e && e.message) }, 502);
    }
  }
  if (!Number.isInteger(puerto) || puerto < 1024 || puerto > 65535) return json({ error: "puerto" }, 400);
  try {
    if (d.actual) {  // la que ya tiene: con su clave, se queda con ella (y su puerto al día)
      const n = String(d.actual);
      const t = /^[a-z0-9-]{1,48}$/.test(n) ? await cajaPedir(env, "direccion:" + n, "/leer") : {};
      if (!t.clave_h || !(await igual(await sha256hex(String(d.clave || "")), t.clave_h))) return json({ error: "clave" }, 401);
      if (t.puerto !== puerto) {
        await direccionPuerto(env, t.tunel, n, puerto);
        await cajaPedir(env, "direccion:" + n, "/guardar", { puerto });
      }
      return json({ nombre: n, url: `https://${n}.${dom}`, token: await cf(env, "GET", `/accounts/${acc}/cfd_tunnel/${t.tunel}/token`) });
    }
    const ip = request.headers.get("cf-connecting-ip") || "sin-ip", hora = Math.floor(Date.now() / 3600e3);
    const tope = await cajaPedir(env, "direccion-ip:" + ip, "/leer");
    const veces = tope.hora === hora ? (tope.n || 0) + 1 : 1;
    if (veces > Number(env.DIRECCION_HORA || 5)) return json({ error: "Demasiadas direcciones desde aquí en una hora. Prueba más tarde." }, 429);
    await cajaPedir(env, "direccion-ip:" + ip, "/guardar", { hora, n: veces });
    const base = String(d.nombre || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "")
      .replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "ruben";
    let nombre = "";
    for (let i = 1; i <= 50 && !nombre; i++) {
      const n = i === 1 ? base : `${base}-${i}`;
      if (DIRECCION_RESERVADOS.has(n)) continue;
      const t = await cajaPedir(env, "direccion:" + n, "/leer");
      if (!t.tunel && !(t.reservando > Date.now() - DIRECCION_RESERVA)) nombre = n;
    }
    if (!nombre) return json({ error: "No encontré un nombre libre" }, 409);
    await cajaPedir(env, "direccion:" + nombre, "/guardar", { reservando: Date.now() });
    let tunel = null;
    try {
      tunel = await cf(env, "POST", `/accounts/${acc}/cfd_tunnel`, { name: `ruben-${nombre}`, config_src: "cloudflare" });
      await direccionPuerto(env, tunel.id, nombre, puerto);
      await cf(env, "POST", `/zones/${env.CF_ZONE_ID}/dns_records`, { type: "CNAME", name: `${nombre}.${dom}`,
        content: `${tunel.id}.cfargotunnel.com`, proxied: true, comment: "Rubén: la app de un dueño" });
      const clave = azar(32);
      await cajaPedir(env, "direccion:" + nombre, "/guardar", { tunel: tunel.id, puerto, clave_h: await sha256hex(clave), creada: Date.now(), reservando: 0 });
      return json({ nombre, url: `https://${nombre}.${dom}`, token: await cf(env, "GET", `/accounts/${acc}/cfd_tunnel/${tunel.id}/token`), clave });
    } catch (e) {  // a medio crear: no dejar túneles huérfanos en la cuenta
      if (tunel) await cf(env, "DELETE", `/accounts/${acc}/cfd_tunnel/${tunel.id}`).catch(() => {});
      await cajaPedir(env, "direccion:" + nombre, "/guardar", { reservando: 0 });
      throw e;
    }
  } catch (e) {
    console.log("direccion", e && e.message);
    return json({ error: "No pude crear la dirección: " + (e && e.message) }, 502);
  }
}

export default class Reparto extends WorkerEntrypoint {
  async fetch(request) {
    const env = this.env, ctx = this.ctx, url = new URL(request.url), p = url.pathname;
    if (p === "/telegram") return telegram(request, env, ctx);
    if (p === "/stripe") return stripe(request, env);
    if (p === "/entrar" || p === "/entrar/estado" || p === "/yo" || p === "/salir" || p === "/plan/cancelar") return entrar(request, env, url);
    if (p === "/relay") return relay(request, env, url, ctx);
    if (p.startsWith("/ruben/")) return ruben(request, env, url);
    if (p === "/direccion") return direccion(request, env);
    if (p === "/conectar" || p.startsWith("/conectar/")) return conectar(request, env, url);
    if (p === "/pin" || p.startsWith("/pin/")) return env.ASSETS.fetch(new Request(url.origin + "/pin/", request));
    if (p === "/") return Response.redirect("https://turuben.cl/", 302);
    return json({ error: "no existe" }, 404);
  }
  // RPC del Worker el-taller (service binding RUBEN)
  async meta(aviso, usados) { await meta(this.env, aviso, usados, this.ctx); }
  async texto(de, texto, preview = false) { return rubenTexto(this.env, de, texto, preview); }
}

// ───────── la caja: un Durable Object por sesión y por cliente (datos + cola de avisos) ─────────
export class Caja {
  constructor(state, env) { this.state = state; this.env = env; this.esperando = []; }
  // vigilar cada 10 min con una alarma de la caja "ruben" (la cuenta gratis de Cloudflare ya usa sus 5 crons): se arma con el
  // primer pago y se vuelve a armar mientras haya planes vivos.
  async alarm() {
    try { await vigilar(this.env); } catch (x) { console.log("vigilar", x && x.message); }
    for (const [, p] of await this.state.storage.list({ prefix: "pcod:" })) {
      if (p.estado !== "cancelado") return this.state.storage.setAlarm(Date.now() + vigilarCada(this.env));
    }
  }
  async meter(aviso) {
    const st = this.state.storage;
    const seq = ((await st.get("seq")) || 0) + 1;
    await st.put({ seq, ["ev:" + String(seq).padStart(12, "0")]: aviso });
    const viejos = await st.list({ prefix: "ev:", end: "ev:" + String(Math.max(0, seq - 1000)).padStart(12, "0") });
    if (viejos.size) await st.delete([...viejos.keys()]);
    // el reparto esperando en un WebSocket (/esperar): le llega lo nuevo y se cierra
    const ws = this.state.getWebSockets();
    for (const w of ws) {
      try {
        w.send(JSON.stringify({ eventos: await this.leer((w.deserializeAttachment() || {}).desde || 0), seq }));
        w.close(1000, "listo");
      } catch {}
    }
    const despierto = this.esperando.length > 0 || ws.length > 0;
    const w = this.esperando; this.esperando = []; w.forEach((f) => f());
    return { seq, despierto };
  }
  // lo que vino después de desde; lo que el servidor ya recibió (hasta desde) se borra
  async leer(desde) {
    const st = this.state.storage;
    const ev = await st.list({ prefix: "ev:", start: "ev:" + String(desde + 1).padStart(12, "0"), limit: 100 });
    if (desde > 0) {
      const vistos = await st.list({ prefix: "ev:", end: "ev:" + String(desde + 1).padStart(12, "0") });
      if (vistos.size) await st.delete([...vistos.keys()]);
    }
    return [...ev.entries()].map(([k, v]) => ({ seq: Number(k.slice(3)), aviso: v }));
  }
  webSocketClose(ws) { try { ws.close(1000, "listo"); } catch {} }
  webSocketError(ws) { try { ws.close(1011, "error"); } catch {} }
  async pin(que, d) {
    const st = this.state.storage, ya = Date.now();
    if (que === "pedir") {  // uno vivo a la vez: el anterior muere
      const antes = await st.get("pr_vivo");
      if (antes) await st.delete("pr:" + antes);
      const r = azar(24), q = azar(18), crear = !(await st.get("pin"));
      await st.put({ ["pr:" + r]: { resumen: d.resumen, crear, vence: ya + d.vida, intentos: 0, estado: "pendiente", q }, ["pq:" + q]: r, pr_vivo: r });
      return { r, q, crear };
    }
    if (que === "estado") d = { r: (typeof d.q === "string" && d.q && (await st.get("pq:" + d.q))) || "" };  // el computador pregunta con q, nunca con r
    const pr = typeof d.r === "string" && d.r ? await st.get("pr:" + d.r) : null;
    const vivo = pr && pr.estado === "pendiente" && ya < pr.vence;
    if (que === "estado") {
      if (pr && pr.estado === "ok") { await st.delete(["pr:" + d.r, "pq:" + pr.q]); return { estado: "ok" }; }  // se entrega una vez
      return { estado: vivo ? "pendiente" : "vencido" };
    }
    if (que === "ver") return pr ? { resumen: pr.resumen, crear: pr.crear, estado: vivo ? "pendiente" : pr.estado === "ok" ? "ok" : "vencido" } : { error: "Este enlace no existe" };
    if (!vivo) return { error: "Este enlace venció o ya se usó. Pídele a Rubén uno nuevo." };
    const pin = String(d.pin || "");
    if (!/^\d{6,12}$/.test(pin)) return { error: "El PIN son de 6 a 12 números" };
    if (que === "crear") {
      if (!pr.crear || (await st.get("pin"))) return { error: "Ya tienes un PIN: este enlace es para ponerlo, no para crearlo" };
      if (pin !== String(d.pin2 || "")) return { error: "Los dos PIN no son iguales" };
      const sal = azar(16);
      await st.put({ pin: { sal, hash: await pinHash(pin, sal), iter: PIN_ITER }, ["pr:" + d.r]: { ...pr, estado: "ok" } });
      return { ok: true };
    }
    if (que === "probar") {
      const guardado = await st.get("pin");
      if (!guardado) return { error: "Todavía no tienes PIN" };
      if ((await st.get("pin_bloqueo") || 0) > ya) return { error: "Demasiados intentos: el PIN queda bloqueado una hora" };
      if (await igual(await pinHash(pin, guardado.sal, guardado.iter), guardado.hash)) {
        await st.put("pr:" + d.r, { ...pr, estado: "ok" });
        return { ok: true };
      }
      const fallos = ((await st.get("pin_fallos")) || []).filter((t) => ya - t < 3600e3).concat(ya);
      const intentos = pr.intentos + 1;
      await st.put({ pin_fallos: fallos, ["pr:" + d.r]: { ...pr, intentos, estado: intentos >= 5 ? "muerto" : "pendiente" } });
      if (fallos.length >= 10) { await st.put("pin_bloqueo", ya + 3600e3); return { error: "Demasiados intentos: el PIN queda bloqueado una hora" }; }
      return { error: intentos >= 5 ? "PIN incorrecto. Este enlace ya no sirve: pídele a Rubén uno nuevo." : `PIN incorrecto (te quedan ${5 - intentos})` };
    }
    return { error: "no existe" };
  }
  // Entrar con WhatsApp, la línea y el Plan, en la caja "ruben" (ver esa sección arriba). Stripe reintenta: cada sesión entra una vez.
  async videoPendiente(de) {  // el video de la misión 1 de ese número, si todavía no se lo pasamos a su computador
    const x = await this.state.storage.get("per:" + de);
    if (!x || !x.video_msg || x.video_dado) return null;
    await this.state.storage.put("per:" + de, { ...x, video_dado: Date.now() });
    return x.video_msg;
  }
  async linea(d) {
    const st = this.state.storage, ya = Date.now();
    const plan = async (de) => { const c = de && (await st.get("plan:" + de)); const p = c && (await st.get("pcod:" + c)); return p && p.estado !== "cancelado" ? p : null; };
    const per = async (de) => (await st.get("per:" + de)) || {};
    const ponerPer = async (de, x) => st.put("per:" + de, { ...(await per(de)), ...x });
    const abc = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789", letras = (n) => Array.from(crypto.getRandomValues(new Uint8Array(n)), (b) => abc[b % abc.length]).join("");
    if (d.que === "nuevo") {
      const viejos = await st.list({ prefix: "ent:", limit: 200 });  // los logins vencidos se van al crear uno nuevo
      for (const [k, v] of viejos) if (ya > v.vence) await st.delete([k, "ents:" + v.sh]);
      let codigo;
      do codigo = "RUBEN-" + letras(6); while (await st.get("ent:" + codigo));
      await st.put({ ["ent:" + codigo]: { sh: d.sh, vence: ya + 10 * 60e3, ig: d.ig || "", pago: d.pago || "" }, ["ents:" + d.sh]: codigo });
      const pc = d.pago && (await st.get("pses:" + d.pago)), p = pc && (await st.get("pcod:" + pc));
      return { codigo, negocio: (p && p.negocio) || "" };
    }
    if (d.que === "estado") {
      const codigo = await st.get("ents:" + d.sh), e = codigo && (await st.get("ent:" + codigo));
      if (!e || ya > e.vence + 5 * 60e3) return { listo: false, vencido: true };
      if (!e.token) return { listo: false };
      await st.delete(["ent:" + codigo, "ents:" + d.sh]);  // el token se entrega una vez
      return { listo: true, token: e.token };
    }
    if (d.que === "usar") {  // su WhatsApp mandó el código: ese número es quien entra
      const e = await st.get("ent:" + d.codigo);
      if (!e || e.token || ya > e.vence) return { ok: false };
      const token = azar(32), th = await sha256hex(token);
      const sesd = ((await st.get("sesd:" + d.de)) || []).filter(Boolean).slice(-9);
      await st.put({ ["ent:" + d.codigo]: { ...e, token }, ["ses:" + th]: { de: d.de, vence: ya + 30 * 864e5 }, ["sesd:" + d.de]: [...sesd, th] });
      if (d.ig || e.ig) await ponerPer(d.de, { ig: d.ig || e.ig });
      const pc = e.pago && (await st.get("pses:" + e.pago));
      if (pc) {  // vino de pagar: su plan queda con este número aunque haya dado otro en Stripe
        const p = await st.get("pcod:" + pc);
        await st.put({ ["plan:" + d.de]: pc, ["pcod:" + pc]: { ...p, numeros: [...new Set([...(p.numeros || []), d.de])] } });
      }
      const conPlan = !!(await plan(d.de));
      if (conPlan) await ponerPer(d.de, { saludado: true });  // su respuesta al login es su bienvenida al plan
      return { ok: true, plan: conPlan };
    }
    if (d.que === "ver" || d.que === "yo") {
      let de = d.de;
      if (d.que === "yo") {
        const s = await st.get("ses:" + d.th);
        if (!s || ya > s.vence) return {};
        de = s.de;
      }
      const x = await per(de), p = await plan(de);
      return { de, ig: x.ig || (p && p.ig) || "", video: !!x.video, saludado: !!x.saludado, avisado: x.avisado || 0, prueba: x.prueba || {},
        dueno: !!(await st.get("de:" + de)), pago: !!p, negocio: (p && p.negocio) || "", desde: (p && p.desde) || 0 };
    }
    if (d.que === "video") {  // dado: ya le llegó a su computador (no hay que pasárselo después)
      await ponerPer(d.de, { video: d.msg.id, video_msg: d.msg, video_en: ya, ...(d.dado ? { video_dado: ya } : {}) });
      return { ok: true };
    }
    if (d.que === "prueba") {  // La prueba: un mensaje más, o un video entregado
      const pr = (await per(d.de)).prueba || { desde: ya };
      await ponerPer(d.de, { prueba: { ...pr, [d.paso === "entrega" ? "entregas" : "msgs"]: (pr[d.paso === "entrega" ? "entregas" : "msgs"] || 0) + 1 } });
      return { ok: true };
    }
    if (d.que === "saludado" || d.que === "avisado") { await ponerPer(d.de, { [d.que]: d.que === "avisado" ? ya : true }); return { ok: true }; }
    if (d.que === "salir") { await st.delete("ses:" + d.th); return { ok: true }; }
    if (d.que === "salir_todo") {
      const sesd = (await st.get("sesd:" + d.de)) || [];
      await st.delete([...sesd.map((h) => "ses:" + h), "sesd:" + d.de]);
      return { ok: true };
    }
    if (d.que === "pago") {
      if (await st.get("pses:" + d.sesion)) return { ok: true };
      let codigo;
      do codigo = "PLAN-" + letras(4); while (await st.get("pcod:" + codigo));
      await st.put({ ["pcod:" + codigo]: { codigo, negocio: d.negocio, ig: d.ig, de: d.de, numeros: d.de ? [d.de] : [], sesion: d.sesion, sub: d.sub,
        desde: ya, estado: "pagado" },
        ["pses:" + d.sesion]: codigo, ...(d.sub ? { ["psub:" + d.sub]: codigo } : {}), ...(d.de ? { ["plan:" + d.de]: codigo } : {}) });
      if (d.de && d.ig && !(await per(d.de)).ig) await ponerPer(d.de, { ig: d.ig });
      if (!(await st.getAlarm())) await st.setAlarm(ya + vigilarCada(this.env));  // empieza a vigilar (alarm)
      return { ok: true, codigo };
    }
    if (d.que === "cancelar") {
      const c = await st.get("psub:" + d.sub), p = c && (await st.get("pcod:" + c));
      if (!p) return { ok: false };
      if (p.estado !== "cancelado") await st.put("pcod:" + c, { ...p, estado: "cancelado", hasta: ya });
      return { ok: true, ya: p.estado === "cancelado", negocio: p.negocio, numeros: p.numeros || (p.de ? [p.de] : []) };
    }
    if (d.que === "reembolso") {
      const c = await st.get("psub:" + d.sub), p = c && (await st.get("pcod:" + c));
      if (p) await st.put("pcod:" + c, { ...p, reembolso: d.reembolso });
      return { ok: !!p };
    }
    if (d.que === "mi_plan") {  // el plan de quien tiene esta sesión (para cancelarlo desde su hoja)
      const s = await st.get("ses:" + d.th), p = s && ya < s.vence && (await plan(s.de));
      return p ? { sub: p.sub, codigo: p.codigo } : {};
    }
    if (d.que === "pagados") {  // los planes vivos y los computadores de sus números (lo que vigila la alarma)
      const lista = [];
      for (const [, p] of await st.list({ prefix: "pcod:" })) {
        if (p.estado === "cancelado") continue;
        const numeros = p.numeros || (p.de ? [p.de] : []), clientes = {};
        for (const n of numeros) { const c = await st.get("de:" + n); if (c) clientes[c] = n; }
        lista.push({ codigo: p.codigo, negocio: p.negocio, clientes, apagados: p.apagados || {} });
      }
      return { lista };
    }
    if (d.que === "apagado") {  // marca (o desmarca) el aviso de apagón de un computador de ese plan: un aviso por apagón
      const p = await st.get("pcod:" + d.codigo);
      if (p) await st.put("pcod:" + d.codigo, { ...p, apagados: { ...(p.apagados || {}), [d.cliente]: d.valor || undefined } });
      return { ok: true };
    }
    if (d.que === "jp") {  // los números dueños del computador de El Taller: a ellos van los avisos de El Taller
      const propio = (await st.get("propio")) || d.propio || "", out = [];
      if (propio) for (const [k, v] of await st.list({ prefix: "de:" })) if (v === propio) out.push(k.slice(3));
      return { numeros: out };
    }
    return { error: "no existe" };
  }
  async fetch(request) {
    const url = new URL(request.url), st = this.state.storage;
    if (url.pathname === "/leer") return Response.json((await st.get("datos")) || {});
    if (url.pathname === "/guardar") {
      const nuevo = await request.json();
      await st.put("datos", { ...((await st.get("datos")) || {}), ...nuevo });
      return Response.json({ ok: true });
    }
    if (url.pathname === "/borrar") { await st.delete("datos"); return Response.json({ ok: true }); }
    if (url.pathname === "/meter") return Response.json({ ok: true, seq: (await this.meter(await request.json())).seq });
    // Rubén, en la caja "ruben": quién es dueño de qué computador (de:<número>) y los códigos de pareo vivos (cod:<código>)
    if (url.pathname === "/ruben/ruta") {
      const { de, codigo, canal } = await request.json();
      if (canal && (await st.get("can:" + de)) !== canal) await st.put("can:" + de, canal);  // por dónde le escribió la última vez
      const k = codigo && (await st.get("cod:" + codigo));
      if (k && Date.now() < k.vence) {  // manda el código de un computador: desde ahora es su dueño (sirve una vez)
        await st.delete(["cod:" + codigo, "codc:" + k.c]);
        await st.put("de:" + de, k.c);
        return Response.json({ cliente: k.c, atado: true, propio: (await st.get("propio")) || "", pruebas: (await st.get("pruebas")) || "", video: await this.videoPendiente(de) });
      }
      return Response.json({ cliente: (await st.get("de:" + de)) || "", propio: (await st.get("propio")) || "", pruebas: (await st.get("pruebas")) || "" });
    }
    if (url.pathname === "/ruben/tg") {  // Telegram: el número que compartió cada usuario (tgu:<id>) y el chat de cada número (tgc:<número>)
      const d = await request.json();
      if (d.que === "atar") {
        const antes = await st.get("tgu:" + d.uid);
        if (antes && antes !== d.de) await st.delete("tgc:" + antes);
        await st.put({ ["tgu:" + d.uid]: d.de, ["tgc:" + d.de]: d.chat, ["can:" + d.de]: "tg" });
        return Response.json({ ok: true });
      }
      if (d.que === "de") return Response.json({ de: (await st.get("tgu:" + d.uid)) || "" });
      if (d.que === "chat") return Response.json({ chat: (await st.get("can:" + d.de)) === "tg" ? (await st.get("tgc:" + d.de)) || "" : "" });
      return Response.json({ error: "no existe" }, { status: 404 });
    }
    if (url.pathname === "/ruben/vistos") {  // los mensajes de cada chat de Telegram que están en 👀 (vis:<chat>)
      const { que, chat, ids } = await request.json();
      const antes = (await st.get("vis:" + chat)) || [];
      if (que === "poner") { await st.put("vis:" + chat, [...new Set([...antes, ...ids])].slice(-50)); return Response.json({ ok: true }); }
      await st.delete("vis:" + chat);
      return Response.json({ ids: antes });
    }
    if (url.pathname === "/ruben/pruebas") {  // el computador que hace los reels de prueba ("" = ninguno: vuelve la heurística)
      const { cliente } = await request.json();
      if (cliente) await st.put("pruebas", cliente); else await st.delete("pruebas");
      return Response.json({ ok: true });
    }
    if (url.pathname === "/ruben/propio") {  // el computador de El Taller (reemplaza a RUBEN_CLIENTE_PROPIO)
      await st.put("propio", (await request.json()).cliente);
      return Response.json({ ok: true });
    }
    if (url.pathname === "/ruben/atar") {  // el teléfono que recibió el código de instalación: dueño de ese computador
      const { de, cliente } = await request.json();
      await st.put("de:" + de, cliente);
      return Response.json({ ok: true, video: await this.videoPendiente(String(de).replace(/\D/g, "")) });
    }
    if (url.pathname === "/ruben/codigo") {
      const { codigo, cliente } = await request.json();
      const otro = await st.get("cod:" + codigo);
      if (otro && otro.c !== cliente && Date.now() < otro.vence) return Response.json({ error: "código" }, { status: 409 });
      const antes = await st.get("codc:" + cliente);  // un computador tiene un código vivo a la vez
      if (antes) await st.delete("cod:" + antes);
      await st.put({ ["cod:" + codigo]: { c: cliente, vence: Date.now() + SESION_TTL }, ["codc:" + cliente]: codigo });
      return Response.json({ ok: true });
    }
    // Rubén, en la caja de cada cliente: sus avisos + los ids que le llegaron (para "leído" y archivos) + el aviso de apagado
    if (url.pathname === "/ruben/meter") {
      const { aviso, ids, duenos, leads, limite } = await request.json();
      const { seq, despierto } = await this.meter(aviso);
      const mios = (await st.get("ids")) || {}, ya = Date.now();
      for (const id of ids || []) mios[id] = ya;
      for (const [id, t] of Object.entries(mios)) if (ya - t > 7 * 864e5) delete mios[id];
      await st.put("ids", mios);
      if ((leads || []).length) {
        const ld = (await st.get("leads")) || {};
        for (const de of leads) ld[de] = ya;
        for (const [de, t] of Object.entries(ld)) if (ya - t > 864e5) delete ld[de];
        await st.put("leads", ld);
      }
      const visto = (await st.get("visto")) || 0;
      let avisar = [];
      if (!despierto && ya - visto > limite && !(await st.get("avisado")) && (duenos || []).length) {
        avisar = [...new Set(duenos)];
        await st.put("avisado", true);
      }
      return Response.json({ ok: true, seq, visto, avisar });
    }
    if (url.pathname === "/ruben/linea") return Response.json(await this.linea(await request.json()));
    if (url.pathname === "/ruben/visto") return Response.json({ visto: (await st.get("visto")) || 0 });
    if (url.pathname === "/ruben/lead") {  // ¿este número le escribió en las últimas 24 h?
      const { de } = await request.json();
      const t = ((await st.get("leads")) || {})[de];
      return Response.json({ ok: !!(t && Date.now() - t < 864e5) });
    }
    // El PIN del dueño, en la caja de su cliente: pin {sal, hash, iter} · pr:<r> los pedidos · fallos (última hora) · bloqueo
    if (url.pathname.startsWith("/ruben/pin/")) return Response.json(await this.pin(url.pathname.slice(11), await request.json()));
    if (url.pathname === "/ruben/tiene") {
      const { id } = await request.json();
      return Response.json({ ok: !!(id && ((await st.get("ids")) || {})[id]) });
    }
    if (url.pathname === "/esperar") {  // /relay: lo nuevo ya, o un WebSocket que hiberna hasta que meter tenga algo
      await st.put({ visto: Date.now(), avisado: false });  // el computador está aquí
      const desde = Number(url.searchParams.get("desde") || 0);
      const ev = await this.leer(desde);
      if (ev.length || request.headers.get("upgrade") !== "websocket") return Response.json({ eventos: ev, seq: (await st.get("seq")) || 0 });
      const [afuera, adentro] = Object.values(new WebSocketPair());
      adentro.serializeAttachment({ desde });
      this.state.acceptWebSocket(adentro);
      return new Response(null, { status: 101, webSocket: afuera });
    }
    if (url.pathname === "/sacar") {  // la espera de antes (la caja despierta mientras espera): ya nadie la usa
      await st.put({ visto: Date.now(), avisado: false });  // el computador está aquí
      const desde = Number(url.searchParams.get("desde") || 0);
      const espera = Math.min(25, Number(url.searchParams.get("espera") || 0)) * 1000;
      const leer = () => this.leer(desde);
      let ev = await leer();
      if (!ev.length && espera) {
        await new Promise((ok) => { const t = setTimeout(ok, espera); this.esperando.push(() => { clearTimeout(t); ok(); }); });
        ev = await leer();
        await st.put("visto", Date.now());
      }
      return Response.json({ eventos: ev, seq: (await st.get("seq")) || 0 });
    }
    return new Response("no", { status: 404 });
  }
}
