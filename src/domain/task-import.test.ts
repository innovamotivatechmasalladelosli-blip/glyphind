import assert from 'node:assert/strict';
import test from 'node:test';
import { boardCardSourceKey, collectTaskCandidates, filterNewTaskCandidates, taskCandidateSourceKey } from './task-import';
import type { BoardCard, Project } from './model';

const project = (overrides: Partial<Project>): Project => ({
  schemaVersion: 1,
  id: 'source-1',
  name: 'Plan de producto',
  type: 'flow',
  updated: 1,
  nodes: [],
  edges: [],
  groups: [],
  pages: [],
  sources: [],
  ...overrides,
});

test('convierte nodos del canvas en candidatos con una referencia estable al elemento', () => {
  const candidates = collectTaskCandidates(project({
    nodes: [
      { id: 'research', label: 'Entrevistar clientes', detail: 'Hablar con cinco usuarios', x: 10, y: 20, tone: 'blue' },
      { id: 'empty', label: '  ', detail: '', x: 40, y: 20, tone: 'green' },
    ],
  }));
  assert.equal(candidates.length, 1);
  assert.equal(candidates[0].title, 'Entrevistar clientes');
  assert.equal(candidates[0].detail, 'Hablar con cinco usuarios');
  assert.equal(candidates[0].sourceType, 'canvas-node');
  assert.equal(candidates[0].sourceRefId, 'research');
  assert.equal(candidates[0].key, taskCandidateSourceKey('canvas-node', 'source-1', 'research'));
});

test('extrae sólo casillas Markdown abiertas de documentos con varias páginas', () => {
  const candidates = collectTaskCandidates(project({
    type: 'document',
    nodes: [{ id: 'dummy', label: 'Flujo de escritura', detail: '', x: 0, y: 0, tone: 'blue' }],
    data: { documentPages: [
      { id: 'p1', title: 'Acuerdos', content: '# Acuerdos\n- [ ] Enviar propuesta\n* [x] Revisar presupuesto' },
      { id: 'p2', title: 'Siguientes pasos', content: '+ [ ] Confirmar fecha' },
    ] },
  }));
  assert.deepEqual(candidates.map(({ title, sourceRefId }) => [title, sourceRefId]), [
    ['Enviar propuesta', 'p1:line-2'],
    ['Confirmar fecha', 'p2:line-1'],
  ]);
  assert.ok(candidates.every((candidate) => candidate.sourceType === 'document-task'));
});

test('usa el contenido heredado si un documento no tiene páginas y no importa nodos de plantilla', () => {
  const candidates = collectTaskCandidates(project({
    type: 'document',
    nodes: [{ id: 'template', label: 'Texto genérico', detail: '', x: 0, y: 0, tone: 'blue' }],
    data: { document: '- [ ] Entregar versión final' },
  }));
  assert.equal(candidates.length, 1);
  assert.equal(candidates[0].title, 'Entregar versión final');
  assert.equal(candidates[0].sourceRefId, 'document-main:line-1');
});

test('evita importar dos veces el mismo pendiente enlazado y conserva tareas manuales', () => {
  const candidates = collectTaskCandidates(project({
    nodes: [{ id: 'milestone', label: 'Publicar informe', detail: '', x: 0, y: 0, tone: 'blue' }],
  }));
  const existing: BoardCard[] = [
    { id: 'imported', title: 'Publicar informe', detail: '', sourceType: 'canvas-node', sourceProjectId: 'source-1', sourceRefId: 'milestone' },
    { id: 'manual', title: 'Tarea manual', detail: '' },
  ];
  assert.equal(boardCardSourceKey(existing[0]), candidates[0].key);
  assert.deepEqual(filterNewTaskCandidates(candidates, existing), []);
  assert.equal(boardCardSourceKey(existing[1]), null);
});
