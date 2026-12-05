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
