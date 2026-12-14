"""Pruebas sin red ni créditos. python3 -m unittest discover -s servidor -p test_higgsfield.py"""
import tempfile
import unittest
from pathlib import Path
from unittest import mock

import higgsfield as hf


class Prueba(unittest.TestCase):
    def setUp(self):
        carpeta = tempfile.TemporaryDirectory()
        self.addCleanup(carpeta.cleanup)
        self.d = Path(carpeta.name)
        self.h = hf.Higgsfield(self.d)
        self.h.ruta.touch()
        self.m = dict(canal="whatsapp", a="uno", rol="dueno", partes=[dict(texto="higgsfield saldo")])
        self.chat = hf.chat_id(self.m)
        fake = mock.patch.object(hf.Higgsfield, "datos")
        self.datos = fake.start()
        self.addCleanup(fake.stop)
        self.datos.return_value = dict(cost={"credits_exact": 7}, quote_ref="quote:una")

    def presupuesto(self, musica=False):
        cmd = ">> HIGGSFIELD " + ("MUSICA " if musica else "") + "5: Entre planetas"
        r = hf.propuesta(self.d, self.m, cmd)
        self.assertIn("7 créditos", r)
        self.datos.assert_called_once()
        self.assertEqual(self.datos.call_args.args[0], "estimate_audio_cost" if musica else "estimate_video_cost")
        self.datos.reset_mock()
        return r.split("GENERAR ")[1][:8]

    def test_una_vez(self):
        codigo = self.presupuesto()
        self.datos.return_value = {"results": [{"id": "el-id"}]}
        self.assertIsNone(self.h.generar(codigo, self.chat))
        self.assertTrue(self.h.generar(codigo, self.chat))
        self.datos.assert_called_once_with("generate_video", params={"ref": "quote:una"})

    def test_sin_reintentar_si_falla(self):
        codigo = self.presupuesto(True)
        self.datos.side_effect = TimeoutError
        with self.assertRaises(TimeoutError):
            self.h.generar(codigo, self.chat)
        self.assertTrue(self.h.generar(codigo, self.chat))
        self.datos.assert_called_once_with("generate_audio", params={"ref": "quote:una"})

    def test_fuera_del_chat(self):
        codigo = self.presupuesto()
        for chat in [["app", "uno"], ["whatsapp", "dos"]]:
            with self.assertRaises(ValueError):
                self.h.generar(codigo, chat)
        with mock.patch.object(hf.time, "time", return_value=10**11):
            self.assertIn("venció", self.h.generar(codigo, self.chat))
        self.datos.assert_not_called()

    def test_no_es_dueno(self):
        for caso in [dict(rol="cliente"), dict(rol="prueba"), dict(sistema=True),
                     dict(canal="telegram", a="-1234"), dict(canal="instagram")]:
            m = {**self.m, **caso}
            self.assertIsNone(hf.comando(self.d, self.d, m, print))
            self.assertFalse(hf.propuesta(self.d, m, ">> HIGGSFIELD 5: una toma"))
        self.datos.assert_not_called()

    def test_soportar_estado(self):
        codigo = self.presupuesto()
        self.datos.side_effect = [{"results": [{"id": "abc"}]},
                                  {"generation": {"id": "abc", "status": "in_progress"}},
                                  {"generation": {"id": "abc", "status": "completed", "results": {"rawUrl": "url"}}}]
        self.h.generar(codigo, self.chat)
        self.assertIn("ESTADO", self.h.resultado(codigo, self.chat, self.d))
        with mock.patch.object(hf, "descargar", return_value="prueba.mp4"):
            self.assertIn(">> ARCHIVO: prueba.mp4", self.h.resultado(codigo, self.chat, self.d))

    def test_validar_url_y_carpeta(self):
        for url in ["https://localhost/a", "file:///privado", "https://example.com/a", "http://x.cloudfront.net/a"]:
            with self.assertRaises(ValueError):
                hf.descargar(url, self.d, "fa110000", "video")
        with self.assertRaises(ValueError):
            self.h.pedido("../otro")
        self.h.cotizar("no", 666, self.chat)
        self.datos.assert_not_called()

    def test_requiere_orden_literal(self):
        codigo = self.presupuesto()
        for texto in ["sí", "Te dije GENERAR " + codigo, "GENERAR " + codigo + " y publícalo"]:
            self.m["partes"][0]["texto"] = texto
            self.assertIsNone(hf.comando(self.d, self.d, self.m, print))
        self.datos.assert_not_called()
