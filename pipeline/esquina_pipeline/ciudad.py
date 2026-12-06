"""Datos a escala ciudad: calles, recorridos de colectivo, estaciones y comercios (OpenStreetMap)
más el contexto censal del departamento/comuna que contiene la zona (INDEC vía Georef)."""
import json
import os

from . import edificios as mod_edificios
from . import locales as mod_locales
from . import entorno as mod_entorno
from . import extras as mod_extras
from . import fuentes, geo
from .fuentes import log
from .pais import guardar


def _bbox_overpass(bbox):
    oeste, sur, este, norte = bbox
    return "%f,%f,%f,%f" % (sur, oeste, norte, este)


def _verificar(respuesta):
    # Si Overpass cortó la consulta (timeout, memoria) devuelve un "remark" y resultados parciales:
    # mejor fallar y reintentar que guardar datos incompletos.
    if "remark" in respuesta and ("timed out" in respuesta["remark"] or "error" in respuesta["remark"].lower()
                                  or not respuesta.get("elements")):
        raise RuntimeError("Overpass incompleto: " + respuesta["remark"][:120])
    return respuesta.get("elements", [])


def calles(cfg, bb):
    tipos = "|".join(cfg["osm"]["tipos_calle"])
    q = '[out:json][timeout:180];way["highway"~"^(%s)$"](%s);out geom;' % (tipos, bb)
    salida = []
    for e in _verificar(fuentes.overpass(q, cfg["osm"]["servidores"])):
        tags = e.get("tags", {})
        coords = [[p["lon"], p["lat"]] for p in e.get("geometry", [])]
        if len(coords) < 2:
            continue
        sentido = tags.get("oneway", "no")
        salida.append({
            "t": tags.get("highway"),
            "n": tags.get("name", ""),
            "o": 1 if sentido in ("yes", "1", "true") else (-1 if sentido == "-1" else 0),
            "c": geo.redondear(coords, 6),
        })
    log("calles:", len(salida))
    return salida


def colectivos(cfg, bb):
    q = '[out:json][timeout:180];relation["route"="bus"](%s);out geom(%s);' % (bb, bb)
    lineas = []
    for e in _verificar(fuentes.overpass(q, cfg["osm"]["servidores"])):
        tags = e.get("tags", {})
        tramos = []
        for m in e.get("members", []):
            if m.get("type") != "way" or m.get("role", "") not in ("", "forward", "backward"):
                continue
            # Con out geom(bbox) los puntos fuera de la zona vienen como null: se corta ahí.
            corrida = []
            for p in m.get("geometry") or []:
                if p is None:
                    if len(corrida) >= 2:
                        tramos.append(corrida)
                    corrida = []
                else:
                    corrida.append([p["lon"], p["lat"]])
            if len(corrida) >= 2:
                tramos.append(corrida)
        partes = [p for p in geo.unir_tramos(tramos) if len(p) >= 2]
        if not partes:
            continue
        principal = max(partes, key=len)
        lineas.append({
            "ref": tags.get("ref", "?"),
            "n": tags.get("name", ""),
            "c": geo.redondear(principal, 6),
        })
    log("recorridos de colectivo:", len(lineas))
    return lineas


def estaciones(cfg, bb):
    q = ('[out:json][timeout:120];(node["railway"="station"](%s);node["station"="subway"](%s);'
         'node["railway"="subway_entrance"](%s););out;') % (bb, bb, bb)
    salida, vistos = [], set()
    for e in _verificar(fuentes.overpass(q, cfg["osm"]["servidores"])):
        tags = e.get("tags", {})
        nombre = tags.get("name", "")
        tipo = "subte" if (tags.get("station") == "subway" or tags.get("railway") == "subway_entrance"
                           or tags.get("subway") == "yes") else "tren"
        clave = (nombre, round(e["lon"], 3), round(e["lat"], 3))
        if clave in vistos:
            continue
        vistos.add(clave)
        salida.append({"n": nombre, "tipo": tipo, "lon": round(e["lon"], 6), "lat": round(e["lat"], 6)})
    log("estaciones / accesos:", len(salida))
    return salida


def comercios(cfg, bb):
    q = ('[out:json][timeout:180];(nwr["shop"](%s);nwr["amenity"~"^(cafe|restaurant|fast_food|bar|pub|'
         'ice_cream|pharmacy|fuel|bank|marketplace|food_court)$"](%s););out center;') % (bb, bb)
    pois = []
    for e in _verificar(fuentes.overpass(q, cfg["osm"]["servidores"])):
        tags = e.get("tags", {})
        lon = e.get("lon", e.get("center", {}).get("lon"))
        lat = e.get("lat", e.get("center", {}).get("lat"))
        if lon is None:
            continue
        rubros = [r["id"] for r in cfg["rubros"]
                  if any(tags.get(k) in valores for k, valores in r["osm"].items())]
        pois.append({"n": tags.get("name", ""), "lon": round(lon, 6), "lat": round(lat, 6), "r": rubros})
    log("comercios:", len(pois), "· con rubro evaluable:", sum(1 for p in pois if p["r"]))
    return pois


