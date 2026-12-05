// Constructores de capas deck.gl con nivel de detalle por zoom: lo pesado (edificios, etiquetas,
// agentes 3D) solo se crea cuando estás cerca, así el mapa se mantiene fluido.
/* global deck */

const {
  TileLayer, BitmapLayer, PathLayer, ScatterplotLayer, ColumnLayer, ArcLayer, HeatmapLayer,
  TripsLayer, SolidPolygonLayer, TextLayer, SimpleMeshLayer, CollisionFilterExtension,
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

// Umbrales de zoom (nivel de detalle).
export const LOD = {
  edificios: 13.8,
  etiquetasCalles: 15.4,
  lugares: 13.5,
  etiquetasLugares: 14.6,
  agentes3D: 16.2,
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

const colision = new CollisionFilterExtension();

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
  return new TripsLayer({
    id,
    data,
    visible,
    getPath: (d) => d.camino,
    getTimestamps: (d) => d.tiempos,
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
      data: d.tramos,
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
      visible: activas.vehiculos,
    }),
    new ColumnLayer({
      id: 'poblacion',
      data: d.deps.departamentos,
      visible: activas.poblacion,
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
  if (activas.noticias && d.noticiasPuntos?.length) capas.push(...capasNoticias(d.noticiasPuntos, tiempo, 'pais'));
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
  const capas = [
    new PathLayer({
      id: 'calles',
      data: d.calles,
      visible: activas.calles,
      getPath: (c) => c.c,
      getColor: (c) => [...COLORES.calle, c.t === 'footway' ? 45 : 110],
      widthUnits: 'meters',
      getWidth: (c) => (c.t === 'primary' || c.t === 'secondary' ? 7 : c.t === 'footway' ? 1.5 : 4),
      widthMinPixels: 0.5,
      _pathType: 'open',
    }),
  ];

  if (activas.edificios && d.edificios?.length && z >= LOD.edificios) {
    capas.push(new SolidPolygonLayer({
      id: 'edificios',
      data: d.edificios,
      extruded: true,
      wireframe: false,
      getPolygon: (e) => e.c,
      getElevation: (e) => e.h,
      getFillColor: (e) => {
        const k = Math.min(1, e.h / 60);
        return [38 + 40 * k, 44 + 44 * k, 54 + 50 * k, 235];
      },
      material: { ambient: 0.45, diffuse: 0.6, shininess: 24, specularColor: [60, 64, 70] },
      // Al alejarse se desvanecen en vez de cortar de golpe.
      opacity: Math.min(1, (z - LOD.edificios) / 0.6 + 0.15),
    }));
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
      colorRange: [[16, 40, 48], [26, 90, 98], [47, 150, 150], [79, 209, 197], [190, 240, 230], [255, 255, 255]],
    }));
  }
  if (extra.candidatos && activas.potencial) {
    capas.push(new ScatterplotLayer({
      id: 'potencial',
      data: extra.candidatos,
      getPosition: (c) => c.p,
      getRadius: (c) => 4 + c.indice / 12,
      radiusUnits: 'meters',
      radiusMinPixels: 2,
      radiusMaxPixels: 7,
      opacity: z >= LOD.agentes3D ? 0.45 : 1,
      getFillColor: (c) => [242, 177, 52, 30 + c.indice * 2],
      updateTriggers: { getFillColor: [extra.rubro] },
    }));
  }

  // Estelas: siempre; de cerca se afinan porque aparecen los modelos 3D.
  const cerca = z >= LOD.agentes3D;
  capas.push(
    viajes('autos', d.porModo.auto, tiempo, { color: COLORES.auto, ancho: cerca ? 1.5 : 3, estela: cerca ? 12 : 25, visible: activas.autos, opacidad: cerca ? 0.5 : 1 }),
    viajes('colectivos', d.porModo.colectivo, tiempo, { color: COLORES.colectivo, ancho: cerca ? 2 : 5, estela: cerca ? 15 : 35, visible: activas.colectivos, opacidad: cerca ? 0.5 : 1 }),
    viajes('peatones', d.porModo.peaton, tiempo, { color: COLORES.peaton, ancho: cerca ? 1 : 1.6, estela: cerca ? 20 : 60, visible: activas.peatones, opacidad: cerca ? 0.5 : 1 }),
  );
  if (cerca && extra.agentes3D?.length) capas.push(capaAgentes3D(extra.agentes3D, extra.cuadro));

  // Lugares de referencia: los importantes primero, el resto al acercarse.
  if (activas.lugares && z >= LOD.lugares) {
    const lugares = z >= LOD.etiquetasLugares ? d.lugaresTodos : d.lugaresImportantes;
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
        data: lugares,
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
        extensions: [colision],
        collisionGroup: 'etiquetas',
        getCollisionPriority: (l) => l.imp * 10,
      }),
    );
  }

  if (activas.calles && z >= LOD.etiquetasCalles) {
    capas.push(new TextLayer({
      id: 'calles-etiquetas',
      data: d.etiquetasCalles,
      getPosition: (e) => e.p,
      getText: (e) => e.n,
      getAngle: (e) => e.a,
      getSize: (e) => (e.av ? 13 : 11),
      getColor: (e) => (e.av ? [230, 232, 235, 230] : [170, 178, 190, 220]),
      fontFamily: 'IBM Plex Sans, system-ui, sans-serif',
      characterSet: 'auto',
      outlineWidth: 3,
      outlineColor: [11, 13, 16, 220],
      fontSettings: { sdf: true },
      billboard: false,
      parameters: { depthCompare: 'always' },
      extensions: [colision],
      collisionGroup: 'calles',
      getCollisionPriority: (e) => (e.av ? 100 : 10) + e.largo / 100,
    }));
  }

  capas.push(new ScatterplotLayer({
    id: 'estaciones',
    data: d.estacionesConNombre,
    getPosition: (e) => [e.lon, e.lat],
    getRadius: 14,
    radiusUnits: 'meters',
    radiusMinPixels: 4,
    stroked: true,
    getFillColor: [11, 13, 16, 230],
    getLineColor: [230, 232, 235],
    lineWidthMinPixels: 1.5,
    pickable: true,
    parameters: { depthCompare: 'always' },
  }));

  if (extra.competidores) {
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
  if (activas.noticias && d.noticiasPuntos?.length) capas.push(...capasNoticias(d.noticiasPuntos, tiempo, 'ciudad'));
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
