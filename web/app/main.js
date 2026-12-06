// Interfaz: vistas, capas, reloj de simulación, evaluación de esquinas y noticias.
/* global deck */

import {
  BASES, COLORES, LOD, capaBase, capaBaseVectorial, capaFronteras, capaPisoContinuo, capaTierra, capasCiudad, capasLejos, capasPais, iniciarCuadro,
} from './capas.js';
import {
  prepararEtiquetasCalles, agentesVisiblesBinario, agruparNoticias, edificioEnBinario, indiceBusqueda, buscar, submuestrear, posicionViaje,
} from './preparar.js';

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

const VISTA_PAIS = { longitude: -63, latitude: -38, zoom: 3.7, pitch: 0, bearing: 0 };

// Ajustes del usuario: se guardan en el navegador y NO cambian al moverse entre barrios.
const AJUSTES_DEFECTO = { tema: 'auto', fondo: 'maqueta', calidad: 'auto', cenital: false };
function leerAjustes() {
  try { return { ...AJUSTES_DEFECTO, ...JSON.parse(localStorage.getItem('esquina.ajustes') || '{}') }; } catch (_) { return { ...AJUSTES_DEFECTO }; }
}
function guardarAjustes() {
  try { localStorage.setItem('esquina.ajustes', JSON.stringify(estado.ajustes)); } catch (_) { /* sin almacenamiento */ }
}

const estado = {
  ajustes: leerAjustes(),
  modo: 'explorar',   // explorar | flujo | comercial | paseo | seguir
  franja: 'manana',   // manana | mediodia | tarde | noche
  seguido: null,      // { modo, i } del agente que sigue la cámara
  mundo: null,
  regiones: null,
  actualizado: null,
  vista: 'pais',
  pais: null,
  ciudad: null,
  extra: {},
  tiempo: 0,
  corriendo: true,
  vs: { ...VISTA_PAIS },
  filtroNoticias: null,
  barrios: [],
  liviano: false,
  velocidad: 15, // segundos simulados por segundo real
  activas: {
    pais: { rutas: true, vehiculos: true, poblacion: true, noticias: true, gravedad: false },
    ciudad: { edificios: true, arboles: true, peatones: true, autos: true, colectivos: true, lugares: true, noticias: true, calor: false, potencial: true, calles: true },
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
    ['edificios', 'Edificios 3D', [246, 241, 231], 'Aparecen al acercarte'],
    ['arboles', 'Árboles (censo de arbolado)', [104, 170, 88], 'Aparecen al acercarte'],
    ['peatones', 'Peatones', COLORES.peaton, 'En 3D al acercarte mucho'],
    ['autos', 'Autos', COLORES.auto],
    ['colectivos', 'Colectivos (recorridos reales)', COLORES.colectivo],
    ['lugares', 'Lugares de referencia', [242, 177, 52], 'Shoppings, parques, museos, emblemáticos'],
    ['noticias', 'Noticias de la zona', COLORES.noticia],
    ['potencial', 'Potencial por esquina (en Analizar)', [242, 177, 52]],
    ['calor', 'Calor de flujo', [190, 240, 230]],
    ['calles', 'Calles y nombres', COLORES.calle],
  ],
};

// ---------- Mapa ----------
const lucesNoche = new LightingEffect({
  ambiente: new AmbientLight({ color: [140, 160, 210], intensity: 0.55 }),
  luna: new DirectionalLight({ color: [170, 190, 255], intensity: 0.6, direction: [-2, -3, -4] }),
  farolas: new DirectionalLight({ color: [255, 190, 120], intensity: 0.45, direction: [2, 1, -1] }),
});
const luces = new LightingEffect({
  ambiente: new AmbientLight({ color: [255, 255, 255], intensity: 1.1 }),
  sol: new DirectionalLight({ color: [255, 244, 225], intensity: 1.6, direction: [-2, -3, -4] }),
  relleno: new DirectionalLight({ color: [170, 190, 255], intensity: 0.5, direction: [3, 2, -1] }),
});

const mapa = new Deck({
  parent: $('#mapa'),
  initialViewState: VISTA_PAIS,
  controller: { inertia: 250 },
  useDevicePixels: Math.min(window.devicePixelRatio || 1, 1.25),
  effects: [luces],
  getTooltip: tooltip,
  onClick: alClickear,
  // El cambio automático de barrio responde solo a lo que hace el usuario, no a los vuelos programados
  // (si no, el botón "Argentina" te volvía a meter en el barrio mientras la cámara se alejaba).
  onViewStateChange: ({ viewState, interactionState }) => {
    estado.vs = viewState;
    // Si el usuario agarra la cámara en Paseo o Seguir, vuelve a Explorar.
    if ((estado.modo === 'paseo' || estado.modo === 'seguir') && (interactionState?.isDragging || interactionState?.isZooming || interactionState?.isRotating)) cambiarModo('explorar');
    if (!interactionState?.inTransition) vigilarZona();
  },
});
window.esquina = { mapa, estado };

function tooltip({ object, layer }) {
  if (!object || !layer) return null;
  switch (layer.id.split(':').pop()) {
    case 'recorridos': return `Línea ${object.ref}${object.n ? '\n' + object.n : ''}`;
    case 'ciencia-esquinas': return tooltipCiencia(object);
    case 'locales-rubro': return `${object.n || 'Local'}${object.r?.length ? '\n' + object.r.join(', ') : ''}`;
    case 'poblacion': return `${object.nombre} (${object.provincia})\n${fmt.format(object.poblacion)} habitantes · Censo 2022`;
    case 'rutas': return `Ruta nacional ${object.r}\nTMDA: ${fmt.format(object.v)} vehículos/día`;
    case 'gravedad': return `${object.on} ↔ ${object.dn}\nIntensidad relativa estimada: ${fmt1.format(object.relativo * 100)}`;
    case 'estaciones': return object.n;
    case 'lugares': return `${object.n}\n${object.tipo}`;
    case 'competencia': return object.n || 'Local existente (sin nombre en OSM)';
    case 'comercios': return `${object.n || 'Local'}${object.src === 'habilitacion' ? ' · habilitación GCBA' : ''}`;
    case 'barrios-nombres': return `${object.nombre}\nClic para ir`;
    case 'noticias': return `${object.n} · ${object.items.length} ${object.items.length === 1 ? 'noticia' : 'noticias'}\n${object.items.slice(0, 3).map((i) => '· ' + i.t).join('\n')}`;
    default: return null;
  }
}

function tooltipCiencia(p) {
  const r = estado.ciencia;
  const i = r.puntos.indexOf(p);
  if (i < 0) return null;
  return `${r.nombres[r.asignacion[i]]}\n` + r.columnas.slice(0, 8).map((c, j) => `${c.nombre}: ${fmt1.format(r.filas[i][j])}`).join('\n');
}

