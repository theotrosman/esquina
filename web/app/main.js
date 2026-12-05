// Interfaz: vistas, capas, reloj de simulación y evaluación de esquinas.
/* global deck */

import { BASES, COLORES, capaBase, capasCiudad, capasPais } from './capas.js';

const { Deck, FlyToInterpolator } = deck;

// ---------- Comunicación con el worker ----------
const worker = new Worker(new URL('./trabajador.js', import.meta.url), { type: 'module' });
let siguienteId = 0;
const pendientes = new Map();
worker.onmessage = ({ data }) => {
  const p = pendientes.get(data.id);
  if (!p) return console.warn('Respuesta del worker sin pedido', data);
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

const estado = {
  regiones: null,
  vista: 'pais', // 'pais' | id de ciudad
  base: 'satelite',
  pais: null,
  ciudad: null,
  extra: {},
  tiempo: 0,
  corriendo: true,
  activas: {
    pais: { rutas: true, vehiculos: true, poblacion: true, gravedad: false },
    ciudad: { calles: true, calor: false, potencial: true, peatones: true, autos: true, colectivos: true },
  },
};

const CAPAS_UI = {
  pais: [
    ['vehiculos', 'Vehículos en rutas nacionales', COLORES.auto, 'Tránsito medido por Vialidad Nacional (TMDA)'],
    ['rutas', 'Red vial nacional', COLORES.auto],
    ['poblacion', 'Población por departamento', COLORES.poblacion, 'Censo 2022, INDEC'],
    ['gravedad', 'Viajes entre ciudades (estimados)', COLORES.colectivo, 'Modelo de gravedad: no es una medición'],
  ],
  ciudad: [
    ['peatones', 'Peatones', COLORES.peaton],
    ['autos', 'Autos', COLORES.auto],
    ['colectivos', 'Colectivos (recorridos reales)', COLORES.colectivo],
    ['calor', 'Calor de flujo', [190, 240, 230]],
    ['potencial', 'Potencial por esquina', [242, 177, 52]],
    ['calles', 'Calles', COLORES.calle],
  ],
};

// ---------- Mapa ----------
const mapa = new Deck({
  parent: $('#mapa'),
  initialViewState: { longitude: -64, latitude: -38, zoom: 3.6, pitch: 35, bearing: 0 },
  controller: true,
  getTooltip: tooltip,
  onClick: alClickear,
  onViewStateChange: ({ viewState }) => { estado.vs = viewState; },
});

function tooltip({ object, layer }) {
  if (!object || !layer) return null;
  switch (layer.id) {
    case 'poblacion': return `${object.nombre} (${object.provincia})\n${fmt.format(object.poblacion)} habitantes · Censo 2022`;
    case 'rutas': return `Ruta nacional ${object.r}\nTMDA: ${fmt.format(object.v)} vehículos/día`;
    case 'gravedad': return `${object.on} ↔ ${object.dn}\nIntensidad relativa estimada: ${fmt1.format(object.relativo * 100)}`;
    case 'estaciones': return object.n;
    case 'competencia': return object.n || 'Local existente (sin nombre en OSM)';
    default: return null;
  }
}

function render() {
  const capas = [capaBase(estado.base)].filter(Boolean);
  if (estado.vista === 'pais' && estado.pais) capas.push(...capasPais(estado.pais, estado.tiempo, estado.activas.pais));
  if (estado.vista !== 'pais' && estado.ciudad) capas.push(...capasCiudad(estado.ciudad, estado.tiempo, estado.activas.ciudad, estado.extra));
  mapa.setProps({ layers: capas });
}

// Acceso para depurar desde la consola del navegador.
window.esquina = { mapa, estado };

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
    $('#hora').textContent = esPais
      ? 'día promedio'
      : `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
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
  mapa.setProps({
    initialViewState: { ...vista, transitionDuration: 1800, transitionInterpolator: new FlyToInterpolator() },
  });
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
    const vs = estado.vs || mapa.props.initialViewState;
    mapa.setProps({ initialViewState: { ...vs, pitch: e.target.checked ? 0 : 45, transitionDuration: 600 } });
  });
  cont.appendChild(c);
  $('#leyenda').innerHTML = tipo === 'pais'
    ? `<span><i class="muestra" style="background: rgb(${COLORES.auto.join(',')})"></i>vehículos (TMDA)</span>`
    : ['peaton', 'auto', 'colectivo'].map((m) => `<span><i class="muestra" style="background: rgb(${COLORES[m].join(',')})"></i>${{ peaton: 'peatones', auto: 'autos', colectivo: 'colectivos' }[m]}</span>`).join('');
}

function pintarAtribucion() {
  const fuentes = estado.vista === 'pais'
    ? 'INDEC Censo 2022 · Vialidad Nacional TMDA · Georef'
    : 'Datos: © colaboradores de OpenStreetMap (ODbL) · INDEC Censo 2022';
  $('#atribucion').innerHTML = [BASES[estado.base].atribucion, fuentes].filter(Boolean).join(' · ');
}

function cifras(pares, nota) {
  return `<dl class="cifras">${pares.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('')}</dl>${nota ? `<p class="nota">${nota}</p>` : ''}`;
}

function pintarEstado() {
  const el = $('#estado');
  if (estado.vista === 'pais') {
    const d = estado.pais;
    const sube = d.sube?.provincias.reduce((s, p) => s + Object.values(p.usos_diarios).reduce((a, b) => a + b, 0), 0);
    el.innerHTML = '<h2>Argentina</h2>' + cifras([
      ['Población censada', fmt.format(d.deps.total)],
      ['Departamentos', fmt.format(d.deps.departamentos.length)],
      ['Tramos con conteo', fmt.format(d.tramos.length)],
      ['Viajes SUBE por día', sube ? fmt.format(sube) : '—'],
    ], `Cada partícula representa vehículos reales contados por Vialidad (TMDA 2017). Población en viviendas particulares, Censo 2022. SUBE: promedio diario ${d.sube?.anio ?? ''}.`);
  } else {
    const c = estado.ciudad;
    const r = c.resumen;
    el.innerHTML = `<h2>${c.cfg.nombre} · ${c.cfg.zona.nombre}</h2>` + cifras([
      ['Peatones simulados', fmt.format(r.peatones)],
      ['Autos simulados', fmt.format(r.autos)],
      ['Líneas de colectivo', fmt.format(r.lineas)],
      ['Comercios (OSM)', fmt.format(c.comercios.length)],
    ], c.contexto?.poblacion
      ? `${c.contexto.departamento}: ${fmt.format(c.contexto.poblacion)} habitantes en ${c.contexto.radios} radios censales (Censo 2022). Simulación de ${c.cfg.simulacion.ventana_s / 60} minutos, calculada en ${fmt.format(r.ms)} ms en tu navegador.`
      : '');
  }
}

async function cambiarVista(id) {
  estado.vista = id;
  estado.tiempo = 0;
  estado.extra = {};
  pintarVistas();
  if (id === 'pais') {
    $('#analisis').hidden = true;
    estado.base = 'satelite';
    volar({ longitude: -64, latitude: -38, zoom: 3.6, pitch: 35, bearing: 0 });
  } else {
    const cfg = estado.regiones.ciudades.find((c) => c.id === id);
    const [o, s, e, n] = cfg.zona.bbox;
    estado.base = 'oscuro';
    volar({ longitude: (o + e) / 2, latitude: (s + n) / 2, zoom: cfg.vista?.zoom ?? 15, pitch: cfg.vista?.pitch ?? 45, bearing: -20 });
    if (!estado.ciudad || estado.ciudad.cfg.id !== id) {
      cargando('Simulando peatones, autos y colectivos…');
      const datos = await pedir('ciudad', { ciudad: id });
      datos.porModo = { peaton: [], auto: [], colectivo: [] };
      for (const v of datos.viajes) datos.porModo[v.modo].push(v);
      datos.estacionesConNombre = datos.estaciones.filter((x) => x.n);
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
    const vs = estado.vs || {};
    volar({ ...vs, longitude: m.lon, latitude: m.lat, zoom: Math.max(16, vs.zoom || 16) });
  }));
}

function alClickear(info) {
  if (estado.vista === 'pais' || !info.coordinate || !estado.extra.rubro) return;
  evaluar(info.coordinate[0], info.coordinate[1]);
}

// ---------- Fuentes ----------
$('#ver-fuentes').addEventListener('click', (e) => {
  e.preventDefault();
  const f = estado.regiones.pais.fuentes;
  $('#fuentes-cuerpo').innerHTML = `
    <h3>Fuentes</h3>
    <ul>${Object.values(f).map((x) => `<li>${x.nombre}${x.licencia ? ` · ${x.licencia}` : ''}${x.portal ? ` · <a href="${x.portal}" target="_blank" rel="noopener">portal</a>` : ''}</li>`).join('')}
    <li>OpenStreetMap: calles, recorridos de colectivo, estaciones y comercios · ODbL</li></ul>
    <h3>Método</h3>
    <p><strong>País.</strong> Las partículas sobre rutas nacionales salen del Tránsito Medio Diario Anual medido por Vialidad Nacional, repartidas según TMDA × largo de cada tramo. Las columnas son la población del Censo 2022 por departamento. Los arcos entre ciudades son un modelo de gravedad (P<sub>i</sub>·P<sub>j</sub>/d<sup>β</sup>): son una estimación y no una medición.</p>
    <p><strong>Ciudad.</strong> Cada peatón sale de su casa (calles residenciales) o de una estación de subte o tren y camina hasta un comercio real por el camino más corto. Los autos cruzan la zona por la ruta más rápida, con las avenidas como vías más rápidas. Los colectivos siguen los recorridos de OSM. De ahí sale el flujo en cada esquina.</p>
    <p><strong>Potencial.</strong> Modelo de Huff: P<sub>ij</sub> = A<sub>j</sub><sup>α</sup>/d<sub>ij</sub><sup>β</sup> ÷ Σ<sub>k</sub> A<sub>k</sub><sup>α</sup>/d<sub>ik</sub><sup>β</sup>. La demanda es el flujo simulado y la competencia son los locales reales del rubro. El índice ubica una esquina frente a todas las de la zona (0 a 100). No es un pronóstico de ventas.</p>
    <p>Todo el código y los parámetros están en el repositorio: <code>config/</code> y <code>docs/modelo.md</code>.</p>`;
  $('#fuentes').showModal();
});

// ---------- Inicio ----------
(async function iniciar() {
  try {
    cargando('Cargando datos de Argentina…');
    estado.regiones = await fetch('data/regiones.json').then((r) => r.json());
    estado.pais = await pedir('pais');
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
