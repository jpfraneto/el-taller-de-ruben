r"""El Taller · prueba de Rubén en un Windows de verdad. La corre GitHub Actions (windows-latest) en el repo privado
jpfraneto/ruben-windows-prueba, después de instalar con `irm … | iex`, con el Python que dejó install.ps1:
    <base>\.python\python.exe -X utf8 prueba_windows.py <carpeta .servidor> [--rapida]
Cada chequeo imprime OK o FALLA; sale con 1 si algo esencial falló. No se publica (publicar.sh no la copia)."""
import json
import os
import subprocess
import sys
import tempfile
import threading
import time

SRV = sys.argv[1]
RAPIDA = "--rapida" in sys.argv
sys.path.insert(0, SRV)
import taller  # noqa: E402

fallas = []


def chk(nombre, ok, detalle="", esencial=True):
    print("%s %s %s" % ("OK   " if ok else ("FALLA" if esencial else "ojo  "), nombre, ("· " + str(detalle)[:600]) if detalle else ""), flush=True)
    if not ok and esencial:
        fallas.append(nombre)


chk("WIN", taller.WIN)
chk("utf8", sys.flags.utf8_mode)
print("PRIV", taller.PRIV, "BASE", taller.BASE, "bash", os.environ.get("CLAUDE_CODE_GIT_BASH_PATH"))
chk("git_ok", taller.git_ok() is True)
chk("arranque", taller.chk_arranque()[0], taller.chk_arranque()[1])
chk("computador", True, taller.computador())

bash = os.environ.get("CLAUDE_CODE_GIT_BASH_PATH") or r"C:\Program Files\Git\bin\bash.exe"
chk("bash existe", os.path.exists(bash), bash)

# hooks en el bash de Git, con una carpeta con espacio y ñ
cor = os.path.join(tempfile.gettempdir(), "Año Ñandú prueba", "correo")
os.makedirs(os.path.join(cor, "entrantes"), exist_ok=True)
h = taller.ajustes_guardia(cor)["hooks"]
guard, post = h["PreToolUse"][0]["hooks"][0]["command"], h["PostToolUse"][0]["hooks"][0]["command"]
print("hook guardia:", guard)
r = subprocess.run([bash, "-c", guard], input=json.dumps({"tool_name": "Bash", "tool_input": {"command": "git push origin main"}}),
                   capture_output=True, text=True, encoding="utf-8")
chk("guardia frena git push (bash)", r.returncode == 2 and "sí del dueño" in r.stderr, (r.returncode, r.stderr[-200:], r.stdout[-200:]))
r = subprocess.run([bash, "-c", guard], input=json.dumps({"tool_name": "Bash", "tool_input": {"command": "ls -la"}}),
                   capture_output=True, text=True, encoding="utf-8")
chk("guardia deja ls (bash)", r.returncode == 0, (r.returncode, r.stderr[-200:]))
with open(os.path.join(cor, "entrantes", "000000001.txt"), "w", encoding="utf-8") as f:
    f.write("¿y el ñandú? 🦤")
r = subprocess.run([bash, "-c", post], input="{}", capture_output=True, text=True, encoding="utf-8")
chk("correo hook (bash)", r.returncode == 0 and "ñandú? 🦤" in r.stdout, (r.returncode, r.stdout[-300:], r.stderr[-300:]))
decir = taller.py_cmd(os.path.join(SRV, "correo.py"), "decir", cor) + ' "voy en eso, ¿sigo?"'
r = subprocess.run([bash, "-c", decir], capture_output=True, text=True, encoding="utf-8")
sal = os.path.join(cor, "salida")
dicho = [open(os.path.join(sal, x), encoding="utf-8").read() for x in os.listdir(sal)] if os.path.isdir(sal) else []
chk("correo decir (bash, como Rubén)", r.returncode == 0 and dicho == ["voy en eso, ¿sigo?"], (r.returncode, r.stderr[-300:], dicho))

# el sistema en archivo
p = taller.archivo_sistema("Eres Rubén. Ñ, tildes: á é í ó ú.")
chk("archivo_sistema", open(p, encoding="utf-8").read().endswith("á é í ó ú."), p)

# cortar la IA: un árbol de procesos
pr = subprocess.Popen([sys.executable, "-c", "import subprocess,sys; subprocess.run(['ping','-n','60','127.0.0.1'])"],
                      stdout=subprocess.DEVNULL, start_new_session=True)
time.sleep(2)
taller._proceso.update(p=pr)
t0 = time.time()
cortado = taller.cortar_ia(True)
pr.wait(10)
quedan = subprocess.run(["tasklist", "/FI", "IMAGENAME eq PING.EXE"], capture_output=True, text=True).stdout
chk("cortar_ia mata el árbol", cortado and pr.poll() is not None and "PING.EXE" not in quedan.upper(), "%.1fs" % (time.time() - t0))

# texto de una IA con acentos por subprocess (modo utf8)
r = subprocess.run([sys.executable, "-c", "print('canción ñandú 🦤')"], capture_output=True, text=True)
chk("subprocess utf8", r.stdout.strip() == "canción ñandú 🦤", r.stdout)

