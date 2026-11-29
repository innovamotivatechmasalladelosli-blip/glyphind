import type { DiagramNode, DocumentPage, Project, Slide, TimelineItem, BoardColumn, GlyphindPage, GlyphindSource } from './model';
import { createLocalId } from './ids';
import { createCycleEdges, ensureVennGroups, readCycleData, readMatrixData } from './semantics';
import type { LocalAnalysisResult } from '../workers/analysis.worker';

export type WorkspaceAccent = 'default' | 'sage' | 'indigo' | 'clay';
export type WorkspacePage = { id: string; title: string; content: string };
export type AddWorkspaceBlockResult = { project: Project; message: string } | { project: Project; error: string };

function syncPrimaryPage(project: Project, nodes: DiagramNode[], edges: Project['edges']): GlyphindPage[] {
  const primary = project.pages[0] ?? { id: 'page-main', title: 'Página principal', nodeIds: [], edgeIds: [] };
  return [{ ...primary, nodeIds: nodes.map((node) => node.id), edgeIds: edges.map((edge) => edge.id) }, ...project.pages.slice(1)];
}

function makeNode(project: Project, label: string, detail: string, index: number): DiagramNode {
  return {
    id: createLocalId('block'), label, detail,
    x: 15 + (index % 4) * 22, y: 20 + Math.floor(index / 4) * 24,
    tone: ['blue', 'lilac', 'green', 'orange'][index % 4], kind: 'text',
  };
}

export function addWorkspaceBlock(project: Project, title = 'Nuevo bloque'): AddWorkspaceBlockResult {
  const id = createLocalId('block');
  const cleanTitle = title.trim().slice(0, 120) || 'Nuevo bloque';

  if (project.type === 'document') {
    const pages: DocumentPage[] = project.data?.documentPages?.length
      ? project.data.documentPages
      : [{ id: createLocalId('document-page'), title: 'Documento', content: project.data?.document ?? '' }];
    const page = { id: createLocalId('document-page'), title: cleanTitle, content: `## ${cleanTitle}\n\nEscribe aquí el contenido de este bloque.` };
    return { project: { ...project, data: { ...project.data, documentPages: [...pages, page], document: [...pages, page].map((item) => item.content).join('\n\n') } }, message: 'Sección añadida como página del documento' };
  }

  if (project.type === 'presentation') {
    const slides: Slide[] = project.data?.slides ?? [];
    const slide: Slide = { id: createLocalId('slide'), title: cleanTitle, body: 'Desarrolla la idea principal de esta diapositiva.' };
    return { project: { ...project, data: { ...project.data, slides: [...slides, slide] } }, message: 'Diapositiva añadida' };
  }

  if (project.type === 'board') {
    const columns: BoardColumn[] = project.data?.board?.length
      ? project.data.board
      : [{ id: createLocalId('column'), title: 'Por hacer', cards: [] }];
    const availableIndex = columns.findIndex((column) => column.wipLimit == null || column.cards.length < column.wipLimit);
    if (availableIndex < 0) return { project, error: 'Todos los carriles alcanzaron su límite WIP; libera espacio antes de añadir otra tarjeta.' };
    const next = columns.map((column, index) => index === availableIndex
      ? { ...column, cards: [...column.cards, { id, title: cleanTitle, detail: 'Añade contexto, responsable o criterio de finalización.' }] }
      : column);
    return { project: { ...project, data: { ...project.data, board: next } }, message: `Tarjeta añadida a «${columns[availableIndex].title}»` };
  }

  if (project.type === 'timeline') {
    const items: TimelineItem[] = project.data?.timeline ?? [];
    const phase: TimelineItem = { id, title: cleanTitle, date: new Date().toISOString().slice(0, 10), detail: 'Define el entregable de esta fase.' };
    return { project: { ...project, data: { ...project.data, timeline: [...items, phase] } }, message: 'Fase añadida al cronograma' };
  }

  const node = makeNode(project, cleanTitle, 'Añade detalles a este bloque.', project.nodes.length);
  const nodes = [...project.nodes, node];

  if (project.type === 'matrix') {
    const matrix = readMatrixData(project);
    const cells = { ...matrix.cells, [node.id]: Object.fromEntries(matrix.columns.map((column) => [column, ''])) };
    const nextMatrix = { ...matrix, cells };
    return {
      project: { ...project, nodes, pages: syncPrimaryPage(project, nodes, project.edges), data: { ...project.data, matrix: nextMatrix } },
      message: 'Opción añadida a la matriz; sus criterios quedan listos para completar',
    };
  }

  if (project.type === 'cycle') {
    const oldIds = new Set(project.nodes.map((item) => item.id));
    const externalEdges = project.edges.filter((edge) => !oldIds.has(edge.from) || !oldIds.has(edge.to));
    const edges = [...externalEdges, ...createCycleEdges(nodes, readCycleData(project).closedLoop)];
    return {
      project: { ...project, nodes, edges, pages: syncPrimaryPage(project, nodes, edges) },
      message: 'Paso añadido y orden del ciclo actualizado',
    };
  }

  if (project.type === 'venn') {
    return {
      project: { ...project, nodes, groups: ensureVennGroups(project), pages: syncPrimaryPage(project, nodes, project.edges) },
      message: 'Elemento añadido a los conjuntos; elige sus pertenencias en el editor',
    };
  }

  const edges = project.edges;
  return {
    project: { ...project, nodes, pages: syncPrimaryPage(project, nodes, edges) },
    message: 'Bloque añadido al lienzo',
  };
}

