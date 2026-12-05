# Contribuir

¡Gracias! Lo que más suma, en orden:

1. **Una ciudad nueva:** un YAML en `config/ciudades/` y los datos generados. Ver [docs/nueva-ciudad.md](docs/nueva-ciudad.md).
2. **Una fuente de datos abierta** que mejore la demanda: conteos peatonales, molinetes, GTFS o radios censales.
3. **Calibración:** cualquier comparación entre el flujo simulado y conteos reales.
4. Mejoras de interfaz, rendimiento o documentación.

## Reglas

- El motor (`web/motor/`) no puede conocer ninguna ciudad. Todo lo específico va en `config/`.
- El motor es JS puro, sin DOM y sin dependencias, y tiene que correr en Node para los tests.
- El pipeline usa solo la stdlib de Python y PyYAML.
- Toda fuente nueva va en `docs/datos.md` con su licencia y su año.
- Lo medido y lo modelado se muestran por separado en la interfaz.

## Antes del PR

```bash
npm test
```

```bash
.venv/bin/python -m unittest discover -s pipeline/tests
```
