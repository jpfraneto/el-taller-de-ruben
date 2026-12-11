import { useMemo, useRef } from "react";
import * as THREE from "three";
import { useFrame, useThree, useLoader } from "@react-three/fiber";
import { Environment, Lightformer, useGLTF } from "@react-three/drei";
import Ruben from "./Ruben.jsx";
import piezas from "./piezas.json";
import datos from "./ruben.json";   // lo deja blender/armar.py: dónde está la taza, alto de la mesa

const BASE = import.meta.env.BASE_URL + "escena/";
const RUBEN = piezas.ruben?.posicion || [0, 0, -0.45];
const MESA = { alto: datos.mesa.alto, cerca: RUBEN[2] + datos.mesa.borde, fondo: 0.78, ancho: 2.7 };
MESA.frente = MESA.cerca + MESA.fondo;   // el borde que da a la cámara
const TAZA = datos.taza.posicion.map((v, i) => v + RUBEN[i]);
const MIRA = new THREE.Vector3(0, 1.1, -0.3);   // a dónde mira la cámara: la cara de Rubén, un poco abajo

export default function Escena({ cabeza }) {
  return (
    <>
      <color attach="background" args={["#d9a86a"]} />
      <fog attach="fog" args={["#e4b97c", 9, 26]} />
      <Camara />
      <Luces />
      <Fondo />
      <Mesa />
      <Tronco />
      <Libros posicion={[TAZA[0] - 0.36, MESA.alto, TAZA[2] + 0.04]} />
      {/* donde escribe: blender/gestos.py (TECLADO) pone las manos en este teclado */}
      <Laptop posicion={[0.33, MESA.alto, MESA.cerca + 0.3]} />
      {piezas.props?.map((p) => <Prop key={p.nombre} {...p} />)}
      <Ruben cabeza={cabeza} posicion={RUBEN} taza={datos.taza} {...piezas.ruben} />
      <Vapor posicion={TAZA} cabeza={cabeza} />
      <Polvo />
    </>
  );
}

// La cámara respira y se corre apenas con el mouse: eso le da volumen al fondo pintado (está desplazado por profundidad)
function Camara() {
  const { camera, pointer, size } = useThree();
  const base = useMemo(() => new THREE.Vector3(), []);
  useFrame(({ clock }, dt) => {
    // más angosta la pantalla, más lejos la cámara, para que quepan Rubén, la taza y el laptop
    const aspecto = size.width / size.height;
    const lejos = 2.5 * Math.min(1.9, Math.max(1, Math.pow(1.6 / aspecto, 0.62)));
    // en pantallas bajas el panel tapa más: la escena sube un poco
    const bajo = Math.max(0, Math.min(1, (760 - size.height) / 260));
    base.set(0, 1.17 + (lejos - 2.5) * 0.08, lejos);
    MIRA.y = 1.1 - bajo * 0.12;
    const t = clock.elapsedTime;
    const x = base.x + pointer.x * 0.14 + Math.sin(t * 0.13) * 0.03;
    const y = base.y + pointer.y * 0.06 + Math.sin(t * 0.21) * 0.015;
    const k = 1 - Math.exp(-dt * 2.2);
    camera.position.x += (x - camera.position.x) * k;
    camera.position.y += (y - camera.position.y) * k;
    camera.position.z += (base.z - camera.position.z) * k;
    camera.lookAt(MIRA);
  });
  return null;
}

// Hora dorada: el sol viene de atrás a la derecha (como en el fondo) y recorta a Rubén; el relleno es tibio y suave
function Luces() {
  return (
    <>
      <hemisphereLight args={["#ffe2b0", "#5d6b3a", 0.55]} />
      <directionalLight position={[3.5, 4.2, -3.5]} intensity={2.6} color="#ffc27a" castShadow
        shadow-mapSize={[2048, 2048]} shadow-bias={-0.0004} shadow-normalBias={0.02}
        shadow-camera-left={-2} shadow-camera-right={2} shadow-camera-top={2} shadow-camera-bottom={-2} />
      <directionalLight position={[-2.5, 2.2, 3]} intensity={1.1} color="#ffe6c4" />
      {/* la luz de la cara: suave y de frente, como la de la imagen */}
      <directionalLight position={[0.6, 1.9, 3.2]} intensity={1.5} color="#fff1dc" />
      <pointLight position={[0.9, 1.2, 1.4]} intensity={0.6} color="#ffd9a0" distance={4} />
      <Environment resolution={128} frames={1}>
        <Lightformer form="rect" intensity={1.6} color="#ffd29a" position={[4, 3, -4]} scale={[6, 4, 1]} />
        <Lightformer form="rect" intensity={0.7} color="#cfe0ff" position={[0, 6, 0]} rotation-x={Math.PI / 2} scale={[10, 10, 1]} />
        <Lightformer form="rect" intensity={0.45} color="#7f8f4a" position={[0, -3, 2]} rotation-x={-Math.PI / 2} scale={[10, 10, 1]} />
        <Lightformer form="rect" intensity={0.5} color="#ffe9cc" position={[-4, 2, 4]} scale={[5, 3, 1]} />
      </Environment>
    </>
  );
}

