# Esquina

**Un simulador abierto de flujo urbano y ubicación comercial.** Elegís un rubro y una esquina, y Esquina te muestra el flujo de personas, autos y colectivos de la zona, renderizado en el mapa, y el potencial de esa esquina frente a las demás.

Funciona con datos públicos reales: el **Censo 2022 de INDEC**, el **tránsito medido por Vialidad Nacional**, los **viajes SUBE**, **OpenStreetMap** e **imágenes satelitales Sentinel‑2**. No necesita servidor: corre entero en el navegador.

> En Argentina, *la esquina* es lo que define si un local anda o no. Este proyecto intenta medirlo de forma transparente.

**Demo:** _(se publica en Vercel; ver [Publicar](#publicar))_

---

## Qué hace

**Escala país (Argentina)**
- Más de 14.000 vehículos animados sobre las rutas nacionales, repartidos según el **Tránsito Medio Diario Anual (TMDA)** que mide Vialidad Nacional en 4.409 tramos.
- La población de los **527 departamentos** según el Censo 2022 (45,6 millones de personas en viviendas particulares), calculada sumando los resultados por radio censal.
- El uso diario de **SUBE** (colectivo, tren y subte) por jurisdicción.
- Los viajes entre ciudades estimados con un **modelo de gravedad**. Es una capa aparte y está marcada como estimación.
- Fondo satelital Sentinel‑2 sin nubes.

**Escala calle (Buenos Aires · Palermo, la primera ciudad)**
- Miles de **peatones**: salen de su casa o de una estación de subte o tren y caminan hasta comercios reales por el camino más corto.
- **Autos** que cruzan la zona por la ruta más rápida, respetando las calles de mano única y usando las avenidas como vías rápidas.
- **Colectivos** que siguen los 147 recorridos reales cargados en OpenStreetMap.
- **Potencial por esquina**: para cada rubro, el modelo de Huff calcula qué parte del flujo capturaría un local nuevo frente a la competencia real, y lo expresa como un índice de 0 a 100 respecto de todas las esquinas de la zona.

## Principios

1. **Los datos van separados del motor.** Cada país y cada ciudad son un archivo YAML en `config/`. El motor no sabe qué ciudad está simulando.
2. **El modelo es explicable.** Usa Huff para la elección del comercio y agentes para el flujo, sin caja negra. Las fórmulas están en [`docs/modelo.md`](docs/modelo.md).
3. **Los resultados son honestos.** El índice compara ubicaciones entre sí: no son ventas. Lo medido (TMDA, Censo, SUBE) y lo modelado (agentes, gravedad, Huff) se muestran siempre por separado.
4. **Es un template.** Lo clonás, cambiás un archivo y tenés tu ciudad. Ver [`docs/nueva-ciudad.md`](docs/nueva-ciudad.md).

## Cómo correrlo

No hace falta instalar nada para ver la demo: los datos ya procesados están en `web/data/`.

```bash
python3 -m http.server 5173 -d web
```

Abrí <http://localhost:5173>. Para entrar directo a la ciudad: <http://localhost:5173/?vista=buenos-aires>.

### Regenerar los datos desde las fuentes

```bash
python3 -m venv .venv && .venv/bin/pip install -r pipeline/requirements.txt
```

```bash
cd pipeline && ../.venv/bin/python -m esquina_pipeline todo
```

El pipeline descarga el Censo (~400 MB en total, queda en caché en `.cache/`), el TMDA, SUBE y OSM, y escribe JSON compactos en `web/data/`. Comandos sueltos: `pais`, `ciudad <id>` y `config` (este último solo recompila los YAML).

### Tests

```bash
npm test
```

```bash
.venv/bin/python -m unittest discover -s pipeline/tests
```

Los tests del motor usan `node --test` y no tienen dependencias. Incluyen una corrida completa sobre los datos reales de Palermo.

## Estructura

```
config/
  pais.yaml                 fuentes nacionales y parámetros del modelo país
  ciudades/buenos-aires.yaml  zona, rubros, parámetros de simulación y de Huff
pipeline/                   Python (solo stdlib + PyYAML): descarga y procesa fuentes públicas
web/                        sitio estático; esto es lo que publica Vercel
  motor/                    motor puro en JS, sin DOM: grafo, ruteo A*, agentes, Huff, gravedad
  app/                      interfaz deck.gl + Web Worker que corre el motor
  data/                     datos procesados (generados por el pipeline)
tests/                      tests del motor (node --test)
docs/                       modelo, fuentes de datos, cómo sumar una ciudad
```

## Fuentes de datos

| Fuente | Qué aporta | Licencia |
|---|---|---|
| INDEC — Censo 2022, resultados por radio censal | población por departamento | CC BY 4.0 |
| Georef (IGN/INDEC) | centroides de departamentos y ubicación censal | CC BY 4.0 |
| Vialidad Nacional — TMDA | tránsito medido en rutas nacionales | CC BY 4.0 |
| Ministerio de Transporte — SUBE | viajes diarios por modo y jurisdicción | CC BY 4.0 |
| OpenStreetMap | calles, sentidos, recorridos de colectivo, estaciones y comercios | ODbL |
| EOX — Sentinel‑2 cloudless 2016 | imagen satelital de fondo | CC BY 4.0 |

Detalle, años de cada fuente y limitaciones en [`docs/datos.md`](docs/datos.md).

## Publicar

El sitio es estático, y `vercel.json` ya apunta a `web/`:

1. Subí el repo a GitHub.
2. En Vercel: **Add New → Project**, importá el repo y dejá la configuración por defecto (no tiene build).
3. Cada push a `main` publica una versión nueva.

Para usarlo como template: en GitHub, **Settings → Template repository**.

## Roadmap

Ver [`ROADMAP.md`](ROADMAP.md). Lo próximo: densidad por radio censal (y no por departamento), molinetes de subte reales, más ciudades (Córdoba, Rosario, Mendoza) y luces nocturnas VIIRS como indicador de actividad.

## Contribuir

Ver [`CONTRIBUTING.md`](CONTRIBUTING.md). Lo que más suma es una ciudad nueva, una fuente de datos abierta o una calibración del modelo con datos reales.

## Licencia

Código bajo [MIT](LICENSE). Cada fuente de datos mantiene su propia licencia (ver la tabla).
