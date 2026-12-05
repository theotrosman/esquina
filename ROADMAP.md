# Roadmap

Roadmap público: abrí un issue si querés tomar algún punto o proponer otro.

## v0.1: base (hecho)
- [x] Separación entre motor y configuración: `config/pais.yaml` y `config/ciudades/*.yaml`
- [x] Pipeline reproducible con fuentes públicas: INDEC, Vialidad, SUBE, Georef y OSM
- [x] Vista país: vehículos sobre rutas nacionales (TMDA), población por departamento y gravedad
- [x] Vista calle: peatones, autos y colectivos con agentes y ruteo A*
- [x] Potencial por esquina con el modelo de Huff y la competencia real de OSM
- [x] Sitio estático en Vercel, tests del motor y CI

## v0.2: más precisión en la demanda
- [ ] Densidad por **radio censal** (geometrías de INDEC) en lugar de por departamento
- [ ] Origen de los peatones ponderado por la población del radio y por la cantidad de pisos de los edificios (OSM `building:levels`)
- [ ] **Molinetes de subte** por estación (BA Data) para pesar los orígenes en las estaciones
- [ ] Perfiles horarios: mañana, mediodía, tarde y noche, con un selector de hora
- [ ] Frecuencias reales de colectivo desde GTFS

## v0.3: más ciudades y más país
- [ ] Córdoba, Rosario, Mendoza y Mar del Plata (un YAML cada una)
- [ ] TMDA más reciente y rutas provinciales donde haya datos abiertos
- [ ] Colectivos de larga distancia (CNRT) en la vista país
- [ ] Luces nocturnas **VIIRS / Black Marble** como capa de actividad
- [ ] Tiles vectoriales para zonas más grandes

## v0.4: calibración y validación
- [ ] Calibrar α y β de Huff con datos de ventas o de conteos abiertos
- [ ] Comparar el flujo simulado con conteos peatonales y vehiculares de la ciudad
- [ ] Análisis de sensibilidad: cuánto se mueve el índice si se mueven los parámetros
- [ ] Reporte descargable de una esquina (PDF)

## Ideas
- Comparar dos esquinas lado a lado
- Escenarios: "¿qué pasa si abre un subte acá?"
- Exportar el flujo simulado como GeoJSON
