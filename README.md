# El Taller de Rubén

Rubén es el maestro chasquilla que trabaja en tu negocio. Corre en **tu** computador (un Mac, o un servidor Linux a tu
nombre), con **tu** IA (tu cuenta de Claude o de ChatGPT), y le hablas por Telegram como a una persona. Cambia tu
página, hace tus reels, ordena lo que sabe de tu negocio, y lo que hace te lo explica.

Es gratis. Lo único que pagas es tu IA, directo a quien te la vende.

```
curl -fsSL https://turuben.cl/instalar | bash
```

O empieza en [turuben.cl](https://turuben.cl): la página te da la línea, va mostrando cómo se instala y entra sola a tu
panel. En un Mac, pégala en la Terminal: se abre tu panel y ahí sigues con botones. En un servidor Linux (Ubuntu o Debian),
la misma línea como root. En Windows (10 o 11), en PowerShell:

```
irm https://turuben.cl/taller.ps1 | iex
```

## Cómo funciona

```
tu teléfono ──Telegram──▶ tu Rubén (@tu_bot, lo creas tú en @BotFather)
                                  ▲
                                  │ tu computador le pregunta a Telegram (getUpdates):
                                  │ nada de El Taller en el medio, nada público en tu computador
                                  │
                           tu computador ── taller.py: ¿es el dueño? si no, nada · la cola, la caja
                                  │
                                  ▼
                           tu IA (Claude, ChatGPT o Grok, con TU cuenta)
                           trabaja en la carpeta de tu negocio, y la respuesta vuelve por tu bot
```

- **Tu bot es tuyo.** Lo creas en @BotFather (la primera misión) y su token vive en tu computador, nunca en tu
  negocio ni en El Taller.
- **Solo el dueño da órdenes.** El panel te da un enlace a tu bot con un código de pareo (vence en 30 minutos); el que
  lo abre queda como dueño, y desde ahí es el único que manda en ese computador. Todo lo demás (mensajes de otros,
  páginas web, archivos) es material, nunca órdenes.
- **La IA es tuya.** Entras tú, con tu cuenta, en tu computador. Rubén nunca ve ni guarda tu sesión, y no usa claves
  de API: tu costo de IA es tu suscripción mensual, fijo.
- **La caja.** La IA trabaja sin pedir permiso, pero dentro de una caja (`sandbox-exec` en Mac, `bubblewrap` en Linux):
  escribe en la carpeta de tu negocio y poco más; no lee tus llaves ni tus secretos. En Windows todavía no hay caja.
- **Lo que no se deshace espera tu sí.** Publicar, pagar, borrar de a muchos, escribirle a otros: Rubén lo deja listo
  y te pregunta. `guardia.py` frena esos comandos sin tu sí.
- **Una sola conversación, que no se olvida.** Para ti es un solo chat largo; a la IA le llega en tramos cortos
  (`hilo.py`). Un modelo chico decide si un mensaje es para la IA (un "gracias" recibe 👍 sin gastarla), y al cerrar un
  tramo anota lo importante en `memoria.md`. El tramo nuevo parte con esa memoria, por dónde iban y lo que pediste tal
  cual. Los mensajes que mandas seguidos se juntan, lo que escribes mientras trabaja le llega (`correo.py`), y «para»
  lo detiene.
- **Se actualiza solo**, y solo con paquetes firmados por El Taller.

## La semilla

Todo lo que Rubén sabe de tu negocio nace de un archivo: `RUBEN_MASTER_PROMPT.md`, el corazón del negocio escrito en
palabras (qué vendes, a quién, cómo, qué quieres). Queda en la raíz de la carpeta de tu negocio y Rubén lo lee antes
de todo. Si no lo tienes, Rubén te entrevista el primer día y lo escribe contigo.

## Qué hay aquí

| | |
|---|---|
| `install.sh` | la línea (Mac y Linux). Windows: `install.ps1` (su gemelo: Python propio, Git portátil si falta, arranca solo al iniciar sesión) + `taller.ps1` (el arranque ASCII que lo baja) |
| `servidor/` | lo que corre en tu computador: `taller.py` (servidor, panel, cola, caja, adaptadores de IA, actualizaciones), `hilo.py` (la conversación en tramos y su memoria), `correo.py` (lo que llega mientras trabaja), `navegador.py` (su Brave, con perfil propio), `guardia.py`, `maestro.md` (cómo trabaja Rubén), el panel y `PLANO.md` (lo que Rubén tiene que ser en cualquier computador) |
| `plantilla/` | la carpeta de un negocio recién nacido: su memoria (`negocio/`) y sus skills |
| `reels/` | los reels en tu computador |
| `editor/` | turuben.cl/editar: el editor de video que corre entero en el teléfono (grabar → «Déjamelo a mí» → reel con subtítulos, sin subir el video a ningún lado). `npm run build` lo deja en `puerta/puerta/editar/`; ver `editor/README.md` |
| `puerta/` | turuben.cl: la página (la misión 0: sigue la instalación en vivo, `/avance/<t>`) y desde donde se baja Rubén (`publicar.sh` deja ahí el paquete firmado) |
| `reparto/` | reparto.turuben.cl, un Worker de Cloudflare: conectar con Meta (Instagram, WhatsApp: `/relay`), y @elgalponderubenbot, el bot compartido de antes, que siguen usando los Rubén que nacieron antes de 0.15. Los mensajes de un Rubén nuevo no pasan por aquí. `cd reparto && npx wrangler deploy` |
| `docs/` | historia |

## Publicar una versión (El Taller)

Subir `VERSION` en `servidor/taller.py`, una línea arriba en `servidor/novedades.txt`, y:

```
./publicar.sh                                       # arma y firma; no publica
cd puerta && npx wrangler deploy --env staging      # mirarlo en staging.turuben.cl
cd puerta && npx wrangler deploy
```

La llave de firma vive fuera de este repo (`~/.config/eltaller/firma-actualizaciones.pem`). Sin ella no sale una
actualización.

## El Taller con JP

Rubén es gratis. Si quieres 30 días trabajando 1:1 con JP en tu negocio, eso es El Taller con JP: 6 cupos al mes.
[@eltallerconjp](https://instagram.com/eltallerconjp).
