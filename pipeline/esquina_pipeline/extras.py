"""Datos extra por zona, para el análisis de ciencia de datos.

- En cualquier lugar (OpenStreetMap): paradas de colectivo, bancos y cajeros, salud, policía,
  bicicleteros y escuelas.
- En CABA (datos abiertos de la Ciudad): delitos con tipo y franja horaria, establecimientos
  educativos oficiales y ciclovías.

Las fuentes de CABA están en `config/pais.yaml` (`extras_caba`) y se aplican a las zonas cuyo
recuadro cae dentro de la Ciudad. Los archivos grandes se procesan una sola vez y quedan en `.cache/`.
"""
import csv
import json
import os
import re

from . import fuentes, geo
from .fuentes import CACHE, log

LIMITES_CABA = [-58.535, -34.706, -58.335, -34.526]

SERVICIOS_OSM = {
    "paradas": 'node["highway"="bus_stop"]',
    "bancos": 'nwr["amenity"~"^(bank|atm)$"]',
    "salud": 'nwr["amenity"~"^(hospital|clinic|doctors|dentist)$"]',
    "policia": 'nwr["amenity"="police"]',
    "bici": 'nwr["amenity"~"^(bicycle_parking|bicycle_rental)$"]',
    "escuelas_osm": 'nwr["amenity"~"^(school|kindergarten|university|college)$"]',
}


def _en_caba(bbox):
    return bbox[0] >= LIMITES_CABA[0] and bbox[2] <= LIMITES_CABA[2] and bbox[1] >= LIMITES_CABA[1] and bbox[3] <= LIMITES_CABA[3]


def _dentro(lon, lat, bbox):
    return bbox[0] <= lon <= bbox[2] and bbox[1] <= lat <= bbox[3]


def servicios_osm(cfg, bb):
    partes = "".join("%s(%s);" % (q, bb) for q in SERVICIOS_OSM.values())
    q = "[out:json][timeout:180];(%s);out center tags;" % partes
    salida = {k: [] for k in SERVICIOS_OSM}
    for e in fuentes.overpass(q, cfg["osm"]["servidores"]).get("elements", []):
        tags = e.get("tags", {})
        lon = e.get("lon", e.get("center", {}).get("lon"))
        lat = e.get("lat", e.get("center", {}).get("lat"))
        if lon is None:
            continue
        a = tags.get("amenity", "")
        if tags.get("highway") == "bus_stop":
            clave = "paradas"
        elif a in ("bank", "atm"):
            clave = "bancos"
        elif a in ("hospital", "clinic", "doctors", "dentist"):
            clave = "salud"
        elif a == "police":
            clave = "policia"
        elif a in ("bicycle_parking", "bicycle_rental"):
            clave = "bici"
        elif a in ("school", "kindergarten", "university", "college"):
            clave = "escuelas_osm"
        else:
            continue
        salida[clave].append([round(lon, 6), round(lat, 6)])
    return salida


# ---------------------------------------------------------------- CABA: delitos (procesado una vez)
_DELITOS = None


def _coordenada(v):
    """El Excel trae las coordenadas sin punto decimal (-3472624758 = -34.72624758) y con una cantidad
    variable de dígitos. En Argentina latitud y longitud tienen dos dígitos enteros."""
    try:
        x = float(str(v).replace(",", "."))
    except (TypeError, ValueError):
        return None
    if x == 0:
        return None
    if abs(x) <= 180:
        return x
    digitos = str(int(abs(x)))
    return (-1 if x < 0 else 1) * float(digitos[:2] + "." + digitos[2:])


def _delitos_caba(url):
    """Lista [lon, lat, tipo, franja] de todos los delitos con ubicación. Se cachea en JSON."""
    global _DELITOS
    if _DELITOS is not None:
        return _DELITOS
    cache = os.path.join(CACHE, "delitos_" + re.sub(r"\W", "_", url[-20:]) + ".json")
    if os.path.exists(cache):
        with open(cache, encoding="utf-8") as f:
            _DELITOS = json.load(f)
        return _DELITOS
    import openpyxl  # solo hace falta la primera vez
    ruta = fuentes.descargar(url, ".xlsx", timeout=600)
    filas = openpyxl.load_workbook(ruta, read_only=True).active.iter_rows(values_only=True)
    cab = [str(c).lower() for c in next(filas)]
    i_lat, i_lon, i_tipo, i_franja = cab.index("latitud"), cab.index("longitud"), cab.index("tipo"), cab.index("franja")
    salida = []
    for fila in filas:
        lat = _coordenada(fila[i_lat])
        lon = _coordenada(fila[i_lon])
        if lat is None or lon is None:
            continue
        if lat == 0 or lon == 0:
            continue
        try:
            franja = int(fila[i_franja])
        except (TypeError, ValueError):
            franja = -1
        salida.append([round(lon, 5), round(lat, 5), str(fila[i_tipo] or ""), franja])
    with open(cache, "w", encoding="utf-8") as f:
        json.dump(salida, f)
    _DELITOS = salida
    log("delitos con ubicación:", len(salida))
    return salida


def escuelas_caba(url, bbox):
    ruta = fuentes.descargar(url, ".csv", timeout=300)
    salida = []
    with open(ruta, encoding="utf-8-sig", errors="replace") as f:
        for fila in csv.DictReader(f):
            m = re.search(r"POINT \(([-\d.]+) ([-\d.]+)\)", fila.get("geometry", ""))
            if not m:
                continue
            lon, lat = float(m.group(1)), float(m.group(2))
            if _dentro(lon, lat, bbox):
                salida.append([round(lon, 6), round(lat, 6), (fila.get("nivel_moda") or "")[:40]])
    return salida


def ciclovias_caba(url, bbox):
    d = fuentes.descargar_json(url, timeout=300)
    salida = []
    for f in d.get("features", []):
        g = f.get("geometry") or {}
        lineas = g.get("coordinates", []) if g.get("type") == "MultiLineString" else [g.get("coordinates", [])]
        for l in lineas:
            if l and any(_dentro(p[0], p[1], bbox) for p in l):
                salida.append(geo.redondear([p[:2] for p in l], 6))
    return salida


def construir(cfg, bbox, bb, salida_dir, guardar, cfg_pais=None):
    datos = {}
    try:
        datos.update(servicios_osm(cfg, bb))
    except Exception as e:  # noqa: BLE001
        log("servicios OSM no disponibles:", e)
    caba = (cfg_pais or {}).get("extras_caba") or {}
    if caba and _en_caba(bbox):
        try:
            tipos = []
            delitos = []
            for lon, lat, tipo, franja in _delitos_caba(caba["delitos"]):
                if _dentro(lon, lat, bbox):
                    if tipo not in tipos:
                        tipos.append(tipo)
                    delitos.append([lon, lat, tipos.index(tipo), franja])
            datos["delitos"] = {"anio": caba.get("delitos_anio"), "tipos": tipos, "d": delitos}
        except Exception as e:  # noqa: BLE001
            log("delitos no disponibles:", e)
        try:
            datos["escuelas"] = escuelas_caba(caba["escuelas"], bbox)
        except Exception as e:  # noqa: BLE001
            log("escuelas no disponibles:", e)
        try:
            datos["ciclovias"] = ciclovias_caba(caba["ciclovias"], bbox)
        except Exception as e:  # noqa: BLE001
            log("ciclovías no disponibles:", e)
    log("extras:", ", ".join("%s %d" % (k, len(v["d"]) if isinstance(v, dict) else len(v)) for k, v in datos.items()))
    guardar(os.path.join(salida_dir, "extras.json"), datos)
