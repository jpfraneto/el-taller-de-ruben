#!/usr/bin/env python3
"""Paso 2: el modelo 3D en una GPU de Runpod (Hunyuan3D-2.1, código abierto).

    python3 titere/generar/nube.py subir              # crea el Pod (A40 48 GB, ~0.59 USD/h) y espera el SSH
    python3 titere/generar/nube.py instalar           # instala Hunyuan3D-2.1 y baja los pesos (~20-30 min)
    python3 titere/generar/nube.py generar ruben [frente|taza|…] [--semilla N …]  # imagen → personajes/ruben/modelo/
    python3 titere/generar/nube.py fondo ruben        # fondo x4 + mapa de profundidad
    python3 titere/generar/nube.py estado             # qué Pod hay y cuánto saldo queda
    python3 titere/generar/nube.py bajar              # borra el Pod: deja de cobrar

La llave va en ~/.config/eltaller/runpod.env (RUNPOD_API_KEY). El Pod se apaga solo a las 3 horas
por si alguien se olvida de bajarlo. El id del Pod activo queda en titere/.nube.json.
"""
import json, os, subprocess, sys, time, urllib.request, urllib.error
from pathlib import Path

TITERE = Path(__file__).resolve().parent.parent
ESTADO = TITERE / ".nube.json"
REMOTO = Path(__file__).resolve().parent / "remoto"
LLAVE_SSH = Path.home() / ".ssh" / "runpod_titere"
API = "https://api.runpod.io"

GPU = os.environ.get("TITERE_GPU", "NVIDIA A40")
IMAGEN = "runpod/pytorch:1.0.2-cu1281-torch280-ubuntu2404"
HORAS_MAX = 3
# Lo que corre el propio Pod para detenerse (runpodctl no acepta la llave del Pod; la API v2 sí)
DETENER = ("source /etc/rp_environment; curl -s -X POST -H \"Authorization: Bearer $RUNPOD_API_KEY\" "
           "-H content-type:application/json -d {\\\"action\\\":\\\"stop\\\"} "
           "https://api.runpod.io/v2/pods/$RUNPOD_POD_ID/action")


def llave_api():
    for linea in (Path.home() / ".config/eltaller/runpod.env").read_text().splitlines():
        if linea.startswith("RUNPOD_API_KEY="):
            return linea.split("=", 1)[1].strip()
    sys.exit("Falta RUNPOD_API_KEY en ~/.config/eltaller/runpod.env")