function render() {
  iniciarCuadro();
  const capas = [];
  // Fondo: tierra de Sudamérica sobre el océano (CSS animado) o imagen satelital; nunca huecos negros.
  if (estado.ajustes.fondo === 'satelite') capas.push(capaBase('satelite'));
  else if (estado.mundo) capas.push(capaTierra(estado.mundo));
  const vp = mapa.getViewports?.()[0];
  const zoomActual = vp?.zoom ?? estado.vs.zoom;
  const cercanas = vp && zoomActual >= LOD.nada ? zonasParaDibujar(vp) : [];
  // Base continua por tiles (calles, agua, parques, edificios de OSM) alrededor de la cámara, en cualquier
  // lugar. Donde una zona ya tiene sus edificios propios, se ocultan los de OSM para no duplicarlos.
  // Solo se ocultan los edificios de OSM donde de verdad se están dibujando los propios.
  const conEdificiosPropios = cercanas.filter((z) => z.bloquesEdificios && zoomActual >= (z === estado.ciudad ? LOD.edificios : LOD.edificiosVecinas));
  if (zoomActual >= 8 && vp && estado.ajustes.fondo !== 'satelite') capas.push(capaPisoContinuo(vp.getBounds(), estado.modo === 'flujo'));
  if (zoomActual >= 8) {
    capas.push(capaBaseVectorial(conEdificiosPropios.map((z) => z.cfg.zona.bbox), {
      sinEdificios: ['flujo', 'locales', 'transporte', 'ciencia'].includes(estado.modo),
      oscuro: estado.modo === 'flujo',
      porAltura: estado.modo === 'alturas',
    }));
  }
  // El océano animado se frena cuando casi no se ve (ahorra repintados).
  $('#mapa').classList.toggle('quieto', zoomActual >= 11);
  if (estado.mundo && estado.ajustes.fondo !== 'satelite' && zoomActual < 11) capas.push(capaFronteras(estado.mundo));
  if (estado.vista === 'pais' && estado.pais) capas.push(...capasPais(estado.pais, estado.tiempo, estado.activas.pais, zoomActual));

  if (vp && zoomActual >= LOD.nada) {
    if (estado.ciudad && zoomActual >= LOD.edificios - 0.6) cargarEdificios();
    // Agentes 3D: solo de la zona activa, solo cerca y solo los que están en pantalla.
    if (estado.ciudad && zoomActual >= LOD.agentes3D) {
      estado.extra.agentes3D = agentesVisiblesBinario(estado.ciudad.porModo, estado.tiempo, vp.getBounds(), estado.activas.ciudad);
      estado.extra.cuadro = (estado.extra.cuadro || 0) + 1;
    } else {
      estado.extra.agentes3D = null;
    }
    const vista = { zoom: zoomActual, limites: vp.getBounds() };
    const vistaVecina = { ...vista, vecina: true };
    // El mapa de potencial solo se muestra en Analizar o en el modo Comercial (si no, ensucia la vista).
    const enAnalisis = estado.modo === 'comercial' || estado.modo === 'comparar' || estado.pestana === 'analizar';
    const activas = activasSegunModo({
      ...estado.activas.ciudad,
      potencial: estado.modo === 'comercial' || (estado.activas.ciudad.potencial && estado.pestana === 'analizar'),
      competencia: enAnalisis, // los locales del rubro elegido, solo cuando estás analizando
    });
    const vecinas = activasSegunModo({ ...estado.activas.ciudad, potencial: false, noticias: false, calor: false });
    const planas = [];
    const volumen = [];
    // Las zonas se superponen en los bordes. Para no dibujar dos veces los mismos edificios y árboles
    // (eso titila), cada parte del mapa tiene un dueño fijo: primero la zona activa y después las demás
    // en orden estable. Cada zona saltea lo que cae dentro de las que ya se dibujaron.
    const ordenadas = cercanas.slice().sort((a, b) => (a === estado.ciudad ? -1 : b === estado.ciudad ? 1 : a.cfg.id.localeCompare(b.cfg.id)));
    const tomadas = [];
    for (const z of ordenadas) {
      const esActiva = z === estado.ciudad;
      const base = esActiva ? vista : vistaVecina;
      const vistaZona = { ...base, excluir: tomadas.slice() };
      tomadas.push(z.cfg.zona.bbox);
      for (const capa of capasCiudad(z, estado.tiempo, esActiva ? activas : vecinas, esActiva ? estado.extra : {}, vistaZona)) {
        const c = capa.clone({ id: z.cfg.id + ':' + capa.id });
        (CAPAS_PLANAS.has(capa.id) ? planas : volumen).push(c);
      }
    }
    // Primero todo lo plano de todas las zonas y después lo 3D: así el suelo de una zona no tapa
    // los edificios de la de al lado.
    capas.push(...planas, ...volumen);
    if (estado.modo === 'ciencia' && estado.ciencia) capas.push(capaCiencia());
  } else if (estado.vista !== 'pais' && estado.regiones && zoomActual >= 9) {
    // A escala ciudad: solo los contornos de los barrios (sin gente ni edificios).
    capas.push(...capasLejos(estado.barrios, new Set(estado.regiones.ciudades.map((c) => c.id)), zoomActual));
  }
  mapa.setProps({ layers: capas });
}

// ---------- Zonas cercanas: el detalle se carga y se descarta según la distancia a la cámara ----------
const CAPAS_PLANAS = new Set(['manzanas', 'parques', 'calles', 'calor', 'potencial']);
const zonasCargadas = new Map(); // id → datos preparados (vecinas; la activa vive en estado.ciudad)
const zonasEnCamino = new Set();
let ultimaRevision = 0;

function prepararZona(d) {
  // Viajes en binario por modo (peaton, auto, colectivo).
  d.porModo = d.paquetes || { peaton: { n: 0 }, auto: { n: 0 }, colectivo: { n: 0 } };
  d.estacionesConNombre = d.estaciones.filter((x) => x.n);
  d.etiquetasCalles = prepararEtiquetasCalles(d.calles);
  d.etiquetasAvenidas = d.etiquetasCalles.filter((e) => e.av);
  d.lugaresTodos = d.lugares || [];
  d.lugaresImportantes = d.lugaresTodos.filter((l) => l.imp >= 3);
  d.noticiasPuntos = agruparNoticias(d.noticias?.items || [], 'ciudad');
  d.comerciosVisibles = d.comercios;
  if (d.bloques?.length && !d.bloquesEdificios) {
    d.bloquesEdificios = d.bloques;
    d.nEdificios = d.bloques.reduce((s, b) => s + b.n, 0);
  }
  return d;
}

/** Zonas con datos cuyo recuadro cae en pantalla (con margen), de la más cercana al centro a la más lejana. */
function zonasCercanasIds(vp) {
  const [o, s, e, n] = vp.getBounds();
  const mx = (e - o) * 0.25;
  const my = (n - s) * 0.25;
  // Distancia al punto que estás mirando (centro de la pantalla), no al centro del recuadro visible:
  // con la cámara inclinada ese recuadro se estira hacia el horizonte.
  const cx = vp.longitude;
  const cy = vp.latitude;
  return estado.regiones.ciudades
    .filter(({ zona: { bbox: b } }) => b[0] <= e + mx && b[2] >= o - mx && b[1] <= n + my && b[3] >= s - my)
    .map((c) => ({ id: c.id, d: Math.hypot((c.zona.bbox[0] + c.zona.bbox[2]) / 2 - cx, (c.zona.bbox[1] + c.zona.bbox[3]) / 2 - cy) }))
    .sort((a, b) => a.d - b.d)
    .map((x) => x.id);
}

function zonasParaDibujar(vp) {
  const max = estado.liviano ? 3 : 5;
  const todas = estado.regiones ? zonasCercanasIds(vp) : [];
  let ids = todas.slice(0, max);
  // La zona activa (la del panel) siempre tiene lugar si está en pantalla.
  const activa = estado.ciudad?.cfg.id;
  if (activa && todas.includes(activa) && !ids.includes(activa)) ids = [activa, ...ids.slice(0, max - 1)];
  const ahora = performance.now();
  if (ahora - ultimaRevision > 400) {
    ultimaRevision = ahora;
    ids.forEach((id, i) => {
      if (id === estado.ciudad?.cfg.id || zonasCargadas.has(id) || zonasEnCamino.has(id)) return;
      zonasEnCamino.add(id);
      // Las dos más cercanas traen su gente y sus autos; el resto, solo el terreno y los edificios.
      pedir('vecina', { ciudad: id, simular: i < 2, franja: estado.franja })
        .then((d) => { zonasCargadas.set(id, prepararZona(d)); })
        .catch(() => {})
        .finally(() => zonasEnCamino.delete(id));
    });
    // Se descartan las que quedaron lejos (se guardan como mucho 6 en memoria).
    for (const id of [...zonasCargadas.keys()]) {
      if (zonasCargadas.size <= 6) break;
      if (!ids.includes(id)) zonasCargadas.delete(id);
    }
  }
  const lista = [];
  if (estado.ciudad && (ids.includes(estado.ciudad.cfg.id) || !ids.length)) lista.push(estado.ciudad);
  for (const id of ids) if (zonasCargadas.has(id) && id !== estado.ciudad?.cfg.id) lista.push(zonasCargadas.get(id));
  return lista;
}

// ---------- Reloj ----------
let ultimo = performance.now();
function cuadro(ahora) {
  const dt = Math.min(0.1, (ahora - ultimo) / 1000);
  ultimo = ahora;
  if (estado.corriendo) {
    const esPais = estado.vista === 'pais';
    const ventana = esPais ? 300 : estado.ciudad?.cfg.simulacion.ventana_s || 900;
    estado.tiempo = (estado.tiempo + dt * (esPais ? 12 * estado.velocidad / 15 : estado.velocidad)) % ventana;
    pintarReloj(ventana);
  }
  moverCamaraSegunModo(dt);
  render();
  requestAnimationFrame(cuadro);
}

$('#play').addEventListener('click', () => {
  estado.corriendo = !estado.corriendo;
  $('#play').textContent = estado.corriendo ? '❚❚' : '▶';
  $('#play').setAttribute('aria-label', estado.corriendo ? 'Pausar' : 'Reproducir');
});

