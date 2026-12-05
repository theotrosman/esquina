# Roadmap

Roadmap público: abrí un issue si querés tomar algún punto o proponer otro.

## v0.1: base (hecho)
- [x] Separación entre motor y configuración: `config/pais.yaml` y `config/ciudades/*.yaml`
- [x] Pipeline reproducible con fuentes públicas: INDEC, Vialidad, SUBE, Georef y OSM
- [x] Vista país: vehículos sobre rutas nacionales (TMDA), población por departamento y gravedad
- [x] Vista calle: peatones, autos y colectivos con agentes y ruteo A*
- [x] Potencial por esquina con el modelo de Huff y la competencia real de OSM
- [x] Sitio estático en Vercel, tests del motor y CI

## v0.2: datos vivos y 3D (hecho)
- [x] Actualización autónoma con GitHub Actions: noticias y clima (3 h), SUBE (diaria) y OSM (semanal)
- [x] Noticias procesadas sin IA: deduplicación, léxicos, tono, nomenclador geográfico y log-odds
- [x] Historial de noticias en el repo (`datos/noticias/`)
- [x] Edificios 3D con altura real (GCBA Tejido Urbano) y agentes 3D al acercarse
- [x] Nombres de calles y lugares de referencia
- [x] Nivel de detalle por zoom para que el mapa no se trabe

## v0.3: barrios, fichas y rendimiento (hecho)
- [x] YAML para los 48 barrios de CABA (polígonos oficiales) y 16 partidos del conurbano
- [x] Datos de Palermo, Recoleta, San Nicolás, Belgrano, Caballito y Quilmes centro
- [x] Locales habilitados (AGC) ubicados por parcela; usos del suelo por parcela
- [x] Fichas de edificios, locales y lugares con foto (Wikimedia) y Street View
- [x] Buscador de calles, esquinas, lugares, locales y barrios
- [x] Carga diferida de edificios, bloques en pantalla, etiquetas por zoom y modo liviano
- [x] Reporte automático de datos con controles de calidad y gráficos

## Próximo: todo el AMBA
- [ ] Generar datos de los 42 barrios porteños restantes (`ciudad caba-<barrio>`)
- [ ] Fijar a mano la cabecera de los 8 partidos que Georef no resolvió
- [ ] Vista "toda la Ciudad" que cargue cada barrio al acercarse
- [ ] Buscador por altura ("Santa Fe 3200")

## v0.4: más precisión en la demanda
- [ ] Densidad por **radio censal** (geometrías de INDEC) en lugar de por departamento
- [ ] Origen de los peatones ponderado por la población del radio y por la cantidad de pisos de los edificios (OSM `building:levels`)
- [ ] **Molinetes de subte** por estación (BA Data) para pesar los orígenes en las estaciones
- [ ] Perfiles horarios: mañana, mediodía, tarde y noche, con un selector de hora
- [ ] Frecuencias reales de colectivo desde GTFS

## v0.5: más ciudades y más país
- [ ] Córdoba, Rosario, Mendoza y Mar del Plata (un YAML cada una)
- [ ] TMDA más reciente y rutas provinciales donde haya datos abiertos
- [ ] Colectivos de larga distancia (CNRT) en la vista país
- [ ] Luces nocturnas **VIIRS / Black Marble** como capa de actividad
- [ ] Tiles vectoriales para zonas más grandes

## v0.6: calibración y validación
- [ ] Calibrar α y β de Huff con datos de ventas o de conteos abiertos
- [ ] Comparar el flujo simulado con conteos peatonales y vehiculares de la ciudad
- [ ] Análisis de sensibilidad: cuánto se mueve el índice si se mueven los parámetros
- [ ] Reporte descargable de una esquina (PDF)

## Ideas
- Comparar dos esquinas lado a lado
- Escenarios: "¿qué pasa si abre un subte acá?"
- Exportar el flujo simulado como GeoJSON
