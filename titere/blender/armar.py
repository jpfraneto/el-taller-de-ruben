"""Paso 4: el modelo preparado → Rubén con esqueleto, gestos y cara que se mueve, en un solo GLB para la web.

    blender -b -P titere/blender/armar.py -- <slug> [--vistas]

Lee de personajes/<slug>/personaje.json:
  "modelo"      la carpeta que dejó preparar.py (preparado.blend, vista.json)
  "esqueleto"   dónde van los huesos (ver esqueleto.py)
  "cara"        dónde están los ojos y la boca (ver cara.py)
Los gestos son los de gestos.py (sentado a la mesa). Deja web/ruben.glb (sin optimizar: publicar-escena lo achica)
y web/ruben.json con lo que la web necesita saber (cuándo toma la taza, dónde está). Con --vistas, además
web/gestos.png: una hoja con cuadros de cada gesto para revisarlos sin abrir el navegador.
"""
import json, math, shutil, sys
from pathlib import Path

import bpy
from mathutils import Matrix, Vector

TITERE = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(Path(__file__).resolve().parent))
import cara, esqueleto, gestos  # noqa: E402

args = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
slug = next((a for a in args if not a.startswith("--")), "ruben")
base = TITERE / "personajes" / slug
p = json.loads((base / "personaje.json").read_text())
modelo = base / p["modelo"]
web = base / "web"
web.mkdir(exist_ok=True)
shutil.copy(modelo / "vista.json", web / "vista.json")

bpy.ops.wm.open_mainfile(filepath=str(modelo / "preparado.blend"))
for img in bpy.data.images:  # texturas guardadas con ruta relativa a donde corrió preparar.py: se buscan junto al modelo
    if img.filepath and not img.packed_file and not Path(bpy.path.abspath(img.filepath)).exists():
        for d in (modelo, modelo.parent):
            if (d / Path(img.filepath).name).exists():
                img.filepath = str(d / Path(img.filepath).name)
bpy.ops.file.pack_all()  # las texturas viajan adentro
cuerpo = bpy.data.objects["cuerpo"]

# 1. esqueleto y piel
arm = esqueleto.armar(cuerpo, p["esqueleto"], cara._mapa(base))

# 2. la cara: ojos, párpados y boca (antes de los gestos, para que todo cuelgue del hueso de la cabeza en reposo)
cara.armar(arm, cuerpo, p.get("cara", {}), base)

# 3. los gestos
acciones = gestos.grabar(arm)


# 4. la taza: una en la mesa y otra igual en la mano, que la web alterna mientras toma café
def taza(nombre):
    bpy.ops.mesh.primitive_cylinder_add(vertices=40, radius=0.042, depth=0.095)
    t = bpy.context.object
    t.name = nombre
    bpy.ops.mesh.primitive_torus_add(major_radius=0.026, minor_radius=0.007, major_segments=28, minor_segments=10,
                                     location=(0.046, 0, 0.004), rotation=(math.radians(90), 0, 0))
    asa = bpy.context.object
    for o in bpy.context.scene.objects:
        o.select_set(o in (t, asa))
    bpy.context.view_layer.objects.active = t
    bpy.ops.object.join()
    bpy.ops.object.shade_smooth()
    m = bpy.data.materials.get("taza") or bpy.data.materials.new("taza")
    m.use_nodes = True
    b = m.node_tree.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = (0.86, 0.83, 0.76, 1)
    b.inputs["Roughness"].default_value = 0.45
    t.data.materials.append(m)
    return t


# la taza al lado de la palma: su radio (0.042, la web la agranda 1.3) y un poco de mano
mano = gestos.mano_derecha(arm, acciones["cafe"], gestos.TAZA["toma"], separa=0.042 * 1.3 + 0.02)
sobre_mesa = Vector((mano.x, mano.y, gestos.MESA + 0.0475))
en_mesa = taza("taza_mesa")
en_mesa.location = sobre_mesa
en_mesa.rotation_euler.z = math.radians(200)   # el asa hacia la mano
en_mano = taza("taza_mano")
en_mano.matrix_world = en_mesa.matrix_world.copy()
arm.animation_data.action = acciones["cafe"]
bpy.context.scene.frame_set(gestos.TAZA["toma"])
bpy.context.view_layer.update()
mundo = en_mano.matrix_world.copy()
en_mano.parent = arm
en_mano.parent_type = "BONE"
en_mano.parent_bone = esqueleto.P + "RightHand"
en_mano.matrix_world = mundo
arm.animation_data.action = None
bpy.context.scene.frame_set(0)
en_mesa.parent = arm
en_mesa.matrix_parent_inverse = arm.matrix_world.inverted()
print(f"taza: mano en {tuple(round(c, 3) for c in mano)}, en la mesa en {tuple(round(c, 3) for c in sobre_mesa)}")

