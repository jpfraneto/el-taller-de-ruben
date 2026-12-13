"""El reel de prueba (2026-12-13): un video del negocio → un reel vertical con subtítulos de su marca y una portada.
Lo usa el Rubén de las pruebas (prueba.md), dentro de su caja: ffmpeg y whisper-cli de Homebrew, numpy y PIL de
~/ElTaller/.reels/.venv, el modelo de ~/ElTaller/.reels/models. Rápido a propósito (un par de minutos): los subtítulos son
imágenes que ffmpeg pone encima, no cuadro por cuadro en Python.

  python reel_prueba.py oir <video> --out <carpeta>
      palabras.json (lo que dice, palabra por palabra) y en pantalla las frases con sus segundos, para elegir tramos.
  python reel_prueba.py armar <video> --out <carpeta> [--tramos 0-12.5,20-48] [--titulo "…"] [--marca @usuario]
      [--colores "#8E1B3A,#FBF6EE"] [--fuente serif|sans] [--arreglos arreglos.json] [--portada-t 3.2] [--portada-texto "…"]
      reel.mp4 (menos de 16 MB: WhatsApp lo muestra como video), portada.jpg y subtitulos.txt (lo que quedó escrito).
      arreglos.json: [["lo que whisper oyó", "lo que dijo"], …], palabra por palabra.
"""
import argparse, json, os, re, shutil, subprocess, sys, tempfile, unicodedata, wave
import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont

W, H, FPS = 1080, 1920, 30
CASA = os.path.expanduser("~")
REELS = os.path.join(CASA, "ElTaller", ".reels")
MODELO = next((p for p in (os.path.join(REELS, "models", "ggml-large-v3-turbo.bin"),
                           os.path.join(CASA, "models", "whisper", "ggml-large-v3-turbo.bin")) if os.path.exists(p)), "")
FUENTES = {
    "sans": [os.path.join(REELS, "fuentes", "Inter-ExtraBold.otf"), "/System/Library/Fonts/Supplemental/Arial Bold.ttf"],
    "serif": ["/System/Library/Fonts/Supplemental/Bodoni 72.ttc", "/System/Library/Fonts/Supplemental/Georgia Bold.ttf"],
    "texto": [os.path.join(REELS, "fuentes", "Inter-Bold.otf"), "/System/Library/Fonts/Supplemental/Arial Bold.ttf"],
}
PAUSA = 0.55        # un silencio más largo que esto se corta (más corto queda: lo espontáneo no se corta tanto)
ANTES, DESPUES = 0.10, 0.20


def fuente(tipo, tam):
    for p in FUENTES[tipo]:
        if os.path.exists(p):
            return ImageFont.truetype(p, tam, index=2 if p.endswith("Bodoni 72.ttc") else 0)  # Bodoni 72: la Bold
    return ImageFont.load_default(tam)


def hexa(s, a=255):
    s = s.strip().lstrip("#")
    return tuple(int(s[i:i + 2], 16) for i in (0, 2, 4)) + (a,)


def norm(s):
    s = unicodedata.normalize("NFD", s.lower())
    return re.sub(r"[^a-z0-9ñ ]", "", "".join(c for c in s if unicodedata.category(c) != "Mn")).strip()


def correr(cmd):
    r = subprocess.run(cmd, capture_output=True, text=True)
    if r.returncode:
        sys.exit("falló %s: %s" % (cmd[0], r.stderr[-800:]))
    return r.stdout


