// Aleatoriedad reproducible: misma semilla, misma simulación.

/** Generador mulberry32: devuelve una función que produce números en [0, 1). */
export function crearAzar(semilla = 1) {
  let a = semilla >>> 0;
  return function azar() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Muestreo ponderado por búsqueda binaria sobre pesos acumulados. Devuelve índices. */
export function crearMuestreador(pesos) {
  const acum = new Float64Array(pesos.length);
  let s = 0;
  for (let i = 0; i < pesos.length; i++) {
    s += Math.max(0, pesos[i]);
    acum[i] = s;
  }
  if (s <= 0) throw new Error('crearMuestreador: todos los pesos son cero');
  return function muestrear(azar) {
    const r = azar() * s;
    let lo = 0;
    let hi = acum.length - 1;
    while (lo < hi) {
      const m = (lo + hi) >> 1;
      if (acum[m] > r) hi = m;
      else lo = m + 1;
    }
    return lo;
  };
}
