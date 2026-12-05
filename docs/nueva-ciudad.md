# Sumar tu ciudad

Esquina es un template. Para tener tu ciudad alcanza con un archivo.

## En Argentina (5 minutos)

1. Copiá `config/ciudades/buenos-aires.yaml` a `config/ciudades/<tu-ciudad>.yaml`.
2. Cambiá `id`, `nombre`, `zona.nombre` y `zona.bbox` (`[oeste, sur, este, norte]`). Para sacar el bbox podés usar <https://bboxfinder.com>. Mantené la zona en 2 o 3 km de lado.
3. Corré:

   ```bash
   cd pipeline && ../.venv/bin/python -m esquina_pipeline ciudad <tu-ciudad>
   ```

4. Abrí `http://localhost:5173/?vista=<tu-ciudad>`.

El contexto censal (departamento y población) se completa solo con Georef.

## En otro país

1. Copiá `config/pais.yaml` y reemplazá las fuentes:
   - **Población:** cualquier tabla por unidad administrativa con centroides. Si el formato es distinto, agregá un lector en `pipeline/esquina_pipeline/pais.py` (por ejemplo `poblacion_<pais>()`).
   - **Tránsito en rutas:** cualquier capa de líneas con un valor de tránsito diario. Configurá `campo_valor` y `campo_ruta`.
   - **SUBE:** es opcional. Si no hay equivalente, el pipeline lo saltea.
2. La escala ciudad funciona igual en cualquier lugar del mundo porque usa OSM. Solo el contexto censal depende de Georef y queda vacío fuera de Argentina.

## Ajustar el modelo

Todos los parámetros están en el YAML de la ciudad:

- `simulacion.peatones` y `simulacion.autos`: cantidad de agentes. En una zona de ~6 km² corren 10.000 agentes en menos de medio segundo.
- `rubros[].beta`: cuánto pesa la distancia. Más alto quiere decir más local.
- `rubros[].osm`: qué etiquetas de OSM cuentan como competencia.
- `huff.circuidad`: cuánto más largo es ir por la calle que en línea recta.

Si calibrás parámetros con datos reales, abrí un PR: es la contribución más valiosa.