# 5. tela de verdad: fieltro, lana y mezclilla no brillan; el «sheen» les da la pelusa en los bordes
for mat in cuerpo.data.materials:
    if not mat or not mat.use_nodes:
        continue
    b = next((n for n in mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED"), None)
    if not b:
        continue
    for entrada in ("Metallic", "Roughness"):   # Hunyuan pinta mapas de metal y brillo; para tela se cortan
        e = b.inputs.get(entrada)
        if e and e.is_linked:
            mat.node_tree.links.remove(e.links[0])
    for nombre, valor in (("Metallic", 0.0), ("Roughness", 0.92), ("Sheen Weight", 0.7), ("Sheen Roughness", 0.45),
                          ("Specular IOR Level", 0.25)):
        if nombre in b.inputs:
            b.inputs[nombre].default_value = valor

# 6. el GLB, y lo que la web necesita saber (glTF es y-arriba: (x, y, z) de Blender → (x, z, -y))
bpy.ops.export_scene.gltf(filepath=str(web / "ruben.glb"), export_format="GLB", export_animations=True,
                          export_animation_mode="NLA_TRACKS", export_force_sampling=True, export_frame_step=1,
                          export_morph=True, export_skins=True, export_yup=True, export_def_bones=False,
                          export_image_format="JPEG")
(web / "ruben.json").write_text(json.dumps({
    "taza": {"toma": gestos.TAZA["toma"] / gestos.FPS, "suelta": gestos.TAZA["suelta"] / gestos.FPS,
             "posicion": [round(sobre_mesa.x, 3), round(sobre_mesa.z + 0.05, 3), round(-sobre_mesa.y, 3)]},
    "mesa": {"alto": gestos.MESA, "borde": gestos.BORDE},
}, indent=2))
print("ARMADO", web / "ruben.glb")


# 7. una hoja con los gestos, para revisarlos sin navegador
def hoja():
    esc = bpy.context.scene
    esc.render.engine = "BLENDER_EEVEE_NEXT" if "BLENDER_EEVEE_NEXT" in {e.identifier for e in bpy.types.RenderSettings.bl_rna.properties["engine"].enum_items} else "BLENDER_EEVEE"
    esc.render.resolution_x, esc.render.resolution_y = 480, 480
    esc.world = esc.world or bpy.data.worlds.new("mundo")
    esc.world.use_nodes = True
    esc.world.node_tree.nodes["Background"].inputs[0].default_value = (0.85, 0.8, 0.72, 1)
    sol = bpy.data.objects.new("sol", bpy.data.lights.new("sol", "SUN"))
    sol.data.energy = 3.5
    sol.rotation_euler = (math.radians(50), 0, math.radians(30))
    esc.collection.objects.link(sol)
    bpy.ops.mesh.primitive_cube_add(size=1, location=(0, -(gestos.BORDE + 0.37), gestos.MESA - 0.03))
    mesa = bpy.context.object
    mesa.scale = (1.8, 0.74, 0.06)
    cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
    esc.collection.objects.link(cam)
    esc.camera = cam
    cam.data.lens = 80
    objetivo = Vector((0, -0.1, 1.0))
    cam.location = Vector((0.3, -2.1, 1.22))
    cam.rotation_euler = (objetivo - cam.location).to_track_quat("-Z", "Y").to_euler()
    cuadros = []
    for nombre, acc in acciones.items():
        arm.animation_data.action = acc
        fin = int(acc.frame_range[1])
        for f in (0, fin // 3, 2 * fin // 3):
            esc.frame_set(f)
            en_mano.hide_render = not (nombre == "cafe" and gestos.TAZA["toma"] <= f <= gestos.TAZA["suelta"])
            en_mesa.hide_render = not en_mano.hide_render
            print('taza', nombre, f, tuple(round(c, 2) for c in en_mano.matrix_world.translation), en_mano.hide_render)
            ruta = web / f"_g-{nombre}-{f}.png"
            esc.render.filepath = str(ruta)
            bpy.ops.render.render(write_still=True)
            cuadros.append(ruta)
    arm.animation_data.action = None
    return cuadros


if "--vistas" in args:
    print("VISTAS", " ".join(str(c) for c in hoja()))
