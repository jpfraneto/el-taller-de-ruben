"""El Taller · el Telegram de Rubén: el bot propio del dueño.

El dueño lo crea en @BotFather (la primera misión) y pega el token en el panel; el token vive en la config privada,
nunca en el negocio. Este computador le pregunta a Telegram (getUpdates, sin webhook): no hace falta nada público en el
computador ni nada de El Taller en el medio. Quién manda lo decide taller.py: el que abrió el enlace con el código de
pareo (t.me/<bot>?start=<código>) queda como dueño; a los demás el bot no les hace caso.

Python puro, sin dependencias. No sabe del negocio ni de la IA: llamar, recibir y mandar.
"""
import http.client
import json
import mimetypes
import os
import re
import urllib.error
import urllib.request
import uuid

MAX_TEXTO = 4000  # Telegram corta en 4096


def configurar():
    """TALLER_TG_API: otro servidor de la API de bots. TALLER_TG_LOCAL=1: es uno propio en modo --local (telegram-bot-api
    en el mismo computador): los archivos se leen del disco y pueden pesar hasta 2 GB, para los videos largos."""
    global API, LOCAL, ARCHIVO_MAX, BAJAR_MAX
    API = (os.environ.get("TALLER_TG_API") or "https://api.telegram.org").rstrip("/")
    LOCAL = os.environ.get("TALLER_TG_LOCAL") == "1"
    ARCHIVO_MAX = (2000 if LOCAL else 50) << 20  # lo que deja subir la API de bots
    BAJAR_MAX = (2000 if LOCAL else 20) << 20


configurar()
TOKEN = re.compile(r"^\d{5,15}:[A-Za-z0-9_-]{30,50}$")


class Error(Exception):
    pass


def _pedir(req, timeout):
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            j = json.loads(r.read() or b"{}")
    except urllib.error.HTTPError as e:
        try:
            j = json.loads(e.read() or b"{}")
        except ValueError:
            j = {"description": "HTTP %s" % e.code}
    except (urllib.error.URLError, OSError, ValueError, http.client.HTTPException) as e:  # (una respuesta cortada a la mitad
        raise Error("sin conexión con Telegram (%s)" % (str(e) or type(e).__name__)) from None  # es HTTPException, no OSError)
    if not j.get("ok"):
        raise Error(j.get("description") or "Telegram no aceptó el pedido")
    return j.get("result")


def llamar(token, metodo, datos=None, timeout=40):
    req = urllib.request.Request("%s/bot%s/%s" % (API, token, metodo), data=json.dumps(datos or {}).encode(),
                                 headers={"Content-Type": "application/json"})
    return _pedir(req, timeout)


def yo(token):
    """El bot de ese token ({id, username, first_name}), o Error con lo que el dueño tiene que corregir."""
    token = (token or "").strip()
    if not TOKEN.match(token):
        raise Error("eso no parece un token: es una línea como 1234567890:AAE…, la que te dio @BotFather")
    try:
        return llamar(token, "getMe", timeout=20)
    except Error as e:
        if "Unauthorized" in str(e) or "Not Found" in str(e):
            raise Error("Telegram no reconoce ese token: cópialo de nuevo desde @BotFather, entero") from None
        raise


def novedades(token, offset, espera=25):
    """Los mensajes nuevos desde offset (espera hasta `espera` segundos si no hay nada)."""
    return llamar(token, "getUpdates", {"offset": offset, "timeout": espera, "allowed_updates": ["message", "managed_bot"]},
                  timeout=espera + 15) or []


# ── otro Rubén: el dueño crea un bot nuevo desde el chat de este (Telegram «managed bots», Bot API 9.6) ──
def preparar(token, comandos):
    """Que este bot pueda crear otros (can_manage_bots: sin pasar por BotFather), que en un grupo lea todo (solo cuenta lo
    de sus dueños; sin esto ve solo los comandos) y su menú de comandos (sin comandos, se borra el que tenía)."""
    llamar(token, "setMySettings", {"can_manage_bots": True, "can_read_all_group_messages": True}, timeout=15)
    if comandos:
        llamar(token, "setMyCommands", {"commands": [{"command": k, "description": v} for k, v in comandos]}, timeout=15)
    else:
        llamar(token, "deleteMyCommands", {}, timeout=15)


