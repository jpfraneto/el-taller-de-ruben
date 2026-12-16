#!/usr/bin/env python3
"""El Taller · prueba de «La plata y los números», sin IA ni Telegram.

Lo que prueba: qué cuenta como monto (y qué no: fechas, porcentajes, días, teléfonos, RUTs, folios) · cuánto se puede
redondear al mostrarlo · que un mensaje con plata sin >> CIFRAS no sale · que un monto que no está en el estado no sale ·
que una cifra que cambió tiene que decir la de antes · que si Rubén no lo arregla sale el mensaje seguro.

  python3 servidor/prueba_cifras.py
"""
import json
import os
import sys
import tempfile

AQUI = os.path.dirname(os.path.abspath(__file__))
TMP = tempfile.mkdtemp(prefix="eltaller-cifras-")
os.environ["TALLER_HOME"] = os.path.join(TMP, "ElTaller")
os.environ["TALLER_PRIV"] = os.path.join(TMP, "priv")
sys.path.insert(0, AQUI)
import taller  # noqa: E402

NEGOCIO = os.path.join(TMP, "negocio")
os.makedirs(os.path.join(NEGOCIO, "cuentas", "estado"))
C = {"negocio": {"slug": "prueba", "carpeta": NEGOCIO, "dueno": "Iván"}}
fallas = []


def ok(cond, que):
    print(("  ok   " if cond else "  MAL  ") + que)
    if not cond:
        fallas.append(que)


def valores(texto):
    return [round(f["valor"]) for f in taller.plata_en(texto)]


def estado(cifras, cambios=(), nombre="cuentas/estado/ultimo.json"):
    with open(os.path.join(NEGOCIO, nombre), "w", encoding="utf-8") as f:
        json.dump({"version": "2026-12-16T14:05", "calculado_con": "cuentas/herramientas/estado.py",
                   "cifras": cifras, "cambios": list(cambios)}, f, ensure_ascii=False)
    return nombre


def cifra(id_, valor, nombre=None, unidad="CLP"):
    return {"id": id_, "nombre": nombre or id_, "valor": valor, "unidad": unidad, "definicion": "", "formula": "",
            "fuentes": [], "firmeza": "real"}


print("Qué cuenta como monto")
ok(valores("vence el 20 y son 12.445.755") == [12445755], "12.445.755")
ok(valores("a precio de tienda, $289.990") == [289990], "$289.990")
ok(valores("hoy tienes 9,9 M") == [9900000], "9,9 M")
ok(valores("noviembre es *12,4 millones*") == [12400000], "12,4 millones (con asteriscos)")
ok(valores("son 1,5 millones al mes") == [1500000], "1,5 millones")
ok(valores("unos 500 mil") == [500000], "500 mil")
ok(valores("se deben 14,5 M de IVA") == [14500000], "14,5 M")
ok(valores("cuesta $500") == [500], "$500")
ok(valores("1.000 millones") == [1000000000], "1.000 millones")

print("Qué no")
for t in ("el lunes 21-dic", "el 16/12 a las 12:19", "el IVA es 19 %, o sea el 16%", "30 días de los 4 maestros",
          "llama al 22 395 1115", "RUT 77.316.732-K", "el folio 150916285", "en 2026", "una casa de menos de 1.000 UF",
          "75 m² a buen precio", "pesa 1.108.229 bytes", "la versión 0.21.1", "son 2 de 3 pagos", "Mercado Pago",
          "el saldo está en $0", "hasta 5 trabajadores, 72 litros"):
    ok(valores(t) == [], "nada en «%s»" % t)

print("Redondeo al mostrarlo")
f = taller.plata_en("9,9 M")[0]
ok(taller._calza(f, 9885236) and not taller._calza(f, 9840000), "9,9 M calza con 9.885.236 y no con 9.840.000")
f = taller.plata_en("unos 66 millones")[0]
ok(taller._calza(f, 65990000) and not taller._calza(f, 65400000), "66 millones calza con 65,99 M y no con 65,4 M")
f = taller.plata_en("12.445.755")[0]
ok(taller._calza(f, 12445755.3) and not taller._calza(f, 12445757), "12.445.755 es exacto (±1 peso de redondeo)")
f = taller.plata_en("500 mil")[0]
ok(taller._calza(f, 500400) and not taller._calza(f, 501000), "500 mil calza con 500.400 y no con 501.000")
ok(taller._calza(taller.plata_en("4,6 M")[0], -4600000), "un negativo calza con su monto")

print("La noche del 15-dic (Pato, sin estado)")
pato = ("Iván, respira. Lo seguro que tienes que pagar suma unos *66 millones*: el IVA, terminar el Tiny, el radier. "
        "Te quedan *25,6 millones* para los materiales que faltan, el montaje y tu ganancia.")
p, _ = taller.cifras_problemas(C, pato)
ok(len(p) == 1 and "CIFRAS" in p[0] and "66 millones" in p[0], "sin >> CIFRAS: rebota, nombrando los montos")

