// Constructores de capas deck.gl con nivel de detalle por zoom: lo pesado (edificios, etiquetas,
// agentes 3D) solo se crea cuando estás cerca, así el mapa se mantiene fluido.
/* global deck */

import { colorAltura } from './preparar.js';

const {
  TileLayer, BitmapLayer, PathLayer, ScatterplotLayer, ColumnLayer, ArcLayer, HeatmapLayer,
  TripsLayer, SolidPolygonLayer, TextLayer, SimpleMeshLayer,
} = deck;

export const COLORES = {
  peaton: [79, 209, 197],
  auto: [242, 177, 52],
  auto_denso: [255, 236, 200],
  colectivo: [255, 90, 122],
  poblacion: [79, 209, 197],
  calle: [120, 130, 145],
  noticia: [255, 255, 255],
};

// Paleta de maqueta.
export const MAQUETA = {
  suelo: [62, 68, 80],
  manzana: [226, 216, 194],
  parque: [134, 186, 108],
  calle: [92, 98, 112],
  edificioBajo: [246, 241, 231],
  edificioAlto: [214, 222, 236],
  arbol: [[86, 158, 82], [104, 170, 88], [72, 140, 76], [122, 176, 92]],
};

export const COLOR_LUGAR = {
  shopping: [255, 90, 122],
  emblematico: [242, 177, 52],
  museo: [190, 150, 255],
  historico: [210, 180, 120],
  parque: [110, 200, 120],
  cultura: [190, 150, 255],
  educacion: [120, 170, 255],
  salud: [255, 120, 120],
  culto: [170, 170, 170],
  mercado: [242, 177, 52],
};

// Presupuesto de bloques de edificios NUEVOS por cuadro. Triangular los techos corre en el hilo
// principal; si un barrio entero aparece de golpe, la pantalla se congela. Así aparece de a poco.
let presupuestoBloques = 3;
let bloquesPrevios = new Set();
let bloquesAhora = new Set();
export function iniciarCuadro() {
  presupuestoBloques = 3;
  bloquesPrevios = bloquesAhora;
  bloquesAhora = new Set();
}

// Las capas planas (suelo, manzanas, calles…) se dibujan en orden y sin escribir profundidad:
// así no compiten entre sí en la placa de video (eso producía el parpadeo gris al moverse).
export const PLANO = { depthWriteEnabled: false, depthCompare: 'always' };

// Umbrales de zoom (nivel de detalle).
export const LOD = {
  nada: 12.3,            // más lejos que esto, en vista barrio no se dibuja nada (solo el contorno)
  edificios: 14.2,
  edificiosVecinas: 15.3, // en las zonas vecinas, los edificios propios aparecen más cerca
  lugares: 14.6,         // puntos de lugares importantes
  etiquetasAvenidas: 15.6,
  etiquetasLugares: 16.0,
  etiquetasCalles: 16.4,
  comercios: 16.3,
  arboles: 15.4,
  agentes3D: 16.6,
  agentes: 13.6,      // más lejos no se dibuja gente ni autos: solo terreno
  potencial: 15,
};

export const BASES = {
  satelite: {
    url: 'https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless_3857/default/g/{z}/{y}/{x}.jpg',
    maxZoom: 14,
    tinte: [150, 155, 165],
    atribucion: '<a href="https://s2maps.eu" target="_blank" rel="noopener">Sentinel-2 cloudless 2016</a> por EOX IT Services GmbH (contiene datos modificados de Copernicus Sentinel)',
  },
  // Sin mosaicos de terceros: la ciudad se dibuja con sus propias calles y edificios.
  oscuro: { url: null, atribucion: '' },
};


export function capaBase(tipo) {
  const b = BASES[tipo];
  if (!b.url) return null;
  return new TileLayer({
    id: 'base-' + tipo,
    data: b.url,
    minZoom: 0,
    maxZoom: b.maxZoom,
    tileSize: 256,
    maxRequests: 12,
    renderSubLayers: (props) => {
      const [[w, s], [e, n]] = props.tile.boundingBox;
      return new BitmapLayer(props, { data: null, image: props.data, bounds: [w, s, e, n], tintColor: b.tinte });
    },
  });
}

function viajes(id, data, tiempo, { color, ancho = 2, estela = 30, visible = true, opacidad = 1 }) {
  // Datos binarios (barrios): arreglos planos armados en el worker; el objeto se arma una sola vez.
  const binario = data && data.inicios;
  return new TripsLayer({
    id,
    data: binario
      ? (data.datosDeck ||= {
        length: data.n,
        startIndices: data.inicios,
        attributes: { getPath: { value: data.pos, size: 2 }, getTimestamps: { value: data.t, size: 1 } },
      })
      : data,
    visible: visible && (!binario || data.n > 0),
    ...(binario ? { _pathType: 'open' } : { getPath: (d) => d.camino, getTimestamps: (d) => d.tiempos }),
    getColor: typeof color === 'function' ? color : () => color,
    opacity: opacidad,
    widthMinPixels: ancho,
    capRounded: true,
    jointRounded: false,
    fadeTrail: true,
    trailLength: estela,
    currentTime: tiempo,
  });
}

