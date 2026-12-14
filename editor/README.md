# El editor de Rubén (turuben.cl/editar)

Grabarse (o elegir un video) → «Déjamelo a mí» → un MP4 vertical para Instagram, con las pausas largas fuera y
subtítulos con la palabra que se está diciendo marcada. **Todo pasa en el teléfono**: el video, el audio, lo que se
dice y los subtítulos nunca salen del dispositivo. Es la capa gratis: no usa servidores de El Taller para procesar,
no usa la IA de nadie, no cuesta nada por video.

```
npm install
npm run fixtures     # material de prueba local (voz sintética con pausas conocidas), en fixtures/ (no va al repo)
npm run dev          # http://127.0.0.1:5199/editar/  (mismas cabeceras y descargas que producción)
npm test             # lógica + precisión de silencios sobre el material de prueba
npm run build        # → ../puerta/puerta/editar/ (lo sirve la Worker de la puerta en /editar)
npm run e2e          # la vuelta completa en Chrome contra la Worker real (wrangler dev); PW_BROWSER=webkit para WebKit
npm run bench        # e2e en Chrome y WebKit + tabla en resultados/benchmark.md
```

## Arquitectura

```
                        teléfono (todo lo de abajo)                                    turuben.cl (puerta/src/editar.js)
 ┌──────────────────────────────────────────────────────────────────────────┐        solo GET de archivos fijos:
 │ página (main.ts)                                                         │   ◀──  la página, el código,
 │  grabar (getUserMedia+MediaRecorder) · elegir (input file)               │        /editar/ort/*.wasm  → jsDelivr (versión fija)
 │  IndexedDB: el original, lo oído, las decisiones, el resultado           │        /editar/modelos/*   → Hugging Face (revisión fija)
 │  vista previa sin renderizar (preview.ts: <video> + canvas)              │        CSP connect-src 'self': la página no puede
 │                                                                          │        hablar con nadie más
 │   ├── media.worker  (Mediabunny / WebCodecs)                             │
 │   │     probe · listen (audio → 16 kHz mono) · subject (dónde se mueve)  │
 │   │     render: EDL → cuadros (CanvasSink → OffscreenCanvas → H.264)     │
 │   │             + audio (AudioSampleSink → AAC) → MP4 en memoria         │
 │   └── transcribe.worker (Transformers.js 4 / ONNX Runtime Web, wasm)     │
 │         Whisper base con marcas por palabra, en español                  │
 │                                                                          │
 │  decide.ts: volumen + palabras → EDL (la «inteligencia» local)           │
 └──────────────────────────────────────────────────────────────────────────┘
```

**Por qué estas piezas** (evaluadas en diciembre de 2026):

| | elegido | por qué |
|---|---|---|
| leer/escribir video | **Mediabunny 1.66** sobre **WebCodecs** | lee MP4/MOV/WebM (también el HEVC del iPhone), decodifica y codifica con el hardware, escribe MP4; streaming de verdad (un cuadro a la vez). FFmpeg.wasm: 25–30 MB, sin hardware, 10–50× más lento, y necesita el archivo entero en memoria. |
| AAC | AudioEncoder de WebCodecs; si no hay, `@mediabunny/aac-encoder` (wasm, se carga solo cuando hace falta) | Safari 26 trae AudioEncoder con AAC; antes no. |
| dibujar | OffscreenCanvas 2D en el worker | Safari ≥ 16.4. Sin `ctx.filter` (Safari no lo tiene): el fondo borroso es «dibujar chiquito y estirar». |
| oír | volumen en 10 ms (silence.ts, sin modelo) | inmediato, offline, y Whisper no deja ver las pausas (pega las palabras). |
| transcribir | **Whisper base** cuantizado (q8, 80 MB) en **Transformers.js 4.3** / ONNX Runtime Web (wasm multihilo) | marcas por palabra (`_timestamped`), español razonable, cabe en un teléfono. tiny (44 MB) es peor en español; small (252 MB) es mejor pero pesado: ambos elegibles en «Avanzado». whisper.cpp wasm: otro formato de modelo y las marcas por palabra no salen tan directas. WebGPU: no lo uso todavía (no medido): con los archivos q8 sus operaciones cuantizadas no corren en la GPU, y con fp32 habría que bajar 80 MB más; queda medirlo en el iPhone. |
| hilos | COOP/COEP en /editar (aislamiento) | SharedArrayBuffer → wasm con varios núcleos. Todo es del mismo origen, así que no rompe nada. |

