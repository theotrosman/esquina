// Ciencia de datos por esquina: conteos espaciales, estandarización, k-means, correlaciones y
// regresión lineal. Todo clásico y explicable, sin dependencias.

import { crearAzar } from './azar.js';

const RAD = Math.PI / 180;

// ---------------------------------------------------------------- consultas espaciales
/** Índice de puntos [lon, lat, peso?] en una grilla de `celda` grados, para contar cerca rápido. */
export function indiceGrilla(puntos, celda = 0.001) {
  const celdas = new Map();
  for (const p of puntos) {
    const k = Math.floor(p[0] / celda) + ',' + Math.floor(p[1] / celda);
    if (!celdas.has(k)) celdas.set(k, []);
    celdas.get(k).push(p);
  }
  return { celdas, celda };
}

function vecinos(indice, lon, lat, radioM, fn) {
  const { celdas, celda } = indice;
  const kx = 111320 * Math.cos(lat * RAD);
  const r = Math.ceil(radioM / (celda * 110540)) + 1;
  const cx = Math.floor(lon / celda);
  const cy = Math.floor(lat / celda);
  for (let dx = -r; dx <= r; dx++) {
    for (let dy = -r; dy <= r; dy++) {
      for (const p of celdas.get(cx + dx + ',' + (cy + dy)) || []) {
        const d = Math.hypot((p[0] - lon) * kx, (p[1] - lat) * 110540);
        if (d <= radioM) fn(p, d);
      }
    }
  }
}

/** Cantidad de puntos a menos de `radioM` metros (o suma de su peso p[2] si `conPeso`). */
export function contarCerca(indice, lon, lat, radioM, conPeso = false) {
  let n = 0;
  vecinos(indice, lon, lat, radioM, (p) => { n += conPeso ? p[2] || 0 : 1; });
  return n;
}

/** Promedio del peso p[2] de los puntos a menos de `radioM` metros (0 si no hay). */
export function promedioCerca(indice, lon, lat, radioM) {
  let s = 0;
  let n = 0;
  vecinos(indice, lon, lat, radioM, (p) => { s += p[2] || 0; n++; });
  return n ? s / n : 0;
}

/** Máximo del peso p[2] a menos de `radioM` metros. */
export function maximoCerca(indice, lon, lat, radioM) {
  let m = 0;
  vecinos(indice, lon, lat, radioM, (p) => { if ((p[2] || 0) > m) m = p[2]; });
  return m;
}

/** Distancia (m) al punto más cercano, buscando hasta `maxM` metros. */
export function distanciaMinima(indice, lon, lat, maxM = 3000) {
  let mejor = maxM;
  vecinos(indice, lon, lat, maxM, (p, d) => { if (d < mejor) mejor = d; });
  return mejor;
}

// ---------------------------------------------------------------- estadística
/** Z-scores por columna. X: arreglo de filas. Devuelve { Z, medias, desvios }. */
export function estandarizar(X) {
  const n = X.length;
  const m = X[0]?.length || 0;
  const medias = new Array(m).fill(0);
  const desvios = new Array(m).fill(0);
  for (const fila of X) for (let j = 0; j < m; j++) medias[j] += fila[j] / n;
  for (const fila of X) for (let j = 0; j < m; j++) desvios[j] += (fila[j] - medias[j]) ** 2 / n;
  for (let j = 0; j < m; j++) desvios[j] = Math.sqrt(desvios[j]) || 1;
  const Z = X.map((fila) => fila.map((v, j) => (v - medias[j]) / desvios[j]));
  return { Z, medias, desvios };
}

/** Matriz de correlación de Pearson entre columnas. */
export function correlaciones(X) {
  const { Z } = estandarizar(X);
  const n = Z.length;
  const m = Z[0]?.length || 0;
  const C = Array.from({ length: m }, () => new Array(m).fill(0));
  for (const fila of Z) for (let a = 0; a < m; a++) for (let b = a; b < m; b++) C[a][b] += (fila[a] * fila[b]) / n;
  for (let a = 0; a < m; a++) for (let b = 0; b < a; b++) C[a][b] = C[b][a];
  return C;
}