// ---------------------------------------------------------------- país
export function capasPais(d, tiempo, activas, zoom) {
  const maxPob = d.deps.departamentos[0]?.poblacion || 1;
  const capas = [
    new PathLayer({
      id: 'rutas',
      data: d.troncales,
      visible: activas.rutas,
      getPath: (t) => t.c,
      getColor: (t) => [...COLORES.auto, Math.min(200, 40 + Math.log10(t.v) * 35)],
      widthUnits: 'pixels',
      getWidth: (t) => Math.max(0.6, Math.log10(t.v) - 2.4),
      _pathType: 'open',
      pickable: true,
    }),
    viajes('vehiculos', d.viajes, tiempo, {
      color: (v) => COLORES[v.modo],
      ancho: zoom > 7 ? 3 : 2,
      estela: 14,
      visible: activas.vehiculos && zoom >= 4.5,
    }),
    new ColumnLayer({
      id: 'poblacion',
      data: d.deps.departamentos,
      visible: activas.poblacion && zoom < 6, // más cerca serían discos gigantes
      diskResolution: 12,
      radius: 7000,
      extruded: true,
      getPosition: (x) => [x.lon, x.lat],
      getElevation: (x) => x.poblacion * 0.12,
      getFillColor: (x) => [...COLORES.poblacion, 60 + 180 * Math.sqrt(x.poblacion / maxPob)],
      pickable: true,
    }),
  ];
  if (activas.gravedad) {
    capas.push(new ArcLayer({
      id: 'gravedad',
      data: d.gravedad,
      getSourcePosition: (p) => p.o,
      getTargetPosition: (p) => p.d,
      getSourceColor: [255, 90, 122, 160],
      getTargetColor: [79, 209, 197, 160],
      getWidth: (p) => 0.5 + p.relativo * 5,
      getHeight: 0.4,
      pickable: true,
    }));
  }
  if (activas.noticias && d.noticiasPuntos?.length && zoom < 6) capas.push(...capasNoticias(d.noticiasPuntos, tiempo, 'pais'));
  return capas;
}

// ---------------------------------------------------------------- noticias
function capasNoticias(puntos, tiempo, escala) {
  const pulso = 0.5 + 0.5 * Math.sin(tiempo / (escala === 'pais' ? 3 : 20));
  return [
    new ScatterplotLayer({
      id: 'noticias-halo',
      data: puntos,
      getPosition: (p) => [p.lon, p.lat],
      getRadius: (p) => p.radio * (1 + 0.6 * pulso),
      radiusUnits: 'meters',
      radiusMinPixels: 6,
      radiusMaxPixels: escala === 'pais' ? 60 : 26,
      filled: false,
      stroked: true,
      getLineColor: [255, 255, 255, 120 * (1 - pulso) + 40],
      lineWidthMinPixels: 1.5,
      parameters: { depthCompare: 'always' },
      updateTriggers: { getRadius: pulso, getLineColor: pulso },
    }),
    new ScatterplotLayer({
      id: 'noticias',
      data: puntos,
      getPosition: (p) => [p.lon, p.lat],
      getRadius: (p) => p.radio * 0.45,
      radiusUnits: 'meters',
      radiusMinPixels: 4,
      radiusMaxPixels: escala === 'pais' ? 24 : 10,
      getFillColor: [255, 255, 255, 235],
      stroked: true,
      getLineColor: [11, 13, 16],
      lineWidthMinPixels: 1,
      pickable: true,
      parameters: { depthCompare: 'always' },
    }),
  ];
}

