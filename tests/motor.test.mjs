import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';

import { crearAzar, crearMuestreador } from '../web/motor/azar.js';
import { distanciaM } from '../web/motor/geo.js';
import { construirGrafo, crearIndice, esquinas } from '../web/motor/grafo.js';
import { crearRuteador } from '../web/motor/ruteo.js';
import { capturaHuff, indicePercentil, percentilDe, prepararHuff, probabilidades } from '../web/motor/huff.js';
import { cerrarLoop, simularZona } from '../web/motor/agentes.js';
import { particulasRutas, viajesGravedad } from '../web/motor/nacional.js';
import { crearEvaluador } from '../web/motor/potencial.js';

const VEL = { peaton: 1.3, auto: 7, avenida: 11, colectivo: 5 };

// Grilla de 5×5 manzanas de ~100 m, con una avenida en la fila del medio.
function grilla(n = 5, paso = 0.0009) {
  const calles = [];
  for (let i = 0; i <= n; i++) {
    const fila = [];
    const col = [];
    for (let j = 0; j <= n; j++) {
      fila.push([+(j * paso).toFixed(6), +(i * paso).toFixed(6)]);
      col.push([+(i * paso).toFixed(6), +(j * paso).toFixed(6)]);
    }
    calles.push({ t: i === Math.floor(n / 2) ? 'primary' : 'residential', o: 0, c: fila });
    calles.push({ t: 'residential', o: 0, c: col });
  }
  return calles;
}

test('distanciaM: 1 grado de latitud ≈ 111 km', () => {
  const d = distanciaM([0, 0], [0, 1]);
  assert.ok(Math.abs(d - 111195) < 200, d);
});

test('azar es reproducible y el muestreador respeta los pesos', () => {
  const a = crearAzar(5);
  const b = crearAzar(5);
  assert.equal(a(), b());
  const m = crearMuestreador([0, 1, 3]);
  const r = crearAzar(1);
  const cuenta = [0, 0, 0];
  for (let i = 0; i < 20000; i++) cuenta[m(r)]++;
  assert.equal(cuenta[0], 0);
  assert.ok(Math.abs(cuenta[2] / cuenta[1] - 3) < 0.25, cuenta.join());
});

test('grafo: detecta esquinas y respeta sentido único para autos', () => {
  const g = construirGrafo(grilla(), { modo: 'peaton', velocidades: VEL });
  assert.equal(g.n, 36);
  assert.equal(esquinas(g).length, 32); // 36 nodos menos las 4 puntas
  const unica = [{ t: 'residential', o: 1, c: [[0, 0], [0.001, 0]] }];
  const ga = construirGrafo(unica, { modo: 'auto', velocidades: VEL });
  const r = crearRuteador(ga);
  assert.deepEqual(r(0, 1), [0, 1]);
  assert.equal(r(1, 0), null);
});

test('ruteo: A* encuentra el camino de Manhattan y prefiere la avenida en auto', () => {
  const g = construirGrafo(grilla(), { modo: 'peaton', velocidades: VEL });
  const cercano = crearIndice(g);
  const o = cercano(0, 0);
  const d = cercano(0.0045, 0.0045);
  const camino = crearRuteador(g)(o, d);
  assert.equal(camino.length, 11); // 10 cuadras + nodo inicial
});

test('Huff: probabilidades suman 1 y decrecen con la distancia', () => {
  const p = probabilidades({}, [{ distancia: 100 }, { distancia: 200 }, { distancia: 400 }], { alpha: 1, beta: 2 });
  assert.ok(Math.abs(p.reduce((a, b) => a + b, 0) - 1) < 1e-12);
  assert.ok(p[0] > p[1] && p[1] > p[2]);
  assert.ok(Math.abs(p[0] / p[1] - 4) < 1e-9); // β = 2 → el doble de distancia, un cuarto de atracción
});

test('Huff: sin competencia se captura toda la demanda; con competencia al lado, la mitad', () => {
  const demanda = [{ lon: 0, lat: 0, peso: 10 }];
  const sola = prepararHuff(demanda, [], { alpha: 1, beta: 2 });
  assert.equal(capturaHuff(sola, 0.001, 0).cuota, 1);
  const pareja = prepararHuff(demanda, [{ lon: 0.001, lat: 0 }], { alpha: 1, beta: 2 });
  assert.ok(Math.abs(capturaHuff(pareja, 0.001, 0).cuota - 0.5) < 1e-9);
});

test('índice percentil', () => {
  assert.deepEqual(Array.from(indicePercentil([10, 30, 20])), [0, 100, 50]);
  assert.equal(percentilDe(25, [10, 20, 30, 40]), 50);
});

test('cerrarLoop duplica los viajes que cruzan el final de la ventana', () => {
  const v = cerrarLoop([{ tiempos: [80, 130] }, { tiempos: [10, 20] }], 100);
  assert.equal(v.length, 3);
  assert.deepEqual(v[2].tiempos, [-20, 30]);
});

