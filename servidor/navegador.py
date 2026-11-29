#!/usr/bin/env python3
"""El Taller · el navegador de Ruben: Brave con un perfil propio (sus cookies, su Instagram), nunca el del dueño.

El perfil vive en ~/ElTaller/.navegador/brave: fuera de la carpeta del negocio (sus cookies nunca llegan a git) y dentro
de lo que la caja deja leer y escribir. Brave corre dentro de la caja de Ruben (la de taller.py), así que una página no
llega más lejos que Ruben. Las cookies van con un llavero de mentira (--use-mock-keychain): el perfil nunca toca el
llavero del Mac, donde está la llave del Brave del dueño. Sin --no-sandbox no arranca: la caja de Brave no se puede
abrir dentro de la nuestra (2026-11-28).

Se maneja por su puerto de control (CDP), sin nada que instalar. `--dump-dom` de Brave no devuelve nada (ni fuera de la
caja): por eso este programa.

Uso (python3 navegador.py …):
  ir <url>          abre la página (arranca Brave si no está) y dice su título
  texto             el texto de la página abierta
  foto <archivo>    una captura de la página (png)
  js <expresión>    corre JavaScript en la página y muestra el resultado
  abrir [--ver]     solo arranca Brave (--ver: con ventana, para que el dueño entre a una cuenta con sus manos)
  cerrar            cierra Brave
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

AQUI = os.path.dirname(os.path.abspath(__file__))
BASE = os.environ.get("TALLER_HOME") or os.path.dirname(AQUI)
PERFIL = os.path.join(BASE, ".navegador", "brave")
BRAVE = ["/Applications/Brave Browser.app/Contents/MacOS/Brave Browser",
         os.path.expanduser("~/Applications/Brave Browser.app/Contents/MacOS/Brave Browser"),
         "/usr/bin/brave-browser", "/usr/bin/brave", "/snap/bin/brave"]


def brave():
    for p in BRAVE:
        if os.path.exists(p):
            return p
    return shutil.which("brave-browser") or shutil.which("brave") or ""


def puerto():
    """El puerto de control del Brave de Ruben que ya está corriendo, o 0."""
    try:
        with open(os.path.join(PERFIL, "DevToolsActivePort")) as f:
            p = int(f.readline().strip())
        urllib.request.urlopen("http://127.0.0.1:%d/json/version" % p, timeout=2).read()
        return p
    except (OSError, ValueError):
        return 0


def abrir(ver=False):
    p = puerto()
    if p:
        return p
    b = brave()
    if not b:
        raise SystemExit("Brave no está instalado en este computador.")
    os.makedirs(PERFIL, exist_ok=True)
    try:
        os.remove(os.path.join(PERFIL, "DevToolsActivePort"))
    except OSError:
        pass
    cmd = [b, "--user-data-dir=" + PERFIL, "--remote-debugging-port=0", "--no-sandbox", "--use-mock-keychain",
           "--no-first-run", "--no-default-browser-check", "--disable-crash-reporter", "--window-size=1280,1600"]
    if not ver:
        cmd.append("--headless=new")
    with open(os.devnull, "wb") as nada:
        subprocess.Popen(cmd + ["about:blank"], stdin=subprocess.DEVNULL, stdout=nada, stderr=nada, start_new_session=True)
    for _ in range(60):
        time.sleep(0.5)
        p = puerto()
        if p:
            return p
    raise SystemExit("Brave no arrancó (¿lo tiene abierto el dueño con otra ventana? ciérralo con «cerrar»).")


def pagina(p):
    with urllib.request.urlopen("http://127.0.0.1:%d/json/list" % p, timeout=5) as r:
        xs = [x for x in json.load(r) if x.get("type") == "page"]
    if xs:
        return xs[0]["webSocketDebuggerUrl"]
    req = urllib.request.Request("http://127.0.0.1:%d/json/new?about:blank" % p, method="PUT")
    with urllib.request.urlopen(req, timeout=5) as r:
        return json.load(r)["webSocketDebuggerUrl"]


class CDP:
    """Un WebSocket mínimo (solo lo que habla Brave en localhost) para mandarle órdenes a una pestaña."""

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
                raise SystemExit("Brave cerró la conexión.")
            cab += trozo
        if b" 101 " not in cab.split(b"\r\n", 1)[0]:
            raise SystemExit("Brave no aceptó la conexión: %s" % cab.split(b"\r\n", 1)[0].decode(errors="replace"))
        self.resto = cab.split(b"\r\n\r\n", 1)[1]
        self.n = 0
        self.eventos = []

    def _leer(self, n):
        while len(self.resto) < n:
            trozo = self.s.recv(1 << 16)
            if not trozo:
                raise SystemExit("Brave cerró la conexión.")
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
                raise SystemExit("Brave cerró la conexión.")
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
                    raise SystemExit("Brave: %s" % m["error"].get("message"))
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
        print("Brave cerrado." if p else "Brave no estaba abierto.")
        return 0
    if orden == "abrir":
        print("Brave de Ruben abierto (puerto %d, perfil %s)." % (abrir("--ver" in args), PERFIL))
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
