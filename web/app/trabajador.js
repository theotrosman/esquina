// Web Worker: corre el motor fuera del hilo de la interfaz.
// Mensajes: {tipo:'pais'} · {tipo:'ciudad', ciudad} · {tipo:'rubro', rubro} · {tipo:'evaluar', lon, lat}

import { simularZona } from '../motor/agentes.js';
import { particulasRutas, viajesGravedad } from '../motor/nacional.js';
import { crearEvaluador } from '../motor/potencial.js';

const DATA = new URL('../data/', import.meta.url);
const leer = (ruta) => fetch(new URL(ruta, DATA)).then((r) => {
  if (!r.ok) throw new Error('No se pudo leer ' + ruta);
  return r.json();
});

/** Decodifica el formato compacto de edificios (enteros en deltas) a [{h, c: [[lon, lat], ...]}]. */
export function decodificarEdificios(d) {
  if (!d?.c) return [];
  const [ox, oy] = d.origen;
  const k = d.escala;
  return d.c.map((plano, i) => {
    const anillo = [];
    let x = 0;
    let y = 0;
    for (let j = 0; j < plano.length; j += 2) {
      x += plano[j];
      y += plano[j + 1];
      anillo.push([ox + x * k, oy + y * k]);
    }
    anillo.push(anillo[0]);
    return { h: d.h[i], c: anillo };
  });
}

let regiones = null;
let ciudad = null; // { cfg, datos, sim }
let evaluador = null;

async function config() {
  if (!regiones) regiones = await leer('regiones.json');
  return regiones;
}

const manejadores = {
  async pais() {
    const { pais } = await config();
    const [deps, rutas, sube, noticias] = await Promise.all([
      leer(pais.id + '/departamentos.json'),
      leer(pais.id + '/rutas.json'),
      leer(pais.id + '/sube.json').catch(() => null),
      leer(pais.id + '/noticias.json').catch(() => null),
    ]);
    const m = pais.modelo_nacional;
    const viajes = particulasRutas(rutas.tramos, { particulas: m.particulas, ventana: 300, velocidad: 400 });
    const gravedad = viajesGravedad(deps.departamentos, { top: m.gravedad.departamentos_top, beta: m.gravedad.beta, pares: m.gravedad.pares_mostrados })
      .map((p) => ({ o: [p.o.lon, p.o.lat], d: [p.d.lon, p.d.lat], on: p.o.nombre, dn: p.d.nombre, relativo: p.relativo }));
    const tmdaTotal = rutas.tramos.reduce((s, t) => s + t.v, 0);
    return { deps, tramos: rutas.tramos, viajes, gravedad, sube, noticias, tmdaTotal };
  },

  async ciudad({ ciudad: id }) {
    const { ciudades } = await config();
    const cfg = ciudades.find((c) => c.id === id);
    if (!cfg) throw new Error('Ciudad desconocida: ' + id);
    const base = id + '/';
    const [calles, colectivos, estaciones, comercios, contexto] = await Promise.all(
      ['calles', 'colectivos', 'estaciones', 'comercios', 'contexto'].map((n) => leer(base + n + '.json')),
    );
    // Opcionales: si faltan, la vista funciona igual.
    const [edificios, lugares, noticias, clima] = await Promise.all(
      ['edificios', 'lugares', 'noticias', 'clima'].map((n) => leer(base + n + '.json').catch(() => null)),
    );
    // Con lluvia sale menos gente a caminar (heurística configurable en el YAML).
    const llueve = clima && (clima.precipitacion_mm > 0.2 || [61, 63, 65, 80, 81, 82, 95, 96, 99].includes(clima.codigo));
    const factorClima = llueve ? (cfg.clima?.factor_peatones_lluvia ?? 1) : 1;
    const t0 = performance.now();
    const sim = simularZona({
      calles: calles.calles,
      colectivos: colectivos.lineas,
      estaciones: estaciones.estaciones,
      comercios: comercios.comercios,
      bbox: cfg.zona.bbox,
      sim: { ...cfg.simulacion, peatones: Math.round(cfg.simulacion.peatones * factorClima) },
    });
    const ms = Math.round(performance.now() - t0);
    ciudad = { cfg, comercios: comercios.comercios, sim };
    evaluador = null;
    // Flujo por nodo para el mapa de calor (solo nodos con paso de agentes).
    const calor = [];
    for (const modo of ['peaton', 'auto']) {
      const g = sim.grafos[modo];
      const f = sim.flujo[modo];
      for (let i = 0; i < g.n; i++) if (f[i] > 0) calor.push({ p: [g.lon[i], g.lat[i]], w: f[i], modo });
    }
    return {
      cfg,
      calles: calles.calles,
      estaciones: estaciones.estaciones,
      comercios: comercios.comercios,
      contexto: contexto.censo,
      edificios: decodificarEdificios(edificios),
      lugares: lugares?.lugares || [],
      noticias,
      clima,
      viajes: sim.viajes,
      calor,
      resumen: { ...sim.resumen, ms, factorClima },
    };
  },

  async rubro({ rubro: id }) {
    if (!ciudad) throw new Error('Primero hay que simular una ciudad');
    const rubro = ciudad.cfg.rubros.find((r) => r.id === id);
    evaluador = crearEvaluador(ciudad.sim, ciudad.comercios, rubro, ciudad.cfg.huff);
    return {
      candidatos: evaluador.candidatos.map((c) => ({ p: [c.lon, c.lat], indice: c.indice })),
      competidores: evaluador.competidores,
    };
  },

  async evaluar({ lon, lat }) {
    if (!evaluador) throw new Error('Elegí un rubro');
    return evaluador.evaluar(lon, lat);
  },
};

self.onmessage = async ({ data }) => {
  try {
    const resultado = await manejadores[data.tipo](data);
    self.postMessage({ id: data.id, ok: true, resultado });
  } catch (e) {
    self.postMessage({ id: data.id, ok: false, error: String(e && e.message ? e.message : e) });
  }
};
