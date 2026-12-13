import { Suspense, useEffect, useRef, useState } from "react";
import { Canvas } from "@react-three/fiber";
import Escena from "./escena/Escena.jsx";
import Info from "./Info.jsx";
import { Cabeza } from "./escena/estados.js";
import { OS_INICIAL, MOVIL, linea, seguirAvance, PASOS, panel } from "./instalar.js";

const SISTEMAS = [
  { os: "mac", nombre: "macOS", icono: <path d="M16.4 12.6c0-2.6 2.1-3.8 2.2-3.9-1.2-1.8-3.1-2-3.7-2-1.6-.2-3.1.9-3.9.9-.8 0-2-.9-3.4-.9-1.7 0-3.3 1-4.2 2.6-1.8 3.1-.5 7.7 1.3 10.2.9 1.2 1.9 2.6 3.2 2.6 1.3-.1 1.8-.8 3.3-.8s2 .8 3.4.8c1.4 0 2.3-1.3 3.1-2.5 1-1.4 1.4-2.8 1.4-2.9-.1 0-2.7-1-2.7-4.1zM13.9 5c.7-.9 1.2-2 1-3.2-1 0-2.3.7-3 1.6-.7.8-1.2 2-1.1 3.1 1.2.1 2.3-.6 3.1-1.5z" /> },
  { os: "linux", nombre: "Linux", icono: <path d="M12 2c-2.2 0-3.6 1.9-3.6 4.6 0 1.6-.6 2.6-1.6 4-1.2 1.6-2.4 3.4-2.4 5.7 0 .5.1.9.2 1.3-.7.4-1.5 1-1.5 1.9 0 1.4 2 1.6 3.4 2.2 1.1.4 1.8.4 2.4-.2.9.4 2 .6 3.1.6s2.2-.2 3.1-.6c.6.6 1.3.6 2.4.2 1.4-.6 3.4-.8 3.4-2.2 0-.9-.8-1.5-1.5-1.9.1-.4.2-.8.2-1.3 0-2.3-1.2-4.1-2.4-5.7-1-1.4-1.6-2.4-1.6-4C15.6 3.9 14.2 2 12 2zm-1.6 4.2c.4 0 .7.5.7 1.1s-.3 1.1-.7 1.1-.7-.5-.7-1.1.3-1.1.7-1.1zm3.2 0c.4 0 .7.5.7 1.1s-.3 1.1-.7 1.1-.7-.5-.7-1.1.3-1.1.7-1.1zM12 9c.9 0 2 .6 2 1s-1.1 1-2 1-2-.6-2-1 1.1-1 2-1z" /> },
  { os: "win", nombre: "Windows", icono: <path d="M3 5.5 10.4 4.5v7H3zm8.3-1.1L21 3v8.5h-9.7zM3 12.5h7.4v7L3 18.5zm8.3 0H21V21l-9.7-1.4z" /> },
];

const AVANZA = { empezo: 12, python: 38, git: 52, taller: 70, arranca: 90 };

// Entrar con WhatsApp (ver reparto «Entrar con WhatsApp»): la página pide un código, el botón abre WhatsApp con el texto ya
// escrito y, cuando llega, el reparto le da a esta pestaña un token (30 días, en localStorage). Logueado, el hero es su hoja:
// su misión de ahora, grande, y su acción. Después de pagar, Stripe vuelve con ?pago=<sesión> y el login lleva ese pago.
const REPARTO = import.meta.env.VITE_REPARTO || "https://reparto.turuben.cl";  // VITE_REPARTO: un reparto local, para probar
const PAGO = new URLSearchParams(location.search).get("pago") || "";
const guardado = { leer: () => { try { return localStorage.getItem("ruben_token") || ""; } catch { return ""; } },
  poner: (t) => { try { t ? localStorage.setItem("ruben_token", t) : localStorage.removeItem("ruben_token"); } catch {} } };
const wa = (n, texto) => `https://wa.me/${n}${texto ? "?text=" + encodeURIComponent(texto) : ""}`;
// La puerta de entrada (JP, 2026-12-13): qué es Rubén en una frase y un botón que abre WhatsApp con el mensaje ya escrito.
// Sin código ni login: quien escribe primero es el dueño, y ese mensaje es el que abre todo (lo contesta lineaRuben, en el reparto).
const RUBEN_WA = "56948455809";  // el WhatsApp de Rubén (ELTALLER_WA en el reparto)
const HOLA = "Hola Ruben, necesito tu ayuda con el instagram de mi empresa";

function Escribir() {
  return (
    <section className="linea panel-ruben escribir" aria-label="Escríbele a Rubén">
      <p className="dice">Rubén es el encargado de redes sociales de tu negocio.</p>
      <p>Tú vives tu negocio. Rubén te ayuda a contarlo.</p>
      <a className="boton" href={wa(RUBEN_WA, HOLA)} target="_blank" rel="noopener">Escríbele por WhatsApp</a>
    </section>
  );
}

