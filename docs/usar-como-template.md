# Usar Esquina como template

Esquina está pensado para que cualquiera lo clone y lo use en su ciudad o su país.

## 1. Crear tu copia
En GitHub: **Use this template → Create a new repository**.

## 2. Qué es de quién

| Carpeta | Qué es | ¿La tocás? |
|---|---|---|
| `web/motor/` | motor de simulación (grafo, A*, agentes, Huff), sin datos de ninguna ciudad | no hace falta |
| `web/app/` | interfaz (deck.gl) | solo si querés cambiar el diseño |
| `pipeline/` | descarga y procesa fuentes públicas | solo para sumar una fuente nueva |
| `config/pais.yaml` | fuentes nacionales, medios por país y parámetros del modelo país | **sí**, si tu país no es Argentina |
| `config/ciudades/*.yaml` | una zona por archivo | **sí**: tus zonas |
| `config/plantillas/` | plantillas mínimas para arrancar | copialas |
| `web/data/`, `datos/` | datos generados (los mantiene el bot) | no a mano |

## 3. Tu primera zona

```bash
make entorno
```

```bash
cp config/plantillas/ciudad.yaml config/ciudades/mi-ciudad-centro.yaml
```

Editá `id`, `nombre`, `zona.bbox` y `noticias.alias`, y después:

```bash
make ciudad ID=mi-ciudad-centro && make vivo && make servir
```

## 4. Otro país
En `config/pais.yaml`, cambiá las fuentes de población y de tránsito (ver [nueva-ciudad.md](nueva-ciudad.md)) y agregá tus medios en `medios.<país>`. Lo que es calle por calle (calles, comercios, edificios, árboles y tiles vectoriales) sale de OpenStreetMap y funciona en cualquier lugar.

## 5. Publicar
Vercel: importás el repo y listo (`vercel.json` ya está configurado). GitHub Actions: el workflow `Actualizar datos` se activa solo y mantiene noticias, clima y OSM al día.
