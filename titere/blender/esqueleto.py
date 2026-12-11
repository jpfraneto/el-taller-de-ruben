"""Esqueleto sin Mixamo: los huesos se ponen donde dice personaje.json → "esqueleto" y la piel se pega sola.

Los puntos se marcan sobre la vista de frente de preparar.py (vista-frente.png), igual que la cara: (u, v) de 0 a 1
desde arriba a la izquierda. Solo se marca el lado izquierdo de la imagen (el derecho del personaje); el otro es espejo.
La profundidad sale sola: un rayo por delante y otro por detrás, y el hueso va al medio.

  "esqueleto": {
    "cadera": [u, v], "cuello": [u, v], "cabeza": [u, v], "coronilla": [u, v],
    "hombro": [u, v], "codo": [u, v], "muneca": [u, v], "dedos": [u, v],
    "pierna": [u, v], "rodilla": [u, v], "tobillo": [u, v]
  }

Los nombres de los huesos son los de Mixamo (mixamorig:Head…), así la web no sabe de dónde vino el esqueleto.
"""
import math

import bpy
from mathutils import Matrix, Quaternion, Vector
from mathutils.bvhtree import BVHTree

P = "mixamorig:"


def _punto(bvh, uv, u, v):
    """De (u, v) de la vista de frente a un punto 3D en el medio del cuerpo (entre la superficie de adelante y la de atrás)."""
    p = uv(u, v)
    adelante, _, _, _ = bvh.ray_cast(Vector((p.x, -10, p.z)), Vector((0, 1, 0)))
    atras, _, _, _ = bvh.ray_cast(Vector((p.x, 10, p.z)), Vector((0, -1, 0)))
    if adelante and atras:
        p.y = (adelante.y + atras.y) / 2
    return p


def armar(cuerpo, cfg, uv):
    deps = bpy.context.evaluated_depsgraph_get()
    bvh = BVHTree.FromObject(cuerpo, deps)
    k = {n: _punto(bvh, uv, *cfg[n]) for n in cfg}
    # el centro del cuerpo va justo en x=0
    for n in ("cadera", "cuello", "cabeza", "coronilla"):
        k[n].x = 0

    datos = bpy.data.armatures.new("ruben")
    arm = bpy.data.objects.new("ruben", datos)
    bpy.context.scene.collection.objects.link(arm)
    bpy.context.view_layer.objects.active = arm
    bpy.ops.object.mode_set(mode="EDIT")
    eb = datos.edit_bones

    def hueso(nombre, cabeza, cola, padre=None):
        b = eb.new(P + nombre)
        b.head, b.tail = cabeza, cola
        if padre:
            b.parent = eb[P + padre]
            b.use_connect = (b.parent.tail - b.head).length < 1e-4
        return b

    cad, cue = k["cadera"], k["cuello"]
    hueso("Hips", cad, cad + Vector((0, 0, 0.06)))
    hueso("Spine", cad + Vector((0, 0, 0.06)), cad.lerp(cue, 0.4), "Hips")
    hueso("Spine1", cad.lerp(cue, 0.4), cad.lerp(cue, 0.7), "Spine")
    hueso("Spine2", cad.lerp(cue, 0.7), cue, "Spine1")
    hueso("Neck", cue, k["cabeza"], "Spine2")
    hueso("Head", k["cabeza"], k["coronilla"], "Neck")

    for lado, s in (("Right", 1), ("Left", -1)):  # el lado izquierdo de la imagen es el derecho del personaje
        def m(p):
            return Vector((p.x * s, p.y, p.z))
        hom, codo, mun, ded = m(k["hombro"]), m(k["codo"]), m(k["muneca"]), m(k["dedos"])
        pie, rod, tob = m(k["pierna"]), m(k["rodilla"]), m(k["tobillo"])
        hueso(lado + "Shoulder", Vector((hom.x * 0.3, hom.y, hom.z - 0.02)), hom, "Spine2")
        hueso(lado + "Arm", hom, codo, lado + "Shoulder")
        hueso(lado + "ForeArm", codo, mun, lado + "Arm")
        # la mano en dos: la palma y los dedos juntos (como un mitón), para que se puedan doblar en los nudillos
        nud = mun.lerp(ded, 0.45)
        hueso(lado + "Hand", mun, nud, lado + "ForeArm")
        hueso(lado + "HandMiddle1", nud, ded, lado + "Hand")
        hueso(lado + "UpLeg", pie, rod, "Hips")
        hueso(lado + "Leg", rod, tob, lado + "UpLeg")
        punta = Vector((tob.x, tob.y - 0.16, max(0.03, tob.z - 0.09)))
        hueso(lado + "Foot", tob, punta, lado + "Leg")
        hueso(lado + "ToeBase", punta, punta + Vector((0, -0.06, 0)), lado + "Foot")
    bpy.ops.object.mode_set(mode="OBJECT")

    # la piel: pesos automáticos (calor). Lo que quede sin peso se pega al hueso más cercano.
    for o in bpy.context.scene.objects:
        o.select_set(o in (cuerpo, arm))
    bpy.context.view_layer.objects.active = arm
    bpy.ops.object.parent_set(type="ARMATURE_AUTO")
    sueltos = _pegar_sueltos(cuerpo, arm)
    print(f"esqueleto: {len(datos.bones)} huesos, {sueltos} vértices pegados a mano")
    for pb in arm.pose.bones:
        pb.rotation_mode = "QUATERNION"
    return arm


