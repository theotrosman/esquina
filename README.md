# Esquina

**Un simulador abierto de flujo urbano y ubicación comercial.** Elegís un rubro y una esquina, y Esquina te muestra el flujo de personas, autos y colectivos de la zona, renderizado en el mapa, y el potencial de esa esquina frente a las demás.

Funciona con datos públicos reales: el **Censo 2022 de INDEC**, el **tránsito medido por Vialidad Nacional**, los **viajes SUBE**, el **relevamiento de alturas de edificios de la Ciudad**, **OpenStreetMap**, **noticias de medios argentinos**, el **clima en vivo** e **imágenes satelitales Sentinel‑2**. No necesita servidor: corre entero en el navegador.

**Se actualiza solo.** Un workflow de GitHub Actions baja las fuentes, las procesa con técnicas clásicas de ciencia de datos (sin IA) y commitea los resultados al repo: noticias y clima cada 3 horas, SUBE todos los días y OpenStreetMap todas las semanas. Cada commit publica una versión nueva en Vercel.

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

**Escala calle (Buenos Aires · Palermo, el primer barrio)**
- **Edificios en 3D** con su altura real (Tejido Urbano de la Ciudad, relevado por fotogrametría).
- **Nombres de calles** y **lugares de referencia**: shoppings, parques, museos, lugares emblemáticos, teatros, hospitales y universidades.
- **Peatones, autos y colectivos en 3D** cuando te acercás mucho. De lejos se ven como estelas de flujo.
- Miles de **peatones**: salen de su casa o de una estación de subte o tren y caminan hasta comercios reales por el camino más corto.
- **Autos** que cruzan la zona por la ruta más rápida, respetando las calles de mano única y usando las avenidas como vías rápidas.
- **Colectivos** que siguen los 147 recorridos reales cargados en OpenStreetMap.
- **Noticias de la zona** en el mapa: cada titular se ubica en el lugar que nombra. Si dice "Santa Fe y Scalabrini Ortiz", va a esa esquina.
- **Clima en vivo**: si llueve, la simulación saca menos peatones a la calle.
- **Potencial por esquina**: para cada rubro, el modelo de Huff calcula qué parte del flujo capturaría un local nuevo frente a la competencia real, y lo expresa como un índice de 0 a 100 respecto de todas las esquinas de la zona.

## Rendimiento: se dibuja lo que está cerca

El mapa decide qué dibujar según el zoom y lo que hay en pantalla:

| Zoom | Qué aparece |
|---|---|
| país | rutas, vehículos, población, noticias por provincia |
| ≥ 13,5 | lugares importantes (shoppings, emblemáticos) |
| ≥ 13,8 | edificios 3D (aparecen con fundido) |
| ≥ 14,6 | todos los lugares con nombre |
| ≥ 15,4 | nombres de calles, con filtro de colisiones |
| ≥ 16,2 | peatones, autos y colectivos como modelos 3D, solo los que están en pantalla y con tope por tipo |

La simulación corre en un Web Worker, la resolución se limita a 1,5× y las capas que no se usan no se crean.

## Noticias sin IA

Las noticias se procesan con técnicas clásicas y auditables (detalle en [`docs/noticias.md`](docs/noticias.md)):

1. **Deduplicación** por enlace y por titulares casi iguales (Jaccard sobre tejas de 3 palabras).
2. **Clasificación** por léxicos: tránsito, transporte, comercio, inmobiliario, seguridad, obras, eventos, clima y economía.
3. **Tono** léxico, en una escala de −1 a 1.
4. **Geolocalización** con un nomenclador armado con las calles, intersecciones, lugares y estaciones reales de cada zona. Las provincias y ciudades salen del censo. Hay reglas contra homónimos: "Martín Palermo", la Plaza Italia de Santiago de Chile, "avenida Corrientes" y otros.
5. **Términos del día** con log-odds y prior de Dirichlet: lo que se dice hoy y no se decía en los 30 días anteriores.

