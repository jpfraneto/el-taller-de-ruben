// La línea de instalación y lo que el instalador le avisa a esta página. Es la misma lógica que tenía la puerta
// de papel (puerta/puerta/index.html, 2026-12-03): la contraseña de 12 letras dura lo que dura la pestaña, un código
// del 1:1 (?c=K7P2-QX9M) va adentro, y /avance/<clave> dice en qué va el Terminal. Al terminar, la pestaña entra al panel.

const UA = navigator.userAgent + " " + (navigator.userAgentData?.platform || "");
export const OS_INICIAL = /Windows/i.test(UA) ? "win" : /Linux/i.test(UA) && !/Android/i.test(UA) ? "linux" : "mac";
export const MOVIL = /iPhone|iPad|Android/i.test(UA) || (navigator.maxTouchPoints > 1 && /Macintosh/.test(UA) && matchMedia("(pointer: coarse)").matches);

function inventarClave() {
  let clave = "";
  try { clave = sessionStorage.getItem("clave") || ""; } catch {}
  if (!/^[a-z0-9]{12}$/.test(clave)) {
    const abc = "abcdefghijkmnpqrstuvwxyz23456789";
    clave = Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => abc[b % abc.length]).join("");
    try { sessionStorage.setItem("clave", clave); } catch {}
  }
  return clave;
}
export const clave = inventarClave();

const FUERA = /[^ABCDEFGHJKLMNPQRSTUVWXYZ23456789]/g;  // el alfabeto de los códigos: sin 0/O ni 1/I
const c8 = (new URLSearchParams(location.search).get("c") || "").toUpperCase().replace(FUERA, "").slice(0, 8);
const codigo = c8.length === 8 ? c8.slice(0, 4) + "-" + c8.slice(4) : "";

export function linea(os) {
  if (os === "win") return (codigo ? `$env:TALLER_CODIGO='${codigo}'; ` : "") + `irm https://turuben.cl/taller.ps1/${clave} | iex`;
  return `curl -fsSL https://turuben.cl/instalar/${clave} | ${os === "linux" ? "sudo " : ""}bash${codigo ? " -s " + codigo : ""}`;
}

export const PASOS = {
  empezo: "Empezando…", python: "Trayendo lo que Rubén necesita…", git: "Trayendo lo que Rubén necesita…",
  taller: "Bajando a Rubén…", arranca: "Despertando a Rubén…",
  listo: "¡Listo! Rubén ya está en tu computador.", servidor: "¡Listo! Rubén ya vive en tu servidor. La consola te dice cómo saludarlo en Telegram.",
  fallo: "Algo se trabó. El Terminal dice qué pasó. Pega la línea de nuevo: no rompe nada.",
};

export const panel = (av) => `http://localhost:${av.puerto || 4747}/`;

// Mira /avance/<clave> cada 2 s (cada 10 s si en un cuarto de hora no pasó nada; a la hora deja de mirar).
// `alCambiar(av)` recibe { paso, abrio, puerto } cada vez que algo cambia.
export function seguirAvance(alCambiar) {
  let av = { paso: null }, sondeo = null, desde = Date.now(), parado = false;
  const hecho = () => av.paso === "listo" || av.paso === "servidor";
  async function mirar() {
    clearTimeout(sondeo);
    if (parado || hecho()) return;
    try {
      const d = await (await fetch(`/avance/${clave}`, { cache: "no-store" })).json();
      if (d.paso && (d.paso !== av.paso || d.abrio !== av.abrio)) {
        av = d; alCambiar(av);
        if (hecho()) try { sessionStorage.removeItem("clave"); } catch {}  // volver a esta página después empieza de nuevo
      }
    } catch {}
    if (hecho()) return;
    const quieto = !av.paso && Date.now() - desde > 15 * 60e3;
    if (Date.now() - desde < 60 * 60e3) sondeo = setTimeout(mirar, quieto ? 10e3 : 2e3);
  }
  const alVolver = () => { if (!document.hidden && !hecho()) { desde = Math.max(desde, Date.now() - 50 * 60e3); mirar(); } };
  document.addEventListener("visibilitychange", alVolver);
  mirar();
  return () => { parado = true; clearTimeout(sondeo); document.removeEventListener("visibilitychange", alVolver); };
}