function labelFromFact(fact: string): string {
  const clean = fact.replace(/^[-•\d.)\s]+/, '').replace(/[.!?]+$/, '').trim();
  const words = clean.split(/\s+/);
  return `${words.slice(0, 7).join(' ').slice(0, 58)}${words.length > 7 ? '…' : ''}` || 'Hallazgo local';
}

function makeAnalysisSource(analysis: LocalAnalysisResult): GlyphindSource {
  return {
    id: createLocalId('source'), kind: 'inference', title: `Análisis local: ${analysis.title}`.slice(0, 140),
    capturedAt: new Date().toISOString(), fragment: analysis.summary.slice(0, 280),
    generatedBy: analysis.modelUsed ? 'local-model' : 'rules', confidence: 0.8,
  };
}

export function applyWorkspaceAnalysis(project: Project, analysis: LocalAnalysisResult): AddWorkspaceBlockResult {
  const facts = [...new Set((analysis.keySentences.length ? analysis.keySentences : analysis.paragraphs)
    .map((value) => value.replace(/\s+/g, ' ').trim()).filter((value) => value.length >= 12))].slice(0, 8);
  if (!facts.length) return { project, error: 'No hay hallazgos suficientemente completos para aplicar al editor.' };
  const source = makeAnalysisSource(analysis);
  const sources = [...project.sources, source];
  const title = labelFromFact(analysis.title || 'Síntesis local');

  if (project.type === 'document') {
    const pages: DocumentPage[] = project.data?.documentPages?.length
      ? project.data.documentPages
      : [{ id: createLocalId('document-page'), title: 'Documento', content: project.data?.document ?? '' }];
    const content = [`# ${analysis.title || 'Síntesis local'}`, analysis.summary, ...facts.map((fact) => `- ${fact}`)].filter(Boolean).join('\n\n');
    const page: DocumentPage = { id: createLocalId('document-page'), title: 'Síntesis local', content };
    const nextPages = [...pages, page];
    return { project: { ...project, sources, data: { ...project.data, documentPages: nextPages, document: nextPages.map((item) => item.content).join('\n\n---\n\n') } }, message: 'Síntesis y frases locales añadidas como página del documento' };
  }

  if (project.type === 'presentation') {
    const slides = project.data?.slides ?? [];
    const slide: Slide = { id: createLocalId('slide'), title: analysis.title || 'Síntesis local', body: [analysis.summary, ...facts.map((fact) => `• ${fact}`)].filter(Boolean).join('\n\n') };
    return { project: { ...project, sources, data: { ...project.data, slides: [...slides, slide] } }, message: 'Síntesis local añadida como diapositiva editable' };
  }

  if (project.type === 'board') {
    const columns: BoardColumn[] = project.data?.board?.length ? project.data.board : [{ id: createLocalId('column'), title: 'Hallazgos', cards: [] }];
    const remainingCapacity = columns.reduce((total, column) => total + (column.wipLimit == null ? facts.length : Math.max(0, column.wipLimit - column.cards.length)), 0);
    const count = Math.min(facts.length, remainingCapacity);
    if (count === 0) return { project, error: 'No hay espacio disponible en el tablero: todos los carriles alcanzaron su límite WIP.' };
    let cursor = 0;
    const nextColumns = columns.map((column) => {
      const capacity = column.wipLimit == null ? count - cursor : Math.max(0, column.wipLimit - column.cards.length);
      const batch = facts.slice(cursor, cursor + Math.max(0, capacity));
      cursor += batch.length;
      return batch.length ? { ...column, cards: [...column.cards, ...batch.map((fact) => ({ id: createLocalId('card'), title: labelFromFact(fact), detail: fact }))] } : column;
    });
    return { project: { ...project, sources, data: { ...project.data, board: nextColumns } }, message: count < facts.length ? `${count} de ${facts.length} hallazgos añadidos; el resto quedó sin aplicar por límites WIP` : `${count} tarjetas con hallazgos locales añadidas al tablero` };
  }

  if (project.type === 'timeline') {
    const items = project.data?.timeline ?? [];
    const phases = facts.map((fact, index): TimelineItem => {
      const date = new Date();
      date.setDate(date.getDate() + index);
      return { id: createLocalId('phase'), title: labelFromFact(fact), date: date.toISOString().slice(0, 10), detail: fact };
    });
    return { project: { ...project, sources, data: { ...project.data, timeline: [...items, ...phases] } }, message: `${phases.length} fases editables añadidas al cronograma` };
  }

  if (project.type === 'matrix') {
    const matrix = readMatrixData(project);
    const additions = facts.map((fact, index) => makeNode(project, labelFromFact(fact), fact, project.nodes.length + index));
    const cells = { ...matrix.cells, ...Object.fromEntries(additions.map((node) => [node.id, Object.fromEntries(matrix.columns.map((column, index) => [column, index === 0 ? node.detail : '']))])) };
    const nodes = [...project.nodes, ...additions];
    const pages = syncPrimaryPage(project, nodes, project.edges);
    return { project: { ...project, nodes, pages, sources, data: { ...project.data, matrix: { ...matrix, cells } } }, message: `${additions.length} opciones añadidas; los hallazgos se colocaron en el primer criterio para revisión` };
  }

  if (project.type === 'cycle') {
    const additions = facts.map((fact, index) => makeNode(project, labelFromFact(fact), fact, project.nodes.length + index));
    const nodes = [...project.nodes, ...additions];
    const oldIds = new Set(project.nodes.map((node) => node.id));
    const externalEdges = project.edges.filter((edge) => !oldIds.has(edge.from) || !oldIds.has(edge.to));
    const edges = [...externalEdges, ...createCycleEdges(nodes, readCycleData(project).closedLoop)];
    return { project: { ...project, nodes, edges, pages: syncPrimaryPage(project, nodes, edges), sources }, message: `${additions.length} pasos añadidos al final del ciclo; revisa el orden y las relaciones` };
  }

  if (project.type === 'venn') {
    const additions = facts.map((fact, index) => makeNode(project, labelFromFact(fact), fact, project.nodes.length + index));
    const nodes = [...project.nodes, ...additions];
    return { project: { ...project, nodes, groups: ensureVennGroups(project), pages: syncPrimaryPage(project, nodes, project.edges), sources }, message: `${additions.length} elementos añadidos sin asignar; clasifícalos en los conjuntos` };
  }

  const root = makeNode(project, title, analysis.summary || 'Resumen generado con análisis local.', project.nodes.length);
  root.tone = 'dark';
  const additions = facts.map((fact, index) => makeNode(project, labelFromFact(fact), fact, project.nodes.length + index + 1));
  const inferenceSources = [root, ...additions].map((node, index): GlyphindSource => ({
    id: createLocalId('source'), kind: 'inference', title: index === 0 ? `Resumen: ${analysis.title}` : `Hallazgo ${index}`,
    capturedAt: new Date().toISOString(), fragment: (index === 0 ? analysis.summary : facts[index - 1]).slice(0, 280),
    nodeIds: [node.id], generatedBy: analysis.modelUsed ? 'local-model' : 'rules', confidence: 0.8,
  }));
  [root, ...additions].forEach((node, index) => { node.evidenceId = inferenceSources[index].id; node.inference = analysis.modelUsed ? 'local-model' : 'rules'; node.content = index === 0 ? analysis.summary : facts[index - 1]; });
  const edges = [...project.edges, ...additions.map((node) => ({ id: createLocalId('edge'), from: root.id, to: node.id, direction: 'forward' as const, relation: 'hallazgo local', label: 'hallazgo local', confidence: 0.8 }))];
  const nodes = [...project.nodes, root, ...additions];
  return { project: { ...project, nodes, edges, pages: syncPrimaryPage(project, nodes, edges), sources: [...sources, ...inferenceSources] }, message: `${additions.length} bloques con frases verificables añadidos al lienzo` };
}

