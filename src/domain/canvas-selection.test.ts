import assert from 'node:assert/strict';
import test from 'node:test';
import type { DiagramNode } from './model';
import { normalizeCanvasRect, selectNodesInRectangle } from './canvas-selection';

const node = (id: string, x: number, y: number): DiagramNode => ({
  id,
  label: id,
  detail: '',
  x,
  y,
  tone: 'blue',
});

test('normaliza un área invertida y selecciona dentro de ella', () => {
  const nodes = [node('a', 20, 30), node('b', 70, 80), node('fuera', 10, 90)];

  assert.deepEqual(normalizeCanvasRect({ x: 80, y: 90 }, { x: 20, y: 30 }), {
    minX: 20,
    minY: 30,
    maxX: 80,
    maxY: 90,
  });
  assert.deepEqual(selectNodesInRectangle(nodes, { x: 80, y: 90 }, { x: 20, y: 30 }), ['a', 'b']);
});

test('incluye los cuatro bordes del rectángulo', () => {
  const nodes = [
    node('left', 10, 50),
    node('right', 90, 50),
    node('top', 50, 10),
    node('bottom', 50, 90),
    node('inside', 50, 50),
    node('outside', 90.001, 50),
  ];

  assert.deepEqual(selectNodesInRectangle(nodes, { x: 10, y: 10 }, { x: 90, y: 90 }), [
    'left', 'right', 'top', 'bottom', 'inside',
  ]);
});

test('limita puntos arrastrados fuera del canvas 0..100', () => {
  const nodes = [node('corner', 0, 100), node('inside', 50, 50), node('outside', 101, 50)];

  assert.deepEqual(selectNodesInRectangle(nodes, { x: -20, y: 120 }, { x: 0, y: 100 }), ['corner']);
});

test('combina de forma determinista en replace, add y toggle', () => {
  const nodes = [node('a', 20, 20), node('b', 40, 40), node('c', 80, 80)];
  const start = { x: 10, y: 10 };
  const end = { x: 50, y: 50 };

  assert.deepEqual(selectNodesInRectangle(nodes, start, end, ['c', 'a', 'a', 'missing'], 'replace'), ['a', 'b']);
  assert.deepEqual(selectNodesInRectangle(nodes, start, end, ['c', 'a', 'a', 'missing'], 'add'), ['c', 'a', 'missing', 'b']);
  assert.deepEqual(selectNodesInRectangle(nodes, start, end, ['c', 'a', 'a', 'missing'], 'toggle'), ['c', 'missing', 'b']);
});

test('excluye nodos con ID inválido y IDs duplicados, conservando el primer nodo', () => {
  const invalidNodes = [
    node('', 20, 20),
    node('a', 20, 20),
    node('a', 30, 30),
    node('  ', 40, 40),
    node('b', 50, 50),
  ] as DiagramNode[];

  assert.deepEqual(selectNodesInRectangle(invalidNodes, { x: 0, y: 0 }, { x: 100, y: 100 }), ['a', 'b']);
});

test('devuelve una selección vacía cuando no hay nodos dentro', () => {
  const nodes = [node('a', 10, 10), node('b', 90, 90)];

  assert.deepEqual(selectNodesInRectangle(nodes, { x: 40, y: 40 }, { x: 60, y: 60 }), []);
  assert.deepEqual(selectNodesInRectangle(nodes, { x: 40, y: 40 }, { x: 60, y: 60 }, ['a'], 'add'), ['a']);
  assert.deepEqual(selectNodesInRectangle(nodes, { x: 40, y: 40 }, { x: 60, y: 60 }, ['a'], 'toggle'), ['a']);
});
