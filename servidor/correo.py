#!/usr/bin/env python3
"""El Taller · el correo de Ruben mientras trabaja: lo que el dueño escribe durante una tarea larga le llega a Ruben
sin esperar a que termine, y Ruben le puede escribir antes de terminar (por ejemplo, para preguntarle si para).

Una carpeta por negocio (<negocio>/.conversaciones/correo, fuera de git), que el servidor y Ruben comparten:
  entrantes/  el servidor deja aquí cada mensaje nuevo del dueño (ya con sus audios pasados a texto)
  leidos/     lo que Ruben ya vio (el servidor no se lo vuelve a mandar como mensaje aparte)
  salida/     lo que Ruben quiere decirle al dueño ahora: el servidor lo manda al tiro y lo borra

Uso:  correo.py hook <carpeta>     como hook de Claude Code (PostToolUse): después de cada paso, si el dueño escribió,
                                   se lo pasa a Ruben como contexto
      correo.py leer <carpeta>     lo mismo, a mano (para una IA sin hooks): muestra lo nuevo y lo marca leído
      correo.py decir <carpeta> <texto>   le manda <texto> al dueño ahora, sin terminar la tarea
"""
import json
import os
import sys
import time


def nuevos(carpeta):
    """Los mensajes que el dueño mandó y Ruben no ha visto; quedan marcados como vistos."""
    ent, lei = os.path.join(carpeta, "entrantes"), os.path.join(carpeta, "leidos")
    try:
        nombres = sorted(x for x in os.listdir(ent) if x.endswith(".txt"))
    except OSError:
        return []
    os.makedirs(lei, exist_ok=True)
    out = []
    for n in nombres:
        try:
            with open(os.path.join(ent, n), encoding="utf-8") as f:
                out.append(f.read().strip())
            os.replace(os.path.join(ent, n), os.path.join(lei, n))
        except OSError:
            continue
    return [x for x in out if x]


def nota(textos):
    """Lo del dueño, como algo que él escribió; lo de El Taller (empieza con "[El Taller]", como el aviso de que se acaba
    el tiempo), tal cual."""
    taller = [t for t in textos if t.startswith("[El Taller]")]
    textos = [t for t in textos if not t.startswith("[El Taller]")]
    return "\n\n".join(taller + ([_nota(textos)] if textos else []))


def _nota(textos):
    return ("[El Taller] Mientras trabajabas, el dueño te escribió:\n\n%s\n\n"
            "Tenlo en cuenta en lo que estás haciendo y contéstalo en tu respuesta final. Si cambia lo que te pidió o "
            "no sabes si quiere que sigas, pregúntaselo ahora (correo.py decir) y sigue con lo que no dependa de eso. "
            "Parar o seguir lo decide él: no dejes la tarea por tu cuenta." % "\n\n".join("«%s»" % t for t in textos))


def main(args):
    if len(args) < 2:
        print(__doc__, file=sys.stderr)
        return 2
    orden, carpeta = args[0], args[1]
    if orden == "hook":
        try:
            json.load(sys.stdin)  # lo que manda Claude Code: no se usa, pero se lee para no dejarlo colgando
        except ValueError:
            pass
        textos = nuevos(carpeta)
        if textos:
            print(json.dumps({"hookSpecificOutput": {"hookEventName": "PostToolUse", "additionalContext": nota(textos)}},
                             ensure_ascii=False))
        return 0
    if orden == "leer":
        textos = nuevos(carpeta)
        print(nota(textos) if textos else "El dueño no ha escrito nada nuevo.")
        return 0
    if orden == "decir" and len(args) > 2:
        sal = os.path.join(carpeta, "salida")
        os.makedirs(sal, exist_ok=True)
        tmp = os.path.join(sal, ".%d.tmp" % os.getpid())
        with open(tmp, "w", encoding="utf-8") as f:
            f.write(" ".join(args[2:]).strip())
        os.replace(tmp, os.path.join(sal, "%.6f.txt" % time.time()))
        print("Se lo mandé al dueño. Su respuesta te va a llegar sola mientras trabajas (o con correo.py leer).")
        return 0
    print(__doc__, file=sys.stderr)
    return 2


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
