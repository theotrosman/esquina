import { test } from 'node:test';
import assert from 'node:assert/strict';

import { agentesVisibles, agruparNoticias, prepararEtiquetasCalles } from '../web/app/preparar.js';

test('etiquetas de calles: una por calle larga, sin quedar cabeza abajo', () => {
  const calles = [
    { n: 'Av. Santa Fe', t: 'primary', c: [[0, 0], [0.003, 0]] },
    { n: 'Av. Santa Fe', t: 'primary', c: [[0.003, 0], [0.0031, 0]] }, // tramo corto, se descarta
    { n: 'Gurruchaga', t: 'residential', c: [[0.002, 0.002], [0, 0.0005]] }, // va hacia el oeste
    { n: '', t: 'residential', c: [[0, 0], [0, 0.003]] },
  ];
  const e = prepararEtiquetasCalles(calles);
  assert.equal(e.length, 2);
  const sf = e.find((x) => x.n === 'Av. Santa Fe');
  assert.ok(sf.av);
  assert.equal(Math.round(sf.a), 0);
  const g = e.find((x) => x.n === 'Gurruchaga');
  assert.ok(g.a >= -90 && g.a <= 90, String(g.a));
});

test('agentes visibles: interpola posición y rumbo, y recorta por pantalla', () => {
  const porModo = {
    auto: [{ camino: [[0, 0], [0.001, 0]], tiempos: [0, 10] }],
    peaton: [{ camino: [[0, 0], [0, 0.001]], tiempos: [0, 10] }, { camino: [[1, 1], [1, 1.001]], tiempos: [0, 10] }],
    colectivo: [{ camino: [[0, 0], [0.001, 0]], tiempos: [20, 30] }], // todavía no salió
  };
  const a = agentesVisibles(porModo, 5, [-0.01, -0.01, 0.01, 0.01]);
  assert.equal(a.length, 2);
  const auto = a.find((x) => x.modo === 'auto');
  assert.ok(Math.abs(auto.p[0] - 0.0005) < 1e-9);
  assert.equal(Math.round(auto.rumbo), 0);
  assert.equal(Math.round(a.find((x) => x.modo === 'peaton').rumbo), 90);
  assert.equal(agentesVisibles(porModo, 5, [-1, -1, 2, 2], { peatones: false }).filter((x) => x.modo === 'peaton').length, 0);
});

test('noticias agrupadas por lugar', () => {
  const items = [
    { t: 'a', lugares: [{ n: 'Plaza Italia', lon: -58.42, lat: -34.58 }] },
    { t: 'b', lugares: [{ n: 'Plaza Italia', lon: -58.42, lat: -34.58 }, { n: 'Palermo', lon: -58.43, lat: -34.59 }] },
    { t: 'c', lugares: [] },
  ];
  const g = agruparNoticias(items, 'ciudad');
  assert.equal(g.length, 2);
  const pi = g.find((x) => x.n === 'Plaza Italia');
  assert.equal(pi.items.length, 2);
  assert.ok(pi.radio > g.find((x) => x.n === 'Palermo').radio);
});
