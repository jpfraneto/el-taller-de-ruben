#!/bin/bash
# El Taller · una línea que deja todo andando y abre el panel en el navegador (Mac).
#   curl -fsSL https://turuben.cl/instalar | bash                 (empieza de cero)
#   curl -fsSL https://turuben.cl/instalar | bash -s K7P2-QX9M    (con el código de su espacio: empieza con su negocio)
# Baja su propio Python (no hace falta nada instalado), el panel, lo deja arrancando solo y lo abre.
# Todo lo demás (Claude, el negocio, WhatsApp) se hace en el panel, con botones. Volver a correrla actualiza: si ya
# estaba y no falta nada, dice «Tu Rubén se actualizó» y no abre el panel.
# Con la contraseña de la página (curl -fsSL https://turuben.cl/instalar/<t> | bash: turuben.cl pone TALLER_AVISO=https://turuben.cl/avance/<t>), la
# página que la copió va mostrando en qué va esto, y al final ella misma sigue a la misión 1 (ver avisar, abajo).
# Pruebas: TALLER_HOME=<carpeta> · TALLER_URL=<servidor.tar.gz> · TALLER_SIN_ARRANQUE=1 (sin launchd) · TALLER_NO_ABRIR=1
#   TALLER_MAESTRO=<UMBRAL_SUR.md> (el negocio por escrito, sin código: para los ensayos)
# (El instalador de antes, por terminal y con preguntas, quedó en os/install-terminal.sh: no se publica.)
set -euo pipefail

