import assert from 'node:assert/strict';
import test from 'node:test';
import { appendConnectedNode, createConnectorEdge } from './connectors';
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