/** k-means con inicialización k-means++ (reproducible con `semilla`). Z: filas estandarizadas. */
export function kmeans(Z, k, { semilla = 7, iteraciones = 60 } = {}) {
  const azar = crearAzar(semilla);
  const n = Z.length;
  const m = Z[0].length;
  const d2 = (a, b) => { let s = 0; for (let j = 0; j < m; j++) s += (a[j] - b[j]) ** 2; return s; };
  const centros = [Z[Math.floor(azar() * n)].slice()];
  while (centros.length < k) {
    const dist = Z.map((p) => Math.min(...centros.map((c) => d2(p, c))));
    const total = dist.reduce((a, b) => a + b, 0);
    let r = azar() * total;
    let i = 0;
    while (i < n - 1 && (r -= dist[i]) > 0) i++;
    centros.push(Z[i].slice());
  }
  const asignacion = new Int32Array(n);
  for (let it = 0; it < iteraciones; it++) {
    let cambios = 0;
    for (let i = 0; i < n; i++) {
      let mejor = 0;
      let md = Infinity;
      for (let c = 0; c < k; c++) { const d = d2(Z[i], centros[c]); if (d < md) { md = d; mejor = c; } }
      if (asignacion[i] !== mejor) { asignacion[i] = mejor; cambios++; }
    }
    const sumas = Array.from({ length: k }, () => new Array(m).fill(0));
    const cuentas = new Array(k).fill(0);
    for (let i = 0; i < n; i++) { cuentas[asignacion[i]]++; for (let j = 0; j < m; j++) sumas[asignacion[i]][j] += Z[i][j]; }
    for (let c = 0; c < k; c++) if (cuentas[c]) for (let j = 0; j < m; j++) centros[c][j] = sumas[c][j] / cuentas[c];
    if (!cambios && it > 0) break;
  }
  let inercia = 0;
  const tamanos = new Array(k).fill(0);
  for (let i = 0; i < n; i++) { inercia += d2(Z[i], centros[asignacion[i]]); tamanos[asignacion[i]]++; }
  return { asignacion, centros, inercia, tamanos };
}

/** Resuelve A x = b por eliminación gaussiana con pivoteo parcial. */
function resolver(A, b) {
  const n = b.length;
  const M = A.map((fila, i) => [...fila, b[i]]);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let f = c + 1; f < n; f++) if (Math.abs(M[f][c]) > Math.abs(M[p][c])) p = f;
    [M[c], M[p]] = [M[p], M[c]];
    if (Math.abs(M[c][c]) < 1e-12) continue;
    for (let f = 0; f < n; f++) {
      if (f === c) continue;
      const k = M[f][c] / M[c][c];
      for (let j = c; j <= n; j++) M[f][j] -= k * M[c][j];
    }
  }
  return M.map((fila, i) => (Math.abs(fila[i]) < 1e-12 ? 0 : fila[n] / fila[i]));
}

/**
 * Regresión lineal por mínimos cuadrados con variables estandarizadas: los coeficientes (beta) se
 * comparan entre sí ("cuánto cambia y, en desvíos, si x sube un desvío"). Incluye una pequeña
 * regularización (ridge) para que variables muy correlacionadas no exploten.
 */
export function regresion(X, y, { ridge = 1e-3 } = {}) {
  const { Z } = estandarizar(X);
  const { Z: yz } = estandarizar(y.map((v) => [v]));
  const ys = yz.map((f) => f[0]);
  const m = Z[0].length;
  const XtX = Array.from({ length: m }, () => new Array(m).fill(0));
  const Xty = new Array(m).fill(0);
  for (let i = 0; i < Z.length; i++) {
    for (let a = 0; a < m; a++) {
      Xty[a] += Z[i][a] * ys[i];
      for (let b = 0; b < m; b++) XtX[a][b] += Z[i][a] * Z[i][b];
    }
  }
  for (let a = 0; a < m; a++) XtX[a][a] += ridge * Z.length;
  const beta = resolver(XtX, Xty);
  let ssRes = 0;
  let ssTot = 0;
  for (let i = 0; i < Z.length; i++) {
    let pred = 0;
    for (let a = 0; a < m; a++) pred += beta[a] * Z[i][a];
    ssRes += (ys[i] - pred) ** 2;
    ssTot += ys[i] ** 2;
  }
  return { beta, r2: ssTot ? 1 - ssRes / ssTot : 0, n: Z.length };
}

// ---------------------------------------------------------------- nombres de las tipologías
const ADJETIVOS = {
  flujo_peatonal: 'de mucho paso',
  flujo_vehicular: 'de tránsito',
  comercios: 'comercial',
  lugares: 'con lugares de referencia',
  altura_media: 'de edificios altos',
  arboles: 'arbolada',
  cerca_estacion: 'cerca del subte o tren',
  paradas: 'con paradas de colectivo',
  lineas_colectivo: 'corredor de colectivos',
  escuelas: 'escolar',
  bancos: 'bancaria',
  salud: 'con centros de salud',
  delitos: 'con más delitos',
  noticias: 'con noticias',
  bici: 'ciclista',
};

/** Nombre legible para una tipología a partir de su perfil (z-scores medios por variable). */
export function nombrarTipologia(perfil, columnas) {
  const orden = columnas.map((c, j) => ({ id: c.id, z: perfil[j] })).filter((x) => ADJETIVOS[x.id]).sort((a, b) => b.z - a.z);
  const altos = orden.filter((x) => x.z > 0.45).slice(0, 2).map((x) => ADJETIVOS[x.id]);
  if (!altos.length) {
    const bajoFlujo = orden.find((x) => x.id === 'flujo_peatonal')?.z < -0.2;
    return bajoFlujo ? 'Residencial tranquila' : 'Promedio del barrio';
  }
  const texto = altos.join(' y ');
  return texto.charAt(0).toUpperCase() + texto.slice(1);
}

/** Cantidad de valores distintos de p[2] a menos de `radioM` metros (p. ej. líneas de colectivo). */
export function distintosCerca(indice, lon, lat, radioM) {
  const vistos = new Set();
  vecinos(indice, lon, lat, radioM, (p) => vistos.add(p[2]));
  return vistos.size;
}