# Claude: instalar y correr (sin sesión: tiene que responder que falta entrar, por el camino de stdin + archivo)
try:
    print(taller.instalar_claude())
except Exception as e:  # noqa: BLE001
    print("instalar_claude:", e)
b = taller.claude_bin()
chk("claude instalado", bool(b), b)
if b:
    v = subprocess.run([b, "--version"], capture_output=True, text=True, timeout=60)
    chk("claude --version", v.returncode == 0, v.stdout.strip())
    chk("claude_info", True, taller.claude_info())
    c = taller.cargar()
    neg = os.path.join(taller.BASE, "prueba-neg")
    os.makedirs(neg, exist_ok=True)
    try:
        t = taller.agente_claude(c, {"prompt": "Di hola, con ñ: ñandú", "sistema": "Eres Rubén. " * 3000, "cwd": neg, "herramientas": True,
                                     "dirs": [], "sesion": "", "guardar_sesion": lambda s: None, "correo": cor})
        chk("agente_claude (sin sesión)", True, "respondió: " + t)
    except Exception as e:  # noqa: BLE001
        m = str(e)
        chk("agente_claude llega a Claude (sin sesión → pide entrar)", any(x in m.lower() for x in ("login", "api key", "auth", "log in", "credit")), m)
    # el login desde la hoja: claude auth login sin consola tiene que dejar el link (lo que el panel muestra y abre)
    pl = subprocess.Popen([b, "auth", "login"], stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
    visto, url = [], ""
    def leer():
        global url
        for linea in pl.stdout:
            visto.append(linea.strip())
            if "https://" in linea and not url:
                url = linea.strip()
    th = threading.Thread(target=leer, daemon=True)
    th.start()
    th.join(25)
    taller.matar(pl)
    chk("claude auth login deja el link", bool(url), url[:160] or " | ".join(visto)[-400:])

if not RAPIDA:
    # Codex
    try:
        print(taller.instalar_codex())
    except Exception as e:  # noqa: BLE001
        print("instalar_codex:", e)
    b = taller.codex_bin()
    chk("codex instalado", bool(b) and subprocess.run([b, "--version"], capture_output=True).returncode == 0, b, esencial=False)
    chk("codex_info", True, taller.codex_info(), esencial=False)
    # Grok
    try:
        print(taller.instalar_grok())
    except Exception as e:  # noqa: BLE001
        print("instalar_grok:", e)
    chk("grok instalado", bool(taller.grok_bin()), taller.grok_bin(), esencial=False)
    chk("grok_info", True, taller.grok_info(), esencial=False)

    # El navegador (Edge o Chrome del computador)
    nav = [sys.executable, "-X", "utf8", os.path.join(SRV, "navegador.py")]
    r = subprocess.run(nav + ["ir", "https://example.com"], capture_output=True, text=True, timeout=180)
    chk("navegador ir", "Example Domain" in r.stdout, (r.stdout + r.stderr)[-300:])
    r = subprocess.run(nav + ["texto"], capture_output=True, text=True, timeout=60)
    chk("navegador texto", "documentation" in r.stdout.lower() or "example" in r.stdout.lower(), r.stdout[:200])
    r = subprocess.run(nav + ["cerrar"], capture_output=True, text=True, timeout=60)
    chk("navegador cerrar", r.returncode == 0, r.stdout)

    # El oído: baja whisper + ffmpeg + modelo y transcribe una voz (TTS de Windows, en ogg/opus como Telegram)
    t0 = time.time()
    hilo = threading.Thread(target=taller.preparar_oido, daemon=True)
    hilo.start()
    hilo.join(1500)
    chk("oído descargado", bool(taller.oido()), "%.0fs" % (time.time() - t0))
    if taller.oido():
        wav = os.path.join(tempfile.gettempdir(), "voz.wav")
        ps = ("Add-Type -AssemblyName System.Speech; $s = New-Object System.Speech.Synthesis.SpeechSynthesizer; "
              "$v = $s.GetInstalledVoices() | Where-Object { $_.VoiceInfo.Culture.Name -like 'es*' } | Select-Object -First 1; "
              "if ($v) { $s.SelectVoice($v.VoiceInfo.Name) }; $s.SetOutputToWaveFile('%s'); "
              "$s.Speak('Hola Rubén, cambia el precio del almuerzo a cinco mil pesos'); $s.Dispose()" % wav)
        subprocess.run(["powershell", "-NoProfile", "-Command", ps], capture_output=True)
        ogg = os.path.join(tempfile.gettempdir(), "voz.ogg")
        r = subprocess.run([taller.oido()[1], "-y", "-i", wav, "-c:a", "libopus", ogg], capture_output=True, text=True)
        chk("ffmpeg a opus", r.returncode == 0, r.stderr[-200:], esencial=False)
        t0 = time.time()
        dijo = taller.transcribir(ogg if r.returncode == 0 else wav)
        chk("transcribir", bool(dijo), "%.0fs · %s" % (time.time() - t0, dijo))

print("\nFALLAS:", fallas or "ninguna")
sys.exit(1 if fallas else 0)
