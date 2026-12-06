# Esquina

**Simulador abierto de flujo urbano y ubicación comercial, hecho con datos públicos argentinos.**

Elegís un barrio, buscás una esquina y Esquina te muestra, renderizado en 3D, el flujo de personas, autos y colectivos de la zona. También te muestra los edificios con su altura real, los locales habilitados, los lugares de referencia, las noticias del barrio y el potencial comercial de esa esquina frente a las demás. Corre entero en el navegador, sin servidor, y **se actualiza solo** todos los días.

> En Argentina, *la esquina* es lo que define si un local anda o no. Este proyecto intenta medirlo de forma transparente.

![Palermo como maqueta: manzanas, edificios con altura real, árboles del censo de arbolado, plazas y flujo de peatones, autos y colectivos](docs/img/capturas/maqueta.jpg)

| Argentina: tránsito medido en rutas, población y noticias | Edificios 3D y flujo |
|---|---|
| ![Vista país](docs/img/capturas/argentina.jpg) | ![Palermo 3D](docs/img/capturas/palermo-3d.jpg) |
| **Agentes 3D a nivel calle** | **Noticias del barrio, ubicadas en el mapa** |
| ![Agentes 3D](docs/img/capturas/agentes-3d.jpg) | ![Noticias](docs/img/capturas/noticias.jpg) |

![Buscador y ficha con foto: el Jardín Botánico con su imagen de Wikimedia, enlace a Wikipedia y Street View](docs/img/capturas/ficha-y-buscador.jpg)

---

**Usalo como plantilla para tu ciudad:** [docs/usar-como-template.md](docs/usar-como-template.md) · **Lo que falta:** [docs/MEJORAS-PENDIENTES.md](docs/MEJORAS-PENDIENTES.md)

