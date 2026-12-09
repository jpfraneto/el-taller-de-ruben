"""La cara de un títere de fieltro, puesta encima del modelo con esqueleto (la usa armar.py).

Hunyuan pinta los ojos y la boca en la textura: no se mueven. Aquí se agregan como en un títere de verdad:
  ojo_izq / ojo_der        media esfera blanca de fieltro + pupila negra; cada ojo gira por su cuenta
  (parpadear: la web aplasta cada ojo hacia su centro, como un títere que cierra los ojos)
  boca (shape key)         la malla se corta en la línea de la boca y la mandíbula baja como bisagra
  boca_interior            el fondo rojo oscuro que se ve cuando abre
Todo cuelga del hueso de la cabeza, así que sigue a la animación.

personaje.json → "cara" (coordenadas de la vista de frente de preparar.py, 0..1 desde arriba a la izquierda):
  "ojos": [[u, v], [u, v]]       centro de cada ojo pintado (izquierdo de la imagen primero)
  "radio_ojo": 0.032             radio del ojo, en fracción de la altura de la imagen
  "pupila": 0.42                 tamaño de la pupila respecto del ojo
  "boca": {"comisuras": [[u, v], [u, v]], "menton": v}   la línea de la boca y hasta dónde baja la mandíbula
  "abre": 16                     grados que abre la boca con boca=1
"""
import json, math
from pathlib import Path

import bmesh
import bpy
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree


def _mapa(base):
    """De (u, v) de la vista de frente a (x, z) del mundo, con lo que dejó preparar.py en vista.json."""
    v = json.loads((base / "web" / "vista.json").read_text()) if (base / "web" / "vista.json").exists() else None
    if not v:
        raise SystemExit("Falta web/vista.json (lo deja preparar.py)")
    s, alto, aspecto = v["ortho"], v["centro_z"], v["aspecto"]
    return lambda u, vv: (Vector(((u - 0.5) * s * aspecto, 0, alto + (0.5 - vv) * s)))


def _material(nombre, color, rugoso=0.9, sheen=0.6):
    m = bpy.data.materials.get(nombre) or bpy.data.materials.new(nombre)
    m.use_nodes = True
    b = m.node_tree.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = (*color, 1)
    b.inputs["Roughness"].default_value = rugoso
    b.inputs["Sheen Weight"].default_value = sheen
    return m


def _rayo(bvh, punto_xz):
    """Dispara desde el frente (-Y) hacia la cara; devuelve punto y normal de la superficie."""
    origen = Vector((punto_xz.x, -10, punto_xz.z))
    p, n, _, _ = bvh.ray_cast(origen, Vector((0, 1, 0)))
    if p is None:
        raise SystemExit(f"El rayo no tocó la cara en {tuple(punto_xz)}: revisa las coordenadas de personaje.json → cara")
    return p, n


def _colgar(obj, arm, hueso):
    """Emparenta `obj` al hueso sin moverlo."""
    bpy.context.view_layer.update()   # que matrix_world ya tenga la posición recién puesta
    mundo = obj.matrix_world.copy()
    obj.parent = arm
    obj.parent_type = "BONE"
    obj.parent_bone = hueso
    obj.matrix_world = mundo


def armar(arm, cuerpo, cfg, base):
    if not cfg:
        print("cara: personaje.json no trae «cara»; se queda con la cara pintada")
        return
    uv = _mapa(base)
    deps = bpy.context.evaluated_depsgraph_get()
    bvh = BVHTree.FromObject(cuerpo, deps)
    vista = json.loads((base / "web" / "vista.json").read_text())
    radio = cfg.get("radio_ojo", 0.032) * vista["ortho"]
    cabeza = next(b.name for b in arm.data.bones if b.name.endswith("Head"))
    blanco = _material("ojo_blanco", (0.93, 0.91, 0.86))
    negro = _material("pupila", (0.01, 0.01, 0.012), rugoso=0.6, sheen=0.2)

    for lado, (u, v) in zip(("der", "izq"), cfg["ojos"]):  # el ojo a la izquierda de la imagen es el derecho de Rubén
        p, n = _rayo(bvh, uv(u, v))
        centro = p - n * radio * 0.35
        giro = n.to_track_quat("-Y", "Z").to_matrix().to_4x4()  # el frente del ojo (-Y local) apunta como la cara

        bpy.ops.mesh.primitive_uv_sphere_add(segments=32, ring_count=16, radius=radio)
        ojo = bpy.context.object
        ojo.name = f"ojo_{lado}"
        ojo.scale.y = 0.62
        bpy.ops.object.transform_apply(scale=True)
        ojo.data.materials.append(blanco)
        ojo.matrix_world = Matrix.Translation(centro) @ giro

        bpy.ops.mesh.primitive_uv_sphere_add(segments=24, ring_count=12, radius=radio * cfg.get("pupila", 0.42))
        pup = bpy.context.object
        pup.name = f"pupila_{lado}"
        pup.scale.y = 0.35
        bpy.ops.object.transform_apply(scale=True)
        pup.data.materials.append(negro)
        pup.parent = ojo
        pup.matrix_parent_inverse = Matrix.Identity(4)
        pup.location = (0, -radio * 0.6, 0)

        _colgar(ojo, arm, cabeza)

    _boca(arm, cuerpo, cfg, uv, bvh, cabeza)