// ---------------------------------------------------------------- ciudad
export function capasCiudad(d, tiempo, activas, extra, vista) {
  const z = vista.zoom || 0;
  const e = d.entorno || { suelo: [], manzanas: [], parques: [], arboles: [] };
  const plano = (id, data, color) => new SolidPolygonLayer({
    id, data, getPolygon: (x) => x.c || [[x[0], x[1]], [x[2], x[1]], [x[2], x[3]], [x[0], x[3]]], getFillColor: color, extruded: false, parameters: PLANO,
    updateTriggers: { getFillColor: color.join(',') },
  });
  const capas = [
    plano('manzanas', e.manzanas, activas.oscuro ? OSCURO.manzana : MAQUETA.manzana),
    plano('parques', e.parques, activas.oscuro ? OSCURO.parque : MAQUETA.parque),
    new PathLayer({
      id: 'calles',
      data: d.calles,
      visible: activas.calles,
      getPath: (c) => c.c,
      getColor: (c) => (activas.oscuro ? (c.t === 'footway' ? [40, 46, 56, 255] : OSCURO.calle) : c.t === 'footway' ? [200, 190, 170, 120] : [...MAQUETA.calle, 255]),
      updateTriggers: { getColor: activas.oscuro },
      widthUnits: 'meters',
      getWidth: (c) => (c.t === 'primary' || c.t === 'secondary' ? 7 : c.t === 'footway' ? 1.5 : 4),
      widthMinPixels: 0.5,
      _pathType: 'open',
      parameters: PLANO,
    }),
  ];

  if (activas.edificios && d.bloquesEdificios && z >= (vista.vecina ? LOD.edificiosVecinas : LOD.edificios)) {
    for (const b of d.bloquesEdificios) {
      if (!vista.limites || !cruza(b.bbox, vista.limites)) continue;
      if (vista.excluir?.length && enAlguna(centro(b.bbox), vista.excluir)) continue; // ya lo dibuja otra zona
      if (!bloquesPrevios.has(b)) {
        if (presupuestoBloques <= 0) continue; // entra en un cuadro próximo
        presupuestoBloques--;
      }
      bloquesAhora.add(b);
      capas.push(capaEdificios('edificios-' + b.id, b, z, activas.alturas));
    }
  }
  if (activas.arboles && e.arboles.length && z >= LOD.arboles) {
    const clave = (vista.excluir || []).map((b) => b.join(',')).join('|');
    if (e.claveArboles !== clave) {
      e.claveArboles = clave;
      e.arbolesPropios = clave ? e.arboles.filter((a) => !enAlguna(a.p, vista.excluir)) : e.arboles;
      e.arbolesMitad = e.arbolesPropios.filter((_, i) => i % 2 === 0);
    }
    capas.push(capaArboles(z >= 16.8 ? e.arbolesPropios : e.arbolesMitad));
  }
  if (activas.calor) {
    capas.push(new HeatmapLayer({
      id: 'calor',
      data: d.calor,
      getPosition: (x) => x.p,
      getWeight: (x) => (x.modo === 'peaton' ? x.w : x.w * 0.3),
      radiusPixels: 28,
      intensity: 1,
      threshold: 0.04,
      colorRange: [[79, 209, 197, 0], [79, 209, 197, 70], [79, 209, 197, 150], [242, 177, 52, 190], [255, 90, 122, 220], [255, 255, 255, 240]],
      parameters: PLANO,
    }));
  }
  if (extra.candidatos && activas.potencial && z >= LOD.potencial) {
    capas.push(new ScatterplotLayer({
      id: 'potencial',
      data: extra.candidatos,
      getPosition: (c) => c.p,
      getRadius: (c) => 4 + c.indice / 12,
      radiusUnits: 'meters',
      radiusMinPixels: 2,
      radiusMaxPixels: 5,
      opacity: 0.55,
      parameters: PLANO,
      getFillColor: (c) => [242, 177, 52, 30 + c.indice * 2],
      updateTriggers: { getFillColor: [extra.rubro] },
    }));
  }

  // ---- Modo Locales: comercios por rubro y densidad comercial
  if (activas.locales && d.comerciosVisibles?.length) {
    if (z < 15.6) {
      capas.push(new HeatmapLayer({
        id: 'densidad-comercial',
        data: d.comerciosVisibles,
        getPosition: (c) => [c.lon, c.lat],
        radiusPixels: 45,
        intensity: 2.2,
        threshold: 0.05,
        colorRange: [[255, 220, 150, 0], [255, 200, 110, 70], [242, 160, 60, 130], [230, 100, 60, 180], [200, 50, 80, 220], [140, 30, 90, 240]],
        parameters: PLANO,
      }));
    }
    capas.push(new ScatterplotLayer({
      id: 'locales-rubro',
      data: d.comerciosVisibles,
      getPosition: (c) => [c.lon, c.lat],
      getRadius: 7,
      radiusUnits: 'meters',
      radiusMinPixels: 3.5,
      radiusMaxPixels: 10,
      stroked: true,
      lineWidthMinPixels: 0.8,
      getLineColor: [255, 255, 255, 220],
      getFillColor: (c) => COLOR_RUBRO[c.r?.[0]] || [150, 150, 150, 230],
      pickable: true,
      parameters: { depthCompare: 'always' },
    }));
  }

  // ---- Modo Transporte: recorridos de cada línea de colectivo
  if (activas.transporte && d.colectivos?.length) {
    capas.push(new PathLayer({
      id: 'recorridos',
      data: d.colectivos,
      getPath: (l) => l.c,
      getColor: (l) => colorLinea(l.ref),
      widthUnits: 'meters',
      getWidth: 5,
      widthMinPixels: 2.5,
      pickable: true,
      parameters: { depthCompare: 'always' },
    }));
  }

  // ---- Modo ¿Y si…?: calles cortadas y cómo se redistribuye el flujo
  if (extra.escenario) {
    capas.push(
      new PathLayer({
        id: 'calles-cortadas',
        data: extra.escenario.cortadas,
        getPath: (c) => c.c,
        getColor: [20, 20, 20, 255],
        widthUnits: 'meters',
        getWidth: 9,
        widthMinPixels: 4,
        parameters: { depthCompare: 'always' },
      }),
      new ScatterplotLayer({
        id: 'cambios-flujo',
        data: extra.escenario.cambios,
        getPosition: (c) => c.p,
        getRadius: (c) => 4 + Math.min(14, Math.sqrt(Math.abs(c.d)) * 1.6),
        radiusUnits: 'meters',
        radiusMinPixels: 2,
        getFillColor: (c) => (c.d > 0 ? [230, 70, 60, 210] : [60, 120, 230, 210]),
        parameters: { depthCompare: 'always' },
      }),
    );
  }

  // ---- Modo Comparar: marcadores A y B
  if (extra.comparar?.length) {
    capas.push(
      new ScatterplotLayer({
        id: 'comparar-puntos',
        data: extra.comparar,
        getPosition: (c) => c.p,
        getRadius: 10,
        radiusUnits: 'meters',
        radiusMinPixels: 9,
        stroked: true,
        lineWidthMinPixels: 2,
        getLineColor: [255, 255, 255],
        getFillColor: (c) => (c.etiqueta === 'A' ? [242, 177, 52] : [79, 160, 230]),
        parameters: { depthCompare: 'always' },
      }),
      new TextLayer({
        id: 'comparar-letras',
        data: extra.comparar,
        getPosition: (c) => c.p,
        getText: (c) => c.etiqueta,
        getSize: 13,
        getColor: [20, 20, 20],
        fontWeight: 700,
        fontFamily: 'IBM Plex Sans, system-ui, sans-serif',
        parameters: { depthCompare: 'always' },
      }),
    );
  }

  // Estelas: siempre; de cerca se afinan porque aparecen los modelos 3D.
  const cerca = z >= LOD.agentes3D;
  if (z >= LOD.agentes) capas.push(
    viajes('autos', d.porModo.auto, tiempo, { color: COLORES.auto, ancho: cerca ? 1.5 : 3, estela: cerca ? 12 : 25, visible: activas.autos, opacidad: cerca ? 0.5 : 1 }),
    // En Transporte las estelas van cortas y blancas: así se ve el color de cada línea por debajo.
    activas.transporte
      ? viajes('colectivos-transporte', d.porModo.colectivo, tiempo, { color: [255, 255, 255], ancho: 4, estela: 6, visible: activas.colectivos })
      : viajes('colectivos', d.porModo.colectivo, tiempo, { color: COLORES.colectivo, ancho: cerca ? 2 : 5, estela: cerca ? 15 : 35, visible: activas.colectivos, opacidad: cerca ? 0.5 : 1 }),
    viajes('peatones', d.porModo.peaton, tiempo, { color: COLORES.peaton, ancho: cerca ? 1 : 1.6, estela: cerca ? 20 : 60, visible: activas.peatones, opacidad: cerca ? 0.5 : 1 }),
  );
  if (cerca && extra.agentes3D?.length) capas.push(capaAgentes3D(extra.agentes3D, extra.cuadro));

  // En los bordes superpuestos, los nombres de calles y lugares los pone una sola zona.
  const claveEt = (vista.excluir || []).map((b) => b.join(',')).join('|');
  if (d.claveEtiquetas !== claveEt) {
    d.claveEtiquetas = claveEt;
    const fuera = (p) => !claveEt || !enAlguna(p, vista.excluir);
    d.etCalles = d.etiquetasCalles.filter((x) => fuera(x.p));
    d.etAvenidas = d.etCalles.filter((x) => x.av);
    d.lugTodos = d.lugaresTodos.filter((l) => fuera([l.lon, l.lat]));
    d.lugImportantes = d.lugTodos.filter((l) => l.imp >= 3);
  }
  // Lugares de referencia: los importantes primero, el resto al acercarse.
  if (activas.lugares && z >= LOD.lugares) {
    const lugares = z >= LOD.etiquetasLugares ? d.lugTodos : d.lugImportantes;
    const conEtiqueta = z >= LOD.etiquetasLugares ? lugares : [];
    capas.push(
      new ScatterplotLayer({
        id: 'lugares',
        data: lugares,
        getPosition: (l) => [l.lon, l.lat],
        getRadius: (l) => 6 + l.imp * 3,
        radiusUnits: 'meters',
        radiusMinPixels: 3,
        radiusMaxPixels: 9,
        stroked: true,
        getFillColor: (l) => [...(COLOR_LUGAR[l.tipo] || [200, 200, 200]), 230],
        getLineColor: [11, 13, 16],
        lineWidthMinPixels: 1,
        pickable: true,
        parameters: { depthCompare: 'always' },
      }),
      new TextLayer({
        id: 'lugares-etiquetas',
        data: conEtiqueta,
        getPosition: (l) => [l.lon, l.lat],
        getText: (l) => l.n,
        getSize: (l) => 11 + l.imp,
        getColor: [235, 237, 240],
        getPixelOffset: [0, -14],
        fontFamily: 'IBM Plex Sans, system-ui, sans-serif',
        fontWeight: 500,
        characterSet: 'auto',
        outlineWidth: 3,
        outlineColor: [11, 13, 16, 230],
        fontSettings: { sdf: true },
        billboard: true,
        parameters: { depthCompare: 'always' },
      }),
    );
  }

  if (activas.calles && z >= LOD.etiquetasAvenidas) {
    capas.push(new TextLayer({
      id: z >= LOD.etiquetasCalles ? 'calles-etiquetas' : 'avenidas-etiquetas',
      data: z >= LOD.etiquetasCalles ? d.etCalles : d.etAvenidas,
      getPosition: (e) => e.p,
      getText: (e) => e.n,
      getSize: (e) => (e.av ? 13 : 11),
      getColor: (e) => (e.av ? [230, 232, 235, 230] : [170, 178, 190, 220]),
      fontFamily: 'IBM Plex Sans, system-ui, sans-serif',
      characterSet: 'auto',
      outlineWidth: 3,
      outlineColor: [11, 13, 16, 220],
      fontSettings: { sdf: true },
      billboard: true,
      getPixelOffset: [0, -4],
      parameters: { depthCompare: 'always' },
    }));
  }

  if (!activas.oscuro) capas.push(new ScatterplotLayer({
    id: 'estaciones',
    data: d.estacionesConNombre,
    getPosition: (e) => [e.lon, e.lat],
    getRadius: 9,
    radiusUnits: 'meters',
    radiusMinPixels: 4,
    radiusMaxPixels: 11, // de cerca no se vuelven óvalos gigantes
    stroked: true,
    getFillColor: [11, 13, 16, 230],
    getLineColor: [230, 232, 235],
    lineWidthMinPixels: 1.5,
    pickable: true,
    parameters: { depthCompare: 'always' },
  }));

  if (extra.competidores && activas.competencia && !activas.oscuro) {
    capas.push(new ScatterplotLayer({
      id: 'competencia',
      data: extra.competidores,
      getPosition: (c) => [c.lon, c.lat],
      getRadius: 6,
      radiusUnits: 'meters',
      radiusMinPixels: 3,
      getFillColor: [255, 255, 255, 230],
      stroked: true,
      getLineColor: [11, 13, 16],
      lineWidthMinPixels: 1,
      pickable: true,
    }));
  }
  if (activas.lugares && z >= LOD.comercios && d.comerciosVisibles) {
    capas.push(new ScatterplotLayer({
      id: 'comercios',
      data: d.comerciosVisibles,
      getPosition: (c) => [c.lon, c.lat],
      getRadius: 2.5,
      radiusUnits: 'meters',
      radiusMinPixels: 2.5,
      getFillColor: (c) => (c.src === 'habilitacion' ? [190, 150, 255, 220] : [230, 232, 235, 200]),
      pickable: true,
      parameters: { depthCompare: 'always' },
    }));
  }
  if (activas.noticias && d.noticiasPuntos?.length) capas.push(...capasNoticias(d.noticiasPuntos, tiempo, 'ciudad'));
  if (extra.busqueda) {
    capas.push(new ScatterplotLayer({
      id: 'busqueda',
      data: [extra.busqueda],
      getPosition: (b) => b.p,
      getRadius: 9,
      radiusUnits: 'meters',
      radiusMinPixels: 6,
      stroked: true,
      getFillColor: [79, 209, 197, 255],
      getLineColor: [255, 255, 255],
      lineWidthMinPixels: 2,
      parameters: { depthCompare: 'always' },
    }));
  }
  if (extra.seleccion) {
    const s = extra.seleccion;
    capas.push(new ScatterplotLayer({
      id: 'seleccion',
      data: [{ p: s.p, r: s.radio }, { p: s.p, r: 5 }],
      getPosition: (x) => x.p,
      getRadius: (x) => x.r,
      radiusUnits: 'meters',
      filled: true,
      stroked: true,
      getFillColor: (x) => (x.r > 10 ? [242, 177, 52, 25] : [242, 177, 52, 255]),
      getLineColor: [242, 177, 52, 255],
      lineWidthMinPixels: 1.5,
      parameters: { depthCompare: 'always' },
    }));
  }
  return capas;
}

