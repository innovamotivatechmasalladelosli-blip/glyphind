import assert from 'node:assert/strict';
import test from 'node:test';
import { normalizeProject } from './model';
import { addWorkspaceBlock, applyWorkspaceAnalysis, extractWorkspaceText } from './workspace-tools';

const project = (type: string, extra: Record<string, unknown> = {}) => normalizeProject({
  id: `test-${type}`,
  name: `Prueba ${type}`,
  type,
  nodes: [{ id: 'a', label: 'Elemento A', detail: 'Detalle A', x: 20, y: 20, tone: 'blue' }, { id: 'b', label: 'Elemento B', detail: 'Detalle B', x: 70, y: 70, tone: 'green' }],
  pages: [{ id: 'page-main', title: 'Página principal', nodeIds: ['a', 'b'], edgeIds: [] }],
  data: {},
  ...extra,
});

test('añade elementos nativos a los editores de documento, presentación y cronograma', () => {
  const documentResult = addWorkspaceBlock(project('document', { data: { document: 'Texto existente', documentPages: [{ id: 'doc-1', title: 'Entrada', content: 'Texto existente' }] } }));
  assert.equal('error' in documentResult, false);
  if ('error' in documentResult) return;
  assert.equal(documentResult.project.data?.documentPages?.length, 2);
  assert.match(documentResult.project.data?.document ?? '', /Texto existente/);

  const presentationResult = addWorkspaceBlock(project('presentation', { data: { slides: [{ id: 'slide-1', title: 'Inicio', body: 'Contexto' }] } }));
  assert.equal('error' in presentationResult, false);
  if ('error' in presentationResult) return;
  assert.equal(presentationResult.project.data?.slides?.length, 2);

  const timelineResult = addWorkspaceBlock(project('timeline', { data: { timeline: [] } }));
  assert.equal('error' in timelineResult, false);
  if ('error' in timelineResult) return;
  assert.equal(timelineResult.project.data?.timeline?.length, 1);
  assert.match(timelineResult.project.data?.timeline?.[0].date ?? '', /^\d{4}-\d{2}-\d{2}$/);
});

test('respeta WIP y solo añade tarjetas en carriles con capacidad', () => {
  const full = project('board', { data: { board: [{ id: 'doing', title: 'En curso', wipLimit: 1, cards: [{ id: 'card-1', title: 'Ocupada', detail: '' }] }] } });
  const blocked = addWorkspaceBlock(full);
  assert.ok('error' in blocked);
  assert.equal(blocked.project, full);

  const available = project('board', { data: { board: [{ id: 'todo', title: 'Por hacer', wipLimit: 2, cards: [] }] } });
  const added = addWorkspaceBlock(available);
  assert.ok(!('error' in added));
  if ('error' in added) return;
  assert.equal(added.project.data?.board?.[0].cards.length, 1);
});

test('mantiene criterios de matriz, orden del ciclo y pertenencias de Venn', () => {
  const matrix = project('matrix', { data: { matrix: { columns: ['Costo', 'Riesgo'], cells: { a: { Costo: 'bajo' }, b: { Costo: 'alto' } } } } });
  const matrixResult = addWorkspaceBlock(matrix);
  assert.ok(!('error' in matrixResult));
  if (!('error' in matrixResult)) {
    const newNode = matrixResult.project.nodes[matrixResult.project.nodes.length - 1]!;
    assert.equal(matrixResult.project.data?.matrix?.cells[newNode.id]?.Costo, '');
    assert.equal(matrixResult.project.data?.matrix?.cells[newNode.id]?.Riesgo, '');
    assert.ok(matrixResult.project.pages[0].nodeIds.includes(newNode.id));
  }

  const cycle = project('cycle', { data: { cycle: { closedLoop: false } } });
  const cycleResult = addWorkspaceBlock(cycle);
  assert.ok(!('error' in cycleResult));
  if (!('error' in cycleResult)) {
    assert.equal(cycleResult.project.nodes.length, 3);
    assert.equal(cycleResult.project.edges.length, 2);
    assert.ok(!cycleResult.project.edges.some((edge) => edge.from === cycleResult.project.nodes[cycleResult.project.nodes.length - 1]?.id && edge.to === cycleResult.project.nodes[0].id));
  }

  const venn = project('venn');
  const vennResult = addWorkspaceBlock(venn);
  assert.ok(!('error' in vennResult));
  if (!('error' in vennResult)) {
    assert.equal(vennResult.project.nodes.length, 3);
    assert.equal(vennResult.project.groups.length, 2);
    assert.ok(vennResult.project.pages[0].nodeIds.includes(vennResult.project.nodes[vennResult.project.nodes.length - 1]!.id));
  }
});