print("Con estado")
r = estado([cifra("caja.hoy", 9885236, "Plata en la cuenta hoy"), cifra("sii.debe", 14.52, "Se le debe al SII", "M")])
p, u = taller.cifras_problemas(C, "Hoy tienes *9,9 M* y al SII se le deben 14,5 M.\n>> CIFRAS: %s" % r)
ok(p == [] and [x["id"] for x in u] == ["caja.hoy", "sii.debe"], "los dos montos están en el estado (uno en millones)")
p, _ = taller.cifras_problemas(C, "Te quedan 25,6 M.\n>> CIFRAS: %s" % r)
ok(len(p) == 1 and "25,6 M" in p[0], "un monto que no está en el estado rebota")
p, _ = taller.cifras_problemas(C, "Tienes 9,9 M.\n>> CIFRAS: cuentas/estado/no-existe.json")
ok(any("no existe" in x for x in p), "un estado que no existe rebota")
p, _ = taller.cifras_problemas(C, "Tienes 9,9 M.\n>> CIFRAS: ../../etc/passwd")
ok(any("no existe" in x for x in p), "un estado fuera de la carpeta no vale")
p, _ = taller.cifras_problemas(C, "¿Me mandas la cartola de octubre? Con eso cuadramos el 21-dic.")
ok(p == [], "sin plata no hace falta estado")
p, _ = taller.cifras_problemas(C, "Anotado: 6.390.000 en la cuenta.", dicho="En la cuenta hoy tengo 6.390.000")
ok(p == [], "lo que dijo él mismo pasa sin estado")
p, _ = taller.cifras_problemas(C, ">> CONFIRMAR: pagar 289.990 al proveedor\nTe pregunto antes de pagar.")
ok(p == [], "las líneas >> no se revisan (él no las ve)")

print("Filas con su fuente (CSV)")
with open(os.path.join(NEGOCIO, "cuentas", "libro.csv"), "w", encoding="utf-8") as f:
    f.write("fecha,quien,total,iva,monto_m\n2026-11-30,Comercializadora Forestal,3.858.423,616051,\n"
            "2026-12-21,Brayan,,,10.323\n")
p, u = taller.cifras_problemas(C, "La factura es de 3.858.423, con 616.051 de IVA. Brayan paga 10,3 M.\n>> CIFRAS: cuentas/libro.csv")
ok(p == [] and u == [], "una celda del libro se puede citar (pesos con puntos, sin puntos y en millones)")
p, _ = taller.cifras_problemas(C, "Entre las dos son 4.474.474.\n>> CIFRAS: cuentas/libro.csv")
ok(len(p) == 1, "una suma de celdas no está en el libro: rebota")

print("Lo que ya se dijo")
taller.cifras_recordar(C, [{"id": "caja.hoy", "nombre": "Plata en la cuenta hoy", "valor": 9390000}], "-100")
reg = taller.cifras_enviadas(C)
ok(reg.get("caja.hoy", {}).get("valor") == 9390000, "queda anotado lo que se mandó")
p, _ = taller.cifras_problemas(C, "Hoy tienes 9.885.236.\n>> CIFRAS: %s" % r)
ok(len(p) == 1 and "$9.390.000" in p[0], "cambió y no dice la de antes: rebota")
p, _ = taller.cifras_problemas(C, "Antes te dije 9.390.000; ahora son 9.885.236, porque entraron 495 mil que no "
                                  "estaban en la cartola.\n>> CIFRAS: %s" % estado(
    [cifra("caja.hoy", 9885236), cifra("caja.diferencia", 495236)], [{"id": "caja.hoy", "antes": 9390000, "ahora": 9885236, "porque": "x"}]))
ok(p == [], "cambió y lo dice («antes 9.390.000, ahora 9.885.236»): sale")

print("El bucle (con un Rubén de mentira)")
respuestas = []
taller.pensar = lambda c, mensaje, **k: respuestas.pop(0)
taller.cargar = lambda: C
taller.anotar = lambda *a, **k: None
taller.evento = lambda *a, **k: None
notas = []
taller.encolar = lambda canal, a, rol, mid, texto, **k: notas.append((a, texto, k.get("sistema")))
M = {"canal": "telegram", "a": "-100", "partes": [{"texto": "¿cuánto me queda?"}]}
estado([cifra("caja.hoy", 9885236), cifra("quedan", 25600000)])
respuestas[:] = ["Te quedan 25,6 M.\n>> CIFRAS: cuentas/estado/ultimo.json"]
salio = taller.revisar_cifras(C, M, pato)
ok("25,6 M" in salio and respuestas == [], "rebota una vez y sale lo que Rubén rehizo con su estado")
respuestas[:] = [pato, pato]
ok(taller.revisar_cifras(C, M, pato) == taller.CIFRAS_SEGURO, "si dos veces no lo arregla, sale el mensaje seguro")
ok(len(notas) == 1 and notas[0][2] and taller.CIFRAS_PENDIENTE in notas[0][1], "y le queda la nota de recalcular, para que cumpla")
respuestas[:] = [pato, pato]
taller.revisar_cifras(C, dict(M, sistema=True, partes=[{"texto": notas[0][1]}]), pato)
ok(len(notas) == 1, "si la nota tampoco sale bien, no se encadena otra")

print("\n%s" % ("Todo bien." if not fallas else "%d fallas." % len(fallas)))
sys.exit(1 if fallas else 0)
