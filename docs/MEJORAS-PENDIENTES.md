# Mejoras pendientes

Lista viva de lo que falta, ordenada por prioridad. Si tomás algo, abrí un issue para no pisarse.

## Rendimiento y render
- [ ] **Detalle de varias zonas a la vez.** Hoy los tiles vectoriales de OpenFreeMap dan continuidad en todos lados (calles, agua, parques y edificios con su altura de OSM), pero el detalle propio (Tejido Urbano, árboles del censo, locales, agentes) se dibuja solo en la zona activa. Falta cargar el detalle estático de las zonas vecinas visibles (caché LRU de unas 6) y simular agentes solo en la activa.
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
- [ ] Terminar la cola de `scripts/generar-todo.sh` (1.428 zonas) y revisar `logs/fallidas.txt`.
- [ ] Fijar la cabecera de los partidos del AMBA que Georef no resuelve.
- [ ] Más medios por provincia (La Voz, Los Andes y La Gaceta no publican RSS accesible: buscar alternativas).
- [ ] Bolivia: sumar El Deber u otro medio con RSS.
- [ ] Densidad por radio censal y molinetes de subte para el origen de los peatones.
- [ ] Perfiles horarios (mañana, mediodía, tarde y noche).

## Herramientas de análisis
- [ ] Escenarios "¿y si…?": peatonalizar o cortar una calle, abrir una estación.
- [ ] Ciudad de 15 minutos: servicios a pie desde cada esquina.
- [ ] Comparar dos esquinas lado a lado.
- [ ] Sol y sombra por hora con las alturas reales.
- [ ] Reporte descargable de una esquina.

## Repo
- [ ] Mover las zonas generadas a `config/zonas/` y dejar en `config/ciudades/` solo las curadas a mano.
- [ ] Tests de la interfaz (Playwright) para el flujo principal.
