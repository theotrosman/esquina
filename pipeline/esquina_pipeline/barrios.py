"""Genera un YAML por barrio de CABA (polígonos oficiales) y por partido del conurbano (AMBA),
a partir de la plantilla `config/ciudades/buenos-aires.yaml`.

    python -m esquina_pipeline barrios          # escribe config/ciudades/caba-*.yaml y amba-*.yaml
    python -m esquina_pipeline ciudad caba-recoleta caba-belgrano   # genera los datos de los que quieras

Solo se escriben los YAML que no existen, así que se pueden editar a mano sin que se pisen.
"""
import copy
import json
import math
import os
import urllib.parse

import yaml

from . import fuentes, texto
from .fuentes import log

URL_BARRIOS = "https://cdn.buenosaires.gob.ar/datosabiertos/datasets/innovacion-transformacion-digital/barrios/barrios.geojson"
LADO_MAX_KM = 3.0  # zona simulada como máximo de 3 × 3 km (corre fluido en el navegador)

# Partido del conurbano → localidad cabecera (donde se centra la zona simulada).
AMBA = {
    "Almirante Brown": "Adrogué", "Avellaneda": "Avellaneda", "Berazategui": "Berazategui",
    "Esteban Echeverría": "Monte Grande", "Ezeiza": "Ezeiza", "Florencio Varela": "Florencio Varela",
    "General San Martín": "San Martín", "Hurlingham": "Hurlingham", "Ituzaingó": "Ituzaingó",
    "José C. Paz": "José C. Paz", "La Matanza": "San Justo", "Lanús": "Lanús", "Lomas de Zamora": "Lomas de Zamora",
    "Malvinas Argentinas": "Los Polvorines", "Merlo": "Merlo", "Moreno": "Moreno", "Morón": "Morón",
    "Quilmes": "Quilmes", "San Fernando": "San Fernando", "San Isidro": "San Isidro", "San Miguel": "San Miguel",
    "Tigre": "Tigre", "Tres de Febrero": "Caseros", "Vicente López": "Olivos",
}

# Palermo ya está configurado como `buenos-aires.yaml`.
YA_CONFIGURADOS = {"palermo"}


def _slug(nombre):
    return texto.normalizar(nombre).replace(" ", "-")


def _centroide(anillo):
    """Centroide del polígono ponderado por área (no el promedio de vértices, que se sesga hacia
    los bordes con más detalle)."""
    a = cx = cy = 0.0
    for (x1, y1), (x2, y2) in zip(anillo, anillo[1:] + anillo[:1]):
        f = x1 * y2 - x2 * y1
        a += f
        cx += (x1 + x2) * f
        cy += (y1 + y2) * f
    if abs(a) < 1e-12:
        return sum(p[0] for p in anillo) / len(anillo), sum(p[1] for p in anillo) / len(anillo)
    return cx / (3 * a), cy / (3 * a)


def _bbox_recortado(xs, ys, cx, cy):
    """Bbox del polígono, recortado a LADO_MAX_KM alrededor del centro si es más grande."""
    dlon = LADO_MAX_KM / 2 / (111.32 * math.cos(math.radians(cy)))
    dlat = LADO_MAX_KM / 2 / 110.54
    return [round(max(min(xs), cx - dlon), 4), round(max(min(ys), cy - dlat), 4),
            round(min(max(xs), cx + dlon), 4), round(min(max(ys), cy + dlat), 4)]


def _config(plantilla, cid, nombre_ciudad, zona, bbox, alias, oficial_caba):
    c = copy.deepcopy(plantilla)
    c["id"] = cid
    c["nombre"] = nombre_ciudad
    c["zona"] = {"nombre": zona, "bbox": bbox}
    n = c.setdefault("noticias", {})
    n["alias"] = alias
    n["excluir"] = []
    n["consultas_google_news"] = ["%s %s" % (a, "Buenos Aires" if oficial_caba else "provincia de Buenos Aires") for a in alias[:2]]
    n["feeds"] = plantilla.get("noticias", {}).get("feeds", [])
    if not oficial_caba:
        # Tejido Urbano, habilitaciones y usos del suelo son datos de CABA: en el conurbano se usa OSM.
        c["edificios"] = {"fuente": "osm"}
        c.pop("habilitaciones", None)
        c.pop("usos_suelo", None)
        c.pop("entorno", None)
    return c


