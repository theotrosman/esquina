"""Noticias: se leen feeds RSS públicos, se procesan con técnicas clásicas (sin IA) y se
acumulan en el repositorio.

Para cada titular:
1. normalización y tokens (texto.py)
2. deduplicación: por enlace y por titulares casi iguales (Jaccard de tejas de 3 palabras)
3. categorías por léxico (tránsito, transporte, comercio, etc.) y tono léxico
4. geolocalización por nomenclador: zonas, lugares emblemáticos, estaciones, calles e
   intersecciones "Calle A y Calle B" (de las calles reales de OSM); provincias y ciudades a escala país
5. términos distintivos de las últimas 24 h frente a los 30 días previos (log-odds)

Se guarda solo metadatos (titular, enlace, fuente, fecha y lo derivado), nunca el cuerpo de las notas.
Historial completo: datos/noticias/AAAA-MM.jsonl (append-only).
"""
import collections
import datetime as dt
import email.utils
import glob
import hashlib
import json
import os
import re
import urllib.parse
import xml.etree.ElementTree as ET

from . import fuentes, texto
from .fuentes import RAIZ, log

HISTORIAL = os.path.join(RAIZ, "datos", "noticias")
AHORA = dt.datetime.now(dt.timezone.utc)


# ---------------------------------------------------------------- lectura
def _fecha(s):
    try:
        d = email.utils.parsedate_to_datetime(s)
        return (d if d.tzinfo else d.replace(tzinfo=dt.timezone.utc)).astimezone(dt.timezone.utc)
    except (TypeError, ValueError):
        return AHORA


def leer_rss(url, nombre):
    ruta = fuentes.descargar(url, ".xml", timeout=60, reintentos=1, fresco=True)
    raiz = ET.parse(ruta).getroot()
    items = []
    for it in raiz.iter("item"):
        titulo = (it.findtext("title") or "").strip()
        link = (it.findtext("link") or "").strip()
        if not titulo or not link:
            continue
        fuente = nombre
        src = it.find("source")
        if src is not None and src.text:
            fuente = src.text.strip()
            sufijo = " - " + fuente
            if titulo.endswith(sufijo):
                titulo = titulo[: -len(sufijo)]
        items.append({
            "titulo": titulo,
            "link": link,
            "fecha": _fecha(it.findtext("pubDate")),
            "descripcion": it.findtext("description") or "",
            "fuente": fuente,
        })
    return items


def feeds_de(cfg_noticias, medios=None):
    """Feeds de la zona + los medios de su país + búsquedas de Google Noticias en su idioma y región."""
    medios = medios or {}
    lista = list(cfg_noticias.get("feeds", []))
    for f in medios.get("feeds", []):
        if f["url"] not in {x["url"] for x in lista}:
            lista.append(f)
    g = medios.get("google") or {"hl": "es-419", "gl": "AR", "ceid": "AR:es-419"}
    for q in cfg_noticias.get("consultas_google_news", []):
        url = "https://news.google.com/rss/search?" + urllib.parse.urlencode({"q": q, **g})
        lista.append({"nombre": "Google Noticias: " + q, "url": url})
    return lista


def recolectar(lista_feeds):
    items = []
    for f in lista_feeds:
        try:
            nuevos = leer_rss(f["url"], f["nombre"])
            items.extend(nuevos)
            log("feed", f["nombre"][:50], len(nuevos))
        except Exception as e:  # noqa: BLE001 — un feed caído no frena al resto
            log("feed caído", f["nombre"], str(e)[:80])
    return items


# ---------------------------------------------------------------- procesamiento
def _id(link):
    return hashlib.sha1(link.split("?")[0].encode("utf-8")).hexdigest()[:14]


