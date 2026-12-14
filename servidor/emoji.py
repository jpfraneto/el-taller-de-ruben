#!/usr/bin/env python3
"""El Taller · el emoji al tiro: apenas le llega un mensaje del dueño, Rubén reacciona con un emoji que tiene que ver con lo
que dijo (JP, 2026-12-13: «sale el emoji apenas se manda el mensaje, esa instantaneidad es clave»; es lo que hace sentir
que Rubén está ahí, vivo).

Lo elige un modelo chico y abierto que corre en este computador (llama.cpp, gratis, sin internet ni cuentas), con el modelo
cargado en memoria todo el rato: elige en ~0,15 s. Con 12 GB o más de memoria, Qwen3-4B-Instruct-2507 (2,5 GB, el que le
achunta: 🔥 a «Brutal», 😴 a «estoy cansado», 💡 a «¿y si hacemos un podcast?»); con menos, Qwen2.5-0.5B (0,5 GB, más
al lote). La primera vez lo baja todo a ~/ElTaller/.emoji (cada archivo con su sha256 fijo: si no calza, no se usa).
Mientras no esté listo, o si algo falla, el emoji es fijo (👀): la reacción sale igual, nunca espera al modelo.

Solo elige de una lista corta (una gramática): nunca sale texto ni un emoji raro. Lo que escribe el dueño se queda aquí.

Uso (python3 emoji.py …):
  preparar          baja llama.cpp y el modelo si faltan
  elegir <texto>…   el emoji para cada mensaje (arranca el modelo y lo para al final)
"""
import hashlib
import json
import os
import platform
import shutil
import socket
import subprocess
import sys
import tarfile
import threading
import time
import urllib.request
import zipfile

AQUI = os.path.dirname(os.path.abspath(__file__))
BASE = os.environ.get("TALLER_HOME") or os.path.dirname(AQUI)
CASA = os.path.join(BASE, ".emoji")
LLAMA = os.path.join(CASA, "llama")
CORRIENDO = os.path.join(CASA, "corriendo.json")  # {puerto, pid}: los Rubén del computador comparten un solo modelo en memoria
WIN = sys.platform == "win32"

# llama.cpp b13171 (2026-12-11), lo que publica ggml-org en GitHub, con su sha256
BUILD = "b13171"
LLAMA_URL = "https://github.com/ggml-org/llama.cpp/releases/download/%s/llama-%s-bin-%%s" % (BUILD, BUILD)
LLAMAS = {("Darwin", "arm64"): ("macos-arm64.tar.gz", "2aabc6be47f7287c30c734c6af2118a765b8e1db17bde84af3a34c134561d84b"),
          ("Darwin", "x86_64"): ("macos-x64.tar.gz", "bae9cd399cb4d676a85c736edbc7c0ef4e186a5be615efd0b8d17bdaaff04b86"),
          ("Windows", "AMD64"): ("win-cpu-x64.zip", "5d91f747a77f5418ba825ec7f6b7a51c31fdbada720a51ad6ba3c3982525fbef")}
MODELOS = {  # (archivo, url, sha256, bytes)
    "grande": ("qwen3-4b-instruct-2507-q4_k_m.gguf",
               "https://huggingface.co/unsloth/Qwen3-4B-Instruct-2507-GGUF/resolve/main/Qwen3-4B-Instruct-2507-Q4_K_M.gguf",
               "3605803b982cb64aead44f6c1b2ae36e3acdb41d8e46c8a94c6533bc4c67e597", 2497281120),
    "chico": ("qwen2.5-0.5b-instruct-q4_k_m.gguf",
              "https://huggingface.co/Qwen/Qwen2.5-0.5B-Instruct-GGUF/resolve/main/qwen2.5-0.5b-instruct-q4_k_m.gguf",
              "74a4da8c9fdbcd15bd1f6d01d621410d31c6fc00986f5eb687824e7b93d7a9db", 491400032),
}