function pintarReloj(ventana) {
  const barra = $('#progreso');
  if (estado.vista === 'pais') {
    $('#hora').textContent = 'Día promedio';
    $('#reloj-nota').textContent = 'Tránsito medido (TMDA) · animación acelerada';
    barra.style.width = `${(100 * estado.tiempo) / ventana}%`;
    return;
  }
  const [hh, mm] = (estado.ciudad?.franja?.hora || estado.ciudad?.cfg.simulacion.hora_inicio || '08:00').split(':').map(Number);
  const total = hh * 3600 + mm * 60 + estado.tiempo;
  const h = Math.floor(total / 3600) % 24;
  const m = Math.floor((total % 3600) / 60);
  const fin = hh * 60 + mm + ventana / 60;
  $('#hora').textContent = `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
  $('#reloj-nota').textContent = `Hora simulada · día hábil ${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}–${String(Math.floor(fin / 60)).padStart(2, '0')}:${String(fin % 60).padStart(2, '0')} · ×${estado.velocidad}`;
  barra.style.width = `${(100 * estado.tiempo) / ventana}%`;
}

$('#velocidad').addEventListener('change', (e) => { estado.velocidad = Number(e.target.value); });

// ---------- Modos de uso ----------
// Cada modo es una forma distinta de usar el mapa. Sumar uno = una entrada acá, una opción en el
// selector de index.html y, si hace falta, sus capas en capas.js.
const MODOS = {
  explorar: { desc: 'El mapa libre: maqueta, gente, lugares y noticias.' },
  flujo: { desc: 'Rayos X: solo el movimiento y el calor de la gente.', aviso: 'Flujo: solo el movimiento de personas, autos y colectivos' },
  alturas: { desc: 'Edificios por altura: casas en verde, torres en rojo.', aviso: 'Alturas: verde casas · amarillo 6 pisos · naranja 12 · rojo torres' },
  locales: { desc: 'Comercios por rubro y dónde se concentran.', aviso: 'Locales: color por rubro · la mancha muestra la densidad comercial' },
  transporte: { desc: 'Recorridos de colectivo, estaciones y colectivos en movimiento.', aviso: 'Transporte: cada color es una línea de colectivo' },
  noticias: { desc: 'El mapa de las noticias del barrio.', pestana: 'noticias' },
  comercial: { desc: 'Potencial por esquina para un rubro.', pestana: 'analizar' },
  comparar: { desc: 'Tocá dos esquinas (A y B) y comparalas.', pestana: 'analizar', aviso: 'Comparar: tocá la esquina A y después la B' },
  escenario: { desc: 'Tocá una calle: se corta y se vuelve a simular.', pestana: 'analizar', aviso: '¿Y si…? Tocá una calle para cortarla' },
  ciencia: { desc: 'Tipologías, correlaciones y regresión por esquina.', pestana: 'ciencia' },
  paseo: { desc: 'La cámara gira sola. Agarrá el mapa para salir.', aviso: 'Paseo: la cámara gira sola · agarrá el mapa para salir' },
  seguir: { desc: 'La cámara sigue a alguien a nivel de calle.' },
  cine: { desc: 'Sin interfaz, para grabar. Esc para salir.', aviso: 'Cine: Esc para volver' },
};

function cambiarModo(modo) {
  const anterior = estado.modo;
  estado.modo = modo;
  $('#modo').value = modo;
  $('#modo-desc').textContent = MODOS[modo]?.desc || '';
  document.body.classList.toggle('cine', modo === 'cine');
  if (anterior === 'escenario' && modo !== 'escenario') estado.extra.escenario = null;
  if (anterior === 'comparar' && modo !== 'comparar') estado.extra.comparar = null;
  const necesitaBarrio = ['comercial', 'comparar', 'escenario', 'seguir', 'locales', 'transporte', 'alturas', 'noticias', 'ciencia'];
  if (necesitaBarrio.includes(modo) && !estado.ciudad) {
    aviso('Elegí un barrio o acercate a uno para usar este modo');
  }
  if (MODOS[modo]?.pestana) abrirPestana(MODOS[modo].pestana);
  if (modo === 'seguir') {
    estado.seguido = null;
    if (!estado.ciudad) return cambiarModo('explorar');
  }
  if (modo === 'comparar') { estado.extra.comparar = []; pintarComparacion(); }
  if (modo === 'ciencia' && estado.ciudad && !estado.ciencia) correrCiencia();
  if (MODOS[modo]?.aviso) aviso(MODOS[modo].aviso);
}
$('#modo').addEventListener('change', (e) => cambiarModo(e.target.value));
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && estado.modo === 'cine') cambiarModo('explorar'); });

/** Qué capas se ven según el modo (se aplica a la zona activa y a las vecinas). */
function activasSegunModo(base) {
  const sinGente = { peatones: false, autos: false, colectivos: false };
  switch (estado.modo) {
    case 'flujo': return { ...base, edificios: false, arboles: false, lugares: false, noticias: false, calor: true, oscuro: true };
    case 'alturas': return { ...base, ...sinGente, arboles: false, lugares: false, noticias: false, alturas: true };
    case 'locales': return { ...base, ...sinGente, edificios: false, arboles: false, lugares: false, noticias: false, potencial: false, locales: true };
    case 'transporte': return { ...base, peatones: false, autos: false, edificios: false, arboles: false, noticias: false, potencial: false, transporte: true };
    case 'noticias': return { ...base, ...sinGente, potencial: false, noticias: true };
    case 'ciencia': return { ...base, ...sinGente, edificios: false, arboles: false, lugares: false, noticias: false, potencial: false };
    default: return base;
  }
}

// ---------- Comparar dos esquinas ----------
async function compararEn(lon, lat) {
  if (!estado.extra.rubro) { aviso('Elegí un rubro en Analizar'); return; }
  const lista = estado.extra.comparar || [];
  const etiqueta = lista.length === 1 ? 'B' : 'A';
  const r = await pedir('evaluar', { lon, lat });
  estado.extra.comparar = (etiqueta === 'A' ? [] : lista).concat({ p: [lon, lat], etiqueta, r });
  pintarComparacion();
}

function pintarComparacion() {
  const [a, b] = estado.extra.comparar || [];
  const rubro = estado.ciudad?.cfg.rubros.find((x) => x.id === estado.extra.rubro);
  if (!a) { $('#resultado').innerHTML = '<p class="nota">Tocá la esquina <b>A</b> en el mapa.</p>'; return; }
  if (!b) { $('#resultado').innerHTML = '<p class="nota">Ahora tocá la esquina <b>B</b>.</p>'; return; }
  const filas = [
    ['Potencial (0–100)', (x) => x.r.indice, (v) => Math.round(v), true],
    ['Flujo frente a la esquina', (x) => x.r.exposicion, (v) => fmt.format(v), true],
    ['Demanda capturada', (x) => x.r.cuota * 100, (v) => fmt1.format(v) + ' %', true],
    ['Competidores a < 400 m', (x) => x.r.competidores.length, (v) => fmt.format(v), false],
    ['Competidor más cercano', (x) => x.r.competidores[0]?.distancia ?? 9999, (v) => (v >= 9999 ? '—' : fmt.format(Math.round(v)) + ' m'), true],
  ];
  const gana = (va, vb, mayor) => (va === vb ? 0 : (va > vb) === mayor ? 1 : 2);
  let puntosA = 0;
  let puntosB = 0;
  const html = filas.map(([n, f, fmtv, mayor]) => {
    const va = f(a); const vb = f(b);
    const g = gana(va, vb, mayor);
    if (g === 1) puntosA++; else if (g === 2) puntosB++;
    return `<tr><td>${n}</td><td class="${g === 1 ? 'gana' : ''}">${fmtv(va)}</td><td class="${g === 2 ? 'gana' : ''}">${fmtv(vb)}</td></tr>`;
  }).join('');
  $('#resultado').innerHTML = `<h2 style="margin-top:12px">${esc(rubro?.nombre || '')}: A contra B</h2>
    <table class="comparacion"><thead><tr><th></th><th>A</th><th>B</th></tr></thead><tbody>${html}</tbody></table>
    <p class="nota">${puntosA === puntosB ? 'Empate.' : `Mejor la esquina <b>${puntosA > puntosB ? 'A' : 'B'}</b> en ${Math.max(puntosA, puntosB)} de ${filas.length} indicadores.`} Tocá otra esquina para empezar de nuevo.</p>`;
}

// ---------- ¿Y si cortan una calle? ----------
async function escenarioEn(lon, lat) {
  cargando('Cortando la calle y volviendo a simular…');
  const r = await pedir('escenario', { lon, lat }).catch((e) => ({ error: e.message }));
  cargando(null);
  if (r.error || !r.cortadas?.length) { aviso('Tocá justo sobre una calle'); return; }
  estado.extra.escenario = r;
  const res = r.resumen;
  $('#resultado').innerHTML = `<h2 style="margin-top:12px">Si se corta ${esc(res.nombres.join(' y ') || 'esa calle')}</h2>
    ${cifras([
      ['Esquinas con más flujo', fmt.format(res.masFlujo)],
      ['Esquinas con menos flujo', fmt.format(res.menosFlujo)],
      ['Pasos por esquina (antes)', fmt.format(res.antes)],
      ['Pasos por esquina (después)', fmt.format(res.despues)],
    ], `En rojo, las esquinas que reciben más gente y autos; en azul, las que pierden. ${res.viajesPerdidos === 1 ? '1 viaje ya no encuentra camino. ' : res.viajesPerdidos > 1 ? fmt.format(res.viajesPerdidos) + ' viajes ya no encuentran camino. ' : ''}Son los mismos viajes (mismo origen y destino) re-ruteados: la diferencia es solo el corte.`)}
    <button class="primario" id="deshacer-corte" type="button">Deshacer el corte</button>`;
  $('#deshacer-corte').addEventListener('click', () => { estado.extra.escenario = null; $('#resultado').innerHTML = '<p class="nota">Tocá otra calle para probar otro corte.</p>'; });
}

function elegirSeguido() {
  const c = estado.ciudad;
  for (const modo of ['colectivo', 'peaton', 'auto']) {
    const p = c?.porModo?.[modo];
    if (!p?.n) continue;
    for (let intento = 0; intento < 60; intento++) {
      const i = Math.floor(Math.random() * p.n);
      if (posicionViaje(p, i, estado.tiempo)) {
        aviso(`Siguiendo ${modo === 'colectivo' ? 'un colectivo' : modo === 'peaton' ? 'a una persona' : 'un auto'} · agarrá el mapa para salir`);
        return { modo, i };
      }
    }
  }
  return null;
}

function moverCamaraSegunModo(dt) {
  if (estado.modo === 'paseo' || estado.modo === 'cine') {
    const vs = estado.vs;
    estado.vs = { ...vs, bearing: (vs.bearing || 0) + dt * 6, pitch: Math.min(60, (vs.pitch || 0) + dt * 10), transitionDuration: 0 };
    mapa.setProps({ initialViewState: estado.vs });
  } else if (estado.modo === 'seguir') {
    let pos = estado.seguido && posicionViaje(estado.ciudad?.porModo?.[estado.seguido.modo], estado.seguido.i, estado.tiempo);
    if (!pos) {
      estado.seguido = elegirSeguido();
      if (!estado.seguido) return;
      pos = posicionViaje(estado.ciudad.porModo[estado.seguido.modo], estado.seguido.i, estado.tiempo);
      if (!pos) return;
    }
    // La cámara mira hacia donde va (deck.gl mide el rumbo desde el norte y en sentido horario).
    const objetivo = 90 - pos.rumbo;
    const actual = estado.vs.bearing || 0;
    const delta = ((objetivo - actual + 540) % 360) - 180;
    estado.vs = { ...estado.vs, longitude: pos.p[0], latitude: pos.p[1], zoom: Math.max(17.4, estado.vs.zoom || 17.4), pitch: 62, bearing: actual + delta * Math.min(1, dt * 2), transitionDuration: 0 };
    mapa.setProps({ initialViewState: estado.vs });
  }
}

// ---------- Ciencia de datos ----------
const PALETA_TIPOS = [[242, 177, 52], [79, 160, 230], [230, 80, 80], [90, 180, 110], [160, 100, 210], [40, 170, 180], [220, 120, 170], [140, 140, 140]];
const RAMPA = [[48, 18, 59], [70, 98, 215], [54, 170, 249], [26, 228, 182], [114, 254, 94], [200, 239, 52], [250, 186, 57], [246, 107, 25], [202, 42, 4]];
const CORTO = {
  flujo_peatonal: 'Peatones', flujo_vehicular: 'Autos', comercios: 'Comercios', habilitaciones: 'Habilit.', lugares: 'Lugares', altura_media: 'Altura',
  arboles: 'Árboles', cerca_estacion: 'Estación', paradas: 'Paradas', lineas_colectivo: 'Líneas', escuelas: 'Escuelas', bancos: 'Bancos', salud: 'Salud',
  bici: 'Bici', delitos: 'Delitos', delitos_noche: 'D. noche', noticias: 'Noticias',
};
estado.cienciaVar = 'tipologia';
estado.cienciaK = 5;
estado.cienciaObjetivo = 'comercios';

function colorRampa(t) {
  const x = Math.max(0, Math.min(1, t)) * (RAMPA.length - 1);
  const i = Math.min(RAMPA.length - 2, Math.floor(x));
  const f = x - i;
  return RAMPA[i].map((c, j) => c + (RAMPA[i + 1][j] - c) * f);
}

function capaCiencia() {
  const r = estado.ciencia;
  const v = estado.cienciaVar;
  if (r.claveColores !== v) {
    r.claveColores = v;
    if (v === 'tipologia') r.colores = r.asignacion.map((a) => PALETA_TIPOS[a % PALETA_TIPOS.length]);
    else {
      const j = r.columnas.findIndex((c) => c.id === v);
      const vals = r.filas.map((f) => f[j]);
      const orden = vals.slice().sort((a, b) => a - b);
      const p = (q) => orden[Math.floor(q * (orden.length - 1))];
      const lo = p(0.02);
      const hi = p(0.98) || 1;
      r.rango = [lo, hi];
      r.colores = vals.map((x) => colorRampa((x - lo) / (hi - lo || 1)));
    }
  }
  return new deck.ScatterplotLayer({
    id: 'ciencia-esquinas',
    data: r.puntos,
    getPosition: (p) => p,
    getRadius: 9,
    radiusUnits: 'meters',
    radiusMinPixels: 3,
    radiusMaxPixels: 12,
    getFillColor: (_, { index }) => [...r.colores[index], 235],
    stroked: true,
    getLineColor: [20, 20, 20, 160],
    lineWidthMinPixels: 0.5,
    pickable: true,
    updateTriggers: { getFillColor: v + estado.cienciaK },
    parameters: { depthCompare: 'always' },
  });
}

async function correrCiencia() {
  if (!estado.ciudad) { aviso('Elegí un barrio primero'); return; }
  cargando('Armando la tabla de variables por esquina…');
  try {
    estado.ciencia = await pedir('ciencia', { k: estado.cienciaK, objetivo: estado.cienciaObjetivo });
  } catch (e) {
    aviso('No se pudo analizar: ' + e.message);
  }
  cargando(null);
  pintarCiencia();
}
$('#ciencia-armar').addEventListener('click', () => { abrirPestana('ciencia'); if (estado.modo !== 'ciencia') cambiarModo('ciencia'); else correrCiencia(); });

function matrizSVG(r) {
  const m = r.columnas.length;
  const c = 15;
  const izq = 58;
  const arriba = 58;
  const color = (v) => (v >= 0 ? `rgb(${255 - 30 * v},${255 - 150 * v},${255 - 190 * v})` : `rgb(${255 + 190 * v},${255 + 120 * v},${255 + 20 * v})`);
  let cuerpo = '';
  r.columnas.forEach((a, i) => {
    cuerpo += `<text x="${izq - 4}" y="${arriba + i * c + 11}" text-anchor="end">${CORTO[a.id] || a.id}</text>`;
    cuerpo += `<text transform="translate(${izq + i * c + 10},${arriba - 4}) rotate(-60)">${CORTO[a.id] || a.id}</text>`;
    r.columnas.forEach((b, j) => {
      const v = r.correlaciones[i][j];
      cuerpo += `<rect x="${izq + j * c}" y="${arriba + i * c}" width="${c - 1}" height="${c - 1}" fill="${color(v)}"><title>${a.nombre} × ${b.nombre}: ${v.toFixed(2)}</title></rect>`;
    });
  });
  return `<svg class="matriz" viewBox="0 0 ${izq + m * c + 4} ${arriba + m * c + 4}" role="img" aria-label="Matriz de correlación">${cuerpo}</svg>`;
}

function pintarCiencia() {
  const el = $('#ciencia-resultado');
  const r = estado.ciencia;
  $('#ciencia-vacio').hidden = !!r;
  if (!r) { el.innerHTML = ''; return; }
  const opcionesVar = `<option value="tipologia" ${estado.cienciaVar === 'tipologia' ? 'selected' : ''}>Tipologías (k-means)</option>`
    + r.columnas.map((c) => `<option value="${c.id}" ${estado.cienciaVar === c.id ? 'selected' : ''}>${esc(c.nombre)}</option>`).join('');
  let leyenda;
  if (estado.cienciaVar === 'tipologia') {
    leyenda = r.nombres.map((n, k) => {
      const perfil = r.columnas.map((c, j) => ({ c, z: r.perfiles[k][j] })).sort((a, b) => Math.abs(b.z) - Math.abs(a.z)).slice(0, 4)
        .map((x) => `${CORTO[x.c.id] || x.c.id} ${x.z > 0 ? '+' : ''}${x.z.toFixed(1)}σ`).join(' · ');
      return `<div class="tipologia"><i style="background: rgb(${PALETA_TIPOS[k % 8].join(',')})"></i><span>${esc(n)}</span><small>${fmt.format(r.tamanos[k])}</small><span class="perfil">${perfil}</span></div>`;
    }).join('');
  } else {
    const col = r.columnas.find((c) => c.id === estado.cienciaVar);
    leyenda = `<div class="rampa"></div><div class="rampa-etiquetas"><span>${fmt1.format(r.rango?.[0] ?? 0)}</span><span>${esc(col.unidad)}</span><span>${fmt1.format(r.rango?.[1] ?? 0)}</span></div>`;
  }
  const betas = r.regresion.variables.map((v, i) => ({ v, b: r.regresion.beta[i] })).sort((a, b) => Math.abs(b.b) - Math.abs(a.b));
  const maxB = Math.max(...betas.map((x) => Math.abs(x.b)), 0.01);
  const opcionesObj = r.columnas.map((c) => `<option value="${c.id}" ${r.regresion.objetivo === c.id ? 'selected' : ''}>${esc(c.nombre)}</option>`).join('');
  el.innerHTML = `
    <p class="nota"><b>${esc(r.zona)}</b>: ${fmt.format(r.puntos.length)} esquinas × ${r.columnas.length} variables.</p>
    <label class="campo">Pintar el mapa con<select id="cd-var">${opcionesVar}</select></label>
    ${estado.cienciaVar === 'tipologia' ? `<label class="campo" style="margin-top:8px">Cantidad de tipologías<select id="cd-k">${[3, 4, 5, 6, 7, 8].map((k) => `<option ${k === estado.cienciaK ? 'selected' : ''}>${k}</option>`).join('')}</select></label>` : ''}
    <div style="margin-top:8px">${leyenda}</div>
    <h2 style="margin-top:16px">Correlaciones</h2>
    ${matrizSVG(r)}
    <p class="nota">Rojo: suben juntas. Azul: cuando una sube la otra baja. Pasá el mouse para ver el valor.</p>
    <h2 style="margin-top:16px">¿Qué explica…?</h2>
    <label class="campo"><select id="cd-obj">${opcionesObj}</select></label>
    <table class="betas">${betas.map((x) => `<tr><td>${esc(x.v.nombre)}</td><td><div class="barra-beta" style="width:${(100 * Math.abs(x.b)) / maxB}%;background:${x.b >= 0 ? 'var(--acento)' : '#4f8fd6'}" title="β = ${x.b.toFixed(2)}"></div></td></tr>`).join('')}</table>
    <p class="nota">Regresión lineal con variables estandarizadas (β): R² = ${r.regresion.r2.toFixed(2)} con ${fmt.format(r.regresion.n)} esquinas. Naranja suma, azul resta. Es asociación, no causalidad, y el flujo es simulado.</p>
    <h2 style="margin-top:16px">Descargar los datos</h2>
    <div class="descargas"><button type="button" id="cd-csv">CSV</button><button type="button" id="cd-geojson">GeoJSON</button></div>
    <p class="nota">Para seguir en Python, R o QGIS: una fila por esquina con su tipología y todas las variables.</p>`;
  $('#cd-var').addEventListener('change', (e) => { estado.cienciaVar = e.target.value; pintarCiencia(); });
  $('#cd-k')?.addEventListener('change', (e) => { estado.cienciaK = Number(e.target.value); correrCiencia(); });
  $('#cd-obj').addEventListener('change', (e) => { estado.cienciaObjetivo = e.target.value; correrCiencia(); });
  $('#cd-csv').addEventListener('click', () => descargar('csv'));
  $('#cd-geojson').addEventListener('click', () => descargar('geojson'));
}

function descargar(formato) {
  const r = estado.ciencia;
  const nombre = `esquina-${estado.ciudad.cfg.id}-${estado.franja}`;
  let texto;
  if (formato === 'csv') {
    const cab = ['lon', 'lat', 'tipologia', ...r.columnas.map((c) => c.id)];
    texto = [cab.join(','), ...r.puntos.map((p, i) => [p[0].toFixed(6), p[1].toFixed(6), JSON.stringify(r.nombres[r.asignacion[i]]), ...r.filas[i]].join(','))].join('\n');
  } else {
    texto = JSON.stringify({
      type: 'FeatureCollection',
      features: r.puntos.map((p, i) => ({
        type: 'Feature',
        geometry: { type: 'Point', coordinates: p },
        properties: { tipologia: r.nombres[r.asignacion[i]], ...Object.fromEntries(r.columnas.map((c, j) => [c.id, r.filas[i][j]])) },
      })),
    });
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([texto], { type: formato === 'csv' ? 'text/csv' : 'application/geo+json' }));
  a.download = `${nombre}.${formato === 'csv' ? 'csv' : 'geojson'}`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

// ---------- Hora del día ----------
async function cambiarFranja(franja) {
  estado.franja = franja;
  $('#franja').value = franja;
  const noche = franja === 'noche';
  document.body.classList.toggle('noche', noche);
  mapa.setProps({ effects: [noche ? lucesNoche : luces] });
  // Se vuelve a simular con la cantidad de gente y autos de esa franja.
  zonasCargadas.clear();
  if (estado.vista !== 'pais') {
    const id = estado.vista;
    estado.ciudad = null;
    await cambiarVista(id, { volar: false });
  }
  aviso({ manana: 'Mañana · 08:00', mediodia: 'Mediodía · 13:00: más gente caminando', tarde: 'Tarde · 18:30: hora pico', noche: 'Noche · 22:00: poca gente y poco tránsito' }[franja]);
}
$('#franja').addEventListener('change', (e) => cambiarFranja(e.target.value));
// Para probar los modos desde la consola.
Object.assign(window.esquina, { cambiarModo, cambiarFranja, moverCamaraSegunModo, compararEn, escenarioEn, render: () => render() });

// ---------- Edificios, parcelas y locales: se cargan recién al acercarse ----------
let cargandoEdificios = null;
function cargarEdificios() {
  const c = estado.ciudad;
  if (!c || c.parcelas || cargandoEdificios === c.cfg.id) return;
  cargandoEdificios = c.cfg.id;
  pedir('edificios', { ciudad: c.cfg.id }).then((r) => {
    if (estado.ciudad !== c) return;
    c.parcelas = r.parcelas;
    c.habilitaciones = r.habilitaciones;
    if (!c.bloquesEdificios) {
      c.bloquesEdificios = r.bloques;
      c.nEdificios = r.bloques.reduce((s, b) => s + b.n, 0);
    }
    c.comerciosVisibles = c.comercios.concat((r.habilitaciones || []).map((h) => ({ ...h, src: 'habilitacion' })));
    c.indice = indiceBusqueda({ calles: c.calles, lugares: c.lugaresTodos, comercios: c.comerciosVisibles, barrios: estado.barrios, estaciones: c.estaciones });
    pintarEstado();
  });
}

// ---------- Modo liviano: si la máquina no llega a 40 cuadros por segundo ----------
function medirYAjustar() {
  let cuadros = 0;
  const t0 = performance.now();
  const contar = () => {
    cuadros++;
    if (performance.now() - t0 < 3000) requestAnimationFrame(contar);
    else if (estado.ajustes.calidad === 'auto' && !document.hidden && cuadros / 3 < 40 && cuadros > 3 && !estado.liviano) activarLiviano(true, `${Math.round(cuadros / 3)} cuadros por segundo`);
  };
  requestAnimationFrame(contar);
}

function activarLiviano(si, motivo) {
  estado.liviano = si;
  mapa.setProps({ useDevicePixels: si ? 1 : Math.min(window.devicePixelRatio || 1, 1.25) });
  const c = estado.ciudad;
  if (c) {
    const todos = c.porModoCompleto || c.porModo;
    c.porModoCompleto = todos;
    c.porModo = si
      ? { peaton: submuestrear(todos.peaton, 3), auto: submuestrear(todos.auto, 2), colectivo: todos.colectivo }
      : todos;
  }
  const el = $('#liviano');
  if (el) el.checked = si;
  if (motivo) $('#reloj-nota').title = `Modo liviano activado automáticamente (${motivo})`;
}

// ---------- Buscador ----------
function indiceActual() {
  if (estado.vista !== 'pais' && estado.ciudad) {
    return estado.ciudad.indice || (estado.ciudad.indice = indiceBusqueda({
      calles: estado.ciudad.calles, lugares: estado.ciudad.lugaresTodos, comercios: estado.ciudad.comercios, barrios: estado.barrios, estaciones: estado.ciudad.estaciones,
    }));
  }
  return estado.indicePais || (estado.indicePais = indiceBusqueda({ barrios: estado.barrios }));
}

function pintarResultados(res) {
  const ul = $('#resultados');
  ul.innerHTML = res.map((r, i) => `<li><button data-i="${i}"><span>${esc(r.n)}</span><small>${r.tipo}</small></button></li>`).join('');
  ul.querySelectorAll('button').forEach((b) => b.addEventListener('click', () => irA(res[Number(b.dataset.i)])));
}

// Direcciones ("Santa Fe 3200", "Corrientes 1500, Rosario"): API pública Georef (datos.gob.ar).
let temporizadorDir = null;
async function buscarDirecciones(texto) {
  const params = new URLSearchParams({ direccion: texto, max: '8', campos: 'nomenclatura,ubicacion' });
  const c = estado.vista !== 'pais' && estado.regiones.ciudades.find((x) => x.id === estado.vista);
  if (c && !texto.includes(',')) params.set('provincia', c.id.startsWith('caba-') || c.id === 'buenos-aires' ? '02' : c.id.startsWith('amba-') ? '06' : c.grupo || '');
  if (!params.get('provincia')) params.delete('provincia');
  const r = await fetch('https://apis.datos.gob.ar/georef/api/direcciones?' + params).then((x) => x.json()).catch(() => null);
  const vs = estado.vs;
  return (r?.direcciones || []).filter((d) => d.ubicacion?.lat)
    .map((d) => ({ tipo: 'dirección', n: d.nomenclatura, p: [d.ubicacion.lon, d.ubicacion.lat] }))
    .sort((a, b) => Math.hypot(a.p[0] - vs.longitude, a.p[1] - vs.latitude) - Math.hypot(b.p[0] - vs.longitude, b.p[1] - vs.latitude));
}

$('#buscar').addEventListener('input', (e) => {
  const texto = e.target.value;
  const locales = buscar(indiceActual(), texto);
  pintarResultados(locales);
  clearTimeout(temporizadorDir);
  if (/[a-záéíóúñ]{3,}.*\s\d{1,5}\b/i.test(texto)) {
    temporizadorDir = setTimeout(async () => {
      const dirs = await buscarDirecciones(texto);
      if ($('#buscar').value === texto) pintarResultados(dirs.concat(locales).slice(0, 10));
    }, 350);
  }
});
$('#buscar').addEventListener('keydown', (e) => {
  if (e.key === 'Enter') $('#resultados button')?.click();
});

async function irA(r) {
  $('#resultados').innerHTML = '';
  $('#buscar').value = r.n;
  if (r.tipo === 'barrio') {
    const disponible = estado.regiones.ciudades.find((c) => c.id === r.ref.id);
    if (disponible) return cambiarVista(disponible.id);
    $('#ficha').hidden = false;
    $('#ficha').innerHTML = `<h2>${esc(r.n)}</h2><p class="nota">Este barrio todavía no tiene datos generados. Está en la cola del roadmap: se suma con <code>python -m esquina_pipeline ciudad ${esc(r.ref.id)}</code>.</p>`;
    volar({ longitude: r.p[0], latitude: r.p[1], zoom: 13.5, pitch: 0, bearing: 0 });
    return;
  }
  estado.extra.busqueda = { p: r.p };
  if (r.tipo === 'dirección') aviso(r.n);
  volar({ longitude: r.p[0], latitude: r.p[1], zoom: r.tipo === 'calle' ? 16.6 : 17.4, pitch: 55, bearing: estado.vs.bearing || -20 });
  if (r.ref) mostrarFicha(r.tipo === 'lugar' ? 'lugares' : 'comercios', r.ref, r.p);
}

// ---------- Fichas ----------
const enlacesMapa = (lon, lat) => `<p class="enlaces">
  <a href="https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=${lat},${lon}" target="_blank" rel="noopener">Ver en Street View</a> ·
  <a href="https://www.openstreetmap.org/?mlat=${lat}&mlon=${lon}#map=19/${lat}/${lon}" target="_blank" rel="noopener">OpenStreetMap</a></p>`;

function mostrarFicha(tipo, obj, p) {
  abrirPestana('explorar');
  const el = $('#ficha');
  const [lon, lat] = p || [obj.lon, obj.lat];
  let html = '';
  if (tipo === 'lugares') {
    html = `${obj.img ? `<img src="${esc(obj.img)}" alt="${esc(obj.n)}" loading="lazy" />` : ''}
      <h2>${esc(obj.n)}</h2><p class="nota">${esc(obj.tipo)}${obj.img ? ' · foto: Wikimedia Commons' : ''}</p>
      ${obj.wiki ? `<p class="enlaces"><a href="${esc(obj.wiki)}" target="_blank" rel="noopener">Artículo en Wikipedia</a></p>` : ''}`;
  } else if (tipo === 'comercios') {
    html = `<h2>${esc(obj.n || 'Local sin nombre')}</h2>
      ${cifras([
        ['Fuente', obj.src === 'habilitacion' ? 'Habilitación GCBA' : 'OpenStreetMap'],
        ['Rubro', (obj.r || []).join(', ') || '—'],
        ['Superficie', obj.sup ? `${fmt.format(obj.sup)} m²` : '—'],
        ['Habilitado', obj.fecha || '—'],
      ], obj.dir ? esc(obj.dir) : '')}`;
  } else if (tipo === 'edificio') {
    const smp = String(obj.s || '').split('-').map((x) => x.trim().toUpperCase().replace(/^0+/, '') || '0').join('-');
    const parcela = obj.s && estado.ciudad.parcelas?.[smp];
    const locales = (estado.ciudad.habilitaciones || []).filter((h) => h.smp === smp);
    html = `<h2>${esc(parcela?.calle || 'Edificio')}</h2>
      ${cifras([
        ['Altura', `${fmt1.format(obj.h)} m`],
        ['Pisos (aprox.)', fmt.format(Math.max(1, Math.round(obj.h / 2.9)))],
        ['Parcela (SMP)', obj.s || '—'],
        ['Uso relevado', parcela?.usos?.join(', ') || '—'],
      ], parcela ? `Relevamiento de Usos del Suelo ${esc(parcela.fecha?.slice(0, 4) || '')}${parcela.nombres?.length ? ' · ' + esc(parcela.nombres.join(', ')) : ''}. Altura: Tejido Urbano GCBA.` : 'Altura: Tejido Urbano GCBA (fotogrametría).')}
      ${locales.length ? `<h2 style="margin-top:12px">Locales habilitados acá</h2><ul class="lista">${locales.slice(0, 8).map((l) => `<li><span>${esc(l.n)}</span><span>${l.sup ? fmt.format(l.sup) + ' m²' : ''}</span></li>`).join('')}</ul>` : ''}`;
  }
  el.innerHTML = html + enlacesMapa(lon, lat);
  el.hidden = false;
}

// ---------- Cambio automático de barrio al moverse ----------
let temporizadorZona = null;
let ultimoBarrioAvisado = null;

function dentroPoligono(lon, lat, anillo) {
  let adentro = false;
  for (let i = 0, j = anillo.length - 1; i < anillo.length; j = i++) {
    const [xi, yi] = anillo[i];
    const [xj, yj] = anillo[j];
    if ((yi > lat) !== (yj > lat) && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) adentro = !adentro;
  }
  return adentro;
}

/** Zona bajo el centro de la cámara: primero por polígono oficial de barrio, si no por el recuadro de cada zona. */
function zonaBajo(lon, lat) {
  const conDatos = new Map(estado.regiones.ciudades.map((c) => [c.id, c]));
  const barrio = estado.barrios.find((b) => b.contorno && dentroPoligono(lon, lat, b.contorno));
  if (barrio) return { id: barrio.id, nombre: barrio.nombre, zona: conDatos.get(barrio.id) };
  const z = estado.regiones.ciudades.find(({ zona: { bbox: q } }) => lon >= q[0] && lon <= q[2] && lat >= q[1] && lat <= q[3]);
  return z ? { id: z.id, nombre: z.zona.nombre, zona: z } : null;
}

function vigilarZona() {
  clearTimeout(temporizadorZona);
  temporizadorZona = setTimeout(() => {
    const vs = estado.vs;
    if (!estado.regiones || !vs || vs.zoom < 12 || estado.cambiando) return;
    const z = zonaBajo(vs.longitude, vs.latitude);
    if (!z || z.id === estado.vista) return;
    if (z.zona) {
      ultimoBarrioAvisado = z.id;
      cambiarVista(z.id, { volar: false }).then(() => aviso(`Nuevo barrio · ${z.zona.zona.nombre}${z.zona.nombre !== 'Buenos Aires' ? ', ' + z.zona.nombre : ''}`));
    } else if (ultimoBarrioAvisado !== z.id) {
      ultimoBarrioAvisado = z.id;
      aviso(`${z.nombre} · todavía sin datos, está en la cola de generación`);
    }
  }, 500);
}

let temporizadorAviso = null;
function aviso(texto) {
  const el = $('#aviso');
  el.textContent = texto;
  el.classList.add('visible');
  clearTimeout(temporizadorAviso);
  temporizadorAviso = setTimeout(() => el.classList.remove('visible'), 2600);
}

// ---------- Pestañas (barra de íconos) ----------
function abrirPestana(id) {
  estado.pestana = id;
  document.querySelectorAll('#rail button').forEach((b) => b.setAttribute('aria-current', String(b.dataset.tab === id)));
  document.querySelectorAll('.pestana').forEach((p) => { p.hidden = p.dataset.pestana !== id; });
  try { localStorage.setItem('esquina.pestana', id); } catch (_) { /* sin almacenamiento */ }
}
document.querySelectorAll('#rail button[data-tab]').forEach((b) => b.addEventListener('click', () => abrirPestana(b.dataset.tab)));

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
  // Si ya está armado con las mismas zonas, solo se actualiza la selección (no se rearma: no salta).
  const sel = $('#ir-barrio');
  if (sel && Number(sel.dataset.n) === estado.regiones.ciudades.length) {
    sel.value = estado.vista === 'pais' ? '' : estado.vista;
    $('#ir-pais').setAttribute('aria-pressed', String(estado.vista === 'pais'));
    return;
  }
  const ciudades = estado.regiones.ciudades.slice().sort((a, b) => a.zona.nombre.localeCompare(b.zona.nombre));
  nav.innerHTML = `<button aria-pressed="${estado.vista === 'pais'}" id="ir-pais">${esc(estado.regiones.pais.nombre)}</button>
    <select id="ir-barrio" aria-label="Elegir barrio o ciudad" data-n="${ciudades.length}">
      <option value="">Elegir barrio o ciudad (${ciudades.length})</option>
      ${[...new Set(ciudades.map((c) => c.grupo || c.nombre))].sort().map((g) => `<optgroup label="${esc(g)}">${ciudades.filter((c) => (c.grupo || c.nombre) === g)
    .map((c) => `<option value="${c.id}" ${estado.vista === c.id ? 'selected' : ''}>${esc(c.zona.nombre)}${c.nombre !== 'Buenos Aires' && !c.zona.nombre.includes(c.nombre) ? ' · ' + esc(c.nombre) : ''}</option>`).join('')}</optgroup>`).join('')}
    </select>`;
  $('#ir-pais').addEventListener('click', () => cambiarVista('pais'));
  $('#ir-barrio').addEventListener('change', (e) => e.target.value && cambiarVista(e.target.value));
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
  pintarAjustes();
  $('#leyenda').innerHTML = tipo === 'pais'
    ? `<span><i class="muestra" style="background: rgb(${COLORES.auto.join(',')})"></i>vehículos (TMDA)</span><span><i class="muestra" style="background:#fff"></i>noticias</span>`
    : ['peaton', 'auto', 'colectivo'].map((m) => `<span><i class="muestra" style="background: rgb(${COLORES[m].join(',')})"></i>${{ peaton: 'peatones', auto: 'autos', colectivo: 'colectivos' }[m]}</span>`).join('');
}

function pintarAjustes() {
  const aj = $('#lista-ajustes');
  const opciones = (clave, pares) => `<select data-ajuste="${clave}">${pares.map(([v, t]) => `<option value="${v}" ${estado.ajustes[clave] === v ? 'selected' : ''}>${t}</option>`).join('')}</select>`;
  aj.innerHTML = `
    <label class="ajuste"><span>Tema</span>${opciones('tema', [['auto', 'Automático'], ['claro', 'Claro'], ['oscuro', 'Oscuro']])}</label>
    <label class="ajuste"><span>Fondo del mapa</span>${opciones('fondo', [['maqueta', 'Maqueta'], ['satelite', 'Satélite']])}</label>
    <label class="ajuste"><span>Calidad</span>${opciones('calidad', [['auto', 'Automática'], ['alta', 'Alta'], ['liviana', 'Liviana']])}</label>
    <label class="capa"><input type="checkbox" data-ajuste="cenital" ${estado.ajustes.cenital ? 'checked' : ''}/>Vista cenital (desde arriba)</label>
    <p class="nota">Los ajustes se guardan en este navegador. Con calidad automática, si la compu va lenta se usan menos agentes y menos resolución.</p>
    <button class="primario" id="ver-guia" type="button">Ver la guía de uso</button>`;
  aj.querySelectorAll('[data-ajuste]').forEach((el) => el.addEventListener('change', () => {
    const k = el.dataset.ajuste;
    estado.ajustes[k] = el.type === 'checkbox' ? el.checked : el.value;
    guardarAjustes();
    aplicarAjustes(k);
  }));
  $('#ver-guia').addEventListener('click', () => $('#bienvenida').showModal());
}

function aplicarAjustes(clave) {
  document.documentElement.dataset.theme = estado.ajustes.tema;
  if (!clave || clave === 'calidad') {
    if (estado.ajustes.calidad === 'liviana') activarLiviano(true);
    else if (estado.ajustes.calidad === 'alta') activarLiviano(false);
  }
  if (clave === 'cenital') mapa.setProps({ initialViewState: { ...estado.vs, pitch: estado.ajustes.cenital ? 0 : 50, transitionDuration: 600 } });
  pintarAtribucion();
}

function pintarAtribucion() {
  const fuentes = estado.vista === 'pais'
    ? 'INDEC Censo 2022 · Vialidad Nacional TMDA · SUBE · Georef · titulares de medios (enlaces a la fuente)'
    : 'Datos: © colaboradores de OpenStreetMap (ODbL) · <a href="https://openfreemap.org" target="_blank" rel="noopener">OpenFreeMap</a> · © OpenMapTiles · GCBA Tejido Urbano · INDEC Censo 2022 · Open-Meteo';
  const fondo = estado.ajustes.fondo === 'satelite' ? BASES.satelite.atribucion : 'Tierra: Natural Earth';
  $('#atribucion').innerHTML = [fondo, fuentes].filter(Boolean).join(' · ');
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
      ['Edificios 3D', c.nEdificios ? fmt.format(c.nEdificios) : 'al acercarte'],
      ['Comercios (OSM)', fmt.format(c.comercios.length)],
    ], [
      cl ? `Ahora: ${cl.descripcion}, ${fmt1.format(cl.temperatura)} °C${r.factorClima < 1 ? ' (con lluvia sale menos gente: peatones × ' + r.factorClima + ')' : ''}.` : '',
      c.contexto?.poblacion ? `${c.contexto.departamento}: ${fmt.format(c.contexto.poblacion)} habitantes (Censo 2022).` : '',
      `${fmt.format(r.lineas)} recorridos de colectivo. Simulación de ${c.cfg.simulacion.ventana_s / 60} min calculada en ${fmt.format(r.ms)} ms en tu navegador.`,
    ].filter(Boolean).join(' '));
  }
  pintarNoticias();
  pintarDatos();
}

function pintarDatos() {
  const act = estado.actualizado || {};
  const nombres = { noticias: 'Noticias', clima: 'Clima', sube: 'SUBE', ciudades: 'OpenStreetMap (barrios)', pais: 'Censo y rutas' };
  $('#datos').innerHTML = `<h2>Datos y actualización</h2>
    <ul class="lista">${Object.entries(nombres).map(([k, n]) => `<li><span>${n}</span><span>${haceCuanto(act[k])}</span></li>`).join('')}</ul>
    <p class="nota">El repositorio se actualiza solo con GitHub Actions. Cada corrida verifica los datos con controles de calidad.</p>
    <p class="enlaces"><a href="https://github.com/theotrosman/esquina/blob/main/docs/reporte.md" target="_blank" rel="noopener">Reporte de datos con gráficos</a> ·
    <a href="#" id="ver-fuentes-2">Fuentes y método</a></p>
    <p class="nota">${fmt.format(estado.regiones.ciudades.length)} zonas con datos · ${fmt.format(estado.barrios.length)} barrios y partidos en el índice.</p>`;
  $('#ver-fuentes-2').addEventListener('click', (e) => { e.preventDefault(); $('#ver-fuentes').click(); });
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
async function cambiarVista(id, opciones = {}) {
  estado.cambiando = true;
  estado.vista = id;
  if (opciones.volar !== false) estado.tiempo = 0; // al moverse entre barrios el reloj no vuelve a cero
  estado.extra = {};
  estado.filtroNoticias = null;
  estado.ciencia = null;
  $('#ficha').hidden = true;
  $('#resultados').innerHTML = '';
  $('#buscar').placeholder = id === 'pais' ? 'Buscar barrio, partido o dirección…' : 'Dirección (Santa Fe 3200), esquina (Santa Fe y Malabia), lugar…';
  pintarVistas();
  $('#analizar-pais').hidden = id !== 'pais';
  if (id === 'pais') {
    $('#analisis').hidden = true;
    volar(VISTA_PAIS);
  } else {
    const cfg = estado.regiones.ciudades.find((c) => c.id === id);
    const [o, s, e, n] = cfg.zona.bbox;
    if (opciones.volar !== false) volar({ longitude: (o + e) / 2, latitude: (s + n) / 2, zoom: cfg.vista?.zoom ?? 15, pitch: cfg.vista?.pitch ?? 50, bearing: -20 });
    if (!estado.ciudad || estado.ciudad.cfg.id !== id) {
      // La zona que deja de ser activa sigue dibujándose como vecina.
      if (estado.ciudad) zonasCargadas.set(estado.ciudad.cfg.id, estado.ciudad);
      const yaCargada = zonasCargadas.get(id);
      if (yaCargada && yaCargada.porModo?.peaton?.n) {
        // Ya estaba dibujada como vecina con su simulación: el cambio es instantáneo.
        zonasCargadas.delete(id);
        estado.ciudad = yaCargada;
        pedir('ciudad', { ciudad: id, franja: estado.franja }).catch(() => {}); // el worker la marca activa (reusa la simulación)
      } else {
        cargando('Simulando peatones, autos y colectivos…');
        const datos = prepararZona(await pedir('ciudad', { ciudad: id, franja: estado.franja }));
        if (yaCargada?.bloquesEdificios) datos.bloquesEdificios = yaCargada.bloquesEdificios;
        zonasCargadas.delete(id);
        estado.ciudad = datos;
        cargando(null);
        medirYAjustar();
      }
      if (estado.liviano || estado.ajustes.calidad === 'liviana') activarLiviano(true);
    }
    if (estado.modo === 'ciencia') correrCiencia(); else pintarCiencia();
    pintarRubros();
    $('#analisis').hidden = false;
  }
  pintarCapas();
  pintarEstado();
  pintarAtribucion();
  estado.cambiando = false;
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
    abrirPestana('noticias');
    estado.filtroNoticias = info.object;
    pintarNoticias();
    $('#noticias').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    return;
  }
  if (info.layer?.id === 'barrios-nombres' && info.object) return irA({ tipo: 'barrio', n: info.object.nombre, p: [info.object.lon, info.object.lat], ref: info.object });
  if (estado.vista === 'pais' || !info.coordinate) return;
  if (estado.modo === 'comparar') return compararEn(info.coordinate[0], info.coordinate[1]);
  if (estado.modo === 'escenario') return escenarioEn(info.coordinate[0], info.coordinate[1]);
  if (info.layer && ['lugares', 'comercios', 'locales-rubro'].includes(info.layer.id.split(':').pop()) && info.object) {
    mostrarFicha(info.layer.id.split(':').pop() === 'lugares' ? 'lugares' : 'comercios', info.object);
  } else {
    const ed = edificioEnBinario(info.coordinate[0], info.coordinate[1], estado.ciudad?.bloquesEdificios);
    if (ed) mostrarFicha('edificio', ed, info.coordinate);
  }
  if (estado.extra.rubro) evaluar(info.coordinate[0], info.coordinate[1]);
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
    aplicarAjustes();
    cargando('Cargando el mapa de Argentina…');
    // La tierra (80 KB) se espera antes de dibujar: así nunca se ve un océano vacío al entrar.
    const mundo = fetch('data/mundo.json').then((r) => r.json()).then((m) => { estado.mundo = m.paises; }).catch(() => {});
    let barrios;
    [estado.regiones, estado.actualizado, barrios] = await Promise.all([
      fetch('data/regiones.json').then((r) => r.json()),
      fetch('data/estado.json').then((r) => (r.ok ? r.json() : {})).catch(() => ({})),
      fetch('data/barrios.json').then((r) => (r.ok ? r.json() : { barrios: [] })).catch(() => ({ barrios: [] })),
    ]);
    estado.barrios = barrios.barrios;
    cargando('Calculando el tránsito de las rutas…');
    estado.pais = await pedir('pais');
    estado.pais.noticiasPuntos = agruparNoticias(estado.pais.noticias?.items || [], 'pais');
    cargando(null);
    pintarVistas();
    pintarCapas();
    pintarEstado();
    pintarAtribucion();
    const inicial = new URLSearchParams(location.search).get('vista');
    await mundo;
    const zonaInicial = inicial && inicial !== 'pais' && estado.regiones.ciudades.find((c) => c.id === inicial);
    if (zonaInicial) {
      // Con un barrio en el enlace, la cámara arranca ahí (sin volar desde el país).
      const [o, s, e, n] = zonaInicial.zona.bbox;
      mapa.setProps({ initialViewState: { longitude: (o + e) / 2, latitude: (s + n) / 2, zoom: zonaInicial.vista?.zoom ?? 15, pitch: 50, bearing: -20 } });
      cambiarVista(inicial, { volar: false });
    }
    $('#buscar').placeholder = 'Buscar barrio o partido…';
    let vista = false;
    try { vista = localStorage.getItem('esquina.guia') === 'vista'; } catch (_) { /* sin almacenamiento */ }
    if (!vista) {
      $('#bienvenida').showModal();
      try { localStorage.setItem('esquina.guia', 'vista'); } catch (_) { /* sin almacenamiento */ }
    }
    $('#btn-ayuda').addEventListener('click', () => $('#bienvenida').showModal());
    cambiarModo('explorar');
    let guardada = 'explorar';
    try { guardada = localStorage.getItem('esquina.pestana') || 'explorar'; } catch (_) { /* sin almacenamiento */ }
    abrirPestana(guardada);
    // Los barrios nuevos que va generando el pipeline aparecen sin recargar la página.
    setInterval(async () => {
      const r = await fetch('data/regiones.json', { cache: 'no-store' }).then((x) => x.json()).catch(() => null);
      if (r && r.ciudades.length !== estado.regiones.ciudades.length) {
        const nuevos = r.ciudades.length - estado.regiones.ciudades.length;
        estado.regiones.ciudades = r.ciudades;
        pintarVistas();
        if (nuevos > 0) aviso(`${nuevos} ${nuevos === 1 ? 'zona nueva disponible' : 'zonas nuevas disponibles'}`);
      }
    }, 5 * 60 * 1000);
    requestAnimationFrame(cuadro);
  } catch (e) {
    cargando('Error: ' + e.message);
    console.error(e);
  }
}());