// El fondo pintado (sin Rubén) en un plano grande, desplazado con su mapa de profundidad.
// Se ajusta para cubrir la pantalla (como background-size: cover) con margen para el movimiento de la cámara.
const FONDO_Z = -9;
function Fondo() {
  const [color, prof] = useLoader(THREE.TextureLoader, [BASE + "fondo.webp", BASE + "profundidad.webp"]);
  color.colorSpace = THREE.SRGBColorSpace;
  color.anisotropy = 8;
  const { camera, size } = useThree();
  const d = camera.position.z - FONDO_Z;
  const alto = 2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * d * 1.18;
  const ancho = Math.max(alto * (size.width / size.height) * 1.12, alto * 1.5);
  const material = useMemo(() => new THREE.ShaderMaterial({
    uniforms: { mapa: { value: color }, prof: { value: prof }, relieve: { value: 2.6 }, niebla: { value: new THREE.Color("#f1c98f") } },
    vertexShader: /* glsl */`
      uniform sampler2D prof; uniform float relieve; varying vec2 vUv; varying float vD;
      void main() {
        vUv = uv;
        vD = texture2D(prof, uv).r;
        vec3 p = position + vec3(0.0, 0.0, vD * relieve);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
      }`,
    fragmentShader: /* glsl */`
      uniform sampler2D mapa; uniform vec3 niebla; varying vec2 vUv; varying float vD;
      void main() {
        vec4 c = texture2D(mapa, vUv);
        // lo lejano se funde un poco con la bruma dorada, como en la imagen
        c.rgb = mix(c.rgb, niebla, (1.0 - vD) * 0.12);
        gl_FragColor = c;
        #include <colorspace_fragment>
      }`,
    toneMapped: false,
  }), [color, prof]);
  // cubrir: el plano mantiene la proporción de la imagen (3:2)
  const w = Math.max(ancho, alto * 1.5), h = w / 1.5;
  return (
    <mesh position={[0, 1.08 + h * 0.06, FONDO_Z]} material={material}>
      <planeGeometry args={[w, h, 256, 170]} />
    </mesh>
  );
}

// La mesa: tablones gruesos con su veta, y un frente de tablas hasta el suelo (tapa las piernas, como en la imagen)
function Mesa() {
  const veta = useMemo(() => vetaDeMadera(), []);
  if (piezas.mesa) return <Prop {...piezas.mesa} sombra />;
  const n = 6, w = MESA.fondo / n;
  const tonos = ["#7a6550", "#86705a", "#6f5b47", "#806a54", "#75604c", "#7d6752"];
  return (
    <group>
      {tonos.map((c, i) => (
        <mesh key={i} position={[0, MESA.alto - 0.035, MESA.cerca + w * (i + 0.5)]} rotation={[0, (i % 2 ? 1 : -1) * 0.004, 0]} castShadow receiveShadow>
          <boxGeometry args={[MESA.ancho, 0.07, w - 0.008]} />
          <meshStandardMaterial color={c} map={veta} roughness={0.9} />
        </mesh>
      ))}
      {[0, 1, 2, 3, 4].map((i) => (
        <mesh key={i} position={[0, MESA.alto - 0.07 - 0.07 - i * 0.15, MESA.frente - 0.03]} receiveShadow>
          <boxGeometry args={[MESA.ancho - 0.1, 0.145, 0.04]} />
          <meshStandardMaterial color={tonos[(i + 2) % 6]} map={veta} roughness={0.93} />
        </mesh>
      ))}
    </group>
  );
}

