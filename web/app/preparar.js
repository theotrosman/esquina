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
