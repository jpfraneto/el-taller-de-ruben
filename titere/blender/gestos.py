"""Los gestos de Rubén, escritos a mano en vez de bajados de Mixamo: sentado a la mesa, escribir, pensar, café, saludar.

Cada pose dice hacia dónde apunta cada hueso (x = izquierda del personaje, -y = hacia adelante, z = arriba), así sirven
para cualquier personaje que tenga el esqueleto de esqueleto.py, sea del tamaño que sea. Un clip es una lista de
(cuadro, pose) a 30 cuadros por segundo; Blender suaviza entre medio.

La mesa está a MESA m del suelo, y su borde a BORDE m delante de la cadera (la web pone la mesa ahí).
"""
import math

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


def sentado(arm, inclina=0.06, cabeza=(0, -0.08, 1), respira=0.0, ladeo=0.0, cadera=0.0, torso=0.0, mira=0.0, brazos=None):
    """La pose base: sentado en un tronco, la espalda un poco hacia la mesa. `cadera`, `torso` y `mira` lo giran hacia
    su izquierda (grados): el cuerpo entero, el pecho y la cabeza. `brazos` cambia uno o los dos brazos (ver brazo() en
    esqueleto.py)."""
    reposo(arm)
    mover(arm, "Hips", (0, 0.03, SIENTA))
    if cadera:
        girar(arm, "Hips", (0, 0, 1), cadera)
    # se inclina hacia donde mira la cadera
    g = math.radians(cadera)
    ade = Vector((math.sin(g), -math.cos(g), 0))
    apuntar(arm, "Spine", ade * inclina * 0.6 + Vector((0, 0, 1)))
    apuntar(arm, "Spine1", ade * inclina + Vector((0, 0, 1)))
    apuntar(arm, "Spine2", ade * (inclina * 1.2 + respira) + Vector((0, 0, 1)))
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
# hacia dónde los dedos, hacia dónde mira la palma, hacia dónde sale el codo y cuánto se doblan los dedos. El puño de
# la manga es grueso: la muñeca va unos 7 cm sobre la mesa para que la manga apoye encima y no la atraviese.

def en_la_mesa(s, adentro=0.0):
    """Los antebrazos sobre la mesa, las palmas abajo, las manos hacia el centro y los dedos sueltos."""
    return dict(muneca=(s * (0.165 - adentro), -0.29, MESA + 0.066), dedos=(-s * 0.6, -0.8, -0.12),
                palma=(-s * 0.1, 0, -1), codo=(s, 0.35, -0.6), cierra=0.45)


# el teclado visto desde Rubén: hacia el fondo (lejos de él) y a lo ancho (hacia su derecha). El laptop está girado
# 0.38 rad (Escena.jsx), así que el fondo apunta un poco hacia su izquierda.
FONDO = Vector((0.371, -0.929, 0))
ANCHO = Vector((-0.929, -0.371, 0))


def escribir(s, toca=0.0, corre=0.0):
    """Una mano en el teclado: los dedos en las teclas y la muñeca apoyada delante del laptop. `toca` (0 a 1) baja los
    dedos a una tecla; `corre` mueve la mano a lo ancho del teclado (metros)."""
    teclas = TECLADO + ANCHO * ((0.06 if s == DER else -0.06) + corre)
    m = teclas - FONDO * 0.13
    return dict(muneca=(m.x, m.y, MESA + 0.065 + toca * 0.006), dedos=FONDO + Vector((0, 0, -0.35)),
                palma=(0, 0, -1), codo=(s, 0.5 if s == DER else 0.0, -0.6), cierra=0.42 + toca * 0.3)


# el café: la taza va en la mesa a la derecha, la mano la toma por el costado (la palma hacia la taza, los dedos la rodean)
AGARRA = dict(muneca=(DER * 0.34, -0.29, MESA + 0.065), dedos=(0.25, -1, 0), palma=(1, 0, 0), codo=(DER, 0.2, -0.6), cierra=0.45)
VA_A_LA_TAZA = dict(muneca=(DER * 0.26, -0.27, MESA + 0.12), dedos=(0.1, -1, -0.2), palma=(0.6, 0, -0.8), codo=(DER, 0.2, -0.6), cierra=0.15)
SUBE = dict(muneca=(DER * 0.2, -0.27, 0.98), dedos=(0.1, -0.95, 0.3), palma=(1, 0, 0), codo=(DER, 0.1, -1), cierra=0.45)
# a la boca: la taza (al lado de la palma) frente a la boca, ladeada hacia él; la boca está a ~1.2 m y 18 cm adelante
A_LA_BOCA = dict(muneca=(DER * 0.075, -0.19, 1.135), dedos=(0, -0.89, 0.45), palma=(1, 0, 0), codo=(DER * 0.7, 0.1, -1), cierra=0.45)
# pensar: el codo en el borde de la mesa y el mentón (~1.1 m, bajo la barba) sobre el puño suelto
AL_MENTON = dict(muneca=(DER * 0.085, -0.11, 1.03), dedos=(0.78, -0.1, 0.62), palma=(0, 0.2, 1), codo=(DER * 0.6, -0.1, -1), cierra=0.75)


