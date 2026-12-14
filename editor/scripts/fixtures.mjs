// Local test footage with known ground truth (no real person's recording ever lands in the repo).
// Spanish TTS (macOS `say`) with pauses of known length, a 2 kHz beep + white flash at the start of every phrase
// (to measure audio/video sync after cutting), quiet background noise, and the formats a phone produces:
//   vertical-<n>.mp4      1080x1920 H.264/AAC, 30 fps
//   horizontal-<n>.mp4    1920x1080 H.264/AAC, 30 fps
//   iphone-<n>.mov        HEVC in MOV, coded landscape with a 90° rotation tag (how an iPhone stores portrait), 60 fps
// Output: fixtures/ (gitignored) + fixtures/<name>.json with the truth.
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync, existsSync, rmSync } from "node:fs";
import { join } from "node:path";

const OUT = new URL("../fixtures/", import.meta.url).pathname;
const TMP = join(OUT, "tmp");
mkdirSync(TMP, { recursive: true });
const sh = (cmd, args) => execFileSync(cmd, args, { stdio: ["ignore", "pipe", "pipe"] }).toString();
const dur = (f) => parseFloat(sh("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", f]));

const FRASES = [
  "Hola, soy Fran y hago bombones artesanales en Chiloé.",
  "Todo lo hacemos a mano, con chocolate de verdad.",
  "Esta semana tenemos una promoción para Navidad.",
  "Si compras dos cajas, la tercera va de regalo.",
  "Los despachos salen los martes y los viernes.",
  "Puedes escribirnos por Instagram o por WhatsApp.",
  "Nuestro favorito es el bombón de murta con merkén.",
  "También hacemos tortas para cumpleaños y matrimonios.",
  "Partimos en la cocina de mi casa hace cinco años.",
  "Hoy somos tres personas y seguimos creciendo.",
  "Gracias por apoyar a los emprendedores del sur.",
  "Te esperamos, un abrazo grande desde Castro.",
];
// pauses after each phrase: short ones are natural rhythm (keep), long ones should be cut down
const PAUSAS = [0.35, 1.6, 0.3, 2.4, 0.45, 1.2, 0.25, 3.0, 0.4, 1.8, 0.3, 1.0];
const VOZ = "Paulina";
const BEEP = 0.08, GAP = 0.12, INICIO = 1.2;

// The whole track is built as raw 48 kHz mono PCM in memory, so every time in the truth is exact to the sample.
const SR = 48000;
const pcm = (args) => execFileSync("ffmpeg", ["-v", "error", ...args, "-f", "s16le", "-ac", "1", "-ar", String(SR), "-"], { maxBuffer: 1 << 28 });

function audioPara(segundos) {
  const piezas = [], verdad = { frases: [], pausas: [] };
  let t = 0;
  const silencio = (d) => { const n = Math.round(d * SR); piezas.push(Buffer.alloc(n * 2)); t += n / SR; };
  const beep = Buffer.alloc(Math.round(BEEP * SR) * 2);
  for (let i = 0; i < beep.length / 2; i++) beep.writeInt16LE(Math.round(Math.sin((2 * Math.PI * 2000 * i) / SR) * 16000), i * 2);
  silencio(INICIO);
  for (let i = 0; t < segundos - 1; i++) {
    const k = i % FRASES.length;
    const aiff = join(TMP, `voz-${k}.aiff`);
    if (!existsSync(aiff)) sh("say", ["-v", VOZ, "-o", aiff, FRASES[k]]);
    // TTS's own leading/trailing silence is trimmed so the truth is exact
    const voz = pcm(["-i", aiff, "-af", "silenceremove=start_periods=1:start_threshold=-50dB,areverse,silenceremove=start_periods=1:start_threshold=-50dB,areverse"]);
    const dv = voz.length / 2 / SR;
    if (t + BEEP + GAP + dv > segundos - 0.3) break;
    const inicio = t;
    piezas.push(beep); t += BEEP;
    silencio(GAP);
    piezas.push(voz); t += dv;
    verdad.frases.push({ texto: FRASES[k], inicio: +inicio.toFixed(4), voz: +(inicio + BEEP + GAP).toFixed(4), fin: +t.toFixed(4) });
    const p = Math.min(PAUSAS[i % PAUSAS.length], Math.max(0, segundos - t));
    if (p > 0) { verdad.pausas.push({ desde: +t.toFixed(4), largo: p }); silencio(p); }
  }
  if (t < segundos) silencio(segundos - t);
  const raw = join(TMP, `audio-${segundos}.raw`);
  writeFileSync(raw, Buffer.concat(piezas));
  const wav = join(TMP, `audio-${segundos}.wav`);
  sh("ffmpeg", ["-y", "-v", "error", "-f", "s16le", "-ar", String(SR), "-ac", "1", "-i", raw,
    "-f", "lavfi", "-i", `anoisesrc=c=pink:r=${SR}:a=0.004:d=${segundos}`,
    "-filter_complex", "[0:a][1:a]amix=inputs=2:duration=first:normalize=0[a]", "-map", "[a]", "-t", String(segundos), "-c:a", "pcm_s16le", wav]);
  return { wav, verdad };
}

