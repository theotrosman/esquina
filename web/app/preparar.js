// Preparación de datos para el render (sin deck.gl, se puede testear en Node).

const RAD = Math.PI / 180;
const M_POR_GRADO = 111320;

function largo(c) {
  let s = 0;
  for (let i = 1; i < c.length; i++) {
    const dx = (c[i][0] - c[i - 1][0]) * Math.cos(c[i][1] * RAD);
    const dy = c[i][1] - c[i - 1][1];
    s += Math.hypot(dx, dy) * M_POR_GRADO;
  }
  return s;
}

/**
 * Una etiqueta por tramo largo de cada calle con nombre, en la mitad del recorrido y girada como la
 * calle (sin quedar cabeza abajo). Se descartan repeticiones del mismo nombre a menos de 250 m.
 */
export function prepararEtiquetasCalles(calles, separacion = 250) {
  const salida = [];
  const porNombre = new Map();
  const ordenadas = calles
    .filter((c) => c.n && c.t !== 'footway' && c.c.length >= 2)
    .map((c) => ({ c, L: largo(c.c) }))
    .filter((x) => x.L > 70)
    .sort((a, b) => b.L - a.L);
  for (const { c, L } of ordenadas) {
    let acumulado = 0;
    let i = 1;
    for (; i < c.c.length; i++) {
      const tramo = largo([c.c[i - 1], c.c[i]]);
      if (acumulado + tramo >= L / 2) break;
      acumulado += tramo;
    }
    i = Math.min(i, c.c.length - 1);
    const a = c.c[i - 1];
    const b = c.c[i];
    const p = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    const previas = porNombre.get(c.n) || [];
    if (previas.some((q) => largo([q, p]) < separacion)) continue;
    let ang = Math.atan2(b[1] - a[1], (b[0] - a[0]) * Math.cos(p[1] * RAD)) / RAD;
    if (ang > 90) ang -= 180;
    if (ang < -90) ang += 180;
    previas.push(p);
    porNombre.set(c.n, previas);
    salida.push({ n: c.n, p, a: ang, av: c.t === 'primary' || c.t === 'secondary' || c.t === 'trunk', largo: L });
  }
  return salida;
}

/**
 * Posición y rumbo de cada agente en el instante `t`, solo los que caen dentro de `limites`
 * ([oeste, sur, este, norte]). Con tope por modo para que el render 3D no se trabe.
 */
export function agentesVisibles(porModo, t, limites, activas = {}, topes = { peaton: 1600, auto: 600, colectivo: 160 }) {
  const [o, s, e, n] = limites;
  const salida = [];
  for (const modo of ['colectivo', 'auto', 'peaton']) {
    const clave = modo === 'peaton' ? 'peatones' : modo === 'auto' ? 'autos' : 'colectivos';
    if (activas[clave] === false) continue;
    let cuenta = 0;
    for (const v of porModo[modo] || []) {
      const ts = v.tiempos;
      if (t < ts[0] || t >= ts[ts.length - 1]) continue;
      let lo = 0;
      let hi = ts.length - 1;
      while (hi - lo > 1) {
        const m = (lo + hi) >> 1;
        if (ts[m] <= t) lo = m; else hi = m;
      }
      const a = v.camino[lo];
      const b = v.camino[hi];
      const f = ts[hi] > ts[lo] ? (t - ts[lo]) / (ts[hi] - ts[lo]) : 0;
      const lon = a[0] + (b[0] - a[0]) * f;
      const lat = a[1] + (b[1] - a[1]) * f;
      if (lon < o || lon > e || lat < s || lat > n) continue;
      const rumbo = Math.atan2(b[1] - a[1], (b[0] - a[0]) * Math.cos(lat * RAD)) / RAD;
      salida.push({ p: [lon, lat], rumbo, modo });
      if (++cuenta >= topes[modo]) break;
    }
  }
  return salida;
}

/** Agrupa noticias por lugar para dibujar un punto por sitio, con radio según la cantidad. */
export function agruparNoticias(items, escala) {
  const grupos = new Map();
  for (const it of items) {
    for (const l of it.lugares || []) {
      const k = l.lon.toFixed(4) + ',' + l.lat.toFixed(4);
      let g = grupos.get(k);
      if (!g) grupos.set(k, (g = { n: l.n, lon: l.lon, lat: l.lat, items: [] }));
      g.items.push(it);
    }
  }
  const base = escala === 'pais' ? [14000, 9000] : [18, 9];
  return [...grupos.values()].map((g) => ({ ...g, radio: base[0] + base[1] * Math.sqrt(g.items.length) }));
}