// ---------------------------------------------------------------- agentes 3D
// Una caja de 1 × 1 × 1 m (base en el piso) que se escala por tipo: persona, auto o colectivo.
function caja() {
  const caras = [
    [[0, 0, 1], [[-0.5, -0.5, 1], [0.5, -0.5, 1], [0.5, 0.5, 1], [-0.5, 0.5, 1]]],
    [[0, 0, -1], [[-0.5, -0.5, 0], [-0.5, 0.5, 0], [0.5, 0.5, 0], [0.5, -0.5, 0]]],
    [[1, 0, 0], [[0.5, -0.5, 0], [0.5, 0.5, 0], [0.5, 0.5, 1], [0.5, -0.5, 1]]],
    [[-1, 0, 0], [[-0.5, -0.5, 0], [-0.5, -0.5, 1], [-0.5, 0.5, 1], [-0.5, 0.5, 0]]],
    [[0, 1, 0], [[-0.5, 0.5, 0], [-0.5, 0.5, 1], [0.5, 0.5, 1], [0.5, 0.5, 0]]],
    [[0, -1, 0], [[-0.5, -0.5, 0], [0.5, -0.5, 0], [0.5, -0.5, 1], [-0.5, -0.5, 1]]],
  ];
  const pos = [];
  const nor = [];
  const tex = [];
  const idx = [];
  caras.forEach(([n, vs], i) => {
    for (const v of vs) { pos.push(...v); nor.push(...n); }
    tex.push(0, 0, 1, 0, 1, 1, 0, 1);
    const b = i * 4;
    idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
  });
  return {
    topology: 'triangle-list',
    attributes: {
      positions: { size: 3, value: new Float32Array(pos) },
      normals: { size: 3, value: new Float32Array(nor) },
      texCoords: { size: 2, value: new Float32Array(tex) },
    },
    indices: { size: 1, value: new Uint16Array(idx) },
  };
}
const MALLA = caja();
// [largo, ancho, alto] en metros (las personas, apenas exageradas para que se vean).
const TAMANO = { peaton: [0.8, 0.8, 2.0], auto: [4.4, 1.9, 1.5], colectivo: [12, 2.6, 3.2] };

