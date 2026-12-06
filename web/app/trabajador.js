// Web Worker: corre el motor fuera del hilo de la interfaz.
// Mensajes: {tipo:'pais'} · {tipo:'ciudad', ciudad} · {tipo:'rubro', rubro} · {tipo:'evaluar', lon, lat}

import { rerutear, simularZona } from '../motor/agentes.js';
import { particulasRutas, viajesGravedad } from '../motor/nacional.js';
import { crearEvaluador } from '../motor/potencial.js';
import { esquinas } from '../motor/grafo.js';
import {
  contarCerca, correlaciones, distanciaMinima, distintosCerca, estandarizar, indiceGrilla, kmeans, maximoCerca,
  nombrarTipologia, promedioCerca, regresion,
} from '../motor/ciencia.js';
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
    const paramsSim = {
      ...cfg.simulacion,
      semilla: (cfg.simulacion.semilla || 1) + Object.keys(FRANJAS).indexOf(franja),
      peatones: Math.round(cfg.simulacion.peatones * factorClima * perfil.peatones),
      autos: Math.round(cfg.simulacion.autos * perfil.autos),
    };
    sim = simularZona({
      calles: calles.calles,
      colectivos: colectivos.lineas,
      estaciones: estaciones.estaciones,
      comercios: comercios.comercios,
      bbox: cfg.zona.bbox,
      sim: paramsSim,
    });
    ms = Math.round(performance.now() - t0);
    sim.parametros = paramsSim;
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
    insumos: { calles: calles.calles, colectivos: colectivos.lineas, estaciones: estaciones.estaciones, comercios: comercios.comercios },
    sim,
    payload: {
      cfg,
      calles: calles.calles,
      colectivos: colectivos.lineas.map((l) => ({ ref: l.ref, n: l.n, c: l.c })),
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

  /**
   * Escenario "¿y si se corta esta calle?": se sacan las cuadras a menos de 30 m del punto, se vuelve a
   * simular con la misma semilla y se compara el flujo nodo por nodo contra la simulación original.
   */
  async escenario({ lon, lat }) {
    if (!ciudad?.sim) throw new Error('Elegí un barrio primero');
    const { calles } = ciudad.insumos;
    const kx = 111320 * Math.cos((lat * Math.PI) / 180);
    const ky = 110540;
    const cerca = (a, b) => {
      const ax = (a[0] - lon) * kx; const ay = (a[1] - lat) * ky;
      const bx = (b[0] - lon) * kx; const by = (b[1] - lat) * ky;
      const dx = bx - ax; const dy = by - ay;
      const t = Math.max(0, Math.min(1, -(ax * dx + ay * dy) / (dx * dx + dy * dy || 1)));
      return Math.hypot(ax + t * dx, ay + t * dy) < 18;
    };
    // Se cortan solo los segmentos tocados (una cuadra), no la calle entera.
    const cortadas = [];
    const resto = [];
    for (const c of calles) {
      if (c.t === 'footway') { resto.push(c); continue; }
      let tramo = [c.c[0]];
      let corto = false;
      for (let i = 1; i < c.c.length; i++) {
        if (cerca(c.c[i - 1], c.c[i])) {
          corto = true;
          cortadas.push({ n: c.n, c: [c.c[i - 1], c.c[i]] });
          if (tramo.length > 1) resto.push({ ...c, c: tramo });
          tramo = [c.c[i]];
        } else tramo.push(c.c[i]);
      }
      if (!corto) resto.push(c);
      else if (tramo.length > 1) resto.push({ ...c, c: tramo });
    }
    if (!cortadas.length) return { cortadas: [], cambios: [], resumen: null };
    const vel = (ciudad.sim.parametros || ciudad.cfg.simulacion).velocidad_mps;
    const nuevo = rerutear(resto, ciudad.sim.od, vel);
    const antes = new Map();
    for (const modo of ['peaton', 'auto']) {
      const g = ciudad.sim.grafos[modo];
      const f = ciudad.sim.flujo[modo];
      for (let i = 0; i < g.n; i++) {
        if (!f[i]) continue;
        const k = g.lon[i].toFixed(6) + ',' + g.lat[i].toFixed(6);
        antes.set(k, (antes.get(k) || 0) + f[i]);
      }
    }
    const cambios = [];
    for (const k of new Set([...antes.keys(), ...nuevo.flujo.keys()])) {
      const d = (nuevo.flujo.get(k) || 0) - (antes.get(k) || 0);
      if (Math.abs(d) >= 3) {
        const [x, y] = k.split(',').map(Number);
        cambios.push({ p: [x, y], d });
      }
    }
    const suma = (m) => [...m.values()].reduce((x, y) => x + y, 0);
    return {
      cortadas,
      cambios,
      resumen: {
        nombres: [...new Set(cortadas.map((c) => c.n).filter(Boolean))],
        antes: suma(antes),
        despues: suma(nuevo.flujo),
        masFlujo: cambios.filter((c) => c.d > 0).length,
        menosFlujo: cambios.filter((c) => c.d < 0).length,
        viajesPerdidos: nuevo.sinCamino,
      },
    };
  },

  /**
   * Ciencia de datos sobre la zona activa: tabla de variables por esquina, tipologías (k-means),
   * correlaciones y regresión. La tabla se arma una vez por zona y franja.
   */
  async ciencia({ k = 5, objetivo = 'comercios' }) {
    if (!ciudad?.sim) throw new Error('Elegí un barrio primero');
    ciudad.tabla ||= await tablaEsquinas(ciudad);
    const t = ciudad.tabla;
    const { Z } = estandarizar(t.filas);
    const km = kmeans(Z, Math.max(2, Math.min(8, k)), { semilla: 7 });
    const io = Math.max(0, t.columnas.findIndex((c) => c.id === objetivo));
    const reg = regresion(t.filas.map((f) => f.filter((_, j) => j !== io)), t.filas.map((f) => f[io]));
    return {
      zona: ciudad.cfg.zona.nombre,
      columnas: t.columnas,
      puntos: t.puntos,
      filas: t.filas,
      asignacion: [...km.asignacion],
      tamanos: km.tamanos,
      perfiles: km.centros,
      nombres: km.centros.map((c) => nombrarTipologia(c, t.columnas)),
      correlaciones: correlaciones(t.filas),
      regresion: { objetivo: t.columnas[io].id, variables: t.columnas.filter((_, j) => j !== io), beta: reg.beta, r2: reg.r2, n: reg.n },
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
    // Los edificios binarios viajan transferidos (sin copia) para no congelar la pantalla.
    self.postMessage({ id: data.id, ok: true, resultado }, [...buffersDeBloques(resultado?.bloques), ...buffersDeViajes(resultado?.paquetes)]);
  } catch (e) {
    self.postMessage({ id: data.id, ok: false, error: String(e && e.message ? e.message : e) });
  }
};

// ---------------------------------------------------------------- tabla de variables por esquina
async function tablaEsquinas(z) {
  const base = z.cfg.id + '/';
  const [extras, ed, hab] = await Promise.all(['extras', 'edificios', 'habilitaciones'].map((n) => leer(base + n + '.json').catch(() => null)));
  const gP = z.sim.grafos.peaton;
  const fP = z.sim.flujo.peaton;
  const gA = z.sim.grafos.auto;
  const fA = z.sim.flujo.auto;
  let nodos = esquinas(gP);
  if (nodos.length > 2500) nodos = nodos.filter((_, i) => i % Math.ceil(nodos.length / 2500) === 0);
  const pl = z.payload;
  const idx = (puntos) => indiceGrilla(puntos.filter((p) => p && Number.isFinite(p[0])));
  const autos = [];
  for (let i = 0; i < gA.n; i++) if (fA[i]) autos.push([gA.lon[i], gA.lat[i], fA[i]]);
  const alturas = [];
  if (ed?.c) {
    let x = 0;
    ed.c.forEach((plano, i) => { x = 0; alturas.push([ed.origen[0] + plano[0] * ed.escala, ed.origen[1] + plano[1] * ed.escala, ed.h[i]]); });
  }
  const lineas = [];
  pl.colectivos.forEach((l, li) => l.c.forEach((p, j) => { if (j % 3 === 0) lineas.push([p[0], p[1], li]); }));
  const noticias = (pl.noticias?.items || []).flatMap((it) => (it.lugares || []).map((l) => [l.lon, l.lat]));
  const delitos = extras?.delitos?.d || [];
  const ix = {
    autos: idx(autos),
    comercios: idx(pl.comercios.map((c) => [c.lon, c.lat])),
    habilitaciones: idx((hab?.locales || []).map((c) => [c.lon, c.lat])),
    lugares: idx(pl.lugares.map((l) => [l.lon, l.lat])),
    arboles: idx((pl.entorno?.arboles || []).map((a) => a.p)),
    alturas: idx(alturas),
    estaciones: idx(pl.estaciones.map((e) => [e.lon, e.lat])),
    paradas: idx(extras?.paradas || []),
    lineas: idx(lineas),
    escuelas: idx(extras?.escuelas?.length ? extras.escuelas : extras?.escuelas_osm || []),
    bancos: idx(extras?.bancos || []),
    salud: idx(extras?.salud || []),
    bici: idx(extras?.bici || []),
    delitos: idx(delitos),
    delitosNoche: idx(delitos.filter((d) => d[3] >= 20 || (d[3] >= 0 && d[3] <= 5))),
    noticias: idx(noticias),
  };
  const columnas = [
    { id: 'flujo_peatonal', nombre: 'Flujo peatonal', unidad: 'pasos simulados', f: (i) => fP[i] },
    { id: 'flujo_vehicular', nombre: 'Flujo vehicular', unidad: 'pasos simulados', f: (i, lon, lat) => maximoCerca(ix.autos, lon, lat, 35) },
    { id: 'comercios', nombre: 'Comercios a 200 m', unidad: 'locales', f: (i, lon, lat) => contarCerca(ix.comercios, lon, lat, 200) },
    { id: 'habilitaciones', nombre: 'Locales habilitados a 200 m', unidad: 'habilitaciones', f: (i, lon, lat) => contarCerca(ix.habilitaciones, lon, lat, 200) },
    { id: 'lugares', nombre: 'Lugares de referencia a 300 m', unidad: 'lugares', f: (i, lon, lat) => contarCerca(ix.lugares, lon, lat, 300) },
    { id: 'altura_media', nombre: 'Altura media a 150 m', unidad: 'm', f: (i, lon, lat) => promedioCerca(ix.alturas, lon, lat, 150) },
    { id: 'arboles', nombre: 'Árboles a 100 m', unidad: 'árboles', f: (i, lon, lat) => contarCerca(ix.arboles, lon, lat, 100) },
    { id: 'cerca_estacion', nombre: 'Cercanía a subte o tren', unidad: 'm (invertido)', f: (i, lon, lat) => 3000 - distanciaMinima(ix.estaciones, lon, lat, 3000) },
    { id: 'paradas', nombre: 'Paradas de colectivo a 200 m', unidad: 'paradas', f: (i, lon, lat) => contarCerca(ix.paradas, lon, lat, 200) },
    { id: 'lineas_colectivo', nombre: 'Líneas de colectivo a 200 m', unidad: 'líneas', f: (i, lon, lat) => distintosCerca(ix.lineas, lon, lat, 200) },
    { id: 'escuelas', nombre: 'Escuelas a 400 m', unidad: 'escuelas', f: (i, lon, lat) => contarCerca(ix.escuelas, lon, lat, 400) },
    { id: 'bancos', nombre: 'Bancos y cajeros a 300 m', unidad: 'bancos', f: (i, lon, lat) => contarCerca(ix.bancos, lon, lat, 300) },
    { id: 'salud', nombre: 'Centros de salud a 400 m', unidad: 'centros', f: (i, lon, lat) => contarCerca(ix.salud, lon, lat, 400) },
    { id: 'bici', nombre: 'Bicicleteros a 300 m', unidad: 'puntos', f: (i, lon, lat) => contarCerca(ix.bici, lon, lat, 300) },
    { id: 'delitos', nombre: 'Delitos a 200 m (año)', unidad: 'hechos', f: (i, lon, lat) => contarCerca(ix.delitos, lon, lat, 200) },
    { id: 'delitos_noche', nombre: 'Delitos de noche a 200 m', unidad: 'hechos 20 a 6 h', f: (i, lon, lat) => contarCerca(ix.delitosNoche, lon, lat, 200) },
    { id: 'noticias', nombre: 'Noticias a 400 m', unidad: 'menciones', f: (i, lon, lat) => contarCerca(ix.noticias, lon, lat, 400) },
  ];
  const puntos = nodos.map((i) => [gP.lon[i], gP.lat[i]]);
  let filas = nodos.map((i) => columnas.map((c) => c.f(i, gP.lon[i], gP.lat[i])));
  // Se descartan las variables sin variación en esta zona (p. ej. delitos fuera de CABA).
  const utiles = columnas.map((_, j) => new Set(filas.map((f) => f[j])).size > 1);
  const cols = columnas.filter((_, j) => utiles[j]).map(({ id, nombre, unidad }) => ({ id, nombre, unidad }));
  filas = filas.map((f) => f.filter((_, j) => utiles[j]).map((v) => Math.round(v * 100) / 100));
  return { columnas: cols, puntos, filas };
}