// ---------------------------------------------------------------- edificios por bloques
/** Parte los edificios en una grilla n×n: solo se dibujan los bloques que están en pantalla. */
export function bloquesEdificios(edificios, n = 6) {
  if (!edificios.length) return [];
  let [o, s, e, no] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const ed of edificios) {
    const p = ed.c[0];
    o = Math.min(o, p[0]); e = Math.max(e, p[0]); s = Math.min(s, p[1]); no = Math.max(no, p[1]);
  }
  const bloques = new Map();
  for (const ed of edificios) {
    const p = ed.c[0];
    const i = Math.min(n - 1, Math.floor(((p[0] - o) / (e - o || 1)) * n));
    const j = Math.min(n - 1, Math.floor(((p[1] - s) / (no - s || 1)) * n));
    const k = i * n + j;
    let b = bloques.get(k);
    if (!b) bloques.set(k, (b = { id: k, edificios: [], bbox: [Infinity, Infinity, -Infinity, -Infinity] }));
    b.edificios.push(ed);
    for (const q of ed.c) {
      b.bbox[0] = Math.min(b.bbox[0], q[0]); b.bbox[1] = Math.min(b.bbox[1], q[1]);
      b.bbox[2] = Math.max(b.bbox[2], q[0]); b.bbox[3] = Math.max(b.bbox[3], q[1]);
    }
  }
  return [...bloques.values()];
}

function dentro(p, anillo) {
  let adentro = false;
  for (let i = 0, j = anillo.length - 1; i < anillo.length; j = i++) {
    const [xi, yi] = anillo[i];
    const [xj, yj] = anillo[j];
    if ((yi > p[1]) !== (yj > p[1]) && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) adentro = !adentro;
  }
  return adentro;
}

/** Edificio bajo un punto (el más alto si hay varios volúmenes). */
export function edificioEn(lon, lat, bloques) {
  let mejor = null;
  for (const b of bloques || []) {
    if (lon < b.bbox[0] || lon > b.bbox[2] || lat < b.bbox[1] || lat > b.bbox[3]) continue;
    for (const ed of b.edificios) if (dentro([lon, lat], ed.c) && (!mejor || ed.h > mejor.h)) mejor = ed;
  }
  return mejor;
}

// ---------------------------------------------------------------- buscador
export const normalizar = (t) => String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
  .replace(/\b(avenida|av|calle|pasaje|pje|boulevard|bv)\b\.?/g, ' ').replace(/[^a-z0-9ñ ]/g, ' ').replace(/\s+/g, ' ').trim();

/** Índice de búsqueda: calles (punto medio), esquinas (nodos compartidos), lugares, locales y barrios. */
export function indiceBusqueda({ calles = [], lugares = [], comercios = [], barrios = [], estaciones = [] }) {
  const items = [];
  const porNombre = new Map();
  const nodos = new Map();
  for (const c of calles) {
    if (!c.n) continue;
    const k = normalizar(c.n);
    if (!porNombre.has(k)) porNombre.set(k, { n: c.n, pts: [] });
    porNombre.get(k).pts.push(...c.c);
    for (const p of c.c) {
      const kp = p[0] + ',' + p[1];
      if (!nodos.has(kp)) nodos.set(kp, new Set());
      nodos.get(kp).add(k);
    }
  }
  for (const [k, v] of porNombre) {
    const m = v.pts[Math.floor(v.pts.length / 2)];
    items.push({ tipo: 'calle', n: v.n, k, p: m });
  }
  const cruces = new Map();
  for (const [kp, nombres] of nodos) {
    if (nombres.size < 2) continue;
    const ns = [...nombres].sort();
    for (let i = 0; i < ns.length; i++) {
      for (let j = i + 1; j < ns.length; j++) {
        const clave = ns[i] + '|' + ns[j];
        if (!cruces.has(clave)) {
          const [lon, lat] = kp.split(',').map(Number);
          cruces.set(clave, { tipo: 'esquina', n: `${porNombre.get(ns[i]).n} y ${porNombre.get(ns[j]).n}`, k: ns[i] + ' y ' + ns[j], a: ns[i], b: ns[j], p: [lon, lat] });
        }
      }
    }
  }
  items.push(...cruces.values());
  const SINONIMOS = {
    shopping: 'shopping centro comercial mall', emblematico: 'emblematico monumento atraccion turismo', museo: 'museo galeria arte',
    historico: 'historico monumento', parque: 'parque plaza verde', cultura: 'teatro cine cultura', educacion: 'universidad facultad',
    salud: 'hospital clinica salud', culto: 'iglesia templo', mercado: 'mercado feria', subte: 'subte estacion', tren: 'tren estacion',
  };
  for (const l of lugares) items.push({ tipo: 'lugar', n: l.n, k: normalizar(l.n + ' ' + (SINONIMOS[l.tipo] || '')), p: [l.lon, l.lat], ref: l });
  for (const e of estaciones) if (e.n) items.push({ tipo: 'estación', n: e.n, k: normalizar(e.n + ' ' + SINONIMOS[e.tipo]), p: [e.lon, e.lat] });
  for (const c of comercios) if (c.n) items.push({ tipo: 'local', n: c.n, k: normalizar(c.n), p: [c.lon, c.lat], ref: c });
  for (const b of barrios) items.push({ tipo: 'barrio', n: b.nombre, k: normalizar(b.nombre), p: [b.lon, b.lat], ref: b });
  return items;
}