function capaAgentes3D(agentes, cuadro) {
  return new SimpleMeshLayer({
    id: 'agentes-3d',
    data: agentes,
    mesh: MALLA,
    getPosition: (a) => a.p,
    getOrientation: (a) => [0, a.rumbo, 0],
    getScale: (a) => TAMANO[a.modo],
    getColor: (a) => COLORES[a.modo],
    material: { ambient: 0.55, diffuse: 0.7, shininess: 32 },
    updateTriggers: { getPosition: cuadro, getOrientation: cuadro, getScale: cuadro, getColor: cuadro },
  });
}

// ---------------------------------------------------------------- edificios por bloques
function centro(b) {
  return [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2];
}

function enAlguna(p, cajas) {
  return cajas.some((b) => p[0] >= b[0] && p[0] <= b[2] && p[1] >= b[1] && p[1] <= b[3]);
}

function cruza(a, b) {
  return a[0] <= b[2] && a[2] >= b[0] && a[1] <= b[3] && a[3] >= b[1];
}

function datosBloque(b, colores) {
  return {
    length: b.n,
    startIndices: b.inicios,
    attributes: {
      getPolygon: { value: b.pos, size: 2 },
      getElevation: { value: b.alt, size: 1 },
      getFillColor: { value: colores, size: 4, normalized: true },
    },
  };
}

