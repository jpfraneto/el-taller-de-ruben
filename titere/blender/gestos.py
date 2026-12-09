"""Los gestos de Rubén, escritos a mano en vez de bajados de Mixamo: sentado a la mesa, escribir, pensar, café, saludar.

Cada pose dice hacia dónde apunta cada hueso (x = izquierda del personaje, -y = hacia adelante, z = arriba), así sirven
para cualquier personaje que tenga el esqueleto de esqueleto.py, sea del tamaño que sea. Un clip es una lista de
(cuadro, pose) a 30 cuadros por segundo; Blender suaviza entre medio.

La mesa está a MESA m del suelo, y su borde a BORDE m delante de la cadera (la web pone la mesa ahí).
"""
import bpy
from mathutils import Vector

from esqueleto import P, apuntar, mover, reposo

MESA = 0.76
BORDE = 0.12
FPS = 30
DER, IZQ = -1, 1   # el lado derecho del personaje queda en -x


def sentado(arm, inclina=0.06, cabeza=(0, -0.08, 1), respira=0.0, ladeo=0.0, brazos=None):
    """La pose base: sentado en un tronco, la espalda un poco hacia la mesa. `brazos` cambia uno o los dos brazos."""
    reposo(arm)
    mover(arm, "Hips", (0, 0.03, -0.25))
    apuntar(arm, "Spine", (0, -inclina * 0.6, 1))
    apuntar(arm, "Spine1", (0, -inclina, 1))
    apuntar(arm, "Spine2", (0, -inclina * 1.2 - respira, 1))
    apuntar(arm, "Neck", (ladeo * 0.4, -0.06, 1))
    apuntar(arm, "Head", (cabeza[0] + ladeo, cabeza[1], cabeza[2]))
    for lado, s in (("Right", DER), ("Left", IZQ)):
        apuntar(arm, lado + "UpLeg", (s * 0.16, -1, -0.04))
        apuntar(arm, lado + "Leg", (s * 0.03, 0.06, -1))
        apuntar(arm, lado + "Foot", (s * 0.05, -1, -0.45))
        apuntar(arm, lado + "ToeBase", (0, -1, 0))
    brazos = brazos or {}
    for lado, s in (("Right", DER), ("Left", IZQ)):
        pose = brazos.get(lado) or en_la_mesa(s)
        for parte, d in zip(("Arm", "ForeArm", "Hand"), pose):
            apuntar(arm, lado + parte, d)


def en_la_mesa(s, adentro=0.0, alto=0.0):
    """Antebrazos sobre la mesa, las manos hacia el centro."""
    return ((s * 0.22, -0.55, -0.8), (-s * (0.38 + adentro), -0.92, 0.02 + alto), (-s * 0.2, -1, -0.12 + alto * 2))


def escribir(s, fase):
    """Las manos sobre el teclado; `fase` sube una y baja la otra."""
    return ((s * 0.2, -0.6, -0.78), (-s * 0.3, -0.95, 0.06 + fase * 0.05), (-s * 0.12, -1, -0.28 + fase * 0.3))


AGARRA = ((DER * 0.42, -0.62, -0.62), (DER * 0.02, -1, -0.02), (DER * 0.05, -1, -0.05))
A_LA_BOCA = ((DER * 0.28, -0.72, -0.3), (-DER * 0.5, -0.35, 1), (-DER * 0.6, -0.55, 0.5))
AL_MENTON = ((DER * 0.42, -0.5, -0.66), (-DER * 0.3, -0.3, 0.8), (-DER * 0.9, -0.25, 0.3))


def saluda(lado):
    return ((DER * 0.75, -0.25, 0.5), (DER * lado * 0.45, -0.2, 1), (DER * lado * 0.5, -0.15, 1))


