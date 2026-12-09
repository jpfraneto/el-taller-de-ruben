"""Paso 3: el modelo crudo de Hunyuan → listo para Mixamo (y para la web).

    blender -b -P titere/blender/preparar.py -- <modelo.obj|glb> <carpeta-salida> [--alto 1.75] [--girar 0] [--caras 60000] [--prop]

Junta las mallas, lo para en el suelo mirando hacia adelante (-Y en Blender = +Z en glTF), lo escala a `--alto` metros,
lo aliviana hasta `--caras` triángulos y deja en la carpeta:
  preparado.blend    para los pasos que siguen
  mixamo.zip         OBJ + textura para subir a Mixamo; no se hace con --prop
  modelo.glb         el modelo estático (los props van directo a la web desde aquí)
  vista-*.png        cuatro vistas para revisarlo sin abrir Blender
"""
import argparse, json, math, sys
from pathlib import Path

import bpy
from mathutils import Vector

a = argparse.ArgumentParser()
a.add_argument("entrada")
a.add_argument("salida")
a.add_argument("--alto", type=float, default=1.75)
a.add_argument("--girar", type=float, default=0, help="grados en Z si el modelo no queda mirando al frente")
a.add_argument("--caras", type=int, default=60000)
a.add_argument("--prop", action="store_true", help="un objeto del set: sin FBX para Mixamo")
o = a.parse_args(sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else [])

salida = Path(o.salida)
salida.mkdir(parents=True, exist_ok=True)
bpy.ops.wm.read_factory_settings(use_empty=True)

entrada = Path(o.entrada)
if entrada.suffix == ".obj":
    bpy.ops.wm.obj_import(filepath=str(entrada))
else:
    bpy.ops.import_scene.gltf(filepath=str(entrada))

mallas = [x for x in bpy.context.scene.objects if x.type == "MESH"]
for x in bpy.context.scene.objects:
    x.select_set(x in mallas)
bpy.context.view_layer.objects.active = mallas[0]
if len(mallas) > 1:
    bpy.ops.object.join()
m = bpy.context.view_layer.objects.active
m.name = "cuerpo" if not o.prop else entrada.parent.name.split("-")[0]
# padres vacíos del GLB fuera, para que las transformaciones queden en la malla
bpy.ops.object.parent_clear(type="CLEAR_KEEP_TRANSFORM")
for x in list(bpy.context.scene.objects):
    if x != m:
        bpy.data.objects.remove(x, do_unlink=True)

m.rotation_euler[2] += math.radians(o.girar)
bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)

# limpiar: vértices repetidos fuera
bpy.ops.object.mode_set(mode="EDIT")
bpy.ops.mesh.select_all(action="SELECT")
bpy.ops.mesh.remove_doubles(threshold=1e-5)
bpy.ops.object.mode_set(mode="OBJECT")

caras = sum(len(p.vertices) - 2 for p in m.data.polygons)
if caras > o.caras:
    d = m.modifiers.new("aliviana", "DECIMATE")
    d.ratio = o.caras / caras
    bpy.ops.object.modifier_apply(modifier=d.name)
print(f"triángulos: {caras} → {sum(len(p.vertices) - 2 for p in m.data.polygons)}")

# escala y suelo: los pies (o la base) en z=0, centrado en x/y
esquinas = [m.matrix_world @ Vector(c) for c in m.bound_box]
alto = max(c.z for c in esquinas) - min(c.z for c in esquinas)
m.scale *= o.alto / alto
bpy.ops.object.transform_apply(scale=True)
esquinas = [m.matrix_world @ Vector(c) for c in m.bound_box]
cx = (max(c.x for c in esquinas) + min(c.x for c in esquinas)) / 2
cy = (max(c.y for c in esquinas) + min(c.y for c in esquinas)) / 2
m.location -= Vector((cx, cy, min(c.z for c in esquinas)))
bpy.ops.object.transform_apply(location=True)
bpy.ops.object.shade_smooth()

for img in bpy.data.images:  # las texturas adentro del .blend: así no dependen de desde dónde se corrió
    if img.filepath and not img.packed_file:
        img.filepath = str((entrada.parent / Path(img.filepath).name).resolve())
bpy.ops.file.pack_all()
bpy.ops.wm.save_as_mainfile(filepath=str(salida / "preparado.blend"))
if not o.prop:
    # Mixamo rechaza el FBX de Blender («unable to map your existing skeleton»): se le sube un zip con OBJ + MTL + textura
    import shutil, tempfile, zipfile
    tmp = Path(tempfile.mkdtemp())
    bpy.ops.wm.obj_export(filepath=str(tmp / "personaje.obj"), export_materials=True, path_mode="STRIP",
                          forward_axis="NEGATIVE_Z", up_axis="Y")
    mtl = tmp / "personaje.mtl"
    texturas = [entrada.parent / l.split(None, 1)[1].strip() for l in mtl.read_text().splitlines() if l.startswith("map_Kd")]
    mtl.write_text("\n".join(l for l in mtl.read_text().splitlines() if not l.startswith(("map_Ns", "map_refl", "map_Bump"))))
    with zipfile.ZipFile(salida / "mixamo.zip", "w") as z:
        for f in [tmp / "personaje.obj", mtl] + [t for t in texturas if t.exists()]:
            z.write(f, f.name)
    shutil.rmtree(tmp)
bpy.ops.export_scene.gltf(filepath=str(salida / "modelo.glb"), export_format="GLB")


# cuatro vistas, con una luz cálida, para revisar sin abrir Blender
def vistas():
    esc = bpy.context.scene
    esc.render.engine = "BLENDER_EEVEE_NEXT" if "BLENDER_EEVEE_NEXT" in {e.identifier for e in bpy.types.RenderSettings.bl_rna.properties["engine"].enum_items} else "BLENDER_EEVEE"
    esc.render.resolution_x, esc.render.resolution_y = 640, 900
    esc.render.film_transparent = False
    mundo = bpy.data.worlds.new("mundo")
    mundo.use_nodes = True
    mundo.node_tree.nodes["Background"].inputs[0].default_value = (0.85, 0.8, 0.72, 1)
    mundo.node_tree.nodes["Background"].inputs[1].default_value = 0.9
    esc.world = mundo
    sol = bpy.data.objects.new("sol", bpy.data.lights.new("sol", "SUN"))
    sol.data.energy = 3.5
    sol.rotation_euler = (math.radians(50), 0, math.radians(30))
    esc.collection.objects.link(sol)
    cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
    esc.collection.objects.link(cam)
    esc.camera = cam
    h = max((m.matrix_world @ Vector(c)).z for c in m.bound_box)
    ancho = max(m.dimensions.x, m.dimensions.y, h)
    cam.data.type = "ORTHO"
    cam.data.ortho_scale = ancho * 1.15
    # cómo pasar de un punto de la vista de frente a coordenadas del mundo (lo usa cara.py)
    (salida / "vista.json").write_text(json.dumps({"ortho": cam.data.ortho_scale, "centro_z": h / 2,
                                                  "aspecto": esc.render.resolution_x / esc.render.resolution_y}))
    for nombre, ang in [("frente", 0), ("tres-cuartos", 40), ("lado", 90), ("espalda", 180)]:
        r = math.radians(ang)
        dist = 6 * ancho
        cam.location = (math.sin(r) * dist, -math.cos(r) * dist, h / 2)
        cam.rotation_euler = (math.radians(90), 0, r)
        esc.render.filepath = str(salida / f"vista-{nombre}.png")
        bpy.ops.render.render(write_still=True)


vistas()
print("PREPARADO", salida)