function capaEdificios(id, b, z, porAltura = false) {
  // Datos binarios: posiciones, alturas y colores por vértice, armados en el worker.
  return new SolidPolygonLayer({
    id: id + (porAltura ? '-altura' : ''),
    // El objeto se arma una sola vez por bloque: si cambiara en cada cuadro, deck.gl reprocesaría
    // todos los edificios en cada cuadro.
    data: porAltura ? (b.datosDeckAltura ||= datosBloque(b, b.colAlt)) : (b.datosDeck ||= datosBloque(b, b.col)),
    _normalize: false,
    extruded: true,
    wireframe: false,
    material: { ambient: 0.55, diffuse: 0.55, shininess: 12, specularColor: [40, 40, 40] },
    opacity: Math.min(1, (z - LOD.edificios) / 0.6 + 0.15),
  });
}

// Árbol de maqueta: tronco fino + copa redonda (icosaedro subdividido una vez, casi una esfera).
// Una sola malla instanciada para todos los árboles: miles de árboles cuestan casi lo mismo que uno.
function mallaArbol() {
  const pos = [];
  const nor = [];
  const t = (1 + Math.sqrt(5)) / 2;
  let v = [[-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0], [0, -1, t], [0, 1, t], [0, -1, -t], [0, 1, -t], [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1]];
  let caras = [[0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11], [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8],
    [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9], [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1]];
  const unit = (p) => { const l = Math.hypot(...p); return p.map((c) => c / l); };
  v = v.map(unit);
  const medio = new Map();
  const m = (i, j) => {
    const k = i < j ? i + ',' + j : j + ',' + i;
    if (!medio.has(k)) { v.push(unit(v[i].map((c, n) => (c + v[j][n]) / 2))); medio.set(k, v.length - 1); }
    return medio.get(k);
  };
  caras = caras.flatMap(([a, b, c]) => { const ab = m(a, b); const bc = m(b, c); const ca = m(c, a); return [[a, ab, ca], [b, bc, ab], [c, ca, bc], [ab, bc, ca]]; });
  const R = 0.5;
  const CZ = 0.62;
  for (const cara of caras) {
    for (const i of cara) {
      pos.push(v[i][0] * R, v[i][1] * R, CZ + v[i][2] * R * 0.85);
      nor.push(...v[i]);
    }
  }
  // Tronco: prisma de 6 lados, de 0 a la base de la copa.
  const r = 0.06;
  for (let k = 0; k < 6; k++) {
    const a1 = (k / 6) * Math.PI * 2;
    const a2 = ((k + 1) / 6) * Math.PI * 2;
    const p1 = [Math.cos(a1) * r, Math.sin(a1) * r];
    const p2 = [Math.cos(a2) * r, Math.sin(a2) * r];
    const n1 = [Math.cos((a1 + a2) / 2), Math.sin((a1 + a2) / 2), 0];
    for (const q of [[...p1, 0], [...p2, 0], [...p2, 0.3], [...p1, 0], [...p2, 0.3], [...p1, 0.3]]) { pos.push(...q); nor.push(...n1); }
  }
  const n = pos.length / 3;
  return {
    topology: 'triangle-list',
    attributes: {
      positions: { size: 3, value: new Float32Array(pos) },
      normals: { size: 3, value: new Float32Array(nor) },
      texCoords: { size: 2, value: new Float32Array(n * 2) },
    },
    indices: { size: 1, value: Uint32Array.from({ length: n }, (_, i) => i) },
  };
}
const MALLA_ARBOL = mallaArbol();

