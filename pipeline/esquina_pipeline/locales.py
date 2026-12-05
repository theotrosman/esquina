"""Locales y fichas de parcelas con datos oficiales de la Ciudad, más imágenes de lugares.

- Habilitaciones Aprobadas (AGC): cada local habilitado, con rubro, superficie, fecha y dirección.
  No trae coordenadas, pero sí la parcela (sección-manzana-parcela): se ubica en el centro de esa
  parcela usando el Tejido Urbano. Los titulares y CUIT se descartan: no se guardan nunca.
- Relevamiento de Usos del Suelo: uso, pisos y nombre por parcela (para las fichas de edificios).
- Wikidata / Wikimedia Commons: foto y artículo de los lugares de referencia que tienen `wikidata` en OSM.
"""
import csv
import io
import time
import json
import os
import urllib.parse

from . import edificios as mod_ed
from . import fuentes, texto
from .fuentes import log


def _filas_csv(ruta, separador=None):
    with open(ruta, "rb") as f:
        crudo = f.read()
    try:
        txt = crudo.decode("utf-8-sig")
    except UnicodeDecodeError:
        txt = crudo.decode("latin-1")
    sep = separador or (";" if txt[:2000].count(";") > txt[:2000].count(",") else ",")
    return csv.DictReader(io.StringIO(txt), delimiter=sep)


def rubros_de(descripcion, rubros_cfg):
    """Asigna rubros de la config a partir de la descripción oficial (por palabras clave)."""
    d = " " + texto.normalizar(descripcion) + " "
    salida = []
    for r in rubros_cfg:
        claves = r.get("habilitaciones", [])
        if any((" " + texto.normalizar(k)) in d for k in claves):
            salida.append(r["id"])
    return salida


def habilitaciones(cfg, centros):
    cfg_h = cfg.get("habilitaciones")
    if not cfg_h:
        return []
    locales, vistos = [], set()
    for anio in cfg_h.get("anios", []):
        try:
            ruta = fuentes.descargar(cfg_h["url_plantilla"].format(anio=anio), ".csv", timeout=120)
        except RuntimeError as e:
            log("habilitaciones", anio, "no disponible:", e)
            continue
        for fila in _filas_csv(ruta, ";"):
            smp = mod_ed.norm_smp("%s-%s-%s" % (fila.get("Seccion", ""), fila.get("Manzana", ""), fila.get("Parcela", "")))
            if smp not in centros:
                continue
            desc = (fila.get("DescripcionRubro") or "").strip()
            clave = (smp, desc, fila.get("UnidadFuncional", ""))
            if clave in vistos:
                continue
            vistos.add(clave)
            lon, lat = centros[smp]
            try:
                sup = float(str(fila.get("Superficie", "0")).replace(",", "."))
            except ValueError:
                sup = 0
            # Solo datos del local: nunca titulares ni CUIT.
            locales.append({
                "n": desc.capitalize(),
                "dir": (fila.get("Calles") or "").strip().title(),
                "sup": round(sup),
                "fecha": fila.get("FechaHabilitacion", ""),
                "smp": smp,
                "lon": lon,
                "lat": lat,
                "r": rubros_de(desc, cfg["rubros"]),
                "src": "habilitacion",
            })
    log("locales habilitados en la zona:", len(locales))
    return locales


def usos_suelo(cfg, centros):
    cfg_u = cfg.get("usos_suelo")
    if not cfg_u:
        return {}
    try:
        ruta = fuentes.descargar(cfg_u["url"], ".csv", timeout=300)
    except RuntimeError as e:
        log("usos del suelo no disponible:", e)
        return {}
    parcelas = {}
    for fila in _filas_csv(ruta, ","):
        smp = mod_ed.norm_smp(fila.get("SMP", ""))
        if smp not in centros:
            continue
        p = parcelas.setdefault(smp, {"usos": [], "pisos": 0, "nombres": []})
        uso = (fila.get("TIPO_2") or "").strip().capitalize()
        if uso and uso not in p["usos"]:
            p["usos"].append(uso)
        try:
            p["pisos"] = max(p["pisos"], int(fila.get("PISOS") or 0))
        except ValueError:
            pass
        nombre = (fila.get("NOMBRE") or "").strip()
        if nombre and nombre not in p["nombres"]:
            p["nombres"].append(nombre.title())
        p["calle"] = ("%s %s" % ((fila.get("CALLE") or "").title(), fila.get("NRO") or "")).strip()
        p["fecha"] = fila.get("FECHA", "")
    log("parcelas con uso relevado:", len(parcelas))
    return parcelas