test('serializa texto especializado y contenido común sin leer URLs remotas', () => {
  const source = project('document', {
    data: { documentPages: [{ id: 'doc', title: 'Capítulo', content: 'La privacidad local es importante.' }], workspaceContent: 'Nota de contexto', workspacePages: [{ id: 'p1', title: 'Apuntes', content: 'La búsqueda debe mantenerse local.' }] },
    nodes: [{ id: 'a', label: 'Fuente', detail: '', x: 20, y: 20, tone: 'blue', sourceUrl: 'https://example.com', content: 'Fragmento guardado localmente' }],
  });
  const text = extractWorkspaceText(source);
  assert.match(text, /Capítulo/);
  assert.match(text, /privacidad local/);
  assert.match(text, /Nota de contexto/);
  assert.match(text, /búsqueda debe mantenerse local/);
  assert.doesNotMatch(text, /https:\/\/example\.com/);
  assert.match(text, /Fragmento guardado localmente/);
});

test('los campos opcionales comunes sobreviven la normalización de proyectos', () => {
  const source = project('flow', { data: { workspaceContent: 'Brief local', workspaceAccent: 'sage', workspacePages: [{ id: 'p1', title: 'Notas', content: 'Borrador' }] } });
  const normalized = normalizeProject(source);
  assert.equal(normalized.data?.workspaceContent, 'Brief local');
  assert.equal(normalized.data?.workspaceAccent, 'sage');
  assert.equal(normalized.data?.workspacePages?.[0].content, 'Borrador');
});

test('aplica hallazgos IA con adaptadores propios a todos los modelos sin reemplazar lo existente', () => {
  const analysis = {
    title: 'Síntesis de prueba',
    summary: 'Resumen local basado en contenido del proyecto.',
    keySentences: ['La primera idea contiene evidencia y contexto suficientes.', 'La segunda idea propone revisar el siguiente paso.'],
    sections: ['Primera idea', 'Segunda idea'],
    paragraphs: [], keywords: ['evidencia'], evidence: [], modelUsed: false,
  };
  const types = ['document', 'presentation', 'board', 'timeline', 'matrix', 'cycle', 'venn', 'flow'];
  for (const type of types) {
    const base = project(type, { data: type === 'document' ? { documentPages: [{ id: 'old', title: 'Existente', content: 'No reemplazar' }] } : type === 'presentation' ? { slides: [{ id: 'old', title: 'Existente', body: 'No reemplazar' }] } : type === 'board' ? { board: [{ id: 'old', title: 'Por hacer', cards: [{ id: 'card-old', title: 'Existente', detail: '' }] }] } : type === 'timeline' ? { timeline: [{ id: 'phase-old', title: 'Existente', date: '2026-01-01', detail: '' }] } : type === 'matrix' ? { matrix: { columns: ['Criterio'], cells: {} } } : type === 'cycle' ? { cycle: { closedLoop: false } } : {} });
    const result = applyWorkspaceAnalysis(base, analysis);
    assert.ok(!('error' in result), `${type} should accept findings`);
    if ('error' in result) continue;
    assert.ok(result.project.sources.length > base.sources.length, `${type} should retain local provenance`);
    if (type === 'document') {
      assert.equal(result.project.data?.documentPages?.length, 2);
      assert.equal(result.project.data?.documentPages?.[0].content, 'No reemplazar');
    } else if (type === 'presentation') {
      assert.equal(result.project.data?.slides?.length, 2);
      assert.match(result.project.data?.slides?.[1].body ?? '', /primera idea/i);
    } else if (type === 'board') {
      assert.equal(result.project.data?.board?.[0].cards.length, 3);
      assert.equal(result.project.data?.board?.[0].cards[0].title, 'Existente');
    } else if (type === 'timeline') {
      assert.equal(result.project.data?.timeline?.length, 3);
      assert.equal(result.project.data?.timeline?.[0].title, 'Existente');
    } else if (type === 'matrix') {
      assert.equal(result.project.nodes.length, base.nodes.length + 2);
      assert.ok(result.project.data?.matrix?.cells[result.project.nodes[2].id]?.Criterio);
    } else if (type === 'cycle') {
      assert.equal(result.project.nodes.length, base.nodes.length + 2);
      assert.equal(result.project.edges.length, result.project.nodes.length - 1);
    } else if (type === 'venn') {
      assert.equal(result.project.nodes.length, base.nodes.length + 2);
      assert.equal(result.project.groups.length, 2);
    } else {
      assert.equal(result.project.nodes.length, base.nodes.length + 3);
      assert.equal(result.project.edges.length, base.edges.length + 2);
    }
  }
});