function Entrar({ alEntrar, alCerrar }) {
  const [e, setE] = useState(null);
  const [ig, setIg] = useState("");
  useEffect(() => {
    let vivo = true, t;
    (async () => {
      try {
        const r = await (await fetch(REPARTO + "/entrar", { method: "POST", body: JSON.stringify({ pago: PAGO }) })).json();
        if (!vivo) return;
        setE(r);
        (async function mirar() {  // hasta que su WhatsApp mande el código (10 minutos)
          try {
            const x = await (await fetch(`${REPARTO}/entrar/estado?s=${r.s}`, { cache: "no-store" })).json();
            if (x.token) return alEntrar(x.token);
            if (x.vencido) return vivo && setE(null);
          } catch {}
          if (vivo) t = setTimeout(mirar, 2000);
        })();
      } catch {}
    })();
    return () => { vivo = false; clearTimeout(t); };
  }, []);
  const arroba = ig.trim().replace(/^@+/, "").replace(/[^A-Za-z0-9._]/g, "");
  const texto = e && `Entrar a Rubén: ${e.codigo}` + (arroba ? ` · @${arroba}` : "");
  return (
    <section className="linea panel-ruben" aria-label="Entrar con WhatsApp">
      {PAGO && <p className="hecho">Pagaste ✓{e?.negocio ? " · " + e.negocio : ""}</p>}
      <p>Entras con tu WhatsApp: le mandas a Rubén un mensaje que ya está escrito, y él te contesta con tu primera misión.</p>
      <label className="arroba"><span>@</span><input value={ig} onChange={(x) => setIg(x.target.value.replace(/^@+/, ""))} placeholder="el Instagram de tu negocio (opcional)"
        autoCapitalize="none" autoCorrect="off" spellCheck="false" /></label>
      {e ? <a className="boton" href={wa(e.wa, texto)} target="_blank" rel="noopener">Entrar con WhatsApp</a>
        : <span className="boton apagado">Preparando…</span>}
      {e && <small>Esperando tu mensaje… cuando lo mandes, esta página se abre sola.</small>}
      {!PAGO && <button className="mas" onClick={alCerrar}>volver</button>}
    </section>
  );
}

function Hoja({ yo, token, salir, instalar }) {
  const n = yo.misiones.findIndex((x) => x.id === yo.actual), m = yo.misiones[n];
  const [cancelar, setCancelar] = useState("");  // "" · "seguro" · "enviando" · "listo" · un error
  async function cancelarPlan() {
    setCancelar("enviando");
    try {
      const r = await (await fetch(REPARTO + "/plan/cancelar", { method: "POST", headers: { authorization: "Bearer " + token } })).json();
      setCancelar(r.ok ? "listo" : r.error || "No pude cancelarlo. Escríbele a JP.");
    } catch { setCancelar("No pude cancelarlo. Escríbele a JP."); }
  }
  return (
    <section className="linea panel-ruben hoja" aria-label="Tus misiones">
      <p className="quien">{yo.numero}{yo.ig ? " · @" + yo.ig : ""}{yo.plan ? <b> · Plan Rubén ✓</b> : null} <button className="mas" onClick={salir}>salir</button></p>
      <ol className="puntos" aria-hidden="true">{yo.misiones.map((x, i) => <li key={x.id} className={x.hecha ? "hecha" : i === n ? "ahora" : ""} />)}</ol>
      <p className="ceja">misión {n + 1} de {yo.misiones.length}</p>
      <h2>{m.t}</h2>
      <p>{m.d}</p>
      {m.id === "computador" ? instalar
        : <a className="boton" href={wa(yo.wa)} target="_blank" rel="noopener">{m.id === "video" ? "Mandar mi video a Rubén" : "Hablarle a Rubén"}</a>}
      {!yo.plan && <small>Sin plan, Rubén te contesta con pasos fijos. Con el Plan Rubén te contesta con inteligencia. <a href={yo.pagar}>Pagar 88 USD</a></small>}
      {yo.plan?.cancelable && (cancelar === "listo" ? <small>Cancelado. Te devolvemos lo que no usaste de este mes: llega a tu tarjeta en 5 a 10 días hábiles.</small>
        : cancelar === "seguro" ? <small>¿Cancelar tu Plan Rubén? Te devolvemos lo que no usaste, proporcional. <button className="mas" onClick={cancelarPlan}>sí, cancelar</button> · <button className="mas" onClick={() => setCancelar("")}>no</button></small>
        : cancelar === "enviando" ? <small>Cancelando…</small>
        : cancelar ? <small>{cancelar}</small>
        : <button className="mas" onClick={() => setCancelar("seguro")}>cancelar plan</button>)}
    </section>
  );
}

