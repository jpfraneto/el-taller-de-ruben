import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { useFrame, useThree } from "@react-three/fiber";
import { useGLTF, useAnimations } from "@react-three/drei";
import { SkeletonUtils } from "three-stdlib";

const BASE = import.meta.env.BASE_URL + "escena/";

// Qué clip del GLB toca cada estado (los nombres los pone blender/armar.py). «mirar» usa el de quieto.
const CLIP = { trabajar: "trabajar", pensar: "pensar", quieto: "quieto", mirar: "quieto", cafe: "cafe", saludar: "saludar" };
const UNA_VEZ = new Set(["cafe", "saludar"]);

// Cuánto sigue la cabeza al visitante en cada estado (0 = nada, 1 = todo). Los ojos siempre un poco más.
const MIRA = { trabajar: 0.12, pensar: 0.25, quieto: 0.45, mirar: 1, cafe: 0.2, saludar: 0.85 };

// para revisar la cara: ?parpado deja los ojos cerrados, ?boca la boca abierta
const PRUEBA = typeof location !== "undefined" ? location.search : "";
const CERRADOS = PRUEBA.includes("parpado"), ABIERTA = PRUEBA.includes("boca");

export default function Ruben({ cabeza, archivo = "ruben.glb", posicion = [0, 0, 0], rotacion = [0, 0, 0], escala = 1, taza }) {
  const { scene, animations } = useGLTF(BASE + archivo);
  const raiz = useMemo(() => SkeletonUtils.clone(scene), [scene]);
  const grupo = useRef();
  const { actions } = useAnimations(animations, grupo);
  const { camera, pointer } = useThree();

  // las piezas que se mueven por código (blender/armar.py las nombra así)
  const p = useMemo(() => {
    const b = (n) => raiz.getObjectByName(n);
    const o = {
      cabeza: b("mixamorigHead"), cuello: b("mixamorigNeck"),
      ojoI: b("ojo_izq"), ojoD: b("ojo_der"),
      mano: b("mixamorigRightHand"), tazaMano: b("taza_mano"), tazaMesa: b("taza_mesa"),
      caras: [],
    };
    raiz.traverse((x) => {
      if (x.isMesh) { x.castShadow = true; x.receiveShadow = true; x.frustumCulled = false; }
      if (x.morphTargetDictionary) o.caras.push(x);
    });
    // la taza un poco más grande que la de armar.py, como la de la imagen (la de la mesa sube para no hundirse)
    for (const t of [o.tazaMano, o.tazaMesa]) if (t) t.scale.multiplyScalar(1.3);
    if (o.tazaMesa) o.tazaMesa.position.y += 0.0475 * 0.3;
    for (const k of ["ojoI", "ojoD"]) if (o[k]) o[k].userData.reposo = o[k].quaternion.clone();
    if (import.meta.env.DEV) window.__ruben = { ...o, raiz };
    return o;
  }, [raiz]);

  // cambiar de estado = fundir clips
  useEffect(() => {
    let actual = null;
    const poner = (estado) => {
      const a = actions[CLIP[estado]];
      if (!a) return;
      if (UNA_VEZ.has(estado)) { a.setLoop(THREE.LoopOnce, 1); a.clampWhenFinished = true; cabeza.duracionClip(a.getClip().duration - 0.35); }
      else a.setLoop(THREE.LoopRepeat, Infinity);
      a.reset().setEffectiveWeight(1).fadeIn(0.45).play();
      if (actual && actual !== a) actual.fadeOut(0.45);
      actual = a;
    };
    cabeza.alCambiar = poner;
    poner(cabeza.estado);
    return () => { cabeza.alCambiar = () => {}; };
  }, [actions, cabeza]);

  // el visitante: dónde está el puntero (en un plano frente a Rubén) y hace cuánto se movió
  const vis = useRef({ ultimo: -Infinity, px: 0, py: 0 });
  const tmp = useMemo(() => ({
    objetivo: new THREE.Vector3(), mirada: new THREE.Vector3(), q: new THREE.Quaternion(), q2: new THREE.Quaternion(),
    m: new THREE.Matrix4(), v: new THREE.Vector3(), adelante: new THREE.Vector3(0, 0, 1), suave: 0,
    parpadeo: 0, proximo: 2, micro: new THREE.Vector2(), proxMicro: 0.5,
  }), []);

  useFrame(({ clock }, dt) => {
    dt = Math.min(dt, 1 / 20);
    const t = clock.elapsedTime;
    const v = vis.current;
    if (Math.abs(pointer.x - v.px) + Math.abs(pointer.y - v.py) > 0.002) { v.ultimo = t; v.px = pointer.x; v.py = pointer.y; }
    const estado = cabeza.paso(dt, { visitante: t - v.ultimo });

    // a quién mira: a la cámara (al visitante), corrida apenas hacia donde está el puntero; así nunca se tuerce
    tmp.objetivo.set(pointer.x * 0.9, pointer.y * 0.45, 0).add(camera.position);
    const peso = MIRA[estado] ?? 0.3;
    tmp.suave += (peso - tmp.suave) * (1 - Math.exp(-dt * 3));
    if (p.cabeza) girarHacia(p.cabeza, tmp.objetivo, tmp.suave * 0.7, tmp, 0.5);
    if (p.cuello) girarHacia(p.cuello, tmp.objetivo, tmp.suave * 0.25, tmp);

    // ojos: cada uno mira por su cuenta (convergen un poco) + micro movimientos
    if (t > tmp.proxMicro) { tmp.micro.set((Math.random() - 0.5) * 0.06, (Math.random() - 0.5) * 0.04); tmp.proxMicro = t + 0.4 + Math.random() * 1.6; }
    for (const ojo of [p.ojoI, p.ojoD]) {
      if (!ojo) continue;
      ojo.quaternion.copy(ojo.userData.reposo);
      girarHacia(ojo, tmp.objetivo, Math.min(1, tmp.suave + 0.35), tmp, 0.55);
      ojo.rotateY(tmp.micro.x); ojo.rotateX(tmp.micro.y);
    }

    // parpadeo: cada 2–6 s, a veces doble
    if (t > tmp.proximo) { tmp.parpadeo = t; tmp.proximo = t + (Math.random() < 0.18 ? 0.35 : 2 + Math.random() * 4); }
    const f = (t - tmp.parpadeo) / 0.16;
    const cierre = CERRADOS ? 1 : f >= 0 && f < 1 ? Math.sin(f * Math.PI) : 0;
    for (const m of p.caras) {
      const d = m.morphTargetDictionary;
      if (d.parpadeo !== undefined) m.morphTargetInfluences[d.parpadeo] = cierre;
      // boca: habla un poquito al saludar, «mmm» al pensar
      if (d.boca !== undefined) {
        const habla = ABIERTA ? 1 : estado === "saludar" ? Math.max(0, Math.sin(t * 11)) * 0.55 * Math.max(0, Math.sin(t * 2.3)) : estado === "pensar" ? 0.06 : 0;
        m.morphTargetInfluences[d.boca] += (habla - m.morphTargetInfluences[d.boca]) * (1 - Math.exp(-dt * 18));
      }
    }
    // parpadear: el ojo se aplasta hacia su centro (su «arriba» local es y)
    for (const ojo of [p.ojoI, p.ojoD]) if (ojo) ojo.scale.y = 1 - cierre * 0.92;

    // la taza en la mano solo mientras toma café (blender/armar.py marca cuándo la toma y la suelta)
    if (p.tazaMano && taza) {
      const a = actions.cafe;
      const enMano = estado === "cafe" && a && a.time > taza.toma && a.time < taza.suelta;
      p.tazaMano.visible = enMano;
      if (p.tazaMesa) p.tazaMesa.visible = !enMano;
      cabeza.tazaEnMano = enMano;   // el vapor se apaga mientras la taza no está en la mesa
    }
  });
  // (useAnimations avanza el mixer en su propio useFrame, que se registró antes que este: lo procedural va encima)

  return <group ref={grupo} position={posicion} rotation={rotacion} scale={escala}><primitive object={raiz} /></group>;
}

// Gira un hueso hacia un punto del mundo, mezclando `peso` sobre la pose que trae la animación.
// `limite` acota el giro (radianes) para que nadie se tuerza el cuello.
function girarHacia(hueso, punto, peso, tmp, limite = 0.75) {
  if (peso <= 0.001) return;
  hueso.updateWorldMatrix(true, false);
  const local = tmp.v.copy(punto);
  hueso.worldToLocal(local).normalize();
  // los huesos de Mixamo miran por +Z en su espacio local
  tmp.q.setFromUnitVectors(tmp.adelante, local);
  const angulo = 2 * Math.acos(Math.min(1, Math.abs(tmp.q.w)));
  if (angulo > limite) tmp.q.slerp(tmp.q2.identity(), 1 - limite / angulo);
  tmp.q2.identity().slerp(tmp.q, peso);
  hueso.quaternion.multiply(tmp.q2);
}
