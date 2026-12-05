import os
import sys
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

from esquina_pipeline import geo  # noqa: E402


class TestGeo(unittest.TestCase):
    def test_distancia(self):
        self.assertAlmostEqual(geo.distancia_m([0, 0], [0, 1]), 111195, delta=200)

    def test_simplificar_conserva_extremos_y_quita_colineales(self):
        linea = [[0, 0], [1, 0.0001], [2, 0], [3, 5], [4, 0]]
        s = geo.simplificar(linea, 0.01)
        self.assertEqual(s[0], [0, 0])
        self.assertEqual(s[-1], [4, 0])
        self.assertNotIn([1, 0.0001], s)
        self.assertIn([3, 5], s)

    def test_unir_tramos_invierte_los_que_hacen_falta(self):
        tramos = [[[1, 0], [0, 0]], [[1, 0], [2, 0]], [[3, 0], [2, 0]]]
        self.assertEqual(geo.unir_tramos(tramos), [[[0, 0], [1, 0], [2, 0], [3, 0]]])

    def test_unir_tramos_corta_en_saltos(self):
        self.assertEqual(len(geo.unir_tramos([[[0, 0], [1, 0]], [[5, 5], [6, 6]]])), 2)

    def test_encadenar_partes_desordenadas(self):
        partes = [[[2, 0], [3, 0]], [[0, 0], [1, 0]], [[1.001, 0], [2, 0]]]
        lineas = geo.encadenar(partes, 0.01)
        self.assertEqual(len(lineas), 1)
        xs = [p[0] for p in lineas[0]]
        self.assertEqual(sorted(xs), xs if xs[0] < xs[-1] else sorted(xs, reverse=True))
        self.assertEqual({xs[0], xs[-1]}, {0, 3})


if __name__ == "__main__":
    unittest.main()


class TestBarriosYParcelas(unittest.TestCase):
    def test_norm_smp(self):
        from esquina_pipeline.edificios import norm_smp
        self.assertEqual(norm_smp("087-006A-015"), "87-6A-15")
        self.assertEqual(norm_smp("35-63-7"), norm_smp("035-063-007"))

    def test_centroide_ponderado_por_area(self):
        from esquina_pipeline.barrios import _centroide
        # Cuadrado de 0..2 con muchos vértices en un borde: el promedio se sesga, el centroide no.
        anillo = [[0, 0], [2, 0], [2, 2]] + [[x / 10, 2] for x in range(19, 0, -1)] + [[0, 2]]
        cx, cy = _centroide(anillo)
        self.assertAlmostEqual(cx, 1, places=6)
        self.assertAlmostEqual(cy, 1, places=6)