export default function App() {
  const [os, setOs] = useState(OS_INICIAL);
  const [copiado, setCopiado] = useState(false);
  const [av, setAv] = useState({ paso: null });
  const cabeza = useRef(null);
  if (!cabeza.current) cabeza.current = new Cabeza();
  if (import.meta.env.DEV) window.__cabeza = cabeza.current;   // para revisar gestos: __cabeza.ir("cafe")
  // la escena no dibuja mientras se leen las secciones de abajo
  const portada = useRef(null);
  const [aLaVista, setALaVista] = useState(true);
  useEffect(() => {
    const o = new IntersectionObserver(([e]) => setALaVista(e.isIntersecting));
    o.observe(portada.current);
    return () => o.disconnect();
  }, []);

  const [token, setToken] = useState(guardado.leer);
  const [yo, setYo] = useState(null);
  const [entrando, setEntrando] = useState(!!PAGO && !guardado.leer());
  useEffect(() => {
    if (!token) return setYo(null);
    let vivo = true, t;
    (async function mirar() {  // su hoja, al día (cada 15 s mientras se ve)
      try {
        const r = await fetch(REPARTO + "/yo", { headers: { authorization: "Bearer " + token }, cache: "no-store" });
        if (r.status === 401) { guardado.poner(""); return vivo && setToken(""); }
        if (vivo) setYo(await r.json());
      } catch {}
      if (vivo) t = setTimeout(mirar, document.hidden ? 60e3 : 15e3);
    })();
    return () => { vivo = false; clearTimeout(t); };
  }, [token]);
  function entro(t) { guardado.poner(t); setToken(t); setEntrando(false); cabeza.current.listo(); }
  async function salir() {
    fetch(REPARTO + "/salir", { method: "POST", headers: { authorization: "Bearer " + token } }).catch(() => {});
    guardado.poner(""); setToken(""); setYo(null);
  }
  useEffect(() => seguirAvance((d) => {
    setAv(d);
    if (d.paso === "listo" || d.paso === "servidor") cabeza.current.listo();
    // de la misión 0 a la 1: la misma pestaña entra al panel de su computador (Rubén alcanza a saludar)
    if (d.paso === "listo" && !d.abrio && !document.hidden) setTimeout(() => location.assign(panel(d)), 3200);
  }), []);

  const texto = linea(os);
  async function copiar() {
    try { await navigator.clipboard.writeText(texto); } catch {
      const r = document.createRange(); r.selectNodeContents(document.querySelector(".caja code"));
      getSelection().removeAllRanges(); getSelection().addRange(r); document.execCommand("copy");
    }
    setCopiado(true); setTimeout(() => setCopiado(false), 1800);
    cabeza.current.copio();
  }

  const p = av.paso;
  const instalar = (
    <section className="linea" aria-label="Instalar Rubén">
      <div className="sos" role="group" aria-label="Tu sistema">
        {SISTEMAS.map((s) => (
          <button key={s.os} aria-pressed={os === s.os} onClick={() => setOs(s.os)}>
            <svg viewBox="0 0 24 24" aria-hidden="true">{s.icono}</svg>{s.nombre}
          </button>
        ))}
      </div>
      <div className="caja">
        <code>{texto}</code>
        <button onClick={copiar} aria-label={copiado ? "Copiado" : "Copiar"} title={copiado ? "Copiado" : "Copiar"}>
          {copiado
            ? <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12.5 10 17 19 7" /></svg>
            : <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round"><rect x="8.5" y="8.5" width="11" height="11" rx="2.5" /><path d="M15.5 8.5V6.5a2 2 0 0 0-2-2h-7a2 2 0 0 0-2 2v7a2 2 0 0 0 2 2h2" /></svg>}
        </button>
      </div>
      <div className="estado" aria-live="polite">
        {p === "listo" && av.abrio ? <>{PASOS.listo} <a href={panel(av)}>Ir a Rubén →</a></>
          : p && PASOS[p] ? <>{PASOS[p]}{AVANZA[p] && <div className="barra"><i style={{ width: AVANZA[p] + "%" }} /></div>}</>
          : MOVIL ? "Pégala en el Terminal de tu computador." : null}
      </div>
    </section>
  );

  return (
    <>
      <header className="portada" ref={portada}>
        <div className="lienzo">
          <Canvas frameloop={aLaVista ? "always" : "never"} shadows dpr={[1, 2]} camera={{ fov: 30, position: [0, 1.32, 3.6], near: 0.1, far: 100 }}
                  gl={{ antialias: true, powerPreference: "high-performance" }}>
            <Suspense fallback={null}>
              <Escena cabeza={cabeza.current} />
            </Suspense>
          </Canvas>
        </div>
        <div className="capa">
          {!yo && !entrando && <button className="entrar" onClick={() => setEntrando(true)}>entrar</button>}
          <h1>{yo ? "tus misiones" : entrando ? (PAGO ? "bienvenido al plan" : "entra con whatsapp") : "tu rubén"}</h1>
          <div />
          {yo ? <Hoja yo={yo} token={token} salir={salir} instalar={instalar} />
            : entrando ? <Entrar alEntrar={entro} alCerrar={() => setEntrando(false)} />
            : <Escribir />}
          <a className="bajar" href="#precio">cuánto cuesta ↓</a>
        </div>
      </header>
      <Info instalar={yo ? null : instalar} />
    </>
  );
}
