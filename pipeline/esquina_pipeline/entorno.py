"""Entorno para el render tipo maqueta: manzanas, plazas/parques y árboles.

- CABA: manzanas catastrales, espacios verdes y arbolado (lineal y en espacios verdes) del GCBA,
  con la altura real de cada árbol.
- Resto (AMBA u otras ciudades): parques de OSM y árboles `natural=tree` de OSM.
Todo se guarda en formato compacto (enteros en deltas de ~1 m) para que pese poco.
"""
import csv
import json
import os

from . import edificios as mod_ed
from . import fuentes
from .fuentes import log


def _dentro(p, bbox):
    return bbox[0] <= p[0] <= bbox[2] and bbox[1] <= p[1] <= bbox[3]


def _poligonos_geojson(url, bbox):
    """Anillos exteriores de un GeoJSON que tengan algún vértice dentro de la zona."""
    d = fuentes.descargar_json(url, timeout=300)
    salida = []
    for f in d.get("features", []):
        g = f.get("geometry") or {}
        pols = g.get("coordinates", []) if g.get("type") == "MultiPolygon" else [g.get("coordinates", [])]
        for pol in pols:
            if pol and any(_dentro(p, bbox) for p in pol[0][::3]):
                salida.append({"h": 0, "c": [[round(p[0], 6), round(p[1], 6)] for p in pol[0]]})
    return salida


def _arboles_csv(url, bbox, campo_altura):
    ruta = fuentes.descargar(url, ".csv", timeout=600)
    arboles = []
    with open(ruta, encoding="utf-8-sig", errors="replace") as f:
        for fila in csv.DictReader(f):
            try:
                p = (float(fila["long"]), float(fila["lat"]))
            except (KeyError, ValueError):
                continue
            if not _dentro(p, bbox):
                continue
            try:
                h = float(fila.get(campo_altura) or 0)
            except ValueError:
                h = 0
            arboles.append((p[0], p[1], h if 2 <= h <= 40 else 8))
    return arboles


def _osm(cfg, bb):
    q = ('[out:json][timeout:180];(way["leisure"~"^(park|garden|playground|pitch)$"](%s);'
         'way["landuse"~"^(grass|recreation_ground|forest)$"](%s);node["natural"="tree"](%s););out geom;') % (bb, bb, bb)
    parques, arboles = [], []
    for e in fuentes.overpass(q, cfg["osm"]["servidores"]).get("elements", []):
        if e["type"] == "node":
            arboles.append((e["lon"], e["lat"], 8))
        elif e.get("geometry") and len(e["geometry"]) >= 4:
            parques.append({"h": 0, "c": [[p["lon"], p["lat"]] for p in e["geometry"]]})
    return parques, arboles


def _compactar_arboles(arboles, origen, escala=1e-5):
    plano, px, py = [], 0, 0
    for lon, lat, h in arboles:
        x = round((lon - origen[0]) / escala)
        y = round((lat - origen[1]) / escala)
        plano.extend([x - px, y - py, int(round(h))])
        px, py = x, y
    return {"origen": origen, "escala": escala, "xyh": plano}


def construir(cfg, bbox, bb, salida_dir, guardar):
    cfg_e = cfg.get("entorno") or {}
    origen = [bbox[0], bbox[1]]
    manzanas, parques, arboles = [], [], []
    if cfg_e.get("manzanas"):
        try:
            manzanas = _poligonos_geojson(cfg_e["manzanas"], bbox)
        except Exception as e:  # noqa: BLE001
            log("manzanas no disponibles:", e)
    if cfg_e.get("espacios_verdes"):
        try:
            parques = _poligonos_geojson(cfg_e["espacios_verdes"], bbox)
        except Exception as e:  # noqa: BLE001
            log("espacios verdes no disponibles:", e)
    for fuente in cfg_e.get("arbolado", []):
        try:
            arboles += _arboles_csv(fuente["url"], bbox, fuente.get("campo_altura", "altura"))
        except Exception as e:  # noqa: BLE001
            log("arbolado no disponible:", e)
    if not parques or not arboles:
        try:
            p_osm, a_osm = _osm(cfg, bb)
            parques = parques or p_osm
            arboles = arboles or a_osm
        except Exception as e:  # noqa: BLE001
            log("parques/árboles de OSM no disponibles:", e)
    log("entorno: %d manzanas, %d espacios verdes, %d árboles" % (len(manzanas), len(parques), len(arboles)))
    guardar(os.path.join(salida_dir, "entorno.json"), {
        "manzanas": mod_ed.compactar(manzanas, origen, area_minima=0),
        "parques": mod_ed.compactar(parques, origen, area_minima=0),
        "arboles": _compactar_arboles(arboles, origen),
    })
