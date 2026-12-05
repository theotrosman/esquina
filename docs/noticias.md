# Noticias: cómo se procesan (sin IA)

El objetivo es sumar al mapa lo que está pasando (cortes, obras, aperturas de locales, eventos) con un método que cualquiera pueda auditar. No se usan modelos de lenguaje: todo son reglas, léxicos y estadística clásica.

## Fuentes
Son feeds RSS públicos configurados en `config/pais.yaml` (escala país) y en cada `config/ciudades/<id>.yaml` (escala barrio), más búsquedas de Google Noticias por zona. Se guarda **solo** el titular, el enlace, la fuente y la fecha, más lo que se deriva de eso. El cuerpo de las notas no se guarda; la descripción del RSS se usa en memoria para clasificar y después se descarta.

## Etapas (`pipeline/esquina_pipeline/noticias.py`)

1. **Normalización** (`texto.normalizar`): minúsculas, sin tildes, sin HTML y sin signos.
2. **Deduplicación**: primero por enlace canónico (sin parámetros) y después por titulares casi iguales. Dos titulares se consideran la misma nota si el índice de Jaccard entre sus tejas de 3 palabras es mayor a 0,6.
3. **Categorías**: léxicos de raíces por tema (`texto.CATEGORIAS`). Una nota puede tener hasta 3 categorías, ordenadas por cantidad de coincidencias.
4. **Tono**: (positivas − negativas) / (positivas + negativas) con dos listas cortas de palabras. Es una señal gruesa, útil para ver tendencias y no para juzgar una nota puntual.
5. **Geolocalización** con un nomenclador:
   - *Barrio*: alias de la zona, lugares de referencia de OSM (nombres de 8 caracteres o más) y estaciones. Las calles salen de `calles.json`, cada una con su punto medio, y las intersecciones son los nodos que comparten dos calles distintas.
   - Una nota se ubica en el barrio **solo si nombra la zona o un lugar inequívoco**. Muchas calles de Palermo se llaman como países o provincias (Honduras, Guatemala, Santa Fe), así que una calle sola no alcanza.
   - "Calle A y Calle B" se ubica en la intersección exacta.
   - `excluir` borra frases antes de buscar ("Martín Palermo"). `descartar_si` descarta la nota entera si aparece un término de otra ciudad (Chile, Sicilia).
   - *País*: provincias (centroide ponderado por población) y departamentos con más de 120.000 habitantes. Antes de buscar se borra lo que sigue a "calle", "avenida", "quiniela de", etc.
6. **Términos del día**: log-odds con prior de Dirichlet informativo (Monroe, Colaresi y Quinn, 2008). Compara las últimas 24 h con los 30 días anteriores y devuelve los términos con z-score más alto.

## Persistencia
- `datos/noticias/AAAA-MM.jsonl`: una línea por nota y por ámbito (`pais` o id de ciudad). Es append-only: el workflow solo agrega.
- `web/data/<id>/noticias.json`: la vista para la web, con las notas recientes, la serie diaria por categoría, los términos del día y el tono de las últimas 24 h.

## Limitaciones
- Los léxicos tienen falsos positivos y negativos. Se pueden mejorar con PRs que agreguen casos al test `pipeline/tests/test_noticias.py`.
- Google Noticias devuelve el enlace de redirección de Google y no el del medio.
- La cobertura depende de qué publiquen los medios en sus feeds.
