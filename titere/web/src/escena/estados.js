// La cabeza de Rubén: en qué está y cuándo cambia. No sabe nada de three.js; Ruben.jsx le pregunta cada cuadro.
//
// Estados: trabajar (teclea en el laptop), pensar (mano en el mentón), quieto (respira y mira el bosque),
// mirar (te mira a ti), cafe (toma de la taza), saludar (te saluda con la mano).
// «mirar» no es un clip: es quieto + la cabeza y los ojos siguiendo al visitante (Ruben.jsx lo suma encima de todo).

export const ESTADOS = {
  trabajar: { dura: [7, 14], peso: 5, sigue: { pensar: 3, cafe: 2, mirar: 2, quieto: 1 } },
  pensar:   { dura: [4, 7],  peso: 2, sigue: { trabajar: 4, mirar: 1, cafe: 1 } },
  quieto:   { dura: [3, 6],  peso: 1, sigue: { trabajar: 3, mirar: 2, cafe: 1 } },
  mirar:    { dura: [2.5, 5], peso: 2, sigue: { trabajar: 3, saludar: 0.4, quieto: 1, cafe: 1 } },
  cafe:     { dura: null,    peso: 1, sigue: { trabajar: 3, mirar: 2, quieto: 1 } },  // dura lo que dura su clip
  saludar:  { dura: null,    peso: 0, sigue: { mirar: 3, trabajar: 1 } },
};

const azar = (a, b) => a + Math.random() * (b - a);

function sortear(pesos, sin) {
  const op = Object.entries(pesos).filter(([k, w]) => k !== sin && w > 0);
  let r = Math.random() * op.reduce((s, [, w]) => s + w, 0);
  for (const [k, w] of op) if ((r -= w) <= 0) return k;
  return op[0][0];
}

export class Cabeza {
  constructor(alCambiar = () => {}) {
    this.alCambiar = alCambiar;
    this.estado = "quieto";
    this.t = 0;
    this.limite = 1.2;          // al llegar, un momento quieto y luego saluda
    this.pendiente = "saludar";
    this.ultimoCafe = -999;
    this.reloj = 0;
  }

  // duración del clip actual (para cafe y saludar, que terminan cuando termina el gesto)
  duracionClip(seg) { if (seg && ESTADOS[this.estado].dura === null) this.limite = seg; }

  ir(estado) {
    if (estado === this.estado && estado !== "saludar") return;
    this.estado = estado;
    this.t = 0;
    const d = ESTADOS[estado].dura;
    this.limite = d ? azar(...d) : 3;
    if (estado === "cafe") this.ultimoCafe = this.reloj;
    this.alCambiar(estado);
  }

  // señales: { visitante: s desde que el puntero se movió (Infinity si nunca), avance: paso del instalador }
  paso(dt, senales = {}) {
    this.t += dt;
    this.reloj += dt;
    if (this.t < this.limite) return this.estado;
    if (this.pendiente) { const p = this.pendiente; this.pendiente = null; this.ir(p); return this.estado; }

    const pesos = { ...ESTADOS[this.estado].sigue };
    if (senales.visitante < 3) pesos.mirar = (pesos.mirar || 0) + 3;          // alguien está moviendo el mouse: mírenlo
    if (this.reloj - this.ultimoCafe < 25) delete pesos.cafe;                   // no toma café a cada rato
    if (senales.avance && senales.avance !== "listo") pesos.trabajar = (pesos.trabajar || 0) + 4;  // instalando: trabaja
    this.ir(sortear(pesos, this.estado));
    return this.estado;
  }

  // eventos de la página
  copio() { this.ir("mirar"); this.pendiente = null; this.limite = 1.5; this.pendiente = "trabajar"; }
  listo() { this.ir("saludar"); }
}