def _boca(arm, cuerpo, cfg, uv, bvh, cabeza):
    b = cfg.get("boca")
    if not b:
        return
    (u1, v1), (u2, v2) = b["comisuras"]
    c1, c2 = uv(u1, v1), uv(u2, v2)
    menton = uv((u1 + u2) / 2, b["menton"]).z
    p1, _ = _rayo(bvh, c1)
    p2, _ = _rayo(bvh, c2)
    linea_z = (p1.z + p2.z) / 2
    ancho = abs(p2.x - p1.x)
    centro_x = (p1.x + p2.x) / 2
    frente_y = min(p1.y, p2.y)
    # la bisagra: entre las comisuras, metida hacia adentro de la cabeza
    bisagra = Vector((centro_x, frente_y + ancho * 0.55, linea_z))

    me = cuerpo.data
    bm = bmesh.new()
    bm.from_mesh(me)
    bm.verts.ensure_lookup_table()

    def en_boca(co, margen=1.0):
        return (abs(co.x - centro_x) < ancho * 0.62 * margen and menton - 0.01 < co.z < linea_z + 0.002
                and co.y < bisagra.y)

    # 1. cortar la cara en la línea de la boca (solo en la zona de la boca)
    caras = [f for f in bm.faces if all(abs(v.co.x - centro_x) < ancho * 0.62 and abs(v.co.z - linea_z) < ancho * 0.25
                                        and v.co.y < bisagra.y for v in f.verts)]
    if caras:
        r = bmesh.ops.bisect_plane(bm, geom=list({e for f in caras for e in f.edges}) + list({v for f in caras for v in f.verts}) + caras,
                                   plane_co=(0, 0, linea_z), plane_no=(0, 0, 1))
        cortes = [e for e in r["geom_cut"] if isinstance(e, bmesh.types.BMEdge)]
        bmesh.ops.split_edges(bm, edges=cortes)
    bm.to_mesh(me)
    bm.free()

    # 2. shape key «boca»: lo de abajo de la línea gira en la bisagra (con caída suave hacia los bordes)
    if not me.shape_keys:
        cuerpo.shape_key_add(name="Basis")
    sk = cuerpo.shape_key_add(name="boca")
    giro = Matrix.Rotation(math.radians(cfg.get("abre", 16)), 4, "X")
    for i, v in enumerate(me.vertices):
        co = v.co
        if not en_boca(co):
            continue
        lado = 1 - min(1, max(0, (abs(co.x - centro_x) - ancho * 0.42) / (ancho * 0.2)))
        abajo = 1 - min(1, max(0, (menton + 0.02 - co.z) / 0.03)) if co.z < menton + 0.02 else 1
        w = lado * abajo
        nuevo = bisagra + giro @ (co - bisagra)
        sk.data[i].co = co.lerp(nuevo, w)

    # 3. el interior de la boca: rojo oscuro, detrás del corte
    bpy.ops.mesh.primitive_uv_sphere_add(segments=24, ring_count=12, radius=ancho * 0.5)
    interior = bpy.context.object
    interior.name = "boca_interior"
    interior.scale = (1, 0.6, 0.45)
    bpy.ops.object.transform_apply(scale=True)
    interior.location = (centro_x, frente_y + ancho * 0.32, linea_z - ancho * 0.12)
    interior.data.materials.append(_material("boca_interior", (0.16, 0.02, 0.025), rugoso=1, sheen=0.3))
    _colgar(interior, arm, cabeza)
