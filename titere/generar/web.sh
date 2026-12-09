#!/usr/bin/env bash
# Paso 5: lo que dejaron armar.py y nube.py fondo → los archivos que usa la web (titere/web/public/escena).
#   titere/generar/web.sh <slug>
set -euo pipefail
cd "$(dirname "$0")/.."
slug="${1:-ruben}"
base="personajes/$slug"
dest="web/public/escena"
mkdir -p "$dest"
fondo="$(ls -d "$base"/modelo/fondo-* | tail -1)"

# Rubén: meshopt + texturas webp. Sin juntar ni aplanar: la web busca los ojos y la taza por nombre.
(cd web && npx gltf-transform optimize "../$base/web/ruben.glb" "public/escena/ruben.glb" --compress meshopt \
  --texture-compress webp --texture-size 2048 --simplify false --join false --flatten false --instance false --palette false)
cp "$base/web/ruben.json" web/src/escena/ruben.json

# el fondo pintado y su profundidad
cwebp -quiet -q 82 -resize 3072 0 "$fondo/fondo-4x.png" -o "$dest/fondo.webp"
python3 - "$fondo/profundidad.png" "$dest/profundidad.png" <<'PY'
import sys, subprocess
# 16 bits → 8 bits, 1024 de ancho (sips viene con macOS; si no está, se usa tal cual)
subprocess.run(["sips", "-s", "format", "png", "-Z", "1024", sys.argv[1], "--out", sys.argv[2]], check=False, capture_output=True)
PY
cwebp -quiet -q 90 "$dest/profundidad.png" -o "$dest/profundidad.webp" && rm -f "$dest/profundidad.png"
ls -la "$dest"
