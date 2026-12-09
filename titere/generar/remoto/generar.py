"""Corre DENTRO del Pod: una imagen de frente en pose A → modelo 3D con textura PBR (Hunyuan3D-2.1).

    python generar.py <imagen.png> <carpeta-salida> [--semilla 1234] [--octree 384] [--vistas 8] [--resolucion 768]

Deja forma.glb (sin textura) y modelo.obj + sus texturas PBR en la carpeta de salida (el GLB lo arma Blender después).
"""
import argparse, os, sys, time
from pathlib import Path

HY = Path("/workspace/hy")
os.chdir(HY)
# torchvision_fix (en la raíz del repo) repone el módulo que basicsr/RealESRGAN todavía importa
sys.path[:0] = [str(HY), str(HY / "hy3dshape"), str(HY / "hy3dpaint")]
from torchvision_fix import apply_fix
apply_fix()

import torch
from PIL import Image
from hy3dshape.rembg import BackgroundRemover
from hy3dshape.pipelines import Hunyuan3DDiTFlowMatchingPipeline
from textureGenPipeline import Hunyuan3DPaintPipeline, Hunyuan3DPaintConfig

a = argparse.ArgumentParser()
a.add_argument("imagen")
a.add_argument("salida")
a.add_argument("--semilla", type=int, default=1234)
a.add_argument("--octree", type=int, default=384)
a.add_argument("--pasos", type=int, default=50)
a.add_argument("--vistas", type=int, default=8)
a.add_argument("--resolucion", type=int, default=768)
a.add_argument("--forma", help="un forma.glb ya hecho: solo pinta la textura")
o = a.parse_args()

salida = Path(o.salida)
salida.mkdir(parents=True, exist_ok=True)
t0 = time.time()

# El fondo gris plano se recorta; Hunyuan necesita la figura sola (RGBA)
imagen = BackgroundRemover()(Image.open(o.imagen).convert("RGB"))
recorte = salida / "recorte.png"
imagen.save(recorte)

if o.forma:
    import shutil
    shutil.copy(o.forma, salida / "forma.glb")
else:
    forma = Hunyuan3DDiTFlowMatchingPipeline.from_pretrained("tencent/Hunyuan3D-2.1")
    mesh = forma(image=imagen, num_inference_steps=o.pasos, octree_resolution=o.octree,
                 generator=torch.manual_seed(o.semilla))[0]
    mesh.export(salida / "forma.glb")
    print(f"forma lista: {len(mesh.faces)} caras, {time.time() - t0:.0f}s", flush=True)
    del forma
    torch.cuda.empty_cache()

conf = Hunyuan3DPaintConfig(o.vistas, o.resolucion)
conf.realesrgan_ckpt_path = "hy3dpaint/ckpt/RealESRGAN_x4plus.pth"
conf.multiview_cfg_path = "hy3dpaint/cfgs/hunyuan-paint-pbr.yaml"
conf.custom_pipeline = "hy3dpaint/hunyuanpaintpbr"
pintar = Hunyuan3DPaintPipeline(conf)
pintar(mesh_path=str(salida / "forma.glb"), image_path=str(recorte), output_mesh_path=str(salida / "modelo.obj"), save_glb=False)
print(f"textura lista, {time.time() - t0:.0f}s", flush=True)
print("GENERADO")