def procesar(items, nomenclador, max_dias=None):
    """Deduplica, categoriza, calcula tono y geolocaliza."""
    vistos = set()
    tejas_vistas = []
    salida = []
    limite = AHORA - dt.timedelta(days=max_dias) if max_dias else None
    for it in sorted(items, key=lambda x: x["fecha"], reverse=True):
        if limite and it["fecha"] < limite:
            continue
        i = _id(it["link"])
        if i in vistos:
            continue
        norm_t = texto.normalizar(it["titulo"])
        tj = texto.tejas(norm_t)
        if any(texto.jaccard(tj, otra) > 0.6 for otra in tejas_vistas[-400:]):
            continue
        vistos.add(i)
        tejas_vistas.append(tj)
        norm = norm_t + " " + texto.normalizar(it["descripcion"])[:600]
        toks = texto.tokens(norm_t)
        salida.append({
            "id": i,
            "t": it["titulo"],
            "u": it["link"],
            "f": it["fuente"],
            "fecha": it["fecha"].strftime("%Y-%m-%dT%H:%MZ"),
            "cat": texto.categorias(norm),
            "tono": texto.tono(texto.tokens(norm)),
            "tok": toks,
            "_norm": norm,
            "lugares": geolocalizar(norm, nomenclador) if nomenclador else [],
        })
    return salida


# ---------------------------------------------------------------- nomenclador
def _base_calle(nombre_norm):
    for pref in ("avenida ", "av ", "calle ", "pasaje ", "boulevard "):
        if nombre_norm.startswith(pref):
            return nombre_norm[len(pref):]
    return nombre_norm