## El camino del video

1. **Entra**: grabado en la página (cámara frontal, máximo 60 s, MP4 en Safari) o elegido de la galería (MOV/HEVC del
   iPhone incluido). Se guarda al tiro en IndexedDB: un reload, un cierre o la pantalla apagada no lo pierden.
2. **probe**: qué es, si este navegador lo puede leer, y qué tamaño puede codificar (1080×1920, o 720×1280).
3. **Escuchar** («Estoy escuchando lo que dijiste…»): el audio del primer minuto a 16 kHz mono, por pedazos
   (resample.ts: low-pass de 4º orden + interpolación).
4. **Bajar el oído** (solo la primera vez, con permiso y tamaño a la vista) y **transcribir** («Estoy preparando los
   subtítulos…»): Whisper solo escucha donde hay voz, en ventanas < 30 s cortadas en el momento más callado
   (windows.ts); se filtran las alucinaciones típicas («subtítulos por…», loops).
5. **Decidir** («Estoy sacando las pausas largas…», decide.ts): voz por volumen con histéresis; las pausas < 0,55 s
   son ritmo y se quedan; las largas quedan en 0,12 s antes + 0,2 s después; ninguna palabra se corta (pero una
   palabra de Whisper solo protege tiempo donde el volumen dice que hay voz: Whisper estira palabras sobre las pausas);
   subtítulos de ≤ 30 letras en ≤ 2 líneas, cortados en frases, pausas y comas, adelantados 0,1 s; encuadre (vertical
   llena; horizontal se muestra entera sobre un fondo borroso, con el sujeto recordado para «Llenar»); volumen a ≈ −16 dB.
6. **Armar** («Estoy armando tu video…», media.ts `render`): cada clip dura cuadros enteros (30 fps), el audio de cada
   clip es exactamente esos cuadros en muestras, con 12 ms de fundido en cada corte. Así audio y video no se separan
   nunca, por largo que sea.
7. **Mira cómo quedó**: antes/después, Guardar (descarga) y Compartir (Web Share con el archivo, que en iPhone deja
   «Guardar video» en Fotos o mandarlo a Instagram). **Ajustar** cambia encuadre, zoom, arrastre, pausas, subtítulos y
   palabras con vista previa inmediata (sin renderizar); «Guardar los cambios» vuelve a armar.

## La EDL (src/edl.ts)

Lo que la edición **es**, separado de quién la decidió y de quién la dibuja. JSON plano, versionado, tiempos en
segundos del **original** (el renderizador los mapea a la salida):

```json
{
  "version": 1, "aspectRatio": "9:16",
  "output": { "width": 1080, "height": 1920, "fps": 30 },
  "source": { "duration": 30, "width": 1080, "height": 1920 },
  "clips": [{ "sourceStart": 1.08, "sourceEnd": 8.67 }, { "sourceStart": 9.95, "sourceEnd": 16.4 }],
  "captions": [{ "start": 1.3, "end": 2.9, "text": "Hola, soy Fran",
                 "words": [{ "text": "Hola,", "start": 1.3, "end": 1.7 }, "…"] }],
  "framing": { "mode": "fill", "centerX": 0.5, "centerY": 0.45, "zoom": 1 },
  "style": { "preset": "ruben", "captions": true },
  "audio": { "gainDb": 4.2, "fadeMs": 12 },
  "generator": "local-heuristic@1"
}
```

- `validateEdl()` revisa cualquier EDL antes de que llegue al renderizador (también una que venga de un proveedor en
  el que no se confía).
- Un Rubén con contexto del negocio puede generar la misma EDL (reordenar clips, elegir la mejor frase para abrir,
  arreglar nombres en los subtítulos) y el mismo `render()` la arma. Para eso no hay que tocar media.ts.
- `captionsOnOutput()`, `timeline()`, `sourceToOutput()` son la única forma de pasar del original a la salida, y las
  usan por igual la vista previa, la exportación y las pruebas.

## Privacidad (y cómo se comprueba)

1. **La pared: CSP** en todo /editar (puerta/src/editar.js): `connect-src 'self' blob: data:`, `img-src`/`media-src`
   solo propios, `script-src 'self'` (ningún script de terceros, ni analítica, ni el beacon que Cloudflare pudiera
   inyectar), `form-action 'none'`, `frame-src 'none'`. La página técnicamente no puede mandar nada a otro sitio.