def imagenes_wikidata(lugares):
    """Agrega foto (Wikimedia Commons) y enlace a Wikipedia a los lugares con id de Wikidata."""
    ids = sorted({l["wd"] for l in lugares if l.get("wd")})
    datos = {}
    for i in range(0, len(ids), 50):
        lote = ids[i:i + 50]
        url = ("https://www.wikidata.org/w/api.php?action=wbgetentities&format=json&props=claims|sitelinks"
               "&sitefilter=eswiki|enwiki&ids=" + "|".join(lote))
        time.sleep(1.5)  # Wikidata limita la frecuencia de pedidos
        try:
            d = fuentes.descargar_json(url, timeout=60, reintentos=3)
        except Exception as e:  # noqa: BLE001
            log("wikidata falló:", str(e)[:80])
            continue
        for qid, ent in d.get("entities", {}).items():
            img = None
            for c in ent.get("claims", {}).get("P18", [])[:1]:
                img = c.get("mainsnak", {}).get("datavalue", {}).get("value")
            links = ent.get("sitelinks", {})
            wiki = links.get("eswiki") or links.get("enwiki")
            datos[qid] = {
                "img": ("https://commons.wikimedia.org/wiki/Special:FilePath/%s?width=480"
                        % urllib.parse.quote(img.replace(" ", "_"))) if img else None,
                "wiki": ("https://%s.wikipedia.org/wiki/%s" % (
                    "es" if "eswiki" in links else "en", urllib.parse.quote(wiki["title"].replace(" ", "_"))))
                if wiki else None,
            }
    for l in lugares:
        extra = datos.get(l.get("wd"))
        if extra:
            l.update({k: v for k, v in extra.items() if v})
    log("lugares con foto:", sum(1 for l in lugares if l.get("img")))
    return lugares


def construir(cfg, bbox, salida_dir, guardar):
    cfg_ed = cfg.get("edificios") or {}
    if cfg_ed.get("fuente") != "tejido":
        return
    centros = mod_ed.centroides_por_smp(cfg_ed, bbox)
    locs = habilitaciones(cfg, centros)
    guardar(os.path.join(salida_dir, "habilitaciones.json"), {"locales": locs})
    guardar(os.path.join(salida_dir, "parcelas.json"), {"parcelas": usos_suelo(cfg, centros)})
    # Los locales habilitados se suman a la competencia, sin duplicar los que ya están en OSM (< 25 m, mismo rubro).
    ruta_c = os.path.join(salida_dir, "comercios.json")
    if os.path.exists(ruta_c):
        with open(ruta_c, encoding="utf-8") as f:
            com = json.load(f)["comercios"]
        osm = [c for c in com if c.get("src") != "habilitacion"]
        nuevos = 0
        for l in locs:
            if not l["r"]:
                continue
            dup = any(set(l["r"]) & set(c["r"]) and abs(c["lon"] - l["lon"]) < 0.0003 and abs(c["lat"] - l["lat"]) < 0.00025
                      for c in osm)
            if not dup:
                osm.append({"n": l["n"], "lon": l["lon"], "lat": l["lat"], "r": l["r"], "src": "habilitacion"})
                nuevos += 1
        guardar(ruta_c, {"comercios": osm})
        log("competencia: +%d locales habilitados que no estaban en OSM" % nuevos)