/** "santa fe y scalabrini" busca la esquina; si no, coincidencia por palabras (prefijos). */
export function buscar(indice, consulta, max = 8) {
  const q = normalizar(consulta);
  if (q.length < 2) return [];
  const partes = q.split(/ y | e /).map((x) => x.trim()).filter(Boolean);
  const coincide = (texto, termino) => termino.split(' ').every((t) => texto.split(' ').some((w) => w.startsWith(t)));
  let res;
  if (partes.length === 2) {
    res = indice.filter((it) => it.tipo === 'esquina'
      && ((coincide(it.a, partes[0]) && coincide(it.b, partes[1])) || (coincide(it.a, partes[1]) && coincide(it.b, partes[0]))));
  } else {
    const orden = { barrio: 0, lugar: 1, 'estación': 1, calle: 2, local: 3, esquina: 4 };
    res = indice.filter((it) => it.tipo !== 'esquina' && coincide(it.k, q))
      .sort((x, y) => orden[x.tipo] - orden[y.tipo] || x.n.length - y.n.length);
  }
  return res.slice(0, max);
}

// ---------------------------------------------------------------- edificios en formato binario
// Del formato compacto del pipeline (enteros en deltas) a bloques listos para la placa de video:
// arreglos planos (Float64Array, Float32Array, Uint8Array) que el worker transfiere sin copiar y
// deck.gl dibuja sin recorrer objetos. Así llegar a un barrio nuevo no congela la pantalla.
const BAJO = [246, 241, 231];
const ALTO = [214, 222, 236];
// Escala por altura (modo Alturas): casas → edificios medianos → torres.
export const ESCALA_ALTURA = [[0, [110, 196, 186]], [9, [150, 210, 160]], [18, [242, 214, 110]], [36, [242, 150, 60]], [60, [228, 78, 78]], [100, [160, 50, 130]]];
export function colorAltura(h) {
  for (let i = 1; i < ESCALA_ALTURA.length; i++) {
    const [h1, c1] = ESCALA_ALTURA[i];
    if (h <= h1) {
      const [h0, c0] = ESCALA_ALTURA[i - 1];
      const t = (h - h0) / (h1 - h0);
      return [c0[0] + (c1[0] - c0[0]) * t, c0[1] + (c1[1] - c0[1]) * t, c0[2] + (c1[2] - c0[2]) * t];
    }
  }
  return ESCALA_ALTURA[ESCALA_ALTURA.length - 1][1];
}