2. **El servidor no recibe**: en /editar la Worker solo contesta GET/HEAD (lo demás es 405), sirve archivos fijos y
   reenvía solo los archivos de modelo de la lista (repositorio + revisión exacta). No hay endpoint que acepte nada.
   Como baja los modelos la Worker, Hugging Face y jsDelivr ni siquiera ven la IP del teléfono.
3. **Segunda pared en la página** (privacy.ts, cargada antes que cualquier librería, también en cada worker): fetch,
   XHR, sendBeacon, WebSocket, EventSource, WebTransport y RTCPeerConnection solo permiten GET/HEAD sin cuerpo al
   mismo origen, y anotan cada llamada (`window.__rubenNet`).
4. **Nada en los registros**: los `console.warn` locales llevan solo el tipo de error; no hay reporte de errores
   remoto ni analítica.
5. **Verificado en las pruebas** (e2e/editor.spec.ts → `checkNetwork`): todas las peticiones de la página y sus
   workers, en Chrome y WebKit, durante la vuelta completa: solo GET, sin cuerpo, sin query string, al mismo origen,
   a rutas de la lista (página, código, wasm, modelo). Y con la red cortada (`context.setOffline(true)`) la vuelta
   completa funciona igual.

**Lo que sí sale**: pedir la página y, una vez, el modelo. Eso le dice a turuben.cl que alguien abrió el editor (como
cualquier visita a una web); nada del video.

## Compatibilidad

Medido = corrió la vuelta completa en este Mac (Apple M3, macOS 26.6). Esperado = deducido de las capacidades que
detecta la página; **no probado en un teléfono real todavía**.

| navegador | estado | notas |
|---|---|---|
| Chrome 159, macOS | **medido**: 9/9 e2e + 3/3 flujos (grabar con la cámara de la página, cancelar, recargar y seguir) | WebCodecs completo, AAC por WebCodecs. |
| WebKit 27.2 (Playwright), macOS | **medido**: 9/9 e2e + 2/2 flujos (la cámara falsa es solo de Chrome) | El motor de Safari. Encontró dos cosas que ya están arregladas: el encoder H.264 rechaza el modo cuantizador y niveles altos (se usa High@4.0 con bitrate fijo), y en sesiones efímeras IndexedDB no guarda Blobs (se guardan los bytes). |
| Safari 26, iPhone 15 (iOS 26) | esperado: completo | WebCodecs con AudioEncoder/Decoder (Safari 26), HEVC por hardware, OffscreenCanvas, aislamiento. **Falta probarlo en el teléfono.** |
| Safari 16.4–18, iPhone (iOS 16.4–18) | esperado: completo, más lento | Sin AudioDecoder: el audio se decodifica con Web Audio (main.ts `webAudioDecode`), y el AAC con el encoder wasm. |
| Safari < 16.4 | no | Sin VideoEncoder: la página lo dice y no deja empezar. |
| Chrome Android reciente | esperado: completo | HEVC depende del teléfono (si no puede, la página dice que grabe ahí mismo). |
| Firefox 130+ escritorio | esperado: parcial | WebCodecs sí; H.264/AAC dependen del sistema. Sin probar. |
| Ventana privada de Safari | esperado: completo | Sin copia en el dispositivo si el video pasa de 200 MB: la página avisa que no cierre la pestaña. |

## Rendimiento

Tabla completa en `BENCHMARK.md` (`npm run bench` la regenera en `resultados/benchmark.md`). En este Mac (Apple M3,
16 GB), con el modelo ya bajado, para grabaciones de 15 / 30 / 60 s:

| | 15 s | 30 s | 60 s (vertical / HEVC 60 fps / horizontal) |
|---|---|---|---|
| Chrome 159 | 3,4 s | 6,2–6,4 s | 12,9 / 12,9 / 13,0 s |
| WebKit 27.2 | 5,0 s | 9,0–14,0 s | 19,2 / 19,6 / 30,9 s |

- De eso, transcribir 60 s toma ≈ 5,5 s (Whisper base, wasm, 4 hilos) y armar el video 7 s (Chrome) a 13 s (WebKit).
- En WebKit el modo horizontal (fondo borroso) arma el doble de lento: 24 s para 60 s. Actualizar el fondo cada 3
  cuadros lo bajó solo a 23 s, así que el costo está en otra parte; hay que perfilarlo en el teléfono.