export function extractWorkspaceText(project: Project): string {
  const sections = [project.name, project.data?.workspaceContent ?? ''];
  sections.push(...(project.data?.workspacePages ?? []).map((page) => `${page.title}\n${page.content}`));
  if (project.type === 'document') {
    sections.push(...(project.data?.documentPages ?? []).map((page) => `${page.title}\n${page.content}`));
    if (!project.data?.documentPages?.length && project.data?.document) sections.push(project.data.document);
  } else if (project.type === 'presentation') {
    sections.push(...(project.data?.slides ?? []).map((slide) => `${slide.title}\n${slide.body}`));
  } else if (project.type === 'board') {
    sections.push(...(project.data?.board ?? []).flatMap((column) => [column.title, ...column.cards.map((card) => `${card.title}\n${card.detail}`)]));
  } else if (project.type === 'timeline') {
    sections.push(...(project.data?.timeline ?? []).map((item) => `${item.title} · ${item.date}\n${item.detail}`));
  } else if (project.type === 'matrix') {
    const matrix = readMatrixData(project);
    sections.push(matrix.columns.join(' · '), ...project.nodes.map((node) => `${node.label}\n${matrix.columns.map((column) => `${column}: ${matrix.cells[node.id]?.[column] ?? ''}`).join('\n')}`));
  } else if (project.type === 'cycle') {
    sections.push(...project.nodes.map((node, index) => `${index + 1}. ${node.label}\n${node.detail}`));
  } else if (project.type === 'venn') {
    const groups = ensureVennGroups(project);
    sections.push(...groups.map((group) => `${group.label}: ${group.nodeIds.map((nodeId) => project.nodes.find((node) => node.id === nodeId)?.label).filter(Boolean).join(', ')}`));
    sections.push(...project.nodes.map((node) => `${node.label}\n${node.detail}`));
  } else {
    sections.push(...project.nodes.map((node) => `${node.label}\n${node.detail}\n${node.content ?? ''}`));
    sections.push(...project.edges.map((edge) => `${project.nodes.find((node) => node.id === edge.from)?.label ?? ''} ${edge.relation ?? edge.label ?? 'se relaciona con'} ${project.nodes.find((node) => node.id === edge.to)?.label ?? ''}`));
  }
  sections.push(...(project.sources ?? []).map((source) => `${source.title ?? ''}\n${source.fragment ?? ''}`));
  return sections.map((value) => value.trim()).filter(Boolean).join('\n\n').slice(0, 50_000);
}
