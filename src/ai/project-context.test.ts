import assert from 'node:assert/strict';
import test from 'node:test';
import { normalizeProject, type Project } from '../domain/model';
import { retrieveProjectContext } from './project-context';

function project(input: Record<string, unknown>): Project {
  return normalizeProject({
    id: 'proyecto-prueba',
    name: 'Proyecto de prueba',
    type: 'flow',
    nodes: [],
    edges: [],
    groups: [],
    pages: [],
    sources: [],
    ...input,
  });
}

const scopeAll = { mode: 'all-projects' as const, projectIds: [] };

 test('recupera texto de nodos, fuentes, documentos, diapositivas, tablero, cronograma y matriz', () => {
  const fixture = project({
    nodes: [{ id: 'n1', label: 'Investigación de usuarios', detail: 'Entrevistas sobre accesibilidad', content: 'Hallazgo local' }],
    edges: [{ id: 'e1', from: 'n1', to: 'n2', label: 'valida', direction: 'forward' }, { id: 'e2', from: 'n2', to: 'n1', label: 'relaciona', direction: 'forward' }],
    sources: [{ id: 's1', kind: 'text', title: 'Fuente de accesibilidad', fragment: 'La accesibilidad requiere contraste', capturedAt: '2026-01-01' }],
    pages: [{ id: 'page-1', title: 'Hallazgos', nodeIds: ['n1'], edgeIds: [] }],
    data: {
      document: 'Documento de estrategia y accesibilidad',
      documentPages: [{ id: 'doc-1', title: 'Conclusiones', content: 'Conclusiones de investigación sobre accesibilidad' }],
      slides: [{ id: 'slide-1', title: 'Resumen', body: 'Resumen de accesibilidad' }],
      board: [{ id: 'todo', title: 'Pendiente', cards: [{ id: 'card-1', title: 'Probar contraste', detail: 'Validar accesibilidad con usuarios' }] }],
      timeline: [{ id: 'phase-1', title: 'Investigación', date: '2026-02-01', detail: 'Entrevistas de accesibilidad' }],
      matrix: { columns: ['Criterio', 'Accesibilidad'], cells: { 'Opción A': { Accesibilidad: 'Alta' } } },
      workspacePages: [{ id: 'note-1', title: 'Nota rápida', content: 'Recordatorio de accesibilidad' }],
    },
  });

  const result = retrieveProjectContext('accesibilidad', [fixture], scopeAll, { maxResults: 30 });
  assert.match(result.contextText, /^\[1\] /);
  result.citations.forEach((citation, index) => assert.ok(result.contextText.includes(`[${index + 1}]`), citation.label));
  assert.ok(result.contextText.includes('Nodo: Investigación de usuarios'));
  assert.ok(result.contextText.includes('Fuente: Fuente de accesibilidad'));
  assert.ok(result.contextText.includes('Página de documento: Conclusiones'));
  assert.ok(result.contextText.includes('Diapositiva: Resumen'));
  assert.ok(result.contextText.includes('Tarjeta (Pendiente): Probar contraste'));
  assert.ok(result.contextText.includes('Cronograma: Investigación'));
  assert.ok(result.contextText.includes('Matriz'));
  assert.ok(result.contextText.includes('Nota: Nota rápida'));
  assert.ok(result.citations.some((citation) => citation.sourceId === 's1'));
  assert.ok(result.citations.some((citation) => citation.nodeId === 'card-1'));
});

test('respeta selected-projects y no mezcla proyectos fuera del alcance', () => {
  const first = project({ id: 'p1', name: 'Primero', nodes: [{ id: 'a', label: 'Presupuesto azul', detail: '' }] });
  const second = project({ id: 'p2', name: 'Segundo', nodes: [{ id: 'b', label: 'Presupuesto verde', detail: '' }] });
  const result = retrieveProjectContext('presupuesto', [first, second], { mode: 'selected-projects', projectIds: ['p2'] });
  assert.match(result.contextText, /Segundo/);
  assert.doesNotMatch(result.contextText, /Primero/);
  assert.ok(result.citations.every((citation) => citation.projectId === 'p2'));
});

test('general no devuelve contexto ni citas aunque haya coincidencias', () => {
  const fixture = project({ nodes: [{ id: 'n', label: 'Tema importante', detail: '' }] });
  assert.deepEqual(retrieveProjectContext('importante', [fixture], { mode: 'general', projectIds: [] }), { contextText: '', citations: [] });
});

test('prioriza coincidencias múltiples y limita resultados y caracteres de forma determinista', () => {
  const fixture = project({
    id: 'ranking',
    name: 'Ranking',
    nodes: [
      { id: 'strong', label: 'Plan de migración', detail: 'Migración técnica y migración operativa' },
      { id: 'weak', label: 'Migración', detail: 'Otro asunto' },
      { id: 'other', label: 'Documento independiente', detail: 'Contenido sin relación' },
    ],
  });
  const result = retrieveProjectContext('plan migración', [fixture], scopeAll, { maxResults: 1, maxChars: 180 });
  assert.equal(result.citations.length, 1);
  assert.equal(result.citations[0]?.nodeId, 'strong');
  assert.ok(result.contextText.length <= 180);

  const capped = retrieveProjectContext('migración', [fixture], scopeAll, { maxResults: 2, maxChars: 80 });
  assert.ok(capped.contextText.length <= 80);
  assert.ok(capped.citations.length <= 2);
});