- Primera vez: + bajar el modelo (80 MB: 10–13 s en esta conexión).
- Precisión con el material de prueba: voz detectada con 99,9 % de precisión y 99,9–100 % de recall (`npm test`); todas
  las pausas ≥ 1 s cortadas, todas las < 0,5 s intactas, ninguna frase perdida; WER 8–16 %; el subtítulo de cada
  frase empieza 65–94 ms después de la voz; 100 % de las palabras caen dentro de su frase.
- Sincronía: el original mismo mide 0 a −30 ms entre destello y pitido (el destello cae en el siguiente cuadro);
  después de editar, 35–47 ms en el peor caso: la edición agrega ≤ 15 ms, menos de medio cuadro, y no crece con el largo.

Para el iPhone 15 la meta es < 60 s para 60 s de grabación. Es plausible (codificación H.264 por hardware; Whisper base
en wasm con 4 hilos en un A16), pero **no está medido**: hay que correrlo en el teléfono (ver abajo).

## Probar en el iPhone

La cámara, los workers con módulos, el aislamiento y el service worker exigen HTTPS. Dos caminos:

1. **staging.turuben.cl/editar/** (la misma Worker con su entorno de staging, `noindex`):
   `cd editor && npm run build && cd ../puerta && npx wrangler deploy --env staging`. Abrirla en Safari del iPhone.
2. **Tu computador, por un túnel momentáneo**: `cd puerta && npx wrangler dev --port 8787` y en otra terminal
   `cloudflared tunnel --url http://127.0.0.1:8787` → abrir la URL `https://….trycloudflare.com/editar/` que imprime.

Qué mirar en el teléfono: «Grábate» (pide cámara y micrófono), grabar 15/30/60 s hablando, «Déjamelo a mí», que baje
el oído, cuánto demora cada paso (Avanzado muestra lo que detectó; los tiempos quedan en `window.__ruben.timings`, se
ven con Safari del Mac → Desarrollo → el iPhone), Guardar y Compartir → Instagram. Después, en modo avión: abrir de
nuevo /editar/ y editar otro video.

## Limitaciones conocidas

- **No probado en un iPhone ni en un Android de verdad.** Lo medido es Chrome y WebKit en un Mac.
- La precisión de la transcripción está medida con voz sintética (WER 8–16 %); con voz real chilena, ruido y
  modismos será peor. Whisper base confunde nombres propios («Fran y hago» → «Franny Agobombones»): por eso
  «Ajustar → Arreglar una palabra».
- Las marcas por palabra de Whisper llegan ≈ 0,17 s tarde en promedio (se adelantan 0,1 s); el resaltado de la palabra
  es aproximado, nunca exacto al cuadro.
- Hasta 60 s (si el video es más largo, se usa el primer minuto). El resultado (≈ 6 Mb/s) vive en memoria antes de
  guardarse: ~45 MB para 60 s.
- Si iOS suspende la página (pantalla apagada, cambio de app), el armado se corta: se pide Wake Lock para que no
  pase, y si pasa, lo ya hecho (audio, palabras, decisiones) queda guardado y «Probar otra vez» sigue desde ahí; el
  armado del video vuelve a empezar.
- El encuadre es uno solo para todo el video (sin seguimiento cuadro a cuadro). El sujeto se busca por movimiento,
  no por caras.
- La vista previa salta entre clips con `currentTime`: en algunos teléfonos se nota un tirón en cada corte (el video
  final no lo tiene).
- No quita muletillas («eh», «mmm») ni reordena frases: eso es trabajo para la próxima inteligencia, sobre la misma EDL.

## Lo que sigue

1. Probarlo en el iPhone 15 de JP y medir los 3 largos (15/30/60 s); si transcribir es lo lento, probar WebGPU para
   el encoder de Whisper y medir de nuevo.
2. Un modelo de Whisper ajustado a español de Chile (o un vocabulario del negocio en el prompt) para nombres y modismos.
3. La misión 1 («grábate un video de un minuto hablando de tu negocio») puede apuntar a turuben.cl/editar: el dueño
   termina con un reel listo y Rubén ni siquiera necesita recibir el video.
4. Un proveedor de EDL «Rubén» (pagado, con el contexto del negocio) que mande solo la EDL: el video sigue sin salir
   del teléfono si la transcripción se hace local y solo el texto viaja (con permiso explícito).
5. Caras en vez de movimiento para el encuadre, y encuadre con seguimiento suave.