function vetaDeMadera() {
  const c = document.createElement("canvas");
  c.width = 1024; c.height = 64;
  const g = c.getContext("2d");
  g.fillStyle = "#d8d0c4"; g.fillRect(0, 0, 1024, 64);
  for (let k = 0; k < 90; k++) {
    const y = Math.random() * 64, a = 0.05 + Math.random() * 0.14;
    g.strokeStyle = `rgba(40,24,12,${a})`; g.lineWidth = 0.6 + Math.random() * 1.6;
    g.beginPath(); g.moveTo(0, y);
    for (let x = 0; x <= 1024; x += 32) g.lineTo(x, y + Math.sin(x * 0.01 + k) * 2.2 + (Math.random() - 0.5));
    g.stroke();
  }
  for (let k = 0; k < 6; k++) {   // nudos
    const x = Math.random() * 1024, y = Math.random() * 64;
    g.fillStyle = "rgba(50,28,12,.25)"; g.beginPath(); g.ellipse(x, y, 10, 4, 0, 0, Math.PI * 2); g.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}

// el tronco donde se sienta (casi no se ve: está detrás de la mesa)
function Tronco() {
  return (
    <mesh position={[RUBEN[0], 0.265, RUBEN[2] - 0.02]} castShadow receiveShadow>
      <cylinderGeometry args={[0.2, 0.23, 0.53, 20]} />
      <meshStandardMaterial color="#5b4030" roughness={1} />
    </mesh>
  );
}

// pasto oscuro bajo la mesa, que se funde con el fondo pintado
function Suelo() {
  return (
    <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0, -3]} receiveShadow>
      <planeGeometry args={[30, 16]} />
      <meshStandardMaterial color="#4f5a2c" roughness={1} />
    </mesh>
  );
}

// dos libros viejos de cuero, uno encima del otro
function Libros({ posicion }) {
  const libros = [
    { tam: [0.3, 0.055, 0.21], color: "#4a3326", giro: 0.12 },
    { tam: [0.27, 0.05, 0.19], color: "#7b2a20", giro: -0.06 },
  ];
  let y = 0;
  return (
    <group position={posicion} rotation={[0, 0.25, 0]}>
      {libros.map((l, i) => {
        const centro = y + l.tam[1] / 2;
        y += l.tam[1];
        return (
          <group key={i} position={[0, centro, 0]} rotation={[0, l.giro, 0]}>
            <mesh castShadow receiveShadow><boxGeometry args={l.tam} /><meshStandardMaterial color={l.color} roughness={0.75} /></mesh>
            <mesh position={[0.008, 0, 0]}><boxGeometry args={[l.tam[0] - 0.006, l.tam[1] - 0.012, l.tam[2] + 0.002]} /><meshStandardMaterial color="#e6d7b5" roughness={0.95} /></mesh>
            <mesh position={[-l.tam[0] / 2 - 0.004, 0, 0]} castShadow><boxGeometry args={[0.012, l.tam[1] + 0.004, l.tam[2] + 0.004]} /><meshStandardMaterial color={l.color} roughness={0.7} /></mesh>
          </group>
        );
      })}
    </group>
  );
}

// el laptop de Rubén, visto desde atrás, con su sticker en la tapa
function Laptop({ posicion }) {
  const sticker = useLoader(THREE.TextureLoader, BASE + "sticker.png");
  sticker.colorSpace = THREE.SRGBColorSpace;
  const metal = <meshStandardMaterial color="#c4c1ba" metalness={0.25} roughness={0.38} />;
  return (
    <group position={posicion} rotation={[0, Math.PI + 0.38, 0]}>
      <mesh position={[0, 0.009, 0]} castShadow receiveShadow><boxGeometry args={[0.34, 0.018, 0.24]} />{metal}</mesh>
      <mesh position={[0, 0.0185, -0.01]}><planeGeometry args={[0.3, 0.13]} /><meshStandardMaterial color="#2a2826" roughness={0.8} /></mesh>
      {/* la tapa: bisagra del lado de la cámara (-z local), abierta hacia Rubén */}
      <group position={[0, 0.018, -0.12]} rotation={[-0.32, 0, 0]}>
        <mesh position={[0, 0.12, 0]} castShadow><boxGeometry args={[0.34, 0.24, 0.012]} />{metal}</mesh>
        <mesh position={[0, 0.12, 0.0065]}><planeGeometry args={[0.31, 0.21]} /><meshBasicMaterial color="#d8e4f4" toneMapped={false} /></mesh>
        <mesh position={[0, 0.125, -0.0065]} rotation={[0, Math.PI, 0]}><circleGeometry args={[0.055, 40]} /><meshStandardMaterial map={sticker} transparent roughness={0.6} /></mesh>
      </group>
    </group>
  );
}

