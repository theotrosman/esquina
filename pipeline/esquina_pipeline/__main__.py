"""CLI del pipeline de datos.

    python -m esquina_pipeline pais                 # INDEC + Vialidad + SUBE (pesado: ~400 MB de censo)
    python -m esquina_pipeline sube                 # solo refresca SUBE (diario)
    python -m esquina_pipeline ciudad [id ...]      # OSM + edificios + contexto censal (semanal)
          [--sin-edificios]                         #   reutiliza edificios.json si ya existe
    python -m esquina_pipeline vivo                 # noticias + clima (cada 3 horas)
    python -m esquina_pipeline todo                 # todo lo anterior
    python -m esquina_pipeline config               # solo recompila los YAML
    python -m esquina_pipeline barrios              # crea un YAML por barrio de CABA y partido del AMBA
    python -m esquina_pipeline cola                 # arma config/cola.txt: CABA, AMBA, Argentina, limítrofes
    python -m esquina_pipeline extras [id ...] [--faltantes]   # servicios, delitos, escuelas y ciclovías
    python -m esquina_pipeline reporte              # prueba de datos: docs/reporte.md + gráficos SVG

Los resultados van a web/data/<id>/ y la configuración compilada a web/data/regiones.json.
"""
import datetime
import glob
import json
import os
import sys

import yaml

from . import barrios, ciudad, clima, noticias, pais, reporte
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
    ciudades = []
    for c in configs_ciudades():
        dir_c = os.path.join(DATA, c["id"])
        if not os.path.exists(os.path.join(dir_c, "calles.json")):
            continue
        # La config completa va al lado de los datos; en el índice solo lo necesario para listar y volar.
        pais.guardar(os.path.join(dir_c, "config.json"), c)
        ciudades.append({"id": c["id"], "nombre": c["nombre"], "zona": c["zona"], "vista": c.get("vista"),
                         "grupo": c.get("grupo") or ("Ciudad de Buenos Aires" if c["id"].startswith("caba-") or c["id"] == "buenos-aires"
                                                     else "Conurbano" if c["id"].startswith("amba-") else c["nombre"])})
    regiones = {"generado": datetime.date.today().isoformat(), "pais": p, "ciudades": ciudades}
    pais.guardar(os.path.join(DATA, "regiones.json"), regiones)


def actualizar_vivo(p, salida_pais):
    """Noticias y clima: lo que cambia todo el tiempo. Cada fuente falla por separado."""
    try:
        pais.guardar(os.path.join(salida_pais, "noticias.json"), noticias.actualizar_pais(p, salida_pais))
    except Exception as e:  # noqa: BLE001
        log("noticias del país falló:", e)
    # Con cientos de zonas, cada corrida actualiza las N con noticias más viejas (rotación).
    def antiguedad(cfg):
        d = os.path.join(DATA, cfg["id"], "noticias.json")
        try:
            with open(d, encoding="utf-8") as f:
                return json.load(f).get("actualizado", "")
        except (OSError, ValueError):
            return ""
    con_datos = [c for c in configs_ciudades() if os.path.exists(os.path.join(DATA, c["id"], "calles.json"))]
    maximo = int(os.environ.get("ESQUINA_MAX_VIVO", "25"))
    for cfg in sorted(con_datos, key=antiguedad)[:maximo]:
        dir_c = os.path.join(DATA, cfg["id"])
        try:
            pais.guardar(os.path.join(dir_c, "noticias.json"), noticias.actualizar_ciudad(cfg, dir_c, p))
        except Exception as e:  # noqa: BLE001
            log("noticias de", cfg["id"], "falló:", e)
        try:
            bbox = cfg["zona"]["bbox"]
            pais.guardar(os.path.join(dir_c, "clima.json"),
                         clima.actual((bbox[0] + bbox[2]) / 2, (bbox[1] + bbox[3]) / 2))
        except Exception as e:  # noqa: BLE001
            log("clima de", cfg["id"], "falló:", e)


