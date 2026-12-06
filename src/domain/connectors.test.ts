import assert from 'node:assert/strict';
import test from 'node:test';
import { appendConnectedNode, createConnectorEdge, reconnectConnector } from './connectors';
import type { Project } from './model';

function projectFixture(): Project {
  return {
    schemaVersion: 1, id: 'p1', name: 'Proyecto', type: 'flow', updated: 1,
    nodes: [{ id: 'a', label: 'Origen', detail: '', x: 90, y: 90, tone: 'blue' }, { id: 'b', label: 'Otro', detail: '', x: 20, y: 20, tone: 'green' }],
    edges: [], groups: [], pages: [{ id: 'page-main', title: 'Principal', nodeIds: ['a', 'b'], edgeIds: [] }], sources: [],
  };
}

test('crea un conector con dirección, puertos y etiqueta editables', () => {
  assert.deepEqual(createConnectorEdge({
    id: 'edge-1', from: 'node-a', to: 'node-b', direction: 'both', fromPort: 'right', toPort: 'left', label: ' depende de ',
  }), {
    id: 'edge-1', from: 'node-a', to: 'node-b', direction: 'both', fromPort: 'right', toPort: 'left', label: 'depende de', relation: 'depende de',
  });
});

test('omite etiquetas vacías y rechaza enlaces al mismo elemento', () => {
  const edge = createConnectorEdge({ id: 'edge-2', from: 'node-a', to: 'node-b', direction: 'forward', fromPort: 'auto', toPort: 'auto', label: '  ' });
  assert.equal('label' in edge, false);
  assert.throws(() => createConnectorEdge({ id: 'edge-3', from: 'node-a', to: 'node-a', direction: 'forward', fromPort: 'auto', toPort: 'auto' }), /elementos distintos/);
});

test('reconecta el extremo conservando identidad, dirección, etiqueta y anclajes', () => {
  const edge = { id: 'e1', from: 'a', to: 'b', direction: 'both' as const, fromPort: 'right' as const, toPort: 'left' as const, label: 'depende de', relation: 'depende de', confidence: 0.8, style: { dashed: true } };
  const result = reconnectConnector([edge], 'e1', 'to', 'c', new Set(['a', 'b', 'c']));
  assert.deepEqual(result, [{ ...edge, to: 'c' }]);
  assert.deepEqual([result[0].id, result[0].fromPort, result[0].toPort], ['e1', 'right', 'left']);
  assert.deepEqual([result[0].label, result[0].direction, result[0].style], ['depende de', 'both', { dashed: true }]);
  assert.deepEqual(reconnectConnector([edge], 'e1', 'from', 'c', new Set(['a', 'b', 'c'])), [{ ...edge, from: 'c' }]);
  assert.deepEqual([edge.from, edge.to], ['a', 'b']);
});

test('rechaza reconexiones con nodos ausentes, bucles o pares duplicados', () => {
  const edges = [{ id: 'e1', from: 'a', to: 'b', direction: 'forward' as const }, { id: 'e2', from: 'a', to: 'c', direction: 'forward' as const }];
  const nodes = new Set(['a', 'b', 'c']);
  assert.throws(() => reconnectConnector(edges, 'e1', 'to', 'missing', nodes), /existente/);
  assert.throws(() => reconnectConnector(edges, 'e1', 'to', 'a', nodes), /distintos/);
  assert.throws(() => reconnectConnector(edges, 'e1', 'to', 'c', nodes), /Ya existe/);
  assert.throws(() => reconnectConnector(edges, 'missing', 'to', 'c', nodes), /No se encontró/);
});

test('añade un nodo conectado, actualiza páginas y mantiene las posiciones dentro del lienzo', () => {
  const before = projectFixture();
  const next = appendConnectedNode(before, 'a', 'c', 'both', 'complementa');
  assert.equal(before.nodes.length, 2);
  assert.equal(next.nodes.length, 3);
  assert.deepEqual(next.nodes[2], { id: 'c', label: 'Nuevo elemento conectado', detail: 'Añade una descripción', x: 72, y: 78, tone: 'orange' });
  assert.deepEqual(next.edges[0], { id: 'edge-a-c', from: 'a', to: 'c', direction: 'both', fromPort: 'auto', toPort: 'auto', label: 'complementa', relation: 'complementa' });
  assert.deepEqual(next.pages[0].nodeIds, ['a', 'b', 'c']);
  assert.deepEqual(next.pages[0].edgeIds, ['edge-a-c']);
});

test('rechaza origen inexistente e identificadores duplicados', () => {
  const project = projectFixture();
  assert.throws(() => appendConnectedNode(project, 'missing', 'c'), /origen/);
  assert.throws(() => appendConnectedNode(project, 'a', 'a'), /único/);
});
