# Mejoras pendientes

Lista viva de lo que falta, ordenada por prioridad. Si tomás algo, abrí un issue para no pisarse.

## Rendimiento y render
- [x] Detalle de varias zonas a la vez: se dibujan las 4 zonas más cercanas a la cámara (2 en modo liviano), con gente en las 2 más cercanas. Caché LRU en el worker y en la página.
- [ ] Pasar el armado de `bloquesEdificios` al worker: hoy corre en el hilo principal cuando llega una zona y produce un tirón de 1 o 2 segundos.
- [ ] Bajar el costo de los edificios con muchos barrios en pantalla: fusionar bloques o usar tiles de edificios propios.
- [ ] **Medir la fluidez en máquinas modestas** (notebook sin placa de video, celular) y ajustar los umbrales de `LOD` en `web/app/capas.js`.
- [ ] **Tiles propios** (PMTiles) con edificios, árboles y locales de todo el país, para no depender de un JSON por zona.
- [ ] Mover `web/data` a un almacenamiento de objetos (por ejemplo Cloudflare R2) cuando pase de unos GB.
- [ ] Animar el agua de los tiles vectoriales (hoy se anima el océano de fondo).

## Interfaz
- [ ] Selector de zonas con búsqueda y agrupado por país y provincia (con cientos de zonas, el `<select>` queda largo).
- [ ] Ajustar la paleta de la maqueta en modo claro.
- [ ] Indicador de "cargando zona" sobre el mapa, además del cartel central.
- [ ] Atajos de teclado: buscar con `/` y alternar pestañas con números.

## Datos
- [ ] Valor del suelo: geocodificar las direcciones de "Terrenos: valor de oferta" (GCBA) para sumar USD/m² por esquina.
- [ ] Delitos de más años (2016-2023) para series temporales, y siniestros viales.
- [ ] Datos equivalentes fuera de CABA (delitos y escuelas por provincia).
- [ ] Terminar la cola de `scripts/generar-todo.sh` (1.428 zonas) y revisar `logs/fallidas.txt`.
- [ ] Fijar la cabecera de los partidos del AMBA que Georef no resuelve.
- [ ] Más medios por provincia (La Voz, Los Andes y La Gaceta no publican RSS accesible: buscar alternativas).
- [ ] Bolivia: sumar El Deber u otro medio con RSS.
- [ ] Densidad por radio censal y molinetes de subte para el origen de los peatones.
- [ ] Perfiles horarios (mañana, mediodía, tarde y noche).

## Herramientas de análisis
- [x] Ciencia de datos por esquina: tipologías (k-means), correlaciones, regresión y exportación.
- [ ] Comparar tipologías entre barrios (misma escala para toda la ciudad).
- [ ] Autocorrelación espacial (Moran I) y regresión geográficamente ponderada.
- [ ] Calibrar los perfiles por franja horaria (mañana, mediodía, tarde, noche) con conteos reales; hoy son heurísticos.
- [ ] Modo Seguir: elegir a quién seguir (una línea de colectivo, una persona que entra a un local).
- [ ] Modo Paseo: recorrido automático entre barrios, para videos más largos.
- [x] Escenario "¿y si cortan una calle?" (re-ruteo de los mismos viajes).
- [ ] Más escenarios: peatonalizar una calle, abrir una estación, sumar un local.
- [ ] Ciudad de 15 minutos: servicios a pie desde cada esquina.
- [x] Comparar dos esquinas lado a lado.
- [ ] Exportar la comparación y el escenario como imagen o PDF.
- [ ] Sol y sombra por hora con las alturas reales.
- [ ] Reporte descargable de una esquina.

## Repo
- [ ] Mover las zonas generadas a `config/zonas/` y dejar en `config/ciudades/` solo las curadas a mano.
- [ ] Tests de la interfaz (Playwright) para el flujo principal.
