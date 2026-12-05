// Red de calles como grafo dirigido en formato CSR (compacto y rápido).
// Entrada: calles [{ t: tipo OSM, o: sentido único (1, -1, 0), c: [[lon, lat], ...] }].

import { distanciaM } from './geo.js';

const SOLO_PEATON = new Set(['footway', 'pedestrian', 'path', 'steps', 'living_street']);
const SOLO_AUTO = new Set(['motorway', 'trunk']);
const AVENIDAS = new Set(['motorway', 'trunk', 'primary', 'secondary']);
const RESIDENCIALES = new Set(['residential', 'living_street', 'unclassified', 'tertiary']);
// Distancia del eje de la calle a la vereda (m). Las sendas peatonales ya son la vereda: 0.
const SEMIANCHO = { motorway: 14, trunk: 13, primary: 11, secondary: 9, tertiary: 7, unclassified: 5.5, residential: 5.5, living_street: 3, footway: 0, pedestrian: 0, path: 0, steps: 0 };

/**
 * @param {Array} calles
 * @param {{modo: 'peaton'|'auto', velocidades: {peaton:number, auto:number, avenida:number}}} opciones
 */
export function construirGrafo(calles, { modo, velocidades }) {
  const ids = new Map();
  const lon = [];
  const lat = [];
  const pesoResidencial = [];
  const desde = [];
  const hacia = [];
  const largo = [];
  const costo = [];
  const ancho = [];

  const nodo = (c) => {
    const k = c[0] + ',' + c[1];
    let id = ids.get(k);
    if (id === undefined) {
      id = lon.length;
      ids.set(k, id);
      lon.push(c[0]);
      lat.push(c[1]);
      pesoResidencial.push(0);
    }
    return id;
  };

  let velMax = 0;
  for (const calle of calles) {
    if (modo === 'peaton' && SOLO_AUTO.has(calle.t)) continue;
    if (modo === 'auto' && SOLO_PEATON.has(calle.t)) continue;
    const vel = modo === 'peaton' ? velocidades.peaton : AVENIDAS.has(calle.t) ? velocidades.avenida : velocidades.auto;
    velMax = Math.max(velMax, vel);
    const sentido = modo === 'auto' ? calle.o || 0 : 0;
    const residencial = RESIDENCIALES.has(calle.t);
    for (let i = 1; i < calle.c.length; i++) {
      const a = nodo(calle.c[i - 1]);
      const b = nodo(calle.c[i]);
      if (a === b) continue;
      const d = distanciaM(calle.c[i - 1], calle.c[i]);
      if (residencial) {
        pesoResidencial[a] += d / 2;
        pesoResidencial[b] += d / 2;
      }
      const w = SEMIANCHO[calle.t] ?? 5;
      if (sentido >= 0) { desde.push(a); hacia.push(b); largo.push(d); costo.push(d / vel); ancho.push(w); }
      if (sentido <= 0) { desde.push(b); hacia.push(a); largo.push(d); costo.push(d / vel); ancho.push(w); }
    }
  }

  const n = lon.length;
  const m = desde.length;
  const inicio = new Int32Array(n + 1);
  for (let e = 0; e < m; e++) inicio[desde[e] + 1]++;
  for (let i = 0; i < n; i++) inicio[i + 1] += inicio[i];
  const pos = inicio.slice(0, n);
  const destino = new Int32Array(m);
  const largoE = new Float32Array(m);
  const costoE = new Float32Array(m);
  const anchoE = new Float32Array(m);
  for (let e = 0; e < m; e++) {
    const p = pos[desde[e]]++;
    destino[p] = hacia[e];
    largoE[p] = largo[e];
    costoE[p] = costo[e];
    anchoE[p] = ancho[e];
  }

  // Grado sin dirección para detectar esquinas (intersecciones de 3 o más tramos).
  const vecinos = Array.from({ length: n }, () => new Set());
  for (let e = 0; e < m; e++) {
    vecinos[desde[e]].add(hacia[e]);
    vecinos[hacia[e]].add(desde[e]);
  }
  const grado = Uint8Array.from(vecinos, (s) => Math.min(255, s.size));

  return {
    modo,
    n,
    lon: Float64Array.from(lon),
    lat: Float64Array.from(lat),
    inicio,
    destino,
    largo: largoE,
    costo: costoE,
    ancho: anchoE,
    grado,
    pesoResidencial: Float64Array.from(pesoResidencial),
    velMax: velMax || 1,
  };
}

/** Índices de nodos que son esquinas (grado >= 3). */
export function esquinas(grafo) {
  const out = [];
  for (let i = 0; i < grafo.n; i++) if (grafo.grado[i] >= 3) out.push(i);
  return out;
}

/** Índice espacial por grilla para encontrar el nodo más cercano a un punto. */
export function crearIndice(grafo, celda = 0.0015) {
  const celdas = new Map();
  const clave = (cx, cy) => cx * 100003 + cy;
  for (let i = 0; i < grafo.n; i++) {
    if (grafo.inicio[i + 1] === grafo.inicio[i]) continue; // nodo sin salidas: no sirve como origen
    const k = clave(Math.floor(grafo.lon[i] / celda), Math.floor(grafo.lat[i] / celda));
    let lista = celdas.get(k);
    if (!lista) celdas.set(k, (lista = []));
    lista.push(i);
  }
  return function masCercano(lon, lat) {
    const cx = Math.floor(lon / celda);
    const cy = Math.floor(lat / celda);
    for (let r = 0; r <= 6; r++) {
      let mejor = -1;
      let mejorD = Infinity;
      for (let dx = -r; dx <= r; dx++) {
        for (let dy = -r; dy <= r; dy++) {
          if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
          for (const i of celdas.get(clave(cx + dx, cy + dy)) || []) {
            const d = distanciaM([lon, lat], [grafo.lon[i], grafo.lat[i]]);
            if (d < mejorD) { mejorD = d; mejor = i; }
          }
        }
      }
      if (mejor >= 0) return mejor;
    }
    return -1;
  };
}
