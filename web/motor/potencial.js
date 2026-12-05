// Potencial de una esquina para un rubro = demanda que capturaría según Huff, donde la demanda
// es el flujo simulado (peatones o autos) y la competencia son los locales reales del rubro (OSM).
// Se expresa como índice 0–100 frente a todas las esquinas de la zona.

import { esquinas } from './grafo.js';
import { distanciaM } from './geo.js';
import { capturaHuff, percentilDe, prepararHuff } from './huff.js';

export function crearEvaluador(sim, comercios, rubro, huff) {
  const grafo = sim.grafos[rubro.modo];
  const flujo = sim.flujo[rubro.modo];
  const demanda = [];
  for (let i = 0; i < grafo.n; i++) if (flujo[i] > 0) demanda.push({ lon: grafo.lon[i], lat: grafo.lat[i], peso: flujo[i] });
  const competidores = comercios.filter((c) => c.r.includes(rubro.id));
  const prep = prepararHuff(demanda, competidores, { alpha: rubro.alpha, beta: rubro.beta, circuidad: huff.circuidad });

  const candidatos = esquinas(grafo).map((i) => {
    const { captura } = capturaHuff(prep, grafo.lon[i], grafo.lat[i]);
    return { nodo: i, lon: grafo.lon[i], lat: grafo.lat[i], captura };
  });
  const capturas = candidatos.map((c) => c.captura).sort((a, b) => a - b);
  for (const c of candidatos) c.indice = percentilDe(c.captura, capturas);

  function evaluar(lon, lat) {
    const { captura, cuota } = capturaHuff(prep, lon, lat);
    let exposicion = 0;
    for (const d of demanda) if (distanciaM([lon, lat], [d.lon, d.lat]) <= huff.radio_exposicion_m) exposicion = Math.max(exposicion, d.peso);
    const cercanos = competidores
      .map((c) => ({ ...c, distancia: distanciaM([lon, lat], [c.lon, c.lat]) }))
      .filter((c) => c.distancia <= 400)
      .sort((a, b) => a.distancia - b.distancia);
    const mejores = candidatos.slice().sort((a, b) => b.captura - a.captura).slice(0, 5);
    return {
      rubro: rubro.id,
      indice: percentilDe(captura, capturas),
      captura,
      cuota,
      exposicion,
      competidores: cercanos,
      mejores,
    };
  }

  return { evaluar, candidatos, competidores, demandaTotal: prep.total };
}
