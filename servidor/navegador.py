#!/usr/bin/env python3
"""El Taller · el navegador de Ruben: uno con un perfil propio (sus cookies, su Instagram), nunca el del dueño.

El dueño no tiene que saber que existe (0.15: la mayoría no usa Brave). Ruben usa el que haya en el computador (Chrome,
Brave, Edge o Chromium), sin ventana y con su propio perfil; si no hay ninguno, baja una vez el navegador sin ventana de
Google (Chrome for Testing, ~90 MB) a ~/ElTaller/.navegador/descargado. Nunca se le pide al dueño que abra o instale nada.

El perfil vive en ~/ElTaller/.navegador/<navegador>: fuera de la carpeta del negocio (sus cookies nunca llegan a git) y
dentro de lo que la caja deja leer y escribir. Corre dentro de la caja de Ruben (la de taller.py), así que una página no
llega más lejos que Ruben. Las cookies van con un llavero de mentira (--use-mock-keychain): el perfil nunca toca el
llavero del Mac, donde está la llave del navegador del dueño. Sin --no-sandbox no arranca: la caja del navegador no se
puede abrir dentro de la nuestra (2026-11-28).

Se maneja por su puerto de control (CDP), sin nada que instalar. `--dump-dom` no devuelve nada (ni fuera de la caja):
por eso este programa.

Uso (python3 navegador.py …):
  ir <url>          abre la página (arranca el navegador si no está) y dice su título
  texto             el texto de la página abierta
  foto <archivo>    una captura de la página (png)
  js <expresión>    corre JavaScript en la página y muestra el resultado
  abrir [--ver]     solo arranca el navegador (--ver: con ventana; no con el de Google sin ventana)
  cerrar            cierra el navegador
"""
import base64
import json
import os
import shutil
import signal
import socket
import struct
import subprocess
import sys
import time
import urllib.parse
import urllib.request
import zipfile

AQUI = os.path.dirname(os.path.abspath(__file__))
BASE = os.environ.get("TALLER_HOME") or os.path.dirname(AQUI)
CASA = os.path.join(BASE, ".navegador")
PROPIO = os.path.join(CASA, "descargado")  # el que baja El Taller si el computador no tiene ninguno (su perfil: "propio")
# Cada Rubén del computador navega con su propio perfil (sus sesiones), y dos pueden navegar a la vez: el primero en
# .navegador/<navegador>, los que se agregan después en .navegador/rubenes/<id>/<navegador>
RUBEN = "".join(ch for ch in os.environ.get("TALLER_RUBEN", "").lower() if ch.isalnum())[:12]
PERFILES = os.path.join(CASA, "rubenes", RUBEN) if RUBEN else CASA
_app = lambda n, b: ["/Applications/%s.app/Contents/MacOS/%s" % (n, b), os.path.expanduser("~/Applications/%s.app/Contents/MacOS/%s" % (n, b))]  # noqa: E731
_win = lambda r: [os.path.join(os.environ[v], r) for v in ("PROGRAMFILES", "PROGRAMFILES(X86)", "LOCALAPPDATA") if os.environ.get(v)]  # noqa: E731
NAVEGADORES = [("chrome", _app("Google Chrome", "Google Chrome") + ["/usr/bin/google-chrome", "/usr/bin/google-chrome-stable"]
                + _win(r"Google\Chrome\Application\chrome.exe")),
               ("brave", _app("Brave Browser", "Brave Browser") + ["/usr/bin/brave-browser", "/usr/bin/brave", "/snap/bin/brave"]
                + _win(r"BraveSoftware\Brave-Browser\Application\brave.exe")),
               ("edge", _app("Microsoft Edge", "Microsoft Edge") + ["/usr/bin/microsoft-edge"] + _win(r"Microsoft\Edge\Application\msedge.exe")),
               ("chromium", _app("Chromium", "Chromium") + ["/usr/bin/chromium", "/usr/bin/chromium-browser", "/snap/bin/chromium"])]
CFT = "https://googlechromelabs.github.io/chrome-for-testing/last-known-good-versions-with-downloads.json"


def propio():
    """El binario del navegador que bajó El Taller, o ''."""
    for d, _, archivos in os.walk(PROPIO):
        for b in ("chrome-headless-shell", "chrome-headless-shell.exe"):
            if b in archivos:
                return os.path.join(d, b)
    return ""


def navegador():
    """(nombre del perfil, binario): el del computador con el que Ruben ya tiene perfil (ahí están sus sesiones), otro del
    computador, el que bajó El Taller, o lo baja (una vez)."""
    hay = [(n, next((p for p in rutas if os.path.exists(p)), "")) for n, rutas in NAVEGADORES]
    hay = [(n, p) for n, p in hay if p]
    for n, p in hay:
        if os.path.isdir(os.path.join(PERFILES, n)):
            return n, p
    if hay:
        return hay[0]
    return "propio", propio() or bajar()