EMOJIS = ["👍", "❤️", "😂", "🔥", "🙌", "👀", "🤔", "😮", "🙏", "💪", "🎉", "✅", "👌", "😅", "🥲", "😍", "🤝", "🚀", "💡",
          "🎬", "📸", "🎧", "☕", "😴", "🤯", "👏", "🫡", "😬", "⏳", "💸"]
GRAMATICA = "root ::= " + " | ".join('"%s"' % e for e in EMOJIS)
INSTRUCCION = (
    "Eres Rubén, el junior de un negocio en Chile. Te llega un mensaje del dueño por WhatsApp. Reacciona con UN emoji que "
    "muestre que entendiste lo que dijo y el ánimo con que lo dijo. Responde solo el emoji. No uses 👍 si hay algo mejor: "
    "busca el emoji que diga algo de ESE mensaje. Ejemplos:\n«quedó increíble» → 🔥\n«estoy reventado» → 😴\n"
    "«jaja no puede ser» → 😂\n«¿y si hacemos un podcast?» → 💡\n«no anda la página» → 😬\n«te mando un audio» → 🎧\n"
    "«hagamos un video» → 🎬\n«gracias» → 🙏\n«dale, hazlo» → 🫡\n«ok» → 👍")

_lock = threading.Lock()
_proc = None
_puerto = 0
_bajando = threading.Event()


def _memoria_gb():
    try:
        if sys.platform == "darwin":
            return int(subprocess.run(["sysctl", "-n", "hw.memsize"], capture_output=True, text=True, timeout=5).stdout) / 2**30
        if WIN:
            import ctypes

            class M(ctypes.Structure):
                _fields_ = [("l", ctypes.c_ulong), ("c", ctypes.c_ulong), ("total", ctypes.c_ulonglong)] + [
                    (n, ctypes.c_ulonglong) for n in ("a", "b", "d", "e", "f", "g")]
            m = M(l=ctypes.sizeof(M))
            ctypes.windll.kernel32.GlobalMemoryStatusEx(ctypes.byref(m))
            return m.total / 2**30
        return os.sysconf("SC_PAGE_SIZE") * os.sysconf("SC_PHYS_PAGES") / 2**30
    except Exception:  # noqa: BLE001
        return 0


def modelo():
    """(archivo, url, sha256, bytes) del modelo que le toca a este computador."""
    return MODELOS["grande" if _memoria_gb() >= 12 else "chico"]


def binario():
    nombre = "llama-server.exe" if WIN else "llama-server"
    for raiz, _, archivos in os.walk(LLAMA):
        if nombre in archivos:
            return os.path.join(raiz, nombre)
    return ""


def listo():
    m = modelo()
    return bool(binario()) and os.path.exists(os.path.join(CASA, m[0]))


def _bajar(url, destino, sha, aviso=None):
    tmp = destino + ".bajando"
    h = hashlib.sha256()
    with urllib.request.urlopen(url, timeout=60) as r, open(tmp, "wb") as f:
        while True:
            b = r.read(1 << 20)
            if not b:
                break
            h.update(b)
            f.write(b)
    if h.hexdigest() != sha:
        os.remove(tmp)
        raise RuntimeError("lo que bajé de %s no es lo que esperaba (sha256 distinto): no lo uso" % url.split("/")[2])
    os.replace(tmp, destino)


def preparar(aviso=None):
    """Baja llama.cpp y el modelo si faltan (una sola vez, ~2,5 GB con el grande). Devuelve True si quedó listo."""
    if listo():
        return True
    lla = LLAMAS.get((platform.system(), platform.machine()))
    if not lla:
        return False  # (este computador se queda con el emoji fijo)
    if _bajando.is_set():
        return False
    _bajando.set()
    try:
        os.makedirs(CASA, exist_ok=True)
        if not binario():
            paquete = os.path.join(CASA, lla[0])
            _bajar(LLAMA_URL % lla[0], paquete, lla[1])
            shutil.rmtree(LLAMA, ignore_errors=True)
            if paquete.endswith(".zip"):
                with zipfile.ZipFile(paquete) as z:
                    z.extractall(LLAMA)
            else:
                with tarfile.open(paquete) as t:
                    t.extractall(LLAMA, filter="data")
            os.remove(paquete)
        m = modelo()
        if not os.path.exists(os.path.join(CASA, m[0])):
            if aviso:
                aviso("Bajando el modelo para el emoji al tiro (una sola vez, %.1f GB)" % (m[3] / 1e9))
            _bajar(m[1], os.path.join(CASA, m[0]), m[2])
        return listo()
    finally:
        _bajando.clear()


