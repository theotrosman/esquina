// Simulación de agentes a escala calle: peatones, autos y colectivos.
// Cada agente tiene origen, destino y un camino real por la red; de ahí sale el flujo por nodo.

import { crearAzar, crearMuestreador } from './azar.js';
import { crearIndice, construirGrafo } from './grafo.js';
import { crearRuteador } from './ruteo.js';
import { distanciaM, tiemposRecorrido } from './geo.js';

function caminoACoords(grafo, camino) {
  return camino.map((i) => [grafo.lon[i], grafo.lat[i]]);
}

function anchoArista(grafo, u, v) {
  for (let e = grafo.inicio[u]; e < grafo.inicio[u + 1]; e++) if (grafo.destino[e] === v) return grafo.ancho[e];
  return 0;
}

/**
 * Corre la trayectoria hacia la derecha del sentido de marcha: peatones a la vereda (cruzando en las
 * esquinas), autos y colectivos a su carril. `anchos[k]` es el desplazamiento (m) del tramo k → k+1.
 * Une los tramos con inglete (miter) acotado, así no hay saltos ni puntos extra.
 */
export function desplazarDerecha(coords, anchos) {
  const n = coords.length;
  if (n < 2) return coords;
  const kx = 111320 * Math.cos((coords[0][1] * Math.PI) / 180);
  const ky = 110540;
  const normales = [];
  for (let k = 0; k < n - 1; k++) {
    const dx = (coords[k + 1][0] - coords[k][0]) * kx;
    const dy = (coords[k + 1][1] - coords[k][1]) * ky;
    const l = Math.hypot(dx, dy) || 1;
    normales.push([dy / l, -dx / l]); // derecha de la marcha
  }
  return coords.map((p, i) => {
    const a = normales[Math.max(0, i - 1)];
    const b = normales[Math.min(n - 2, i)];
    const w = Math.max(anchos[Math.max(0, i - 1)], anchos[Math.min(n - 2, i)]);
    if (!w) return p;
    let mx = a[0] + b[0];
    let my = a[1] + b[1];
    const lm = Math.hypot(mx, my);
    if (lm < 1e-6) { mx = b[0]; my = b[1]; } else { mx /= lm; my /= lm; }
    const coseno = Math.max(0.5, mx * b[0] + my * b[1]); // acota el inglete en giros cerrados
    return [p[0] + (mx * w) / coseno / kx, p[1] + (my * w) / coseno / ky];
  });
}

function trayectoria(grafo, camino, extra = 0, fijo = null) {
  const anchos = [];
  for (let k = 0; k < camino.length - 1; k++) anchos.push(fijo ?? anchoArista(grafo, camino[k], camino[k + 1]) + extra);
  return desplazarDerecha(caminoACoords(grafo, camino), anchos);
}

function tiemposCamino(grafo, camino, t0) {
  // Usa el costo real de cada arista (respeta avenidas más rápidas).
  const t = [t0];
  for (let k = 1; k < camino.length; k++) {
    const u = camino[k - 1];
    const v = camino[k];
    let c = Infinity;
    for (let e = grafo.inicio[u]; e < grafo.inicio[u + 1]; e++) if (grafo.destino[e] === v) c = Math.min(c, grafo.costo[e]);
    t.push(t[k - 1] + (Number.isFinite(c) ? c : 0));
  }
  return t;
}

/** Duplica viajes que cruzan el final de la ventana para que la animación haga loop sin cortes. */
export function cerrarLoop(viajes, ventana) {
  const extra = [];
  for (const v of viajes) {
    let corrimiento = ventana;
    while (v.tiempos[v.tiempos.length - 1] - corrimiento > 0) {
      extra.push({ ...v, tiempos: v.tiempos.map((t) => t - corrimiento), copia: true });
      corrimiento += ventana;
    }
  }
  return viajes.concat(extra);
}

