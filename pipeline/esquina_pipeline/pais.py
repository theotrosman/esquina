"""Datos a escala país: población (INDEC), rutas con tránsito medido (Vialidad) y uso de SUBE."""
import collections
import csv
import io
import json
import os
import zipfile

from . import fuentes, geo
from .fuentes import log


def guardar(ruta, obj):
    os.makedirs(os.path.dirname(ruta), exist_ok=True)
    with open(ruta, "w", encoding="utf-8") as f:
        json.dump(obj, f, ensure_ascii=False, separators=(",", ":"))
    log("escrito", os.path.relpath(ruta, fuentes.RAIZ), "(%d KB)" % (os.path.getsize(ruta) // 1024))


def poblacion_por_departamento(cfg_censo):
    """Suma la población de cada departamento a partir de los resultados por radio censal."""
    paquete = fuentes.descargar_json(cfg_censo["ckan_api"])["result"]
    variable = cfg_censo["variable_poblacion"]
    totales = collections.Counter()
    radios = collections.Counter()
    for recurso in paquete["resources"]:
        url = recurso["url"]
        if not url.endswith(".zip"):
            continue
        ruta = fuentes.descargar(url, ".zip")
        with zipfile.ZipFile(ruta) as z:
            miembro = next((n for n in z.namelist() if "persona" in n), None)
            if not miembro:
                continue
            with z.open(miembro) as crudo:
                vistos = set()
                for fila in csv.DictReader(io.TextIOWrapper(crudo, encoding="utf-8-sig")):
                    if fila["cod_variable"] != variable:
                        continue
                    clave = fila["cod_prov"].zfill(2) + fila["cod_dep"].zfill(3)
                    totales[clave] += int(fila["cantidad"] or 0)
                    if fila["codigo"] not in vistos:
                        vistos.add(fila["codigo"])
                        radios[clave] += 1
        log(recurso["name"], "ok")
    return totales, radios


def departamentos(cfg):
    pob, radios = poblacion_por_departamento(cfg["fuentes"]["censo"])
    georef = fuentes.descargar_json(cfg["fuentes"]["departamentos"]["url"])["departamentos"]
    salida, sin_poblacion = [], []
    for d in georef:
        p = pob.get(d["id"], 0)
        if p == 0:
            sin_poblacion.append(d["id"])
            continue
        salida.append({
            "id": d["id"],
            "nombre": d["nombre"],
            "provincia": d["provincia"]["nombre"],
            "lon": round(d["centroide"]["lon"], 5),
            "lat": round(d["centroide"]["lat"], 5),
            "poblacion": p,
            "radios": radios.get(d["id"], 0),
        })
    salida.sort(key=lambda d: -d["poblacion"])
    total = sum(d["poblacion"] for d in salida)
    log("departamentos con población:", len(salida), "· total:", total,
        "· sin datos:", len(sin_poblacion), sin_poblacion[:10])
    return salida, total


def rutas(cfg_tmda):
    datos = fuentes.descargar_json(cfg_tmda["url"])
    tol = cfg_tmda["tolerancia_simplificacion_grados"]
    tramos = []
    for f in datos["features"]:
        p = f["properties"]
        valor = p.get(cfg_tmda["campo_valor"]) or 0
        if valor <= 0 or not f.get("geometry"):
            continue
        g = f["geometry"]
        lineas = g["coordinates"] if g["type"] == "MultiLineString" else [g["coordinates"]]
        for linea in geo.encadenar([[list(c[:2]) for c in l] for l in lineas], tolerancia=0.02):
            simple = geo.redondear(geo.simplificar(linea, tol), 4)
            if len(simple) >= 2:
                tramos.append({"r": str(p.get(cfg_tmda["campo_ruta"], "")).lstrip("0"),
                               "v": int(valor), "c": simple})
    log("tramos de ruta con TMDA:", len(tramos))
    return tramos


def sube(cfg_sube):
    """Promedio diario de usos SUBE por jurisdicción y modo. `anio: actual` toma el año en curso
    (el archivo se actualiza a diario) y, si todavía no existe, el anterior."""
    import datetime
    anio = cfg_sube["anio"]
    if anio == "actual":
        anio = datetime.date.today().year
    try:
        ruta = fuentes.descargar(cfg_sube["url_plantilla"].format(anio=anio), ".csv", fresco=True)
    except RuntimeError:
        anio -= 1
        ruta = fuentes.descargar(cfg_sube["url_plantilla"].format(anio=anio), ".csv")
    usos = collections.defaultdict(collections.Counter)
    dias = set()
    lineas = collections.defaultdict(set)
    with open(ruta, encoding="utf-8-sig", errors="replace") as f:
        for fila in csv.DictReader(f):
            prov = (fila.get("PROVINCIA") or "").strip().upper() or "SIN DATO"
            tipo = (fila.get("TIPO_TRANSPORTE") or "").strip().upper()
            try:
                n = int(float(fila.get("CANTIDAD") or 0))
            except ValueError:
                continue
            usos[prov][tipo] += n
            dias.add(fila["DIA_TRANSPORTE"])
            lineas[prov].add(fila.get("LINEA"))
    ndias = max(1, len(dias))
    provincias = [{
        "provincia": prov,
        "usos_diarios": {t: round(v / ndias) for t, v in c.items()},
        "lineas": len(lineas[prov]),
    } for prov, c in usos.items()]
    provincias.sort(key=lambda p: -sum(p["usos_diarios"].values()))
    log("SUBE:", len(provincias), "jurisdicciones,", ndias, "días")
    return {"anio": anio, "dias": ndias, "hasta": max(dias) if dias else None, "provincias": provincias}


def construir(cfg, salida_dir):
    deps, total = departamentos(cfg)
    guardar(os.path.join(salida_dir, "departamentos.json"), {"total": total, "departamentos": deps})
    guardar(os.path.join(salida_dir, "rutas.json"), {"tramos": rutas(cfg["fuentes"]["tmda"])})
    try:
        guardar(os.path.join(salida_dir, "sube.json"), sube(cfg["fuentes"]["sube"]))
    except Exception as e:  # noqa: BLE001 — SUBE es complementario
        log("SUBE no disponible:", e)


URL_PAISES = "https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_50m_admin_0_countries.geojson"


def mundo(salida):
    """Contornos de los países de Sudamérica (Natural Earth, dominio público) para dibujar la tierra
    en la vista país sin depender de imágenes satelitales. Simplificados para que pesen poco."""
    d = fuentes.descargar_json(URL_PAISES, timeout=300)
    paises = []
    for f in d["features"]:
        p = f["properties"]
        if p.get("CONTINENT") != "South America" and p.get("ISO_A3") not in ("FLK",):
            continue
        g = f["geometry"]
        pols = g["coordinates"] if g["type"] == "MultiPolygon" else [g["coordinates"]]
        for pol in pols:
            anillo = geo.redondear(geo.simplificar(pol[0], 0.02), 3)
            if len(anillo) >= 4:
                paises.append({"n": p.get("NAME_ES") or p.get("NAME"), "ar": p.get("ISO_A3") == "ARG", "c": anillo})
    guardar(salida, {"paises": paises})