# Lugares de referencia: shoppings, lugares emblemáticos, parques, museos, etc.
TIPOS_LUGAR = [
    ("shopping", "shop", ["mall", "department_store"]),
    ("emblematico", "tourism", ["attraction", "viewpoint", "zoo", "theme_park"]),
    ("museo", "tourism", ["museum", "gallery"]),
    ("historico", "historic", None),
    ("parque", "leisure", ["park", "garden", "stadium", "sports_centre"]),
    ("cultura", "amenity", ["theatre", "arts_centre", "cinema", "library"]),
    ("educacion", "amenity", ["university", "college"]),
    ("salud", "amenity", ["hospital"]),
    ("culto", "amenity", ["place_of_worship"]),
    ("mercado", "amenity", ["marketplace"]),
]


def lugares(cfg, bb):
    partes = []
    for _, clave, valores in TIPOS_LUGAR:
        filtro = '["%s"]' % clave if valores is None else '["%s"~"^(%s)$"]' % (clave, "|".join(valores))
        partes.append('nwr%s["name"](%s);' % (filtro, bb))
    q = "[out:json][timeout:180];(%s);out center tags;" % "".join(partes)
    salida, vistos = [], set()
    for e in _verificar(fuentes.overpass(q, cfg["osm"]["servidores"])):
        tags = e.get("tags", {})
        lon = e.get("lon", e.get("center", {}).get("lon"))
        lat = e.get("lat", e.get("center", {}).get("lat"))
        if lon is None:
            continue
        tipo = next((t for t, k, v in TIPOS_LUGAR if k in tags and (v is None or tags[k] in v)), None)
        clave = (tags["name"], tipo)
        if not tipo or clave in vistos:
            continue
        vistos.add(clave)
        # Importancia para decidir a qué zoom mostrarlo: shoppings y emblemáticos primero.
        importancia = {"shopping": 3, "emblematico": 3, "museo": 2, "parque": 2, "educacion": 2, "salud": 2,
                       "mercado": 2}.get(tipo, 1)
        if tags.get("wikidata") or tags.get("wikipedia"):
            importancia += 1
        lugar = {"n": tags["name"], "tipo": tipo, "imp": importancia, "lon": round(lon, 6), "lat": round(lat, 6)}
        if tags.get("wikidata"):
            lugar["wd"] = tags["wikidata"]
        salida.append(lugar)
    salida.sort(key=lambda x: -x["imp"])
    log("lugares de referencia:", len(salida))
    return salida


def contexto_censal(cfg, bbox, salida_pais):
    """Departamento/comuna que contiene el centro de la zona y su población (Censo 2022)."""
    lon = (bbox[0] + bbox[2]) / 2
    lat = (bbox[1] + bbox[3]) / 2
    try:
        ubic = fuentes.descargar_json(
            "https://apis.datos.gob.ar/georef/api/ubicacion?lat=%f&lon=%f" % (lat, lon))["ubicacion"]
    except Exception as e:  # noqa: BLE001 — fuera de Argentina no hay Georef
        log("sin contexto censal:", e)
        return None
    dep = ubic.get("departamento") or {}
    contexto = {"departamento": dep.get("nombre"), "id": dep.get("id"),
                "provincia": (ubic.get("provincia") or {}).get("nombre")}
    ruta = os.path.join(salida_pais, "departamentos.json")
    if os.path.exists(ruta):
        with open(ruta, encoding="utf-8") as f:
            for d in json.load(f)["departamentos"]:
                if d["id"] == dep.get("id"):
                    contexto["poblacion"] = d["poblacion"]
                    contexto["radios"] = d["radios"]
    return contexto


def construir(cfg, salida_dir, salida_pais, con_edificios=True, cfg_pais=None):
    bbox = cfg["zona"]["bbox"]
    bb = _bbox_overpass(bbox)
    guardar(os.path.join(salida_dir, "calles.json"), {"calles": calles(cfg, bb)})
    guardar(os.path.join(salida_dir, "colectivos.json"), {"lineas": colectivos(cfg, bb)})
    guardar(os.path.join(salida_dir, "estaciones.json"), {"estaciones": estaciones(cfg, bb)})
    guardar(os.path.join(salida_dir, "comercios.json"), {"comercios": comercios(cfg, bb)})
    guardar(os.path.join(salida_dir, "lugares.json"), {"lugares": mod_locales.imagenes_wikidata(lugares(cfg, bb))})
    guardar(os.path.join(salida_dir, "contexto.json"), {"censo": contexto_censal(cfg, bbox, salida_pais)
                                                        if cfg.get("pais", "argentina") == "argentina" else None})
    import datetime
    guardar(os.path.join(salida_dir, "meta.json"), {"actualizado": datetime.datetime.utcnow().strftime("%Y-%m-%dT%H:%MZ")})
    mod_extras.construir(cfg, bbox, bb, salida_dir, guardar, cfg_pais)
    ruta_ent = os.path.join(salida_dir, "entorno.json")
    if con_edificios or not os.path.exists(ruta_ent):
        mod_entorno.construir(cfg, bbox, bb, salida_dir, guardar)
    ruta_ed = os.path.join(salida_dir, "edificios.json")
    if con_edificios or not os.path.exists(ruta_ed):
        guardar(ruta_ed, mod_edificios.construir(cfg, bbox, bb))
        # Locales habilitados y usos del suelo dependen del Tejido Urbano (pesado): van con los edificios.
        mod_locales.construir(cfg, bbox, salida_dir, guardar)
