// Modelo de Huff (1963): probabilidad de que la demanda en i elija el local j.
//
//   P_ij = (A_j^α / d_ij^β) / Σ_k (A_k^α / d_ik^β)
//
// La demanda de cada punto i es el flujo simulado que pasa por ahí (peatones o autos según el rubro).
// El resultado es una captura RELATIVA para comparar ubicaciones: no son ventas.

import { proyector } from './geo.js';

const D_MIN = 25; // metros: evita que d→0 explote la atracción

/**
 * Precalcula la suma de atracción de la competencia existente sobre cada punto de demanda.
 * @param {Array<{lon:number, lat:number, peso:number}>} demanda
 * @param {Array<{lon:number, lat:number, atractivo?:number}>} competidores
 * @param {{alpha:number, beta:number, circuidad?:number}} p
 */
export function prepararHuff(demanda, competidores, p) {
  const lat0 = demanda.length ? demanda[0].lat : 0;
  const pr = proyector(lat0);
  const circ = p.circuidad ?? 1;
  const n = demanda.length;
  const x = new Float64Array(n);
  const y = new Float64Array(n);
  const w = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    x[i] = pr.x(demanda[i].lon);
    y[i] = pr.y(demanda[i].lat);
    w[i] = demanda[i].peso;
  }
  const comp = competidores.map((c) => ({ x: pr.x(c.lon), y: pr.y(c.lat), a: Math.pow(c.atractivo ?? 1, p.alpha) }));
  const S = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    let s = 0;
    for (const c of comp) {
      const d = Math.max(D_MIN, Math.hypot(x[i] - c.x, y[i] - c.y) * circ);
      s += c.a / Math.pow(d, p.beta);
    }
    S[i] = s;
  }
  let total = 0;
  for (let i = 0; i < n; i++) total += w[i];
  return { pr, x, y, w, S, total, alpha: p.alpha, beta: p.beta, circ };
}

/**
 * Demanda esperada que capturaría un local nuevo en (lon, lat).
 * @returns {{captura:number, cuota:number}} captura en unidades de demanda; cuota = captura / demanda total.
 */
export function capturaHuff(prep, lon, lat, atractivo = 1) {
  const cx = prep.pr.x(lon);
  const cy = prep.pr.y(lat);
  const a = Math.pow(atractivo, prep.alpha);
  let captura = 0;
  for (let i = 0; i < prep.w.length; i++) {
    if (prep.w[i] === 0) continue;
    const d = Math.max(D_MIN, Math.hypot(prep.x[i] - cx, prep.y[i] - cy) * prep.circ);
    const atr = a / Math.pow(d, prep.beta);
    captura += prep.w[i] * (atr / (atr + prep.S[i]));
  }
  return { captura, cuota: prep.total > 0 ? captura / prep.total : 0 };
}

/** Probabilidades de Huff de un punto de demanda frente a un conjunto de locales (para tests y docs). */
export function probabilidades(punto, locales, { alpha, beta }) {
  const atr = locales.map((l) => Math.pow(l.atractivo ?? 1, alpha) / Math.pow(Math.max(D_MIN, l.distancia), beta));
  const s = atr.reduce((a, b) => a + b, 0);
  return atr.map((a) => a / s);
}

/** Convierte valores en un índice 0–100 por percentil (el mejor de la zona = 100). */
export function indicePercentil(valores) {
  const orden = Array.from(valores.keys()).sort((a, b) => valores[a] - valores[b]);
  const out = new Float64Array(valores.length);
  const n = valores.length;
  orden.forEach((idx, rank) => { out[idx] = n > 1 ? (100 * rank) / (n - 1) : 100; });
  return out;
}

/** Percentil de un valor dentro de una distribución ya calculada. */
export function percentilDe(valor, valores) {
  if (!valores.length) return 0;
  let menores = 0;
  for (const v of valores) if (v < valor) menores++;
  return (100 * menores) / valores.length;
}
