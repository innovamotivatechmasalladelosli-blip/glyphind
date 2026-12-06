import assert from 'node:assert/strict';
import test from 'node:test';
import { loadWorkspace } from './workspace';

test('informa localStorage cuando IndexedDB no está disponible al cargar', async () => {
  const loaded = await loadWorkspace();

  assert.deepEqual(loaded.projects, []);
  assert.equal(loaded.recoveredFromSnapshot, false);
  assert.equal(loaded.storageMode, 'localStorage');
});