def bajar():
    """Chrome for Testing sin ventana (chrome-headless-shell), para este computador, en ~/ElTaller/.navegador/descargado."""
    import platform
    arq = platform.machine()
    plat = {"Darwin": "mac-arm64" if arq == "arm64" else "mac-x64", "Linux": "linux64", "Windows": "win64"}.get(platform.system())
    if not plat:
        raise SystemExit("No tengo navegador para este computador.")
    print("Bajando mi navegador (una sola vez, ~90 MB)…", file=sys.stderr, flush=True)
    with urllib.request.urlopen(CFT, timeout=30) as r:
        url = next(x["url"] for x in json.load(r)["channels"]["Stable"]["downloads"]["chrome-headless-shell"] if x["platform"] == plat)
    os.makedirs(CASA, exist_ok=True)
    zip_ = os.path.join(CASA, "chrome.zip")
    with urllib.request.urlopen(url, timeout=600) as r, open(zip_, "wb") as f:
        shutil.copyfileobj(r, f)
    shutil.rmtree(PROPIO, ignore_errors=True)
    with zipfile.ZipFile(zip_) as z:
        for i in z.infolist():  # zipfile no guarda los permisos: sin esto el binario no se puede ejecutar
            z.extract(i, PROPIO)
            modo = i.external_attr >> 16
            if modo:
                os.chmod(os.path.join(PROPIO, i.filename), modo)
    os.remove(zip_)
    b = propio()
    if not b:
        raise SystemExit("Bajé el navegador pero no lo encuentro adentro.")
    return b


def _puerto(perfil):
    try:
        with open(os.path.join(perfil, "DevToolsActivePort")) as f:
            p = int(f.readline().strip())
        urllib.request.urlopen("http://127.0.0.1:%d/json/version" % p, timeout=2).read()
        return p
    except (OSError, ValueError):
        return 0


def puerto():
    """El puerto de control del navegador de Ruben que ya está corriendo, o 0."""
    for nombre in os.listdir(PERFILES) if os.path.isdir(PERFILES) else []:
        p = _puerto(os.path.join(PERFILES, nombre))
        if p:
            return p
    return 0


def abrir(ver=False):
    p = puerto()
    if p:
        return p
    nombre, b = navegador()
    if ver and b.endswith(("chrome-headless-shell", "chrome-headless-shell.exe")):
        raise SystemExit("En este computador mi navegador no tiene ventana.")
    perfil = os.path.join(PERFILES, nombre)
    os.makedirs(perfil, exist_ok=True)
    try:
        os.remove(os.path.join(perfil, "DevToolsActivePort"))
    except OSError:
        pass
    cmd = [b, "--user-data-dir=" + perfil, "--remote-debugging-port=0", "--no-sandbox", "--use-mock-keychain",
           "--no-first-run", "--no-default-browser-check", "--disable-crash-reporter", "--window-size=1280,1600"]
    if not ver:
        cmd.append("--headless=new")
    with open(os.devnull, "wb") as nada:  # (Windows: suelto de Rubén, que el navegador siga vivo entre un comando y otro)
        subprocess.Popen(cmd + ["about:blank"], stdin=subprocess.DEVNULL, stdout=nada, stderr=nada, start_new_session=True,
                         **({"creationflags": 0x00000008 | 0x00000200} if sys.platform == "win32" else {}))
    for _ in range(60):
        time.sleep(0.5)
        p = puerto()
        if p:
            return p
    raise SystemExit("Mi navegador no arrancó (¿quedó uno abierto a medias? ciérralo con «cerrar» y prueba de nuevo).")


def pagina(p):
    with urllib.request.urlopen("http://127.0.0.1:%d/json/list" % p, timeout=5) as r:
        xs = [x for x in json.load(r) if x.get("type") == "page"]
    if xs:
        return xs[0]["webSocketDebuggerUrl"]
    req = urllib.request.Request("http://127.0.0.1:%d/json/new?about:blank" % p, method="PUT")
    with urllib.request.urlopen(req, timeout=5) as r:
        return json.load(r)["webSocketDebuggerUrl"]