def _pegar_sueltos(cuerpo, arm):
    grupos = {g.index: g.name for g in cuerpo.vertex_groups}
    huesos = [(b.name, b.head_local, b.tail_local) for b in arm.data.bones]
    sueltos = 0
    for v in cuerpo.data.vertices:
        if any(g.weight > 0.01 and g.group in grupos for g in v.groups):
            continue
        sueltos += 1
        def dist(h):
            a, b = h[1], h[2]
            t = max(0, min(1, (v.co - a).dot(b - a) / max((b - a).length_squared, 1e-9)))
            return (v.co - a.lerp(b, t)).length
        nombre = min(huesos, key=dist)[0]
        g = cuerpo.vertex_groups.get(nombre) or cuerpo.vertex_groups.new(name=nombre)
        g.add([v.index], 1.0, "REPLACE")
    return sueltos


# ── poses: cada hueso apunta hacia una dirección (x = izquierda del personaje, -y = adelante, z = arriba) ──

def reposo(arm):
    for pb in arm.pose.bones:
        pb.rotation_quaternion = (1, 0, 0, 0)
        pb.location = (0, 0, 0)
        pb.scale = (1, 1, 1)
    bpy.context.view_layer.update()


def apuntar(arm, nombre, direccion):
    pb = arm.pose.bones[P + nombre]
    bpy.context.view_layer.update()
    m = pb.matrix.copy()
    actual = (m.to_3x3() @ Vector((0, 1, 0))).normalized()
    giro = actual.rotation_difference(Vector(direccion).normalized()).to_matrix().to_4x4()
    c = m.translation.copy()
    pb.matrix = Matrix.Translation(c) @ giro @ Matrix.Translation(-c) @ m


def mover(arm, nombre, delta):
    pb = arm.pose.bones[P + nombre]
    bpy.context.view_layer.update()
    pb.matrix = Matrix.Translation(Vector(delta)) @ pb.matrix


def girar(arm, nombre, eje, grados):
    """Gira un hueso sobre su propio largo (para la muñeca o la cabeza que se ladea)."""
    import math
    pb = arm.pose.bones[P + nombre]
    bpy.context.view_layer.update()
    m = pb.matrix.copy()
    c = m.translation.copy()
    pb.matrix = Matrix.Translation(c) @ Matrix.Rotation(math.radians(grados), 4, Vector(eje)) @ Matrix.Translation(-c) @ m


def _frente_local(bone):
    """Lo que en reposo mira hacia adelante (-y), en el espacio del hueso y sin la parte a lo largo de él."""
    f = bone.matrix_local.to_3x3().inverted() @ Vector((0, -1, 0))
    f.y = 0
    return f.normalized()


