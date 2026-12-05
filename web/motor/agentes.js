// Simulación de agentes a escala calle: peatones, autos y colectivos.
// Cada agente tiene origen, destino y un camino real por la red; de ahí sale el flujo por nodo.

import { crearAzar, crearMuestreador } from './azar.js';
import { crearIndice, construirGrafo } from './grafo.js';
import { crearRuteador } from './ruteo.js';
import { distanciaM, tiemposRecorrido } from './geo.js';

function caminoACoords(grafo, camino) {
  return camino.map((i) => [grafo.lon[i], grafo.lat[i]]);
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
    const t0 = azar() * ventana;
    viajes.push({ modo: 'peaton', camino: caminoACoords(peaton, camino), tiempos: tiemposCamino(peaton, camino, t0) });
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
    const t0 = azar() * ventana;
    viajes.push({ modo: 'auto', camino: caminoACoords(auto, camino), tiempos: tiemposCamino(auto, camino, t0) });
  }

  // --- Colectivos: recorridos reales de OSM, salidas equiespaciadas -----
  for (const linea of colectivos) {
    const n = sim.salidas_por_linea_colectivo;
    const fase = azar() * (ventana / n);
    for (let k = 0; k < n; k++) {
      const t0 = fase + (k * ventana) / n;
      viajes.push({ modo: 'colectivo', linea: linea.ref, camino: linea.c, tiempos: tiemposRecorrido(linea.c, vel.colectivo, t0) });
    }
  }

  return {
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
