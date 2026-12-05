// Interfaz: vistas, capas, reloj de simulación, evaluación de esquinas y noticias.
/* global deck */

import { BASES, COLORES, LOD, capaBase, capasCiudad, capasPais } from './capas.js';
import { prepararEtiquetasCalles, agentesVisibles, agruparNoticias } from './preparar.js';

const { Deck, FlyToInterpolator, LightingEffect, AmbientLight, DirectionalLight } = deck;

// ---------- Comunicación con el worker ----------
const worker = new Worker(new URL('./trabajador.js', import.meta.url), { type: 'module' });
let siguienteId = 0;
const pendientes = new Map();
worker.onmessage = ({ data }) => {
  const p = pendientes.get(data.id);
  if (!p) return;
  pendientes.delete(data.id);
  if (data.ok) p.resolve(data.resultado);
  else p.reject(new Error(data.error));
};
const pedir = (tipo, args = {}) => new Promise((resolve, reject) => {
  const id = ++siguienteId;
  pendientes.set(id, { resolve, reject });
  worker.postMessage({ ...args, id, tipo });
});

// ---------- Estado ----------
const $ = (s) => document.querySelector(s);
const fmt = new Intl.NumberFormat('es-AR');
const fmt1 = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 1 });
const fmtFecha = new Intl.DateTimeFormat('es-AR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const VISTA_PAIS = { longitude: -64, latitude: -38, zoom: 3.6, pitch: 35, bearing: 0 };

const estado = {
  regiones: null,
  actualizado: null,
  vista: 'pais',
  base: 'satelite',
  pais: null,
  ciudad: null,
  extra: {},
  tiempo: 0,
  corriendo: true,
  vs: { ...VISTA_PAIS },
  filtroNoticias: null,
  activas: {
    pais: { rutas: true, vehiculos: true, poblacion: true, noticias: true, gravedad: false },
    ciudad: { edificios: true, peatones: true, autos: true, colectivos: true, lugares: true, noticias: true, calor: false, potencial: true, calles: true },
  },
};

const CAPAS_UI = {
  pais: [
    ['vehiculos', 'Vehículos en rutas nacionales', COLORES.auto, 'Tránsito medido por Vialidad Nacional (TMDA)'],
    ['rutas', 'Red vial nacional', COLORES.auto],
    ['poblacion', 'Población por departamento', COLORES.poblacion, 'Censo 2022, INDEC'],
    ['noticias', 'Noticias geolocalizadas', COLORES.noticia, 'Titulares de medios públicos, ubicados por nomenclador'],
    ['gravedad', 'Viajes entre ciudades (estimados)', COLORES.colectivo, 'Modelo de gravedad: no es una medición'],
  ],
  ciudad: [
    ['edificios', 'Edificios 3D', [120, 128, 140], 'Aparecen al acercarte'],
    ['peatones', 'Peatones', COLORES.peaton, 'En 3D al acercarte mucho'],
    ['autos', 'Autos', COLORES.auto],
    ['colectivos', 'Colectivos (recorridos reales)', COLORES.colectivo],
    ['lugares', 'Lugares de referencia', [242, 177, 52], 'Shoppings, parques, museos, emblemáticos'],
    ['noticias', 'Noticias de la zona', COLORES.noticia],
    ['potencial', 'Potencial por esquina', [242, 177, 52]],
    ['calor', 'Calor de flujo', [190, 240, 230]],
    ['calles', 'Calles y nombres', COLORES.calle],
  ],
};

// ---------- Mapa ----------
const luces = new LightingEffect({
  ambiente: new AmbientLight({ color: [255, 255, 255], intensity: 1.1 }),
  sol: new DirectionalLight({ color: [255, 244, 225], intensity: 1.6, direction: [-2, -3, -4] }),
  relleno: new DirectionalLight({ color: [170, 190, 255], intensity: 0.5, direction: [3, 2, -1] }),
});

const mapa = new Deck({
  parent: $('#mapa'),
  initialViewState: VISTA_PAIS,
  controller: { inertia: 250 },
  useDevicePixels: Math.min(window.devicePixelRatio || 1, 1.5),
  effects: [luces],
  getTooltip: tooltip,
  onClick: alClickear,
  onViewStateChange: ({ viewState }) => { estado.vs = viewState; },
});
window.esquina = { mapa, estado };

function tooltip({ object, layer }) {
  if (!object || !layer) return null;
  switch (layer.id) {
    case 'poblacion': return `${object.nombre} (${object.provincia})\n${fmt.format(object.poblacion)} habitantes · Censo 2022`;
    case 'rutas': return `Ruta nacional ${object.r}\nTMDA: ${fmt.format(object.v)} vehículos/día`;
    case 'gravedad': return `${object.on} ↔ ${object.dn}\nIntensidad relativa estimada: ${fmt1.format(object.relativo * 100)}`;
    case 'estaciones': return object.n;
    case 'lugares': return `${object.n}\n${object.tipo}`;
    case 'competencia': return object.n || 'Local existente (sin nombre en OSM)';
    case 'noticias': return `${object.n} · ${object.items.length} ${object.items.length === 1 ? 'noticia' : 'noticias'}\n${object.items.slice(0, 3).map((i) => '· ' + i.t).join('\n')}`;
    default: return null;
  }
}

function render() {
  const capas = [capaBase(estado.base)].filter(Boolean);
  if (estado.vista === 'pais' && estado.pais) {
    capas.push(...capasPais(estado.pais, estado.tiempo, estado.activas.pais, estado.vs.zoom));
  } else if (estado.ciudad) {
    // El viewport real (incluye transiciones y cambios programáticos de cámara).
    const vp = mapa.getViewports?.()[0];
    const vista = vp ? { zoom: vp.zoom } : estado.vs;
    // Agentes 3D: solo cerca y solo los que están dentro de la pantalla.
    if (vp && vp.zoom >= LOD.agentes3D) {
      estado.extra.agentes3D = agentesVisibles(estado.ciudad.porModo, estado.tiempo, vp.getBounds(), estado.activas.ciudad);
      estado.extra.cuadro = (estado.extra.cuadro || 0) + 1;
    } else {
      estado.extra.agentes3D = null;
    }
    capas.push(...capasCiudad(estado.ciudad, estado.tiempo, estado.activas.ciudad, estado.extra, vista));
  }
  mapa.setProps({ layers: capas });
}

// ---------- Reloj ----------
let ultimo = performance.now();
function cuadro(ahora) {
  const dt = Math.min(0.1, (ahora - ultimo) / 1000);
  ultimo = ahora;
  if (estado.corriendo) {
    const vel = Number($('#velocidad').value);
    const esPais = estado.vista === 'pais';
    const ventana = esPais ? 300 : estado.ciudad?.cfg.simulacion.ventana_s || 900;
    estado.tiempo = (estado.tiempo + dt * vel * (esPais ? 12 : 8)) % ventana;
    const s = Math.floor(estado.tiempo);
    $('#hora').textContent = esPais ? 'día promedio' : `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
  }
  render();
  requestAnimationFrame(cuadro);
}

$('#play').addEventListener('click', () => {
  estado.corriendo = !estado.corriendo;
  $('#play').textContent = estado.corriendo ? '❚❚' : '▶';
  $('#play').setAttribute('aria-label', estado.corriendo ? 'Pausar' : 'Reproducir');
});

// ---------- UI ----------
function cargando(texto) {
  $('#cargando').hidden = !texto;
  $('#cargando span').textContent = texto || '';
}

function volar(vista) {
  mapa.setProps({ initialViewState: { ...vista, transitionDuration: 1800, transitionInterpolator: new FlyToInterpolator() } });
}

function pintarVistas() {
  const nav = $('#vistas');
  nav.innerHTML = '';
  const opciones = [{ id: 'pais', nombre: estado.regiones.pais.nombre }]
    .concat(estado.regiones.ciudades.map((c) => ({ id: c.id, nombre: `${c.nombre} · ${c.zona.nombre}` })));
  for (const o of opciones) {
    const b = document.createElement('button');
    b.textContent = o.nombre;
    b.setAttribute('aria-pressed', String(estado.vista === o.id));
    b.addEventListener('click', () => cambiarVista(o.id));
    nav.appendChild(b);
  }
}

function pintarCapas() {
  const tipo = estado.vista === 'pais' ? 'pais' : 'ciudad';
  const cont = $('#lista-capas');
  cont.innerHTML = '';
  for (const [id, nombre, color, nota] of CAPAS_UI[tipo]) {
    const l = document.createElement('label');
    l.className = 'capa';
    l.title = nota || '';
    l.innerHTML = `<input type="checkbox" ${estado.activas[tipo][id] ? 'checked' : ''}/><i class="muestra" style="background: rgb(${color.join(',')})"></i>${nombre}`;
    l.querySelector('input').addEventListener('change', (e) => { estado.activas[tipo][id] = e.target.checked; });
    cont.appendChild(l);
  }
  const l = document.createElement('label');
  l.className = 'capa';
  l.innerHTML = `<input type="checkbox" ${estado.base === 'satelite' ? 'checked' : ''}/>Imagen satelital de fondo`;
  l.querySelector('input').addEventListener('change', (e) => { estado.base = e.target.checked ? 'satelite' : 'oscuro'; pintarAtribucion(); });
  cont.appendChild(l);
  const c = document.createElement('label');
  c.className = 'capa';
  c.innerHTML = '<input type="checkbox"/>Vista cenital (desde arriba)';
  c.querySelector('input').addEventListener('change', (e) => {
    mapa.setProps({ initialViewState: { ...estado.vs, pitch: e.target.checked ? 0 : 50, transitionDuration: 600 } });
  });
  cont.appendChild(c);
  $('#leyenda').innerHTML = tipo === 'pais'
    ? `<span><i class="muestra" style="background: rgb(${COLORES.auto.join(',')})"></i>vehículos (TMDA)</span><span><i class="muestra" style="background:#fff"></i>noticias</span>`
    : ['peaton', 'auto', 'colectivo'].map((m) => `<span><i class="muestra" style="background: rgb(${COLORES[m].join(',')})"></i>${{ peaton: 'peatones', auto: 'autos', colectivo: 'colectivos' }[m]}</span>`).join('');
}

function pintarAtribucion() {
  const fuentes = estado.vista === 'pais'
    ? 'INDEC Censo 2022 · Vialidad Nacional TMDA · SUBE · Georef · titulares de medios (enlaces a la fuente)'
    : 'Datos: © colaboradores de OpenStreetMap (ODbL) · GCBA Tejido Urbano · INDEC Censo 2022 · Open-Meteo';
  $('#atribucion').innerHTML = [BASES[estado.base].atribucion, fuentes].filter(Boolean).join(' · ');
}

function cifras(pares, nota) {
  return `<dl class="cifras">${pares.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('')}</dl>${nota ? `<p class="nota">${nota}</p>` : ''}`;
}

function haceCuanto(iso) {
  if (!iso) return '—';
  const min = Math.round((Date.now() - Date.parse(iso.replace('Z', ':00Z'))) / 60000);
  if (min < 60) return `hace ${min} min`;
  if (min < 48 * 60) return `hace ${Math.round(min / 60)} h`;
  return `hace ${Math.round(min / 1440)} días`;
}

function pintarEstado() {
  const el = $('#estado');
  const act = estado.actualizado || {};
  if (estado.vista === 'pais') {
    const d = estado.pais;
    const sube = d.sube?.provincias.reduce((s, p) => s + Object.values(p.usos_diarios).reduce((a, b) => a + b, 0), 0);
    el.innerHTML = '<h2>Argentina</h2>' + cifras([
      ['Población censada', fmt.format(d.deps.total)],
      ['Departamentos', fmt.format(d.deps.departamentos.length)],
      ['Tramos con conteo', fmt.format(d.tramos.length)],
      ['Viajes SUBE por día', sube ? fmt.format(sube) : '—'],
    ], `Cada partícula representa vehículos reales contados por Vialidad (TMDA 2017). Población en viviendas particulares, Censo 2022. SUBE: promedio diario ${d.sube?.anio ?? ''}${d.sube?.hasta ? ' hasta el ' + d.sube.hasta : ''}. Noticias actualizadas ${haceCuanto(act.noticias)}.`);
  } else {
    const c = estado.ciudad;
    const r = c.resumen;
    const cl = c.clima;
    el.innerHTML = `<h2>${c.cfg.nombre} · ${c.cfg.zona.nombre}</h2>` + cifras([
      ['Peatones simulados', fmt.format(r.peatones)],
      ['Autos simulados', fmt.format(r.autos)],
      ['Edificios', fmt.format(c.edificios?.length || 0)],
      ['Comercios (OSM)', fmt.format(c.comercios.length)],
    ], [
      cl ? `Ahora: ${cl.descripcion}, ${fmt1.format(cl.temperatura)} °C${r.factorClima < 1 ? ' (con lluvia sale menos gente: peatones × ' + r.factorClima + ')' : ''}.` : '',
      c.contexto?.poblacion ? `${c.contexto.departamento}: ${fmt.format(c.contexto.poblacion)} habitantes (Censo 2022).` : '',
      `${fmt.format(r.lineas)} recorridos de colectivo. Simulación de ${c.cfg.simulacion.ventana_s / 60} min calculada en ${fmt.format(r.ms)} ms en tu navegador.`,
    ].filter(Boolean).join(' '));
  }
  pintarNoticias();
}

// ---------- Noticias ----------
function sparkline(serie) {
  if (!serie?.length) return '';
  const max = Math.max(...serie.map((d) => d.total || 0), 1);
  const w = 300;
  const h = 34;
  const paso = w / serie.length;
  const barras = serie.map((d, i) => {
    const alto = Math.max(1, ((d.total || 0) / max) * (h - 4));
    return `<rect x="${(i * paso + 1).toFixed(1)}" y="${(h - alto).toFixed(1)}" width="${Math.max(1, paso - 2).toFixed(1)}" height="${alto.toFixed(1)}"><title>${d.dia}: ${d.total} notas</title></rect>`;
  }).join('');
  return `<svg class="pulso" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" role="img" aria-label="Notas por día">${barras}</svg>`;
}

function pintarNoticias() {
  const el = $('#noticias');
  const n = estado.vista === 'pais' ? estado.pais?.noticias : estado.ciudad?.noticias;
  if (!n) { el.hidden = true; return; }
  el.hidden = false;
  let items = estado.vista === 'pais' ? (n.items.length ? n.items : n.ultimas) : n.items;
  let titulo = estado.vista === 'pais' ? 'Pulso de noticias' : 'Noticias de la zona';
  if (estado.filtroNoticias) {
    items = estado.filtroNoticias.items;
    titulo = `Noticias · ${estado.filtroNoticias.n}`;
  }
  const terminos = (n.terminos || []).slice(0, 8);
  el.innerHTML = `
    <h2>${esc(titulo)} ${estado.filtroNoticias ? '<button class="limpiar" id="limpiar-filtro">ver todas</button>' : ''}</h2>
    ${estado.filtroNoticias ? '' : sparkline(n.serie)}
    ${!estado.filtroNoticias && terminos.length ? `<p class="nota">Términos del día (log-odds frente a los 30 días previos):</p><div class="chips">${terminos.map((t) => `<span title="z = ${t.z}">${esc(t.t)}</span>`).join('')}</div>` : ''}
    <ul class="noticias">${items.slice(0, 8).map((i) => `
      <li>
        <a href="${esc(i.u)}" target="_blank" rel="noopener">${esc(i.t)}</a>
        <span class="meta">${esc(i.f)} · ${fmtFecha.format(new Date(i.fecha.replace('Z', ':00Z')))}${i.cat?.length ? ' · ' + i.cat.map(esc).join(', ') : ''}${i.lugares?.length ? ' · 📍 ' + esc(i.lugares.map((l) => l.n).join(', ')) : ''}</span>
      </li>`).join('')}</ul>
    <p class="nota">Actualizado ${haceCuanto(n.actualizado)} · ${fmt.format(n.notas_24h || 0)} notas en 24 h. Se guardan solo titulares y enlaces; la clasificación es por léxico, sin IA.</p>`;
  $('#limpiar-filtro')?.addEventListener('click', () => { estado.filtroNoticias = null; pintarNoticias(); });
}

// ---------- Vistas ----------
async function cambiarVista(id) {
  estado.vista = id;
  estado.tiempo = 0;
  estado.extra = {};
  estado.filtroNoticias = null;
  pintarVistas();
  if (id === 'pais') {
    $('#analisis').hidden = true;
    estado.base = 'satelite';
    volar(VISTA_PAIS);
  } else {
    const cfg = estado.regiones.ciudades.find((c) => c.id === id);
    const [o, s, e, n] = cfg.zona.bbox;
    estado.base = 'oscuro';
    volar({ longitude: (o + e) / 2, latitude: (s + n) / 2, zoom: cfg.vista?.zoom ?? 15, pitch: cfg.vista?.pitch ?? 50, bearing: -20 });
    if (!estado.ciudad || estado.ciudad.cfg.id !== id) {
      cargando('Simulando peatones, autos y colectivos…');
      const datos = await pedir('ciudad', { ciudad: id });
      datos.porModo = { peaton: [], auto: [], colectivo: [] };
      for (const v of datos.viajes) datos.porModo[v.modo].push(v);
      datos.estacionesConNombre = datos.estaciones.filter((x) => x.n);
      datos.etiquetasCalles = prepararEtiquetasCalles(datos.calles);
      datos.lugaresTodos = datos.lugares || [];
      datos.lugaresImportantes = datos.lugaresTodos.filter((l) => l.imp >= 3);
      datos.noticiasPuntos = agruparNoticias(datos.noticias?.items || [], 'ciudad');
      estado.ciudad = datos;
      cargando(null);
    }
    pintarRubros();
    $('#analisis').hidden = false;
  }
  pintarCapas();
  pintarEstado();
  pintarAtribucion();
}

function pintarRubros() {
  const sel = $('#rubro');
  sel.innerHTML = estado.ciudad.cfg.rubros.map((r) => `<option value="${r.id}">${r.nombre}</option>`).join('');
  sel.onchange = () => elegirRubro(sel.value);
  elegirRubro(sel.value);
}

async function elegirRubro(id) {
  cargando('Calculando potencial de cada esquina…');
  const r = await pedir('rubro', { rubro: id });
  estado.extra = { rubro: id, candidatos: r.candidatos, competidores: r.competidores };
  cargando(null);
  $('#resultado').innerHTML = `<p class="nota">${fmt.format(r.competidores.length)} locales de este rubro en la zona (OpenStreetMap) · ${fmt.format(r.candidatos.length)} esquinas comparadas.</p>`;
  if (estado.ultimoClick) evaluar(...estado.ultimoClick);
}

async function evaluar(lon, lat) {
  estado.ultimoClick = [lon, lat];
  const cfg = estado.ciudad.cfg;
  const rubro = cfg.rubros.find((r) => r.id === estado.extra.rubro);
  const r = await pedir('evaluar', { lon, lat });
  estado.extra.seleccion = { p: [lon, lat], radio: cfg.huff.radio_exposicion_m };
  const modo = rubro.modo === 'peaton' ? 'peatones' : 'autos';
  const cerca = r.competidores.slice(0, 4);
  $('#resultado').innerHTML = `
    <div class="indice"><strong>${Math.round(r.indice)}</strong><span>/ 100 · ${rubro.nombre}</span></div>
    <div class="barra"><i style="width:${r.indice}%"></i></div>
    ${cifras([
      [`${modo[0].toUpperCase() + modo.slice(1)} frente a la esquina`, fmt.format(r.exposicion)],
      ['Demanda capturada (Huff)', fmt1.format(r.cuota * 100) + ' %'],
      ['Competidores a < 400 m', fmt.format(r.competidores.length)],
      ['Más cercano', cerca[0] ? fmt.format(Math.round(cerca[0].distancia)) + ' m' : '—'],
    ], `Mejor que el ${Math.round(r.indice)} % de las esquinas de la zona para este rubro. La demanda es el flujo simulado de ${modo}; la competencia son los locales reales.`)}
    <h2 style="margin-top:14px">Mejores esquinas de la zona</h2>
    <ul class="lista">${r.mejores.map((m, i) => `<li><button data-i="${i}">Esquina ${i + 1}</button><span>${Math.round(m.indice)}</span></li>`).join('')}</ul>`;
  $('#resultado').querySelectorAll('button[data-i]').forEach((b) => b.addEventListener('click', () => {
    const m = r.mejores[Number(b.dataset.i)];
    evaluar(m.lon, m.lat);
    volar({ ...estado.vs, longitude: m.lon, latitude: m.lat, zoom: Math.max(16.5, estado.vs.zoom || 16.5) });
  }));
}

function alClickear(info) {
  if (info.layer?.id === 'noticias' && info.object) {
    estado.filtroNoticias = info.object;
    pintarNoticias();
    $('#noticias').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    return;
  }
  if (estado.vista === 'pais' || !info.coordinate || !estado.extra.rubro) return;
  evaluar(info.coordinate[0], info.coordinate[1]);
}

// ---------- Fuentes ----------
$('#ver-fuentes').addEventListener('click', (e) => {
  e.preventDefault();
  const f = estado.regiones.pais.fuentes;
  const act = estado.actualizado || {};
  $('#fuentes-cuerpo').innerHTML = `
    <h3>Fuentes</h3>
    <ul>${Object.values(f).map((x) => `<li>${esc(x.nombre)}${x.licencia ? ` · ${esc(x.licencia)}` : ''}${x.portal ? ` · <a href="${esc(x.portal)}" target="_blank" rel="noopener">portal</a>` : ''}</li>`).join('')}
    <li>OpenStreetMap: calles, recorridos de colectivo, estaciones, comercios y lugares · ODbL</li>
    <li>GCBA Tejido Urbano: altura de cada construcción (fotogrametría)</li>
    <li>Open-Meteo: clima actual</li>
    <li>Noticias: feeds RSS públicos de medios (solo titular y enlace)</li></ul>
    <h3>Actualización automática</h3>
    <p>Un workflow de GitHub Actions corre el pipeline y commitea los datos nuevos al repositorio: noticias y clima cada 3 horas (última: ${haceCuanto(act.noticias)}), SUBE todos los días (${haceCuanto(act.sube)}), OpenStreetMap todas las semanas (${haceCuanto(act.ciudades)}).</p>
    <h3>Método</h3>
    <p><strong>País.</strong> Las partículas salen del Tránsito Medio Diario Anual medido por Vialidad Nacional, repartidas según TMDA × largo de cada tramo. Las columnas son la población del Censo 2022 por departamento. Los arcos son un modelo de gravedad: una estimación, no una medición.</p>
    <p><strong>Ciudad.</strong> Cada peatón sale de su casa o de una estación de subte o tren y camina hasta un comercio real por el camino más corto. Los autos cruzan la zona por la ruta más rápida. Los colectivos siguen los recorridos de OSM.</p>
    <p><strong>Noticias.</strong> Se deduplican por similitud de titulares (Jaccard), se clasifican con léxicos y se ubican con un nomenclador armado con las calles, los lugares y las estaciones reales. "Calle A y Calle B" se ubica en la esquina exacta. Los términos del día salen de log-odds con prior de Dirichlet.</p>
    <p><strong>Potencial.</strong> Modelo de Huff con el flujo simulado como demanda y los locales reales del rubro como competencia. El índice ubica una esquina frente a todas las de la zona. No es un pronóstico de ventas.</p>`;
  $('#fuentes').showModal();
});

// ---------- Inicio ----------
(async function iniciar() {
  try {
    cargando('Cargando datos de Argentina…');
    [estado.regiones, estado.actualizado] = await Promise.all([
      fetch('data/regiones.json').then((r) => r.json()),
      fetch('data/estado.json').then((r) => (r.ok ? r.json() : {})).catch(() => ({})),
    ]);
    estado.pais = await pedir('pais');
    estado.pais.noticiasPuntos = agruparNoticias(estado.pais.noticias?.items || [], 'pais');
    cargando(null);
    pintarVistas();
    pintarCapas();
    pintarEstado();
    pintarAtribucion();
    const inicial = new URLSearchParams(location.search).get('vista');
    if (inicial && inicial !== 'pais') cambiarVista(inicial);
    requestAnimationFrame(cuadro);
  } catch (e) {
    cargando('Error: ' + e.message);
    console.error(e);
  }
}());
