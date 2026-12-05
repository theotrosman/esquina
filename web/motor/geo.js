// Geometría básica. El motor trabaja en [lon, lat] y proyecta a metros localmente.

export const R_TIERRA = 6371008.8;
const RAD = Math.PI / 180;

/** Distancia aproximada en metros entre [lon, lat] (equirectangular; error < 0,1 % a escala ciudad). */
export function distanciaM(a, b) {
  const lat = ((a[1] + b[1]) / 2) * RAD;
  const dx = (b[0] - a[0]) * RAD * Math.cos(lat);
  const dy = (b[1] - a[1]) * RAD;
  return R_TIERRA * Math.hypot(dx, dy);
}

/** Proyección local a metros alrededor de una latitud de referencia. */
export function proyector(lat0) {
  const kx = R_TIERRA * RAD * Math.cos(lat0 * RAD);
  const ky = R_TIERRA * RAD;
  return {
    x: (lon) => lon * kx,
    y: (lat) => lat * ky,
    lon: (x) => x / kx,
    lat: (y) => y / ky,
  };
}

/** Largo en metros de una polilínea. */
export function largoM(coords) {
  let s = 0;
  for (let i = 1; i < coords.length; i++) s += distanciaM(coords[i - 1], coords[i]);
  return s;
}

/** Tiempos acumulados para recorrer `coords` a `velocidad` (m/s) empezando en `t0`. */
export function tiemposRecorrido(coords, velocidad, t0 = 0) {
  const t = [t0];
  for (let i = 1; i < coords.length; i++) t.push(t[i - 1] + distanciaM(coords[i - 1], coords[i]) / velocidad);
  return t;
}