class CDP:
    """Un WebSocket mínimo (solo lo que habla el navegador en localhost) para mandarle órdenes a una pestaña."""

    def __init__(self, url):
        u = urllib.parse.urlparse(url)
        self.s = socket.create_connection((u.hostname, u.port), timeout=60)
        clave = base64.b64encode(os.urandom(16)).decode()
        self.s.sendall(("GET %s HTTP/1.1\r\nHost: %s:%d\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n"
                        "Sec-WebSocket-Key: %s\r\nSec-WebSocket-Version: 13\r\n\r\n" % (u.path, u.hostname, u.port, clave)).encode())
        cab = b""
        while b"\r\n\r\n" not in cab:
            trozo = self.s.recv(4096)
            if not trozo:
                raise SystemExit("El navegador cerró la conexión.")
            cab += trozo
        if b" 101 " not in cab.split(b"\r\n", 1)[0]:
            raise SystemExit("El navegador no aceptó la conexión: %s" % cab.split(b"\r\n", 1)[0].decode(errors="replace"))
        self.resto = cab.split(b"\r\n\r\n", 1)[1]
        self.n = 0
        self.eventos = []

    def _leer(self, n):
        while len(self.resto) < n:
            trozo = self.s.recv(1 << 16)
            if not trozo:
                raise SystemExit("El navegador cerró la conexión.")
            self.resto += trozo
        d, self.resto = self.resto[:n], self.resto[n:]
        return d

    def _mensaje(self):
        datos = b""
        while True:
            a, b = self._leer(2)
            largo = b & 0x7F
            if largo == 126:
                largo = struct.unpack(">H", self._leer(2))[0]
            elif largo == 127:
                largo = struct.unpack(">Q", self._leer(8))[0]
            cuerpo = self._leer(largo)
            if a & 0x0F == 8:
                raise SystemExit("El navegador cerró la conexión.")
            if a & 0x0F in (0, 1, 2):
                datos += cuerpo
                if a & 0x80:
                    return json.loads(datos.decode())

    def __call__(self, metodo, **params):
        self.n += 1
        cuerpo = json.dumps({"id": self.n, "method": metodo, "params": params}).encode()
        mascara = os.urandom(4)
        largo = len(cuerpo)
        cab = bytes([0x81]) + (bytes([0x80 | largo]) if largo < 126 else bytes([0x80 | 126]) + struct.pack(">H", largo)
                                if largo < 65536 else bytes([0x80 | 127]) + struct.pack(">Q", largo))
        self.s.sendall(cab + mascara + bytes(x ^ mascara[i % 4] for i, x in enumerate(cuerpo)))
        while True:
            m = self._mensaje()
            if m.get("id") == self.n:
                if "error" in m:
                    raise SystemExit("Navegador: %s" % m["error"].get("message"))
                return m.get("result") or {}
            self.eventos.append(m)

    def esperar(self, evento, segundos):
        fin = time.time() + segundos
        if any(e.get("method") == evento for e in self.eventos):
            return True
        self.s.settimeout(1)
        while time.time() < fin:
            try:
                if self._mensaje().get("method") == evento:
                    return True
            except socket.timeout:
                continue
        return False


def evaluar(t, expr):
    r = t("Runtime.evaluate", expression=expr, returnByValue=True, awaitPromise=True)
    if r.get("exceptionDetails"):
        raise SystemExit("Error en la página: %s" % (r["exceptionDetails"].get("exception") or {}).get("description", ""))
    return (r.get("result") or {}).get("value")


def main(args):
    if not args or args[0] in ("-h", "--help", "ayuda"):
        print(__doc__.split("Uso", 1)[1].split("\n", 1)[1])
        return 0
    orden = args[0]
    if orden == "cerrar":
        p = puerto()
        if p:
            try:
                CDP(json.load(urllib.request.urlopen("http://127.0.0.1:%d/json/version" % p, timeout=5))["webSocketDebuggerUrl"])("Browser.close")
            except SystemExit:
                pass
        print("Navegador cerrado." if p else "El navegador no estaba abierto.")
        return 0
    if orden == "abrir":
        print("Navegador de Ruben abierto (puerto %d, en %s)." % (abrir("--ver" in args), CASA))
        return 0
    t = CDP(pagina(abrir()))
    if orden == "ir" and len(args) > 1:
        t("Page.enable")
        t("Page.navigate", url=args[1])
        cargo = t.esperar("Page.loadEventFired", 45)
        time.sleep(2)  # las páginas que se arman con JavaScript (Instagram) terminan después de cargar
        print("%s\n%s%s" % (evaluar(t, "document.title"), evaluar(t, "location.href"), "" if cargo else "\n(no terminó de cargar en 45 s)"))
    elif orden == "texto":
        print(evaluar(t, "document.body ? document.body.innerText : ''") or "")
    elif orden == "foto" and len(args) > 1:
        r = t("Page.captureScreenshot", format="png")
        with open(args[1], "wb") as f:
            f.write(base64.b64decode(r["data"]))
        print(args[1])
    elif orden == "js" and len(args) > 1:
        v = evaluar(t, args[1])
        print(v if isinstance(v, str) else json.dumps(v, ensure_ascii=False, indent=1))
    else:
        print("No entendí. Prueba: ir <url> · texto · foto <archivo> · js <expresión> · abrir [--ver] · cerrar", file=sys.stderr)
        return 2
    return 0


if __name__ == "__main__":
    signal.signal(signal.SIGINT, signal.SIG_DFL)
    sys.exit(main(sys.argv[1:]))