# La misión 0 en vivo: le cuenta a la página de turuben.cl que espera (si la línea vino de ahí) en qué paso va esto. Solo el
# paso, y al final el puerto del panel; nada del computador. Nunca frena ni rompe la instalación. Imprime lo que contesta.
avisar() {  # avisar <paso> [puerto] [abre: 1 si este instalador abriría el panel]
  [[ "${TALLER_AVISO:-}" =~ ^https?://[A-Za-z0-9.:-]+/avance/[a-z0-9]{12}$ ]] || return 0
  curl -fsS -m 4 -X POST "$TALLER_AVISO?paso=$1${2:+&puerto=$2}${3:+&abre=$3}" 2>/dev/null || true
}
# Al final: si la página está mirando, ella misma pasa al panel (de la misión 0 a la 1, en la misma pestaña) y aquí solo se
# trae el navegador al frente. Si no, el panel se abre en una pestaña nueva, como siempre (abre=0: no se abre nada).
abrir_panel() {  # abrir_panel <panel> <abre: 1 o 0>
  local r id
  r="$(avisar listo "${1##*:}" "$2")"
  [ "${TALLER_NO_ABRIR:-0}" = 1 ] && return 0
  case "$r" in
    *'"mirando":true'*)
      id="$("$PY" -c 'import os, plistlib
p = os.path.expanduser("~/Library/Preferences/com.apple.LaunchServices/com.apple.launchservices.secure.plist")
print(next((h.get("LSHandlerRoleAll", "") for h in plistlib.load(open(p, "rb")).get("LSHandlers", []) if h.get("LSHandlerURLScheme") == "https"), ""))' 2>/dev/null || true)"
      open -b "${id:-com.apple.Safari}" 2>/dev/null || true ;;
    *) if [ "$2" = 1 ]; then open "$1/"; fi ;;
  esac
}

main() {
  local B="" V="" R=""
  if [ -t 1 ]; then B=$'\033[1m'; V=$'\033[32m'; R=$'\033[0m'; fi
  printf '\n%sEl Taller%s · dejando todo listo en este computador (menos de un minuto)…\n' "$B" "$R"
  avisar empezo >/dev/null

  if [ "$(uname -s)" = Linux ]; then linux "$@"; return; fi
  if [ "$(uname -s)" != Darwin ]; then
    printf '\nPor ahora El Taller se instala en Mac o en un servidor Linux. Para Windows, escríbele a JP: +56 9 8549 1126\n\n'; exit 1
  fi

  # Python propio (python-build-standalone 20261026, CPython 3.12.16): no depende de las herramientas de Apple
  local arq py url sum
  case "$(uname -m)" in
    arm64) arq=aarch64; sum=353d5f1b4fd2715e7053f12f068435d5bbad16b91e057006b5d01e0925709a7e ;;
    *)     arq=x86_64;  sum=37c38fda76fec1fbf310adcbafb7f0d96af13b5511bf8ea954c3aa8eec185734 ;;
  esac
  url="https://github.com/astral-sh/python-build-standalone/releases/download/20261026/cpython-3.12.16%2B20261026-${arq}-apple-darwin-install_only_stripped.tar.gz"
  local base="${TALLER_HOME:-$HOME/ElTaller}"
  py="$base/.python/bin/python3"; PY="$py"
  mkdir -p "$base"; chmod 700 "$base"  # la memoria del negocio: solo este usuario la lee
  local tmp; tmp="$(mktemp -d)"; trap "e=\$?; rm -rf '$tmp'; [ \$e = 0 ] || avisar fallo >/dev/null" EXIT

  if ! "$py" -c 'import ssl, sqlite3' >/dev/null 2>&1; then
    curl -fsSL "$url" -o "$tmp/py.tgz"
    if [ "$(shasum -a 256 "$tmp/py.tgz" | cut -d' ' -f1)" != "$sum" ]; then
      printf '\nLa descarga llegó dañada. Vuelve a intentarlo en un rato.\n\n'; exit 1
    fi
    tar -xzf "$tmp/py.tgz" -C "$tmp"
    rm -rf "$base/.python"; mv "$tmp/python" "$base/.python"
  fi
  printf '  %s✓%s Python\n' "$V" "$R"
  avisar python >/dev/null

  # ¿Ya estaba? Entonces esto es una actualización
  local antes=0
  [ -f "$base/.servidor/taller.py" ] && antes=1

  # El panel y el programa que atiende tu WhatsApp
  curl -fsSL "${TALLER_URL:-https://turuben.cl/taller/servidor.tar.gz}" -o "$tmp/s.tgz"
  tar -xzf "$tmp/s.tgz" -C "$tmp"
  mkdir -p "$base/.servidor"
  cp -R "$tmp/servidor/." "$base/.servidor/"
  printf '  %s✓%s El Taller\n' "$V" "$R"
  avisar taller >/dev/null

  # Git: el historial del negocio (todo cambio se puede deshacer). Si el Mac no lo tiene, El Taller baja un git liviano
  # (unos 24 MB) a ~/ElTaller/.git-mac: sin la ventana de Apple, sin clave y sin tocar el resto del computador.
  if "$py" "$base/.servidor/taller.py" git >/dev/null 2>"$tmp/git.err"; then
    printf '  %s✓%s Historial (para deshacer)\n' "$V" "$R"
  else
    printf '  %s!%s Historial: todavía no (%s). Rubén lo vuelve a intentar solo.\n' "$B" "$R" "$(tail -1 "$tmp/git.err")"
  fi

  # ¿Ya corre en este Mac un bot de Telegram hecho a mano (como la Salvavidas)? Rubén lo toma: el mismo bot, sus dueños y su
  # carpeta, donde está. Antes respalda la carpeta entera; si Rubén no queda escuchando, todo vuelve como estaba (más abajo).
  local tomo=0
  if [ "${TALLER_SIN_TOMAR:-0}" != 1 ]; then
    local rt=0
    "$py" "$base/.servidor/taller.py" tomar --sin-arrancar >"$tmp/tomar.out" 2>"$tmp/tomar.err" || rt=$?
    if [ "$rt" = 0 ]; then tomo=1; fi
    if [ -s "$tmp/tomar.out" ]; then grep -v '^\[20' "$tmp/tomar.out" | sed 's/^✓/  '"$V"'✓'"$R"'/; s/^\([^ ]\)/  \1/' || true; fi
  fi

  # ¿Vino con código? (curl … | bash -s K7P2-QX9M): el panel lo toma y baja el negocio desde su espacio en El Taller
  local codigo="${1:-${TALLER_CODIGO:-}}"
  if [ -n "$codigo" ] && ! printf '%s' "$codigo" | grep -Eq '^[A-Za-z0-9-]{8,24}$'; then
    printf '\nEse código no se ve bien (%s). Cópialo de nuevo desde el mensaje de Rubén.\n\n' "$codigo"; exit 1
  fi
  if [ -n "$codigo" ]; then
    local priv="$HOME/Library/Application Support/ElTaller"
    mkdir -p "$priv"; chmod 700 "$priv"
    printf '%s' "$codigo" >"$priv/codigo-pendiente"; chmod 600 "$priv/codigo-pendiente"
    printf '  %s✓%s Tu código: %s\n' "$V" "$R" "$codigo"
  fi

  # ¿Vino con el maestro del negocio? (ensayos sin código: TALLER_MAESTRO=~/UMBRAL_SUR.md): nace el negocio con su nombre
  if [ -n "${TALLER_MAESTRO:-}" ]; then
    local mpriv="${TALLER_PRIV:-$HOME/Library/Application Support/ElTaller}/maestro"
    [ -f "$TALLER_MAESTRO" ] || { printf '\nNo encuentro %s.\n\n' "$TALLER_MAESTRO"; exit 1; }
    mkdir -p "$mpriv"; chmod 700 "$mpriv"; cp "$TALLER_MAESTRO" "$mpriv/"
    printf '  %s✓%s Tu negocio, por escrito: %s\n' "$V" "$R" "$(basename "$TALLER_MAESTRO")"
  fi

  # Que arranque solo (al prender el computador, y si se cae se levanta)
  # (si otro programa ya usa el puerto 4747, El Taller elige otro libre y lo dice en la línea "PANEL …")
  local panel="" salida=""
  if [ "${TALLER_SIN_ARRANQUE:-0}" = 1 ]; then
    (nohup "$py" "$base/.servidor/taller.py" >"$base/.servidor/prueba.log" 2>&1 &)
  else
    salida="$("$py" "$base/.servidor/taller.py" --arranque)"
    panel="$(printf '%s\n' "$salida" | sed -n 's/^PANEL //p' | tail -1)"
  fi
  panel="${panel:-http://localhost:${TALLER_PANEL_PORT:-4747}}"
  local vivo=0
  for _ in $(seq 1 30); do curl -fs -m 2 -o /dev/null "$panel/" && { vivo=1; break; }; sleep 1; done
  if [ "$vivo" != 1 ]; then
    if [ "$tomo" = 1 ]; then  # su bot de antes no puede quedar apagado: vuelve como estaba
      "$py" "$base/.servidor/taller.py" devolver >/dev/null 2>&1 || true
      printf '\nTu bot de Telegram quedó como estaba antes.'
    fi
    printf '\nEl panel no respondió en %s.\nMándale a JP lo que dice este archivo: ~/Library/Application Support/ElTaller/servidor.log\n\n' "$panel"; exit 1
  fi
  printf '  %s✓%s Arranca solo\n' "$V" "$R"
  avisar arranca >/dev/null

  # El bot que tomó: ¿Rubén quedó escuchando? (si no, el de antes vuelve como estaba y lo dice)
  if [ "$tomo" = 1 ]; then
    local rv=0 abrir
    "$py" "$base/.servidor/taller.py" tomar --verificar >"$tmp/verificar.out" 2>&1 || rv=$?
    grep -v -e '^ABRIR ' -e '^\[20' "$tmp/verificar.out" | sed 's/^✓/  '"$V"'✓'"$R"'/' || true
    abrir="$(sed -n 's/^ABRIR //p' "$tmp/verificar.out" | head -1)"
    if [ "$rv" = 0 ]; then
      if [ -n "$abrir" ] && [ "${TALLER_NO_ABRIR:-0}" != 1 ]; then open "$abrir"; fi
      # sin una IA lista, Rubén no puede contestar: el panel se abre para elegirla
      if ! falta="$("$py" "$base/.servidor/taller.py" falta 2>/dev/null)"; then
        abrir_panel "$panel" 1
        printf 'Falta %s: te abrí el panel en tu navegador (%s).\n\n' "$(printf '%s' "${falta:-algo}" | paste -sd ',' - | sed 's/,/ y /g')" "$panel"
      else
        abrir_panel "$panel" 0
      fi
      return
    fi
  fi

  # Una actualización sin nada pendiente (ni código, ni maestro, ni algo por hacer en el panel): no se abre nada
  local version falta=""
  version="$(sed -n 's/^VERSION = "\(.*\)"/\1/p' "$base/.servidor/taller.py" | head -1)"
  if [ "$antes" = 1 ] && [ -z "$codigo" ] && [ -z "${TALLER_MAESTRO:-}" ]; then
    if falta="$("$py" "$base/.servidor/taller.py" falta 2>/dev/null)"; then
      abrir_panel "$panel" 0
      printf '\n%sTu Rubén se actualizó%s (versión %s). Sigue trabajando como siempre: puedes cerrar esta ventana.\n\n' "$B" "$R" "$version"
      return
    fi
    abrir_panel "$panel" 1
    printf '\n%sTu Rubén se actualizó%s (versión %s), pero falta %s.\nTe abrí el panel en tu navegador (%s) para terminarlo.\n\n' \
      "$B" "$R" "$version" "$(printf '%s' "${falta:-algo}" | paste -sd ',' - | sed 's/,/ y /g')" "$panel"
    return
  fi

  abrir_panel "$panel" 1
  printf '\n%sListo.%s El Taller se abrió en tu navegador (%s).\nPuedes cerrar esta ventana: todo lo demás se hace ahí.\n\n' "$B" "$R" "$panel"
}

