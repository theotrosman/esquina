// Camino mínimo (A*) sobre el grafo CSR. Costo = tiempo de viaje en segundos.

import { distanciaM } from './geo.js';

class Monticulo {
  constructor() { this.claves = []; this.valores = []; }
  get vacio() { return this.claves.length === 0; }
  push(clave, valor) {
    const c = this.claves;
    const v = this.valores;
    let i = c.length;
    c.push(clave); v.push(valor);
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (c[p] <= clave) break;
      c[i] = c[p]; v[i] = v[p];
      i = p;
    }
    c[i] = clave; v[i] = valor;
  }
  pop() {
    const c = this.claves;
    const v = this.valores;
    const top = v[0];
    const ultC = c.pop();
    const ultV = v.pop();
    if (c.length) {
      let i = 0;
      const n = c.length;
      for (;;) {
        let h = 2 * i + 1;
        if (h >= n) break;
        if (h + 1 < n && c[h + 1] < c[h]) h++;
        if (c[h] >= ultC) break;
        c[i] = c[h]; v[i] = v[h];
        i = h;
      }
      c[i] = ultC; v[i] = ultV;
    }
    return top;
  }
}

/**
 * Devuelve la lista de nodos del camino más rápido de `origen` a `destino`, o null.
 * Reutiliza buffers entre llamadas para no generar basura.
 */
export function crearRuteador(grafo) {
  const g = new Float64Array(grafo.n);
  const previo = new Int32Array(grafo.n);
  const visita = new Uint32Array(grafo.n);
  let ronda = 0;

  return function rutear(origen, destino) {
    if (origen < 0 || destino < 0) return null;
    ronda++;
    const objetivo = [grafo.lon[destino], grafo.lat[destino]];
    const h = (i) => distanciaM([grafo.lon[i], grafo.lat[i]], objetivo) / grafo.velMax;
    const abiertos = new Monticulo();
    g[origen] = 0;
    previo[origen] = -1;
    visita[origen] = ronda;
    abiertos.push(h(origen), origen);
    while (!abiertos.vacio) {
      const u = abiertos.pop();
      if (u === destino) {
        const camino = [];
        for (let x = destino; x !== -1; x = previo[x]) camino.push(x);
        return camino.reverse();
      }
      const gu = g[u];
      for (let e = grafo.inicio[u]; e < grafo.inicio[u + 1]; e++) {
        const v = grafo.destino[e];
        const nuevo = gu + grafo.costo[e];
        if (visita[v] !== ronda || nuevo < g[v]) {
          visita[v] = ronda;
          g[v] = nuevo;
          previo[v] = u;
          abiertos.push(nuevo + h(v), v);
        }
      }
    }
    return null;
  };
}

/**
 * Tiempo de viaje (s) desde `origen` a todos los nodos alcanzables en menos de `maxCosto` segundos.
 * Devuelve un Map nodo → segundos. Sirve para isócronas ("¿hasta dónde llego en 15 minutos?").
 */
export function tiemposDesde(grafo, origen, maxCosto) {
  const t = new Map([[origen, 0]]);
  const abiertos = new Monticulo();
  abiertos.push(0, origen);
  while (!abiertos.vacio) {
    const u = abiertos.pop();
    const tu = t.get(u);
    for (let e = grafo.inicio[u]; e < grafo.inicio[u + 1]; e++) {
      const v = grafo.destino[e];
      const nuevo = tu + grafo.costo[e];
      if (nuevo <= maxCosto && (!t.has(v) || nuevo < t.get(v))) {
        t.set(v, nuevo);
        abiertos.push(nuevo, v);
      }
    }
  }
  return t;
}