Todo queda absorbido en el repo: `datos/noticias/AAAA-MM.jsonl` es un historial append-only con titular, enlace, fuente, fecha, categorías, tono y lugares. Del cuerpo de las notas no se guarda nada.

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

El pipeline descarga el Censo (~400 MB), el Tejido Urbano (~1 GB, en streaming), el TMDA, SUBE, OSM, las noticias y el clima. Las descargas quedan en caché en `.cache/` y el resultado se escribe como JSON compacto en `web/data/`.

| Comando | Qué hace | Frecuencia automática |
|---|---|---|
| `vivo` | noticias y clima | cada 3 h |
| `sube` | viajes SUBE del año en curso | diaria |
| `ciudad [id] [--sin-edificios]` | calles, colectivos, comercios, lugares y edificios | semanal (sin edificios) |
| `pais` | censo, rutas y SUBE | manual |
| `todo` | todo lo anterior | manual |
| `config` | solo recompila los YAML | — |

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
  pais.yaml                 fuentes nacionales, feeds de noticias y parámetros del modelo país
  ciudades/buenos-aires.yaml  zona, rubros, parámetros de simulación y de Huff
pipeline/                   Python (solo stdlib + PyYAML): descarga y procesa fuentes públicas
web/                        sitio estático; esto es lo que publica Vercel
  motor/                    motor puro en JS, sin DOM: grafo, ruteo A*, agentes, Huff, gravedad
  app/                      interfaz deck.gl + Web Worker que corre el motor
  data/                     datos procesados (los regenera el workflow automático)
datos/noticias/             historial de noticias procesadas, append-only (AAAA-MM.jsonl)
.github/workflows/          CI y actualización automática de datos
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
| OpenStreetMap | calles, sentidos, recorridos de colectivo, estaciones, comercios y lugares | ODbL |
| GCBA — Tejido Urbano | altura de cada construcción (edificios 3D) | CC BY 2.5 AR |
| Medios argentinos (RSS) y Google Noticias | titulares y enlaces | se enlaza a la fuente |
| Open-Meteo | clima actual y pronóstico de 24 h | CC BY 4.0 |
| EOX — Sentinel‑2 cloudless 2016 | imagen satelital de fondo | CC BY 4.0 |

Detalle, años de cada fuente y limitaciones en [`docs/datos.md`](docs/datos.md).

## Publicar

El sitio es estático, y `vercel.json` ya apunta a `web/`:

1. Subí el repo a GitHub.
2. En Vercel: **Add New → Project**, importá el repo y dejá la configuración por defecto (no tiene build).
3. Cada push a `main` publica una versión nueva.

Para usarlo como template: en GitHub, **Settings → Template repository**.

## Próximo paso: más barrios

Hoy se simula un solo barrio (Palermo). Lo siguiente es **cubrir más barrios de Buenos Aires** y después otras ciudades. Cada barrio es un YAML nuevo en `config/ciudades/`:

```yaml
id: recoleta
nombre: Buenos Aires
zona:
  nombre: Recoleta
  bbox: [-58.4080, -34.5960, -58.3830, -34.5800]
```

```bash
cd pipeline && ../.venv/bin/python -m esquina_pipeline ciudad recoleta && ../.venv/bin/python -m esquina_pipeline vivo
```

Barrios en cola, por orden: **Microcentro y San Nicolás, Recoleta, Belgrano, Caballito, Villa Crespo, San Telmo, Almagro, Núñez y Flores**. Cada uno suma su simulación, sus edificios, sus lugares y su feed de noticias, y aparece solo en el selector de vistas. Si querés tomar uno, abrí un issue que diga "Barrio: <nombre>".

Después vienen la densidad por radio censal, los molinetes de subte reales y otras ciudades (Córdoba, Rosario y Mendoza). Ver [`ROADMAP.md`](ROADMAP.md).

## Contribuir

Ver [`CONTRIBUTING.md`](CONTRIBUTING.md). Lo que más suma es una ciudad nueva, una fuente de datos abierta o una calibración del modelo con datos reales.

## Licencia

Código bajo [MIT](LICENSE). Cada fuente de datos mantiene su propia licencia (ver la tabla).