def frente(arm, nombre):
    """Hacia dónde mira ahora lo que en reposo miraba hacia adelante (la palma, el pliegue del codo)."""
    pb = arm.pose.bones[P + nombre]
    bpy.context.view_layer.update()
    return (pb.matrix.to_3x3() @ _frente_local(pb.bone)).normalized()


def orientar(arm, nombre, eje, adelante):
    """Pone el hueso entero, no solo hacia dónde apunta: su largo hacia `eje` y su frente de reposo hacia `adelante`.
    En el A-pose las palmas miran hacia adelante, así que en un brazo el frente es el pliegue del codo y la palma."""
    pb = arm.pose.bones[P + nombre]
    bpy.context.view_layer.update()
    y = Vector(eje).normalized()
    f = Vector(adelante)
    f = (f - y * f.dot(y)).normalized()
    fl = _frente_local(pb.bone)
    local = Matrix((Vector((0, 1, 0)), fl, Vector((0, 1, 0)).cross(fl))).transposed()
    mundo = Matrix((y, f, y.cross(f))).transposed()
    escala = Matrix.Diagonal(pb.matrix.to_scale()).to_4x4()   # la mano achicada sigue achicada
    pb.matrix = Matrix.Translation(pb.matrix.translation) @ (mundo @ local.transposed()).to_4x4() @ escala


MANO = 0.88   # las manos del modelo salieron grandes: se achican desde la muñeca


def brazo(arm, lado, muneca, dedos, palma, codo, cierra=0.25, gira=0.6):
    """Un brazo puesto por dónde va la muñeca, hacia dónde apuntan los dedos, hacia dónde mira la palma y hacia dónde
    sale el codo (dos huesos, resuelto a mano). El codo dobla como bisagra, siempre hacia el pliegue; el antebrazo gira
    `gira` de lo que falta para que la palma mire donde debe, y la muñeca el resto (así la piel no se retuerce en un punto).
    `cierra` dobla los dedos hacia la palma (radianes): 0 es la mano abierta del modelo, 0.4 relajada, 1 casi puño.
    Si la muñeca no alcanza, el brazo se estira hacia ella."""
    bpy.context.view_layer.update()
    pa, pf = arm.pose.bones[P + lado + "Arm"], arm.pose.bones[P + lado + "ForeArm"]
    l1, l2 = pa.bone.length, pf.bone.length
    hombro = pa.head.copy()
    u = Vector(muneca) - hombro
    d = max(abs(l1 - l2) + 1e-3, min(l1 + l2 - 1e-3, u.length))
    u.normalize()
    a = (l1 * l1 - l2 * l2 + d * d) / (2 * d)
    p = Vector(codo)
    p = (p - u * p.dot(u)).normalized()
    e = hombro + u * a + p * (max(0.0, l1 * l1 - a * a) ** 0.5)
    w = hombro + u * d
    y1, y2 = (e - hombro).normalized(), (w - e).normalized()
    pliegue = y2 - y1 * y2.dot(y1)
    pliegue = pliegue.normalized() if pliegue.length > 1e-3 else -p
    orientar(arm, lado + "Arm", y1, pliegue)
    base = y1.cross(pliegue).cross(y2)   # el pliegue, después de doblar el codo sobre su bisagra
    n = Vector(palma)
    n = (n - y2 * n.dot(y2)).normalized()
    giro = base.angle(n) * (1 if base.cross(n).dot(y2) > 0 else -1)
    orientar(arm, lado + "ForeArm", y2, Quaternion(y2, giro * gira) @ base)
    arm.pose.bones[P + lado + "Hand"].scale = (MANO,) * 3
    orientar(arm, lado + "Hand", dedos, palma)
    y3 = Vector(dedos).normalized()
    n3 = Vector(palma)
    n3 = (n3 - y3 * n3.dot(y3)).normalized()
    orientar(arm, lado + "HandMiddle1", y3 * math.cos(cierra) + n3 * math.sin(cierra), n3 * math.cos(cierra) - y3 * math.sin(cierra))
