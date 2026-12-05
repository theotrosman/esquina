"""Clima actual y próximas 24 h (Open-Meteo, datos abiertos, sin clave)."""
from . import fuentes
from .fuentes import log

URL = ("https://api.open-meteo.com/v1/forecast?latitude={lat:.4f}&longitude={lon:.4f}"
       "&current=temperature_2m,precipitation,weather_code,wind_speed_10m,is_day"
       "&hourly=temperature_2m,precipitation_probability,precipitation&forecast_hours=24"
       "&timezone=America%2FArgentina%2FBuenos_Aires")

# Códigos WMO → descripción corta.
WMO = {0: "despejado", 1: "mayormente despejado", 2: "parcialmente nublado", 3: "nublado", 45: "niebla",
       48: "niebla", 51: "llovizna", 53: "llovizna", 55: "llovizna intensa", 61: "lluvia débil", 63: "lluvia",
       65: "lluvia intensa", 80: "chaparrones", 81: "chaparrones", 82: "chaparrones fuertes", 95: "tormenta",
       96: "tormenta con granizo", 99: "tormenta con granizo"}


def actual(lon, lat):
    d = fuentes.descargar_json(URL.format(lon=lon, lat=lat), fresco=True, timeout=30, reintentos=1)
    c = d["current"]
    h = d.get("hourly", {})
    salida = {
        "hora": c["time"],
        "temperatura": c["temperature_2m"],
        "precipitacion_mm": c["precipitation"],
        "viento_kmh": c["wind_speed_10m"],
        "codigo": c["weather_code"],
        "descripcion": WMO.get(c["weather_code"], "—"),
        "de_dia": bool(c.get("is_day", 1)),
        "proximas_24h": [{"hora": t[-5:], "temp": tp, "prob": pp}
                         for t, tp, pp in zip(h.get("time", []), h.get("temperature_2m", []),
                                              h.get("precipitation_probability", []))][::3],
    }
    log("clima: %s, %.1f °C" % (salida["descripcion"], salida["temperatura"]))
    return salida
