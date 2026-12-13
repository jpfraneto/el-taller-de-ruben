# El plano de Rubén

Lo que Rubén tiene que ser en un computador, cualquiera. Lo lee la IA del dueño para armarse (y revisarse) en el
computador donde le tocó correr. JP, 2026-11-23: "ruben should build itself first on the computer based on a blueprint
that is direct and aware of the circumstances on which it is running. YOU NEED AI TO RUN THIS THING."

## Lo que entra
1. **Una IA con la cuenta del dueño.** Claude o Codex para empezar; la lista está abierta (`IAS` en `taller.py`). Siempre
   su suscripción mensual, nunca una clave de API: el costo es fijo y lo paga él. Sin IA no hay Rubén: es lo primero.
2. **El maestro del negocio**: un markdown con el nombre del negocio en mayúsculas (`UMBRAL_SUR.md`), escrito con JP. Es
   la fuente de lo que es el negocio. Llega con el código de instalación (JP lo sube a su espacio) o, en un ensayo, con
   `TALLER_MAESTRO=<archivo>` en la línea. Queda en la raíz de la carpeta del negocio.
3. **El computador**: Mac, Linux o Windows. Rubén mira dónde está antes de armar nada.

## Lo fijo y lo que se adapta
**Fijo** (es código de El Taller, firmado, igual en todos los computadores; la IA no lo improvisa ni lo cambia sin el PIN
del dueño): el servidor (`taller.py`), la guardia (`guardia.py`), la caja (qué lee y qué escribe la IA), las
actualizaciones firmadas, y la regla de que solo el dueño da órdenes.

**Se adapta** (depende del computador; la IA lo arma hasta que su revisión pase): cómo arranca solo, con qué se hace la
caja, cómo no se duerme, con qué se cortan y codifican los videos, cómo se recorta una persona del fondo.

| Pieza | Mac | Linux (VPS) | Windows |
|---|---|---|---|
| Arranca solo | launchd | systemd | HKCU\…\Run + el vigilante (`taller.py --vigilar`) |
| La caja | sandbox-exec | bubblewrap | pendiente (sin caja: solo el dueño manda y la guardia frena) |
| No se duerme | caffeinate + `pmset` | (es servidor) | SetThreadExecutionState (la tapa cerrada sí lo duerme) |
| Audios a texto | whisper-cli + ffmpeg (reels) | pendiente | los baja El Taller solo (`~/ElTaller/.oido`) |
| Video | h264_videotoolbox | libx264 | pendiente |
| Recortar personas | Apple Vision | pendiente (rembg / mediapipe) | pendiente |

## Las piezas, en orden, y cómo se sabe que están
Cada pieza tiene su revisión. Una pieza está lista cuando su revisión pasa, no cuando "se instaló".

1. **Tu IA.** Revisión: el panel muestra la elegida con sesión (`taller estado` → `agente` en verde). Para Codex, además:
   `.codex/hooks.json` de la carpeta llama a `guardia.py`, y un `git push` desde Rubén se frena pidiendo el sí.
2. **La carpeta del negocio**, con el maestro en la raíz, `AGENTS.md` (las instrucciones, para cualquier IA; `CLAUDE.md` solo lo importa) y el
   historial (git). Revisión: existe, tiene el maestro, `git log` muestra su nacimiento.
3. **La caja.** Revisión: desde la IA, leer `~/.ssh` falla y escribir fuera de la carpeta falla; dentro, escribir funciona.
4. **Arranca solo.** Revisión: después de reiniciar el computador, el panel responde sin tocar nada.
5. **No se duerme y vuelve si se corta la luz.** Mac: `pmset -c sleep 0`, `pmset autorestart 1`, inicio de sesión
   automático. La tapa queda abierta (un MacBook cerrado sin pantalla se duerme). Revisión: `pmset -g` lo muestra.
6. **El dueño, y solo él.** Telegram (`@elgalponderubenbot`): comparte su número y queda asociado a este computador.
   Revisión: un mensaje suyo recibe respuesta; uno de otro número, no. En los ensayos, nunca el teléfono de JP (mueve
   su Rubén fuera del Air).
7. **Su página, en este computador.** La página del negocio vive aquí: un borrador donde Rubén trabaja y la que ve el
   mundo. Al principio, la página sale del maestro (o del `sitio/` que trae su repositorio). Publicar = copiar el
   borrador a la de verdad, con su sí. Revisión: localhost muestra la página del negocio; un cambio pedido por Telegram
   aparece en el borrador; con "sí", en la de verdad.
8. **Su dominio.** Apunta a esta página, sin romper su correo (copiar los MX antes de mover nada). Revisión: el dominio
   abre la página; un correo de prueba llega.
9. **Reels.** Lo que el dueño graba → reels en su estilo, para revisar en el teléfono. Revisión: un video de prueba
   sale como reel.

## Lo que hace el dueño con sus manos
Solo lo que nadie puede hacer por él: entrar con su cuenta de IA, compartir su número en Telegram, entrar a su
dominio. Nunca entrega una clave. Todo lo demás lo hace Rubén, y el panel muestra en qué va.

## Los ensayos (antes de cada dueño)
En un computador limpio (Mac: *Borrar contenidos y configuración*), con la cuenta de ensayo y un teléfono que no es el
de JP: la línea → la puerta → cada pieza hasta que su revisión pase. Se repite hasta que sea aburrido; la última corrida
se graba para el dueño.