function video(nombre, segundos, { w, h, fps, hevc, rotar }, wav, verdad) {
  const flashes = verdad.frases.map((f) => `drawbox=x=0:y=0:w=iw:h=ih:color=white:t=fill:enable='between(t,${f.inicio},${(f.inicio + BEEP).toFixed(3)})'`).join(",");
  const salida = join(OUT, nombre);
  const v = ["-f", "lavfi", "-i", `testsrc2=s=${w}x${h}:r=${fps}:d=${segundos}`, "-i", wav, "-vf", flashes, "-pix_fmt", "yuv420p"];
  const codec = hevc ? ["-c:v", "libx265", "-tag:v", "hvc1", "-x265-params", "log-level=error", "-crf", "26"] : ["-c:v", "libx264", "-crf", "23", "-preset", "veryfast"];
  const plano = rotar ? salida.replace(/(\.\w+)$/, "-plano$1") : salida;
  sh("ffmpeg", ["-y", "-v", "error", ...v, ...codec, "-c:a", "aac", "-b:a", "128k", "-shortest", plano]);
  if (rotar) {
    sh("ffmpeg", ["-y", "-v", "error", "-display_rotation", String(rotar), "-i", plano, "-c", "copy", salida]);
    rmSync(plano);
  }
  writeFileSync(salida.replace(/\.\w+$/, ".json"), JSON.stringify({ archivo: nombre, segundos, w, h, fps, hevc: !!hevc, rotar: rotar || 0, beep: BEEP, ...verdad }, null, 1));
  console.log("listo", nombre, dur(salida).toFixed(2) + "s");
}

for (const s of [15, 30, 60]) {
  const { wav, verdad } = audioPara(s);
  video(`vertical-${s}.mp4`, s, { w: 1080, h: 1920, fps: 30 }, wav, verdad);
  video(`horizontal-${s}.mp4`, s, { w: 1920, h: 1080, fps: 30 }, wav, verdad);
  // the -display_rotation input option tags the output; coded 1920x1080 shown as 1080x1920
  video(`iphone-${s}.mov`, s, { w: 1920, h: 1080, fps: 60, hevc: true, rotar: -90 }, wav, verdad);
}
// someone on the right of a landscape frame (a moving block over a still background): framing must find them
{
  const { wav, verdad } = audioPara(15);
  const salida = join(OUT, "sujeto-derecha.mp4");
  sh("ffmpeg", ["-y", "-v", "error", "-f", "lavfi", "-i", "color=c=0x556677:s=1920x1080:r=30:d=15", "-f", "lavfi", "-i", "color=c=0xf0c8a0:s=240x320:r=30:d=15", "-i", wav,
    "-filter_complex", "[0:v]drawbox=x=200:y=300:w=300:h=400:color=0x8899aa:t=fill[bg];[bg][1:v]overlay=x='1380+40*sin(t*5)':y='380+60*sin(t*7)'[v]",
    "-map", "[v]", "-map", "2:a", "-pix_fmt", "yuv420p", "-c:v", "libx264", "-crf", "23", "-preset", "veryfast", "-c:a", "aac", "-shortest", salida]);
  writeFileSync(join(OUT, "sujeto-derecha.json"), JSON.stringify({ archivo: "sujeto-derecha.mp4", segundos: 15, sujeto: { x: 0.79, y: 0.5 }, ...verdad }, null, 1));
  console.log("listo sujeto-derecha.mp4");
}
rmSync(TMP, { recursive: true, force: true });
