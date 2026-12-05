# Fuentes de datos

Todas son públicas y abiertas. El pipeline (`pipeline/`) las descarga, las guarda en `.cache/` y escribe versiones compactas en `web/data/`.

| Archivo generado | Fuente | Año | Procesamiento |
|---|---|---|---|
| `argentina/departamentos.json` | INDEC, Censo 2022 por radio censal ([datos.gob.ar](https://datos.gob.ar/dataset/censo-nacional-de-poblacion-hogares-y-viviendas-20221)) + Georef | 2022 | suma de `PERSONA_EDADGRU` por departamento; centroides de Georef |
| `argentina/rutas.json` | Vialidad Nacional, TMDA ([datos.gob.ar](https://datos.gob.ar/dataset/transporte-tmda)) | 2017 | unión de las partes de cada tramo, simplificación Douglas‑Peucker (0,002°) |
| `argentina/sube.json` | Ministerio de Transporte, SUBE usos por día ([datos.gob.ar](https://datos.gob.ar/dataset/transporte-sube---cantidad-transacciones-usos-por-fecha)) | 2025 | promedio diario por jurisdicción y modo |
| `<ciudad>/calles.json` | OpenStreetMap (Overpass) | actual | tipo, sentido y geometría |
| `<ciudad>/colectivos.json` | OpenStreetMap, relaciones `route=bus` | actual | recorte a la zona y unión de los tramos |
| `<ciudad>/estaciones.json` | OpenStreetMap, `railway=station` y accesos de subte | actual | — |
| `<ciudad>/comercios.json` | OpenStreetMap, `shop=*` y `amenity` comerciales | actual | se marca el rubro según `config/ciudades/<id>.yaml` |
| `<ciudad>/contexto.json` | Georef `ubicacion` + censo | 2022 | departamento o comuna que contiene la zona |
| fondo satelital | EOX, Sentinel‑2 cloudless 2016 | 2016 | se pide en tiempo real como tiles |

## Limitaciones conocidas

- **El TMDA es de 2017.** Es la última serie georreferenciada publicada en el portal. Si aparece una más nueva, alcanza con cambiar la URL en `config/pais.yaml`.
- **El censo cubre viviendas particulares.** No incluye a quienes viven en viviendas colectivas ni en situación de calle.
- **La cobertura de OSM es desigual.** En Palermo es muy buena; en otras ciudades conviene revisar cuántos comercios y recorridos aparecen antes de sacar conclusiones.
- **Los servidores públicos de Overpass a veces se saturan.** El pipeline prueba varios en orden (ver `osm.servidores` en el YAML de la ciudad).

## Atribución

Si publicás capturas o derivados, citá: INDEC, Vialidad Nacional, Ministerio de Transporte, © colaboradores de OpenStreetMap (ODbL) y Sentinel‑2 cloudless de EOX IT Services GmbH (contiene datos modificados de Copernicus Sentinel 2016).