function capaArboles(arboles) {
  return new SimpleMeshLayer({
    id: 'arboles-' + arboles.length,
    data: arboles,
    mesh: MALLA_ARBOL,
    getPosition: (a) => a.p,
    // Escala de maqueta: 4 a 9 m, para que no compitan con los edificios.
    getScale: (a) => { const h = Math.min(9, Math.max(4, a.h * 0.6)); return [h * 0.75, h * 0.75, h]; },
    getColor: (a) => MAQUETA.arbol[Math.floor(Math.abs(a.p[1] * 1e6)) % 4],
    material: { ambient: 0.6, diffuse: 0.5, shininess: 6 },
  });
}

/** Vista lejana de barrio: solo contornos y nombres de barrios, nada más (no se traba). */
export function capasLejos(barrios, cargados, zoom = 11) {
  return [
    new PathLayer({
      id: 'barrios-contorno',
      data: barrios.filter((b) => b.contorno),
      getPath: (b) => [...b.contorno, b.contorno[0]],
      getColor: (b) => (cargados.has(b.id) ? [242, 177, 52, 200] : [120, 130, 145, 120]),
      widthUnits: 'pixels',
      getWidth: 1.2,
    }),
    new TextLayer({
      id: 'barrios-nombres',
      data: zoom >= 10.5 ? barrios : [],
      getPosition: (b) => [b.lon, b.lat],
      getText: (b) => b.nombre,
      getSize: 12,
      getColor: (b) => (cargados.has(b.id) ? [242, 177, 52, 255] : [170, 178, 190, 200]),
      fontFamily: 'IBM Plex Sans, system-ui, sans-serif',
      characterSet: 'auto',
      outlineWidth: 3,
      outlineColor: [11, 13, 16, 220],
      fontSettings: { sdf: true },
      pickable: true,
    }),
  ];
}

// ---------------------------------------------------------------- base vectorial continua
// Tiles vectoriales de OpenStreetMap (OpenFreeMap, sin clave): se cargan solos los cuadraditos
// alrededor de la cámara y se descartan los lejanos. Así las calles, el agua, los parques y los
// edificios (con su altura de OSM) aparecen en cualquier lugar mientras te movés.
const ANCHO_VIA = { motorway: 12, trunk: 11, primary: 10, secondary: 8, tertiary: 6, minor: 4.5, service: 3, track: 2, path: 1.5, rail: 2 };
const PLANOS = new Set(['water', 'park', 'landcover', 'landuse', 'transportation']);

const OSCURO = { agua: [14, 30, 48, 255], parque: [22, 40, 32, 255], manzana: [30, 34, 42, 255], calle: [52, 58, 70, 255], piso: [20, 24, 31] };

function colorPlano(f, oscuro) {
  const p = f.properties;
  if (oscuro) {
    if (p.layerName === 'water') return OSCURO.agua;
    if (p.layerName === 'park' || (p.layerName === 'landcover' && ['grass', 'wood', 'farmland'].includes(p.class))) return OSCURO.parque;
    if (p.layerName === 'landuse' && ['residential', 'commercial', 'retail', 'industrial', 'railway'].includes(p.class)) return OSCURO.manzana;
    return [0, 0, 0, 0];
  }
  switch (p.layerName) {
    case 'water': return [92, 140, 190, 255];
    case 'park': return [...MAQUETA.parque, 255];
    // Todo opaco: con transparencia, mientras carga un tile se superponen el padre y el hijo y quedan parches.
    case 'landcover': return p.class === 'grass' || p.class === 'wood' || p.class === 'farmland' ? [...MAQUETA.parque, 255] : [0, 0, 0, 0];
    case 'landuse':
      if (p.class === 'residential' || p.class === 'commercial' || p.class === 'retail') return [...MAQUETA.manzana, 255];
      if (p.class === 'industrial' || p.class === 'railway') return [212, 206, 196, 255];
      if (p.class === 'cemetery' || p.class === 'pitch' || p.class === 'stadium') return [...MAQUETA.parque, 255];
      return [0, 0, 0, 0];
    default: return [0, 0, 0, 0];
  }
}

