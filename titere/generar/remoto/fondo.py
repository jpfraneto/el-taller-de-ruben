"""Corre DENTRO del Pod: el fondo pintado → más grande (RealESRGAN x4) + su mapa de profundidad (Depth Anything V2).

    python fondo.py <fondo.png> <carpeta-salida>

Deja fondo-4x.png y profundidad.png (16 bits, cerca = claro). La web desplaza el fondo con la profundidad y así
el bosque tiene volumen cuando la cámara se mueve un poco.
"""
import sys, time
from pathlib import Path

import numpy as np
import torch
from PIL import Image

entrada, salida = Path(sys.argv[1]), Path(sys.argv[2])
salida.mkdir(parents=True, exist_ok=True)
t0 = time.time()

sys.path.insert(0, "/workspace/hy")
from torchvision_fix import apply_fix  # basicsr importa un módulo que torchvision ya no trae
apply_fix()
from basicsr.archs.rrdbnet_arch import RRDBNet
from realesrgan import RealESRGANer

red = RRDBNet(num_in_ch=3, num_out_ch=3, num_feat=64, num_block=23, num_grow_ch=32, scale=4)
up = RealESRGANer(scale=4, model_path="/workspace/hy/hy3dpaint/ckpt/RealESRGAN_x4plus.pth", model=red,
                  tile=512, tile_pad=16, half=True)
bgr = np.array(Image.open(entrada).convert("RGB"))[:, :, ::-1]
grande, _ = up.enhance(bgr, outscale=4)
Image.fromarray(grande[:, :, ::-1]).save(salida / "fondo-4x.png")
print(f"fondo x4 listo, {time.time() - t0:.0f}s", flush=True)

from transformers import pipeline

prof = pipeline("depth-estimation", model="depth-anything/Depth-Anything-V2-Large-hf", device=0)
r = prof(Image.open(entrada).convert("RGB"))["predicted_depth"]
w, h = Image.open(entrada).size
d = torch.nn.functional.interpolate(r.reshape(1, 1, *r.shape[-2:]).float(), size=(h, w), mode="bicubic")[0, 0]
d = ((d - d.min()) / (d.max() - d.min() + 1e-6)).clamp(0, 1).cpu().numpy()
Image.fromarray((d * 65535).astype(np.uint16)).save(salida / "profundidad.png")
print(f"profundidad lista, {time.time() - t0:.0f}s", flush=True)
print("GENERADO")