def pedir_bot(token, chat, texto, etiqueta, nombre, usuario, enlace=""):
    """Un botón grande abajo del chat: al tocarlo, Telegram le muestra al dueño el bot nuevo con su nombre y su @ ya
    escritos; confirma y nace (manejado por este bot, que recibe su token). En un grupo ese botón no existe: va el
    mismo pedido como link (enlace, t.me/newbot/…) en un botón del mensaje."""
    marcado = ({"inline_keyboard": [[{"text": etiqueta, "url": enlace}]]} if enlace else
               {"keyboard": [[{"text": etiqueta, "request_managed_bot": {"request_id": 1, "suggested_name": nombre,
                                                                         "suggested_username": usuario}}]],
                "resize_keyboard": True, "one_time_keyboard": True})
    llamar(token, "sendMessage", {"chat_id": chat, "text": negritas(texto), "parse_mode": "HTML", "reply_markup": marcado})


def bot_nuevo(u):
    """Un update que avisa que el dueño creó un bot manejado por este → {de, id, username, nombre}; si no, None.
    Llega dos veces (el update managed_bot y el mensaje managed_bot_created): quien lo use, que lo cuente una."""
    x = u.get("managed_bot")
    if x:
        de, b = x.get("user") or {}, x.get("bot") or {}
    else:
        m = u.get("message") or {}
        de, b = m.get("from") or {}, (m.get("managed_bot_created") or {}).get("bot") or {}
    if not b.get("id"):
        return None
    return {"de": str(de.get("id", "")), "id": int(b["id"]), "username": b.get("username", ""), "nombre": b.get("first_name", "")}


def token_de(token, bot_id):
    return llamar(token, "getManagedBotToken", {"user_id": int(bot_id)}, timeout=20)


# lo que manda el dueño → lo que entiende taller.py: el mismo [audio]/[foto]/… que WhatsApp
def mensaje(u):
    """Un update → {de, chat, privado, grupo, titulo, mid, id, texto, media, ts, nombre, start, nuevos, responde_a} o None
    si no es un mensaje. nuevos: los ids que entraron al grupo; responde_a: el id de quien escribió el mensaje que responde."""
    m = u.get("message")
    if not m or m.get("managed_bot_created"):  # (el aviso de un bot nuevo no es un mensaje: lo ve bot_nuevo)
        return None
    de, chat = m.get("from") or {}, m.get("chat") or {}
    texto, media = m.get("text") or "", None
    for campo, tipo, mime in (("voice", "audio", "audio/ogg"), ("audio", "audio", "audio/mpeg"), ("video", "video", "video/mp4"),
                              ("video_note", "video", "video/mp4"), ("document", "document", ""), ("sticker", "sticker", "image/webp")):
        x = m.get(campo)
        if x:
            media = {"id": x["file_id"], "tipo": tipo, "mime": x.get("mime_type") or mime, "nombre": x.get("file_name") or ""}
            break
    if m.get("photo"):
        media = {"id": m["photo"][-1]["file_id"], "tipo": "image", "mime": "image/jpeg", "nombre": ""}
    if media:
        nombre = {"audio": "audio", "image": "foto", "video": "video", "document": "documento", "sticker": "sticker"}[media["tipo"]]
        texto = ("[%s] %s" % (nombre, m.get("caption") or "")).strip()
    start = None
    s = re.match(r"^/start(?:@\w+)?(?:\s+(\S+))?\s*$", texto)
    if s:
        start = s.group(1) or ""
    return {"de": str(de.get("id", "")), "chat": str(chat.get("id", "")), "privado": chat.get("type") == "private",
            "grupo": chat.get("type") in ("group", "supergroup"), "titulo": chat.get("title") or "",
            "id": m.get("message_id"), "mid": "tg:%s:%s" % (chat.get("id"), m.get("message_id")), "texto": texto,
            "media": media, "ts": float(m.get("date") or 0) or None, "nombre": de.get("first_name") or "", "start": start,
            "nuevos": [str(x.get("id")) for x in m.get("new_chat_members") or []],
            "responde_a": str(((m.get("reply_to_message") or {}).get("from") or {}).get("id", "")),
            "responde_texto": ((m.get("reply_to_message") or {}).get("text") or (m.get("reply_to_message") or {}).get("caption") or "")[:500]}


def partir(texto, n=MAX_TEXTO):
    texto, out = texto.strip(), []
    while len(texto) > n:
        corte = max(texto.rfind("\n\n", 0, n), texto.rfind("\n", 0, n), texto.rfind(". ", 0, n))
        corte = corte + 1 if corte > n // 3 else n
        out.append(texto[:corte].strip())
        texto = texto[corte:].strip()
    return out + ([texto] if texto else [])