def armar_cola():
    """Orden de generación: CABA → conurbano → resto de Argentina → países limítrofes (por población)."""
    caba = sorted(c["id"] for c in configs_ciudades() if c["id"].startswith("caba-") or c["id"] == "buenos-aires")
    amba = sorted(c["id"] for c in configs_ciudades() if c["id"].startswith("amba-"))
    cola = caba + amba
    for iso, minimo in (("AR", 10000), ("UY", 20000), ("PY", 30000), ("BO", 50000), ("CL", 50000), ("BR", 200000)):
        try:
            cola += barrios.generar_pais_entero(CONFIG, DATA, iso, minimo, ciudades_con_barrios=12 if iso == "AR" else 2)
        except Exception as e:  # noqa: BLE001
            log("no se pudo armar la cola de", iso, e)
    vistos, final = set(), []
    for c in cola:
        if c not in vistos:
            vistos.add(c)
            final.append(c)
    with open(os.path.join(CONFIG, "cola.txt"), "w", encoding="utf-8") as f:
        f.write("\n".join(final) + "\n")
    log("cola: %d zonas en config/cola.txt" % len(final))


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
    if cmd not in ("pais", "sube", "ciudad", "vivo", "todo", "config", "barrios", "reporte", "cola", "mundo", "extras"):
        print("Comando desconocido:", cmd)
        return 1
    if cmd in ("pais", "todo", "mundo"):
        pais.mundo(os.path.join(DATA, "mundo.json"))
    if cmd in ("pais", "todo"):
        log("== país:", p["nombre"])
        pais.construir(p, salida_pais)
    if cmd == "sube":
        pais.guardar(os.path.join(salida_pais, "sube.json"), pais.sube(p["fuentes"]["sube"]))
    if cmd in ("ciudad", "todo"):
        banderas = [a for a in argv[1:] if a.startswith("--")]
        ids = [a for a in argv[1:] if not a.startswith("--")] if cmd == "ciudad" else []
        ids = ids or [c["id"] for c in configs_ciudades()]
        if "--solo-existentes" in banderas:
            ids = [i for i in ids if os.path.exists(os.path.join(DATA, i, "calles.json"))]
            # Rotación: las N con datos de OSM más viejos.
            ids.sort(key=lambda i: os.path.getmtime(os.path.join(DATA, i, "meta.json"))
                     if os.path.exists(os.path.join(DATA, i, "meta.json")) else 0)
            ids = ids[:int(os.environ.get("ESQUINA_MAX_CIUDADES", "20"))]
        for cid in ids:
            cfg = leer_yaml(os.path.join(CONFIG, "ciudades", cid + ".yaml"))
            log("== ciudad:", cfg["nombre"], "·", cfg["zona"]["nombre"])
            ciudad.construir(cfg, os.path.join(DATA, cid), salida_pais,
                             con_edificios="--sin-edificios" not in banderas, cfg_pais=p)
    if cmd == "extras":
        # Solo los datos extra (servicios, delitos, escuelas, ciclovías) de zonas que ya tienen datos.
        from . import ciudad as _c, extras as _x
        ids = [a for a in argv[1:] if not a.startswith("--")] or [c["id"] for c in configs_ciudades()]
        for cid in ids:
            dir_c = os.path.join(DATA, cid)
            if not os.path.exists(os.path.join(dir_c, "calles.json")):
                continue
            if "--faltantes" in argv and os.path.exists(os.path.join(dir_c, "extras.json")):
                continue
            cfg = leer_yaml(os.path.join(CONFIG, "ciudades", cid + ".yaml"))
            log("== extras:", cid)
            _x.construir(cfg, cfg["zona"]["bbox"], _c._bbox_overpass(cfg["zona"]["bbox"]), dir_c, pais.guardar, p)
    if cmd in ("barrios", "cola"):
        pais.guardar(os.path.join(DATA, "barrios.json"), {"barrios": barrios.generar(CONFIG)})
    if cmd == "cola":
        armar_cola()
    if cmd in ("vivo", "todo"):
        log("== noticias y clima")
        actualizar_vivo(p, salida_pais)
    if cmd in ("reporte", "vivo", "todo"):
        reporte.generar(DATA, RAIZ)
    escribir_regiones()
    escribir_estado(cmd)
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
