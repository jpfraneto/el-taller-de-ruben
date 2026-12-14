"""Higgsfield MCP para El Taller. El servidor guarda OAuth fuera del negocio."""
import base64
import hashlib
import json
import os
import re
import secrets
import tempfile
import time
import urllib.error
import urllib.parse
import urllib.request
import webbrowser
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path

MCP = "https://mcp.higgsfield.ai/mcp"
AUTH = "https://higgsfield.ai/_clerk/oauth/"
SCOPE = "openid email offline_access"


def guardar(ruta, dato):
    ruta = Path(ruta)
    ruta.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile("w", dir=ruta.parent, delete=False, encoding="utf8") as f:
        json.dump(dato, f)
    os.replace(f.name, ruta)


class SinRedireccion(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None


def post(url, datos, headers=None, form=False):
    cuerpo = urllib.parse.urlencode(datos) if form else json.dumps(datos)
    cab = {"User-Agent": "ElTallerDeRuben/1.0 (MCP client)", "Content-Type": "application/x-www-form-urlencoded" if form else "application/json"}
    req = urllib.request.Request(url, cuerpo.encode(), {**cab, **(headers or {})})
    with urllib.request.build_opener(SinRedireccion()).open(req, timeout=90) as res:
        if res.headers.get_content_type() == "text/event-stream":
            for line in res:
                if line.startswith(b"data:"):
                    data = json.loads(line[5:])
                    if "id" in data:
                        return data, res.headers
            raise ValueError("MCP no devolvió un resultado")
        return json.loads(res.read() or b"{}"), res.headers


def token(ruta, cliente, datos):
    t, _ = post(AUTH + "token", dict(datos, client_id=cliente), form=True)
    guardar(ruta, dict(client_id=cliente, access_token=t["access_token"],
                       refresh_token=t.get("refresh_token") or datos.get("refresh_token"),
                       vence=time.time() + t.get("expires_in", 3600)))
    return t["access_token"]


def conectar(ruta):
    estado, verificador = secrets.token_urlsafe(32), secrets.token_urlsafe(56)
    challenge = base64.urlsafe_b64encode(hashlib.sha256(verificador.encode()).digest()).decode().rstrip("=")
    class Vuelta(BaseHTTPRequestHandler):
        def log_message(self, *args):
            pass

        def do_GET(self):
            url = urllib.parse.urlsplit(self.path)
            q = urllib.parse.parse_qs(url.query)
            if url.path != "/callback" or q.get("state") != [estado]:
                self.send_error(400)
                return
            self.server.codigo = q.get("code", [""])[0]
            self.send_response(200)
            self.send_header("Content-Type", "text/plain; charset=utf-8")
            self.end_headers()
            self.wfile.write("Puedes volver a Rubén.".encode())
    with HTTPServer(("127.0.0.1", 0), Vuelta) as server:
        redirect = "http://127.0.0.1:%d/callback" % server.server_port
        datos, _ = post(AUTH + "register", dict(client_name="El Taller de Rubén",
                        redirect_uris=[redirect], grant_types=["authorization_code", "refresh_token"],
                        response_types=["code"], scope=SCOPE, token_endpoint_auth_method="none"))
        cliente = datos["client_id"]
        url = AUTH + "authorize?" + urllib.parse.urlencode(dict(client_id=cliente, state=estado,
            code_challenge=challenge, code_challenge_method="S256", scope=SCOPE, response_type="code",
            redirect_uri=redirect))
        print("Autoriza a Rubén en el navegador.", flush=True)
        if not webbrowser.open(url):
            raise ValueError("No pude abrir el navegador")
        server.timeout = 2
        fin = time.time() + 900
        while time.time() < fin and not hasattr(server, "codigo"):
            server.handle_request()
        if not getattr(server, "codigo", ""):
            raise ValueError("Autorización cancelada o vencida")
        token(ruta, cliente, dict(code=server.codigo, code_verifier=verificador,
                                 grant_type="authorization_code", redirect_uri=redirect))


class Higgsfield:
    def __init__(self, priv):
        self.ruta = Path(priv) / "higgsfield.json"
        self.cab = {"Accept": "application/json, text/event-stream"}
        self.i = 0

    def iniciar(self):
        t = json.loads(self.ruta.read_text(encoding="utf8"))
        llave = t["access_token"]
        if t["vence"] < time.time() + 90:
            if not t.get("refresh_token"):
                raise ValueError("Vuelve a conectar Higgsfield")
            llave = token(self.ruta, t["client_id"], dict(grant_type="refresh_token", refresh_token=t["refresh_token"]))
        self.cab["Authorization"] = "Bearer " + llave
        r = self.rpc("initialize", dict(protocolVersion="2025-06-18", capabilities={},
                     clientInfo=dict(name="el-taller-de-ruben", version="1.0")))
        self.cab["MCP-Protocol-Version"] = r["protocolVersion"]
        self.rpc("notifications/initialized", {}, aviso=True)

    def rpc(self, metodo, params, aviso=False):
        self.i += 1
        msg = dict(jsonrpc="2.0", method=metodo, params=params)
        if not aviso:
            msg["id"] = self.i
        res, h = post(MCP, msg, self.cab)
        if h.get("Mcp-Session-Id"):
            self.cab["Mcp-Session-Id"] = h["Mcp-Session-Id"]
        if not aviso:
            if "error" in res or res.get("id") != self.i:
                raise ValueError("Error en " + metodo)
            return res["result"]

    def herramientas(self):
        self.iniciar()
        params = {}
        while True:
            pagina = self.rpc("tools/list", params)
            yield from pagina["tools"]
            if not pagina.get("nextCursor"):
                return
            params = {"cursor": pagina["nextCursor"]}

    def llamar(self, nombre, argumentos):
        self.iniciar()
        return self.rpc("tools/call", dict(name=nombre, arguments=argumentos))

    def datos(self, nombre, **argumentos):
        r = self.llamar(nombre, argumentos)
        if r.get("isError") or not r.get("structuredContent"):
            raise ValueError("Higgsfield no pudo completar " + nombre)
        return r["structuredContent"]

    def saldo(self):
        return self.datos("balance")["credits"]

    def cotizar(self, prompt, segundos, chat, musica=False):
        limite = 60 if musica else 15
        if not 4 <= segundos <= limite or not 1 <= len(prompt) <= 1800:
            return "Necesito una descripción de hasta 1800 caracteres y entre 4 y %d segundos." % limite
        if musica:
            tipo = "audio"
            params = dict(model="elevenlabs_music_v2_5", prompt=prompt, duration=segundos, force_instrumental=True)
        else:
            tipo = "video"
            params = dict(model="auto", prompt=prompt, aspect_ratio="9:16", resolution="720p",
                          duration=segundos, generate_audio=True)
        q = self.datos("estimate_" + tipo + "_cost", params=params)
        costo = q["cost"]["credits_exact"]
        codigo = secrets.token_hex(4)
        guardar(self.pedido(codigo), dict(chat=chat, vence=time.time() + 600,
                ref=q["quote_ref"], costo=costo, tipo=tipo, estado="cotizado"))
        return ("Higgsfield · %s de %d s · %s créditos\n%s\n\n"
                "Para gastar esos créditos, responde GENERAR %s en los próximos 10 minutos."
                % ("música instrumental" if musica else "video vertical con sonido", segundos, costo, prompt, codigo))

    def pedido(self, codigo):
        if not re.fullmatch("[a-f0-9]{8}", codigo):
            raise ValueError("Código inválido")
        return self.ruta.parent / "higgsfield" / (codigo + ".json")

    def orden(self, codigo, chat):
        j = json.loads(self.pedido(codigo).read_text(encoding="utf8"))
        if j["chat"] != chat:
            raise ValueError("Este pedido pertenece a otro chat")
        return j

    def generar(self, codigo, chat):
        j = self.orden(codigo, chat)
        if j["estado"] != "cotizado" or time.time() >= j["vence"]:
            return "Ese código ya se usó o venció. Para revisar un pedido escribe HIGGSFIELD ESTADO " + codigo
        # No repetir un envío de pago aunque se pierda la respuesta de la red.
        ruta = self.pedido(codigo)
        try:
            with ruta.with_suffix(".usado").open("x"):
                pass
        except FileExistsError:
            return "Ya recibí esa confirmación. Revisa el pedido con HIGGSFIELD ESTADO " + codigo
        j["estado"] = "enviando"
        guardar(ruta, j)
        datos = self.datos("generate_" + j["tipo"], params={"ref": j["ref"]})
        j.update(estado="enviado", id=datos["results"][0]["id"])
        guardar(ruta, j)
        return None

    def resultado(self, codigo, chat, negocio, esperar=False):
        j = self.orden(codigo, chat)
        if "id" not in j:
            if j["estado"] == "cotizado":
                return "Aún no me has confirmado ese pedido."
            return "No tengo el recibo. Revisa tus generaciones en Higgsfield antes de pedir otra."
        fin = time.monotonic() + (240 if esperar else 0)
        while True:
            estado = self.datos("job_status", jobId=j["id"], sync=esperar)
            g = estado["generation"]
            if g["id"] != j["id"]:
                raise ValueError("El resultado no corresponde al pedido")
            if g["status"] == "completed":
                ruta = descargar(g["results"]["rawUrl"], negocio, codigo, j["tipo"])
                return "Listo. Guardé la toma en %s.\n>> ARCHIVO: %s" % (ruta, ruta)
            if g["status"] not in ("pending", "processing", "in_progress", "submitted", "queued", "running"):
                return "Higgsfield no terminó la toma. No repetí el cobro."
            pausa = max(2, estado.get("poll_after_seconds", 5))
            if time.monotonic() + pausa >= fin:
                return "Sigue en proceso. Para que te la mande escribe HIGGSFIELD ESTADO " + codigo
            time.sleep(pausa)


def descargar(url, negocio, codigo, tipo):
    raiz = Path(negocio).resolve(strict=True)
    d = (raiz / "negocio" / "material" / "higgsfield").resolve()
    if raiz not in d.parents or not re.fullmatch("[a-f0-9]{8}", codigo):
        raise ValueError("Ruta inválida")
    d.mkdir(parents=True, exist_ok=True)
    dest = d / (codigo + (".mp3" if tipo == "audio" else ".mp4"))
    partes = urllib.parse.urlsplit(url)
    if partes.scheme != "https" or not (partes.hostname or "").endswith((".cloudfront.net", ".higgsfield.ai")):
        raise ValueError("Enlace de video desconocido")
    local = None
    try:
        opener = urllib.request.build_opener(SinRedireccion())
        with opener.open(url, timeout=90) as r, tempfile.NamedTemporaryFile(dir=d, delete=False) as f:
            local = Path(f.name)
            while True:
                datos = r.read(1024 * 1024)
                if not datos:
                    break
                if not f.tell() and tipo == "audio" and not (datos.startswith(b"ID3") or datos[0] == 255):
                    raise ValueError("No recibí un MP3")
                if not f.tell() and tipo == "video" and datos[4:8] != b"ftyp":
                    raise ValueError("No recibí un MP4")
                if f.tell() + len(datos) > (200 << 20):
                    raise ValueError("El video supera los 200 MB")
                f.write(datos)
            if not f.tell() or (r.headers.get("Content-Length") and f.tell() != int(r.headers["Content-Length"])):
                raise ValueError("Descarga incompleta")
        local.replace(dest)
    finally:
        if local:
            local.unlink(missing_ok=True)
    return dest.relative_to(raiz).as_posix()


def privado(m):
    return (m.get("rol") == "dueno" and not m.get("sistema") and m["canal"] in ("whatsapp", "telegram", "app")
            and not (m["canal"] == "telegram" and str(m["a"]).startswith("-")))


def chat_id(m):
    return [m["canal"], str(m["a"])]


MARCA = re.compile(r"^>> HIGGSFIELD (?:MUSICA )?(\d{1,2}): (.+)$", re.M)
CONECTAR = "Conecta Higgsfield en tu computador con taller higgsfield conectar."
ERROR = "No pude contactar a Higgsfield. Revisa tu conexión y la sesión con taller higgsfield saldo."


def propuesta(priv, m, texto):
    marca = MARCA.search(texto)
    if not marca:
        return texto
    previo = MARCA.sub("", texto).strip()
    if not privado(m):
        return previo
    h = Higgsfield(priv)
    try:
        detalle = (h.cotizar(marca[2].strip(), int(marca[1]), chat_id(m), marca[0].startswith(">> HIGGSFIELD MUSICA ")) if h.ruta.exists() else CONECTAR)
    except (OSError, ValueError, KeyError, TypeError):
        detalle = ERROR
    return (previo + "\n\n" + detalle).strip()


def comando(priv, negocio, m, avisar):
    if not privado(m) or len(m["partes"]) != 1 or m["partes"][0].get("media"):
        return None
    texto = m["partes"][0]["texto"].strip()
    match = re.fullmatch(r"(generar|higgsfield estado) ([a-f0-9]{8})", texto, re.I)
    directo = re.fullmatch(r"higgsfield (?:video|m[uú]sica) (\d{1,2}) (.+)", texto, re.I)
    if not match and not directo and texto.lower() != "higgsfield saldo":
        return None
    h = Higgsfield(priv)
    if not h.ruta.exists():
        return CONECTAR
    chat = chat_id(m)
    try:
        if directo:
            return h.cotizar(directo[2], int(directo[1]), chat, texto.split()[1].lower() != "video")
        if not match:
            return "Te quedan %s créditos en Higgsfield." % h.saldo()
        codigo = match[2].lower()
        generar = match[1].lower() == "generar"
        if generar:
            aviso = h.generar(codigo, chat)
            if aviso:
                return aviso
            avisar("Ya pedí la toma. Si se corta, escribe HIGGSFIELD ESTADO " + codigo)
        return h.resultado(codigo, chat, negocio, generar)
    except (OSError, ValueError, KeyError, TypeError, IndexError):
        if match:
            return ("No pude verificar el pedido. Para revisarlo sin generar otro, escribe HIGGSFIELD ESTADO "
                    + match[2] + " en el chat original. También puedes verlo en Higgsfield.")
        return ERROR


def cli(priv, args):
    h = Higgsfield(priv)
    try:
        if args == ["conectar"]:
            conectar(h.ruta)
        elif args == ["desconectar"]:
            h.ruta.unlink(missing_ok=True)
            print("Sesión local eliminada. Para revocar el acceso, entra a Higgsfield.")
            return 0
        elif args not in ([], ["saldo"]):
            print("taller higgsfield conectar | saldo | desconectar")
            return 2
        if not h.ruta.exists():
            print(CONECTAR)
            return 1
        print("Higgsfield conectado · %s créditos" % h.saldo())
        return 0
    except (OSError, ValueError, KeyError, TypeError):
        print("No pude verificar Higgsfield. Prueba de nuevo con taller higgsfield conectar.")
        return 1


def guia(priv):
    if not Higgsfield(priv).ruta.exists():
        return "\nSi el dueño te pide Higgsfield, dile cómo conectarlo. " + CONECTAR + "\n"
    return """
## Higgsfield · solo en el chat privado del dueño
Si te pide generar una toma original de video con Higgsfield, dirige la escena y termina con una sola línea
>> HIGGSFIELD 5: descripción de la escena, cámara, movimiento y sonido
Cambia el 5 por la duración en segundos (4 a 15). Vertical 9:16, 720p.
Para música instrumental original (4 a 60 segundos) usa en su lugar
>> HIGGSFIELD MUSICA 20: ritmo, instrumentos y momentos del reel
Solo texto, sin adjuntos, sin datos
privados ni enlaces. La descripción va a Higgsfield para cotizar. El Taller pone el precio y el código para
autorizar esa toma. No uses CONFIRMAR, no inventes el costo y no digas que ya la generaste. El dueño consulta
su saldo con HIGGSFIELD SALDO. La toma terminada queda en negocio/material/higgsfield para editarla con el
resto del reel. Publicar necesita el sí del dueño aparte. Para editar un video que ya tiene, usa los medios
locales salvo que te pida generar algo nuevo. No uses esta herramienta en grupos.
"""
