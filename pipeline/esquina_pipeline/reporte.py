"""Prueba de datos: genera docs/reporte.md con fechas, conteos, controles de calidad y gráficos SVG
(hechos con la stdlib, sin dependencias). Se regenera en cada actualización automática."""
import collections
import datetime as dt
import glob
import json
import os

from .fuentes import log

GRIS = "#8b949e"
COLORES = ["#4fd1c5", "#f2b134", "#ff5a7a", "#7aa2ff", "#6ec878", "#be96ff", "#d2b478", "#ff7878", "#aaaaaa"]


def _leer(ruta, defecto=None):
    try:
        with open(ruta, encoding="utf-8") as f:
            return json.load(f)
    except (OSError, ValueError):
        return defecto


def _esc(s):
    return str(s).replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")


def barras_h(datos, titulo, ancho=640, color=COLORES[0], unidad=""):
    """Gráfico de barras horizontales en SVG. `datos` = [(etiqueta, valor)]."""
    alto_barra, sep, izq, arriba = 18, 6, 190, 34
    alto = arriba + len(datos) * (alto_barra + sep) + 10
    maximo = max((v for _, v in datos), default=1) or 1
    filas = []
    for i, (etq, v) in enumerate(datos):
        y = arriba + i * (alto_barra + sep)
        w = (ancho - izq - 90) * v / maximo
        filas.append(
            f'<text x="{izq - 8}" y="{y + 13}" text-anchor="end">{_esc(str(etq)[:30])}</text>'
            f'<rect x="{izq}" y="{y}" width="{w:.1f}" height="{alto_barra}" rx="2" fill="{color}"/>'
            f'<text x="{izq + w + 6:.1f}" y="{y + 13}">{v:,.0f}{unidad}</text>'.replace(",", "."))
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {ancho} {alto}" width="{ancho}" height="{alto}" '
            f'font-family="system-ui, sans-serif" font-size="12" fill="{GRIS}">'
            f'<text x="0" y="16" font-size="14" font-weight="600">{_esc(titulo)}</text>{"".join(filas)}</svg>')


def barras_v(datos, titulo, ancho=640, alto=220, color=COLORES[0]):
    """Serie temporal en barras verticales. `datos` = [(etiqueta, valor)]."""
    izq, abajo, arriba = 34, 30, 30
    n = max(1, len(datos))
    maximo = max((v for _, v in datos), default=1) or 1
    paso = (ancho - izq) / n
    partes = []
    for i, (etq, v) in enumerate(datos):
        h = (alto - abajo - arriba) * v / maximo
        x = izq + i * paso
        partes.append(f'<rect x="{x + 1:.1f}" y="{alto - abajo - h:.1f}" width="{max(1, paso - 2):.1f}" height="{h:.1f}" fill="{color}"><title>{_esc(etq)}: {v}</title></rect>')
        if i % max(1, n // 6) == 0:
            partes.append(f'<text x="{x:.1f}" y="{alto - 10}">{_esc(etq)}</text>')
    partes.append(f'<text x="0" y="{arriba + 4}">{maximo:.0f}</text><text x="0" y="{alto - abajo}">0</text>')
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {ancho} {alto}" width="{ancho}" height="{alto}" '
            f'font-family="system-ui, sans-serif" font-size="11" fill="{GRIS}">'
            f'<text x="0" y="16" font-size="14" font-weight="600">{_esc(titulo)}</text>{"".join(partes)}</svg>')


def _historial(raiz):
    filas = []
    for ruta in sorted(glob.glob(os.path.join(raiz, "datos", "noticias", "*.jsonl"))):
        with open(ruta, encoding="utf-8") as f:
            filas.extend(json.loads(l) for l in f if l.strip())
    return filas