export function bloquesBinarios(d, n = 6) {
  if (!d?.c?.length) return [];
  const [ox, oy] = d.origen;
  const k = d.escala;
  // 1) decodificar anillos (cerrados) y ubicar cada edificio en una grilla n×n
  const anillos = new Array(d.c.length);
  let xmin = Infinity; let xmax = -Infinity; let ymin = Infinity; let ymax = -Infinity;
  for (let i = 0; i < d.c.length; i++) {
    const plano = d.c[i];
    const m = plano.length / 2;
    const a = new Float64Array((m + 1) * 2);
    let x = 0;
    let y = 0;
    for (let j = 0; j < m; j++) {
      x += plano[2 * j];
      y += plano[2 * j + 1];
      a[2 * j] = ox + x * k;
      a[2 * j + 1] = oy + y * k;
    }
    a[2 * m] = a[0];
    a[2 * m + 1] = a[1];
    anillos[i] = a;
    xmin = Math.min(xmin, a[0]); xmax = Math.max(xmax, a[0]); ymin = Math.min(ymin, a[1]); ymax = Math.max(ymax, a[1]);
  }
  const grupos = new Map();
  for (let i = 0; i < anillos.length; i++) {
    const a = anillos[i];
    const gi = Math.min(n - 1, Math.floor(((a[0] - xmin) / (xmax - xmin || 1)) * n));
    const gj = Math.min(n - 1, Math.floor(((a[1] - ymin) / (ymax - ymin || 1)) * n));
    const clave = gi * n + gj;
    if (!grupos.has(clave)) grupos.set(clave, []);
    grupos.get(clave).push(i);
  }
  // 2) un bloque binario por celda
  const bloques = [];
  for (const [id, idx] of grupos) {
    let vertices = 0;
    for (const i of idx) vertices += anillos[i].length / 2;
    const pos = new Float64Array(vertices * 2);
    const alt = new Float32Array(vertices);
    const col = new Uint8Array(vertices * 4);
    const colAlt = new Uint8Array(vertices * 4);
    const inicios = new Uint32Array(idx.length);
    const alturas = new Float32Array(idx.length);
    const smp = new Array(idx.length);
    const bbox = [Infinity, Infinity, -Infinity, -Infinity];
    let v = 0;
    idx.forEach((i, p) => {
      const a = anillos[i];
      const h = d.h[i];
      const t = Math.min(1, h / 50);
      const r = BAJO[0] + (ALTO[0] - BAJO[0]) * t;
      const g = BAJO[1] + (ALTO[1] - BAJO[1]) * t;
      const b = BAJO[2] + (ALTO[2] - BAJO[2]) * t;
      const ca = colorAltura(h);
      inicios[p] = v;
      alturas[p] = h;
      smp[p] = d.s ? d.s[i] : '';
      for (let j = 0; j < a.length; j += 2) {
        pos[2 * v] = a[j];
        pos[2 * v + 1] = a[j + 1];
        alt[v] = h;
        col[4 * v] = r; col[4 * v + 1] = g; col[4 * v + 2] = b; col[4 * v + 3] = 255;
        colAlt[4 * v] = ca[0]; colAlt[4 * v + 1] = ca[1]; colAlt[4 * v + 2] = ca[2]; colAlt[4 * v + 3] = 255;
        if (a[j] < bbox[0]) bbox[0] = a[j];
        if (a[j + 1] < bbox[1]) bbox[1] = a[j + 1];
        if (a[j] > bbox[2]) bbox[2] = a[j];
        if (a[j + 1] > bbox[3]) bbox[3] = a[j + 1];
        v++;
      }
    });
    bloques.push({ id, bbox, n: idx.length, vertices, inicios, pos, alt, col, colAlt, alturas, smp });
  }
  return bloques;
}

/** Edificio bajo un punto en bloques binarios: devuelve { h, s } del más alto que lo contiene, o null. */
export function edificioEnBinario(lon, lat, bloques) {
  let mejor = null;
  for (const b of bloques || []) {
    if (lon < b.bbox[0] || lon > b.bbox[2] || lat < b.bbox[1] || lat > b.bbox[3]) continue;
    for (let p = 0; p < b.n; p++) {
      const ini = b.inicios[p];
      const fin = p + 1 < b.n ? b.inicios[p + 1] : b.vertices;
      let adentro = false;
      for (let i = ini, j = fin - 1; i < fin; j = i++) {
        const xi = b.pos[2 * i]; const yi = b.pos[2 * i + 1];
        const xj = b.pos[2 * j]; const yj = b.pos[2 * j + 1];
        if ((yi > lat) !== (yj > lat) && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) adentro = !adentro;
      }
      if (adentro && (!mejor || b.alturas[p] > mejor.h)) mejor = { h: b.alturas[p], s: b.smp[p] };
    }
  }
  return mejor;
}

/** Buffers de los bloques, para transferirlos del worker sin copiar. */
export function buffersDeBloques(bloques) {
  return (bloques || []).flatMap((b) => [b.pos.buffer, b.alt.buffer, b.col.buffer, b.colAlt.buffer, b.inicios.buffer, b.alturas.buffer]);
}

// ---------------------------------------------------------------- viajes en formato binario
// Miles de trayectorias como arreglos de arreglos tardan segundos en copiarse del worker a la página
// (y congelan la pantalla). Empaquetadas en arreglos planos se transfieren sin copiar.
const MODOS = ['peaton', 'auto', 'colectivo'];

