"""CLI del pipeline de datos.

    python -m esquina_pipeline pais                 # INDEC + Vialidad + SUBE
    python -m esquina_pipeline ciudad buenos-aires  # OSM + contexto censal
    python -m esquina_pipeline todo                 # país + todas las ciudades

Los resultados van a web/data/<id>/ y la configuración compilada a web/data/regiones.json.
"""
import datetime
import glob
import json
import os
import sys

import yaml

from . import ciudad, pais
from .fuentes import RAIZ, log

CONFIG = os.path.join(RAIZ, "config")
DATA = os.path.join(RAIZ, "web", "data")


def leer_yaml(ruta):
    with open(ruta, encoding="utf-8") as f:
        return yaml.safe_load(f)


def config_pais():
    return leer_yaml(os.path.join(CONFIG, "pais.yaml"))


def configs_ciudades():
    return [leer_yaml(r) for r in sorted(glob.glob(os.path.join(CONFIG, "ciudades", "*.yaml")))]


def escribir_regiones():
    """Compila todos los YAML a un único JSON que lee la web (el navegador no parsea YAML)."""
    p = config_pais()
    regiones = {
        "generado": datetime.date.today().isoformat(),
        "pais": p,
        "ciudades": [c for c in configs_ciudades()
                     if os.path.exists(os.path.join(DATA, c["id"], "calles.json"))],
    }
    pais.guardar(os.path.join(DATA, "regiones.json"), regiones)


def main(argv):
    if not argv or argv[0] in ("-h", "--help"):
        print(__doc__)
        return 0
    cmd = argv[0]
    p = config_pais()
    salida_pais = os.path.join(DATA, p["id"])
    if cmd in ("pais", "todo"):
        log("== país:", p["nombre"])
        pais.construir(p, salida_pais)
    if cmd in ("ciudad", "todo"):
        ids = argv[1:] if cmd == "ciudad" else [c["id"] for c in configs_ciudades()]
        if not ids:
            print("Indicá el id de la ciudad (archivo config/ciudades/<id>.yaml)")
            return 1
        for cid in ids:
            cfg = leer_yaml(os.path.join(CONFIG, "ciudades", cid + ".yaml"))
            log("== ciudad:", cfg["nombre"], "·", cfg["zona"]["nombre"])
            ciudad.construir(cfg, os.path.join(DATA, cid), salida_pais)
    if cmd not in ("pais", "ciudad", "todo", "config"):
        print("Comando desconocido:", cmd)
        return 1
    escribir_regiones()
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
