# A pretend owner's computer for e2e/plan.spec.ts: what servidor/taller.py does for Rubén's reels (oir_video, the >> REELS
# line → reels_enlace, and GET /app/e/<link> → app_plan), on this machine, with a scratch PRIV (TALLER_PRIV) and folder (NODO).
#   python nodo_falso.py plan '<what goes after >> REELS:>'   → prints the message with the link
#   python nodo_falso.py                                   → serves /app/e/ on 127.0.0.1:4799
import sys, json, os
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "servidor"))
import taller as t
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
c = t.cargar()
c["negocio"].update(slug="prueba", carpeta=os.environ["NODO"]); c["direccion"] = {"url": "http://127.0.0.1:4799"}; c["reels_telefono"] = True
c["editor_url"] = "http://127.0.0.1:5199/editar/"
if sys.argv[1:2] == ["plan"]:
    print(t.reels_enlace(c, sys.argv[2]))
    sys.exit()
class H(BaseHTTPRequestHandler):
    def do_GET(self):
        import urllib.parse
        u = urllib.parse.urlparse(self.path)
        if u.path.startswith("/app/e/"):
            return t.app_plan(self, u.path.rsplit("/", 1)[1])
        self.send_response(404); self.end_headers()
    def log_message(self, *a): pass
ThreadingHTTPServer(("127.0.0.1", 4799), H).serve_forever()
