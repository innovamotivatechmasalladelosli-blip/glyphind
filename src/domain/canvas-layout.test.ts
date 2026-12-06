import assert from 'node:assert/strict';
import test from 'node:test';
import type { DiagramNode } from './model';
import { alignSelectedNodes, distributeSelectedNodes, snapCanvasCoordinate } from './canvas-layout';

const node = (id: string, x: number, y: number, detail = id): DiagramNode => ({
  id,
  label: `Nodo ${id}`,
  detail,
  x,
  y,
  tone: 'blue',
});

test('alinea centros en x usando mínimo, máximo o promedio', () => {
  const nodes = [node('a', 20, 10), node('b', 60, 30), node('c', 80, 50), node('fuera', 40, 70)];

  assert.deepEqual(alignSelectedNodes(nodes, ['a', 'b', 'c'], 'x', 'min').map(({ x }) => x), [20, 20, 20, 40]);
  assert.deepEqual(alignSelectedNodes(nodes, ['a', 'b', 'c'], 'x', 'max').map(({ x }) => x), [80, 80, 80, 40]);
  assert.deepEqual(alignSelectedNodes(nodes, ['a', 'b', 'c'], 'x', 'average').map(({ x }) => x), [160 / 3, 160 / 3, 160 / 3, 40]);
});

test('alinea en y, limita la posición y conserva los nodos no seleccionados', () => {
  const nodes = [node('a', -20, 10, 'uno'), node('b', 50, 120, 'dos'), node('fuera', 70, 40, 'intacto')];
  const result = alignSelectedNodes(nodes, ['a', 'b'], 'y', 'average');

  assert.deepEqual(result.map(({ y }) => y), [65, 65, 40]);
  assert.equal(result[0].detail, 'uno');
  assert.equal(result[1].detail, 'dos');
  assert.deepEqual(result[2], nodes[2]);
  assert.deepEqual(nodes.map(({ y }) => y), [10, 120, 40]);
});

test('distribuye tres o más nodos uniformemente y mantiene los extremos dentro de 5..95', () => {
  const nodes = [node('a', 0, 80), node('b', 50, 20), node('c', 100, 30), node('d', 75, 40), node('fuera', 42, 55)];
  const result = distributeSelectedNodes(nodes, ['a', 'b', 'c', 'd'], 'x');

  assert.deepEqual(result.map(({ x }) => x), [5, 35, 95, 65, 42]);
  assert.deepEqual(result.map(({ y }) => y), nodes.map(({ y }) => y));
  assert.equal(result[4], nodes[4]);
  assert.deepEqual(nodes.map(({ x }) => x), [0, 50, 100, 75, 42]);
});

test('desempata distribución por índice original y no por identificador', () => {
  const nodes = [node('z', 20, 10), node('a', 20, 20), node('m', 80, 30), node('b', 50, 40)];
  const result = distributeSelectedNodes(nodes, ['z', 'a', 'm', 'b'], 'x');

  assert.deepEqual(result.map(({ x }) => x), [20, 40, 80, 60]);
});

test('requiere tres IDs distintos existentes y no modifica entradas cuando no puede distribuir', () => {
  const nodes = [node('a', 20, 10), node('b', 50, 20), node('c', 80, 30)];

  assert.deepEqual(distributeSelectedNodes(nodes, ['a', 'a', 'b', 'desconocido'], 'y'), nodes);
  assert.deepEqual(nodes.map(({ x, y }) => [x, y]), [[20, 10], [50, 20], [80, 30]]);
});

test('ajusta coordenadas a incrementos de rejilla sin perder precisión', () => {
  assert.equal(snapCanvasCoordinate(21.2), 20);
  assert.equal(snapCanvasCoordinate(21.3), 22.5);
  assert.equal(snapCanvasCoordinate(-3.9), -5);
  assert.equal(snapCanvasCoordinate(10, 4), 12);
  assert.throws(() => snapCanvasCoordinate(Number.NaN), /finito/);
  assert.throws(() => snapCanvasCoordinate(10, 0), /positivo/);
});