function nodosBorde(grafo, bbox, margenM = 80) {
  const [oeste, sur, este, norte] = bbox;
  const out = [];
  for (let i = 0; i < grafo.n; i++) {
    if (grafo.inicio[i + 1] === grafo.inicio[i]) continue;
    const p = [grafo.lon[i], grafo.lat[i]];
    const d = Math.min(
      distanciaM(p, [oeste, p[1]]), distanciaM(p, [este, p[1]]),
      distanciaM(p, [p[0], sur]), distanciaM(p, [p[0], norte]),
    );
    if (d < margenM) out.push(i);
  }
  return out;
}

/**
 * @param {{calles: Array, colectivos: Array, estaciones: Array, comercios: Array, bbox: number[], sim: object}} datos
 * @returns {{viajes: Array, grafos: {peaton, auto}, flujo: {peaton: Float32Array, auto: Float32Array}, resumen: object}}
 */
export function simularZona({ calles, colectivos = [], estaciones = [], comercios = [], bbox, sim }) {
  const azar = crearAzar(sim.semilla ?? 1);
  const vel = sim.velocidad_mps;
  const ventana = sim.ventana_s;
  const peaton = construirGrafo(calles, { modo: 'peaton', velocidades: vel });
  const auto = construirGrafo(calles, { modo: 'auto', velocidades: vel });
  const flujo = { peaton: new Float32Array(peaton.n), auto: new Float32Array(auto.n) };
  const od = [];
  const viajes = [];

  // --- Peatones ---------------------------------------------------------
  const cercanoP = crearIndice(peaton);
  const rutearP = crearRuteador(peaton);
  const origenCasa = crearMuestreador(Array.from(peaton.pesoResidencial, (w, i) => (peaton.inicio[i + 1] > peaton.inicio[i] ? w : 0)));
  const nodosEst = estaciones.map((e) => cercanoP(e.lon, e.lat)).filter((i) => i >= 0);
  const nodosCom = comercios.map((c) => cercanoP(c.lon, c.lat)).filter((i) => i >= 0);
  const dmax = sim.distancia_max_peaton_m;
  let fallidos = 0;
  for (let k = 0; k < sim.peatones; k++) {
    const o = nodosEst.length && azar() < sim.peso_estaciones
      ? nodosEst[Math.floor(azar() * nodosEst.length)]
      : origenCasa(azar);
    const po = [peaton.lon[o], peaton.lat[o]];
    let d = -1;
    for (let intento = 0; intento < 10 && d < 0; intento++) {
      const cand = nodosCom.length && azar() < 0.8 ? nodosCom[Math.floor(azar() * nodosCom.length)] : origenCasa(azar);
      const dist = distanciaM(po, [peaton.lon[cand], peaton.lat[cand]]);
      if (cand !== o && dist < dmax && dist > 60) d = cand;
    }
    const camino = d >= 0 ? rutearP(o, d) : null;
    if (!camino) { fallidos++; continue; }
    for (const i of camino) flujo.peaton[i] += 1;
    od.push({ modo: 'peaton', o: [peaton.lon[camino[0]], peaton.lat[camino[0]]], d: [peaton.lon[camino[camino.length - 1]], peaton.lat[camino[camino.length - 1]]] });
    const t0 = azar() * ventana;
    viajes.push({ modo: 'peaton', camino: trayectoria(peaton, camino, 1), tiempos: tiemposCamino(peaton, camino, t0) });
  }

  // --- Autos (tránsito pasante + viajes locales) -------------------------
  const rutearA = crearRuteador(auto);
  const borde = nodosBorde(auto, bbox);
  const origenLocal = crearMuestreador(Array.from(auto.pesoResidencial, (w, i) => (auto.inicio[i + 1] > auto.inicio[i] ? w + 1 : 0)));
  const diag = distanciaM([bbox[0], bbox[1]], [bbox[2], bbox[3]]);
  const sortearAuto = () => {
    const pasante = borde.length > 1 && azar() < 0.75;
    let o; let d;
    if (pasante) {
      o = borde[Math.floor(azar() * borde.length)];
      for (let intento = 0; intento < 10; intento++) {
        d = borde[Math.floor(azar() * borde.length)];
        if (distanciaM([auto.lon[o], auto.lat[o]], [auto.lon[d], auto.lat[d]]) > diag * 0.4) break;
      }
    } else {
      o = origenLocal(azar);
      d = borde.length ? borde[Math.floor(azar() * borde.length)] : origenLocal(azar);
      if (azar() < 0.5) [o, d] = [d, o];
    }
    return o !== d ? rutearA(o, d) : null;
  };
  for (let k = 0; k < sim.autos; k++) {
    // Con calles de mano única algunos pares no tienen camino dentro de la zona: se vuelve a sortear.
    let camino = null;
    for (let intento = 0; intento < 4 && !camino; intento++) camino = sortearAuto();
    if (!camino) { fallidos++; continue; }
    for (const i of camino) flujo.auto[i] += 1;
    od.push({ modo: 'auto', o: [auto.lon[camino[0]], auto.lat[camino[0]]], d: [auto.lon[camino[camino.length - 1]], auto.lat[camino[camino.length - 1]]] });
    const t0 = azar() * ventana;
    viajes.push({ modo: 'auto', camino: trayectoria(auto, camino, 0, 2.2), tiempos: tiemposCamino(auto, camino, t0) });
  }

  // --- Colectivos: recorridos reales de OSM, salidas equiespaciadas -----
  for (const linea of colectivos) {
    const n = sim.salidas_por_linea_colectivo;
    const fase = azar() * (ventana / n);
    const carril = desplazarDerecha(linea.c, new Array(Math.max(0, linea.c.length - 1)).fill(3));
    for (let k = 0; k < n; k++) {
      const t0 = fase + (k * ventana) / n;
      viajes.push({ modo: 'colectivo', linea: linea.ref, camino: carril, tiempos: tiemposRecorrido(linea.c, vel.colectivo, t0) });
    }
  }

  return {
    od, // origen y destino de cada agente: permite re-rutear los mismos viajes en un escenario
    viajes: cerrarLoop(viajes, ventana),
    grafos: { peaton, auto },
    flujo,
    resumen: {
      peatones: viajes.filter((v) => v.modo === 'peaton').length,
      autos: viajes.filter((v) => v.modo === 'auto').length,
      colectivos: viajes.filter((v) => v.modo === 'colectivo').length,
      lineas: colectivos.length,
      fallidos,
      nodos: peaton.n,
    },
  };
}

