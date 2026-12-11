"""Los gestos de Rubén, escritos a mano en vez de bajados de Mixamo: sentado a la mesa, escribir, pensar, café, saludar.

Cada pose dice hacia dónde apunta cada hueso (x = izquierda del personaje, -y = hacia adelante, z = arriba), así sirven
para cualquier personaje que tenga el esqueleto de esqueleto.py, sea del tamaño que sea. Un clip es una lista de
(cuadro, pose) a 30 cuadros por segundo; Blender suaviza entre medio.

La mesa está a MESA m del suelo, y su borde a BORDE m delante de la cadera (la web pone la mesa ahí).
"""
import bpy
from mathutils import Vector

from esqueleto import P, apuntar, brazo, frente, girar, mover, reposo

MESA = 0.76
BORDE = 0.12
FPS = 30
DER, IZQ = -1, 1   # el lado derecho del personaje queda en -x
# Cuánto baja la cadera al sentarse. Con -0.25 los hombros quedaban a 15 cm de la mesa y los antebrazos (con el puño
# de chiporro, unos 7 cm de radio) no cabían encima: se hundían en la mesa.
SIENTA = -0.18
# el teclado del laptop (la web lo pone ahí: Escena.jsx, <Laptop>), relativo a la cadera
TECLADO = Vector((0.33, -0.43, MESA + 0.02))


def sentado(arm, inclina=0.06, cabeza=(0, -0.08, 1), respira=0.0, ladeo=0.0, torso=0.0, mira=0.0, brazos=None):
    """La pose base: sentado en un tronco, la espalda un poco hacia la mesa. `torso` y `mira` giran el pecho y la
    cabeza hacia su izquierda (grados). `brazos` cambia uno o los dos brazos (ver brazo() en esqueleto.py)."""
    reposo(arm)
    mover(arm, "Hips", (0, 0.03, SIENTA))
    apuntar(arm, "Spine", (0, -inclina * 0.6, 1))
    apuntar(arm, "Spine1", (0, -inclina, 1))
    apuntar(arm, "Spine2", (0, -inclina * 1.2 - respira, 1))
    if torso:
        girar(arm, "Spine1", (0, 0, 1), torso * 0.45)
        girar(arm, "Spine2", (0, 0, 1), torso * 0.55)
    apuntar(arm, "Neck", (ladeo * 0.4, -0.06, 1))
    apuntar(arm, "Head", (cabeza[0] + ladeo, cabeza[1], cabeza[2]))
    if mira:
        girar(arm, "Head", (0, 0, 1), mira)
    for lado, s in (("Right", DER), ("Left", IZQ)):
        apuntar(arm, lado + "UpLeg", (s * 0.16, -1, -0.04))
        apuntar(arm, lado + "Leg", (s * 0.03, 0.06, -1))
        apuntar(arm, lado + "Foot", (s * 0.05, -1, -0.45))
        apuntar(arm, lado + "ToeBase", (0, -1, 0))
    brazos = brazos or {}
    for lado, s in (("Right", DER), ("Left", IZQ)):
        brazo(arm, lado, **(brazos.get(lado) or en_la_mesa(s)))


# Los brazos: dónde va la muñeca (x = izquierda del personaje, -y = adelante, z = arriba, en metros desde el suelo),
# hacia dónde los dedos, hacia dónde mira la palma y hacia dónde sale el codo. El puño de la manga es grueso: la muñeca
# va unos 7 cm sobre la mesa para que la manga apoye encima y no la atraviese.

def en_la_mesa(s, adentro=0.0):
    """Los antebrazos sobre la mesa, las palmas abajo y las manos un poco hacia el centro."""
    return dict(muneca=(s * (0.15 - adentro), -0.30, MESA + 0.068), dedos=(-s * 0.3, -1, -0.15),
                palma=(-s * 0.12, 0, -1), codo=(s, 0.35, -0.6))


def escribir(s, fase):
    """Las manos en el teclado del laptop; `fase` (-1 a 1) sube una mano y baja la otra."""
    t = TECLADO + Vector((-0.09, 0.05, 0)) if s == DER else TECLADO + Vector((0.07, 0.0, 0))
    return dict(muneca=(t.x - 0.04, t.y + 0.12, MESA + 0.07 + fase * 0.012), dedos=(0.3, -1, -0.32 - fase * 0.25),
                palma=(0.1, 0, -1), codo=(s, 0.3, -0.5))


# el café: la taza va en la mesa a la derecha, la mano la toma por el costado (la palma hacia la taza)
AGARRA = dict(muneca=(DER * 0.34, -0.29, MESA + 0.065), dedos=(0.25, -1, 0), palma=(1, 0, 0), codo=(DER, 0.2, -0.6))
# a la boca: la taza (al lado de la palma) frente a la boca, ladeada hacia él; la boca está a ~1.2 m y 18 cm adelante
A_LA_BOCA = dict(muneca=(DER * 0.075, -0.19, 1.135), dedos=(0, -0.89, 0.45), palma=(1, 0, 0), codo=(DER * 0.7, 0.1, -1))
# pensar: el codo en el borde de la mesa y el mentón (~1.1 m, bajo la barba) sobre la palma
AL_MENTON = dict(muneca=(DER * 0.085, -0.11, 1.03), dedos=(0.78, -0.1, 0.62), palma=(0, 0.2, 1), codo=(DER * 0.6, -0.1, -1))


def saluda(lado):
    """La mano arriba, la palma hacia el visitante; `lado` (-1 a 1) la mueve de un lado al otro."""
    return dict(muneca=(DER * 0.37 + DER * lado * 0.05, -0.1, 1.24), dedos=(DER * lado * 0.35, -0.08, 1),
                palma=(0, -1, 0), codo=(DER, 0.25, -1))


def clips():
    """{nombre: [(cuadro, función que pone la pose)]}. El primero y el último de un clip en loop son iguales."""
    c = {}
    c["quieto"] = [
        (0, lambda a: sentado(a)),
        (50, lambda a: sentado(a, respira=0.035, cabeza=(0.04, -0.04, 1))),
        (95, lambda a: sentado(a, respira=0.01, cabeza=(-0.03, -0.1, 1), ladeo=0.03)),
        (140, lambda a: sentado(a)),
    ]
    c["trabajar"] = [(f, (lambda fase: lambda a: sentado(a, inclina=0.16, cabeza=(0, -0.32, 1), torso=16, mira=18, brazos={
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


def mano_derecha(arm, accion, cuadro, separa=0.0):
    """Dónde queda la mano derecha (centro de la palma) en ese cuadro del clip; con `separa`, ese tanto más allá de la
    palma (el centro de lo que agarra)."""
    arm.animation_data.action = accion
    bpy.context.scene.frame_set(cuadro)
    pb = arm.pose.bones[P + "RightHand"]
    p = arm.matrix_world @ pb.head.lerp(pb.tail, 0.45) + frente(arm, "RightHand") * separa
    arm.animation_data.action = None
    return Vector(p)
