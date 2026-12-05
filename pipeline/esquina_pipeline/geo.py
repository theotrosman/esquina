"""Utilidades geométricas sin dependencias."""
import math

R_TIERRA = 6371008.8


def distancia_m(a, b):
    """Distancia aproximada en metros entre dos puntos [lon, lat] (equirectangular)."""
    lat = math.radians((a[1] + b[1]) / 2)
    dx = math.radians(b[0] - a[0]) * math.cos(lat)
    dy = math.radians(b[1] - a[1])
    return R_TIERRA * math.hypot(dx, dy)


def _dist_punto_segmento(p, a, b):
    ax, ay = a
    bx, by = b
    px, py = p
    dx, dy = bx - ax, by - ay
    if dx == 0 and dy == 0:
        return math.hypot(px - ax, py - ay)
    t = max(0.0, min(1.0, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)))
    return math.hypot(px - (ax + t * dx), py - (ay + t * dy))


def simplificar(coords, tolerancia):
    """Douglas-Peucker iterativo. `tolerancia` en las mismas unidades que las coordenadas."""
    if len(coords) <= 2:
        return list(coords)
    conservar = [False] * len(coords)
    conservar[0] = conservar[-1] = True
    pila = [(0, len(coords) - 1)]
    while pila:
        i, j = pila.pop()
        maxd, idx = 0.0, -1
        for k in range(i + 1, j):
            d = _dist_punto_segmento(coords[k], coords[i], coords[j])
            if d > maxd:
                maxd, idx = d, k
        if maxd > tolerancia and idx > 0:
            conservar[idx] = True
            pila.append((i, idx))
            pila.append((idx, j))
    return [c for c, k in zip(coords, conservar) if k]


def redondear(coords, decimales=5):
    return [[round(c[0], decimales), round(c[1], decimales)] for c in coords]


def _cerca(a, b, tol):
    return a == b if tol <= 0 else abs(a[0] - b[0]) <= tol and abs(a[1] - b[1]) <= tol


def unir_tramos(tramos, tolerancia=0.0):
    """Une polilíneas en el orden dado, invirtiendo las que haga falta para que queden
    continuas. Dos extremos se consideran el mismo punto si están a menos de `tolerancia`
    (en grados). Devuelve una lista de polilíneas (corta donde hay saltos)."""
    resultado, actual, solo_primero = [], [], False
    for t in tramos:
        if not t:
            continue
        if not actual:
            actual, solo_primero = list(t), True
            continue
        fin, ini = actual[-1], actual[0]
        if solo_primero and not (_cerca(fin, t[0], tolerancia) or _cerca(fin, t[-1], tolerancia)) \
                and (_cerca(ini, t[0], tolerancia) or _cerca(ini, t[-1], tolerancia)):
            actual.reverse()
            fin = actual[-1]
        solo_primero = False
        if _cerca(t[0], fin, tolerancia):
            actual.extend(t[1:])
        elif _cerca(t[-1], fin, tolerancia):
            actual.extend(t[-2::-1])
        else:
            resultado.append(actual)
            actual, solo_primero = list(t), True
    if actual:
        resultado.append(actual)
    return resultado


def encadenar(partes, tolerancia):
    """Une partes desordenadas (p. ej. un MultiLineString) en la menor cantidad de líneas:
    a cada punta le pega la parte libre cuyo extremo esté más cerca (si está a < `tolerancia`
    grados). Usa una grilla de extremos para que sea lineal en la cantidad de partes."""
    partes = [list(p) for p in partes if len(p) >= 2]
    usada = [False] * len(partes)
    grilla = {}

    def celda(pt):
        return (int(pt[0] // tolerancia), int(pt[1] // tolerancia))

    for i, p in enumerate(partes):
        for lado, pt in ((0, p[0]), (1, p[-1])):
            grilla.setdefault(celda(pt), []).append((i, lado))

    def mas_cercana(pt):
        cx, cy = celda(pt)
        mejor = None
        for dx in (-1, 0, 1):
            for dy in (-1, 0, 1):
                for i, lado in grilla.get((cx + dx, cy + dy), ()):
                    if usada[i]:
                        continue
                    q = partes[i][0] if lado == 0 else partes[i][-1]
                    d = max(abs(pt[0] - q[0]), abs(pt[1] - q[1]))
                    if d <= tolerancia and (mejor is None or d < mejor[0]):
                        mejor = (d, i, lado)
        return mejor

    lineas = []
    for inicio in range(len(partes)):
        if usada[inicio]:
            continue
        usada[inicio] = True
        actual = list(partes[inicio])
        for hacia_adelante in (True, False):
            while True:
                punta = actual[-1] if hacia_adelante else actual[0]
                m = mas_cercana(punta)
                if not m:
                    break
                _, i, lado = m
                usada[i] = True
                p = partes[i]
                if hacia_adelante:
                    actual.extend(p[1:] if lado == 0 else p[-2::-1])
                else:
                    actual = (p[:-1] if lado == 1 else p[:0:-1]) + actual
        lineas.append(actual)
    return lineas
