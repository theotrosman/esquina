"""Descarga con caché local (.cache/) para no golpear los servidores públicos dos veces."""
import hashlib
import json
import os
import sys
import time
import urllib.parse
import urllib.request

RAIZ = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
CACHE = os.path.join(RAIZ, ".cache")
AGENTE = "esquina-sim/0.1 (+https://github.com/; simulador open source)"


def _ruta_cache(clave, extension):
    h = hashlib.sha1(clave.encode("utf-8")).hexdigest()[:16]
    os.makedirs(CACHE, exist_ok=True)
    return os.path.join(CACHE, h + extension)


def log(*args):
    print("  ·", *args, file=sys.stderr, flush=True)


def descargar(url, extension=".bin", datos=None, timeout=300, reintentos=2, fresco=False):
    """Descarga `url` (POST si hay `datos`) y devuelve la ruta del archivo en caché.
    Con `fresco=True` ignora la caché (para fuentes que cambian: noticias, clima, SUBE)."""
    clave = url + ("?" + datos if datos else "")
    ruta = _ruta_cache(clave, extension)
    if not fresco and os.path.exists(ruta) and os.path.getsize(ruta) > 0:
        return ruta
    ultimo = None
    for intento in range(reintentos + 1):
        try:
            log("descargando", url[:110])
            cuerpo = datos.encode("utf-8") if datos else None
            req = urllib.request.Request(url, data=cuerpo, headers={"User-Agent": AGENTE})
            with urllib.request.urlopen(req, timeout=timeout) as r, open(ruta + ".tmp", "wb") as f:
                while True:
                    bloque = r.read(1 << 20)
                    if not bloque:
                        break
                    f.write(bloque)
            os.replace(ruta + ".tmp", ruta)
            return ruta
        except Exception as e:  # noqa: BLE001 — se reintenta cualquier error de red
            ultimo = e
            time.sleep(2 + 3 * intento)
    raise RuntimeError("No se pudo descargar %s: %s" % (url, ultimo))


def descargar_json(url, **kw):
    with open(descargar(url, ".json", **kw), encoding="utf-8") as f:
        return json.load(f)


def overpass(consulta, servidores):
    """Corre una consulta Overpass probando cada servidor en orden."""
    errores = []
    for s in servidores:
        try:
            ruta = descargar(s, ".json", datos="data=" + urllib.parse.quote(consulta), reintentos=1)
            with open(ruta, encoding="utf-8") as f:
                return json.load(f)
        except Exception as e:  # noqa: BLE001
            errores.append("%s: %s" % (s, e))
            ruta = _ruta_cache(s + "?data=" + urllib.parse.quote(consulta), ".json")
            if os.path.exists(ruta):
                os.remove(ruta)
    raise RuntimeError("Overpass falló en todos los servidores:\n" + "\n".join(errores))
