// Web Worker: corre el motor fuera del hilo de la interfaz.
// Mensajes: {tipo:'pais'} · {tipo:'ciudad', ciudad} · {tipo:'rubro', rubro} · {tipo:'evaluar', lon, lat}

import { simularZona } from '../motor/agentes.js';
import { particulasRutas, viajesGravedad } from '../motor/nacional.js';
import { crearEvaluador } from '../motor/potencial.js';
import { bloquesBinarios, buffersDeBloques, buffersDeViajes, empaquetarViajes } from './preparar.js';

const DATA = new URL('../data/', import.meta.url);
const leer = (ruta) => fetch(new URL(ruta, DATA), { cache: 'no-cache' }).then((r) => {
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
    return d.s ? { h: d.h[i], c: anillo, s: d.s[i] } : { h: d.h[i], c: anillo };
  });
}

/** Manzanas, espacios verdes y árboles (formato compacto) para la maqueta. */
function decodificarEntorno(d, bbox) {
  if (!d) return { suelo: [bbox], manzanas: [], parques: [], arboles: [] };
  const arboles = [];
  const a = d.arboles;
  if (a?.xyh) {
    let x = 0;
    let y = 0;
    for (let i = 0; i < a.xyh.length; i += 3) {
      x += a.xyh[i];
      y += a.xyh[i + 1];
      arboles.push({ p: [a.origen[0] + x * a.escala, a.origen[1] + y * a.escala], h: a.xyh[i + 2] });
    }
  }
  return { suelo: [bbox], manzanas: decodificarEdificios(d.manzanas), parques: decodificarEdificios(d.parques), arboles };
}

let regiones = null;
let ciudad = null; // { cfg, datos, sim }
let evaluador = null;

async function config() {
  if (!regiones) regiones = await leer('regiones.json');
  return regiones;
}


// Franjas horarias: cuánta gente y cuántos autos hay respecto de la mañana. Son perfiles heurísticos
// (configurables por zona en `simulacion.franjas`); calibrarlos con conteos reales está en pendientes.
const FRANJAS = {
  manana: { hora: '08:00', peatones: 1, autos: 1 },
  mediodia: { hora: '13:00', peatones: 1.25, autos: 0.85 },
  tarde: { hora: '18:30', peatones: 1.2, autos: 1.25 },
  noche: { hora: '22:00', peatones: 0.35, autos: 0.45 },
};

// Caché de zonas: datos + simulación. Se descartan las menos usadas (LRU) para no llenar la memoria.
const zonas = new Map();
const MAX_ZONAS = 8;