# ───────── Linux: el servidor del negocio (un VPS a nombre del dueño, Ubuntu o Debian), 2026-11-22 ─────────
# Lo corre root en la consola del VPS. Deja: el usuario `taller` (Rubén vive ahí, sin permisos de root), El Taller como
# servicio de systemd (arranca solo y se actualiza solo, firmado), Claude Code con la cuenta DEL DUEÑO (la escribe él),
# bubblewrap (la caja) y Caddy sirviendo su página: /srv/sitio/vivo en su dominio, /srv/sitio/borrador en borrador.<dominio>.
# Sin dominio propio usa <ip>.sslip.io. Para sumar el suyo: volver a correr la línea con TALLER_DOMINIO="umbralsur.com".
# Pruebas: TALLER_URL · TALLER_SIN_ARRANQUE=1 (sin systemd: lo deja corriendo con nohup) · TALLER_SITIO_HTTP=1 (Caddy sin https)
# · TALLER_SIN_LOGIN=1 (no pide entrar a Claude)
linux() {
  local codigo="${1:-${TALLER_CODIGO:-}}" u=taller h=/home/taller
  if [ "$(id -u)" != 0 ]; then
    printf '\nEn un servidor Linux esta línea se corre como root. Prueba:\n  curl -fsSL https://turuben.cl/instalar | sudo bash -s %s\n\n' "$codigo"; exit 1
  fi
  command -v apt-get >/dev/null || { printf '\nPor ahora El Taller se instala en Ubuntu o Debian.\n\n'; exit 1; }
  if [ -n "$codigo" ] && ! printf '%s' "$codigo" | grep -Eq '^[A-Za-z0-9-]{8,24}$'; then
    printf '\nEse código no se ve bien (%s). Cópialo de nuevo.\n\n' "$codigo"; exit 1
  fi
  como() { runuser -u "$u" -- env HOME="$h" PATH="$h/.local/bin:/usr/local/bin:/usr/bin:/bin" "$@"; }
  paso_ok() {  # paso_ok <paso> <json de `taller estado`>: ¿ese paso ya está?
    printf '%s' "$2" | python3 -c 'import json,sys
try: print(any(p["paso"] == sys.argv[1] and p["ok"] for p in json.load(sys.stdin)["pasos"]))
except Exception: print(False)' "$1" | grep -q True
  }

  export DEBIAN_FRONTEND=noninteractive
  apt-get update -qq >/dev/null
  apt-get install -y -qq python3 git bubblewrap rsync curl ca-certificates >/dev/null
  if ! command -v caddy >/dev/null; then
    if ! apt-get install -y -qq caddy >/dev/null 2>&1; then  # Ubuntu 22.04 no lo trae: el repositorio oficial de Caddy
      apt-get install -y -qq gnupg debian-keyring debian-archive-keyring apt-transport-https >/dev/null
      curl -1sLf https://dl.cloudsmith.io/public/caddy/stable/gpg.key | gpg --dearmor --yes -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
      curl -1sLf https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt >/etc/apt/sources.list.d/caddy-stable.list
      apt-get update -qq >/dev/null; apt-get install -y -qq caddy >/dev/null
    fi
  fi
  printf '  %s✓%s Herramientas\n' "$V" "$R"

  # Memoria: Claude Code necesita aire; en un servidor de 1 GB, 2 GB de swap
  if [ "$(awk '/MemTotal/ {print $2}' /proc/meminfo)" -lt 1900000 ] && [ "$(awk 'NR>1' /proc/swaps | wc -l)" = 0 ] && [ ! -e /swapfile ]; then
    if fallocate -l 2G /swapfile 2>/dev/null && chmod 600 /swapfile && mkswap /swapfile >/dev/null && swapon /swapfile 2>/dev/null; then
      echo '/swapfile none swap sw 0 0' >>/etc/fstab
    else rm -f /swapfile; fi
  fi

  # Rubén vive en su propio usuario, sin root
  id -u "$u" >/dev/null 2>&1 || useradd -m -s /bin/bash "$u"
  # Ubuntu 23.10+ no deja crear cajas sin permiso de AppArmor: se le da a bubblewrap (lo que recomienda Ubuntu)
  if [ "$(sysctl -n kernel.apparmor_restrict_unprivileged_userns 2>/dev/null || echo 0)" = 1 ] && [ -d /etc/apparmor.d ]; then
    printf 'abi <abi/4.0>,\ninclude <tunables/global>\nprofile eltaller-bwrap /usr/bin/bwrap flags=(unconfined) {\n  userns,\n}\n' >/etc/apparmor.d/eltaller-bwrap
    apparmor_parser -r /etc/apparmor.d/eltaller-bwrap
  fi
  if ! como bwrap --ro-bind / / --dev /dev --unshare-pid --proc /proc /bin/true; then
    printf '\nLa caja de Rubén (bubblewrap) no funciona en este servidor. Mándale a JP una foto de esta pantalla.\n\n'; exit 1
  fi
  printf '  %s✓%s La caja de Rubén\n' "$V" "$R"

  # El Taller
  local base="$h/ElTaller" priv="$h/.config/eltaller" tmp
  tmp="$(mktemp -d)"; trap "e=\$?; rm -rf '$tmp'; [ \$e = 0 ] || avisar fallo >/dev/null" EXIT
  curl -fsSL "${TALLER_URL:-https://turuben.cl/taller/servidor.tar.gz}" -o "$tmp/s.tgz"
  tar -xzf "$tmp/s.tgz" -C "$tmp"
  install -d -o "$u" -g "$u" -m 700 "$base" "$h/.config" "$priv"
  install -d -o "$u" -g "$u" "$base/.servidor"
  cp -R "$tmp/servidor/." "$base/.servidor/"; chown -R "$u:$u" "$base/.servidor"
  if [ -n "$codigo" ]; then
    printf '%s' "$codigo" >"$priv/codigo-pendiente"; chown "$u:$u" "$priv/codigo-pendiente"; chmod 600 "$priv/codigo-pendiente"
  fi
  printf '  %s✓%s El Taller%s\n' "$V" "$R" "${codigo:+ (tu código: $codigo)}"
  avisar taller >/dev/null

  # Claude Code, en el usuario de Rubén (la cuenta es la del dueño: la escribe él más abajo)
  [ -x "$h/.local/bin/claude" ] || como bash -c 'curl -fsSL https://claude.ai/install.sh | bash' >/dev/null
  [ -x "$h/.local/bin/claude" ] || { printf '\nNo se pudo instalar Claude. Vuelve a correr la línea en un rato.\n\n'; exit 1; }
  printf '  %s✓%s Claude\n' "$V" "$R"

  # Su página: el borrador (donde trabaja Rubén) y la que ve el mundo, servidas por Caddy
  local d
  for d in /srv/sitio /srv/sitio/borrador /srv/sitio/vivo; do install -d -o "$u" -g "$u" -m 755 "$d"; done
  for d in /srv/sitio/borrador /srv/sitio/vivo; do
    [ -e "$d/index.html" ] || { printf '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Pronto</title><!-- el-taller:espera --><body style="font:20px system-ui;display:grid;place-items:center;height:90vh;margin:0">Aquí va a estar tu página.</body>\n' >"$d/index.html"; chown "$u:$u" "$d/index.html"; }
  done
  local ip dom pref doms="" bdoms="" x
  ip="$(curl -fsS -m 10 https://api.ipify.org 2>/dev/null || hostname -I | awk '{print $1}')"
  dom="${ip//./-}.sslip.io"
  pref="https://"; [ "${TALLER_SITIO_HTTP:-0}" = 1 ] && pref="http://"
  for x in ${TALLER_DOMINIO:-} "$dom"; do
    doms="$doms, $pref$x"
    case "$x" in www.*) ;; *) bdoms="$bdoms, ${pref}borrador.$x" ;; esac
  done
  cat >/etc/caddy/Caddyfile <<EOF