def negritas(texto):
    """Lo que la IA escribe como *esto* o **esto** → negrita de Telegram (HTML). Lo demás, tal cual."""
    t = texto.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")
    t = re.sub(r"\*\*(?=\S)(.+?)(?<=\S)\*\*", r"<b>\1</b>", t)
    return re.sub(r"(?<![\w*])\*(?=\S)([^*\n]+?)(?<=\S)\*(?![\w*])", r"<b>\1</b>", t)


def enviar(token, chat, texto, sin_teclado=False, cita=None):
    """sin_teclado: saca el botón grande de abajo (el de crear otro Rubén), si quedó. cita: el mensaje que responde
    (en un grupo, para que se vea a cuál)."""
    extra = {"reply_markup": {"remove_keyboard": True}} if sin_teclado else {}
    if cita:
        extra["reply_parameters"] = {"message_id": int(cita), "allow_sending_without_reply": True}
    for parte in partir(texto):
        try:
            llamar(token, "sendMessage", dict({"chat_id": chat, "text": negritas(parte), "parse_mode": "HTML",
                                               "link_preview_options": {"is_disabled": True}}, **extra))
        except Error as e:
            if "parse" not in str(e).lower():
                raise
            llamar(token, "sendMessage", dict({"chat_id": chat, "text": parte, "link_preview_options": {"is_disabled": True}}, **extra))


def reaccion(token, chat, message_id, emoji):
    """👀 apenas llega un mensaje, 👍 al responder; None la saca (no era para él). Si falla, no importa."""
    try:
        llamar(token, "setMessageReaction", {"chat_id": chat, "message_id": int(message_id),
                                             "reaction": [{"type": "emoji", "emoji": emoji}] if emoji else []}, timeout=10)
    except (Error, ValueError, TypeError):
        pass


def escribiendo(token, chat):
    try:
        llamar(token, "sendChatAction", {"chat_id": chat, "action": "typing"}, timeout=10)
    except Error:
        pass


def url_archivo(token, file_id):
    """Dónde bajar un archivo que mandó el dueño (el link lleva el token: nunca se anota). Con un servidor --local, la
    ruta en el disco (empieza con /): el archivo ya está en este computador."""
    f = llamar(token, "getFile", {"file_id": file_id}, timeout=600 if LOCAL else 30)
    if not f.get("file_path"):
        raise Error("Telegram no deja bajar archivos de más de 20 MB por aquí")
    if LOCAL and os.path.isabs(f["file_path"]):
        return f["file_path"], int(f.get("file_size") or 0)
    return "%s/file/bot%s/%s" % (API, token, f["file_path"]), int(f.get("file_size") or 0)


def mandar_archivo(token, chat, ruta, mime=""):
    """Un archivo del negocio al chat: foto, video, nota de voz (.ogg), audio o documento."""
    mime = mime or mimetypes.guess_type(ruta)[0] or "application/octet-stream"
    if os.path.getsize(ruta) > ARCHIVO_MAX:
        raise Error("pesa más de %d MB" % (ARCHIVO_MAX >> 20))
    ext = os.path.splitext(ruta)[1].lower()
    metodo, campo = (("sendVoice", "voice") if ext in (".ogg", ".oga", ".opus") else
                     ("sendPhoto", "photo") if ext in (".jpg", ".jpeg", ".png", ".webp") and os.path.getsize(ruta) < 10 << 20 else
                     ("sendVideo", "video") if ext in (".mp4", ".mov") else
                     ("sendAudio", "audio") if mime.startswith("audio/") else ("sendDocument", "document"))
    if LOCAL:  # el servidor --local lo lee del disco (un video de 1 GB no pasa por la memoria)
        return llamar(token, metodo, {"chat_id": chat, campo: "file://" + os.path.abspath(ruta)}, timeout=900)
    borde = uuid.uuid4().hex.encode()
    nombre = re.sub(r'["\r\n\\]', "", os.path.basename(ruta)).encode()
    with open(ruta, "rb") as f:
        datos = f.read()
    cuerpo = b"--%s\r\nContent-Disposition: form-data; name=\"chat_id\"\r\n\r\n%s\r\n" % (borde, str(chat).encode())
    cuerpo += (b"--%s\r\nContent-Disposition: form-data; name=\"%s\"; filename=\"%s\"\r\nContent-Type: %s\r\n\r\n"
               % (borde, campo.encode(), nombre, mime.encode())) + datos + b"\r\n--%s--\r\n" % borde
    req = urllib.request.Request("%s/bot%s/%s" % (API, token, metodo), data=cuerpo,
                                 headers={"Content-Type": "multipart/form-data; boundary=" + borde.decode()})
    _pedir(req, 180)
