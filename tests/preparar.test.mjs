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

import { bloquesEdificios, buscar, edificioEn, indiceBusqueda } from '../web/app/preparar.js';

test('buscador: calle, esquina y lugar', () => {
  const calles = [
    { n: 'Avenida Santa Fe', t: 'primary', c: [[0, 0], [0.001, 0], [0.002, 0]] },
    { n: 'Avenida Raúl Scalabrini Ortiz', t: 'primary', c: [[0.001, -0.001], [0.001, 0], [0.001, 0.001]] },
  ];
  const ind = indiceBusqueda({ calles, lugares: [{ n: 'Jardín Botánico', lon: 5, lat: 5 }] });
  const e = buscar(ind, 'santa fe y scalabrini');
  assert.equal(e.length, 1);
  assert.deepEqual(e[0].p, [0.001, 0]);
  assert.equal(buscar(ind, 'av. santa')[0].tipo, 'calle');
  assert.equal(buscar(ind, 'botanico')[0].tipo, 'lugar');
});

test('edificio bajo un punto y bloques', () => {
  const eds = [{ h: 10, c: [[0, 0], [1, 0], [1, 1], [0, 1], [0, 0]] }, { h: 30, c: [[0.2, 0.2], [0.4, 0.2], [0.4, 0.4], [0.2, 0.4], [0.2, 0.2]] }];
  const b = bloquesEdificios(eds, 2);
  assert.equal(edificioEn(0.3, 0.3, b).h, 30);
  assert.equal(edificioEn(0.8, 0.8, b).h, 10);
  assert.equal(edificioEn(2, 2, b), null);
});

import { bloquesBinarios, edificioEnBinario } from '../web/app/preparar.js';

test('edificios binarios: decodifica el formato compacto y encuentra el edificio bajo un punto', () => {
  // Dos cuadrados de 10 × 10 unidades (escala 1e-5 → ~1 m), alturas 9 y 30.
  const d = { origen: [0, 0], escala: 1e-5, h: [9, 30], s: ['1-1-1', '2-2-2'],
    c: [[0, 0, 10, 0, 0, 10, -10, 0], [100, 100, 10, 0, 0, 10, -10, 0]] };
  const bloques = bloquesBinarios(d, 2);
  const total = bloques.reduce((s, b) => s + b.n, 0);
  assert.equal(total, 2);
  assert.ok(bloques.every((b) => b.pos.length === b.vertices * 2 && b.alt.length === b.vertices && b.col.length === b.vertices * 4));
  assert.deepEqual(edificioEnBinario(0.00005, 0.00005, bloques), { h: 9, s: '1-1-1' });
  assert.deepEqual(edificioEnBinario(0.00105, 0.00105, bloques), { h: 30, s: '2-2-2' });
  assert.equal(edificioEnBinario(0.0005, 0.0005, bloques), null);
});

import { empaquetarViajes, agentesVisiblesBinario, submuestrear } from '../web/app/preparar.js';

test('viajes binarios: empaqueta por modo e interpola igual que la versión con objetos', () => {
  const viajes = [
    { modo: 'auto', camino: [[0, 0], [0.001, 0]], tiempos: [0, 10] },
    { modo: 'peaton', camino: [[0, 0], [0, 0.001]], tiempos: [0, 10] },
    { modo: 'peaton', camino: [[1, 1], [1, 1.001]], tiempos: [0, 10] },
  ];
  const p = empaquetarViajes(viajes);
  assert.equal(p.auto.n, 1);
  assert.equal(p.peaton.n, 2);
  assert.equal(p.colectivo.n, 0);
  const a = agentesVisiblesBinario(p, 5, [-0.01, -0.01, 0.01, 0.01]);
  assert.equal(a.length, 2);
  const auto = a.find((x) => x.modo === 'auto');
  assert.ok(Math.abs(auto.p[0] - 0.0005) < 1e-9);
  assert.equal(submuestrear(p.peaton, 2).n, 1);
});
