#!/usr/bin/env python3
"""Paso 1: imágenes de referencia del personaje en pose A, cuerpo entero, para pasarlas a 3D.

Lee personajes/<slug>/personaje.json, arma el prompt y le pide a Codex (con la imagen de referencia
adjunta) que genere una vista por archivo. No gasta créditos de API: Codex usa el plan de ChatGPT.

    python3 titere/generar/referencias.py ruben            # todas las vistas
    python3 titere/generar/referencias.py ruben frente     # solo una
"""
import json, shutil, subprocess, sys
from pathlib import Path

TITERE = Path(__file__).resolve().parent.parent
# Codex corre con el disco en solo lectura: deja sus imágenes aquí y las copiamos nosotros
CODEX_IMG = Path.home() / ".codex" / "generated_images"

VISTAS = {
    "frente": "seen exactly from the front, facing the camera",
    "espalda": "seen exactly from behind",
    "lado": "seen exactly from his left side, in profile",
    "tres-cuartos": "seen from a three-quarter front view, turned 45 degrees to his left",
}


def describir(p):
    c = p["cuerpo"]
    return (
        f"{p['nombre']}, {p['descripcion']}. Made of {p['material']}. "
        f"Skin: {c['piel']}. Hair: {c['cabello']}. Beard: {c['barba']}. Eyes: {c['ojos']}. "
        f"Nose: {c['nariz']}. Mouth: {c['boca']}. Eyebrows: {c['cejas']}. Hands: {c['manos']}. "
        f"Wearing: {'; '.join(p['ropa'])}."
    )


def prompt(p, vista):
    return f"""Use your image generation tool to create ONE image.

The attached images show the character (if there are two, the second is the approved front view: match it exactly). Recreate the SAME character, on-model (same face, felt, yarn hair, beard, eyes, nose, clothes), as a clean 3D-modeling reference:

{describir(p)}

Requirements:
- Full body, head to boots, entirely in frame with a small margin, {VISTAS[vista]}.
- Neutral A-pose: standing straight, legs slightly apart, arms straight and angled about 45 degrees down and away from the body, hands open and relaxed, fingers apart, palms facing down. Hands are EMPTY.
- Neutral expression with the mouth closed in a gentle smile, eyes looking straight ahead.
- Plain, flat, very light warm-gray seamless background, no floor line, no props, no text, no logos.
- Soft, even studio lighting, no hard shadows, no rim light, no dramatic color grading.
- Orthographic-looking camera at chest height, no perspective distortion. Portrait 2:3.
- Keep the handcrafted felt, wool, yarn and denim textures crisp and visible."""


def main():
    slug = sys.argv[1] if len(sys.argv) > 1 else "ruben"
    vistas = sys.argv[2:] or list(VISTAS)
    base = TITERE / "personajes" / slug
    p = json.loads((base / "personaje.json").read_text())
    ref = (base / p["referencia"]).resolve()
    salida = base / "pose-a"
    salida.mkdir(exist_ok=True)
    for vista in vistas:
        refs = [ref] + ([salida / "frente.png"] if vista != "frente" and (salida / "frente.png").exists() else [])
        codex_imagen(prompt(p, vista), refs, salida / f"{vista}.png")


def codex_imagen(texto, refs, destino):
    """Le pide a Codex una imagen (con refs adjuntas) y la copia a `destino`."""
    print(f"→ {destino.name}", flush=True)
    antes = set(CODEX_IMG.rglob("*.png")) if CODEX_IMG.exists() else set()
    subprocess.run(
        ["codex", "exec", "--skip-git-repo-check", *(a for r in refs for a in ("-i", str(r))), "-"],
        input=texto, text=True, cwd=destino.parent, check=True,
        stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
    )
    nuevas = sorted(set(CODEX_IMG.rglob("*.png")) - antes, key=lambda f: f.stat().st_mtime)
    if nuevas:
        shutil.copy(nuevas[-1], destino)
        print(f"  listo: {destino}", flush=True)
    else:
        print("  NO apareció ninguna imagen", flush=True)

if __name__ == "__main__":
    main()