export function empaquetarViajes(viajes) {
  const paquetes = {};
  for (const modo of MODOS) {
    const lista = viajes.filter((v) => v.modo === modo);
    let vertices = 0;
    for (const v of lista) vertices += v.camino.length;
    const inicios = new Uint32Array(lista.length);
    const pos = new Float64Array(vertices * 2);
    const t = new Float32Array(vertices);
    let k = 0;
    lista.forEach((v, i) => {
      inicios[i] = k;
      for (let j = 0; j < v.camino.length; j++) {
        pos[2 * k] = v.camino[j][0];
        pos[2 * k + 1] = v.camino[j][1];
        t[k] = v.tiempos[j];
        k++;
      }
    });
    paquetes[modo] = { n: lista.length, vertices, inicios, pos, t };
  }
  return paquetes;
}

/** Un subconjunto (1 de cada `paso`) para el modo liviano. */
export function submuestrear(p, paso) {
  if (paso <= 1 || !p.n) return p;
  const viajes = [];
  for (let i = 0; i < p.n; i += paso) {
    const ini = p.inicios[i];
    const fin = i + 1 < p.n ? p.inicios[i + 1] : p.vertices;
    const camino = [];
    const tiempos = [];
    for (let k = ini; k < fin; k++) { camino.push([p.pos[2 * k], p.pos[2 * k + 1]]); tiempos.push(p.t[k]); }
    viajes.push({ modo: 'x', camino, tiempos });
  }
  return empaquetarViajes(viajes.map((v) => ({ ...v, modo: 'peaton' }))).peaton;
}

export function buffersDeViajes(paquetes) {
  return Object.values(paquetes || {}).flatMap((p) => [p.inicios.buffer, p.pos.buffer, p.t.buffer]);
}

/** Posición y rumbo de los agentes visibles en el instante `t`, leyendo los paquetes binarios. */
export function agentesVisiblesBinario(paquetes, t, limites, activas = {}, topes = { peaton: 1600, auto: 600, colectivo: 160 }) {
  const [o, s, e, n] = limites;
  const salida = [];
  for (const modo of ['colectivo', 'auto', 'peaton']) {
    const clave = modo === 'peaton' ? 'peatones' : modo === 'auto' ? 'autos' : 'colectivos';
    const p = paquetes?.[modo];
    if (!p || activas[clave] === false) continue;
    let cuenta = 0;
    for (let i = 0; i < p.n; i++) {
      const ini = p.inicios[i];
      const fin = (i + 1 < p.n ? p.inicios[i + 1] : p.vertices) - 1;
      if (fin <= ini || t < p.t[ini] || t >= p.t[fin]) continue;
      let lo = ini;
      let hi = fin;
      while (hi - lo > 1) {
        const m = (lo + hi) >> 1;
        if (p.t[m] <= t) lo = m; else hi = m;
      }
      const f = p.t[hi] > p.t[lo] ? (t - p.t[lo]) / (p.t[hi] - p.t[lo]) : 0;
      const ax = p.pos[2 * lo]; const ay = p.pos[2 * lo + 1];
      const bx = p.pos[2 * hi]; const by = p.pos[2 * hi + 1];
      const lon = ax + (bx - ax) * f;
      const lat = ay + (by - ay) * f;
      if (lon < o || lon > e || lat < s || lat > n) continue;
      salida.push({ p: [lon, lat], rumbo: (Math.atan2(by - ay, (bx - ax) * Math.cos((lat * Math.PI) / 180)) * 180) / Math.PI, modo });
      if (++cuenta >= topes[modo]) break;
    }
  }
  return salida;
}

/** Posición y rumbo (grados, desde el este y en sentido antihorario) del viaje `i` en el instante `t`, o null. */
export function posicionViaje(p, i, t) {
  if (!p || i < 0 || i >= p.n) return null;
  const ini = p.inicios[i];
  const fin = (i + 1 < p.n ? p.inicios[i + 1] : p.vertices) - 1;
  if (fin <= ini || t < p.t[ini] || t >= p.t[fin]) return null;
  let lo = ini;
  let hi = fin;
  while (hi - lo > 1) {
    const m = (lo + hi) >> 1;
    if (p.t[m] <= t) lo = m; else hi = m;
  }
  const f = p.t[hi] > p.t[lo] ? (t - p.t[lo]) / (p.t[hi] - p.t[lo]) : 0;
  const ax = p.pos[2 * lo]; const ay = p.pos[2 * lo + 1];
  const bx = p.pos[2 * hi]; const by = p.pos[2 * hi + 1];
  const lat = ay + (by - ay) * f;
  return { p: [ax + (bx - ax) * f, lat], rumbo: (Math.atan2(by - ay, (bx - ax) * Math.cos((lat * Math.PI) / 180)) * 180) / Math.PI };
}