def saluda(lado):
    """La mano arriba, abierta, la palma hacia el visitante; `lado` (-1 a 1) la mueve de un lado al otro."""
    return dict(muneca=(DER * 0.37 + DER * lado * 0.05, -0.1, 1.24), dedos=(DER * lado * 0.35, -0.08, 1),
                palma=(0, -1, 0), codo=(DER, 0.25, -1), cierra=0.05)


# trabajar: el cuerpo vuelto hacia el laptop; cada mano toca teclas a su ritmo (cuadros de cada toque, en 72)
TOQUES = {DER: (5, 13, 25, 31, 47, 58, 66), IZQ: (9, 18, 22, 38, 44, 54, 62)}


def _toca(s, f):
    return max([0.0] + [1 - abs(f - t) / 3 for t in TOQUES[s] if abs(f - t) < 3])


def clips():
    """{nombre: [(cuadro, función que pone la pose)]}. El primero y el último de un clip en loop son iguales."""
    c = {}
    c["quieto"] = [
        (0, lambda a: sentado(a)),
        (50, lambda a: sentado(a, respira=0.035, cabeza=(0.04, -0.04, 1))),
        (95, lambda a: sentado(a, respira=0.01, cabeza=(-0.03, -0.1, 1), ladeo=0.03)),
        (140, lambda a: sentado(a)),
    ]
    c["trabajar"] = []
    for f in range(0, 73, 3):
        ida = math.sin(f / 72 * 2 * math.pi)   # la mano derecha va y vuelve por el teclado, la cabeza la sigue apenas
        c["trabajar"].append((f, (lambda f, ida: lambda a: sentado(
            a, inclina=0.14, cabeza=(0, -0.24, 1), cadera=14, torso=18, mira=4 + ida * 2, respira=0.01 * ida, brazos={
                "Right": escribir(DER, _toca(DER, f), corre=0.02 * ida), "Left": escribir(IZQ, _toca(IZQ, f))}))(f, ida)))
    c["pensar"] = [
        (0, lambda a: sentado(a, cabeza=(-0.1, -0.04, 1), ladeo=-0.06, brazos={"Right": AL_MENTON})),
        (60, lambda a: sentado(a, cabeza=(-0.16, 0.0, 1), ladeo=-0.1, brazos={"Right": AL_MENTON})),
        (120, lambda a: sentado(a, cabeza=(-0.1, -0.04, 1), ladeo=-0.06, brazos={"Right": AL_MENTON})),
    ]
    # la mano se levanta, va abierta a la taza, la toma, la sube y la lleva a la boca (y vuelve igual): sin arrastrarse
    # por la mesa ni atravesarla
    c["cafe"] = [
        (0, lambda a: sentado(a)),
        (9, lambda a: sentado(a, brazos={"Right": VA_A_LA_TAZA})),
        (18, lambda a: sentado(a, brazos={"Right": AGARRA})),
        (30, lambda a: sentado(a, cabeza=(0, -0.04, 1), brazos={"Right": SUBE})),
        (42, lambda a: sentado(a, cabeza=(0, 0.02, 1), brazos={"Right": A_LA_BOCA})),
        (78, lambda a: sentado(a, cabeza=(0, 0.16, 1), brazos={"Right": A_LA_BOCA})),
        (89, lambda a: sentado(a, cabeza=(0, -0.04, 1), brazos={"Right": SUBE})),
        (100, lambda a: sentado(a, brazos={"Right": AGARRA})),
        (109, lambda a: sentado(a, brazos={"Right": VA_A_LA_TAZA})),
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
                if pb.name.endswith("Hand"):   # las manos van achicadas (esqueleto.MANO)
                    pb.keyframe_insert("scale", frame=cuadro, group=pb.name)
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
    p = arm.matrix_world @ pb.head.lerp(pb.tail, 0.85) + frente(arm, "RightHand") * separa
    arm.animation_data.action = None
    return Vector(p)