## Índice
- [Qué hace](#qué-hace)
- [Cómo usarlo](#cómo-usarlo)
- [Correrlo en tu compu](#correrlo-en-tu-compu)
- [Publicarlo en Vercel](#publicarlo-en-vercel)
- [Prueba de datos (ciencia de datos)](#prueba-de-datos-ciencia-de-datos)
- [Fuentes](#fuentes)
- [Cómo funciona por dentro](#cómo-funciona-por-dentro)
- [Sumar barrios y ciudades](#sumar-barrios-y-ciudades)
- [Siguientes pasos](#siguientes-pasos)

## Qué hace

**Escala país.** Unos 9.000 vehículos animados sobre las rutas nacionales, repartidos según el tránsito que **mide** Vialidad Nacional (TMDA) en 4.409 tramos. Muestra la población de los 527 departamentos según el **Censo 2022 de INDEC**, el uso diario de **SUBE** y las noticias del día ubicadas por provincia y ciudad, todo sobre imagen satelital Sentinel‑2.

**Escala barrio** (hoy Palermo, Recoleta, San Nicolás, Belgrano, Caballito y Quilmes centro):
- **Edificios 3D** con la altura relevada por fotogrametría (Tejido Urbano de la Ciudad).
- **Locales**: los de OpenStreetMap más los **locales habilitados por la Ciudad** (AGC), ubicados en su parcela exacta.
- **Fichas con información.** Si tocás un edificio, ves altura, pisos, parcela, uso relevado y los locales habilitados ahí. Si tocás un lugar, ves su foto de Wikimedia y el artículo de Wikipedia. Todas las fichas tienen enlace a Street View.
- **Buscador** de calles, **esquinas** ("Santa Fe y Malabia"), lugares, locales y barrios.
- **Simulación de agentes**: miles de peatones, autos y colectivos (con sus recorridos reales) que se mueven por la red de calles. De cerca se ven en 3D.
- **Potencial por esquina** para seis rubros, calculado con el modelo de Huff con el flujo simulado como demanda y la competencia real.
- **Noticias del barrio** ubicadas en el mapa ("Corte en Santa Fe y Scalabrini Ortiz" cae en esa esquina) y **clima en vivo**: si llueve, sale menos gente a la calle.

## Cómo usarlo

### Modos de uso
Arriba al centro elegís para qué usar el mapa:

| Grupo | Modo | Para qué sirve |
|---|---|---|
| Ver | **Explorar** | el mapa libre: maqueta 3D, edificios, árboles, gente, lugares y noticias |
| Ver | **Flujo** | "rayos X": fondo oscuro y solo el movimiento y el calor de personas, autos y colectivos |
| Ver | **Alturas** | edificios coloreados por altura (de casas a torres): perfil urbano, desarrollo inmobiliario |
| Ver | **Locales** | cada comercio con el color de su rubro y la densidad comercial: dónde se concentra la oferta |
| Ver | **Transporte** | los recorridos de cada línea de colectivo, las estaciones y los colectivos en movimiento |
| Ver | **Noticias** | el mapa de las noticias del barrio |
| Analizar | **Potencial comercial** | índice de 0 a 100 por esquina para un rubro (modelo de Huff) |
| Analizar | **Comparar dos esquinas** | tocás A y B y ves potencial, flujo, demanda y competencia lado a lado |
| Analizar | **¿Y si cortan una calle?** | tocás una cuadra, se corta y los mismos viajes se re-rutean: en rojo dónde aumenta el flujo, en azul dónde baja |
| Cámara | **Paseo** | la cámara gira sola alrededor de la zona |
| Cámara | **Seguir** | la cámara sigue a un colectivo, una persona o un auto, a nivel de calle |
| Cámara | **Cine** | sin interfaz, la cámara pasea sola: para grabar (Esc para volver) |

Con **Hora** elegís la franja del día: mañana (08:00), mediodía (13:00), tarde (18:30, hora pico) o noche (22:00). Cada franja vuelve a simular la zona con otra cantidad de gente y autos, y de noche cambia la luz. Los perfiles son estimaciones que se ajustan por zona en `simulacion.franjas`.

Sumar un modo nuevo = una entrada en `MODOS` (`web/app/main.js`), una opción en el selector de `web/index.html` y, si hace falta, sus capas en `web/app/capas.js`.

### Paso a paso

El panel de la izquierda tiene una barra de íconos, una pestaña por tarea:

| Pestaña | Para qué |
|---|---|
| **Explorar** | elegir país o barrio, buscar calles, esquinas, lugares (también por tipo: "shopping", "hospital", "subte") y ver fichas |
| **Analizar** | potencial comercial de una esquina por rubro y mejores esquinas del barrio |
| **Noticias** | pulso del día, términos destacados y notas ubicadas en el mapa |
| **Capas** | qué se dibuja: edificios, árboles, agentes, lugares, potencial, calor, etc. |
| **Datos** | cuándo se actualizó cada fuente, el reporte de calidad y las fuentes |
| **Ajustes** | tema claro u oscuro, fondo (maqueta o satélite), calidad y vista cenital; se guardan en el navegador |
| **Ayuda** | la guía de uso (también aparece sola en la primera visita) |

Sumar una herramienta nueva es agregar un botón en `#rail` y un bloque `.pestana` en `web/index.html`.

1. **Elegí la escala**: el botón *Argentina* o el selector de *Barrios*.
2. **Buscá** una calle, una esquina (`santa fe y scalabrini`), un lugar (`botánico`) o un barrio (`recoleta`).
3. **Acercate**: los edificios aparecen a partir del zoom 14, los nombres de calles y lugares a partir del 16 y las personas y los autos en 3D desde el 16,6. Lejos del barrio se ven solo los contornos de los barrios, así nada se traba.
4. **Tocá** un edificio, un local o un lugar para ver su ficha.
5. **Elegí un rubro** y tocá una esquina: te da un índice de 0 a 100 frente a todas las esquinas del barrio y te lista las mejores.
6. **El reloj** de abajo muestra la hora simulada (un día hábil de 08:00 a 08:15, que se repite) y la barra muestra cuánto falta de esa ventana. Con *Velocidad* elegís cuántos segundos simulados pasan por cada segundo real.
7. Si tu compu no llega a 40 cuadros por segundo, se activa sola la casilla **Modo liviano**, que usa menos agentes y menos resolución. También la podés tildar a mano.

## Correrlo en tu compu

Solo necesitás Python 3, que ya viene en macOS y Linux. Los datos ya procesados vienen en el repo. Atajos: `make servir`, `make test`, `make ciudad ID=<id>` y `make generar-todo` (`make` sin argumentos lista todo).

```bash
git clone https://github.com/theotrosman/esquina.git && cd esquina
```

```bash
python3 -m http.server 5173 -d web
```

Abrí <http://localhost:5173>, o entrá directo a un barrio: <http://localhost:5173/?vista=caba-recoleta>.

### Regenerar los datos desde las fuentes

```bash
python3 -m venv .venv && .venv/bin/pip install -r pipeline/requirements.txt
```

```bash
cd pipeline && ../.venv/bin/python -m esquina_pipeline todo
```

| Comando | Qué hace | Frecuencia automática |
|---|---|---|
| `vivo` | noticias, clima y reporte | cada 3 h |
| `sube` | viajes SUBE del año en curso | diaria |
| `ciudad --sin-edificios --solo-existentes` | calles, colectivos, comercios y lugares de los barrios cargados | semanal |
| `ciudad <id> [<id> ...]` | todo de un barrio, incluidos edificios, locales habilitados y usos del suelo | manual |
| `barrios` | crea un YAML por cada barrio de CABA y partido del AMBA | manual |
| `pais` | censo (~400 MB), rutas y SUBE | manual |
| `reporte` | `docs/reporte.md` con controles de calidad y gráficos | con `vivo` |
| `todo` | todo lo anterior para los barrios configurados | manual |

Las descargas grandes (el censo y el Tejido Urbano, de ~1 GB) quedan en caché en `.cache/`.

### Tests

```bash
npm test
```

```bash
.venv/bin/python -m unittest discover -s pipeline/tests
```

Hay 16 tests del motor JS (con `node --test`, sin dependencias) y 17 del pipeline: geometría, ruteo, Huff, agentes, buscador, noticias, deduplicación y geolocalización. La CI los corre en cada push, y el workflow de datos los vuelve a correr antes de commitear datos nuevos.

## Publicarlo en Vercel

1. **Add New → Project** e importás el repo.
2. En **Settings → Build and Deployment**, dejá el **Root Directory vacío** (la raíz del repo).
3. No hace falta configurar nada más: `vercel.json` corre `scripts/vercel-build.mjs`, que copia `web/` a `public/`. Funciona aunque el Root Directory quede en `web/` o en `pipeline/`.
4. Cada commit del bot de datos publica una versión nueva.

Para usarlo como plantilla: **Use this template** en GitHub. El repo ya está marcado como template.

## Ciencia de datos en el mapa

Con el modo **Ciencia de datos** (o la pestaña **Ciencia**), cada barrio se convierte en una tabla con **una fila por esquina** y **17 variables**:

| Variable | Fuente |
|---|---|
| flujo peatonal y vehicular | simulación de agentes (por franja horaria) |
| comercios y locales habilitados a 200 m | OpenStreetMap + Habilitaciones GCBA |
| lugares de referencia a 300 m | OpenStreetMap |
| altura media de la edificación a 150 m | Tejido Urbano GCBA |
| árboles a 100 m | Censo de arbolado GCBA |
| cercanía a subte o tren, paradas y líneas de colectivo | OpenStreetMap |
| escuelas, bancos, salud y bicicleteros | GCBA (escuelas) + OpenStreetMap |
| delitos y delitos nocturnos a 200 m | Mapa del Delito GCBA 2023 (con tipo y franja horaria) |
| menciones en noticias a 400 m | noticias geolocalizadas del pipeline |

Sobre esa tabla, en el navegador:

- **Tipologías de esquinas** con k-means (k-means++, variables estandarizadas). Cada tipología recibe un nombre automático según su perfil, por ejemplo "Residencial tranquila" o "Comercial y de mucho paso", y se pinta en el mapa.
- **Mapa de cualquier variable** con una rampa de color.
- **Matriz de correlación** de Pearson.
- **Regresión lineal** con coeficientes estandarizados para preguntar qué explica una variable (por ejemplo, los comercios). Incluye el R².
- **Descarga en CSV y GeoJSON** para seguir en Python, R o QGIS.

El código está en `web/motor/ciencia.js` y tiene tests. Las variables simuladas (flujo) son estimaciones, y la regresión muestra asociaciones, no causas.

## Prueba de datos (ciencia de datos)

Todo el procesamiento es clásico, auditable y reproducible, sin modelos de IA. Cada actualización regenera [`docs/reporte.md`](docs/reporte.md) con la fecha de cada fuente, **controles de calidad** que tienen que dar ✅ y estos gráficos:

| | |
|---|---|
| ![Noticias por día](docs/img/noticias-por-dia.svg) | ![Categorías](docs/img/noticias-categorias.svg) |
| ![Alturas de edificios](docs/img/alturas.svg) | ![TMDA](docs/img/tmda.svg) |
| ![Población](docs/img/poblacion.svg) | ![SUBE](docs/img/sube.svg) |

Técnicas usadas:

| Problema | Técnica | Dónde |
|---|---|---|
| Población por departamento | suma de microdatos agregados por radio censal (Censo 2022) | `pipeline/esquina_pipeline/pais.py` |
| Rutas desordenadas | encadenado de partes con grilla de extremos + Douglas‑Peucker | `geo.py` |
| Ubicar locales sin coordenadas | cruce por parcela (sección‑manzana‑parcela) con el Tejido Urbano | `locales.py` |
| Noticias duplicadas | Jaccard sobre tejas de 3 palabras | `noticias.py` |
| Clasificar noticias | léxicos por categoría y tono léxico | `texto.py` |
| Ubicar noticias | nomenclador con calles, intersecciones, lugares y estaciones reales + reglas contra homónimos | `noticias.py` |
| Temas del día | log-odds con prior de Dirichlet (Monroe et al., 2008) | `texto.py` |
| Flujo peatonal y vehicular | agentes con ruteo A* sobre grafo CSR | `web/motor/` |
| Potencial comercial | modelo de Huff (1963) e índice percentil | `web/motor/huff.js` |
| Viajes entre ciudades | modelo de gravedad (marcado como estimación) | `web/motor/nacional.js` |

El historial de noticias completo queda en `datos/noticias/AAAA-MM.jsonl`, append-only, con titular, enlace, fuente, fecha, categorías, tono y lugares. El cuerpo de las notas no se guarda nunca. Los titulares y CUIT de las habilitaciones tampoco.

## Fuentes

| Fuente | Qué aporta | Año | Licencia |
|---|---|---|---|
| INDEC — Censo 2022 por radio censal | población | 2022 | CC BY 4.0 |
| Georef (IGN/INDEC) | centroides y ubicación censal | actual | CC BY 4.0 |
| Vialidad Nacional — TMDA | tránsito medido en rutas nacionales | 2017 | CC BY 4.0 |
| Ministerio de Transporte — SUBE | viajes diarios por modo y jurisdicción | año en curso | CC BY 4.0 |
| GCBA — Tejido Urbano | altura de cada construcción | 2021 | CC BY 2.5 AR |
| GCBA — Habilitaciones Aprobadas (AGC) | locales habilitados con rubro, superficie y fecha | 2023–2024 | CC BY 2.5 AR |
| GCBA — Relevamiento de Usos del Suelo | uso, pisos y nombre por parcela | 2008 | CC BY 2.5 AR |
| GCBA — Barrios | polígonos de los 48 barrios | actual | CC BY 2.5 AR |
| OpenStreetMap | calles, sentidos, colectivos, estaciones, comercios y lugares | semanal | ODbL |
| Wikidata / Wikimedia Commons | fotos y artículos de lugares | actual | CC BY-SA / varias |
| Medios (RSS) y Google Noticias | titulares y enlaces | cada 3 h | se enlaza a la fuente |
| Open-Meteo | clima actual | cada 3 h | CC BY 4.0 |
| GCBA — Mapa del Delito | delitos con tipo, ubicación y franja horaria | 2023 | CC BY 2.5 AR |
| GCBA — Establecimientos educativos | escuelas con ubicación | actual | CC BY 2.5 AR |
| GCBA — Ciclovías | red de ciclovías | actual | CC BY 2.5 AR |
| OpenStreetMap (servicios) | paradas de colectivo, bancos, salud, policía, bicicleteros | semanal | ODbL |
| EOX — Sentinel‑2 cloudless | imagen satelital | 2016 | CC BY 4.0 |

Más detalle en [`docs/datos.md`](docs/datos.md), [`docs/noticias.md`](docs/noticias.md) y [`docs/modelo.md`](docs/modelo.md).

## Cómo funciona por dentro

```
config/                     un YAML por país y por barrio: el motor no sabe qué ciudad simula
pipeline/                   Python (stdlib + PyYAML): descarga, procesa y escribe JSON compactos
web/                        sitio estático (deck.gl desde CDN, sin build)
  motor/                    JS puro y testeable: grafo, A*, agentes, Huff, gravedad
  app/                      interfaz + Web Worker que corre el motor
  data/                     datos procesados (los actualiza el bot)
datos/noticias/             historial de noticias (append-only)
docs/                       modelo, fuentes, reporte de datos y gráficos
.github/workflows/          CI + actualización automática
scripts/vercel-build.mjs    build de Vercel
```

**Mapa continuo.** Las calles, el agua, los parques y los edificios de cualquier lugar salen de tiles vectoriales de OpenStreetMap (OpenFreeMap, sin clave). Se cargan solos alrededor de la cámara y los lejanos se descartan. Sobre eso, cada zona generada suma su detalle: Tejido Urbano, árboles del censo, locales, noticias y agentes. Lejos del suelo se ve la tierra de Sudamérica (Natural Earth) sobre un océano animado: nunca quedan huecos negros.

**Rendimiento.** La simulación corre en un Web Worker. Los edificios, las parcelas y los locales, que son lo más pesado, se descargan recién cuando te acercás. Los edificios se parten en una grilla de bloques y solo se dibujan los que están en pantalla. Las etiquetas aparecen por niveles de zoom. Los agentes 3D se calculan solo para lo visible y con tope por tipo. La resolución se limita a 1,25×, y si la máquina anda lenta se activa el modo liviano.

## Generar toda Argentina y los países limítrofes

`scripts/generar-todo.sh` recorre `config/cola.txt` en orden de prioridad y va **subiendo los avances al repo**, con un commit cada 3 zonas:

1. los 48 barrios de CABA;
2. los partidos del conurbano;
3. los barrios (`place=suburb`) de las 12 ciudades más grandes del país;
4. cada ciudad y pueblo de más de 10.000 habitantes;
5. las ciudades de Uruguay, Paraguay, Bolivia, Chile y Brasil.

No usa IA ni gasta nada: es el mismo pipeline de datos. Se puede cortar y relanzar, porque retoma donde quedó. Corre en tu compu:

```bash
caffeinate -i nohup ./scripts/generar-todo.sh > logs/generar.log 2>&1 &
```

Para ver el avance:

```bash
tail -f logs/generar.log
```

Variables: `LIMITE_MB` (tope del tamaño de `web/data`; por defecto 2500, por los límites de GitHub y Vercel), `POR_COMMIT` y `PAUSA` (segundos entre zonas, para no saturar Overpass). Con cientos de zonas, el workflow automático rota: cada corrida actualiza las 25 zonas con noticias más viejas y, una vez por semana, las 20 con datos de OSM más viejos.

## Sumar barrios y ciudades

Ya hay un YAML para cada uno de los **48 barrios de CABA** y para 16 partidos del conurbano (`config/ciudades/caba-*.yaml` y `amba-*.yaml`). Para generar los datos de uno:

```bash
cd pipeline && ../.venv/bin/python -m esquina_pipeline ciudad caba-villa-crespo
```

Después corré `vivo` para traer sus noticias y su clima, y aparece solo en el selector de barrios. Para otra ciudad o país, ver [`docs/nueva-ciudad.md`](docs/nueva-ciudad.md).

## Qué más se puede hacer con el simulador

Ya hecho: potencial por esquina (Huff), fichas de edificios y locales, buscador de direcciones, noticias geolocalizadas y clima.

Lo que permite la base actual, ordenado por impacto y esfuerzo:

| Idea | Qué responde | Con qué datos |
|---|---|---|
| **Escenarios "¿y si…?"** | ¿qué pasa con el flujo si se peatonaliza una calle, se corta una avenida o abre una estación? | grafo de calles + re-simulación en el Worker |
| **Ciudad de 15 minutos** | ¿cuántos servicios (farmacia, escuela, plaza, transporte, salud) hay a 15 min caminando de cada esquina? | ruteo peatonal + lugares + comercios |
| **Comparar dos esquinas** | ¿esta o aquella, para mi rubro? | evaluador actual, lado a lado |
| **Sol y sombra por hora** | ¿qué vereda tiene sol al mediodía (gastronomía, terrazas)? | alturas reales + sombras de deck.gl |
| **Precio vs. flujo** | ¿dónde el alquiler es barato para el flujo que tiene? | terrenos y locales en oferta (GCBA) |
| **Riesgo vial** | ¿dónde se cruzan mucho flujo y siniestros? | siniestros viales (datos abiertos) + flujo simulado |
| **Ruido y emisiones estimadas** | ¿qué cuadras son más ruidosas? | flujo de autos y colectivos por tramo |
| **Impacto de eventos** | ¿qué pasa con un recital o una feria? | noticias de eventos + aumento de agentes |
| **Reporte de una esquina** | un PDF o JSON para compartir | API estática por zona |
| **Accesos de transporte** | ¿desde dónde llega la gente a esta esquina en colectivo o subte? | recorridos OSM + GTFS |

## Siguientes pasos

Lo que sigue, en orden. Abrí un issue si querés tomar alguno.

1. **Terminar de generar todas las zonas** con `scripts/generar-todo.sh` (en curso). Además hay que fijar a mano la cabecera de los 8 partidos que Georef no resolvió: Almirante Brown, Esteban Echeverría, General San Martín, José C. Paz, La Matanza, Malvinas Argentinas, Tres de Febrero y Vicente López.
2. **Mover los datos a un almacenamiento de objetos** (por ejemplo Cloudflare R2) cuando `web/data` pase de unos GB, y dejar en el repo solo el índice.
3. **Vista "toda la Ciudad"** que cargue cada barrio al acercarse, sin tener que elegirlo.
4. **Buscador por altura** ("Santa Fe 3200") usando las direcciones de las habilitaciones y del relevamiento de usos del suelo.
5. **Más locales y fotos de fachadas**: sumar las habilitaciones de años anteriores y Mapillary (fotos a nivel calle, requiere token) en las fichas.
6. **Densidad por radio censal** para el origen de los peatones, y **molinetes de subte** reales.
7. **Perfiles horarios** (mañana, mediodía, tarde y noche) en lugar de una sola ventana de 08:00 a 08:15.
8. **Herramientas de la tabla de arriba**, empezando por escenarios y ciudad de 15 minutos.
9. **Calibración** del modelo de Huff con conteos reales.

Detalle en [`ROADMAP.md`](ROADMAP.md).

## Contribuir

Ver [`CONTRIBUTING.md`](CONTRIBUTING.md). Lo que más suma es un barrio o una ciudad nueva, una fuente abierta o una calibración con datos reales.

## Licencia

Código bajo [MIT](LICENSE). Cada fuente de datos mantiene su licencia (ver la tabla).
