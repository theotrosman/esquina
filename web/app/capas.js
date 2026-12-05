// Constructores de capas deck.gl. Cada función recibe el estado y devuelve capas listas.
/* global deck */

const { TileLayer, BitmapLayer, PathLayer, ScatterplotLayer, ColumnLayer, ArcLayer, HeatmapLayer } = deck;
const { TripsLayer } = deck;

export const COLORES = {
  peaton: [79, 209, 197],
  auto: [242, 177, 52],
  auto_denso: [255, 236, 200],
  colectivo: [255, 90, 122],
  poblacion: [79, 209, 197],
  calle: [120, 130, 145],
};

export const BASES = {
  satelite: {
    url: 'https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless_3857/default/g/{z}/{y}/{x}.jpg',
    maxZoom: 14,
    tinte: [150, 155, 165],
    atribucion: '<a href="https://s2maps.eu" target="_blank" rel="noopener">Sentinel-2 cloudless 2016</a> por EOX IT Services GmbH (contiene datos modificados de Copernicus Sentinel)',
  },
  // Sin mosaicos de terceros: la ciudad se dibuja con sus propias calles (OSM) sobre fondo oscuro.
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
    renderSubLayers: (props) => {
      const [[w, s], [e, n]] = props.tile.boundingBox;
      return new BitmapLayer(props, { data: null, image: props.data, bounds: [w, s, e, n], tintColor: b.tinte });
    },
  });
}

function viajes(id, data, tiempo, { color, ancho = 2, estela = 30, visible = true }) {
  return new TripsLayer({
    id,
    data,
    visible,
    getPath: (d) => d.camino,
    getTimestamps: (d) => d.tiempos,
    getColor: typeof color === 'function' ? color : () => color,
    widthMinPixels: ancho,
    capRounded: true,
    jointRounded: true,
    fadeTrail: true,
    trailLength: estela,
    currentTime: tiempo,
    shadowEnabled: false,
    updateTriggers: { getColor: [color] },
  });
}

export function capasPais(d, tiempo, activas) {
  const maxPob = d.deps.departamentos[0]?.poblacion || 1;
  return [
    new PathLayer({
      id: 'rutas',
      data: d.tramos,
      visible: activas.rutas,
      getPath: (t) => t.c,
      getColor: (t) => [...COLORES.auto, Math.min(200, 40 + Math.log10(t.v) * 35)],
      widthUnits: 'pixels',
      getWidth: (t) => Math.max(0.6, Math.log10(t.v) - 2.4),
      pickable: true,
    }),
    viajes('vehiculos', d.viajes, tiempo, {
      color: (v) => COLORES[v.modo],
      ancho: 2,
      estela: 14,
      visible: activas.vehiculos,
    }),
    new ColumnLayer({
      id: 'poblacion',
      data: d.deps.departamentos,
      visible: activas.poblacion,
      diskResolution: 16,
      radius: 7000,
      extruded: true,
      getPosition: (x) => [x.lon, x.lat],
      getElevation: (x) => x.poblacion * 0.12,
      getFillColor: (x) => [...COLORES.poblacion, 60 + 180 * Math.sqrt(x.poblacion / maxPob)],
      pickable: true,
    }),
    new ArcLayer({
      id: 'gravedad',
      data: d.gravedad,
      visible: activas.gravedad,
      getSourcePosition: (p) => p.o,
      getTargetPosition: (p) => p.d,
      getSourceColor: [255, 90, 122, 160],
      getTargetColor: [79, 209, 197, 160],
      getWidth: (p) => 0.5 + p.relativo * 5,
      getHeight: 0.4,
      pickable: true,
    }),
  ];
}

export function capasCiudad(d, tiempo, activas, extra) {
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
    }),
    new HeatmapLayer({
      id: 'calor',
      data: d.calor,
      visible: activas.calor,
      getPosition: (x) => x.p,
      getWeight: (x) => (x.modo === 'peaton' ? x.w : x.w * 0.3),
      radiusPixels: 28,
      intensity: 1,
      threshold: 0.04,
      colorRange: [[16, 40, 48], [26, 90, 98], [47, 150, 150], [79, 209, 197], [190, 240, 230], [255, 255, 255]],
    }),
  ];
  if (extra.candidatos) {
    capas.push(new ScatterplotLayer({
      id: 'potencial',
      data: extra.candidatos,
      visible: activas.potencial,
      getPosition: (c) => c.p,
      getRadius: (c) => 4 + c.indice / 12,
      radiusUnits: 'meters',
      radiusMinPixels: 2,
      getFillColor: (c) => [242, 177, 52, 30 + c.indice * 2],
      updateTriggers: { getFillColor: [extra.rubro] },
    }));
  }
  capas.push(
    viajes('autos', d.porModo.auto, tiempo, { color: COLORES.auto, ancho: 3, estela: 25, visible: activas.autos }),
    viajes('colectivos', d.porModo.colectivo, tiempo, { color: COLORES.colectivo, ancho: 5, estela: 35, visible: activas.colectivos }),
    viajes('peatones', d.porModo.peaton, tiempo, { color: COLORES.peaton, ancho: 1.6, estela: 60, visible: activas.peatones }),
    new ScatterplotLayer({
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
    }),
  );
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
    }));
  }
  return capas;
}
