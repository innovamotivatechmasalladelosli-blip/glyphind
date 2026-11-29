import assert from 'node:assert/strict';
import test from 'node:test';
import { createConnectorEdge } from './connectors';

test('crea un conector con dirección, puertos y etiqueta editables', () => {
  assert.deepEqual(createConnectorEdge({
    id: 'edge-1',
    from: 'node-a',
    to: 'node-b',
    direction: 'both',
    fromPort: 'right',
    toPort: 'left',
    label: ' depende de ',
  }), {
    id: 'edge-1', from: 'node-a', to: 'node-b', direction: 'both',
    fromPort: 'right', toPort: 'left', label: 'depende de', relation: 'depende de',
  });
});

test('omite etiquetas vacías y rechaza enlaces al mismo elemento', () => {
  const edge = createConnectorEdge({
    id: 'edge-2', from: 'node-a', to: 'node-b', direction: 'forward',
    fromPort: 'auto', toPort: 'auto', label: '  ',
  });
  assert.equal('label' in edge, false);
  assert.throws(() => createConnectorEdge({
    id: 'edge-3', from: 'node-a', to: 'node-a', direction: 'forward',
    fromPort: 'auto', toPort: 'auto',
  }), /elementos distintos/);
});
