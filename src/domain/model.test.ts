import assert from 'node:assert/strict';
import test from 'node:test';
import { createEdgesFromNodes, createWorkspaceEnvelope, migrateProjects, normalizeProject } from './model';
import { createChatConversation } from './conversations';

test('migra un proyecto legado a Glyphind v1 sin perder nodos', () => {
  const [project] = migrateProjects([{
    id: 'legacy-1',
    name: 'Flujo legado',
    type: 'flow',
    updated: 123,
    nodes: [
      { id: 'a', label: 'Inicio', detail: 'Entrada', x: 10, y: 20, tone: 'blue' },
      { id: 'b', label: 'Salida', detail: 'Resultado', x: 70, y: 20, tone: 'green' },
    ],
  }]);
  assert.equal(project.schemaVersion, 1);
  assert.equal(project.nodes.length, 2);
  assert.equal(project.edges.length, 1);
  assert.equal(project.edges[0].from, 'a');
  assert.equal(project.edges[0].to, 'b');
  assert.equal(project.pages[0].nodeIds.length, 2);
});

test('crea relaciones explícitas de retorno para diagramas tipo ciclo', () => {
  const nodes = [
    { id: 'a', label: 'Observar', detail: '', x: 50, y: 10, tone: 'blue' },
    { id: 'b', label: 'Actuar', detail: '', x: 50, y: 90, tone: 'green' },
  ];
  const edges = createEdgesFromNodes('cycle', nodes);
  assert.deepEqual(edges.map(({ from, to }) => [from, to]), [['a', 'b'], ['b', 'a']]);
  assert.equal(edges.every((edge) => edge.relation === 'siguiente paso'), true);
});

test('normaliza un ciclo abierto sin agregar una relación de retorno', () => {
  const project = normalizeProject({
    id: 'open-cycle', name: 'Secuencia', type: 'cycle',
    nodes: [{ id: 'a', label: 'A' }, { id: 'b', label: 'B' }],
    data: { cycle: { closedLoop: false } },
  });
  assert.deepEqual(project.edges.map(({ from, to }) => [from, to]), [['a', 'b']]);
});

test('conserva relaciones explícitas y descarta endpoints inválidos', () => {
  const project = normalizeProject({
    id: 'explicit-1',
    name: 'Mapa',
    type: 'concept',
    nodes: [{ id: 'a', label: 'A' }, { id: 'b', label: 'B' }],
    edges: [
      { id: 'valid', from: 'a', to: 'b', direction: 'both', relation: 'influye', fromPort: 'bottom', toPort: 'left' },
      { id: 'invalid', from: 'a', to: 'missing', direction: 'forward' },
    ],
  });
  assert.equal(project.edges.length, 1);
  assert.equal(project.edges[0].relation, 'influye');
  assert.equal(project.edges[0].direction, 'both');
  assert.equal(project.edges[0].fromPort, 'bottom');
  assert.equal(project.edges[0].toPort, 'left');
});

test('crea respaldo v2 reversible con proyectos y conversaciones locales', () => {
  const nodes = [{ id: 'a', label: 'A', detail: '', x: 10, y: 10, tone: 'blue' }, { id: 'b', label: 'B', detail: '', x: 50, y: 10, tone: 'green' }];
  const project = normalizeProject({ id: 'p', name: 'Portable', type: 'flow', nodes, edges: createEdgesFromNodes('flow', nodes) });
  const conversation = createChatConversation(123);
  const envelope = createWorkspaceEnvelope([project], [conversation]);
  assert.equal(envelope.schemaVersion, 2);
  assert.equal(envelope.projects[0].edges[0].from, 'a');
  assert.equal(envelope.conversations[0].id, conversation.id);
  assert.equal(migrateProjects(envelope).length, 1);
  assert.equal(migrateProjects({ schemaVersion: 1, exportedAt: '2026-01-01T00:00:00.000Z', projects: [project] }).length, 1);
});

test('conserva propiedades operativas y vínculo al origen de tarjetas del tablero al normalizar proyectos', () => {
  const project = normalizeProject({
    id: 'board-properties', name: 'Seguimiento', type: 'board',
    data: { board: [{ id: 'todo', title: 'Por hacer', cards: [{ id: 'task-1', title: 'Preparar entrega', detail: 'Revisar material', priority: 'high', dueDate: '2026-12-12', assignee: 'Ana', labels: ['cliente', 'entrega'], sourceType: 'document-task', sourceProjectId: 'brief-1', sourceRefId: 'page-1:line-8', sourceLabel: 'Documento · Brief · Página 1 · línea 8' }] }] },
  });
  const card = { id: 'task-1', title: 'Preparar entrega', detail: 'Revisar material', priority: 'high', dueDate: '2026-12-12', assignee: 'Ana', labels: ['cliente', 'entrega'], sourceType: 'document-task', sourceProjectId: 'brief-1', sourceRefId: 'page-1:line-8', sourceLabel: 'Documento · Brief · Página 1 · línea 8' };
  assert.deepEqual(project.data?.board?.[0].cards[0], card);
  assert.deepEqual(migrateProjects(createWorkspaceEnvelope([project]))[0].data?.board?.[0].cards[0], card);
});