def api(metodo, ruta, cuerpo=None):
    req = urllib.request.Request(API + ruta, method=metodo,
                                 data=json.dumps(cuerpo).encode() if cuerpo is not None else None,
                                 headers={"Authorization": f"Bearer {llave_api()}", "Content-Type": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=60) as r:
            texto = r.read().decode()
            return json.loads(texto) if texto else {}
    except urllib.error.HTTPError as e:
        sys.exit(f"Runpod respondió {e.code} a {metodo} {ruta}: {e.read().decode()[:500]}")


def pod_id():
    if not ESTADO.exists():
        sys.exit("No hay Pod activo: corre primero «subir».")
    return json.loads(ESTADO.read_text())["id"]


def destino_ssh():
    pod = api("GET", f"/v2/pods/{pod_id()}")
    d = (pod.get("ssh") or {}).get("direct")
    if not d:
        return None
    return d.get("username") or "root", d["host"], str(d["port"])


def ssh_base():
    usuario, host, puerto = destino_ssh()
    return ["-i", str(LLAVE_SSH), "-o", "StrictHostKeyChecking=no", "-o", "UserKnownHostsFile=/dev/null",
            "-o", "LogLevel=ERROR", "-o", "ServerAliveInterval=30"], usuario, host, puerto


def ssh(comando, revisar=True):
    op, u, h, p = ssh_base()
    return subprocess.run(["ssh", *op, "-p", p, f"{u}@{h}", comando], check=revisar)


def copiar(origen, destino, bajando=False):
    op, u, h, p = ssh_base()
    remoto = lambda r: f"{u}@{h}:{r}"
    args = [remoto(origen), str(destino)] if bajando else [*map(str, origen), remoto(destino)]
    subprocess.run(["scp", *op, "-r", "-P", p, *args], check=True)


def seguir(registro, fin):
    """Muestra el registro remoto hasta que aparece la palabra `fin` (o un error)."""
    ssh(f"tail -n +1 -f {registro} | sed '/^{fin}$/q; /Traceback\\|^ERROR\\|exit 1/q'", revisar=False)


def subir():
    if ESTADO.exists():
        sys.exit(f"Ya hay un Pod activo ({pod_id()}). «bajar» primero o úsalo.")
    if not LLAVE_SSH.exists():
        subprocess.run(["ssh-keygen", "-q", "-t", "ed25519", "-N", "", "-C", "titere-runpod", "-f", str(LLAVE_SSH)], check=True)
    pub = LLAVE_SSH.with_suffix(".pub").read_text().strip()
    pod = api("POST", "/v2/pods", {
        "name": "titere-hunyuan3d",
        "image": IMAGEN,
        "gpu": {"id": GPU, "count": 1},
        "cloud": "SECURE",
        "disk": 120,
        "ports": ["22/tcp"],
        "startSsh": True,
        "env": {"PUBLIC_KEY": pub},
    })
    pid = pod.get("id") or pod.get("podId")
    if not pid:
        sys.exit(f"Runpod no devolvió un Pod: {json.dumps(pod)[:500]}")
    ESTADO.write_text(json.dumps({"id": pid, "creado": time.time(), "gpu": GPU}))
    print(f"Pod {pid} creado ({GPU}). Esperando el SSH…", flush=True)
    for _ in range(90):
        if destino_ssh() and subprocess.run(["ssh", *ssh_base()[0], "-o", "ConnectTimeout=8", "-p", ssh_base()[3],
                                              f"{ssh_base()[1]}@{ssh_base()[2]}", "true"]).returncode == 0:
            break
        time.sleep(10)
    else:
        sys.exit("El SSH no respondió en 15 minutos. Revisa el Pod en la consola; «bajar» lo borra.")
    # Seguro: si nadie lo baja, el Pod se detiene solo (deja de cobrar la GPU)
    # (el SSH no hereda las variables del contenedor: RUNPOD_POD_ID y la llave del Pod están en /etc/rp_environment)
    ssh(f"nohup bash -c 'sleep {HORAS_MAX * 3600}; {DETENER}' >/dev/null 2>&1 &")
    print(f"Listo. Se detiene solo en {HORAS_MAX} h.")


def instalar():
    ssh("mkdir -p /workspace/remoto")
    copiar(list(REMOTO.iterdir()), "/workspace/remoto/")
    ssh("nohup bash /workspace/remoto/instalar.sh > /workspace/instalar.log 2>&1 &")
    seguir("/workspace/instalar.log", "INSTALADO")


def correr(script, imagen, destino, extra=()):
    """Sube `imagen`, corre remoto/<script> con ella en el Pod y baja la carpeta de salida a `destino`."""
    remota = f"/workspace/salidas/{destino.parent.parent.name}-{destino.name}"
    ssh(f"mkdir -p {remota}")
    copiar([imagen], f"{remota}/entrada.png")
    copiar([REMOTO / script], f"/workspace/remoto/{script}")
    ssh(f"cd /workspace/hy && nohup .venv/bin/python /workspace/remoto/{script} {remota}/entrada.png {remota} "
        f"{' '.join(extra)} > {remota}/registro.log 2>&1 &")
    seguir(f"{remota}/registro.log", "GENERADO")
    destino.parent.mkdir(parents=True, exist_ok=True)
    copiar(remota, destino, bajando=True)
    print(f"Bajado a {destino}")


def generar(slug, pieza="frente", extra=()):
    """El personaje (pieza «frente», desde pose-a/) o un objeto del set (desde escena/<pieza>.png)."""
    base = TITERE / "personajes" / slug
    imagen = base / "pose-a" / "frente.png" if pieza == "frente" else base / "escena" / f"{pieza}.png"
    nombre = "personaje" if pieza == "frente" else pieza
    correr("generar.py", imagen, base / "modelo" / f"{nombre}-{time.strftime('%Y%m%d-%H%M%S')}", extra)


def fondo(slug):
    base = TITERE / "personajes" / slug
    correr("fondo.py", base / "escena" / "fondo.png", base / "modelo" / f"fondo-{time.strftime('%Y%m%d-%H%M%S')}")


def estado():
    saldo = api("GET", "/v2/billing/balance")
    print(f"Saldo Runpod: {saldo.get('balanceAmount', 0):.2f} USD")
    if ESTADO.exists():
        e = json.loads(ESTADO.read_text())
        pod = api("GET", f"/v2/pods/{e['id']}")
        horas = (time.time() - e["creado"]) / 3600
        print(f"Pod {e['id']} ({e['gpu']}): {pod.get('status') or pod.get('desiredStatus')}, {horas:.1f} h desde que se creó")
    else:
        print("No hay Pod activo.")


def bajar():
    pid = pod_id()
    api("DELETE", f"/v2/pods/{pid}")
    ESTADO.unlink()
    print(f"Pod {pid} borrado.")


if __name__ == "__main__":
    orden, resto = (sys.argv[1], sys.argv[2:]) if len(sys.argv) > 1 else ("estado", [])
    if orden == "generar":
        slug = resto[0] if resto else "ruben"
        pieza = resto[1] if len(resto) > 1 and not resto[1].startswith("--") else "frente"
        generar(slug, pieza, [a for a in resto[1:] if a != pieza])
    elif orden == "fondo":
        fondo(resto[0] if resto else "ruben")
    else:
        {"subir": subir, "instalar": instalar, "estado": estado, "bajar": bajar}[orden]()
