#!/bin/bash
# Corre DENTRO del Pod de Runpod: instala Hunyuan3D-2.1 (forma + textura PBR) en /workspace/hy.
# Es seguro correrlo dos veces. Lo lanza nube.py; el registro queda en /workspace/instalar.log.
set -euo pipefail
trap 'echo "ERROR en la línea $LINENO"' ERR
cd /workspace

export DEBIAN_FRONTEND=noninteractive
apt-get update -qq && apt-get install -y -qq libgl1 libglib2.0-0 libxrender1 libxi6 libxkbcommon0 libsm6 wget git >/dev/null

command -v uv >/dev/null || curl -LsSf https://astral.sh/uv/install.sh | sh
export PATH="$HOME/.local/bin:$PATH"

[ -d hy ] || git clone -q --depth 1 https://github.com/Tencent-Hunyuan/Hunyuan3D-2.1.git hy
cd hy
# Los espejos chinos del requirements van fuera; deepspeed (solo para entrenar) también: compila contra torch y
# rompe la instalación. bpy==4.0 ya no está en PyPI y solo sirve para pasar el OBJ a GLB: eso lo hace Blender en
# el computador (blender/), así que se saca y su import queda opcional.
[ -d .venv ] || uv venv -q -p 3.10 .venv
source .venv/bin/activate
sed -i '/extra-index-url/d; /^deepspeed/d; /^bpy/d' requirements.txt
sed -i 's/^import bpy$/try:\n    import bpy\nexcept ImportError:\n    bpy = None/' hy3dpaint/DifferentiableRenderer/mesh_utils.py
uv pip install -q torch==2.5.1 torchvision==0.20.1 torchaudio==2.5.1 --index-url https://download.pytorch.org/whl/cu124
uv pip install -q -r requirements.txt
# pytorch_lightning 1.9 todavía usa pkg_resources, que setuptools sacó en las versiones nuevas
uv pip install -q "setuptools<70" wheel

(cd hy3dpaint/custom_rasterizer && uv pip install -q --no-build-isolation -e .)
# compile_mesh_painter.sh pide python3-config, que el Python de uv no trae: el sufijo se saca de sysconfig
(cd hy3dpaint/DifferentiableRenderer && c++ -O3 -Wall -shared -std=c++11 -fPIC $(python -m pybind11 --includes) \
  mesh_inpaint_processor.cpp -o mesh_inpaint_processor$(python -c 'import sysconfig; print(sysconfig.get_config_var("EXT_SUFFIX"))'))
mkdir -p hy3dpaint/ckpt
[ -f hy3dpaint/ckpt/RealESRGAN_x4plus.pth ] || wget -q https://github.com/xinntao/Real-ESRGAN/releases/download/v0.1.0/RealESRGAN_x4plus.pth -P hy3dpaint/ckpt

# Bajar los pesos ahora, para que generar no se quede esperando la descarga
python - <<'EOF'
from huggingface_hub import snapshot_download
snapshot_download("tencent/Hunyuan3D-2.1")
EOF
echo INSTALADO
