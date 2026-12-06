import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  contarCerca, correlaciones, distanciaMinima, estandarizar, indiceGrilla, kmeans, nombrarTipologia, regresion,
} from '../web/motor/ciencia.js';

test('conteo espacial y distancia mínima', () => {
  const idx = indiceGrilla([[0, 0], [0.001, 0], [0.01, 0]]);
  assert.equal(contarCerca(idx, 0, 0, 150), 2); // 0 m y ~111 m
  assert.ok(Math.abs(distanciaMinima(idx, 0.0005, 0) - 55.66) < 1);
});

test('estandarizar y correlación perfecta', () => {
  const X = [[1, 2], [2, 4], [3, 6], [4, 8]];
  const { Z } = estandarizar(X);
  assert.ok(Math.abs(Z.reduce((s, f) => s + f[0], 0)) < 1e-9);
  const C = correlaciones(X);
  assert.ok(Math.abs(C[0][1] - 1) < 1e-9);
});

test('k-means separa dos grupos obvios', () => {
  const Z = [[0, 0], [0.1, 0], [0, 0.1], [10, 10], [10.1, 10], [10, 10.1]];
  const { asignacion, tamanos } = kmeans(Z, 2);
  assert.deepEqual([...tamanos].sort(), [3, 3]);
  assert.equal(asignacion[0], asignacion[1]);
  assert.notEqual(asignacion[0], asignacion[3]);
});

test('regresión recupera el signo y el ajuste', () => {
  const X = [];
  const y = [];
  for (let i = 0; i < 200; i++) {
    const a = Math.sin(i);
    const b = Math.cos(i * 1.7);
    X.push([a, b]);
    y.push(3 * a - 1 * b);
  }
  const r = regresion(X, y);
  assert.ok(r.beta[0] > 0 && r.beta[1] < 0);
  assert.ok(r.r2 > 0.99);
});

test('nombres de tipologías', () => {
  const cols = [{ id: 'flujo_peatonal' }, { id: 'comercios' }, { id: 'arboles' }];
  assert.equal(nombrarTipologia([1.2, 0.9, -0.3], cols), 'De mucho paso y comercial');
  assert.equal(nombrarTipologia([-0.8, -0.5, 0.1], cols), 'Residencial tranquila');
});
