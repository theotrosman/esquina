"""Edificios con altura para el render 3D.

Fuentes, en orden de preferencia (configurable en el YAML de la ciudad):
- `tejido`: un GeoJSON con una construcción por línea y un campo de altura en metros
  (por ejemplo, Tejido Urbano de la Ciudad de Buenos Aires, relevado por fotogrametría).
- `osm`: edificios de OpenStreetMap. La altura sale de `height` o de `building:levels` × 3 m.
"""
import json

from . import fuentes, geo
from .fuentes import log

ALTURA_POR_PISO = 3.0
ALTURA_DEFECTO = 9.0


def _dentro(pt, bbox):
    return bbox[0] <= pt[0] <= bbox[2] and bbox[1] <= pt[1] <= bbox[3]


def _anillo(coords):
    anillo = geo.redondear(coords, 6)
    limpio = [anillo[0]]
    for p in anillo[1:]:
        if p != limpio[-1]:
            limpio.append(p)
    return limpio if len(limpio) >= 4 else None


def desde_tejido(cfg_ed, bbox):
    """Lee el GeoJSON en streaming (pesa ~1 GB) y se queda con lo que cae dentro de la zona."""
    ruta = fuentes.descargar(cfg_ed["url"], ".geojson", timeout=1800)
    campo = cfg_ed.get("campo_altura", "altura")
    minimo = cfg_ed.get("altura_minima_m", 2.5)
    salida = []
    with open(ruta, encoding="utf-8") as f:
        for linea in f:
            linea = linea.strip()
            if not linea.startswith('{ "type": "Feature"'):
                continue
            # Filtro rápido antes de parsear: la primera coordenada tiene que caer en la zona.
            i = linea.find('"coordinates"')
            j = linea.find("[ -", i)
            if j < 0:
                continue
            try:
                lon = float(linea[j + 2:linea.find(",", j)])
            except ValueError:
                continue
            if not (bbox[0] - 0.002 <= lon <= bbox[2] + 0.002):
                continue
            feat = json.loads(linea.rstrip(","))
            altura = feat["properties"].get(campo) or 0
            if altura < minimo:
                continue
            g = feat["geometry"]
            poligonos = g["coordinates"] if g["type"] == "MultiPolygon" else [g["coordinates"]]
            smp = feat["properties"].get("smp") or ""
            for pol in poligonos:
                exterior = pol[0]
                if not _dentro(exterior[0], bbox):
                    continue
                anillo = _anillo(exterior)
                if anillo:
                    salida.append({"h": round(float(altura), 1), "c": anillo, "s": smp})
    return salida


def desde_osm(cfg, bb):
    q = '[out:json][timeout:180];way["building"](%s);out geom tags;' % bb
    salida = []
    for e in fuentes.overpass(q, cfg["osm"]["servidores"]).get("elements", []):
        tags = e.get("tags", {})
        try:
            h = float(str(tags.get("height", "")).replace("m", "").strip())
        except ValueError:
            try:
                h = float(tags.get("building:levels")) * ALTURA_POR_PISO
            except (TypeError, ValueError):
                h = ALTURA_DEFECTO
        anillo = _anillo([[p["lon"], p["lat"]] for p in e.get("geometry", [])])
        if anillo:
            salida.append({"h": round(h, 1), "c": anillo})
    return salida


def area_m2(anillo):
    """Área aproximada en m² (fórmula del zapato, proyección local)."""
    import math
    lat0 = math.radians(anillo[0][1])
    kx, ky = 111320 * math.cos(lat0), 110540
    s = 0.0
    for (x1, y1), (x2, y2) in zip(anillo, anillo[1:]):
        s += (x1 * kx) * (y2 * ky) - (x2 * kx) * (y1 * ky)
    return abs(s) / 2


def compactar(edificios, origen, escala=1e-5, area_minima=15):
    """Formato compacto: coordenadas enteras en unidades de `escala` grados (~1 m), en deltas
    respecto del punto anterior, sin repetir el cierre del anillo. Baja ~4 veces el tamaño."""
    alturas, anillos, smps = [], [], []
    for e in edificios:
        if area_m2(e["c"]) < area_minima:
            continue
        ints = [(round((x - origen[0]) / escala), round((y - origen[1]) / escala)) for x, y in e["c"][:-1]]
        plano, px, py = [], 0, 0
        for x, y in ints:
            if plano and x == px and y == py:
                continue
            plano.extend([x - px, y - py])
            px, py = x, y
        if len(plano) >= 6:
            alturas.append(e["h"])
            anillos.append(plano)
            smps.append(e.get("s", ""))
    salida = {"origen": origen, "escala": escala, "h": alturas, "c": anillos}
    if any(smps):
        salida["s"] = smps
    return salida


def norm_smp(smp):
    """'087-006A-015' y '87-6A-15' son la misma parcela: se quitan ceros a la izquierda."""
    partes = [p.strip().upper() for p in str(smp).split("-")]
    return "-".join(p.lstrip("0") or "0" for p in partes if p)


def centroides_por_smp(cfg_ed, bbox):
    """Centro de cada parcela (de la construcción más grande), para ubicar locales y usos del suelo."""
    mejores = {}
    for e in desde_tejido(cfg_ed, bbox):
        if not e.get("s"):
            continue
        a = area_m2(e["c"])
        k = norm_smp(e["s"])
        if k not in mejores or a > mejores[k][0]:
            xs = [p[0] for p in e["c"][:-1]]
            ys = [p[1] for p in e["c"][:-1]]
            mejores[k] = (a, round(sum(xs) / len(xs), 6), round(sum(ys) / len(ys), 6))
    return {k: (v[1], v[2]) for k, v in mejores.items()}


def construir(cfg, bbox, bb):
    cfg_ed = cfg.get("edificios") or {"fuente": "osm"}
    if cfg_ed.get("fuente") == "tejido":
        try:
            ed = desde_tejido(cfg_ed, bbox)
            log("edificios (tejido):", len(ed))
            return {"fuente": cfg_ed.get("nombre", "tejido"), **compactar(ed, [bbox[0], bbox[1]])}
        except Exception as e:  # noqa: BLE001 — si falla la fuente oficial, se usa OSM
            log("tejido no disponible, se usa OSM:", e)
    ed = desde_osm(cfg, bb)
    log("edificios (OSM):", len(ed))
    return {"fuente": "OpenStreetMap", **compactar(ed, [bbox[0], bbox[1]])}