def clips():
    """{nombre: [(cuadro, función que pone la pose)]}. El primero y el último de un clip en loop son iguales."""
    c = {}
    c["quieto"] = [
        (0, lambda a: sentado(a)),
        (50, lambda a: sentado(a, respira=0.035, cabeza=(0.04, -0.04, 1))),
        (95, lambda a: sentado(a, respira=0.01, cabeza=(-0.03, -0.1, 1), ladeo=0.03)),
        (140, lambda a: sentado(a)),
    ]
    c["trabajar"] = [(f, (lambda fase: lambda a: sentado(a, inclina=0.12, cabeza=(0, -0.32, 1), brazos={
        "Right": escribir(DER, fase), "Left": escribir(IZQ, -fase)}))(fase))
        for f, fase in ((0, 0), (4, 1), (8, -0.6), (12, 0.8), (16, -1), (21, 0.3), (25, 1), (29, -0.8), (33, 0.5),
                        (38, -0.9), (42, 0.2), (48, 0))]
    c["pensar"] = [
        (0, lambda a: sentado(a, cabeza=(-0.1, -0.04, 1), ladeo=-0.06, brazos={"Right": AL_MENTON})),
        (60, lambda a: sentado(a, cabeza=(-0.16, 0.0, 1), ladeo=-0.1, brazos={"Right": AL_MENTON})),
        (120, lambda a: sentado(a, cabeza=(-0.1, -0.04, 1), ladeo=-0.06, brazos={"Right": AL_MENTON})),
    ]
    c["cafe"] = [
        (0, lambda a: sentado(a)),
        (18, lambda a: sentado(a, brazos={"Right": AGARRA})),
        (42, lambda a: sentado(a, cabeza=(0, 0.02, 1), brazos={"Right": A_LA_BOCA})),
        (78, lambda a: sentado(a, cabeza=(0, 0.16, 1), brazos={"Right": A_LA_BOCA})),
        (100, lambda a: sentado(a, brazos={"Right": AGARRA})),
        (120, lambda a: sentado(a)),
    ]
    c["saludar"] = [(0, lambda a: sentado(a)), (14, lambda a: sentado(a, cabeza=(0, 0, 1), brazos={"Right": saluda(0)}))]
    for i, f in enumerate(range(22, 70, 8)):
        c["saludar"].append((f, (lambda l: lambda a: sentado(a, cabeza=(0, 0, 1), ladeo=-l * 0.03, brazos={"Right": saluda(l)}))(1 if i % 2 else -1)))
    c["saludar"] += [(78, lambda a: sentado(a, cabeza=(0, 0, 1), brazos={"Right": saluda(0)})), (96, lambda a: sentado(a))]
    return c


# cuándo la mano derecha toma la taza de la mesa y cuándo la suelta (cuadros del clip «cafe»)
TAZA = {"toma": 18, "suelta": 100}


def grabar(arm):
    """Crea una acción por clip y las deja en pistas NLA (el exportador de glTF las saca como clips separados)."""
    arm.animation_data_create()
    acciones = {}
    for nombre, claves in clips().items():
        acc = bpy.data.actions.new(nombre)
        acc.use_fake_user = True
        arm.animation_data.action = acc
        previo = {}
        for cuadro, pose in claves:
            pose(arm)
            for pb in arm.pose.bones:
                q = pb.rotation_quaternion.copy()
                if pb.name in previo and previo[pb.name].dot(q) < 0:   # que no dé la vuelta larga
                    q.negate()
                    pb.rotation_quaternion = q
                previo[pb.name] = q
                pb.keyframe_insert("rotation_quaternion", frame=cuadro, group=pb.name)
            arm.pose.bones[P + "Hips"].keyframe_insert("location", frame=cuadro, group=P + "Hips")
        acciones[nombre] = acc
    arm.animation_data.action = None
    for nombre, acc in acciones.items():
        pista = arm.animation_data.nla_tracks.new()
        pista.name = nombre
        pista.strips.new(nombre, 0, acc)
        pista.mute = True
    reposo(arm)
    return acciones


def mano_derecha(arm, accion, cuadro):
    """Dónde queda la mano derecha (centro de la palma) en ese cuadro del clip."""
    arm.animation_data.action = accion
    bpy.context.scene.frame_set(cuadro)
    pb = arm.pose.bones[P + "RightHand"]
    p = arm.matrix_world @ pb.head.lerp(pb.tail, 0.45)
    arm.animation_data.action = None
    return Vector(p)