# El Taller: la página de este negocio. La escribe la línea de instalación (vuelve a correrla para cambiarla).
{
	admin off
}
(pagina) {
	@oculto path /.git /.git/* /.env*
	respond @oculto 404
	header Cache-Control "no-cache"
	encode zstd gzip
	file_server
}
${doms#, } {
	root * /srv/sitio/vivo
	import pagina
}
${bdoms#, } {
	root * /srv/sitio/borrador
	header X-Robots-Tag "noindex, nofollow"
	import pagina
}
EOF
  local url="$pref${TALLER_DOMINIO:-$dom}"; url="${url%% *}"
  como python3 "$base/.servidor/taller.py" sitio /srv/sitio "$url" >/dev/null

  # Que arranque solo (y se levante si se cae): systemd
  if [ "${TALLER_SIN_ARRANQUE:-0}" = 1 ] || [ ! -d /run/systemd/system ]; then
    (caddy run --config /etc/caddy/Caddyfile >/var/log/caddy-eltaller.log 2>&1 &)
    (como nohup python3 "$base/.servidor/taller.py" >"$priv/servidor.log" 2>&1 &)
  else
    cat >/etc/systemd/system/eltaller.service <<EOF
[Unit]
Description=El Taller (Rubén)
After=network-online.target
Wants=network-online.target

[Service]
User=$u
WorkingDirectory=$h
Environment=HOME=$h
Environment=PATH=$h/.local/bin:/usr/local/bin:/usr/bin:/bin
UMask=0022
ExecStart=/usr/bin/python3 $base/.servidor/taller.py
Restart=always
RestartSec=5

[Install]
WantedBy=multi-user.target
EOF
    systemctl daemon-reload
    systemctl enable caddy eltaller >/dev/null 2>&1
    systemctl restart caddy eltaller
  fi
  printf '  %s✓%s Arranca solo · tu página: %s\n' "$V" "$R" "$url"

  # Su Claude: la cuenta es suya y la escribe él (El Taller nunca ve su sesión)
  if [ "${TALLER_SIN_LOGIN:-0}" != 1 ] && ! como "$h/.local/bin/claude" auth status --json 2>/dev/null | python3 -c 'import json,sys; sys.exit(0 if json.load(sys.stdin).get("loggedIn") else 1)' 2>/dev/null; then
    printf '\n%sAhora entra con TU cuenta de Claude.%s Abre el link que aparece abajo en tu teléfono, entra, copia el código y pégalo aquí.\n\n' "$B" "$R"
    como "$h/.local/bin/claude" auth login </dev/tty || true
  fi

  # Rubén: espera a que este servidor se sume a Rubén (con código o sin él) y lo enciende
  local i estado=""
  for i in $(seq 1 45); do
    estado="$(como python3 "$base/.servidor/taller.py" estado 2>/dev/null || true)"
    paso_ok whatsapp "$estado" && break
    sleep 2
  done
  como python3 "$base/.servidor/taller.py" encender >/dev/null
  avisar servidor >/dev/null
  printf '\n%sListo.%s Tu página: %s · el borrador: %s\n\n' "$B" "$R" "$url" "${url/:\/\//://borrador.}"
  if paso_ok dueno "$estado"; then
    printf 'Escríbele a Rubén en Telegram: https://t.me/elgalponderubenbot\n\n'
  else
    printf 'Último paso: en Telegram abre https://t.me/elgalponderubenbot, toca «Compartir mi número» y mándale este código:\n\n'
    como python3 "$base/.servidor/taller.py" codigo 2>/dev/null | grep -E '^\s+TALLER-' || printf '  (no salió: vuelve a correr la línea en un minuto)\n'
    printf '\n'
  fi
}

main "$@"
