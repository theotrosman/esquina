# El modelo

Esquina combina **datos medidos** con **modelos simples y explicables**. Esta página cuenta qué es cada cosa y qué supuestos hay detrás.

## Escala país

### Vehículos en rutas (medido)
Vialidad Nacional publica el **TMDA** (Tránsito Medio Diario Anual) de cada tramo de ruta nacional. En un instante dado, la cantidad de vehículos que circulan por un tramo es proporcional a

```
vehículos en el tramo ∝ TMDA × largo del tramo
```

Por eso las partículas se reparten con ese peso (`particulasRutas` en `web/motor/nacional.js`). La parte decimal se redondea al azar, así los tramos cortos también aparecen. Cada partícula recorre el tramo completo, la mitad en cada sentido. El total de partículas se configura en `config/pais.yaml` (`modelo_nacional.particulas`).

### Población (medido)
Los resultados del Censo 2022 se publican por **radio censal**. El pipeline suma una variable que cubre a todas las personas en viviendas particulares (`PERSONA_EDADGRU`) y agrupa por departamento (`cod_prov + cod_dep`), que coincide con los ids de Georef.

La suma da 45,6 millones de personas. El total oficial (46 millones) incluye además a quienes viven en viviendas colectivas y en situación de calle.

### Viajes entre ciudades (estimado)
Es un modelo de gravedad clásico:

```
T_ij ∝ P_i · P_j / d_ij^β
```

Aplicado a los 70 departamentos más poblados, con β = 2 y la distancia en línea recta. **No es una medición**: sirve para ver la estructura del sistema urbano, no para contar viajes.

## Escala calle

### Red
Las calles de OSM se convierten en un grafo dirigido en formato CSR (`web/motor/grafo.js`). Hay dos grafos:

- **Peatones:** todas las vías salvo autopistas, sin sentido único.
- **Autos:** sin veredas ni peatonales, respetando `oneway`. Las avenidas (`primary`, `secondary`) tienen más velocidad, así que la ruta más rápida las prefiere.

### Agentes
`simularZona` (`web/motor/agentes.js`) genera tres tipos de viaje dentro de una ventana de 15 minutos que se repite en loop:

| Agente | Origen | Destino | Ruta |
|---|---|---|---|
| Peatón | 70 % su casa (nodos pesados por metros de calle residencial), 30 % una estación de subte o tren | un comercio real a menos de 1,4 km (80 %) u otra casa | A* por tiempo |
| Auto | 75 % borde de la zona (tránsito pasante), 25 % una casa | otro borde | A* por tiempo, con sentidos y avenidas |
| Colectivo | recorrido de OSM | — | salidas equiespaciadas |

Todo usa un generador con semilla (`mulberry32`): la misma configuración da siempre la misma simulación. El **flujo** de cada nodo es la cantidad de agentes cuyo camino pasa por ahí.

**Supuestos a mejorar** (ver ROADMAP): el origen residencial se aproxima por metros de calle residencial y no por población del radio censal, todavía no hay perfil horario, y la frecuencia de los colectivos es la misma para todas las líneas.

### Potencial de una esquina: modelo de Huff
Para un local nuevo en *j*, la probabilidad de que la demanda que pasa por el punto *i* lo elija es

```
P_ij = (A_j^α / d_ij^β) / Σ_k (A_k^α / d_ik^β)
```

- **Demanda en i:** el flujo simulado en el nodo *i*, de peatones o de autos según el rubro.
- **Competencia k:** los locales reales del rubro en OSM (por ejemplo `amenity=cafe`). Hoy todos tienen atractivo A = 1.
- **d:** la distancia en línea recta × `circuidad` (1,3 por defecto), con un mínimo de 25 m.
- **α y β:** por rubro en el YAML. Un β alto quiere decir que la gente no camina lejos por eso (un kiosco); uno bajo, que sí (indumentaria).

La **captura** de *j* es Σ_i flujo_i · P_ij. El **índice 0–100** es el percentil de esa captura entre todas las esquinas de la zona (los nodos de grado ≥ 3). Un índice de 80 quiere decir que esa esquina captura más que el 80 % de las esquinas de la zona para ese rubro.

Ese índice **no es una cantidad de clientes ni de ventas**. Sirve para comparar lugares dentro de la misma simulación.

### Exposición
"Peatones frente a la esquina" es el flujo máximo de un nodo a menos de `radio_exposicion_m` (120 m): cuánta gente simulada pasa por el punto más transitado cerca de la vidriera.