def generar(dir_config):
    with open(os.path.join(dir_config, "ciudades", "buenos-aires.yaml"), encoding="utf-8") as f:
        plantilla = yaml.safe_load(f)
    escritos = []
    indice = []

    geo = fuentes.descargar_json(URL_BARRIOS)
    for feat in geo["features"]:
        nombre = feat["properties"]["nombre"].title()
        anillo = feat["geometry"]["coordinates"][0] if feat["geometry"]["type"] == "Polygon" else feat["geometry"]["coordinates"][0][0]
        xs = [p[0] for p in anillo]
        ys = [p[1] for p in anillo]
        cx, cy = _centroide(anillo)
        slug = _slug(nombre)
        cid = "buenos-aires" if slug in YA_CONFIGURADOS else "caba-" + slug
        indice.append({"id": cid, "nombre": nombre, "tipo": "barrio", "lon": round(cx, 5), "lat": round(cy, 5),
                       "contorno": [[round(x, 5), round(y, 5)] for x, y in anillo[::max(1, len(anillo) // 80)]]})
        if slug in YA_CONFIGURADOS:
            continue
        ruta = os.path.join(dir_config, "ciudades", cid + ".yaml")
        if os.path.exists(ruta):
            continue
        cfg = _config(plantilla, cid, "Buenos Aires", nombre, _bbox_recortado(xs, ys, cx, cy), [nombre], True)
        with open(ruta, "w", encoding="utf-8") as f:
            f.write("# Generado por `python -m esquina_pipeline barrios`. Editalo libremente.\n")
            yaml.safe_dump(cfg, f, allow_unicode=True, sort_keys=False)
        escritos.append(cid)

    for partido, cabecera in AMBA.items():
        try:
            d = fuentes.descargar_json(
                "https://apis.datos.gob.ar/georef/api/localidades?provincia=06&max=1&campos=centroide&nombre=%s&departamento=%s"
                % (urllib.parse.quote(cabecera), urllib.parse.quote(partido)))
            c = d["localidades"][0]["centroide"]
        except Exception as e:  # noqa: BLE001
            log("sin centroide para", partido, e)
            continue
        cx, cy = c["lon"], c["lat"]
        cid = "amba-" + _slug(partido)
        indice.append({"id": cid, "nombre": partido, "tipo": "partido", "lon": round(cx, 5), "lat": round(cy, 5)})
        ruta = os.path.join(dir_config, "ciudades", cid + ".yaml")
        if os.path.exists(ruta):
            continue
        lado = 1.25 / 2  # 2,5 km alrededor de la cabecera
        bbox = _bbox_recortado([cx - 1, cx + 1], [cy - 1, cy + 1], cx, cy)
        bbox = [round(cx - lado / (111.32 * math.cos(math.radians(cy))) * 2, 4), round(cy - lado / 110.54 * 2, 4),
                round(cx + lado / (111.32 * math.cos(math.radians(cy))) * 2, 4), round(cy + lado / 110.54 * 2, 4)]
        cfg = _config(plantilla, cid, partido, "Centro de " + cabecera, bbox, [cabecera, partido], False)
        with open(ruta, "w", encoding="utf-8") as f:
            f.write("# Generado por `python -m esquina_pipeline barrios`. Editalo libremente.\n")
            yaml.safe_dump(cfg, f, allow_unicode=True, sort_keys=False)
        escritos.append(cid)

    log("YAML nuevos:", len(escritos), "· total en el índice:", len(indice))
    return indice


# ------------------------------------------------------------------ todo el país y los limítrofes
PAISES = {"AR": "Argentina", "UY": "Uruguay", "CL": "Chile", "PY": "Paraguay", "BO": "Bolivia", "BR": "Brasil"}
SERVIDORES = ["https://maps.mail.ru/osm/tools/overpass/api/interpreter", "https://overpass-api.de/api/interpreter",
              "https://overpass.kumi.systems/api/interpreter"]


def _poblacion(tags):
    try:
        return int(str(tags.get("population", "0")).replace(".", "").replace(",", "").split()[0])
    except (ValueError, IndexError):
        return 0


def _zona(cx, cy, lado_km):
    dlon = lado_km / 2 / (111.32 * math.cos(math.radians(cy)))
    dlat = lado_km / 2 / 110.54
    return [round(cx - dlon, 4), round(cy - dlat, 4), round(cx + dlon, 4), round(cy + dlat, 4)]


def _provincia_cercana(lon, lat, deps):
    mejor = min(deps, key=lambda d: (d["lon"] - lon) ** 2 + (d["lat"] - lat) ** 2) if deps else None
    return mejor["provincia"] if mejor else "Argentina"


def ciudades_osm(iso, minimo):
    q = ('[out:json][timeout:300];area["ISO3166-1"="%s"][admin_level=2]->.p;'
         'node["place"~"^(city|town)$"]["name"](area.p);out;') % iso
    lugares = []
    for e in fuentes.overpass(q, SERVIDORES).get("elements", []):
        pob = _poblacion(e.get("tags", {}))
        if pob >= minimo:
            lugares.append({"n": e["tags"]["name"], "lon": e["lon"], "lat": e["lat"], "pob": pob})
    lugares.sort(key=lambda l: -l["pob"])
    return lugares


def barrios_de_ciudad(lon, lat, radio_m=9000, maximo=30):
    q = ('[out:json][timeout:120];node["place"~"^(suburb|quarter|neighbourhood)$"]["name"](around:%d,%f,%f);out;'
         % (radio_m, lat, lon))
    salida, vistos = [], set()
    for e in fuentes.overpass(q, SERVIDORES).get("elements", []):
        n = e["tags"]["name"]
        if n not in vistos:
            vistos.add(n)
            salida.append({"n": n, "lon": e["lon"], "lat": e["lat"], "suburb": e["tags"]["place"] == "suburb"})
    salida.sort(key=lambda b: not b["suburb"])
    return salida[:maximo]


def _escribir(dir_config, cid, cfg):
    ruta = os.path.join(dir_config, "ciudades", cid + ".yaml")
    if os.path.exists(ruta):
        return False
    with open(ruta, "w", encoding="utf-8") as f:
        f.write("# Generado por `python -m esquina_pipeline argentina|limitrofes`. Editalo libremente.\n")
        yaml.safe_dump(cfg, f, allow_unicode=True, sort_keys=False)
    return True


def generar_pais_entero(dir_config, dir_data, iso="AR", minimo=10000, ciudades_con_barrios=12):
    """Crea un YAML por ciudad/pueblo con población >= `minimo` (OSM) y, para las ciudades más grandes,
    uno por barrio (place=suburb). Devuelve la cola de ids en orden de prioridad (más poblado primero)."""
    with open(os.path.join(dir_config, "ciudades", "buenos-aires.yaml"), encoding="utf-8") as f:
        plantilla = yaml.safe_load(f)
    deps = []
    ruta_deps = os.path.join(dir_data, "argentina", "departamentos.json")
    if iso == "AR" and os.path.exists(ruta_deps):
        with open(ruta_deps, encoding="utf-8") as f:
            deps = json.load(f)["departamentos"]
    pais = PAISES[iso]
    cola, nuevos = [], 0
    lugares = ciudades_osm(iso, minimo)
    log(pais, ": ciudades y pueblos con población >= %d:" % minimo, len(lugares))
    for i, l in enumerate(lugares):
        # El AMBA ya está cubierto por barrios de CABA y partidos.
        if iso == "AR" and -58.75 < l["lon"] < -58.2 and -34.85 < l["lat"] < -34.45:
            continue
        grupo = _provincia_cercana(l["lon"], l["lat"], deps) if iso == "AR" else pais
        prefijo = iso.lower() + "-" + _slug(grupo)[:20] + "-"
        if i < ciudades_con_barrios:
            for b in barrios_de_ciudad(l["lon"], l["lat"]):
                cid = prefijo + _slug(l["n"])[:20] + "-" + _slug(b["n"])[:30]
                cfg = _config(plantilla, cid, l["n"], b["n"], _zona(b["lon"], b["lat"], 2.2), [b["n"], l["n"]], False)
                cfg["grupo"] = grupo
                nuevos += _escribir(dir_config, cid, cfg)
                cola.append(cid)
        cid = prefijo + _slug(l["n"])[:40]
        cfg = _config(plantilla, cid, l["n"], "Centro de " + l["n"], _zona(l["lon"], l["lat"], 2.5), [l["n"]], False)
        cfg["grupo"] = grupo
        if iso != "AR":
            cfg["pais"] = pais.lower()
        nuevos += _escribir(dir_config, cid, cfg)
        cola.append(cid)
    log(pais, ": YAML nuevos", nuevos, "· en cola", len(cola))
    return cola
