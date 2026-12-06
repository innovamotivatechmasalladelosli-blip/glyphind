import assert from 'node:assert/strict';
import test from 'node:test';
import { WorkspaceAutosaver, type WorkspaceSaveStatus } from './workspace-autosave';

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => { resolve = done; });
  return { promise, resolve: () => resolve() };
}

test('agrupa cambios y persiste la versión más reciente al vaciar', async () => {
  const saved: string[] = [];
  const statuses: WorkspaceSaveStatus[] = [];
  const autosaver = new WorkspaceAutosaver<string>(async (snapshot) => { saved.push(snapshot); }, 1000, 2000, undefined, (status) => statuses.push(status));
  autosaver.schedule('primera versión');
  autosaver.schedule('última versión');

  await autosaver.flush();

  assert.deepEqual(saved, ['última versión']);
  assert.deepEqual(statuses, ['pending', 'saving', 'saved']);
});

test('serializa cambios nuevos que llegan durante una escritura activa', async () => {
  const firstWrite = deferred();
  const saved: string[] = [];
  const autosaver = new WorkspaceAutosaver<string>(async (snapshot) => {
    saved.push(snapshot);
    if (snapshot === 'primera') await firstWrite.promise;
  }, 1000, 2000);
  autosaver.schedule('primera');
  const flushing = autosaver.flush();
  await Promise.resolve();
  autosaver.schedule('segunda');
  firstWrite.resolve();

  await flushing;

  assert.deepEqual(saved, ['primera', 'segunda']);
});

test('un fallo queda visible y el mismo snapshot se puede reintentar', async () => {
  const saved: string[] = [];
  const statuses: WorkspaceSaveStatus[] = [];
  let attempts = 0;
  const autosaver = new WorkspaceAutosaver<string>(async (snapshot) => {
    attempts += 1;
    if (attempts === 1) throw new Error('almacenamiento no disponible');
    saved.push(snapshot);
  }, 1000, 2000, undefined, (status) => statuses.push(status));
  autosaver.schedule('cambios importantes');

  await assert.rejects(autosaver.flush(), /almacenamiento no disponible/);
  assert.equal(statuses[statuses.length - 1], 'error');
  await autosaver.flush();

  assert.deepEqual(saved, ['cambios importantes']);
  assert.equal(statuses[statuses.length - 1], 'saved');
});
