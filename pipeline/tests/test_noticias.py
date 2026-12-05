import collections
import datetime as dt
import os
import sys
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

from esquina_pipeline import noticias, texto  # noqa: E402


def nomenclador():
    return {
        "zona": {"palermo": {"n": "Palermo", "lon": 0, "lat": 0, "tipo": "zona"}},
        "lugares": {"jardin botanico": {"n": "Jardín Botánico", "lon": 1, "lat": 1, "tipo": "parque"}},
        "calles": {
            "santa fe": {"n": "Santa Fe", "lon": 2, "lat": 2, "tipo": "calle"},
            "scalabrini ortiz": {"n": "Scalabrini Ortiz", "lon": 3, "lat": 3, "tipo": "calle"},
        },
        "cruces": {("santa fe", "scalabrini ortiz"): {"lon": 9, "lat": 9}},
        "excluir": ["martin palermo"],
        "descartar_si": [" chile "],
    }


class TestTexto(unittest.TestCase):
    def test_normalizar(self):
        self.assertEqual(texto.normalizar("<b>Corte en Av. Santa Fe</b> &amp; Ñandú"), "corte en av santa fe nandu")

    def test_categorias_y_tono(self):
        n = texto.normalizar("Corte de tránsito y choque en la autopista: inauguran desvío")
        self.assertEqual(texto.categorias(n)[0], "transito")
        self.assertEqual(texto.tono(["inaugura", "choque", "corte"]), round(-1 / 3, 2))

    def test_buscar_frases_prefiere_la_mas_larga(self):
        n = "abrio un local en palermo soho"
        self.assertEqual(texto.buscar_frases(n, ["palermo", "palermo soho"]), ["palermo soho"])

    def test_log_odds_detecta_el_termino_nuevo(self):
        fondo = collections.Counter({"dolar": 50, "subte": 50})
        foco = collections.Counter({"dolar": 5, "tormenta": 30})
        self.assertEqual(texto.log_odds(foco, fondo)[0][0], "tormenta")


class TestGeolocalizar(unittest.TestCase):
    def test_cruce_exacto(self):
        n = texto.normalizar("Choque en Santa Fe y Scalabrini Ortiz, en Palermo")
        lugares = noticias.geolocalizar(n, nomenclador())
        self.assertEqual(lugares[0]["lon"], 9)

    def test_calle_sola_sin_zona_no_ubica(self):
        # "Santa Fe" sin mencionar Palermo puede ser la provincia: no se ubica.
        self.assertEqual(noticias.geolocalizar(texto.normalizar("Lluvias en Santa Fe"), nomenclador()), [])

    def test_lugar_inequivoco_ubica_sin_zona(self):
        r = noticias.geolocalizar(texto.normalizar("Reabre el Jardín Botánico"), nomenclador())
        self.assertEqual(r[0]["n"], "Jardín Botánico")

    def test_homonimos_excluidos(self):
        self.assertEqual(noticias.geolocalizar(texto.normalizar("Martín Palermo dirige hoy"), nomenclador()), [])
        self.assertEqual(noticias.geolocalizar(texto.normalizar("Palermo, Chile: corte de luz"), nomenclador()), [])

    def test_pais_ignora_calles_con_nombre_de_provincia(self):
        nom = {"lugares": {"corrientes": {"n": "Corrientes", "lon": 0, "lat": 0}}, "excluir": []}
        self.assertEqual(noticias.geolocalizar_pais(texto.normalizar("Teatros de la avenida Corrientes"), nom), [])
        self.assertEqual(len(noticias.geolocalizar_pais(texto.normalizar("Inundaciones en Corrientes"), nom)), 1)


class TestProcesar(unittest.TestCase):
    def test_deduplica_titulares_casi_iguales(self):
        ahora = dt.datetime.now(dt.timezone.utc)
        items = [
            {"titulo": "Corte total en avenida Santa Fe por obras en Palermo", "link": "https://a/1", "fecha": ahora,
             "descripcion": "", "fuente": "A"},
            {"titulo": "Corte total en avenida Santa Fe por obras en Palermo hoy", "link": "https://b/2", "fecha": ahora,
             "descripcion": "", "fuente": "B"},
        ]
        r = noticias.procesar(items, nomenclador())
        self.assertEqual(len(r), 1)
        self.assertIn("transito", r[0]["cat"])
        self.assertTrue(r[0]["lugares"])


if __name__ == "__main__":
    unittest.main()