async function cargarZona(id, simular, franja = 'manana') {
  const claveZona = id + '|' + franja;
  let z = zonas.get(claveZona);
  if (z && (z.sim || !simular)) {
    zonas.delete(claveZona);
    zonas.set(claveZona, z); // marca como reciente
    return z;
  }
  const cfg = await leer(id + '/config.json').catch(async () => (await config()).ciudades.find((c) => c.id === id));
  if (!cfg) throw new Error('Zona desconocida: ' + id);
  const base = id + '/';
  const [calles, colectivos, estaciones, comercios, contexto] = await Promise.all(
    ['calles', 'colectivos', 'estaciones', 'comercios', 'contexto'].map((n) => leer(base + n + '.json')),
  );
  const [lugares, noticias, clima, entorno] = await Promise.all(
    ['lugares', 'noticias', 'clima', 'entorno'].map((n) => leer(base + n + '.json').catch(() => null)),
  );
  let sim = null;
  let ms = 0;
  let factorClima = 1;
  if (simular) {
    // Con lluvia sale menos gente a caminar (heurística configurable en el YAML).
    const llueve = clima && (clima.precipitacion_mm > 0.2 || [61, 63, 65, 80, 81, 82, 95, 96, 99].includes(clima.codigo));
    factorClima = llueve ? (cfg.clima?.factor_peatones_lluvia ?? 1) : 1;
    const perfil = { ...FRANJAS[franja], ...(cfg.simulacion.franjas?.[franja] || {}) };
    const t0 = performance.now();
    sim = simularZona({
      calles: calles.calles,
      colectivos: colectivos.lineas,
      estaciones: estaciones.estaciones,
      comercios: comercios.comercios,
      bbox: cfg.zona.bbox,
      sim: {
        ...cfg.simulacion,
        semilla: (cfg.simulacion.semilla || 1) + Object.keys(FRANJAS).indexOf(franja),
        peatones: Math.round(cfg.simulacion.peatones * factorClima * perfil.peatones),
        autos: Math.round(cfg.simulacion.autos * perfil.autos),
      },
    });
    ms = Math.round(performance.now() - t0);
  }
  const calor = [];
  if (sim) {
    for (const modo of ['peaton', 'auto']) {
      const g = sim.grafos[modo];
      const f = sim.flujo[modo];
      for (let i = 0; i < g.n; i++) if (f[i] > 0) calor.push({ p: [g.lon[i], g.lat[i]], w: f[i], modo });
    }
  }
  z = {
    cfg,
    comercios: comercios.comercios,
    sim,
    payload: {
      cfg,
      calles: calles.calles,
      estaciones: estaciones.estaciones,
      comercios: comercios.comercios,
      contexto: contexto.censo,
      lugares: lugares?.lugares || [],
      noticias,
      clima,
      entorno: decodificarEntorno(entorno, cfg.zona.bbox),
      viajes: sim ? sim.viajes : [],
      calor,
      resumen: sim ? { ...sim.resumen, ms, factorClima } : { peatones: 0, autos: 0, colectivos: 0, lineas: colectivos.lineas.length, ms: 0, factorClima },
    },
  };
  z.payload.franja = { id: franja, ...FRANJAS[franja] };
  zonas.set(claveZona, z);
  while (zonas.size > MAX_ZONAS) {
    const vieja = zonas.keys().next().value;
    if (ciudad && zonas.get(vieja) === ciudad) { zonas.delete(vieja); zonas.set(vieja, ciudad); } else zonas.delete(vieja);
  }
  return z;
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
    // Vista país liviana: solo las rutas troncales (las de más tránsito), y pocas partículas.
    const troncales = rutas.tramos.filter((t) => t.v >= (m.tmda_minimo_troncal ?? 6000));
    const viajes = particulasRutas(troncales, { particulas: m.particulas, ventana: 300, velocidad: 400 });
    const gravedad = viajesGravedad(deps.departamentos, { top: m.gravedad.departamentos_top, beta: m.gravedad.beta, pares: m.gravedad.pares_mostrados })
      .map((p) => ({ o: [p.o.lon, p.o.lat], d: [p.d.lon, p.d.lat], on: p.o.nombre, dn: p.d.nombre, relativo: p.relativo }));
    const tmdaTotal = rutas.tramos.reduce((s, t) => s + t.v, 0);
    return { deps, tramos: rutas.tramos, troncales, viajes, gravedad, sube, noticias, tmdaTotal };
  },

  /** Zona activa: la del panel (análisis, noticias, fichas). Reutiliza la simulación si ya estaba. */
  async ciudad({ ciudad: id, franja }) {
    const z = await cargarZona(id, true, franja);
    ciudad = z;
    evaluador = null;
    // Los viajes van empaquetados en binario (se transfieren sin copiar); se arman en cada pedido
    // porque al transferirlos el worker pierde su copia.
    return { ...z.payload, viajes: undefined, paquetes: empaquetarViajes(z.sim?.viajes || []) };
  },

  /** Zona vecina: se dibuja por cercanía. Con `simular` también trae su gente y sus autos. */
  async vecina({ ciudad: id, simular, franja }) {
    const z = await cargarZona(id, simular, franja);
    const ed = await manejadores.edificios({ ciudad: id });
    return { ...z.payload, viajes: undefined, paquetes: empaquetarViajes(simular ? z.sim?.viajes || [] : []), bloques: ed.bloques };
  },

  // Pesado (edificios + parcelas + locales): se pide recién cuando el usuario se acerca.
  async edificios({ ciudad: id }) {
    const base = id + '/';
    const [ed, parcelas, hab] = await Promise.all(
      ['edificios', 'parcelas', 'habilitaciones'].map((n) => leer(base + n + '.json').catch(() => null)),
    );
    // Bloques binarios: se transfieren sin copiar (ver buffersDeBloques).
    return { bloques: bloquesBinarios(ed), parcelas: parcelas?.parcelas || {}, habilitaciones: hab?.locales || [] };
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
    // Los edificios binarios viajan transferidos (sin copia) para no congelar la pantalla.
    self.postMessage({ id: data.id, ok: true, resultado }, [...buffersDeBloques(resultado?.bloques), ...buffersDeViajes(resultado?.paquetes)]);
  } catch (e) {
    self.postMessage({ id: data.id, ok: false, error: String(e && e.message ? e.message : e) });
  }
};