def duracion(video):
    return float(correr(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", video]).strip())


def voz(video, tmp):
    wav = os.path.join(tmp, "voz.wav")
    correr(["ffmpeg", "-y", "-v", "error", "-i", video, "-vn", "-ac", "1", "-ar", "16000", wav])
    return wav


def habla(wav, a=0.0, b=None):
    """Dónde se habla: [(desde, hasta)] por el volumen (whisper pega las palabras y no deja ver los silencios).
    Lo de reelkit (Energy.speech_runs), con los silencios cortos adentro."""
    with wave.open(wav) as w:
        sr = w.getframerate()
        x = np.frombuffer(w.readframes(w.getnframes()), np.int16).astype(np.float32) / 32768
    hop = sr // 100
    n = len(x) // hop
    db = 20 * np.log10(np.sqrt((x[: n * hop].reshape(n, hop) ** 2).mean(1) + 1e-10))
    i0, i1 = int(a * 100), min(n, int((b if b is not None else n / 100) * 100))
    d = db[i0:i1]
    if len(d) < 10:
        return [(a, b if b is not None else n / 100)]
    piso, fuerte = np.percentile(d, 12), np.percentile(d, 92)
    sp = d > piso + 0.33 * (fuerte - piso)
    runs, ini = [], None
    for j, v in enumerate(sp):
        if v and ini is None:
            ini = j
        if not v and ini is not None:
            runs.append([ini, j]); ini = None
    if ini is not None:
        runs.append([ini, len(sp)])
    junto = []
    for r in runs:
        if junto and r[0] - junto[-1][1] < PAUSA * 100:
            junto[-1][1] = r[1]
        else:
            junto.append(r)
    return [((i0 + p) / 100, (i0 + q) / 100) for p, q in junto if q - p >= 8]


def oir(video, tmp):
    """Palabra por palabra: [{t, a, b}] (segundos)."""
    if not MODELO:
        sys.exit("falta el modelo de whisper (~/ElTaller/.reels/models)")
    wav, base = voz(video, tmp), os.path.join(tmp, "voz")
    correr(["whisper-cli", "-m", MODELO, "-l", "es", "-ml", "1", "-sow", "-dtw", "large.v3.turbo", "-oj", "-np", "-of", base, "-f", wav])
    out = []
    for seg in json.load(open(base + ".json", encoding="utf-8", errors="replace"))["transcription"]:
        t = seg["text"].strip()
        if not t or t.startswith("["):
            continue
        a, b = seg["offsets"]["from"] / 1000, seg["offsets"]["to"] / 1000
        if not norm(t) and out:  # un signo suelto va con la palabra de antes
            out[-1]["t"] += t
            continue
        out.append({"t": t, "a": round(a, 2), "b": round(b, 2)})
    return out


def frases(palabras, runs):
    """Lo que dice, de pausa en pausa (las del volumen), para leer y elegir tramos."""
    out = []
    for a, b in runs:
        ws = [w for w in palabras if a - 0.15 <= (w["a"] + min(w["b"], w["a"] + 0.6)) / 2 <= b + 0.15]
        out.append((a, b, " ".join(w["t"] for w in ws)))
    return out


def arreglar(palabras, arreglos):
    """[["la madre", "la Mae"], …]: cada vez que aparece lo primero (sin importar mayúsculas ni signos), queda lo segundo,
    con los mismos segundos repartidos."""
    for malo, bueno in arreglos:
        m, b = norm(malo).split(), bueno.split()
        i = 0
        while m and i <= len(palabras) - len(m):
            if [norm(x["t"]) for x in palabras[i:i + len(m)]] == m:
                a, z = palabras[i]["a"], palabras[i + len(m) - 1]["b"]
                paso = (z - a) / len(b)
                palabras[i:i + len(m)] = [{"t": t, "a": round(a + k * paso, 2), "b": round(a + (k + 1) * paso, 2)} for k, t in enumerate(b)]
                i += len(b)
            else:
                i += 1
    return palabras


def cortes(wav, tramos):
    """Los pedazos que quedan: dentro de cada tramo, lo que se habla, sin los silencios largos. Cuadro a cuadro."""
    out = []
    for ta, tb in tramos:
        for a, b in habla(wav, ta, tb):
            out.append([max(ta, a - ANTES), min(tb, b + DESPUES)])
    junto = []
    for a, b in out:  # lo que se topa, junto
        if junto and a <= junto[-1][1] + 0.05:
            junto[-1][1] = max(junto[-1][1], b)
        elif b - a > 0.15:
            junto.append([a, b])
    return [[a, a + max(3, round((b - a) * FPS)) / FPS] for a, b in junto]  # cuadros enteros: el audio no se corre


def cortar(video, pedazos, salida):
    """Los pedazos pegados, en vertical 1080×1920: si viene horizontal, encima de una copia borrosa de sí mismo."""
    f, n = [], len(pedazos)
    for i, (a, b) in enumerate(pedazos):
        f.append("[0:v]trim=%.3f:%.3f,setpts=PTS-STARTPTS[v%d];[0:a]atrim=%.3f:%.3f,asetpts=PTS-STARTPTS,"
                 "afade=t=in:d=0.02,afade=t=out:st=%.3f:d=0.03[a%d]" % (a, b, i, a, b, max(0, b - a - 0.03), i))
    f.append("".join("[v%d][a%d]" % (i, i) for i in range(n)) + "concat=n=%d:v=1:a=1[vc][ac]" % n)
    f.append("[vc]fps=%d,split[x][y];[x]scale=%d:%d:force_original_aspect_ratio=increase,crop=%d:%d,boxblur=30:2,eq=brightness=-0.08[fondo];"
             "[y]scale=%d:%d:force_original_aspect_ratio=decrease[frente];[fondo][frente]overlay=(W-w)/2:(H-h)/2,setsar=1[vo]"
             % (FPS, W, H, W, H, W, H))
    correr(["ffmpeg", "-y", "-v", "error", "-i", video, "-filter_complex", ";".join(f), "-map", "[vo]", "-map", "[ac]",
            "-c:v", "libx264", "-preset", "veryfast", "-crf", "17", "-c:a", "aac", "-b:a", "192k", salida])


def grupos(palabras):
    """Los subtítulos: de a pocas palabras (hasta ~20 letras), cada uno hasta que empieza el siguiente."""
    out, cur = [], []
    for i, w in enumerate(palabras):
        cur.append(w)
        largo = len(" ".join(x["t"] for x in cur))
        sig = palabras[i + 1] if i + 1 < len(palabras) else None
        if not sig or largo >= 16 or len(cur) >= 4 or w["t"][-1:] in ".?!," or sig["a"] - w["b"] > 0.4 \
                or largo + 1 + len(sig["t"]) > 22 or (sig["t"][:1].isupper() and largo >= 8):  # whisper empieza cada frase con mayúscula
            out.append({"t": " ".join(x["t"] for x in cur), "a": cur[0]["a"], "b": cur[-1]["b"]})
            cur = []
    for i, g in enumerate(out):
        g["hasta"] = min(out[i + 1]["a"], g["b"] + 0.6) if i + 1 < len(out) else g["b"] + 0.6
    return out


def caja_texto(lineas, f, color, fondo, padx=34, pady=20, radio=26, sombra=True):
    d0 = ImageDraw.Draw(Image.new("RGBA", (1, 1)))
    alto_l = f.getbbox("ÁgjpqÑ")[3] - f.getbbox("ÁgjpqÑ")[1]
    anchos = [d0.textlength(l, font=f) for l in lineas]
    w, h = int(max(anchos)) + 2 * padx, len(lineas) * int(alto_l * 1.22) + 2 * pady
    m = 30
    img = Image.new("RGBA", (w + 2 * m, h + 2 * m), (0, 0, 0, 0))
    if sombra:
        s = Image.new("RGBA", img.size, (0, 0, 0, 0))
        ImageDraw.Draw(s).rounded_rectangle((m, m + 8, m + w, m + h + 8), radio, fill=(0, 0, 0, 110))
        img.alpha_composite(s.filter(ImageFilter.GaussianBlur(12)))
    d = ImageDraw.Draw(img)
    d.rounded_rectangle((m, m, m + w, m + h), radio, fill=fondo)
    y = m + pady - f.getbbox("ÁgjpqÑ")[1]
    for l, an in zip(lineas, anchos):
        d.text((m + (w - an) / 2, y), l, font=f, fill=color)
        y += int(alto_l * 1.22)
    return img


def partir(texto, f, ancho):
    d0, out, cur = ImageDraw.Draw(Image.new("RGBA", (1, 1))), [], ""
    for p in texto.split():
        prueba = (cur + " " + p).strip()
        if cur and d0.textlength(prueba, font=f) > ancho:
            out.append(cur)
            cur = p
        else:
            cur = prueba
    return out + ([cur] if cur else [])


def armar(a):
    os.makedirs(a.out, exist_ok=True)
    tmp = tempfile.mkdtemp(prefix="reel-", dir=a.out)
    try:
        _armar(a, tmp)
    finally:  # lo de paso no queda, salga bien o mal
        shutil.rmtree(tmp, ignore_errors=True)


def _armar(a, tmp):
    acento, claro = [hexa(x) for x in (a.colores.split(",") + ["#FBF6EE"])[:2]]
    tramos = [tuple(float(x) for x in t.split("-")) for t in a.tramos.split(",")] if a.tramos else [(0, duracion(a.video))]
    pedazos = cortes(voz(a.video, tmp), tramos)
    corte = os.path.join(tmp, "corte.mp4")
    cortar(a.video, pedazos, corte)
    largo = duracion(corte)
    # los subtítulos salen de lo que quedó (no del original: en los cortes se corren y se pierden palabras)
    dichas = oir(corte, tmp)
    if a.arreglos:
        dichas = arreglar(dichas, json.load(open(a.arreglos, encoding="utf-8")))
    subs = grupos(dichas)
    capas = []  # (png, desde, hasta, x, y)
    fs = fuente("texto", 66)
    for i, g in enumerate(subs):
        img = caja_texto(partir(g["t"], fs, W - 220), fs, claro, acento[:3] + (235,), radio=24)
        p = os.path.join(tmp, "s%03d.png" % i)
        img.save(p)
        capas.append((p, g["a"], min(g["hasta"], largo), "(W-w)/2", "%d-h/2" % int(H * 0.72)))
    if a.titulo:
        ft = fuente(a.fuente, 84 if a.fuente == "serif" else 74)
        img = caja_texto(partir(a.titulo, ft, W - 240), ft, acento, claro[:3] + (245,), padx=44, pady=28, radio=30)
        p = os.path.join(tmp, "titulo.png")
        img.save(p)
        capas.append((p, 0.15, min(3.2, largo), "(W-w)/2", "%d" % int(H * 0.13)))
    if a.marca:
        fm = fuente("texto", 54)
        img = caja_texto([a.marca], fm, claro, acento[:3] + (245,), padx=36, pady=18, radio=40)
        p = os.path.join(tmp, "marca.png")
        img.save(p)
        capas.append((p, max(0, largo - 2.6), largo, "(W-w)/2", "%d" % int(H * 0.13)))
    entradas, f, ant = ["-i", corte], [], "[0:v]"
    for i, (p, d, h, x, y) in enumerate(capas):
        entradas += ["-i", p]
        f.append("%s[%d:v]overlay=x=%s:y=%s:enable='between(t,%.2f,%.2f)'[c%d]" % (ant, i + 1, x, y, d, h, i))
        ant = "[c%d]" % i
    f.append("%sformat=yuv420p[vo]" % ant if capas else "[0:v]format=yuv420p[vo]")
    f.append("[0:a]loudnorm=I=-14:TP=-1.5:LRA=11[ao]")
    # menos de 16 MB: WhatsApp lo muestra como video (sobre eso, como documento)
    kbps = max(900, min(3500, int((14.0 * 8 * 1024) / max(largo, 1)) - 160))
    reel = os.path.join(a.out, "reel.mp4")
    correr(["ffmpeg", "-y", "-v", "error", *entradas, "-filter_complex", ";".join(f), "-map", "[vo]", "-map", "[ao]",
            "-c:v", "libx264", "-preset", "medium", "-crf", "21", "-maxrate", "%dk" % kbps, "-bufsize", "%dk" % (2 * kbps),
            "-r", str(FPS), "-c:a", "aac", "-b:a", "128k", "-movflags", "+faststart", reel])
    with open(os.path.join(a.out, "subtitulos.txt"), "w", encoding="utf-8") as s:
        s.write("\n".join("%5.1f  %s" % (g["a"], g["t"]) for g in subs) + "\n")
    portada(corte, a.portada_t if a.portada_t is not None else min(largo * 0.3, largo - 0.1), a.portada_texto or a.titulo or "",
            a.marca, acento, claro, a.fuente, os.path.join(a.out, "portada.jpg"), tmp)
    print("listo: %s (%.0f s, %.1f MB), %s, %d subtítulos" % (reel, largo, os.path.getsize(reel) / 1e6,
                                                            os.path.join(a.out, "portada.jpg"), len(subs)))


def portada(video, t, texto, marca, acento, claro, tipo, salida, tmp):
    cuadro = os.path.join(tmp, "cuadro.png")
    correr(["ffmpeg", "-y", "-v", "error", "-ss", "%.2f" % t, "-i", video, "-frames:v", "1", cuadro])
    img = Image.open(cuadro).convert("RGBA").resize((W, H))
    deg = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(deg)
    for y in range(H // 2, H):  # el color de la marca sube desde abajo, para que el texto se lea
        d.line([(0, y), (W, y)], fill=acento[:3] + (int(225 * ((y - H / 2) / (H / 2)) ** 1.4),))
    img.alpha_composite(deg)
    if texto:
        ft = fuente(tipo, 120 if tipo == "serif" else 104)
        lineas = partir(texto, ft, W - 160)
        alto = int((ft.getbbox("ÁgjpqÑ")[3] - ft.getbbox("ÁgjpqÑ")[1]) * 1.15)
        y = H - 300 - alto * len(lineas)
        sombra = Image.new("RGBA", (W, H), (0, 0, 0, 0))
        ds, d, y0 = ImageDraw.Draw(sombra), ImageDraw.Draw(img), y
        for l in lineas:
            ds.text(((W - d.textlength(l, font=ft)) / 2, y + 6), l, font=ft, fill=(0, 0, 0, 170))
            y += alto
        img.alpha_composite(sombra.filter(ImageFilter.GaussianBlur(10)))
        y = y0
        for l in lineas:
            d.text(((W - d.textlength(l, font=ft)) / 2, y), l, font=ft, fill=claro)
            y += alto
    if marca:
        fm = fuente("texto", 50)
        m = caja_texto([marca], fm, acento, claro[:3] + (240,), padx=30, pady=14, radio=36, sombra=False)
        img.alpha_composite(m, ((W - m.width) // 2, H - 230))
    img.convert("RGB").save(salida, quality=90)


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="que", required=True)
    o = sub.add_parser("oir")
    o.add_argument("video")
    o.add_argument("--out", required=True)
    r = sub.add_parser("armar")
    r.add_argument("video")
    r.add_argument("--out", required=True)
    r.add_argument("--tramos", default="")
    r.add_argument("--titulo", default="")
    r.add_argument("--marca", default="")
    r.add_argument("--colores", default="#2B1D20,#FBF6EE")
    r.add_argument("--fuente", choices=("serif", "sans"), default="sans")
    r.add_argument("--arreglos", default="")
    r.add_argument("--portada-t", type=float, default=None)
    r.add_argument("--portada-texto", default="")
    a = ap.parse_args()
    if a.que == "oir":
        os.makedirs(a.out, exist_ok=True)
        tmp = tempfile.mkdtemp(prefix="oir-", dir=a.out)
        palabras = oir(a.video, tmp)
        json.dump(palabras, open(os.path.join(a.out, "palabras.json"), "w"), ensure_ascii=False)
        print("dura %.1f s · lo que dice, de pausa en pausa:" % duracion(a.video))
        for ia, ib, t in frases(palabras, habla(voz(a.video, tmp))):
            print("%6.2f-%6.2f  %s" % (ia, ib, t))
        for x in os.listdir(tmp):
            os.remove(os.path.join(tmp, x))
        os.rmdir(tmp)
    else:
        armar(a)


if __name__ == "__main__":
    main()