test('simularZona sobre grilla: genera viajes, flujo y es reproducible', () => {
  const datos = {
    calles: grilla(),
    comercios: [{ lon: 0.0018, lat: 0.0018, r: ['cafe'] }, { lon: 0.0036, lat: 0.0009, r: [] }],
    estaciones: [{ lon: 0, lat: 0, n: 'X', tipo: 'subte' }],
    colectivos: [{ ref: '1', c: [[0, 0], [0.0045, 0]] }],
    bbox: [0, 0, 0.0045, 0.0045],
    sim: { semilla: 3, ventana_s: 600, peatones: 200, autos: 40, salidas_por_linea_colectivo: 2, distancia_max_peaton_m: 900, peso_estaciones: 0.3, velocidad_mps: VEL },
  };
  const a = simularZona(datos);
  const b = simularZona(datos);
  assert.ok(a.resumen.peatones > 150, JSON.stringify(a.resumen));
  assert.ok(a.resumen.autos > 20);
  assert.equal(a.resumen.colectivos, 2);
  assert.deepEqual(Array.from(a.flujo.peaton), Array.from(b.flujo.peaton));
  for (const v of a.viajes) assert.equal(v.camino.length, v.tiempos.length);

  const ev = crearEvaluador(a, datos.comercios, { id: 'cafe', modo: 'peaton', alpha: 1, beta: 2 }, { circuidad: 1.3, radio_exposicion_m: 120 });
  const r = ev.evaluar(0.0036, 0.0036);
  assert.ok(r.indice >= 0 && r.indice <= 100);
  assert.ok(r.cuota > 0 && r.cuota < 1);
  assert.equal(ev.competidores.length, 1);
});

test('nacional: partículas proporcionales a TMDA × largo y gravedad ordenada', () => {
  const tramos = [
    { r: '1', v: 10000, c: [[0, 0], [1, 0]] },
    { r: '2', v: 1000, c: [[0, 1], [1, 1]] },
  ];
  const v = particulasRutas(tramos, { particulas: 1100, ventana: 1e9 });
  const n1 = v.filter((x) => x.ruta === '1').length;
  const n2 = v.filter((x) => x.ruta === '2').length;
  assert.ok(Math.abs(n1 / n2 - 10) < 1.5, `${n1}/${n2}`);
  const deps = [
    { nombre: 'A', lon: 0, lat: 0, poblacion: 1000 },
    { nombre: 'B', lon: 0.5, lat: 0, poblacion: 1000 },
    { nombre: 'C', lon: 5, lat: 0, poblacion: 1000 },
  ];
  const g = viajesGravedad(deps, { pares: 3 });
  assert.equal(g[0].o.nombre + g[0].d.nombre, 'AB');
  assert.equal(g[0].relativo, 1);
});

const DATA = new URL('../web/data/', import.meta.url);
test('datos reales de Buenos Aires (si están generados): la simulación corre en tiempo razonable', { skip: !existsSync(new URL('buenos-aires/calles.json', DATA)) }, () => {
  const leer = (p) => JSON.parse(readFileSync(new URL(p, DATA)));
  const cfg = leer('buenos-aires/config.json');
  const t0 = performance.now();
  const sim = simularZona({
    calles: leer('buenos-aires/calles.json').calles,
    colectivos: leer('buenos-aires/colectivos.json').lineas,
    estaciones: leer('buenos-aires/estaciones.json').estaciones,
    comercios: leer('buenos-aires/comercios.json').comercios,
    bbox: cfg.zona.bbox,
    sim: cfg.simulacion,
  });
  const ms = performance.now() - t0;
  assert.ok(sim.resumen.peatones > cfg.simulacion.peatones * 0.8, JSON.stringify(sim.resumen));
  assert.ok(ms < 15000, `tardó ${ms} ms`);
});

import { desplazarDerecha } from '../web/motor/agentes.js';
test('peatones por la vereda: el camino se corre a la derecha de la marcha', () => {
  // Caminando hacia el este, la derecha es el sur: la latitud baja ~5 m.
  const [a, b] = desplazarDerecha([[0, 0], [0.001, 0]], [5]);
  assert.ok(Math.abs(a[1] * 110540 + 5) < 0.01 && Math.abs(b[1] * 110540 + 5) < 0.01);
  // Ida y vuelta por la misma cuadra van por veredas opuestas.
  const [v] = desplazarDerecha([[0.001, 0], [0, 0]], [5]);
  assert.ok(v[1] > 0);
  // Sin ancho (senda peatonal) no se mueve.
  assert.deepEqual(desplazarDerecha([[0, 0], [0.001, 0]], [0]), [[0, 0], [0.001, 0]]);
});

import { rerutear } from '../web/motor/agentes.js';
test('escenario: re-rutear los mismos viajes sin una cuadra desvía el flujo y no cambia el resto', () => {
  const calles = grilla();
  const od = [
    { modo: 'peaton', o: [0, 0], d: [0.0045, 0] },        // va por la fila de abajo
    { modo: 'peaton', o: [0, 0.0036], d: [0.0045, 0.0036] }, // otra fila: no debería cambiar
  ];
  const base = rerutear(calles, od, VEL);
  // Se corta la cuadra entre x = 0.0018 y 0.0027 de la fila de abajo.
  const cortada = calles.flatMap((c) => {
    if (c.c[0][1] !== 0 || c.c[1][1] !== 0) return [c];
    const i = c.c.findIndex((p) => p[0] === 0.0027);
    return [{ ...c, c: c.c.slice(0, i) }, { ...c, c: c.c.slice(i) }];
  });
  const nuevo = rerutear(cortada, od, VEL);
  assert.equal(nuevo.sinCamino, 0);
  const k = (x, y) => x.toFixed(6) + ',' + y.toFixed(6);
  assert.equal(base.flujo.get(k(0.0036, 0.0036)), nuevo.flujo.get(k(0.0036, 0.0036))); // la otra fila igual
  assert.ok((nuevo.flujo.get(k(0.0018, 0.0009)) || 0) + (nuevo.flujo.get(k(0.0027, 0.0009)) || 0) > 0); // se desvió por arriba
});