def _libre():
    s = socket.socket()
    s.bind(("127.0.0.1", 0))
    p = s.getsockname()[1]
    s.close()
    return p


def _vivo():
    global _puerto
    if not _puerto or (_proc and _proc.poll() is not None):
        try:  # ¿lo arrancó otro Rubén de este computador?
            with open(CORRIENDO) as f:
                _puerto = int(json.load(f)["puerto"])
        except (OSError, ValueError, KeyError):
            return False
    try:
        with urllib.request.urlopen("http://127.0.0.1:%d/health" % _puerto, timeout=1) as r:
            return r.status == 200
    except OSError:
        return False


def arrancar(espera=60):
    """El modelo en memoria (llama-server, solo en 127.0.0.1). Si ya está corriendo, no hace nada."""
    global _proc, _puerto
    with _lock:
        if _vivo():
            return True
        if not listo():
            return False
        if _proc and _proc.poll() is None:
            _proc.kill()
        _puerto = _libre()
        b = binario()
        if not WIN:
            os.chmod(b, 0o755)
        _proc = subprocess.Popen([b, "-m", os.path.join(CASA, modelo()[0]), "--host", "127.0.0.1", "--port", str(_puerto),
                                  "-c", "2048", "-ngl", "99", "--log-disable"], cwd=os.path.dirname(b),
                                 stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, stdin=subprocess.DEVNULL)
        hasta = time.time() + espera
        while time.time() < hasta:
            if _vivo():
                break
            if _proc.poll() is not None:
                return False
            time.sleep(0.3)
        else:
            return False
        with open(CORRIENDO, "w") as f:
            json.dump({"puerto": _puerto, "pid": _proc.pid}, f)
    elegir("hola", timeout=10)  # la instrucción queda en caché: desde ahora cada emoji es solo el mensaje (~0,15 s)
    return True


def elegir(texto, timeout=0.8):
    """El emoji para un mensaje del dueño, o "" si el modelo no está listo o tarda más que timeout (nunca espera más)."""
    if not texto or not texto.strip() or not _vivo():
        return ""
    body = {"messages": [{"role": "system", "content": INSTRUCCION}, {"role": "user", "content": texto[:600]}],
            "max_tokens": 4, "temperature": 0, "grammar": GRAMATICA, "cache_prompt": True}
    req = urllib.request.Request("http://127.0.0.1:%d/v1/chat/completions" % _puerto, json.dumps(body).encode(),
                                 {"content-type": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            e = json.load(r)["choices"][0]["message"]["content"].strip()
        return e if e in EMOJIS else ""
    except (OSError, ValueError, KeyError, IndexError):
        return ""


def parar():
    if _proc and _proc.poll() is None:
        _proc.terminate()
        try:
            _proc.wait(5)
        except subprocess.TimeoutExpired:
            _proc.kill()


if __name__ == "__main__":
    if len(sys.argv) >= 2 and sys.argv[1] == "preparar":
        print("listo" if preparar(print) else "no se pudo (este computador se queda con el emoji fijo)")
    elif len(sys.argv) >= 3 and sys.argv[1] == "elegir":
        if not arrancar():
            raise SystemExit("El modelo no está listo: corre «preparar» primero.")
        for x in sys.argv[2:]:
            t = time.time()
            print(elegir(x, timeout=5) or "👀", "%d ms" % ((time.time() - t) * 1000), x)
        parar()
    else:
        print(__doc__)
