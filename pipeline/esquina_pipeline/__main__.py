"""CLI del pipeline de datos.

    python -m esquina_pipeline pais                 # INDEC + Vialidad + SUBE (pesado: ~400 MB de censo)
    python -m esquina_pipeline sube                 # solo refresca SUBE (diario)
    python -m esquina_pipeline ciudad [id ...]      # OSM + edificios + contexto censal (semanal)
          [--sin-edificios]                         #   reutiliza edificios.json si ya existe
    python -m esquina_pipeline vivo                 # noticias + clima (cada 3 horas)
    python -m esquina_pipeline todo                 # todo lo anterior
    python -m esquina_pipeline config               # solo recompila los YAML

Los resultados van a web/data/<id>/ y la configuración compilada a web/data/regiones.json.
"""
import datetime
import glob
import json
import os
import sys

import yaml

from . import ciudad, clima, noticias, pais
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


def actualizar_vivo(p, salida_pais):
    """Noticias y clima: lo que cambia todo el tiempo. Cada fuente falla por separado."""
    try:
        pais.guardar(os.path.join(salida_pais, "noticias.json"), noticias.actualizar_pais(p, salida_pais))
    except Exception as e:  # noqa: BLE001
        log("noticias del país falló:", e)
    for cfg in configs_ciudades():
        dir_c = os.path.join(DATA, cfg["id"])
        if not os.path.exists(os.path.join(dir_c, "calles.json")):
            continue
        try:
            pais.guardar(os.path.join(dir_c, "noticias.json"), noticias.actualizar_ciudad(cfg, dir_c))
        except Exception as e:  # noqa: BLE001
            log("noticias de", cfg["id"], "falló:", e)
        try:
            bbox = cfg["zona"]["bbox"]
            pais.guardar(os.path.join(dir_c, "clima.json"),
                         clima.actual((bbox[0] + bbox[2]) / 2, (bbox[1] + bbox[3]) / 2))
        except Exception as e:  # noqa: BLE001
            log("clima de", cfg["id"], "falló:", e)


def escribir_estado(cmd):
    """Registro de cuándo se actualizó cada cosa (lo muestra la web)."""
    ruta = os.path.join(DATA, "estado.json")
    estado = {}
    if os.path.exists(ruta):
        with open(ruta, encoding="utf-8") as f:
            estado = json.load(f)
    ahora = datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%MZ")
    for clave in {"pais": ["pais", "sube"], "sube": ["sube"], "ciudad": ["ciudades"], "vivo": ["noticias", "clima"],
                  "todo": ["pais", "sube", "ciudades", "noticias", "clima"]}.get(cmd, []):
        estado[clave] = ahora
    pais.guardar(ruta, estado)


def main(argv):
    if not argv or argv[0] in ("-h", "--help"):
        print(__doc__)
        return 0
    cmd = argv[0]
    p = config_pais()
    salida_pais = os.path.join(DATA, p["id"])
    if cmd not in ("pais", "sube", "ciudad", "vivo", "todo", "config"):
        print("Comando desconocido:", cmd)
        return 1
    if cmd in ("pais", "todo"):
        log("== país:", p["nombre"])
        pais.construir(p, salida_pais)
    if cmd == "sube":
        pais.guardar(os.path.join(salida_pais, "sube.json"), pais.sube(p["fuentes"]["sube"]))
    if cmd in ("ciudad", "todo"):
        banderas = [a for a in argv[1:] if a.startswith("--")]
        ids = [a for a in argv[1:] if not a.startswith("--")] if cmd == "ciudad" else []
        ids = ids or [c["id"] for c in configs_ciudades()]
        for cid in ids:
            cfg = leer_yaml(os.path.join(CONFIG, "ciudades", cid + ".yaml"))
            log("== ciudad:", cfg["nombre"], "·", cfg["zona"]["nombre"])
            ciudad.construir(cfg, os.path.join(DATA, cid), salida_pais,
                             con_edificios="--sin-edificios" not in banderas)
    if cmd in ("vivo", "todo"):
        log("== noticias y clima")
        actualizar_vivo(p, salida_pais)
    escribir_regiones()
    escribir_estado(cmd)
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