def nomenclador_ciudad(cfg, dir_ciudad):
    """Arma el diccionario de lugares de una ciudad a partir de sus propios datos (OSM)."""
    leer = lambda n: json.load(open(os.path.join(dir_ciudad, n), encoding="utf-8"))  # noqa: E731
    bbox = cfg["zona"]["bbox"]
    centro = [round((bbox[0] + bbox[2]) / 2, 6), round((bbox[1] + bbox[3]) / 2, 6)]
    cfg_n = cfg.get("noticias", {})
    zona = {texto.normalizar(a): {"n": cfg["zona"]["nombre"], "lon": centro[0], "lat": centro[1], "tipo": "zona"}
            for a in cfg_n.get("alias", [cfg["zona"]["nombre"]])}

    lugares = {}
    for nombre_archivo in ("lugares.json", "estaciones.json"):
        ruta = os.path.join(dir_ciudad, nombre_archivo)
        if not os.path.exists(ruta):
            continue
        clave = "lugares" if nombre_archivo == "lugares.json" else "estaciones"
        for l in leer(nombre_archivo)[clave]:
            n = texto.normalizar(l.get("n", ""))
            if len(n) >= 8 and n not in texto.STOPWORDS:
                lugares[n] = {"n": l["n"], "lon": l["lon"], "lat": l["lat"], "tipo": l.get("tipo", "lugar")}

    # Calles: punto medio de cada una e intersecciones (nodos compartidos entre calles de nombre distinto).
    puntos = collections.defaultdict(list)
    por_nodo = collections.defaultdict(set)
    for c in leer("calles.json")["calles"]:
        if not c.get("n"):
            continue
        base = _base_calle(texto.normalizar(c["n"]))
        if len(base) < 4:
            continue
        puntos[base].extend(c["c"])
        for p in c["c"]:
            por_nodo[(p[0], p[1])].add(base)
    calles = {}
    for base, pts in puntos.items():
        m = pts[len(pts) // 2]
        calles[base] = {"n": base.title(), "lon": m[0], "lat": m[1], "tipo": "calle"}
    cruces = {}
    for (lon, lat), nombres in por_nodo.items():
        if len(nombres) >= 2:
            ns = sorted(nombres)
            for a in range(len(ns)):
                for b in range(a + 1, len(ns)):
                    cruces.setdefault((ns[a], ns[b]), {"lon": lon, "lat": lat})
    return {
        "zona": zona,
        "lugares": lugares,
        "calles": calles,
        "cruces": cruces,
        "excluir": [texto.normalizar(x) for x in cfg_n.get("excluir", [])],
        "descartar_si": [" %s " % texto.normalizar(x) for x in cfg_n.get("descartar_si", [])],
    }


def geolocalizar(norm, nom):
    """Precisión antes que cobertura: una nota se ubica en la zona solo si nombra la zona o un lugar
    inequívoco. Las calles sueltas (muchas se llaman como países o provincias) solo refinan."""
    if any(x in norm for x in nom.get("descartar_si", [])):
        return []
    for x in nom.get("excluir", []):
        norm = norm.replace(x, " ")
    zonas = texto.buscar_frases(norm, nom["zona"].keys())
    lugares = texto.buscar_frases(norm, nom["lugares"].keys())
    if not zonas and not lugares:
        return []
    salida = [dict(nom["lugares"][l]) for l in lugares]
    calles = texto.buscar_frases(norm, nom["calles"].keys())
    usadas = set()
    for a in range(len(calles)):
        for b in range(a + 1, len(calles)):
            par = tuple(sorted((calles[a], calles[b])))
            mencion = (" %s y %s" % (calles[a], calles[b])) in norm or (" %s y %s" % (calles[b], calles[a])) in norm
            if par in nom["cruces"] and mencion:
                c = nom["cruces"][par]
                salida.append({"n": "%s y %s" % (calles[a].title(), calles[b].title()), "lon": c["lon"], "lat": c["lat"], "tipo": "cruce"})
                usadas.update(par)
    if zonas:
        for c in calles:
            if c not in usadas:
                salida.append(dict(nom["calles"][c]))
        if not salida:
            salida.append(dict(nom["zona"][zonas[0]]))
    return salida[:4]


def nomenclador_pais(cfg_pais, dir_pais):
    deps = json.load(open(os.path.join(dir_pais, "departamentos.json"), encoding="utf-8"))["departamentos"]
    provincias = collections.defaultdict(lambda: [0.0, 0.0, 0])
    for d in deps:
        p = provincias[d["provincia"]]
        p[0] += d["lon"] * d["poblacion"]
        p[1] += d["lat"] * d["poblacion"]
        p[2] += d["poblacion"]
    lugares = {}
    for nombre, (x, y, pob) in provincias.items():
        lugares[texto.normalizar(nombre)] = {"n": nombre, "lon": round(x / pob, 4), "lat": round(y / pob, 4), "tipo": "provincia"}
    genericos = {"capital", "la capital", "general", "el carmen", "la paz", "san lorenzo", "constitucion", "union", "colon", "san martin", "belgrano", "rivadavia", "independencia", "libertad"}
    minimo = cfg_pais.get("noticias", {}).get("poblacion_minima_ciudad", 120000)
    for d in deps:
        n = texto.normalizar(d["nombre"])
        if d["poblacion"] >= minimo and n not in genericos and not n.startswith("comuna") and n not in lugares:
            lugares[n] = {"n": d["nombre"], "lon": d["lon"], "lat": d["lat"], "tipo": "ciudad", "prov": d["provincia"]}
    for alias, destino in cfg_pais.get("noticias", {}).get("alias", {}).items():
        d = lugares.get(texto.normalizar(destino))
        if d:
            lugares[texto.normalizar(alias)] = d
    cfg_n = cfg_pais.get("noticias", {})
    return {"lugares": lugares, "excluir": [texto.normalizar(x) for x in cfg_n.get("excluir", [])]}


CALLE_ANTES = re.compile(r"\b(calle|avenida|av|pasaje|esquina|barrio|club|hotel|teatro|quiniela de|loteria de)\s+[a-z]+( [a-z]+)?")


def geolocalizar_pais(norm, nom):
    """Provincias y ciudades grandes. Se borra antes lo que sigue a "calle", "avenida", "quiniela de", etc.
    para que "avenida Corrientes" no se lea como la provincia."""
    for x in nom.get("excluir", []):
        norm = norm.replace(x, " ")
    norm = CALLE_ANTES.sub(" ", norm)
    return [dict(nom["lugares"][l]) for l in texto.buscar_frases(norm, nom["lugares"].keys())][:3]


# ---------------------------------------------------------------- historial y agregados
def leer_historial(dias=30):
    limite = (AHORA - dt.timedelta(days=dias)).strftime("%Y-%m-%d")
    filas = []
    for ruta in sorted(glob.glob(os.path.join(HISTORIAL, "*.jsonl")))[-3:]:
        with open(ruta, encoding="utf-8") as f:
            for linea in f:
                fila = json.loads(linea)
                if fila["fecha"][:10] >= limite:
                    filas.append(fila)
    return filas


def absorber(procesadas, ambito):
    """Agrega al historial las notas que no estaban. Devuelve cuántas se sumaron."""
    os.makedirs(HISTORIAL, exist_ok=True)
    existentes = {(f["id"], f.get("ambito")) for f in leer_historial(45)}
    nuevas = 0
    por_mes = collections.defaultdict(list)
    for n in procesadas:
        if (n["id"], ambito) in existentes:
            continue
        fila = {k: n[k] for k in ("id", "t", "u", "f", "fecha", "cat", "tono", "lugares")}
        fila["ambito"] = ambito
        fila["tok"] = n["tok"]
        por_mes[n["fecha"][:7]].append(fila)
        nuevas += 1
    for mes, filas in por_mes.items():
        with open(os.path.join(HISTORIAL, mes + ".jsonl"), "a", encoding="utf-8") as f:
            for fila in sorted(filas, key=lambda x: x["fecha"]):
                f.write(json.dumps(fila, ensure_ascii=False, separators=(",", ":")) + "\n")
    return nuevas


def agregados(filas, dias_serie=30):
    """Series diarias por categoría, términos distintivos de las últimas 24 h y tono medio."""
    hace24 = (AHORA - dt.timedelta(hours=24)).strftime("%Y-%m-%dT%H:%MZ")
    foco = collections.Counter()
    fondo = collections.Counter()
    serie = collections.defaultdict(collections.Counter)
    tonos = []
    for f in filas:
        (foco if f["fecha"] >= hace24 else fondo).update(f.get("tok", []))
        dia = f["fecha"][:10]
        serie[dia]["total"] += 1
        for c in f.get("cat", []):
            serie[dia][c] += 1
        if f["fecha"] >= hace24:
            tonos.append(f.get("tono", 0))
    dias = sorted(serie)[-dias_serie:]
    return {
        "terminos": [{"t": t, "z": z, "n": n} for t, z, n in texto.log_odds(foco, fondo)],
        "serie": [{"dia": d, **serie[d]} for d in dias],
        "tono_24h": round(sum(tonos) / len(tonos), 2) if tonos else 0,
        "notas_24h": len(tonos),
    }


def _publicable(fila):
    return {k: fila[k] for k in ("id", "t", "u", "f", "fecha", "cat", "tono", "lugares")}


# ---------------------------------------------------------------- comandos
def actualizar_pais(cfg_pais, dir_pais):
    cfg_n = cfg_pais.get("noticias", {})
    nom = nomenclador_pais(cfg_pais, dir_pais)
    crudas = recolectar(feeds_de(cfg_n, ((cfg_pais.get("medios") or {}).get("argentina") or {})))
    procesadas = procesar(crudas, None, max_dias=7)
    for p in procesadas:
        p["lugares"] = geolocalizar_pais(p["_norm"], nom)
    nuevas = absorber(procesadas, "pais")
    hist = [f for f in leer_historial(30) if f.get("ambito") == "pais"]
    recientes = sorted(hist, key=lambda f: f["fecha"], reverse=True)
    geo = [_publicable(f) for f in recientes if f["lugares"]][: cfg_n.get("max_publicadas", 400)]
    por_lugar = collections.Counter(l["n"] for f in recientes[:1500] for l in f["lugares"])
    log("noticias país: %d leídas, %d nuevas, %d con lugar" % (len(procesadas), nuevas, len(geo)))
    return {
        "actualizado": AHORA.strftime("%Y-%m-%dT%H:%MZ"),
        "items": geo,
        "ultimas": [_publicable(f) for f in recientes[:40]],
        "por_lugar": por_lugar.most_common(30),
        **agregados(hist),
    }


def actualizar_ciudad(cfg, dir_ciudad, cfg_pais=None):
    cfg_n = cfg.get("noticias", {})
    nom = nomenclador_ciudad(cfg, dir_ciudad)
    medios = ((cfg_pais or {}).get("medios") or {}).get(cfg.get("pais", "argentina"), {})
    crudas = recolectar(feeds_de(cfg_n, medios))
    procesadas = procesar(crudas, nom, max_dias=cfg_n.get("ventana_dias", 30))
    relevantes = [p for p in procesadas if p["lugares"]]
    nuevas = absorber(relevantes, cfg["id"])
    hist = [f for f in leer_historial(cfg_n.get("ventana_dias", 30)) if f.get("ambito") == cfg["id"]]
    recientes = sorted(hist, key=lambda f: f["fecha"], reverse=True)
    log("noticias %s: %d leídas, %d de la zona, %d nuevas" % (cfg["id"], len(procesadas), len(relevantes), nuevas))
    return {
        "actualizado": AHORA.strftime("%Y-%m-%dT%H:%MZ"),
        "items": [_publicable(f) for f in recientes[:200]],
        **agregados(hist),
    }