function Prop({ archivo, posicion = [0, 0, 0], rotacion = [0, 0, 0], escala = 1, sombra = true }) {
  const { scene } = useGLTF(BASE + archivo);
  const copia = useMemo(() => {
    const c = scene.clone(true);
    c.traverse((o) => { if (o.isMesh) { o.castShadow = sombra; o.receiveShadow = true; } });
    return c;
  }, [scene, sombra]);
  return <primitive object={copia} position={posicion} rotation={rotacion} scale={escala} />;
}

// Vapor de la taza: unas pocas manchas suaves que suben, se abren y se apagan
function Vapor({ posicion, cabeza }) {
  const N = 10;
  const ref = useRef();
  const tex = useMemo(() => manchaSuave(), []);
  const semillas = useMemo(() => Array.from({ length: N }, (_, i) => ({ fase: i / N, lado: Math.random() * 2 - 1 })), []);
  const tmp = useMemo(() => new THREE.Object3D(), []);
  const fuerza = useRef(1);
  const tmpColor = useMemo(() => new THREE.Color(), []);
  useFrame(({ clock, camera }, dt) => {
    fuerza.current += ((cabeza?.tazaEnMano ? 0 : 1) - fuerza.current) * Math.min(1, dt * 3);
    const t = clock.elapsedTime * 0.22;
    semillas.forEach((s, i) => {
      const f = (t + s.fase) % 1;
      tmp.position.set(Math.sin(f * 6 + s.lado * 3) * 0.025 * (1 + f * 2), f * 0.32, 0);
      tmp.quaternion.copy(camera.quaternion);
      tmp.scale.setScalar(0.035 + f * 0.09);
      tmp.updateMatrix();
      ref.current.setMatrixAt(i, tmp.matrix);
      ref.current.setColorAt(i, tmpColor.setScalar(Math.sin(f * Math.PI) * 0.16 * fuerza.current));
    });
    ref.current.instanceMatrix.needsUpdate = true;
    ref.current.instanceColor.needsUpdate = true;
  });
  return (
    <instancedMesh ref={ref} args={[null, null, N]} position={posicion} frustumCulled={false}>
      <planeGeometry />
      <meshBasicMaterial map={tex} transparent depthWrite={false} blending={THREE.AdditiveBlending} toneMapped={false} color="#fff3e0" />
    </instancedMesh>
  );
}

// Polvo flotando en la luz del sol
function Polvo() {
  const N = 160;
  const ref = useRef();
  const pos = useMemo(() => {
    const a = new Float32Array(N * 3);
    for (let i = 0; i < N; i++) a.set([(Math.random() - 0.5) * 5, Math.random() * 2.6 + 0.2, (Math.random() - 0.5) * 3 - 0.5], i * 3);
    return a;
  }, []);
  const tex = useMemo(() => manchaSuave(), []);
  useFrame(({ clock }) => {
    const t = clock.elapsedTime;
    ref.current.rotation.y = Math.sin(t * 0.05) * 0.08;
    ref.current.position.y = Math.sin(t * 0.12) * 0.06;
  });
  return (
    <points ref={ref}>
      <bufferGeometry><bufferAttribute attach="attributes-position" args={[pos, 3]} /></bufferGeometry>
      <pointsMaterial map={tex} size={0.022} sizeAttenuation transparent opacity={0.65} depthWrite={false}
        blending={THREE.AdditiveBlending} color="#ffdca0" toneMapped={false} />
    </points>
  );
}

function manchaSuave() {
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const g = c.getContext("2d");
  const r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  r.addColorStop(0, "rgba(255,255,255,1)");
  r.addColorStop(0.4, "rgba(255,255,255,.35)");
  r.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = r;
  g.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
