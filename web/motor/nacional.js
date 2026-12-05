// Escala país: partículas sobre rutas según tránsito MEDIDO (TMDA) y viajes ESTIMADOS por gravedad.

import { crearAzar } from './azar.js';
import { distanciaM, largoM } from './geo.js';
import { cerrarLoop } from './agentes.js';

/**
 * Convierte tramos con TMDA en partículas animadas. La cantidad de vehículos que hay en un tramo en
 * un instante es proporcional a TMDA × largo, así que las partículas se reparten con ese peso
 * (redondeo probabilístico para que los tramos cortos también aparezcan). Mitad en cada sentido.
 * @param {Array<{r:string, v:number, c:number[][]}>} tramos
 */
export function particulasRutas(tramos, { particulas = 14000, ventana = 300, velocidad = 160, semilla = 7 } = {}) {
  const azar = crearAzar(semilla);
  const largos = tramos.map((t) => largoM(t.c));
  const masa = tramos.reduce((s, t, i) => s + t.v * largos[i], 0);
  const escala = masa > 0 ? particulas / masa : 0;
  const viajes = [];
  tramos.forEach((tramo, idx) => {
    const largo = largos[idx];
    if (largo < 1) return;
    const esperado = tramo.v * largo * escala;
    const n = Math.floor(esperado) + (azar() < esperado % 1 ? 1 : 0);
    const inverso = tramo.c.slice().reverse();
    for (let k = 0; k < n; k++) {
      const camino = k % 2 === 0 ? tramo.c : inverso;
      const t0 = azar() * ventana;
      const tiempos = [t0];
      for (let i = 1; i < camino.length; i++) tiempos.push(tiempos[i - 1] + distanciaM(camino[i - 1], camino[i]) / velocidad);
      viajes.push({ modo: tramo.v > 15000 ? 'auto_denso' : 'auto', ruta: tramo.r, tmda: tramo.v, camino, tiempos });
    }
  });
  return cerrarLoop(viajes, ventana);
}

/**
 * Modelo de gravedad entre departamentos: T_ij ∝ P_i · P_j / d_ij^β.
 * Devuelve los pares más intensos con su peso relativo (0–1). Es una ESTIMACIÓN, no una medición.
 */
export function viajesGravedad(departamentos, { top = 70, beta = 2, pares = 140, distanciaMinKm = 15 } = {}) {
  const deps = departamentos.slice().sort((a, b) => b.poblacion - a.poblacion).slice(0, top);
  const lista = [];
  for (let i = 0; i < deps.length; i++) {
    for (let j = i + 1; j < deps.length; j++) {
      const a = deps[i];
      const b = deps[j];
      const dkm = Math.max(distanciaMinKm, distanciaM([a.lon, a.lat], [b.lon, b.lat]) / 1000);
      lista.push({ o: a, d: b, valor: (a.poblacion * b.poblacion) / Math.pow(dkm, beta), km: dkm });
    }
  }
  lista.sort((x, y) => y.valor - x.valor);
  const elegidos = lista.slice(0, pares);
  const max = elegidos.length ? elegidos[0].valor : 1;
  return elegidos.map((p) => ({ ...p, relativo: p.valor / max }));
}