/**
 * Re-rutea los mismos viajes (mismo origen y destino) sobre otra red de calles y devuelve el flujo
 * por coordenada. Sirve para escenarios: la diferencia contra la simulación original es solo el
 * efecto del cambio en la red, sin el ruido de sortear agentes nuevos.
 */
export function rerutear(calles, od, velocidades) {
  const grafos = {
    peaton: construirGrafo(calles, { modo: 'peaton', velocidades }),
    auto: construirGrafo(calles, { modo: 'auto', velocidades }),
  };
  const herramientas = {};
  for (const modo of ['peaton', 'auto']) herramientas[modo] = { cercano: crearIndice(grafos[modo]), rutear: crearRuteador(grafos[modo]) };
  const flujo = new Map();
  let sinCamino = 0;
  for (const v of od) {
    const g = grafos[v.modo];
    const h = herramientas[v.modo];
    const camino = h.rutear(h.cercano(v.o[0], v.o[1]), h.cercano(v.d[0], v.d[1]));
    if (!camino) { sinCamino++; continue; }
    for (const i of camino) {
      const k = g.lon[i].toFixed(6) + ',' + g.lat[i].toFixed(6);
      flujo.set(k, (flujo.get(k) || 0) + 1);
    }
  }
  return { flujo, sinCamino };
}