export function capaBaseVectorial(zonasConEdificios = [], { sinEdificios = false, oscuro = false, porAltura = false } = {}) {
  const clave = zonasConEdificios.map((b) => b.join(',')).join('|');
  return new deck.MVTLayer({
    id: 'base-vectorial',
    data: 'https://tiles.openfreemap.org/planet',
    minZoom: 7,             // también a escala regional: agua, uso del suelo y rutas principales
    maxZoom: 14,
    zoomOffset: -1,          // tiles un nivel más bajo: 4 veces menos pedidos
    maxRequests: 12,
    refinementStrategy: 'best-available', // mientras carga un tile se ve el de arriba: nunca hay huecos
    binary: false,
    maxCacheSize: 80,
    loadOptions: { mvt: { layers: ['water', 'park', 'landcover', 'landuse', 'transportation', 'building'] } },
    clave: [clave, sinEdificios, oscuro, porAltura].join('|'),
    updateTriggers: { renderSubLayers: [clave, sinEdificios, oscuro, porAltura].join('|') },
    renderSubLayers: (props) => {
      const feats = props.data || [];
      // Los tiles llegan en coordenadas locales del tile (0 a 1); `props` trae la matriz para ubicarlos.
      const [[tw, ts], [te, tn]] = props.tile.boundingBox;
      const aLonLat = (c) => [tw + c[0] * (te - tw), tn - c[1] * (tn - ts)];
      // Edificios de OSM solo fuera de las zonas que ya dibujan los suyos (Tejido Urbano, etc.).
      const fueraDeZona = (f) => {
        if (!zonasConEdificios.length) return true;
        const g = f.geometry.coordinates[0];
        const local = Array.isArray(g?.[0]?.[0]) ? g[0][0] : g?.[0];
        if (!local) return true;
        const c = aLonLat(local);
        return !zonasConEdificios.some((b) => c[0] >= b[0] && c[0] <= b[2] && c[1] >= b[1] && c[1] <= b[3]);
      };
      return [
        new deck.GeoJsonLayer({
          ...props,
          id: props.id + '-plano',
          data: feats.filter((f) => PLANOS.has(f.properties.layerName)),
          filled: true,
          stroked: true,
          pointType: 'circle',
          getPointRadius: 0,
          getFillColor: (f) => colorPlano(f, oscuro),
          getLineColor: (f) => (f.properties.layerName === 'transportation' ? (oscuro ? OSCURO.calle : f.properties.class === 'path' ? [210, 200, 180, 200] : [...MAQUETA.calle, 255]) : [0, 0, 0, 0]),
          lineWidthUnits: 'meters',
          getLineWidth: (f) => (f.properties.layerName === 'transportation' ? ANCHO_VIA[f.properties.class] || 3 : 0),
          lineWidthMinPixels: 0,
          parameters: PLANO,
        }),
        new deck.GeoJsonLayer({
          ...props,
          id: props.id + '-edificios',
          data: sinEdificios ? [] : feats.filter((f) => f.properties.layerName === 'building' && fueraDeZona(f)),
          extruded: true,
          filled: true,
          stroked: false,
          getElevation: (f) => f.properties.render_height || 6,
          getFillColor: (f) => {
            if (porAltura) return [...colorAltura(f.properties.render_height || 6), 255];
            const k = Math.min(1, (f.properties.render_height || 6) / 50);
            const a = MAQUETA.edificioBajo;
            const c = MAQUETA.edificioAlto;
            return [a[0] + (c[0] - a[0]) * k, a[1] + (c[1] - a[1]) * k, a[2] + (c[2] - a[2]) * k, 255];
          },
          material: { ambient: 0.55, diffuse: 0.55, shininess: 12, specularColor: [40, 40, 40] },
        }),
      ];
    },
  });
}

// ---------------------------------------------------------------- tierra (vista país, sin satélite)
export function capaTierra(paises) {
  return new SolidPolygonLayer({
    id: 'tierra',
    data: paises,
    getPolygon: (p) => p.c,
    getFillColor: (p) => (p.ar ? COLOR_TIERRA : [214, 206, 188]),
    extruded: false,
    parameters: PLANO,
  });
}

export function capaFronteras(paises) {
  return new PathLayer({
    id: 'fronteras',
    data: paises,
    getPath: (p) => p.c,
    getColor: [150, 140, 120, 200],
    widthUnits: 'pixels',
    getWidth: (p) => (p.ar ? 1.6 : 0.8),
    parameters: PLANO,
  });
}

// ---------------------------------------------------------------- piso continuo (de cerca)
// Debajo de los tiles va siempre un piso color tierra que cubre toda la pantalla: el agua la pintan
// los tiles con su contorno exacto. Así no aparecen huecos donde el contorno grueso del país no llega.
export const COLOR_TIERRA = [232, 223, 202];
export function capaPisoContinuo(limites, oscuro = false) {
  const [o, s, e, n] = limites;
  const mx = (e - o) * 0.5;
  const my = (n - s) * 0.5;
  return new SolidPolygonLayer({
    id: 'piso-continuo',
    data: [[[o - mx, s - my], [e + mx, s - my], [e + mx, n + my], [o - mx, n + my]]],
    getPolygon: (p) => p,
    getFillColor: oscuro ? OSCURO.piso : COLOR_TIERRA,
    updateTriggers: { getFillColor: oscuro },
    parameters: PLANO,
  });
}

// ---------------------------------------------------------------- colores de rubros y de líneas
export const COLOR_RUBRO = {
  cafe: [150, 100, 70, 235],
  farmacia: [60, 170, 110, 235],
  kiosco: [235, 190, 60, 235],
  gastronomia: [235, 120, 50, 235],
  indumentaria: [160, 100, 210, 235],
  estacion_servicio: [80, 120, 200, 235],
};

const PALETA_LINEAS = [[230, 80, 80], [70, 140, 220], [60, 170, 110], [235, 160, 40], [160, 90, 200], [40, 170, 180], [220, 100, 160], [120, 120, 120]];
export function colorLinea(ref) {
  let h = 0;
  for (const ch of String(ref)) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return [...PALETA_LINEAS[h % PALETA_LINEAS.length], 220];
}