def generar(dir_data, raiz):
    img = os.path.join(raiz, "docs", "img")
    os.makedirs(img, exist_ok=True)
    ahora = dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%d %H:%M UTC")
    estado = _leer(os.path.join(dir_data, "estado.json"), {})
    deps = _leer(os.path.join(dir_data, "argentina", "departamentos.json"), {"departamentos": [], "total": 0})
    rutas = _leer(os.path.join(dir_data, "argentina", "rutas.json"), {"tramos": []})
    sube = _leer(os.path.join(dir_data, "argentina", "sube.json"), {"provincias": []})
    regiones = _leer(os.path.join(dir_data, "regiones.json"), {"ciudades": []})
    hist = _historial(raiz)

    graficos = {}
    # 1. Noticias absorbidas por día (todo el historial)
    por_dia = collections.Counter(f["fecha"][:10] for f in hist)
    dias = sorted(por_dia)[-45:]
    graficos["noticias-por-dia"] = barras_v([(d[5:], por_dia[d]) for d in dias], "Noticias absorbidas por día")
    # 2. Categorías
    cats = collections.Counter(c for f in hist for c in f.get("cat", []))
    graficos["noticias-categorias"] = barras_h(cats.most_common(9), "Noticias por categoría (léxicos, sin IA)", color=COLORES[1])
    # 3. SUBE por modo (top jurisdicciones)
    sube_top = [(p["provincia"].title(), sum(p["usos_diarios"].values())) for p in sube["provincias"][:10]]
    graficos["sube"] = barras_h(sube_top, "Viajes SUBE por día, promedio %s" % sube.get("anio", ""), color=COLORES[3])
    # 4. TMDA: rutas más cargadas
    por_ruta = collections.defaultdict(int)
    for t in rutas["tramos"]:
        por_ruta["RN " + t["r"]] = max(por_ruta["RN " + t["r"]], t["v"])
    graficos["tmda"] = barras_h(sorted(por_ruta.items(), key=lambda x: -x[1])[:10], "TMDA máximo por ruta nacional (vehículos/día)", color=COLORES[1])
    # 5. Población: departamentos más poblados
    graficos["poblacion"] = barras_h([(d["nombre"], d["poblacion"]) for d in deps["departamentos"][:10]], "Departamentos más poblados (Censo 2022)", color=COLORES[0])

    # Barrios con datos
    filas_barrios, alturas = [], []
    for c in regiones["ciudades"]:
        d = os.path.join(dir_data, c["id"])
        ed = _leer(os.path.join(d, "edificios.json"), {}) or {}
        com = (_leer(os.path.join(d, "comercios.json"), {}) or {}).get("comercios", [])
        hab = (_leer(os.path.join(d, "habilitaciones.json"), {}) or {}).get("locales", [])
        lug = (_leer(os.path.join(d, "lugares.json"), {}) or {}).get("lugares", [])
        cal = (_leer(os.path.join(d, "calles.json"), {}) or {}).get("calles", [])
        if c["id"] == "buenos-aires":
            alturas = ed.get("h", [])
        filas_barrios.append("| %s | %s | %s | %s | %s | %s | %s |" % (
            c["zona"]["nombre"], len(cal), len(ed.get("h", [])), sum(1 for x in com if x.get("src") != "habilitacion"),
            len(hab), len(lug), sum(1 for x in lug if x.get("img"))))
    if alturas:
        bins = collections.Counter(min(int(h // 6) * 6, 60) for h in alturas)
        graficos["alturas"] = barras_h([("%d–%d m" % (b, b + 6) if b < 60 else "60 m o más", bins[b]) for b in sorted(bins)],
                                       "Alturas de edificios en Palermo (Tejido Urbano)", color=COLORES[5])

    for nombre, svg in graficos.items():
        with open(os.path.join(img, nombre + ".svg"), "w", encoding="utf-8") as f:
            f.write(svg)

    # Controles de calidad
    controles = [
        ("Población censada entre 40 y 50 millones", 40e6 < deps.get("total", 0) < 50e6, f'{deps.get("total", 0):,}'.replace(",", ".")),
        ("Más de 500 departamentos con población", len(deps["departamentos"]) > 500, len(deps["departamentos"])),
        ("Más de 4.000 tramos de ruta con TMDA > 0", len(rutas["tramos"]) > 4000 and all(t["v"] > 0 for t in rutas["tramos"]), len(rutas["tramos"])),
        ("SUBE con al menos 30 días de datos", sube.get("dias", 0) >= 30, sube.get("dias", 0)),
        ("Noticias sin duplicados por id y ámbito", len({(f["id"], f.get("ambito")) for f in hist}) == len(hist), len(hist)),
        ("Toda noticia de barrio tiene ubicación", all(f["lugares"] for f in hist if f.get("ambito") != "pais"), sum(1 for f in hist if f.get("ambito") != "pais")),
        ("Edificios con altura positiva", all(h > 0 for h in alturas) if alturas else False, len(alturas)),
    ]

    ultimas_24 = [f for f in hist if f["fecha"] >= (dt.datetime.now(dt.timezone.utc) - dt.timedelta(hours=24)).strftime("%Y-%m-%dT%H:%MZ")]
    md = [
        "# Reporte de datos",
        "",
        f"Generado automáticamente el **{ahora}** por `python -m esquina_pipeline reporte`, que corre en cada actualización.",
        "",
        "## Últimas actualizaciones",
        "",
        "| Fuente | Última actualización (UTC) |",
        "|---|---|",
    ] + [f"| {k} | {v} |" for k, v in sorted(estado.items())] + [
        "",
        "## Controles de calidad",
        "",
        "| Control | Resultado | Valor |",
        "|---|---|---|",
    ] + [f"| {n} | {'✅' if ok else '❌'} | {v} |" for n, ok, v in controles] + [
        "",
        "## Barrios con datos",
        "",
        "| Barrio | Calles | Edificios 3D | Comercios OSM | Locales habilitados | Lugares | Con foto |",
        "|---|---|---|---|---|---|---|",
    ] + filas_barrios + [
        "",
        "## Noticias",
        "",
        f"- En el historial: **{len(hist)}** notas desde {min((f['fecha'][:10] for f in hist), default='—')}; **{len(ultimas_24)}** en las últimas 24 h.",
        "",
        "![Noticias por día](img/noticias-por-dia.svg)",
        "",
        "![Noticias por categoría](img/noticias-categorias.svg)",
        "",
        "## País",
        "",
        "![Departamentos más poblados](img/poblacion.svg)",
        "",
        "![TMDA por ruta](img/tmda.svg)",
        "",
        "![SUBE](img/sube.svg)",
        "",
    ]
    if alturas:
        md += ["## Edificios", "", "![Alturas](img/alturas.svg)", ""]
    with open(os.path.join(raiz, "docs", "reporte.md"), "w", encoding="utf-8") as f:
        f.write("\n".join(md))
    log("reporte: docs/reporte.md + %d gráficos" % len(graficos))
