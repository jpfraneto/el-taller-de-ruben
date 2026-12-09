#!/usr/bin/env python3
"""Paso 1b: el set. Fondo pintado (sin personaje) y una imagen por objeto, para pasarlos a 3D.

    python3 titere/generar/escena.py ruben                 # fondo + todos los props
    python3 titere/generar/escena.py ruben fondo taza      # solo esos

Usa Codex como referencias.py (sin créditos de API). Deja escena/fondo.png y escena/<prop>.png.
"""
import json, sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from referencias import TITERE, codex_imagen


def prompt_fondo(p):
    return f"""Use your image generation tool to create ONE wide landscape image (3:2).

The attached image is the target scene. Recreate ONLY its background as an empty environment plate, with NO character, NO table, NO mug, NO laptop, NO books, NO text and NO user interface:
{p['escena']}.
Same golden-hour light, palette, depth of field and handcrafted miniature-set feel (like a puppet film set built by hand), cinematic and soft.
Leave the lower-middle of the frame calm and uncluttered (grass and flowers), because a table and a character will be composited there later."""


def prompt_prop(p, nombre):
    return f"""Use your image generation tool to create ONE square image.

The attached image shows the scene this object belongs to. Create a clean 3D-modeling reference of ONLY this object: {p['props'][nombre]}.
- The whole object in frame, centered, three-quarter view from slightly above, small margin.
- Same handcrafted, slightly worn, miniature film-prop style as the attached scene.
- Plain flat very light warm-gray background, soft even studio light, no shadows on the background, no other objects, no text."""


def main():
    slug = sys.argv[1] if len(sys.argv) > 1 else "ruben"
    base = TITERE / "personajes" / slug
    p = json.loads((base / "personaje.json").read_text())
    piezas = sys.argv[2:] or ["fondo", *p["props"]]
    salida = base / "escena"
    salida.mkdir(exist_ok=True)
    for pieza in piezas:
        texto = prompt_fondo(p) if pieza == "fondo" else prompt_prop(p, pieza)
        codex_imagen(texto, [(base / p["referencia"]).resolve()], salida / f"{pieza}.png")


if __name__ == "__main__":
    main()
