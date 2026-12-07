import { Component, Fragment, StrictMode, useEffect, useLayoutEffect, useMemo, useRef, useState, type ChangeEvent, type ErrorInfo, type FormEvent, type MouseEvent as ReactMouseEvent, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { analyzeLocally, localAiModes } from './ai/localAi';
import { populateProjectFromAnalysis } from './domain/diagram-generation';
import { createEdgesFromNodes, createWorkspaceEnvelope, migrateProjects, type DiagramNode, type DocumentPage, type EdgeDirection, type EdgePort, type GlyphindEdge, type GlyphindSource, type GlyphindOperationChange, type NodeShape, type Project, type ProjectData, type Slide, type BoardCard, type BoardColumn, type TimelineItem } from './domain/model';
import { exportExcalidraw, exportMermaid, importExcalidraw, importMarkdown, importMermaid, readFormatPlugins, writeFormatPlugins, type FormatPlugin } from './domain/formats';
import { loadWorkspace, persistWorkspace } from './storage/workspace';
import { WorkspaceAutosaver, type WorkspaceSaveStatus } from './storage/workspace-autosave';
import { WorkspaceSaveIndicator, WorkspaceSaveProvider } from './components/workspace-save-status';
import { collectProjectDiff, describeProjectChange, mergeDiffs } from './domain/history';
import { exportProjectSvg } from './domain/svg';
import { applyLocalTemplate as applyTemplateProject, createLocalTemplate, readLocalTemplates, writeLocalTemplates, type LocalTemplate } from './domain/templates';
import { formatAdapterRegistry } from './domain/format-adapters';
import { ensureVennGroups, readCycleData, readMatrixData } from './domain/semantics';
import { formatSharedDocument, parseShareTarget } from './domain/share-target';
import { createLocalId } from './domain/ids';
import { boardCardSourceKey, collectTaskCandidates, filterNewTaskCandidates } from './domain/task-import';
import { mergeChatConversations, normalizeChatConversation, type ChatConversation } from './domain/conversations';
import { appendConnectedNode, createConnectorEdge, reconnectConnector } from './domain/connectors';
import { readFavoriteProjectIds, selectLibraryProjects, toggleFavoriteProject, writeFavoriteProjectIds, type ProjectSort } from './domain/project-library';
import { moveBoardCard, normalizeTimelineDependencies, reorderBoardColumn, toggleDependency } from './domain/board-timeline';
import { filterBoardCards, isValidBoardDate } from './domain/board-search';
import { syncPresentationSlides as mergePresentationSlides } from './domain/presentation-slides';
import { alignSelectedNodes, distributeSelectedNodes, snapCanvasCoordinate, type CanvasAlignmentStrategy, type CanvasLayoutAxis } from './domain/canvas-layout';
import { normalizeCanvasRect, selectNodesInRectangle, type CanvasRect, type CanvasSelectionMode } from './domain/canvas-selection';
import { MAX_WEB_SOURCE_BYTES, readBoundedTextResponse } from './domain/source-read';
import type { LocalAnalysisMode, LocalAnalysisProgress, LocalAnalysisResult } from './workers/analysis.worker';
import { AnalysisReview, OutlinePanel } from './components/local-panels';
import { WorkspaceToolDock, type WorkspaceToolId } from './components/workspace-toolkit';
import { SemanticDiagramEditor } from './components/semantic-diagram-editor';
import { UrlProxyConsent } from './components/url-proxy-consent';
import { ChatAssistant } from './components/chat-assistant';
import { conversationRepository } from './storage/conversations';
import { readTextViaUrlProxy } from './domain/url-proxy-client';
import './styles.css';

type IconName =
  | 'menu' | 'plus' | 'grid' | 'folder' | 'flow' | 'checklist' | 'team' | 'community'
  | 'archive' | 'search' | 'filter' | 'more' | 'edit' | 'copy' | 'trash' | 'arrow'
  | 'close' | 'back' | 'save' | 'share' | 'add' | 'command' | 'chevron' | 'spark';
type ExportFormat = string;
type InstallPromptEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }> };
const CANVAS_WINDOW_SIZE = 80;

type DiagramType = {
  id: string;
  label: string;
  description: string;
  icon: IconName;
  color: string;
  soft: string;
  group: DiagramGroup;
};

type DiagramGroup = 'diagram' | 'planning' | 'content' | 'people';

const diagramGroups: { id: DiagramGroup; label: string }[] = [
  { id: 'diagram', label: 'Diagramas' },
  { id: 'planning', label: 'Planificación' },
  { id: 'content', label: 'Contenido' },
  { id: 'people', label: 'Personas' },
];

const STORAGE_KEY = 'glyphind-projects-v1';
const FAVORITES_STORAGE_KEY = 'glyphind-favorites-v1';

const diagramTypes: DiagramType[] = [
  { id: 'flow', label: 'Flujo', description: 'Procesos, decisiones y recorridos', icon: 'flow', color: '#5b63d8', soft: '#eef0ff', group: 'diagram' },
  { id: 'tasks', label: 'Pendientes', description: 'Listas, prioridades y avances', icon: 'checklist', color: '#db744f', soft: '#fff0e9', group: 'planning' },
  { id: 'document', label: 'Documento', description: 'Redacción, revisión y entrega', icon: 'folder', color: '#3478b9', soft: '#e8f3ff', group: 'content' },
  { id: 'presentation', label: 'Presentación', description: 'Narrativa, diapositivas y revisión', icon: 'grid', color: '#bc633f', soft: '#fff0e8', group: 'content' },
  { id: 'concept', label: 'Mapa conceptual', description: 'Conceptos, relaciones y síntesis', icon: 'command', color: '#2e8c86', soft: '#e7f8f5', group: 'diagram' },
  { id: 'mindmap', label: 'Mapa mental', description: 'Ideas que crecen desde un centro', icon: 'spark', color: '#bd8b31', soft: '#fff7df', group: 'diagram' },
  { id: 'matrix', label: 'Matriz comparativa', description: 'Compara criterios, opciones y decisiones', icon: 'grid', color: '#8b5ca9', soft: '#f4edfa', group: 'diagram' },
  { id: 'pyramid', label: 'Pirámide', description: 'Ordena información por niveles de importancia', icon: 'arrow', color: '#c46b4c', soft: '#fff0e9', group: 'diagram' },
  { id: 'cycle', label: 'Ciclo', description: 'Explica procesos repetitivos y recorridos', icon: 'arrow', color: '#2b8e78', soft: '#e7f7f1', group: 'diagram' },
  { id: 'venn', label: 'Conjuntos', description: 'Encuentra coincidencias y diferencias', icon: 'community', color: '#a45dbd', soft: '#f7eafa', group: 'diagram' },
  { id: 'timeline', label: 'Cronograma', description: 'Fases, dependencias y fechas', icon: 'arrow', color: '#7c5ab5', soft: '#f1ebff', group: 'planning' },
  { id: 'board', label: 'Tablero', description: 'Entrada, progreso, revisión y cierre', icon: 'checklist', color: '#2b8e78', soft: '#e7f7f1', group: 'planning' },
  { id: 'custom', label: 'Flujo personalizado', description: 'Construye cualquier proceso', icon: 'add', color: '#5b63d8', soft: '#eef0ff', group: 'diagram' },
  { id: 'team', label: 'Equipo', description: 'Roles, personas y estructura', icon: 'team', color: '#2b8e78', soft: '#e7f7f1', group: 'people' },
  { id: 'community', label: 'Comunidad', description: 'Relaciones, grupos y conexiones', icon: 'community', color: '#a45dbd', soft: '#f7eafa', group: 'people' },
];

const availableDiagramTypes = diagramTypes;

const featuredDiagramTypes: DiagramType[] = [
  { ...diagramTypes.find((item) => item.id === 'flow')!, label: 'Flujo', description: 'Procesos, decisiones y recorridos' },
  { ...diagramTypes.find((item) => item.id === 'mindmap')!, label: 'Resumen mental', description: 'Ideas principales que crecen desde un centro' },
  { ...diagramTypes.find((item) => item.id === 'concept')!, label: 'Resumen conceptual', description: 'Conceptos, relaciones y síntesis visual' },
  { ...diagramTypes.find((item) => item.id === 'custom')!, label: 'Flujo personalizado', description: 'Construye tu propio organizador desde cero' },
];
const featuredDiagramIds = new Set(featuredDiagramTypes.map((item) => item.id));

const defaultNodes: Record<string, DiagramNode[]> = {
  flow: [
    { id: 'start', label: 'Inicio del proyecto', detail: 'Punto de partida', x: 10, y: 38, tone: 'blue' },
    { id: 'step', label: 'Definir objetivo', detail: 'Paso 01', x: 39, y: 25, tone: 'dark' },
    { id: 'decision', label: '¿Está listo?', detail: 'Decisión', x: 68, y: 42, tone: 'lilac' },
    { id: 'end', label: 'Lanzamiento', detail: 'Resultado', x: 80, y: 70, tone: 'green' },
  ],
  tasks: [
    { id: 'backlog', label: 'Ideas por revisar', detail: '5 pendientes', x: 16, y: 20, tone: 'orange' },
    { id: 'today', label: 'Para hoy', detail: '3 tareas', x: 48, y: 43, tone: 'dark' },
    { id: 'done', label: 'Completado', detail: '12 entregas', x: 74, y: 66, tone: 'green' },
  ],
  team: [
    { id: 'lead', label: 'Dirección', detail: '1 persona', x: 42, y: 16, tone: 'blue' },
    { id: 'design', label: 'Diseño', detail: '3 personas', x: 16, y: 58, tone: 'lilac' },
    { id: 'dev', label: 'Producto', detail: '4 personas', x: 69, y: 58, tone: 'green' },
  ],
  community: [
    { id: 'center', label: 'Glyphind', detail: 'Punto central', x: 43, y: 39, tone: 'dark' },
    { id: 'one', label: 'Diseñadores', detail: '14 miembros', x: 14, y: 16, tone: 'lilac' },
    { id: 'two', label: 'Constructores', detail: '28 miembros', x: 74, y: 16, tone: 'blue' },
    { id: 'three', label: 'Curiosos', detail: '42 miembros', x: 73, y: 72, tone: 'orange' },
  ],
  mindmap: [
    { id: 'idea', label: 'Idea central', detail: 'El punto de partida', x: 41, y: 38, tone: 'dark' },
    { id: 'a', label: 'Contexto', detail: 'Lo que ya sabemos', x: 13, y: 18, tone: 'blue' },
    { id: 'b', label: 'Posibilidades', detail: 'Lo que podemos crear', x: 74, y: 18, tone: 'lilac' },
    { id: 'c', label: 'Siguiente paso', detail: 'Lo que haremos ahora', x: 71, y: 72, tone: 'green' },
  ],
  document: [
    { id: 'brief', label: 'Entrada de contenido', detail: 'Texto o archivo fuente', x: 8, y: 38, tone: 'blue' },
    { id: 'review', label: 'Revisión editorial', detail: 'Claridad y estructura', x: 35, y: 24, tone: 'lilac' },
    { id: 'approval', label: 'Aprobación', detail: 'Responsable y criterios', x: 62, y: 42, tone: 'orange' },
    { id: 'export', label: 'Exportar documento', detail: 'PDF / DOCX / Markdown', x: 80, y: 68, tone: 'green' },
  ],
  presentation: [
    { id: 'pbrief', label: 'Brief', detail: 'Objetivo y audiencia', x: 8, y: 38, tone: 'blue' },
    { id: 'story', label: 'Narrativa', detail: 'Guion y estructura', x: 35, y: 24, tone: 'lilac' },
    { id: 'slides', label: 'Diapositivas', detail: 'Diseño y contenido', x: 62, y: 42, tone: 'orange' },
    { id: 'delivery', label: 'Entrega', detail: 'Revisión final', x: 80, y: 68, tone: 'green' },
  ],
  concept: [
    { id: 'topic', label: 'Tema central', detail: 'Pregunta que guía el mapa', x: 40, y: 40, tone: 'dark' },
    { id: 'concepts', label: 'Conceptos clave', detail: 'Ideas principales', x: 12, y: 18, tone: 'blue' },
    { id: 'relations', label: 'Relaciones', detail: 'Causas y consecuencias', x: 72, y: 18, tone: 'lilac' },
    { id: 'summary', label: 'Síntesis visual', detail: 'Conclusión compartible', x: 70, y: 72, tone: 'green' },
  ],
  timeline: [
    { id: 'scope', label: 'Alcance', detail: 'Resultado esperado', x: 8, y: 38, tone: 'blue' },
    { id: 'phases', label: 'Fases y tareas', detail: 'Desglose del trabajo', x: 35, y: 24, tone: 'lilac' },
    { id: 'dependencies', label: 'Dependencias', detail: 'Bloqueos y precedencias', x: 62, y: 42, tone: 'orange' },
    { id: 'calendar', label: 'Calendario', detail: 'Fechas de entrega', x: 80, y: 68, tone: 'green' },
  ],
  board: [
    { id: 'backlog', label: 'Entrada', detail: 'Ideas y solicitudes', x: 8, y: 38, tone: 'blue' },
    { id: 'progress', label: 'En progreso', detail: 'Límite WIP', x: 35, y: 24, tone: 'orange' },
    { id: 'qa', label: 'Revisión', detail: 'Criterios de aceptación', x: 62, y: 42, tone: 'lilac' },
    { id: 'done', label: 'Hecho', detail: 'Resultado verificable', x: 80, y: 68, tone: 'green' },
  ],
  custom: [
    { id: 'trigger', label: 'Disparador', detail: 'Qué inicia el flujo', x: 8, y: 38, tone: 'blue' },
    { id: 'process', label: 'Transformación', detail: 'Regla o proceso', x: 35, y: 24, tone: 'lilac' },
    { id: 'condition', label: 'Decisión', detail: 'Condición y caminos', x: 62, y: 42, tone: 'orange' },
    { id: 'output', label: 'Salida', detail: 'Resultado final', x: 80, y: 68, tone: 'green' },
  ],
  brace: [
    { id: 'topic', label: 'Tema principal', detail: 'Idea general', x: 12, y: 50, tone: 'dark' },
    { id: 'branch', label: 'Categoría', detail: 'Primera división', x: 38, y: 30, tone: 'blue' },
    { id: 'detail-a', label: 'Detalle A', detail: 'Información específica', x: 70, y: 20, tone: 'lilac' },
    { id: 'detail-b', label: 'Detalle B', detail: 'Información específica', x: 70, y: 48, tone: 'green' },
    { id: 'detail-c', label: 'Detalle C', detail: 'Información específica', x: 70, y: 76, tone: 'orange' },
  ],
  matrix: [
    { id: 'option-a', label: 'Opción A', detail: 'Criterio 1 · Criterio 2', x: 25, y: 27, tone: 'blue' },
    { id: 'option-b', label: 'Opción B', detail: 'Criterio 1 · Criterio 2', x: 72, y: 27, tone: 'lilac' },
    { id: 'choice', label: 'Decisión', detail: 'Resultado comparado', x: 50, y: 72, tone: 'green' },
  ],
  pyramid: [
    { id: 'level-1', label: 'Nivel 1', detail: 'Prioridad máxima', x: 50, y: 18, tone: 'dark' },
    { id: 'level-2', label: 'Nivel 2', detail: 'Puntos importantes', x: 32, y: 48, tone: 'blue' },
    { id: 'level-3', label: 'Nivel 3', detail: 'Detalles y ejemplos', x: 68, y: 48, tone: 'lilac' },
    { id: 'base', label: 'Base', detail: 'Contexto de apoyo', x: 50, y: 78, tone: 'green' },
  ],
  cycle: [
    { id: 'cycle-a', label: 'Observar', detail: 'Recopilar señales', x: 50, y: 15, tone: 'blue' },
    { id: 'cycle-b', label: 'Analizar', detail: 'Encontrar patrones', x: 78, y: 50, tone: 'lilac' },
    { id: 'cycle-c', label: 'Actuar', detail: 'Aplicar una respuesta', x: 50, y: 82, tone: 'green' },
    { id: 'cycle-d', label: 'Aprender', detail: 'Mejorar el siguiente ciclo', x: 22, y: 50, tone: 'orange' },
  ],
  venn: [
    { id: 'set-a', label: 'Grupo A', detail: 'Características propias', x: 30, y: 43, tone: 'blue' },
    { id: 'shared', label: 'En común', detail: 'Coincidencias', x: 50, y: 50, tone: 'dark' },
    { id: 'set-b', label: 'Grupo B', detail: 'Características propias', x: 70, y: 43, tone: 'lilac' },
  ],
};

function Icon({ name, size = 18 }: { name: IconName; size?: number }) {
  const paths: Record<IconName, string> = {
    menu: 'M4 6h16M4 12h16M4 18h16',
    plus: 'M12 5v14M5 12h14',
    grid: 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z',
    folder: 'M3 6.5A1.5 1.5 0 0 1 4.5 5h5l2 2h8A1.5 1.5 0 0 1 21 8.5v9A1.5 1.5 0 0 1 19.5 19h-15A1.5 1.5 0 0 1 3 17.5z',
    flow: 'M5 5h4v4H5zM15 15h4v4h-4zM15 5h4v4h-4zM7 9v3a2 2 0 0 0 2 2h6M17 9v3',
    checklist: 'M6 5h14M6 12h14M6 19h14M3.5 5.5h.01M3.5 12h.01M3.5 19h.01',
    team: 'M8 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6ZM16.5 10a2.5 2.5 0 1 0 0-5M3 19a5 5 0 0 1 10 0M15 14a4 4 0 0 1 5 5',
    community: 'M12 12a3 3 0 1 0 0-6 3 3 0 0 0 0 6ZM5 17a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5ZM19 17a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5ZM7 18a5 5 0 0 1 10 0',
    archive: 'M4 7h16M5 7v11h14V7M9 11h6M6 4h12l1 3H5z',
    search: 'm20 20-4.5-4.5M11 18a7 7 0 1 1 0-14 7 7 0 0 1 0 14Z',
    filter: 'M4 6h16M7 12h10M10 18h4',
    more: 'M5 12h.01M12 12h.01M19 12h.01',
    edit: 'm4 16.5-.8 3.3 3.3-.8L19 6.5a2.1 2.1 0 0 0-3-3zM14 6l4 4',
    copy: 'M8 8V5.5A1.5 1.5 0 0 1 9.5 4h9A1.5 1.5 0 0 1 20 5.5v9a1.5 1.5 0 0 1-1.5 1.5H16M5.5 8h9A1.5 1.5 0 0 1 16 9.5v9a1.5 1.5 0 0 1-1.5 1.5h-9A1.5 1.5 0 0 1 4 18.5v-9A1.5 1.5 0 0 1 5.5 8Z',
    trash: 'M5 7h14M10 11v5M14 11v5M7 7l1 13h8l1-13M9 7V4h6v3',
    arrow: 'M5 12h13M13 6l6 6-6 6',
    close: 'M6 6l12 12M18 6 6 18',
    back: 'M19 12H5M11 18l-6-6 6-6',
    save: 'M5 4h11l3 3v13H5zM8 4v6h8V4M8 20v-6h8v6',
    share: 'M18 8a3 3 0 1 0-2.8-4A3 3 0 0 0 18 8ZM6 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6ZM18 22a3 3 0 1 0-2.8-4A3 3 0 0 0 18 22ZM8.6 13.5l6.8 4M15.4 6.5l-6.8 4',
    add: 'M12 5v14M5 12h14',
    command: 'M9 3v18M15 3v18M3 9h18M3 15h18',
    chevron: 'm8 10 4 4 4-4',
    spark: 'm12 3 1.2 5.8L19 10l-5.8 1.2L12 17l-1.2-5.8L5 10l5.8-1.2zM19 16l.5 2.5L22 19l-2.5.5L19 22l-.5-2.5L16 19l2.5-.5z',
  };

  return (
    <svg className="icon" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={paths[name]} />
    </svg>
  );
}

function BrandMark() {
  return (
    <svg className="brand-mark" width="27" height="27" viewBox="0 0 27 27" fill="none" aria-hidden="true">
      <path d="M7 6.5v5.1M20 6.5v5.1M7 11.6h13M7 11.6v7.1M20 11.6v7.1M7 18.7h13" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
      <circle cx="7" cy="5.5" r="3" fill="currentColor" />
      <circle cx="20" cy="5.5" r="3" fill="currentColor" />
      <circle cx="7" cy="20.5" r="3" fill="currentColor" />
      <circle cx="20" cy="20.5" r="3" fill="currentColor" />
    </svg>
  );
}

function typeFor(id: string) {
  return diagramTypes.find((type) => type.id === id) ?? diagramTypes[0];
}

function formatDate(timestamp: number) {
  const diff = Date.now() - timestamp;
  const minutes = Math.max(1, Math.round(diff / 60000));
  if (minutes < 60) return `Hace ${minutes} min`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `Hace ${hours} h`;
  const days = Math.round(hours / 24);
  if (days === 1) return 'Ayer';
  return `Hace ${days} días`;
}

function connectorPath(from: DiagramNode, to: DiagramNode, fromPort: EdgePort = 'auto', toPort: EdgePort = 'auto') {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const sourceSide = fromPort === 'auto' ? (Math.abs(dx) >= Math.abs(dy) ? (dx >= 0 ? 'right' : 'left') : (dy >= 0 ? 'bottom' : 'top')) : fromPort;
  const targetSide = toPort === 'auto' ? (Math.abs(dx) >= Math.abs(dy) ? (dx >= 0 ? 'left' : 'right') : (dy >= 0 ? 'top' : 'bottom')) : toPort;
  const anchor = (node: DiagramNode, side: EdgePort) => ({ x: node.x + (side === 'right' ? 5 : side === 'left' ? -5 : 0), y: node.y + (side === 'bottom' ? 6 : side === 'top' ? -6 : 0) });
  const start = anchor(from, sourceSide); const end = anchor(to, targetSide);
  const middleX = (start.x + end.x) / 2;
  return `M${start.x} ${start.y} C${middleX} ${start.y}, ${middleX} ${end.y}, ${end.x} ${end.y}`;
}

function shapeForNode(projectType: string, node: DiagramNode, index: number): NodeShape {
  if (node.shape) return node.shape;
  if (projectType === 'mindmap') return index === 0 ? 'circle' : 'pill';
  if (projectType === 'concept') return index === 0 ? 'hexagon' : 'diamond';
  if (projectType === 'flow' || projectType === 'custom') return index === 0 || index === 3 ? 'pill' : index === 2 ? 'diamond' : 'card';
  return 'card';
}

const toneColors: Record<string, string> = { blue: '#6972d9', dark: '#42413c', lilac: '#b17ac5', green: '#59ad8b', orange: '#e18b67' };
const colorForNode = (node: DiagramNode) => node.colorHex ?? toneColors[node.tone] ?? toneColors.blue;

function hslToHex(hue: number, saturation = 78, lightness = 55) {
  const c = (1 - Math.abs(2 * lightness / 100 - 1)) * saturation / 100;
  const x = c * (1 - Math.abs((hue / 60) % 2 - 1));
  const m = lightness / 100 - c / 2;
  const [r, g, b] = hue < 60 ? [c, x, 0] : hue < 120 ? [x, c, 0] : hue < 180 ? [0, c, x] : hue < 240 ? [0, x, c] : hue < 300 ? [x, 0, c] : [c, 0, x];
  return `#${[r, g, b].map((value) => Math.round((value + m) * 255).toString(16).padStart(2, '0')).join('')}`;
}

function ColorWheel({ value, onChange }: { value: string; onChange: (color: string) => void }) {
  const wheelRef = useRef<HTMLDivElement>(null);
  const chooseHue = (event: React.PointerEvent<HTMLDivElement>) => {
    const wheel = wheelRef.current;
    if (!wheel) return;
    const rect = wheel.getBoundingClientRect();
    const x = event.clientX - rect.left - rect.width / 2;
    const y = event.clientY - rect.top - rect.height / 2;
    if (Math.hypot(x, y) < rect.width * .22) return;
    const hue = (Math.atan2(y, x) * 180 / Math.PI + 90 + 360) % 360;
    onChange(hslToHex(hue));
  };
  return <div className="color-wheel-wrap"><div ref={wheelRef} className="real-color-wheel" onPointerDown={(event) => { event.currentTarget.setPointerCapture(event.pointerId); chooseHue(event); }} onPointerMove={(event) => { if (event.buttons) chooseHue(event); }} role="slider" aria-label="Rueda cromática" tabIndex={0}><span className="color-wheel-center" style={{ backgroundColor: value }} /></div><div><strong className="color-picker-value">{value.toUpperCase()}</strong><small>Arrastra sobre la rueda</small></div></div>;
}

function connectorEdges(project: Project) {
  const edges = project.edges?.length ? project.edges : createEdgesFromNodes(project.type, project.nodes);
  return edges.map((edge) => {
    const from = project.nodes.find((node) => node.id === edge.from);
    const to = project.nodes.find((node) => node.id === edge.to);
    return from && to ? { edge, from, to } : null;
  }).filter((item): item is { edge: GlyphindEdge; from: DiagramNode; to: DiagramNode } => Boolean(item));
}

const extractionStopWords = new Set('para con las los una uno que del por sus más como este esta desde entre sobre donde cuando cómo qué son'.split(' '));

function extractInformation(raw: string) {
  if (raw.length > 2_000_000) throw new Error('El contenido HTML supera el límite de 2 MB.');
  const document = new DOMParser().parseFromString(raw, 'text/html');
  document.querySelectorAll('script,style,noscript,svg,nav,footer,iframe,object,embed,form,input,button,textarea,select,template,link,meta,base,img,video,audio,source,track,picture,[hidden],[aria-hidden="true"]').forEach((element) => element.remove());
  const title = document.querySelector('title, h1')?.textContent?.trim() || 'Información extraída';
  const sections = Array.from(document.querySelectorAll('h1,h2,h3')).map((element) => element.textContent?.trim()).filter(Boolean).slice(0, 8) as string[];
  const paragraphs = Array.from(document.querySelectorAll('p,li')).map((element) => element.textContent?.replace(/\s+/g, ' ').trim()).filter((text): text is string => Boolean(text && text.length > 30)).slice(0, 16);
  const text = (paragraphs.length ? paragraphs : [document.body.textContent || raw]).join(' ');
  const words = text.toLowerCase().match(/[a-záéíóúñü]{4,}/gi) ?? [];
  const frequencies = new Map<string, number>();
  words.forEach((word) => { if (!extractionStopWords.has(word)) frequencies.set(word, (frequencies.get(word) ?? 0) + 1); });
  const keywords = [...frequencies.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([word]) => word);
  return { title, sections, paragraphs, summary: text.slice(0, 520), keywords };
}

function diagramSlideFor(project: Project): Slide {
  const type = typeFor(project.type);
  const elements = project.nodes.slice(0, 8).map((node, index) => `${index + 1}. ${node.label} — ${node.detail}`).join('\n');
  return {
    id: `diagram-${project.id}`,
    title: project.name,
    body: `${type.label}\n\n${elements || 'Diagrama listo para presentar.'}`,
    diagramProjectId: project.id,
  };
}

function presentationSlidesFor(projects: Project[]) {
  return projects.filter((project) => project.type !== 'presentation').map(diagramSlideFor);
}

function initialData(type: string, relatedProjects: Project[] = []): ProjectData {
  if (type === 'document') return { document: '# Documento nuevo\n\nEscribe aquí el contenido de tu documento.\n\n## Próximos pasos\n- Añade el contexto\n- Revisa el contenido\n- Comparte la versión final' };
  if (type === 'presentation') return { slides: [{ id: `slide-${Date.now()}`, title: 'Título de la presentación', body: 'Escribe la idea principal de esta diapositiva.' }, ...presentationSlidesFor(relatedProjects)] };
  if (type === 'board') return { board: [{ id: 'backlog', title: 'Entrada', cards: [{ id: `card-${Date.now()}`, title: 'Primera tarjeta', detail: 'Describe el trabajo pendiente' }] }, { id: 'progress', title: 'En progreso', cards: [] }, { id: 'review', title: 'Revisión', cards: [] }, { id: 'done', title: 'Hecho', cards: [] }] };
  if (type === 'timeline') return { timeline: [{ id: `phase-${Date.now()}`, title: 'Definir alcance', date: 'Semana 1', detail: 'Alinear objetivos, responsables y entregables.' }, { id: `phase-${Date.now()}-2`, title: 'Construir primera versión', date: 'Semana 2', detail: 'Ejecutar las tareas prioritarias.' }] };
  if (type === 'matrix') return { matrix: { columns: ['Criterio 1', 'Criterio 2'], cells: {} } };
  if (type === 'cycle') return { cycle: { closedLoop: true } };
  return {};
}

function createProject(name: string, type: string, relatedProjects: Project[] = []): Project {
  const nodes = defaultNodes[type]?.map((node) => ({ ...node, id: `${node.id}-${Date.now()}` })) ?? defaultNodes.flow;
  return {
    schemaVersion: 1,
    id: `project-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    name: name.trim() || 'Proyecto sin título',
    type,
    updated: Date.now(),
    nodes,
    edges: createEdgesFromNodes(type, nodes),
    groups: type === 'venn' ? [
      { id: 'set-a', label: 'Grupo A', nodeIds: nodes.filter((node) => ['Grupo A', 'En común'].includes(node.label)).map((node) => node.id), color: '#7c72d6' },
      { id: 'set-b', label: 'Grupo B', nodeIds: nodes.filter((node) => ['Grupo B', 'En común'].includes(node.label)).map((node) => node.id), color: '#df78af' },
    ] : [],
    pages: [{ id: 'page-main', title: 'Página principal', nodeIds: nodes.map((node) => node.id), edgeIds: createEdgesFromNodes(type, nodes).map((edge) => edge.id) }],
    sources: [],
    data: initialData(type, relatedProjects),
  };
}

function downloadFile(content: string, filename: string, mime: string) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

function downloadProjectPng(project: Project, baseName = safeFilename(project.name)) {
  const svgUrl = URL.createObjectURL(new Blob([exportProjectSvg(project)], { type: 'image/svg+xml;charset=utf-8' }));
  const image = new Image();
  image.onload = () => {
    const canvas = document.createElement('canvas');
    canvas.width = 2400;
    canvas.height = 1600;
    const context = canvas.getContext('2d');
    if (!context) { URL.revokeObjectURL(svgUrl); return; }
    context.fillStyle = '#ffffff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    canvas.toBlob((blob) => {
      URL.revokeObjectURL(svgUrl);
      if (!blob) return;
      const pngUrl = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = pngUrl;
      link.download = `${baseName}.png`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(pngUrl), 1000);
    }, 'image/png');
  };
  image.onerror = () => URL.revokeObjectURL(svgUrl);
  image.src = svgUrl;
}

function safeFilename(name: string) {
  return name.toLowerCase().replace(/[^a-z0-9áéíóúñ]+/gi, '-').replace(/^-|-$/g, '') || 'glyphind-proyecto';
}

function downloadProject(project: Project, format: ExportFormat = 'markdown') {
  const type = typeFor(project.type);
  const baseName = `${safeFilename(project.name)}-${Date.now()}`;
  if (format === 'png') { downloadProjectPng(project); return; }
  const registeredAdapter = formatAdapterRegistry.get(format);
  if (registeredAdapter?.serialize) { const extension = registeredAdapter.extensions[0]; downloadFile(registeredAdapter.serialize(project), `${baseName}.${extension}`, registeredAdapter.mime); return; }
  if (format === 'json') {
    downloadFile(JSON.stringify(project, null, 2), `${baseName}.json`, 'application/json;charset=utf-8');
    return;
  }
  if (format === 'glyphind') {
    downloadFile(JSON.stringify({ format: 'glyphind', schemaVersion: 1, document: project }, null, 2), `${baseName}.glyphind`, 'application/vnd.glyphind+json;charset=utf-8');
    return;
  }
  if (format === 'csv') {
    let rows: string[][];
    if (project.type === 'matrix') {
      const matrix = readMatrixData(project);
      rows = [['Opción', ...matrix.columns], ...project.nodes.map((node) => [node.label, ...matrix.columns.map((column) => matrix.cells[node.id]?.[column] ?? '')])];
    } else if (project.type === 'cycle') {
      const cycle = readCycleData(project);
      rows = [['orden', 'paso', 'detalle', 'siguiente paso'], ...project.nodes.map((node, index) => [String(index + 1), node.label, node.detail, project.nodes[index + 1]?.label ?? (cycle.closedLoop ? project.nodes[0]?.label ?? '' : '')])];
    } else if (project.type === 'venn') {
      const [a, b] = ensureVennGroups(project);
      rows = [['Elemento', a.label, b.label], ...project.nodes.map((node) => [node.label, a.nodeIds.includes(node.id) ? 'Sí' : 'No', b.nodeIds.includes(node.id) ? 'Sí' : 'No'])];
    } else if (project.type === 'board') {
      rows = [['Etapa', 'Título', 'Detalle', 'Prioridad', 'Fecha límite', 'Responsable', 'Etiquetas', 'Origen'], ...(project.data?.board ?? []).flatMap((column) => column.cards.map((card) => [column.title, card.title, card.detail, card.priority === 'high' ? 'Alta' : card.priority === 'medium' ? 'Media' : card.priority === 'low' ? 'Baja' : '', card.dueDate ?? '', card.assignee ?? '', (card.labels ?? []).join(', '), card.sourceLabel ?? '']))];
    } else {
      rows = [['id', 'titulo', 'detalle', 'x', 'y', 'forma', 'tono', 'evidencia'], ...project.nodes.map((node, index) => [node.id, node.label, node.detail, String(node.x), String(node.y), shapeForNode(project.type, node, index), node.tone, node.evidenceId ?? ''])];
    }
    const csv = rows.map((row) => row.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(',')).join('\n');
    downloadFile(`\ufeff${csv}`, `${baseName}.csv`, 'text/csv;charset=utf-8');
    return;
  }
  if (format === 'svg') {
    downloadFile(exportProjectSvg(project), `${baseName}.svg`, 'image/svg+xml;charset=utf-8');
    return;
  }
  if (format === 'mermaid') {
    downloadFile(exportMermaid(project), `${baseName}.mmd`, 'text/plain;charset=utf-8');
    return;
  }
  if (format === 'excalidraw') {
    downloadFile(exportExcalidraw(project), `${baseName}.excalidraw`, 'application/json;charset=utf-8');
    return;
  }
  const semanticMarkdown = project.type === 'matrix'
    ? (() => { const matrix = readMatrixData(project); const cell = (value: string) => value.replace(/\|/g, '\\|').replace(/\r?\n/g, '<br>'); return `# ${project.name}\n\n| Opción | ${matrix.columns.map(cell).join(' | ')} |\n| ${['---', ...matrix.columns.map(() => '---')].join(' | ')} |\n${project.nodes.map((node) => `| ${cell(node.label)} | ${matrix.columns.map((column) => cell(matrix.cells[node.id]?.[column] ?? '')).join(' | ')} |`).join('\n')}`; })()
    : project.type === 'cycle'
      ? `# ${project.name}\n\n${project.nodes.map((node, index) => `${index + 1}. **${node.label}**${node.detail ? ` — ${node.detail}` : ''}`).join('\n')}\n\n${readCycleData(project).closedLoop ? `Al terminar **${project.nodes[0]?.label ?? 'el primer paso'}**, el proceso vuelve al inicio.` : 'Secuencia abierta: el proceso termina después del último paso.'}`
      : project.type === 'venn'
        ? (() => { const [a, b] = ensureVennGroups(project); return `# ${project.name}\n\nConjuntos: **${a.label}** y **${b.label}**.\n\n${project.nodes.map((node) => { const inA = a.nodeIds.includes(node.id), inB = b.nodeIds.includes(node.id); const region = inA && inB ? 'En ambos' : inA ? `Solo ${a.label}` : inB ? `Solo ${b.label}` : 'Fuera de ambos'; return `- **${node.label}** — ${region}${node.detail ? ` · ${node.detail}` : ''}`; }).join('\n')}`; })()
        : null;
  const specialized = semanticMarkdown ?? project.data?.document ?? (project.data?.slides ? project.data.slides.map((slide, index) => `## ${index + 1}. ${slide.title}\n\n${slide.body}`).join('\n\n') : project.data?.timeline ? project.data.timeline.map((item) => `## ${item.date} · ${item.title}\n\n${item.detail}`).join('\n\n') : project.data?.board ? project.data.board.map((column) => `## ${column.title}\n\n${column.cards.map((card) => { const metadata = [card.priority ? `Prioridad: ${card.priority === 'high' ? 'alta' : card.priority === 'medium' ? 'media' : 'baja'}` : '', card.dueDate ? `Fecha límite: ${card.dueDate}` : '', card.assignee ? `Responsable: ${card.assignee}` : '', card.labels?.length ? `Etiquetas: ${card.labels.join(', ')}` : '', card.sourceLabel ? `Origen: ${card.sourceLabel}` : ''].filter(Boolean).join(' · '); return `- [${column.id === 'done' ? 'x' : ' '}] **${card.title}** — ${card.detail}${metadata ? `\n  ${metadata}` : ''}`; }).join('\n')}`).join('\n\n') : null);
  const primaryBody = specialized ?? [
    `# ${project.name}`,
    `Tipo: ${type.label}`,
    '',
    ...project.nodes.map((node, index) => `${index + 1}. **${node.label}** — ${node.detail}`),
    '',
    `Exportado desde Glyphind · ${new Date().toLocaleString('es-MX')}`,
  ].join('\n');
  const sharedContent = [
    project.data?.workspaceContent?.trim() ? `## Contenido complementario\n\n${project.data.workspaceContent.trim()}` : '',
    ...(project.data?.workspacePages ?? []).map((page) => `## ${page.title || 'Página de apoyo'}\n\n${page.content}`),
  ].filter(Boolean).join('\n\n');
  const body = [primaryBody, sharedContent].filter(Boolean).join('\n\n');
  downloadFile(body, `${baseName}.md`, 'text/markdown;charset=utf-8');
}

async function downloadWorkspace(projects: Project[]) {
  const conversations = await conversationRepository.list();
  const blob = new Blob([JSON.stringify(createWorkspaceEnvelope(projects, conversations), null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `glyphind-respaldo-${new Date().toISOString().slice(0, 10)}.glyphind`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
  return conversations.length;
}


function researchBriefFor(topic: string) {
  const cleanTopic = topic.trim() || 'Tema de investigación';
  return `<h1>${cleanTopic}</h1><h2>Pregunta central</h2><p>¿Qué necesito comprender, comprobar o decidir sobre ${cleanTopic}?</p><h2>Contexto por investigar</h2><p>Identifica conceptos, antecedentes, actores, fechas y definiciones relacionadas con este tema.</p><h2>Preguntas abiertas</h2><p>¿Qué evidencia falta? ¿Qué puntos de vista deben compararse? ¿Qué datos podrían cambiar la conclusión?</p><h2>Siguientes pasos</h2><p>Reunir fuentes opcionales, contrastar hallazgos y convertir la información validada en una estructura editable.</p>`;
}

function App() {
  const [projects, setProjects] = useState<Project[]>(() => {
    try {
      const stored = localStorage.getItem(STORAGE_KEY);
      return stored ? migrateProjects(JSON.parse(stored)) : [];
    } catch {
      return [];
    }
  });
  const [storageMode, setStorageMode] = useState<'cargando' | 'indexeddb' | 'localStorage'>('cargando');
  const [workspaceSaveStatus, setWorkspaceSaveStatus] = useState<WorkspaceSaveStatus>('loading');
  const [workspaceSaveError, setWorkspaceSaveError] = useState('');
  const workspaceAutosaver = useMemo(() => new WorkspaceAutosaver<Project[]>(
    async (snapshot) => { setStorageMode(await persistWorkspace(snapshot)); },
    650,
    3000,
    (error) => setWorkspaceSaveError(error instanceof Error ? error.message : 'No se pudo guardar el workspace en este dispositivo.'),
    (status) => {
      setWorkspaceSaveStatus(status);
      if (status !== 'error') setWorkspaceSaveError('');
    },
  ), []);
  const [hydrated, setHydrated] = useState(false);
  const [activeView, setActiveView] = useState<'projects' | 'editor'>('projects');
  const [activeProjectId, setActiveProjectId] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState('all');
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [projectSort, setProjectSort] = useState<ProjectSort>('recent');
  const [projectFiltersOpen, setProjectFiltersOpen] = useState(false);
  const [favoriteProjectIds, setFavoriteProjectIds] = useState<string[]>(() => readFavoriteProjectIds(localStorage, FAVORITES_STORAGE_KEY));
  const [showChat, setShowChat] = useState(false);
  const [mobileMenu, setMobileMenu] = useState(false);
  const [modal, setModal] = useState<'new' | 'edit' | null>(null);
  const [editingProjectId, setEditingProjectId] = useState<string | null>(null);
  const [draftName, setDraftName] = useState('');
  const [draftType, setDraftType] = useState('flow');
  const [localTemplates, setLocalTemplates] = useState<LocalTemplate[]>(() => readLocalTemplates(localStorage));
  const [formatPlugins, setFormatPlugins] = useState<FormatPlugin[]>(() => readFormatPlugins());
  const [showAiBuilder, setShowAiBuilder] = useState(false);
  const [combineOpen, setCombineOpen] = useState(false);
  const [combineIds, setCombineIds] = useState<string[]>([]);
  const [combineType, setCombineType] = useState<'flow' | 'document' | 'presentation'>('flow');
  const [aiBuilderQuestion, setAiBuilderQuestion] = useState('');
  const [aiBuilderText, setAiBuilderText] = useState('');
  const [aiBuilderUrl, setAiBuilderUrl] = useState('');
  const [aiBuilderName, setAiBuilderName] = useState('');
  const [aiBuilderType, setAiBuilderType] = useState('mindmap');
  const [aiBuilderMode, setAiBuilderMode] = useState<LocalAnalysisMode>('model');
  const [aiBuilderBusy, setAiBuilderBusy] = useState(false);
  const [aiBuilderProgress, setAiBuilderProgress] = useState<LocalAnalysisProgress | null>(null);
  const [aiBuilderError, setAiBuilderError] = useState('');
  const [proxyPromptUrl, setProxyPromptUrl] = useState('');
  const [proxyPromptOpen, setProxyPromptOpen] = useState(false);
  const [showTemplateManager, setShowTemplateManager] = useState(false);
  const [showPluginManager, setShowPluginManager] = useState(false);
  const [templateName, setTemplateName] = useState('');
  const [openMenu, setOpenMenu] = useState<string | null>(null);
  const [menuPosition, setMenuPosition] = useState<{ top: number; left: number } | null>(null);
  const menuButtonRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const [toast, setToast] = useState('');
  const [installPrompt, setInstallPrompt] = useState<InstallPromptEvent | null>(null);
  const [isInstalled, setIsInstalled] = useState(() => window.matchMedia?.('(display-mode: standalone)').matches || Boolean((navigator as Navigator & { standalone?: boolean }).standalone));
  const [installHelpOpen, setInstallHelpOpen] = useState(false);
  const importInputRef = useRef<HTMLInputElement>(null);
  const toggleProjectMenu = (projectId: string, event: ReactMouseEvent<HTMLButtonElement>) => {
    event.stopPropagation();
    if (openMenu === projectId) {
      setOpenMenu(null);
      setMenuPosition(null);
      menuButtonRef.current = null;
      return;
    }
    menuButtonRef.current = event.currentTarget;
    setMenuPosition(null);
    setOpenMenu(projectId);
  };
  const positionProjectMenu = () => {
    const button = menuButtonRef.current;
    const menu = menuRef.current;
    if (!openMenu || !button || !menu) return;
    const anchor = button.getBoundingClientRect();
    const bounds = menu.getBoundingClientRect();
    const margin = 12;
    const gap = 8;
    const hasRoomBelow = window.innerHeight - anchor.bottom >= bounds.height + gap + margin;
    const top = hasRoomBelow
      ? Math.min(window.innerHeight - bounds.height - margin, anchor.bottom + gap)
      : Math.max(margin, anchor.top - bounds.height - gap);
    const left = Math.max(margin, Math.min(window.innerWidth - bounds.width - margin, anchor.right - bounds.width));
    setMenuPosition({ top, left });
  };
  useLayoutEffect(() => {
    positionProjectMenu();
  }, [openMenu]);
  useEffect(() => {
    if (!openMenu) return;
    window.addEventListener('scroll', positionProjectMenu, true);
    window.addEventListener('resize', positionProjectMenu);
    return () => {
      window.removeEventListener('scroll', positionProjectMenu, true);
      window.removeEventListener('resize', positionProjectMenu);
    };
  }, [openMenu]);

  useEffect(() => {
    let mounted = true;
    loadWorkspace().then((loaded) => {
      if (!mounted) return;
      if (loaded.projects.length) setProjects(loaded.projects);
      setHydrated(true);
      setStorageMode(loaded.storageMode);
      setWorkspaceSaveStatus('saved');
      if (loaded.recoveredFromSnapshot) setToast('Se recuperó la última copia local disponible; revisa y exporta un respaldo.');
    }).catch(() => {
      if (!mounted) return;
      setHydrated(true);
      setStorageMode('localStorage');
      setWorkspaceSaveStatus('saved');
    });
    return () => { mounted = false; };
  }, []);

  useEffect(() => {
    if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return;
    navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`).catch(() => undefined);
  }, []);

  useEffect(() => {
    const onBeforeInstall = (event: Event) => { event.preventDefault(); setInstallPrompt(event as InstallPromptEvent); };
    const onInstalled = () => { setInstallPrompt(null); setIsInstalled(true); setToast('Glyphind quedó instalado como app'); };
    const media = window.matchMedia('(display-mode: standalone)');
    const onDisplayModeChange = () => setIsInstalled(media.matches || Boolean((navigator as Navigator & { standalone?: boolean }).standalone));
    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    window.addEventListener('appinstalled', onInstalled);
    media.addEventListener?.('change', onDisplayModeChange);
    return () => { window.removeEventListener('beforeinstallprompt', onBeforeInstall); window.removeEventListener('appinstalled', onInstalled); media.removeEventListener?.('change', onDisplayModeChange); };
  }, []);

  const installApp = async () => {
    if (!installPrompt) { setInstallHelpOpen(true); return; }
    await installPrompt.prompt();
    const choice = await installPrompt.userChoice;
    if (choice.outcome === 'accepted') setToast('Instalación iniciada');
    setInstallPrompt(null);
  };

  const exportWorkspaceBackup = async () => {
    try {
      const conversationCount = await downloadWorkspace(projects);
      setToast(`Respaldo descargado con ${projects.length} proyectos y ${conversationCount} conversaciones`);
    } catch {
      setToast('No se pudo crear el respaldo local. Intenta de nuevo.');
    }
  };
  const retryWorkspaceSave = () => { void workspaceAutosaver.flush().catch(() => undefined); };

  useEffect(() => {
    if (!hydrated) return;
    workspaceAutosaver.schedule(projects);
  }, [projects, hydrated, workspaceAutosaver]);

  useEffect(() => {
    const flushPendingWorkspace = () => { void workspaceAutosaver.flush().catch(() => undefined); };
    const flushWhenHidden = () => { if (document.visibilityState === 'hidden') flushPendingWorkspace(); };
    window.addEventListener('pagehide', flushPendingWorkspace);
    document.addEventListener('visibilitychange', flushWhenHidden);
    return () => {
      window.removeEventListener('pagehide', flushPendingWorkspace);
      document.removeEventListener('visibilitychange', flushWhenHidden);
      void workspaceAutosaver.flush().catch(() => undefined);
    };
  }, [workspaceAutosaver]);

  useEffect(() => {
    if (!hydrated || !window.location.search) return;
    const capture = parseShareTarget(window.location.search);
    if (!capture) return;
    const project = createProject(capture.title, 'document');
    const source: GlyphindSource = {
      id: `source-share-${Date.now()}`,
      kind: capture.url ? 'url' : 'text',
      ...(capture.url ? { url: capture.url } : {}),
      title: capture.title,
      capturedAt: new Date().toISOString(),
      ...(capture.text ? { fragment: capture.text.slice(0, 280) } : {}),
      generatedBy: 'user',
    };
    const sharedProject: Project = {
      ...project,
      name: capture.title,
      nodes: [],
      edges: [],
      pages: [{ id: 'page-main', title: 'Página principal', nodeIds: [], edgeIds: [] }],
      sources: [source],
      data: { ...project.data, document: formatSharedDocument(capture) },
    };
    setProjects((current) => [sharedProject, ...current]);
    setFilter('all');
    setSearch('');
    window.history.replaceState({}, '', `${window.location.pathname}${window.location.hash}`);
    setToast('Contenido compartido guardado localmente con su fuente');
    openProject(sharedProject);
  }, [hydrated]);

  useEffect(() => {
    if (!toast) return;
    const timeout = window.setTimeout(() => setToast(''), 2600);
    return () => window.clearTimeout(timeout);
  }, [toast]);

  const activeProject = projects.find((project) => project.id === activeProjectId) ?? null;
  const filteredProjects = useMemo(() => selectLibraryProjects(projects, {
    query: search,
    type: filter,
    favoritesOnly,
    favoriteIds: favoriteProjectIds,
    sort: projectSort,
  }), [projects, search, filter, favoritesOnly, favoriteProjectIds, projectSort]);

  const toggleProjectFavorite = (projectId: string) => {
    const next = toggleFavoriteProject(favoriteProjectIds, projectId);
    if (!writeFavoriteProjectIds(next, localStorage, FAVORITES_STORAGE_KEY)) {
      setToast('No se pudo guardar el favorito en este dispositivo');
      return;
    }
    setFavoriteProjectIds(next);
    setToast(next.includes(projectId) ? 'Proyecto añadido a favoritos' : 'Proyecto quitado de favoritos');
  };

  const openProject = (project: Project) => {
    setActiveProjectId(project.id);
    setActiveView('editor');
    setOpenMenu(null);
    setMobileMenu(false);
  };

  const updateProject = (id: string, patch: Partial<Project>) => {
    setProjects((current) => current.map((project) => {
      if (project.id !== id) return project;
      const next = { ...project, ...patch, updated: Date.now() };
      const summary = describeProjectChange(project, next);
      if (summary === 'Cambio del proyecto') return next;
      const operations = project.history ?? [];
      const last = operations[operations.length - 1];
      const now = Date.now();
      const changes = collectProjectDiff(project, next);
      const canCoalesce = last && last.summary === summary && now - Date.parse(last.at) < 800;
      const mergedChanges = canCoalesce ? mergeDiffs(last.changes ?? [], changes) : changes;
      const operation = { id: canCoalesce ? last.id : `op-${now}`, at: new Date(now).toISOString(), type: 'edit', summary, changes: mergedChanges };
      const history = canCoalesce ? [...operations.slice(0, -1), operation] : [...operations, operation].slice(-100);
      return { ...next, history };
    }));
  };

  const persistTemplateList = (next: LocalTemplate[]) => {
    try { writeLocalTemplates(next, localStorage); setLocalTemplates(next); return true; }
    catch (error) { setToast(error instanceof Error ? error.message : 'No se pudo guardar la plantilla local'); return false; }
  };
  const saveCurrentTemplate = (source: Project | null = activeProject, name = templateName) => {
    if (!source) { setToast('Abre un proyecto para guardar una plantilla'); return; }
    try {
      const entry = createLocalTemplate(source, name.trim() || source.name);
      if (persistTemplateList([...localTemplates, entry])) { setTemplateName(''); setToast('Plantilla guardada solo en este dispositivo'); }
    } catch (error) { setToast(error instanceof Error ? error.message : 'No se pudo guardar la plantilla'); }
  };
  const applyDashboardTemplate = (template: LocalTemplate) => {
    if (!activeProject) { setToast('Abre el proyecto donde quieras aplicar la plantilla'); return; }
    try { updateProject(activeProject.id, applyTemplateProject(activeProject, template)); setToast(`Plantilla «${template.name}» aplicada`); }
    catch (error) { setToast(error instanceof Error ? error.message : 'No se pudo aplicar la plantilla'); }
  };
  const removeLocalTemplate = (id: string) => {
    const next = localTemplates.filter((template) => template.id !== id);
    if (persistTemplateList(next)) setToast('Plantilla eliminada del dispositivo');
  };

  const submitProject = (event: FormEvent) => {
    event.preventDefault();
    if (modal === 'new') {
      const project = createProject(draftName, draftType, draftType === 'presentation' ? projects : []);
      setProjects((current) => [project, ...current]);
      setModal(null);
      setToast('Proyecto creado y guardado localmente');
      openProject(project);
      return;
    }
    if (modal === 'edit' && editingProjectId) {
      const currentProject = projects.find((project) => project.id === editingProjectId);
      const nextNodes = currentProject && currentProject.type !== draftType
        ? (defaultNodes[draftType] ?? defaultNodes.flow).map((node) => ({ ...node, id: `${node.id}-${Date.now()}` }))
        : undefined;
      updateProject(editingProjectId, {
        name: draftName.trim() || 'Proyecto sin título',
        type: draftType,
        ...(nextNodes ? { nodes: nextNodes, edges: createEdgesFromNodes(draftType, nextNodes), pages: [{ id: 'page-main', title: 'Página principal', nodeIds: nextNodes.map((node) => node.id), edgeIds: createEdgesFromNodes(draftType, nextNodes).map((edge) => edge.id) }], sources: [] } : {}),
      });
      setModal(null);
      setToast('Cambios guardados localmente');
    }
  };

  const openNewModal = () => {
    setDraftName('');
    setDraftType('flow');
    setModal('new');
  };

  const openCombineModal = () => {
    setCombineIds(projects.slice(0, 2).map((project) => project.id));
    setCombineType('flow');
    setCombineOpen(true);
  };
  const combineSelectedProjects = () => {
    const selected = projects.filter((project) => combineIds.includes(project.id));
    if (selected.length < 2) { setToast('Selecciona al menos 2 proyectos para combinarlos'); return; }
    const baseName = selected.map((project) => project.name).join(' + ');
    const combined = createProject(`Combinado · ${baseName}`, combineType, selected);
    if (combineType === 'flow') {
      const nodes = selected.flatMap((project, projectIndex) => project.nodes.map((node, nodeIndex) => ({ ...node, id: `combined-${projectIndex}-${node.id}`, x: Math.min(86, 10 + (nodeIndex % 4) * 24), y: Math.min(86, 12 + projectIndex * 24 + Math.floor(nodeIndex / 4) * 18), label: projectIndex === 0 ? node.label : `${project.name}: ${node.label}` })));
      const edges = selected.flatMap((project, projectIndex) => project.edges.map((edge) => ({ ...edge, id: `combined-${projectIndex}-${edge.id}`, from: `combined-${projectIndex}-${edge.from}`, to: `combined-${projectIndex}-${edge.to}` })));
      const pages = [{ id: 'page-main', title: 'Proyecto combinado', nodeIds: nodes.map((node) => node.id), edgeIds: edges.map((edge) => edge.id) }];
      combined.nodes = nodes; combined.edges = edges; combined.pages = pages;
    } else if (combineType === 'document') {
      const content = selected.map((project, index) => `# ${index + 1}. ${project.name}\n\n${project.data?.document || project.nodes.map((node) => `## ${node.label}\n${node.detail || ''}`).join('\n\n')}`).join('\n\n---\n\n');
      combined.data = { ...combined.data, document: content, documentPages: [{ id: `page-${Date.now()}`, title: 'Contenido combinado', content }] };
    } else {
      combined.data = { ...combined.data, slides: selected.flatMap((project, index) => [{ id: `slide-${Date.now()}-${index}`, title: project.name, body: project.data?.document || project.nodes.map((node) => `${node.label}: ${node.detail || ''}`).join('\n'), diagramProjectId: project.id }]) };
    }
    setProjects((current) => [combined, ...current]);
    setCombineOpen(false);
    openProject(combined);
    setToast(`Se combinaron ${selected.length} proyectos en ${combineType === 'flow' ? 'un flujo' : combineType === 'document' ? 'un documento' : 'una presentación'}`);
  };

  const openAiBuilder = () => {
    setAiBuilderQuestion('');
    setAiBuilderText('');
    setAiBuilderUrl('');
    setAiBuilderName('');
    setAiBuilderType('mindmap');
    setAiBuilderMode('model');
    setAiBuilderError('');
    setAiBuilderProgress(null);
    setProxyPromptUrl('');
    setProxyPromptOpen(false);
    setShowAiBuilder(true);
  };

  const buildDiagramFromText = async (useProxy = false) => {
    if (aiBuilderBusy) return;
    let raw = aiBuilderText.trim();
    const sourceUrls = (useProxy ? proxyPromptUrl : aiBuilderUrl).split(/[\s,]+/).map((url) => url.trim()).filter(Boolean).slice(0, 8);
    const sourceUrl = sourceUrls[0] ?? '';
    setAiBuilderBusy(true);
    setAiBuilderError('');
    setAiBuilderProgress(aiBuilderMode === 'model' ? { stage: 'starting' } : null);
    try {
      if (sourceUrls.length) {
        sourceUrls.forEach((url) => {
          const parsed = new URL(url);
          if (!['http:', 'https:'].includes(parsed.protocol)) throw new Error('Las fuentes deben empezar con http:// o https://.');
        });
        setAiBuilderProgress({ stage: 'fetching' });
        if (useProxy) {
          raw = await readTextViaUrlProxy(sourceUrl);
          setProxyPromptUrl('');
          setProxyPromptOpen(false);
        } else {
          const controller = new AbortController();
          const timeout = window.setTimeout(() => controller.abort(), 20_000);
          const documents: string[] = [];
          try {
            for (const url of sourceUrls) documents.push(await readBoundedTextResponse(await fetch(url, { signal: controller.signal }), MAX_WEB_SOURCE_BYTES));
            raw = documents.map((document, index) => `<h1>Fuente ${index + 1}</h1>${document}`).join('\n');
          }
          catch (error) {
            if (error instanceof DOMException && error.name === 'AbortError') throw new Error('La página tardó más de 20 segundos. Pega el texto o inténtalo otra vez.');
            if (error instanceof TypeError || (error instanceof Error && error.message.includes('Failed to fetch'))) {
              setProxyPromptUrl(sourceUrl);
              setProxyPromptOpen(true);
              throw new Error('El sitio bloquea la lectura directa por CORS. Puedes pegar el contenido o revisar el permiso opcional del proxy.');
            }
            throw error;
          } finally { window.clearTimeout(timeout); }
        }
      }
      if (!raw) raw = researchBriefFor(aiBuilderQuestion || aiBuilderName || 'Tema de investigación');
      if (new TextEncoder().encode(raw).byteLength > MAX_WEB_SOURCE_BYTES) throw new Error('El texto supera 1 MB. Divide el material en partes para mantener el análisis en el dispositivo.');
      if (raw.length < 24) throw new Error('Escribe una pregunta o tema, o agrega fuentes opcionales para iniciar la investigación.');
      setAiBuilderProgress(aiBuilderMode === 'model' ? { stage: 'starting' } : null);
      const analysis = await analyzeLocally(raw, sourceUrls.join('\n') || undefined, aiBuilderMode, setAiBuilderProgress);
      const title = aiBuilderName.trim() || (analysis.title !== 'Información extraída' ? analysis.title : 'Ideas desde texto');
      const seed = createProject(title, aiBuilderType);
      const project = populateProjectFromAnalysis(seed, analysis, sourceUrl || undefined);
      setProjects((current) => [project, ...current]);
      setFilter('all');
      setSearch('');
      setShowAiBuilder(false);
      setAiBuilderText('');
      setAiBuilderUrl('');
      setProxyPromptUrl('');
      setProxyPromptOpen(false);
      openProject(project);
      const fallback = analysis.modelError ? ' · respaldo local' : '';
      setToast(`${typeFor(aiBuilderType).label} creado con ${project.nodes.length - 1} hallazgos${sourceUrls.length ? ` · ${sourceUrls.length} fuente${sourceUrls.length === 1 ? '' : 's'}` : ' · investigación guiada'}${fallback}`);
    } catch (error) {
      setAiBuilderError(error instanceof Error ? error.message : 'No se pudo crear el diagrama. Revisa el texto e inténtalo otra vez.');
    } finally {
      setAiBuilderBusy(false);
      setAiBuilderProgress(null);
    }
  };

  const createDiagramFromText = (event: FormEvent) => {
    event.preventDefault();
    void buildDiagramFromText(false);
  };

  const confirmProxyRead = () => {
    if (!proxyPromptUrl || aiBuilderBusy) return;
    void buildDiagramFromText(true);
  };

  const openEditModal = (project: Project) => {
    setEditingProjectId(project.id);
    setDraftName(project.name);
    setDraftType(project.type);
    setOpenMenu(null);
    setModal('edit');
  };

  const duplicateProject = (project: Project) => {
    const nodeIdMap = new Map(project.nodes.map((node) => [node.id, `${node.id}-copy`]))
    const nodes = project.nodes.map((node) => ({ ...node, id: nodeIdMap.get(node.id) ?? `${node.id}-copy` }));
    const duplicate: Project = {
      ...project,
      id: `project-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      name: `${project.name} · copia`,
      updated: Date.now(),
      nodes,
      edges: project.edges.map((edge) => ({ ...edge, id: `${edge.id}-copy`, from: nodeIdMap.get(edge.from) ?? edge.from, to: nodeIdMap.get(edge.to) ?? edge.to })),
      pages: project.pages.map((page) => ({ ...page, id: `${page.id}-copy`, nodeIds: page.nodeIds.map((id) => nodeIdMap.get(id) ?? id), edgeIds: page.edgeIds.map((id) => `${id}-copy`) })),
      sources: project.sources.map((source) => ({ ...source, id: `${source.id}-copy`, nodeIds: source.nodeIds?.map((id) => nodeIdMap.get(id) ?? id) })),
    };
    setProjects((current) => [duplicate, ...current]);
    setOpenMenu(null);
    setToast('Copia creada y guardada localmente');
  };

  const removeProject = (project: Project) => {
    if (!window.confirm(`¿Eliminar «${project.name}»? Esta acción no se puede deshacer.`)) return;
    setProjects((current) => current.filter((item) => item.id !== project.id));
    setOpenMenu(null);
    setToast('Proyecto eliminado del dispositivo');
  };

  const importFile = (file: File, additionalFiles = 0) => {
    if (!file) return;
    const additionalNotice = additionalFiles > 0 ? ` (se importó este archivo; quedan ${additionalFiles} archivo(s) por importar)` : '';
    if (file.size > 10_000_000) { setToast('El archivo supera el límite de importación de 10 MB.' + additionalNotice); return; }
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        const raw = String(reader.result);
        const extension = file.name.split('.').pop()?.toLowerCase();
        const adapter = extension ? formatAdapterRegistry.byExtension(extension) : undefined;
        if (adapter?.parse) {
          const project = adapter.parse(raw, file.name);
          setProjects((current) => [project, ...current]);
          setFilter('all');
          setSearch('');
          setToast(`${adapter.name} importado: ${project.nodes.length} elementos y ${project.edges.length} conectores${additionalNotice}`);
          return;
        }
        const parsed = JSON.parse(raw);
        if (parsed?.format === 'glyphind-plugin' && Array.isArray(parsed.plugins)) {
          const incoming: FormatPlugin[] = (parsed.plugins as unknown[]).filter((plugin: unknown): plugin is FormatPlugin => Boolean(plugin && typeof plugin === 'object' && typeof (plugin as FormatPlugin).id === 'string' && typeof (plugin as FormatPlugin).name === 'string' && Array.isArray((plugin as FormatPlugin).extensions) && ((plugin as FormatPlugin).kind === 'importer' || (plugin as FormatPlugin).kind === 'exporter')));
          const merged = [...formatPlugins, ...incoming.map((plugin) => ({ ...plugin, enabled: false }))];
          writeFormatPlugins(merged);
          const stored = readFormatPlugins();
          setFormatPlugins(stored);
          setToast(`${Math.max(0, stored.length - formatPlugins.length)} descriptor(es) local(es) válidos guardados; no habilitan parsers ni ejecutan código${additionalNotice}`);
          return;
        }
        const imported = parsed?.document ? [parsed.document] : (Array.isArray(parsed) ? parsed : parsed?.projects ?? (parsed?.nodes && parsed?.name ? [parsed] : undefined));
        const normalized = migrateProjects(imported);
        if (!normalized.length) throw new Error('Formato inválido');
        setProjects(normalized);
        setFilter('all');
        setSearch('');
        if (Array.isArray(parsed?.conversations)) {
          const importedConversations = (parsed.conversations as unknown[])
            .map(normalizeChatConversation)
            .filter((conversation): conversation is ChatConversation => conversation !== null);
          const existingConversations = await conversationRepository.list();
          const existingById = new Map(existingConversations.map((conversation) => [conversation.id, conversation]));
          const mergedConversations = mergeChatConversations(existingConversations, importedConversations);
          const importedIds = new Set(importedConversations.map((conversation) => conversation.id));
          const toRestore = mergedConversations.filter((conversation) => {
            const existing = existingById.get(conversation.id);
            return importedIds.has(conversation.id) && (!existing || conversation.updatedAt > existing.updatedAt);
          });
          await Promise.all(toRestore.map((conversation) => conversationRepository.save(conversation)));
          await persistWorkspace(normalized, mergedConversations);
          setToast(`${normalized.length} proyectos restaurados y ${toRestore.length} conversaciones restauradas; se conservaron las versiones locales más recientes${additionalNotice}`);
        } else {
          setToast(`${normalized.length} proyectos restaurados con esquema Glyphind v1${additionalNotice}`);
        }
      } catch (error) {
        setToast((error instanceof Error ? error.message : 'No se pudo importar el archivo') + additionalNotice);
      }
    };
    reader.onerror = () => setToast('No se pudo leer el archivo seleccionado.' + additionalNotice);
    reader.readAsText(file);
  };
  const importWorkspace = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (file) importFile(file);
  };

  if (activeView === 'editor' && activeProject) {
    return (
      <div className="editor-drop-zone" onDragOver={(event) => { if (event.dataTransfer.types.includes('Files')) event.preventDefault(); }} onDrop={(event) => { const files = event.dataTransfer.files; const file = files[0]; if (file) { event.preventDefault(); importFile(file, Math.max(0, files.length - 1)); } }}>
        {toast && <div className="toast" role="status" aria-live="polite"><span className="toast-check">✓</span>{toast}</div>}
        <Editor
          project={activeProject}
          allProjects={projects}
          saveStatus={workspaceSaveStatus}
          saveError={workspaceSaveError}
          storageMode={storageMode}
          onRetrySave={retryWorkspaceSave}
          onBack={() => setActiveView('projects')}
          onOpenAssistant={() => setShowChat(true)}
          onOpenProject={(projectId) => { const target = projects.find((project) => project.id === projectId); if (target) openProject(target); }}
        onChange={(nextProject) => updateProject(nextProject.id, nextProject)}
        onToast={setToast}
        onTemplatesChange={setLocalTemplates}
          onCreateDerived={(source, targetType) => {
            const derived = createProject(`${source.name} · ${targetType === 'document' ? 'Documento' : 'Presentación'}`, targetType, projects);
            const content = `# ${source.name}\n\n${source.nodes.map((node, index) => `## ${index + 1}. ${node.label}\n\n${node.detail || 'Sin descripción'}`).join('\n\n')}\n\n## Conexiones\n\n${source.edges.map((edge) => `- ${source.nodes.find((node) => node.id === edge.from)?.label ?? edge.from} → ${source.nodes.find((node) => node.id === edge.to)?.label ?? edge.to}${edge.label ? `: ${edge.label}` : ''}`).join('\n')}`;
            const next = targetType === 'document' ? { ...derived, data: { ...derived.data, document: content, documentPages: [{ id: `page-${Date.now()}`, title: 'Resumen del mapa', content }] } } : { ...derived, data: { ...derived.data, slides: [{ id: `slide-${Date.now()}`, title: source.name, body: content, diagramProjectId: source.id }, ...source.nodes.slice(0, 8).map((node, index) => ({ id: `slide-${Date.now()}-${index}`, title: node.label, body: node.detail }))] } };
            setProjects((current) => [next, ...current]);
            openProject(next);
            setToast(`${targetType === 'document' ? 'Documento' : 'Presentación'} creado desde ${source.name}`);
          }}
        />
        {showChat && <ChatAssistant projects={projects} onClose={() => setShowChat(false)} onOpenProject={(projectId) => { const target = projects.find((project) => project.id === projectId); if (target) { setShowChat(false); openProject(target); } }} />}
      </div>
    );
  }

  return (
    <div className="app-shell" onDragOver={(event) => { if (event.dataTransfer.types.includes('Files')) event.preventDefault(); }} onDrop={(event) => { const file = event.dataTransfer.files[0]; if (file) { event.preventDefault(); importFile(file); } }}>
      <aside className={`sidebar ${mobileMenu ? 'is-open' : ''}`}>
        <div className="sidebar-top">
          <div className="brand"><BrandMark /><span>Glyphind</span></div>
          <button className="icon-button sidebar-close" aria-label="Cerrar menú" onClick={() => setMobileMenu(false)}><Icon name="close" /></button>
        </div>
        <div className="sidebar-rule" />
        <nav className="sidebar-nav" aria-label="Navegación principal">
          <p className="nav-label">Espacio de trabajo</p>
          <button className={`nav-item ${filter === 'all' && !favoritesOnly ? 'is-active' : ''}`} onClick={() => { setActiveView('projects'); setFilter('all'); setFavoritesOnly(false); setMobileMenu(false); }}><Icon name="grid" /><span>Todos los proyectos</span><strong>{projects.length}</strong></button>
          <div className="nav-scroll">
            {diagramGroups.map((group) => <div className="nav-group" key={group.id}><p className="nav-group-label">{group.label}</p>{availableDiagramTypes.filter((item) => item.group === group.id).map((item) => <button className={`nav-item ${filter === item.id ? 'is-active' : ''}`} key={item.id} onClick={() => { setActiveView('projects'); setFilter(item.id); setMobileMenu(false); }}><Icon name={item.icon} /><span>{item.label}</span><strong>{projects.filter((project) => project.type === item.id).length || ''}</strong></button>)}</div>)}
          </div>
        </nav>
        <div className="sidebar-bottom">
          <div className="workspace-actions"><button className="sidebar-action" onClick={() => void exportWorkspaceBackup()}><Icon name="arrow" size={14} /> Exportar respaldo</button><button className="sidebar-action" onClick={() => importInputRef.current?.click()}><Icon name="folder" size={14} /> Importar archivo</button><button className="sidebar-action" onClick={() => setShowTemplateManager((open) => !open)}>Plantillas locales ({localTemplates.length})</button><button className="sidebar-action" onClick={() => setShowPluginManager((open) => !open)}>Catálogo de formatos ({formatPlugins.length})</button><input ref={importInputRef} type="file" accept="application/vnd.glyphind+json,application/json,.json,.glyphind,.mmd,.mermaid,.md,.markdown,.excalidraw" hidden onChange={importWorkspace} /></div>
          {showTemplateManager && <section className="local-manager" aria-label="Biblioteca de plantillas"><h3>Biblioteca local</h3><label className="field-label">Nombre de esta plantilla<input value={templateName} onChange={(event) => setTemplateName(event.target.value)} placeholder="Ej. Flujo de aprobación" /></label><button className="sidebar-action" onClick={() => saveCurrentTemplate()}>Guardar proyecto actual como plantilla</button>{localTemplates.map((template) => <div className="local-manager-row" key={template.id}><span>{template.name} · {typeFor(template.type).label}</span><button className="sidebar-action" onClick={() => applyDashboardTemplate(template)}>Aplicar</button><button className="sidebar-action" onClick={() => removeLocalTemplate(template.id)}>Eliminar</button></div>)}</section>}
          {showPluginManager && <section className="local-manager" aria-label="Plugins de formato"><h3>Extensiones registradas</h3><p>Este catálogo guarda metadatos locales únicamente. Los descriptores importados no habilitan funciones de importación/exportación ni ejecutan código; los formatos disponibles siguen siendo los integrados en Glyphind.</p>{formatPlugins.length ? formatPlugins.map((plugin) => <div className="local-manager-row" key={plugin.id}><span>{plugin.name} · .{plugin.extensions.join(', .')} · {plugin.kind}</span><span className="plugin-status">Metadatos · sin ejecución</span><button className="sidebar-action" onClick={() => { const next = formatPlugins.filter((item) => item.id !== plugin.id); writeFormatPlugins(next); setFormatPlugins(next); }}>Eliminar</button></div>) : <p>No hay plugins instalados.</p>}<button className="sidebar-action" onClick={() => importInputRef.current?.click()}>Importar descriptor JSON</button></section>}
          <div className="powered-by">Powered by <strong>InnovA+</strong></div><div className="sidebar-footnote"><span>G</span><span>Glyphind <em>0.1</em></span></div>
        </div>
      </aside>
      {mobileMenu && <button className="sidebar-overlay" aria-label="Cerrar menú" onClick={() => setMobileMenu(false)} />}

      <main className="main-content">
        <header className="topbar">
          <button className="icon-button mobile-menu-button" aria-label="Abrir menú" onClick={() => setMobileMenu(true)}><Icon name="menu" /></button>
          <div className="breadcrumbs"><span>Espacio de trabajo</span><span className="breadcrumb-slash">/</span><strong>Proyectos</strong></div>
          <div className="topbar-actions"><button className="assistant-topbar-button" onClick={() => setShowChat(true)} aria-haspopup="dialog" aria-label="Abrir Chat general sobre todos tus proyectos"><Icon name="spark" size={15} /> Chat general</button><button className="top-new-button" onClick={openNewModal}><Icon name="plus" size={16} /> Nuevo proyecto</button></div>
        </header>

        <div className="page-wrap">
          <section className="page-intro"><div><div className="eyebrow"><span className="eyebrow-line" /> Espacio de trabajo</div><h1>Mis proyectos <span className="project-count">{projects.length}</span></h1></div>{!isInstalled && <button className="secondary-button install-app-button" onClick={() => { void installApp(); }}><Icon name="save" size={15} /> {installPrompt ? 'Instalar como app' : 'Usar como app'}</button>}</section>

          <section className="dashboard-actions" aria-label="Acciones del espacio de trabajo">
            <div className="dashboard-actions-heading"><span className="section-kicker">Accesos directos</span><h2>Crear y transformar</h2></div>
            <div className="quick-actions">
              <button className="quick-action quick-action-ai" onClick={openAiBuilder}>
                <span className="quick-action-icon"><Icon name="spark" size={18} /></span>
                <span><strong>Crear desde texto</strong><small>Extrae ideas y llena un mapa</small></span>
              </button>
              <button className="quick-action quick-action-combine" onClick={openCombineModal} disabled={projects.length < 2}>
                <span className="quick-action-icon"><Icon name="copy" size={17} /></span>
                <span><strong>Combinar proyectos</strong><small>{projects.length < 2 ? 'Crea al menos 2 proyectos' : 'Únelos en mapa, documento o presentación'}</small></span>
              </button>
            </div>
          </section>

          <section className="project-toolbar" aria-label="Buscar, filtrar y organizar proyectos">
            <div className="search-box"><Icon name="search" size={17} /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Buscar proyectos y contenido…" aria-label="Buscar por nombre o contenido del proyecto" />{search && <button className="search-clear" aria-label="Limpiar búsqueda" onClick={() => setSearch('')}><Icon name="close" size={14} /></button>}</div>
            <button className="project-filters-trigger" type="button" aria-expanded={projectFiltersOpen} aria-controls="project-filters-panel" onClick={() => setProjectFiltersOpen((open) => !open)}><Icon name="filter" size={16} /> Filtrar y ordenar <Icon name="chevron" size={14} /></button>
            <div id="project-filters-panel" className={`project-toolbar-options ${projectFiltersOpen ? 'is-open' : ''}`}>
              <label className="filter-box"><Icon name="filter" size={16} /><select value={filter} onChange={(event) => setFilter(event.target.value)} aria-label="Filtrar por tipo"><option value="all">Todos los tipos</option>{diagramGroups.map((group) => <optgroup key={group.id} label={group.label}>{availableDiagramTypes.filter((type) => type.group === group.id).map((type) => <option key={type.id} value={type.id}>{type.label}</option>)}</optgroup>)}</select><Icon name="chevron" size={15} /></label>
              <button className={`favorite-filter ${favoritesOnly ? 'is-active' : ''}`} aria-pressed={favoritesOnly} onClick={() => setFavoritesOnly((value) => !value)}><span aria-hidden="true">{favoritesOnly ? '★' : '☆'}</span> Favoritos</button>
              <label className="sort-box"><span>Ordenar</span><select value={projectSort} onChange={(event) => setProjectSort(event.target.value as ProjectSort)} aria-label="Ordenar proyectos"><option value="recent">Más recientes</option><option value="oldest">Más antiguos</option><option value="name">Nombre A–Z</option></select></label>
            </div>
            <span className="toolbar-result">{filteredProjects.length} de {projects.length} {projects.length === 1 ? 'proyecto' : 'proyectos'}</span>
          </section>

          <section className="projects-section">
            <div className="section-heading"><div><span className="section-kicker">Vista general</span><h2>{favoritesOnly ? 'Proyectos favoritos' : projectSort === 'name' ? 'Proyectos por nombre' : projectSort === 'oldest' ? 'Proyectos anteriores' : 'Proyectos recientes'}</h2></div></div>
            {filteredProjects.length > 0 ? (
              <div className="project-list">
                {filteredProjects.map((project, index) => {
                  const type = typeFor(project.type);
                  return (
                    <article className={`project-row ${index === 0 && !search && filter === 'all' ? 'is-featured' : ''} ${openMenu === project.id ? 'menu-open' : ''}`} key={project.id} onDoubleClick={() => openProject(project)}>
                      <button className="project-main" onClick={() => openProject(project)}>
                        <span className="project-type-icon" style={{ color: type.color, backgroundColor: type.soft }}><Icon name={type.icon} size={23} /></span>
                        <span className="project-copy"><strong>{project.name}</strong><span>{type.label} <i>·</i> {project.nodes.length} elementos</span></span>
                      </button>
                      <span className="project-status"><span className="status-dot" /> {storageMode === 'indexeddb' ? 'Local · IndexedDB' : storageMode === 'cargando' ? 'Local · preparando' : 'Local · respaldo'}</span>
                      <span className="project-updated">{formatDate(project.updated)}</span>
                      <div className="project-actions"><button className="row-open" onClick={() => openProject(project)}>Abrir <Icon name="arrow" size={15} /></button><button type="button" className={`favorite-toggle ${favoriteProjectIds.includes(project.id) ? 'is-favorite' : ''}`} aria-pressed={favoriteProjectIds.includes(project.id)} aria-label={`${favoriteProjectIds.includes(project.id) ? 'Quitar' : 'Añadir'} ${project.name} ${favoriteProjectIds.includes(project.id) ? 'de' : 'a'} favoritos`} title={favoriteProjectIds.includes(project.id) ? 'Quitar de favoritos' : 'Añadir a favoritos'} onClick={(event) => { event.stopPropagation(); toggleProjectFavorite(project.id); }}><span aria-hidden="true">{favoriteProjectIds.includes(project.id) ? '★' : '☆'}</span></button><button className="icon-button more-button" aria-label={`Más opciones para ${project.name}`} aria-haspopup="menu" aria-expanded={openMenu === project.id} onClick={(event) => toggleProjectMenu(project.id, event)}><Icon name="more" /></button>{openMenu === project.id && <div ref={menuRef} className="context-menu" role="menu" style={{ top: menuPosition?.top ?? -1000, left: menuPosition?.left ?? 12, visibility: menuPosition ? 'visible' : 'hidden' }} onClick={(event) => event.stopPropagation()}><button onClick={() => openEditModal(project)}><Icon name="edit" size={15} /> Editar detalles</button><button onClick={() => duplicateProject(project)}><Icon name="copy" size={15} /> Duplicar proyecto</button><div className="menu-line" /><button className="danger" onClick={() => removeProject(project)}><Icon name="trash" size={15} /> Eliminar</button></div>}</div>
                    </article>
                  );
                })}
              </div>
            ) : (
              <div className="empty-state"><span className="empty-icon"><Icon name={projects.length === 0 ? 'plus' : 'search'} size={26} /></span><h3>{projects.length === 0 ? 'Tu espacio está listo' : favoritesOnly && !search && filter === 'all' ? 'Aún no tienes favoritos' : 'No encontramos ese proyecto'}</h3><p>{projects.length === 0 ? 'Crea tu primer proyecto para empezar a organizar ideas, tareas y procesos.' : favoritesOnly && !search && filter === 'all' ? 'Marca con ☆ los proyectos que quieras tener a mano.' : 'Prueba otra búsqueda o limpia los filtros para volver a ver tus proyectos.'}</p><button className="secondary-button" onClick={projects.length === 0 ? openNewModal : () => { setSearch(''); setFilter('all'); setFavoritesOnly(false); }}>{projects.length === 0 ? 'Crear primer proyecto' : 'Limpiar filtros'}</button></div>
            )}
          </section>

        </div>
      </main>

      {modal && <ProjectModal mode={modal} name={draftName} type={draftType} setName={setDraftName} setType={setDraftType} onSubmit={submitProject} onClose={() => setModal(null)} />}
      {installHelpOpen && <InstallHelpModal onClose={() => setInstallHelpOpen(false)} />}
      {combineOpen && <CombineProjectsModal projects={projects} selectedIds={combineIds} outputType={combineType} onToggle={(id) => setCombineIds((current) => current.includes(id) ? current.filter((item) => item !== id) : [...current, id])} onOutputTypeChange={setCombineType} onSubmit={combineSelectedProjects} onClose={() => setCombineOpen(false)} />}
      {showAiBuilder && <AiBuilderModal question={aiBuilderQuestion} setQuestion={setAiBuilderQuestion} name={aiBuilderName} setName={setAiBuilderName} type={aiBuilderType} setType={setAiBuilderType} text={aiBuilderText} setText={setAiBuilderText} url={aiBuilderUrl} setUrl={(value) => { setAiBuilderUrl(value); setProxyPromptUrl(''); setProxyPromptOpen(false); setAiBuilderError(''); }} mode={aiBuilderMode} setMode={setAiBuilderMode} busy={aiBuilderBusy} progress={aiBuilderProgress} error={aiBuilderError} proxyAvailable={Boolean(proxyPromptUrl && !proxyPromptOpen)} onOpenProxyConsent={() => setProxyPromptOpen(true)} onSubmit={createDiagramFromText} onClose={() => { if (!aiBuilderBusy) setShowAiBuilder(false); }} />}
      {showAiBuilder && proxyPromptUrl && proxyPromptOpen && !aiBuilderBusy && <UrlProxyConsent url={proxyPromptUrl} busy={aiBuilderBusy} error={aiBuilderError} onCancel={() => setProxyPromptOpen(false)} onConfirm={confirmProxyRead} />}
      {showChat && <ChatAssistant projects={projects} onClose={() => setShowChat(false)} onOpenProject={(projectId) => { const target = projects.find((project) => project.id === projectId); if (target) { setShowChat(false); openProject(target); } }} />}
      {toast && <div className="toast" role="status" aria-live="polite"><span className="toast-check">✓</span>{toast}</div>}
    </div>
  );
}


function ProjectModal({ mode, name, type, setName, setType, onSubmit, onClose }: { mode: 'new' | 'edit'; name: string; type: string; setName: (value: string) => void; setType: (value: string) => void; onSubmit: (event: FormEvent) => void; onClose: () => void }) {
  return (
    <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.currentTarget === event.target) onClose(); }}>
      <form className="project-modal" onSubmit={onSubmit}>
        <div className="modal-head"><div><span className="section-kicker">{mode === 'new' ? 'Nuevo proyecto' : 'Editar proyecto'}</span><h2>{mode === 'new' ? '¿Qué quieres crear?' : 'Ajusta los detalles'}</h2></div><button type="button" className="icon-button" onClick={onClose} aria-label="Cerrar"><Icon name="close" /></button></div>
        <label className="field-label">Nombre del proyecto<input autoFocus value={name} onChange={(event) => setName(event.target.value)} placeholder="Ej. Flujo de incorporación" /></label>
        <div className="field-label">Formato de trabajo<p className="project-type-help">Elige según tu objetivo: organizar ideas, planificar tareas, redactar o presentar.</p><div className="type-choice-group"><span className="type-choice-group-label">Opciones recomendadas</span><div className="type-choice-grid">{featuredDiagramTypes.map((item) => <button type="button" key={item.id} className={`type-choice ${type === item.id ? 'is-selected' : ''}`} onClick={() => setType(item.id)}><span style={{ color: item.color, backgroundColor: item.soft }}><Icon name={item.icon} size={19} /></span><span><strong>{item.label}</strong><small>{item.description}</small></span>{type === item.id && <i>✓</i>}</button>)}</div></div><details className="more-type-options"><summary>Ver más formatos</summary>{diagramGroups.map((group) => <div className="type-choice-group" key={group.id}><span className="type-choice-group-label">{group.label}</span><div className="type-choice-grid">{availableDiagramTypes.filter((item) => item.group === group.id && !featuredDiagramIds.has(item.id)).map((item) => <button type="button" key={item.id} className={`type-choice ${type === item.id ? 'is-selected' : ''}`} onClick={() => setType(item.id)}><span style={{ color: item.color, backgroundColor: item.soft }}><Icon name={item.icon} size={19} /></span><span><strong>{item.label}</strong><small>{item.description}</small></span>{type === item.id && <i>✓</i>}</button>)}</div></div>)}</details></div>
        <div className="modal-foot"><span>Configura tu espacio y empieza a trabajar</span><div><button type="button" className="secondary-button" onClick={onClose}>Cancelar</button><button type="submit" className="primary-button">{mode === 'new' ? 'Crear proyecto' : 'Guardar cambios'} <Icon name="arrow" size={15} /></button></div></div>
      </form>
    </div>
  );
}


function ExportMenu({ project, onExport }: { project: Project; onExport: (format: ExportFormat) => void }) {
  const [open, setOpen] = useState(false);
  const canExportPng = !['document', 'presentation', 'board', 'timeline', 'matrix', 'cycle', 'venn'].includes(project.type);
  const options: Array<[ExportFormat, string]> = [['glyphind', 'Archivo .glyphind'], ['markdown', 'Markdown'], ...formatAdapterRegistry.list().filter((adapter) => adapter.serialize).map((adapter) => [adapter.id, `${adapter.name} (.${adapter.extensions[0]})`] as [string, string]), ['json', 'JSON editable'], ['csv', 'CSV de elementos'], ['svg', 'SVG vectorial'], ...(canExportPng ? [['png', 'Imagen PNG · 2×'] as [ExportFormat, string]] : [])];
  return <div className="export-menu"><button className="secondary-button" onClick={() => setOpen((value) => !value)} aria-expanded={open}><Icon name="arrow" size={14} /> Descargar <Icon name="chevron" size={14} /></button>{open && <div className="export-options">{options.map(([format, label]) => <button key={format} onClick={() => { onExport(format); setOpen(false); }}>{label}</button>)}</div>}</div>;
}

function WorkspaceTools({ project, onExport }: { project: Project; onExport: (format: ExportFormat) => void }) {
  const [open, setOpen] = useState(false);
  const [shortcuts, setShortcuts] = useState(false);
  const copyJson = async () => { try { await copyText(JSON.stringify(project, null, 2)); setOpen(false); } catch { /* clipboard permissions are optional */ } };
  return <div className="workspace-tools"><button className="secondary-button workspace-tools-trigger" onClick={() => setOpen((value) => !value)} aria-expanded={open}><Icon name="command" size={14} /> Herramientas <Icon name="chevron" size={13} /></button>{open && <div className="workspace-tools-menu"><button onClick={copyJson}><Icon name="copy" size={13} /> Copiar JSON editable</button><button onClick={() => { onExport('glyphind'); setOpen(false); }}><Icon name="save" size={13} /> Descargar .glyphind</button><button onClick={() => setShortcuts((value) => !value)}><Icon name="command" size={13} /> {shortcuts ? 'Ocultar atajos' : 'Ver atajos'}</button>{shortcuts && <div className="workspace-shortcuts"><span><kbd>Ctrl/Cmd</kbd> + <kbd>S</kbd> · guardar navegador</span><span><kbd>Ctrl/Cmd</kbd> + <kbd>F</kbd> · buscar</span><span><kbd>Esc</kbd> · cerrar menú</span></div>}</div>}</div>;
}
function WorkspaceFrame({ project, children, onBack, onExport }: { project: Project; children: React.ReactNode; onBack: () => void; onExport: (format: ExportFormat) => void }) {
  const type = typeFor(project.type);
  return <div className="editor-shell"><header className="editor-topbar"><button className="back-link" onClick={onBack}><Icon name="back" size={17} /> Volver a proyectos</button><div className="editor-breadcrumb"><span>/</span><span>{project.name}</span><span className="editor-type-pill" style={{ color: type.color, backgroundColor: type.soft }}><Icon name={type.icon} size={13} /> {type.label}</span></div><div className="editor-actions"><WorkspaceSaveIndicator /><WorkspaceTools project={project} onExport={onExport} /><ExportMenu project={project} onExport={onExport} /></div></header><main className="specialized-main">{children}</main></div>;
}


async function copyText(value: string) {
  if (navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(value);
    return;
  }
  const helper = document.createElement('textarea');
  helper.value = value;
  helper.style.position = 'fixed';
  helper.style.opacity = '0';
  document.body.appendChild(helper);
  helper.select();
  document.execCommand('copy');
  helper.remove();
}

function safeMarkdownHref(value: string): string | null {
  const href = value.trim();
  if (!/^(https?:\/\/|mailto:)/i.test(href)) return null;
  try {
    const url = new URL(href);
    return ['http:', 'https:', 'mailto:'].includes(url.protocol) ? href : null;
  } catch {
    return null;
  }
}

function renderMarkdownInline(value: string): ReactNode {
  const tokenPattern = /(\[[^\]]+\]\([^)]+\)|\*\*.+?\*\*|==.+?==|`[^`]+`|\*[^*\n]+\*|_[^_\n]+_)/g;
  return value.split(tokenPattern).filter(Boolean).map((token, index) => {
    const link = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(token);
    if (link) {
      const href = safeMarkdownHref(link[2]);
      return <Fragment key={index}>{href ? <a href={href} target="_blank" rel="noopener noreferrer">{renderMarkdownInline(link[1])}</a> : link[1]}</Fragment>;
    }
    if (token.startsWith('**') && token.endsWith('**')) return <Fragment key={index}><strong>{renderMarkdownInline(token.slice(2, -2))}</strong></Fragment>;
    if (token.startsWith('==') && token.endsWith('==')) return <Fragment key={index}><mark>{renderMarkdownInline(token.slice(2, -2))}</mark></Fragment>;
    if (token.startsWith('`') && token.endsWith('`')) return <Fragment key={index}><code>{token.slice(1, -1)}</code></Fragment>;
    if ((token.startsWith('*') && token.endsWith('*')) || (token.startsWith('_') && token.endsWith('_'))) return <Fragment key={index}><em>{renderMarkdownInline(token.slice(1, -1))}</em></Fragment>;
    return <Fragment key={index}>{token}</Fragment>;
  });
}

function markdownTableCells(line: string): string[] {
  return line.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((cell) => cell.trim());
}

function MarkdownPreview({ content }: { content: string }) {
  const lines = content.split('\n');
  const blocks: ReactNode[] = [];
  let index = 0;
  while (index < lines.length) {
    const line = lines[index];
    if (!line.trim()) { blocks.push(<div className="preview-spacer" aria-hidden="true" key={`space-${index}`} />); index += 1; continue; }
    const tableSeparator = index + 1 < lines.length && /^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)+\|?\s*$/.test(lines[index + 1]);
    if (line.includes('|') && tableSeparator) {
      const headers = markdownTableCells(line);
      const rows: string[][] = [];
      index += 2;
      while (index < lines.length && lines[index].includes('|') && lines[index].trim()) { rows.push(markdownTableCells(lines[index])); index += 1; }
      blocks.push(<div className="preview-table-wrap" key={`table-${index}`}><table><caption className="sr-only">Tabla del documento</caption><thead><tr>{headers.map((cell, column) => <th scope="col" key={column}>{renderMarkdownInline(cell)}</th>)}</tr></thead><tbody>{rows.map((row, rowIndex) => <tr key={rowIndex}>{headers.map((_, column) => <td key={column}>{renderMarkdownInline(row[column] ?? '')}</td>)}</tr>)}</tbody></table></div>);
      continue;
    }
    const listMatch = /^\s*(\d+\.|[-*])\s+(.+)$/.exec(line);
    if (listMatch) {
      const ordered = /^\d/.test(listMatch[1]);
      const items: Array<{ text: string; checked?: boolean }> = [];
      while (index < lines.length) {
        const match = /^\s*(\d+\.|[-*])\s+(.+)$/.exec(lines[index]);
        if (!match || /^\d/.test(match[1]) !== ordered) break;
        const task = /^\[([ xX])\]\s+(.+)$/.exec(match[2]);
        items.push(task ? { text: task[2], checked: task[1].toLowerCase() === 'x' } : { text: match[2] });
        index += 1;
      }
      const listItems = items.map((item, itemIndex) => <li className={item.checked !== undefined ? 'preview-task' : undefined} key={itemIndex}>{item.checked !== undefined ? <label><input type="checkbox" checked={item.checked} disabled readOnly />{renderMarkdownInline(item.text)}</label> : renderMarkdownInline(item.text)}</li>);
      blocks.push(ordered ? <ol key={`list-${index}`}>{listItems}</ol> : <ul key={`list-${index}`}>{listItems}</ul>);
      continue;
    }
    if (/^###\s+/.test(line)) blocks.push(<h4 key={index}>{renderMarkdownInline(line.replace(/^###\s+/, ''))}</h4>);
    else if (/^##\s+/.test(line)) blocks.push(<h3 key={index}>{renderMarkdownInline(line.replace(/^##\s+/, ''))}</h3>);
    else if (/^#\s+/.test(line)) blocks.push(<h2 key={index}>{renderMarkdownInline(line.replace(/^#\s+/, ''))}</h2>);
    else if (/^---+$/.test(line.trim())) blocks.push(<hr key={index} />);
    else if (/^>\s?/.test(line)) blocks.push(<blockquote key={index}>{renderMarkdownInline(line.replace(/^>\s?/, ''))}</blockquote>);
    else blocks.push(<p key={index}>{renderMarkdownInline(line)}</p>);
    index += 1;
  }
  return <section className="document-preview" aria-labelledby="document-preview-title"><h2 id="document-preview-title" className="sr-only">Vista previa del documento</h2>{blocks}</section>;
}
function DocumentOutline({ content, onJump }: { content: string; onJump: (heading: string) => void }) {
  const headings = content.split('\n').filter((line) => /^#{1,3}\s+/.test(line)).map((line) => ({ depth: line.match(/^#+/)?.[0].length ?? 1, text: line.replace(/^#+\s+/, '') }));
  if (!headings.length) return <div className="document-outline-empty">Usa H1, H2 o H3 para crear un esquema.</div>;
  return <nav className="document-outline" aria-label="Esquema del documento"><strong>Esquema</strong>{headings.map((heading, index) => <button key={`${heading.text}-${index}`} className={`outline-depth-${heading.depth}`} onClick={() => onJump(heading.text)}>{heading.text}</button>)}</nav>;
}
function DocumentEditor({ project, onBack, onChange, onToast, onCreateDerived }: { project: Project; onBack: () => void; onChange: (project: Project) => void; onToast: (message: string) => void; onCreateDerived: (source: Project, targetType: 'document' | 'presentation') => void }) {
  const legacyContent = project.data?.document ?? '';
  const pages: DocumentPage[] = project.data?.documentPages?.length ? project.data.documentPages : [{ id: 'page-main', title: 'Página 1', content: legacyContent }];
  const [activePageIndex, setActivePageIndex] = useState(0);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [outlineOpen, setOutlineOpen] = useState(true);
  const [findOpen, setFindOpen] = useState(false);
  const [findTerm, setFindTerm] = useState('');
  const [replaceTerm, setReplaceTerm] = useState('');
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const activePage = pages[Math.min(activePageIndex, pages.length - 1)] ?? pages[0];
  const content = activePage?.content ?? '';
  useEffect(() => { if (activePageIndex >= pages.length) setActivePageIndex(Math.max(0, pages.length - 1)); }, [activePageIndex, pages.length]);
  const savePages = (nextPages: DocumentPage[]) => onChange({ ...project, data: { ...project.data, documentPages: nextPages, document: nextPages.map((page) => page.content).join('\n\n---\n\n') } });
  const updateContent = (next: string) => savePages(pages.map((page, index) => index === activePageIndex ? { ...page, content: next } : page));
  const insertSnippet = (snippet: string) => {
    const textarea = textareaRef.current;
    if (!textarea) return updateContent(`${content}${content ? '\n\n' : ''}${snippet}`);
    const start = textarea.selectionStart;
    const end = textarea.selectionEnd;
    updateContent(`${content.slice(0, start)}${snippet}${content.slice(end)}`);
    window.requestAnimationFrame(() => { textarea.focus(); textarea.setSelectionRange(start + snippet.length, start + snippet.length); });
  };
  const wrapSelection = (before: string, after: string, fallback: string) => {
    const textarea = textareaRef.current;
    if (!textarea) return insertSnippet(`${before}${fallback}${after}`);
    const start = textarea.selectionStart;
    const end = textarea.selectionEnd;
    const selected = content.slice(start, end) || fallback;
    updateContent(`${content.slice(0, start)}${before}${selected}${after}${content.slice(end)}`);
    window.requestAnimationFrame(() => { textarea.focus(); textarea.setSelectionRange(start + before.length, start + before.length + selected.length); });
  };
  const addPage = (template: 'blank' | 'report' | 'meeting' = 'blank') => {
    const templates = { blank: '', report: '# Nueva sección\n\n## Objetivo\n\n## Hallazgos\n\n## Próximos pasos\n', meeting: '# Reunión\n\n**Fecha:**\n\n**Participantes:**\n\n## Acuerdos\n\n## Tareas\n- [ ] ' };
    const nextPage = { id: createLocalId('page'), title: `Página ${pages.length + 1}`, content: templates[template] };
    savePages([...pages, nextPage]);
    setActivePageIndex(pages.length);
    onToast(template === 'blank' ? 'Página nueva añadida' : 'Plantilla de página añadida');
  };
  const duplicatePage = () => { const copy = { ...activePage, id: createLocalId('page'), title: `${activePage.title} · copia` }; savePages([...pages.slice(0, activePageIndex + 1), copy, ...pages.slice(activePageIndex + 1)]); setActivePageIndex(activePageIndex + 1); onToast('Página duplicada'); };
  const removePage = () => { if (pages.length <= 1) return onToast('El documento necesita al menos una página'); savePages(pages.filter((_, index) => index !== activePageIndex)); setActivePageIndex(Math.max(0, activePageIndex - 1)); onToast('Página eliminada'); };
  const renamePage = (title: string) => savePages(pages.map((page, index) => index === activePageIndex ? { ...page, title: title || `Página ${activePageIndex + 1}` } : page));
  const importTextFile = (event: ChangeEvent<HTMLInputElement>) => { const file = event.target.files?.[0]; if (!file) return; const reader = new FileReader(); reader.onload = () => { updateContent(String(reader.result ?? '')); onToast(`Contenido importado desde ${file.name}`); }; reader.readAsText(file); event.target.value = ''; };
  const copyDocument = async () => { try { await copyText(content); onToast('Página copiada al portapapeles'); } catch { onToast('El navegador no permitió copiar'); } };
  const replaceAll = () => { if (!findTerm) return onToast('Escribe un término para buscar'); const count = content.split(findTerm).length - 1; if (!count) return onToast('No se encontró ese término'); updateContent(content.split(findTerm).join(replaceTerm)); onToast(`${count} coincidencia${count === 1 ? '' : 's'} reemplazada${count === 1 ? '' : 's'}`); };
  const jumpToHeading = (heading: string) => { const textarea = textareaRef.current; const index = content.indexOf(`# ${heading}`) >= 0 ? content.indexOf(`# ${heading}`) : content.indexOf(heading); if (!textarea || index < 0) return; textarea.focus(); textarea.setSelectionRange(index, index + heading.length); textarea.scrollTop = Math.max(0, textarea.scrollHeight * (index / Math.max(1, content.length)) - 100); };
  const clearDocument = () => { if (window.confirm('¿Limpiar esta página?')) { updateContent(''); onToast('Página vacía lista para escribir'); } };
  const words = content.trim() ? content.trim().split(/\s+/).length : 0;
  const chars = content.length;
  const headings = content.split('\n').filter((line) => /^#{1,3}\s+/.test(line)).length;
  const minutes = Math.max(1, Math.ceil(words / 200));
  return <WorkspaceFrame project={project} onBack={onBack} onExport={(format) => { downloadProject(project, format); onToast('Documento descargado'); }}>
    <div className="specialized-heading"><div><span className="section-kicker">Editor de documento multipágina</span><h1>{project.name}</h1><p>Escribe, estructura, diseña y organiza como en un procesador de texto, sin perder el contenido editable.</p></div><div className="heading-actions"><button className="secondary-button" onClick={() => fileInputRef.current?.click()}><Icon name="folder" size={15} /> Importar</button><button className="secondary-button" onClick={() => addPage('report')}><Icon name="plus" size={15} /> Plantilla</button><button className="secondary-button" onClick={() => onCreateDerived(project, 'presentation')}><Icon name="grid" size={15} /> A presentación</button></div></div>
    <nav className="document-pages-bar" aria-label="Páginas del documento"><div className="document-page-tabs">{pages.map((page, index) => <button key={page.id} className={index === activePageIndex ? 'is-active' : ''} aria-current={index === activePageIndex ? 'page' : undefined} aria-label={`Página ${index + 1}: ${page.title || 'Sin título'}`} onClick={() => setActivePageIndex(index)}><span>{index + 1}</span>{page.title}</button>)}</div><button className="document-page-add" onClick={() => addPage()} aria-label="Añadir página"><Icon name="plus" size={14} /> Página</button></nav>
    <div className="document-page-controls"><input value={activePage.title} onChange={(event) => renamePage(event.target.value)} aria-label="Nombre de la página" /><button onClick={duplicatePage}>Duplicar</button><button onClick={() => addPage('meeting')}>Reunión</button><button className="document-danger" onClick={removePage}>Eliminar</button></div>
    <div className="document-workspace">
      <p id="document-toolbar-help" className="document-toolbar-help">En pantallas pequeñas, desliza horizontalmente para ver todas las herramientas.</p>
      <div className="document-toolbar" role="toolbar" aria-label="Formato y herramientas del documento" aria-describedby="document-toolbar-help"><button onClick={() => insertSnippet('# Título')} title="Título" aria-label="Insertar título principal"><strong>H1</strong><span>Título</span></button><button onClick={() => insertSnippet('## Sección')} title="Sección" aria-label="Insertar título de sección"><strong>H2</strong><span>Sección</span></button><button onClick={() => wrapSelection('**', '**', 'texto en negrita')} title="Negrita" aria-label="Aplicar negrita"><strong>B</strong><span>Negrita</span></button><button onClick={() => wrapSelection('*', '*', 'texto destacado')} title="Cursiva" aria-label="Aplicar cursiva"><strong>I</strong><span>Cursiva</span></button><button onClick={() => wrapSelection('==', '==', 'texto resaltado')} title="Resaltar" aria-label="Resaltar texto"><strong>▰</strong><span>Resaltar</span></button><button onClick={() => insertSnippet('- Elemento')} title="Lista" aria-label="Insertar elemento de lista"><Icon name="checklist" size={15} /><span>Lista</span></button><button onClick={() => insertSnippet('1. Paso')} title="Lista numerada" aria-label="Insertar paso numerado"><strong>1.</strong><span>Pasos</span></button><button onClick={() => insertSnippet('- [ ] Nueva tarea')} title="Tarea" aria-label="Insertar tarea"><Icon name="checklist" size={15} /><span>Tarea</span></button><button onClick={() => insertSnippet('| Columna 1 | Columna 2 |\n| --- | --- |\n| Dato | Dato |')} title="Tabla" aria-label="Insertar tabla"><strong>▦</strong><span>Tabla</span></button><button onClick={() => insertSnippet('\n---\n')} title="Separador" aria-label="Insertar separador"><strong>—</strong><span>Separador</span></button><span className="document-toolbar-spacer" /><button onClick={() => setFindOpen((open) => !open)} title="Buscar" aria-label="Buscar y reemplazar" aria-pressed={findOpen}><Icon name="search" size={14} /><span>Buscar</span></button><button onClick={() => setOutlineOpen((open) => !open)} title="Esquema" aria-label="Mostrar u ocultar esquema" aria-pressed={outlineOpen}><Icon name="command" size={14} /><span>Esquema</span></button><button onClick={() => setPreviewOpen((open) => !open)} title="Vista previa" aria-label={previewOpen ? 'Cerrar vista previa' : 'Abrir vista previa'} aria-pressed={previewOpen}><Icon name="grid" size={14} /><span>{previewOpen ? 'Editar' : 'Vista'}</span></button><button onClick={copyDocument} title="Copiar" aria-label="Copiar contenido de la página"><Icon name="copy" size={14} /><span>Copiar</span></button><button className="document-clear" onClick={clearDocument} title="Limpiar" aria-label="Limpiar contenido de la página"><Icon name="trash" size={14} /><span>Limpiar</span></button></div>
      {findOpen && <div className="document-findbar"><label>Buscar<input value={findTerm} onChange={(event) => setFindTerm(event.target.value)} placeholder="Palabra o frase" /></label><label>Reemplazar<input value={replaceTerm} onChange={(event) => setReplaceTerm(event.target.value)} placeholder="Nuevo texto" /></label><button className="secondary-button" onClick={replaceAll}>Reemplazar todo</button><span>{findTerm ? `${content.split(findTerm).length - 1} coincidencias` : 'Escribe para buscar'}</span></div>}
      <input ref={fileInputRef} type="file" accept=".txt,.md,text/plain,text/markdown" hidden onChange={importTextFile} />
      <div className={`document-layout ${outlineOpen ? '' : 'outline-closed'} ${previewOpen ? 'preview-open' : ''}`}>{outlineOpen && <DocumentOutline content={content} onJump={jumpToHeading} />}<textarea ref={textareaRef} className="document-textarea" value={content} onChange={(event) => updateContent(event.target.value)} spellCheck aria-label={`Contenido de ${activePage?.title || `página ${activePageIndex + 1}`}`} />{previewOpen && <MarkdownPreview content={content} />}</div>
    </div>
    <div className="specialized-foot"><span>Página {activePageIndex + 1} de {pages.length} · {words} palabras · {chars} caracteres · {minutes} min · {headings} títulos</span><span>guardado local automático · Markdown compatible</span></div>
  </WorkspaceFrame>;
}

function DiagramSlidePreview({ project }: { project: Project }) {
  const type = typeFor(project.type);
  return <div className="diagram-slide-preview"><div className="diagram-slide-preview-head"><span className="project-type-icon" style={{ color: type.color, backgroundColor: type.soft }}><Icon name={type.icon} size={17} /></span><div><strong>{project.name}</strong><small>{type.label} · {project.nodes.length} elementos</small></div></div><div className="diagram-preview-map">{project.nodes.slice(0, 8).map((node) => <span className={`diagram-preview-node node-${node.tone}`} key={node.id}>{node.label}</span>)}</div></div>;
}

function PresentationEditor({ project, allProjects, onBack, onChange, onToast }: { project: Project; allProjects: Project[]; onBack: () => void; onChange: (project: Project) => void; onToast: (message: string) => void }) {
  const slides = project.data?.slides ?? [];
  const diagramProjects = allProjects.filter((item) => item.id !== project.id && item.type !== 'presentation');
  const diagramProjectIds = diagramProjects.map((item) => item.id).join('\u0000');
  const [active, setActive] = useState(0);
  const slideButtonRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const pendingSlideFocus = useRef('');
  const slide = slides[active] ?? slides[0];
  useEffect(() => {
    const syncedSlides = mergePresentationSlides(slides, presentationSlidesFor(diagramProjects));
    const changed = syncedSlides.length !== slides.length || syncedSlides.some((item, index) => item.id !== slides[index]?.id || item.diagramProjectId !== slides[index]?.diagramProjectId);
    if (changed) onChange({ ...project, data: { ...project.data, slides: syncedSlides } });
  }, [project.id, diagramProjectIds]);
  useEffect(() => {
    const slideId = pendingSlideFocus.current;
    if (!slideId) return;
    const frame = window.requestAnimationFrame(() => { slideButtonRefs.current[slideId]?.focus(); pendingSlideFocus.current = ''; });
    return () => window.cancelAnimationFrame(frame);
  }, [slides]);
  const update = (patch: Partial<Slide>) => slide && onChange({ ...project, data: { ...project.data, slides: slides.map((item, index) => index === active ? { ...item, ...patch } : item) } });
  const add = () => { const next = { id: `slide-${Date.now()}`, title: 'Nueva diapositiva', body: 'Añade el contenido de esta diapositiva.' }; onChange({ ...project, data: { ...project.data, slides: [...slides, next] } }); setActive(slides.length); onToast('Diapositiva añadida'); };
  const duplicate = () => { if (!slide) return; const copy = { ...slide, id: `slide-${Date.now()}`, title: `${slide.title || 'Diapositiva'} · copia`, diagramProjectId: undefined }; const next = [...slides.slice(0, active + 1), copy, ...slides.slice(active + 1)]; onChange({ ...project, data: { ...project.data, slides: next } }); setActive(active + 1); onToast('Diapositiva duplicada'); };
  const moveSlide = (direction: -1 | 1) => { const target = active + direction; if (target < 0 || target >= slides.length) return; const next = [...slides]; [next[active], next[target]] = [next[target], next[active]]; onChange({ ...project, data: { ...project.data, slides: next } }); setActive(target); };
  const remove = () => { if (slides.length <= 1) return; const next = slides.filter((_, index) => index !== active); const nextIndex = Math.max(0, active - 1); pendingSlideFocus.current = next[nextIndex]?.id ?? ''; onChange({ ...project, data: { ...project.data, slides: next } }); setActive(nextIndex); };
  const refreshDiagrams = () => {
    const syncedSlides = mergePresentationSlides(slides, presentationSlidesFor(diagramProjects));
    onChange({ ...project, data: { ...project.data, slides: syncedSlides } });
    setActive(Math.min(active, Math.max(0, syncedSlides.length - 1)));
    onToast(`${diagramProjects.length} diagramas incluidos en la presentación`);
  };
  const linkedProject = slide?.diagramProjectId ? allProjects.find((item) => item.id === slide.diagramProjectId) : undefined;
  return <WorkspaceFrame project={project} onBack={onBack} onExport={(format) => { downloadProject(project, format); onToast('Presentación descargada'); }}><div className="specialized-heading"><div><span className="section-kicker">Editor de presentación</span><h1>{project.name}</h1><p>Construye la narrativa y presenta todos los diagramas de tu espacio.</p></div><div className="heading-actions"><button className="secondary-button" onClick={refreshDiagrams}><Icon name="grid" size={15} /> Actualizar diagramas</button><button className="secondary-button" onClick={duplicate} disabled={!slide}><Icon name="copy" size={15} /> Duplicar diapositiva</button></div></div><div className="presentation-workspace"><aside className="slide-list" aria-label="Lista de diapositivas"><div className="slide-list-heading" role="heading" aria-level={2}><span>Diapositivas</span><small>{diagramProjects.length} diagramas</small></div>{slides.map((item, index) => <button ref={(element) => { slideButtonRefs.current[item.id] = element; }} className={`slide-thumb ${index === active ? 'is-active' : ''} ${item.diagramProjectId ? 'is-diagram' : ''}`} key={item.id} aria-current={index === active ? 'page' : undefined} aria-label={`Diapositiva ${index + 1}: ${item.title || 'Sin título'}${item.diagramProjectId ? ', diagrama vinculado' : ''}`} onClick={() => setActive(index)}><span>{index + 1}</span><strong>{item.title || 'Sin título'}</strong>{item.diagramProjectId && <em>Diagrama</em>}</button>)}<button className="add-slide" onClick={add}><Icon name="plus" size={14} /> Añadir diapositiva</button></aside><section className="slide-editor" aria-label="Editor de diapositiva">{slide && <><h2 className="sr-only">{slide.title || `Diapositiva ${active + 1} sin título`}</h2><div className="slide-editor-toolbar"><span role="status" aria-live="polite">{linkedProject ? 'Diagrama incluido' : 'Contenido editable'}</span><span aria-label={`Diapositiva ${active + 1} de ${slides.length}`}>{active + 1} / {slides.length}</span><div className="slide-quick-actions"><button onClick={() => moveSlide(-1)} disabled={active === 0} aria-label="Mover diapositiva arriba" title="Mover arriba">↑</button><button onClick={() => moveSlide(1)} disabled={active === slides.length - 1} aria-label="Mover diapositiva abajo" title="Mover abajo">↓</button></div></div>{linkedProject && <DiagramSlidePreview project={linkedProject} />}<input className="slide-title-input" value={slide.title} onChange={(event) => update({ title: event.target.value })} placeholder="Título de la diapositiva" aria-label="Título de la diapositiva" /><label className="slide-diagram-picker">Vincular diagrama<select aria-label="Vincular diagrama a esta diapositiva" value={slide.diagramProjectId ?? ''} onChange={(event) => update({ diagramProjectId: event.target.value || undefined })}><option value="">Sin diagrama</option>{diagramProjects.map((item) => <option value={item.id} key={item.id}>{item.name}</option>)}</select></label><textarea className="slide-body-input" value={slide.body} onChange={(event) => update({ body: event.target.value })} placeholder="Contenido, notas o instrucciones" aria-label={`Contenido de ${slide.title || `diapositiva ${active + 1}`}`} /><button className="delete-slide" onClick={remove} disabled={slides.length <= 1} aria-label={`Eliminar diapositiva ${slide.title || active + 1}`}><Icon name="trash" size={14} /> Eliminar diapositiva</button></>}</section></div></WorkspaceFrame>;
}

function BoardEditor({ project, allProjects, onOpenProject, onBack, onChange, onToast }: { project: Project; allProjects: Project[]; onOpenProject: (projectId: string) => void; onBack: () => void; onChange: (project: Project) => void; onToast: (message: string) => void }) {
  const columns = project.data?.board ?? [];
  const [cardSearch, setCardSearch] = useState('');
  const [priorityFilter, setPriorityFilter] = useState<'all' | 'none' | 'low' | 'medium' | 'high'>('all');
  const [dueDateFilter, setDueDateFilter] = useState<'all' | 'overdue' | 'today' | 'next-7-days' | 'none'>('all');
  const [activeMobileColumnId, setActiveMobileColumnId] = useState('');
  const [importSourceProjectId, setImportSourceProjectId] = useState('');
  const [selectedImportKeys, setSelectedImportKeys] = useState<string[]>([]);
  const [importTargetColumnId, setImportTargetColumnId] = useState('');
  const sourceProjects = allProjects.filter((item) => item.id !== project.id && collectTaskCandidates(item).length > 0);
  const sourceProject = sourceProjects.find((item) => item.id === importSourceProjectId) ?? sourceProjects[0];
  const sourceCandidates = sourceProject ? collectTaskCandidates(sourceProject) : [];
  const boardCards = columns.flatMap((column) => column.cards);
  const importedSourceKeys = new Set(boardCards.map(boardCardSourceKey).filter((key): key is string => Boolean(key)));
  const newSourceCandidates = filterNewTaskCandidates(sourceCandidates, boardCards);
  const selectedImportCount = newSourceCandidates.filter((candidate) => selectedImportKeys.includes(candidate.key)).length;
  const matchingCardCount = columns.reduce((count, column) => count + filterBoardCards(column.cards, cardSearch, { priority: priorityFilter, dueDate: dueDateFilter }).length, 0);
  const today = new Date();
  const todayKey = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
  const overdueCount = columns.filter((column) => column.id !== 'done').reduce((count, column) => count + column.cards.filter((card) => Boolean(isValidBoardDate(card.dueDate) && card.dueDate < todayKey)).length, 0);
  const activeMobileColumn = columns.find((column) => column.id === activeMobileColumnId) ?? columns[0];
  const preferredImportTarget = columns.find((column) => column.id === importTargetColumnId) ?? columns.find((column) => column.id === activeMobileColumn?.id && (column.wipLimit === undefined || column.cards.length < column.wipLimit)) ?? columns.find((column) => column.wipLimit === undefined || column.cards.length < column.wipLimit) ?? columns[0];
  const importTargetHasRoom = Boolean(preferredImportTarget && (preferredImportTarget.wipLimit === undefined || preferredImportTarget.cards.length + selectedImportCount <= preferredImportTarget.wipLimit));
  const deleteButtonRefs = useRef(new Map<string, HTMLButtonElement>());
  const addButtonRefs = useRef(new Map<string, HTMLButtonElement>());
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const pendingCardFocus = useRef<{ columnId: string; cardId?: string } | null>(null);
  useEffect(() => {
    const pending = pendingCardFocus.current;
    if (!pending) return;
    const frame = window.requestAnimationFrame(() => {
      const cardButton = pending.cardId ? deleteButtonRefs.current.get(pending.cardId) : undefined;
      const addButton = addButtonRefs.current.get(pending.columnId);
      (cardButton && !cardButton.disabled ? cardButton : addButton && !addButton.disabled ? addButton : searchInputRef.current)?.focus();
      pendingCardFocus.current = null;
    });
    return () => window.cancelAnimationFrame(frame);
  }, [columns, cardSearch]);
  const save = (board: BoardColumn[]) => onChange({ ...project, data: { ...project.data, board } });
  const addColumn = () => save([...columns, { id: createLocalId('column'), title: `Etapa ${columns.length + 1}`, cards: [] }]);
  const updateColumn = (id: string, patch: Partial<BoardColumn>) => save(columns.map((column) => column.id === id ? { ...column, ...patch } : column));
  const addCard = (columnId: string) => {
    const column = columns.find((item) => item.id === columnId);
    if (!column) return;
    if (column.wipLimit !== undefined && column.cards.length >= column.wipLimit) { onToast('Límite WIP alcanzado; mueve una tarjeta o aumenta el límite.'); return; }
    const card = { id: createLocalId('card'), title: 'Nueva tarjeta', detail: 'Describe el trabajo' };
    pendingCardFocus.current = { columnId, cardId: card.id };
    save(columns.map((item) => item.id === columnId ? { ...item, cards: [...item.cards, card] } : item));
  };
  const updateCard = (columnId: string, cardId: string, patch: Partial<BoardCard>) => save(columns.map((column) => column.id === columnId ? { ...column, cards: column.cards.map((card) => card.id === cardId ? { ...card, ...patch } : card) } : column));
  const moveCardTo = (cardId: string, targetId: string) => {
    const result = moveBoardCard(columns, cardId, targetId);
    if (result.reason === 'wip-limit') { onToast('La etapa destino alcanzó su límite WIP.'); return; }
    if (result.moved) { pendingCardFocus.current = { columnId: targetId, cardId }; save(result.columns); onToast('Tarjeta movida a la etapa seleccionada.'); }
  };
  const duplicateCard = (columnId: string, card: BoardCard) => {
    const column = columns.find((item) => item.id === columnId);
    if (!column) return;
    if (column.wipLimit !== undefined && column.cards.length >= column.wipLimit) { onToast('Límite WIP alcanzado; no se duplicó la tarjeta.'); return; }
    const copy = { ...card, id: createLocalId('card'), title: `${card.title} · copia` };
    pendingCardFocus.current = { columnId, cardId: copy.id };
    updateColumn(columnId, { cards: [...column.cards, copy] });
  };
  const removeCard = (columnId: string, cardId: string) => {
    const column = columns.find((item) => item.id === columnId);
    if (!column) return;
    const cardIndex = column.cards.findIndex((card) => card.id === cardId);
    const remainingCards = column.cards.filter((card) => card.id !== cardId);
    const visibleCards = filterBoardCards(remainingCards, cardSearch);
    const nextCard = visibleCards[Math.min(Math.max(0, cardIndex), visibleCards.length - 1)];
    pendingCardFocus.current = { columnId, cardId: nextCard?.id };
    updateColumn(columnId, { cards: remainingCards });
  };
  const removeColumn = (columnId: string) => {
    const column = columns.find((item) => item.id === columnId);
    if (!column || columns.length <= 1) return;
    if (column.cards.length) { onToast('Mueve o elimina las tarjetas antes de eliminar la etapa.'); return; }
    save(columns.filter((item) => item.id !== columnId));
  };
  const importSelectedTasks = () => {
    if (!sourceProject || !preferredImportTarget) return;
    const selected = newSourceCandidates.filter((candidate) => selectedImportKeys.includes(candidate.key));
    if (!selected.length) return;
    if (preferredImportTarget.wipLimit !== undefined && preferredImportTarget.cards.length + selected.length > preferredImportTarget.wipLimit) { onToast('La etapa destino no tiene espacio para todas las tareas seleccionadas.'); return; }
    const importedCards: BoardCard[] = selected.map((candidate) => ({
      id: createLocalId('card'),
      title: candidate.title,
      detail: candidate.detail,
      sourceType: candidate.sourceType,
      sourceProjectId: candidate.sourceProjectId,
      sourceRefId: candidate.sourceRefId,
      sourceLabel: candidate.sourceLabel,
    }));
    const targetColumnId = preferredImportTarget.id;
    pendingCardFocus.current = { columnId: targetColumnId, cardId: importedCards[importedCards.length - 1].id };
    save(columns.map((column) => column.id === targetColumnId ? { ...column, cards: [...column.cards, ...importedCards] } : column));
    setActiveMobileColumnId(targetColumnId);
    setSelectedImportKeys([]);
    onToast(`${importedCards.length} tarea${importedCards.length === 1 ? '' : 's'} vinculada${importedCards.length === 1 ? '' : 's'} a «${sourceProject.name}»`);
  };
  return <WorkspaceFrame project={project} onBack={onBack} onExport={(format) => { downloadProject(project, format); onToast('Tablero descargado'); }}>
    <div className="specialized-heading"><div><span className="section-kicker">Tablero de trabajo</span><h1>{project.name}</h1><p>Prioriza tareas, asigna responsables y filtra por fecha o etiqueta.</p><div className="board-summary" role="status"><strong>{columns.reduce((count, column) => count + column.cards.length, 0)} tareas</strong><span>{overdueCount} vencidas sin cerrar</span></div></div><div className="heading-actions"><button className="secondary-button" onClick={addColumn}><Icon name="plus" size={15} /> Añadir etapa</button><button className="secondary-button" onClick={() => addCard(activeMobileColumn?.id ?? columns[0]?.id ?? '')} disabled={!columns.length}><Icon name="plus" size={15} /> Nueva tarjeta</button></div></div>
    <details className="board-source-import"><summary>Pasar resultados del canvas o documentos a tareas</summary><div className="board-source-import-body"><p>Elige los nodos de un canvas o las casillas pendientes <code>- [ ]</code> de un documento. Las tareas guardan un vínculo local para volver al origen; las casillas ya marcadas y los elementos importados no se duplican.</p>{sourceProjects.length === 0 ? <p className="board-import-empty">Aún no hay canvas con elementos ni documentos con casillas pendientes. En un documento, escribe tareas como <code>- [ ] Preparar entrega</code>.</p> : <><div className="board-import-controls"><label>Canvas o documento<select aria-label="Elegir canvas o documento de origen" value={sourceProject?.id ?? ''} onChange={(event) => { setImportSourceProjectId(event.target.value); setSelectedImportKeys([]); }}>{sourceProjects.map((item) => <option value={item.id} key={item.id}>{item.name} · {typeFor(item.type).label}</option>)}</select></label><label>Agregar a etapa<select aria-label="Elegir etapa de destino para las tareas importadas" value={preferredImportTarget?.id ?? ''} onChange={(event) => setImportTargetColumnId(event.target.value)}>{columns.map((column) => { const full = column.wipLimit !== undefined && column.cards.length >= column.wipLimit; return <option key={column.id} value={column.id} disabled={full}>{column.title || 'Etapa sin nombre'}{full ? ' · límite WIP alcanzado' : ''}</option>; })}</select></label></div><div className="board-import-list" role="group" aria-label="Elementos para convertir en tareas">{sourceCandidates.map((candidate) => { const alreadyImported = importedSourceKeys.has(candidate.key); return <label className={`board-import-item ${alreadyImported ? 'is-imported' : ''}`} key={candidate.key}><input type="checkbox" checked={!alreadyImported && selectedImportKeys.includes(candidate.key)} disabled={alreadyImported} onChange={(event) => setSelectedImportKeys((current) => event.target.checked ? [...current, candidate.key] : current.filter((key) => key !== candidate.key))} /><span><strong>{candidate.title}</strong><small>{candidate.sourceLabel}</small>{candidate.detail && <small className="board-import-detail">{candidate.detail}</small>}</span>{alreadyImported && <em>Ya agregada</em>}</label>; })}</div><div className="board-import-actions"><button className="secondary-button" onClick={() => setSelectedImportKeys(newSourceCandidates.map((candidate) => candidate.key))} disabled={!newSourceCandidates.length}>Seleccionar pendientes</button><button className="secondary-button" onClick={() => setSelectedImportKeys([])} disabled={!selectedImportCount}>Limpiar selección</button><span>{selectedImportCount} seleccionada{selectedImportCount === 1 ? '' : 's'}</span><button className="primary-button" onClick={importSelectedTasks} disabled={!selectedImportCount || !importTargetHasRoom}>Agregar como tareas</button></div>{!importTargetHasRoom && selectedImportCount > 0 && <p className="board-import-warning" role="status">La etapa destino no tiene espacio suficiente según su límite WIP; elige otra etapa o aumenta su límite.</p>}</>}</div></details>
    <div className="board-filter-row"><label className="board-search"><Icon name="search" size={15} /><input ref={searchInputRef} type="search" value={cardSearch} onChange={(event) => setCardSearch(event.target.value)} aria-label="Buscar por tarea, detalle, responsable o etiqueta" placeholder="Buscar tarea, responsable o etiqueta…" /></label><label className="board-filter-control">Prioridad<select aria-label="Filtrar por prioridad" value={priorityFilter} onChange={(event) => setPriorityFilter(event.target.value as typeof priorityFilter)}><option value="all">Todas</option><option value="high">Alta</option><option value="medium">Media</option><option value="low">Baja</option><option value="none">Sin prioridad</option></select></label><label className="board-filter-control">Fecha<select aria-label="Filtrar por fecha límite" value={dueDateFilter} onChange={(event) => setDueDateFilter(event.target.value as typeof dueDateFilter)}><option value="all">Cualquier fecha</option><option value="overdue">Vencidas</option><option value="today">Vencen hoy</option><option value="next-7-days">Próximos 7 días</option><option value="none">Sin fecha</option></select></label><span role="status" aria-live="polite">{matchingCardCount} de {columns.reduce((count, column) => count + column.cards.length, 0)} tareas</span></div>
    <label className="board-stage-picker">Etapa visible en móvil<select aria-label="Elegir etapa del tablero" value={activeMobileColumn?.id ?? ''} onChange={(event) => setActiveMobileColumnId(event.target.value)}>{columns.map((column, index) => <option key={column.id} value={column.id}>{index + 1}. {column.title || 'Etapa sin nombre'} · {column.cards.length}</option>)}</select></label>
    <div className="board-workspace" role="region" aria-label="Columnas del tablero" tabIndex={0}>{columns.map((column, columnIndex) => {
      const visibleCards = filterBoardCards(column.cards, cardSearch, { priority: priorityFilter, dueDate: dueDateFilter });
      const exceedsWip = column.wipLimit !== undefined && column.cards.length > column.wipLimit;
      return <section className={`board-column ${exceedsWip ? 'is-over-wip' : ''} ${column.id === activeMobileColumn?.id ? 'is-mobile-active' : ''}`} key={column.id} aria-labelledby={`board-column-title-${columnIndex}`}>
        <h2 id={`board-column-title-${columnIndex}`} className="sr-only">{column.title || `Etapa ${columnIndex + 1}`}</h2>
        <header className="board-column-head"><input aria-label={`Nombre de etapa ${columnIndex + 1}`} value={column.title} onChange={(event) => updateColumn(column.id, { title: event.target.value })} /><span aria-label={`${column.cards.length} tarjetas${column.wipLimit !== undefined ? ` de un límite de ${column.wipLimit}` : ''}`}>{column.cards.length}{column.wipLimit !== undefined ? ` / ${column.wipLimit}` : ''}</span>{exceedsWip && <small className="board-wip-warning" role="status">Excede el límite</small>}<label className="board-wip-label">WIP<input aria-label={`Límite WIP de ${column.title || `etapa ${columnIndex + 1}`}`} type="number" min="1" max="999" value={column.wipLimit ?? ''} placeholder="∞" onChange={(event) => { const value = event.target.value === '' ? undefined : Math.max(1, Number(event.target.value)); if (value !== undefined && value < column.cards.length) { onToast(`El límite WIP no puede ser menor que las ${column.cards.length} tarjetas actuales.`); return; } updateColumn(column.id, { wipLimit: value }); }} /></label><div className="board-column-actions"><button onClick={() => save(reorderBoardColumn(columns, columnIndex, -1))} disabled={columnIndex === 0} aria-label={`Mover ${column.title || `etapa ${columnIndex + 1}`} a la izquierda`}>←</button><button onClick={() => save(reorderBoardColumn(columns, columnIndex, 1))} disabled={columnIndex === columns.length - 1} aria-label={`Mover ${column.title || `etapa ${columnIndex + 1}`} a la derecha`}>→</button><button className="danger-action" onClick={() => removeColumn(column.id)} disabled={columns.length <= 1 || Boolean(column.cards.length)} aria-label={`Eliminar etapa ${column.title || columnIndex + 1}`} title={column.cards.length ? 'Vacía la etapa antes de eliminarla' : 'Eliminar etapa'}><Icon name="trash" size={13} /></button></div></header>
        {visibleCards.map((card, cardIndex) => {
          const isOverdue = column.id !== 'done' && Boolean(isValidBoardDate(card.dueDate) && card.dueDate < todayKey);
          const dueToday = column.id !== 'done' && card.dueDate === todayKey;
          const sourceProject = allProjects.find((item) => item.id === card.sourceProjectId);
          return <article className={`board-card ${card.priority ? `priority-${card.priority}` : ''}`} key={card.id}>
            <input aria-label={`Título de tarjeta ${card.title || cardIndex + 1} en ${column.title}`} value={card.title} onChange={(event) => updateCard(column.id, card.id, { title: event.target.value })} />
            <textarea aria-label={`Detalle de tarjeta ${card.title || cardIndex + 1} en ${column.title}`} value={card.detail} onChange={(event) => updateCard(column.id, card.id, { detail: event.target.value })} rows={2} />
            <div className="board-card-fields">
              <label className="board-card-field">Prioridad<select aria-label={`Prioridad de ${card.title || `tarjeta ${cardIndex + 1}`}`} value={card.priority ?? ''} onChange={(event) => updateCard(column.id, card.id, { priority: (event.target.value || undefined) as BoardCard['priority'] })}><option value="">Sin prioridad</option><option value="low">Baja</option><option value="medium">Media</option><option value="high">Alta</option></select></label>
              <label className="board-card-field">Fecha límite<input aria-label={`Fecha límite de ${card.title || `tarjeta ${cardIndex + 1}`}`} type="date" value={card.dueDate ?? ''} onChange={(event) => updateCard(column.id, card.id, { dueDate: event.target.value || undefined })} /></label>
              {isOverdue && <span className="board-card-date-warning" role="status">Vencida</span>}{dueToday && <span className="board-card-date-today">Vence hoy</span>}
              <label className="board-card-field">Responsable<input aria-label={`Responsable de ${card.title || `tarjeta ${cardIndex + 1}`}`} value={card.assignee ?? ''} onChange={(event) => updateCard(column.id, card.id, { assignee: event.target.value || undefined })} placeholder="Sin asignar" /></label>
              <label className="board-card-field">Etiquetas<input aria-label={`Etiquetas de ${card.title || `tarjeta ${cardIndex + 1}`} `} value={(card.labels ?? []).join(', ')} onChange={(event) => updateCard(column.id, card.id, { labels: event.target.value.split(',').map((label) => label.trim()).filter(Boolean) })} placeholder="cliente, diseño…" /></label>
            </div>
            {card.sourceLabel && <div className="board-card-source"><span>{card.sourceLabel}</span>{sourceProject ? <button type="button" onClick={() => onOpenProject(sourceProject.id)}>Abrir origen</button> : <small>Proyecto de origen no disponible</small>}</div>}
            <label className="board-move-label">Mover a<select aria-label={`Mover ${card.title || `tarjeta ${cardIndex + 1}`} a etapa`} value={column.id} onChange={(event) => moveCardTo(card.id, event.target.value)}>{columns.map((target) => { const full = target.id !== column.id && target.wipLimit !== undefined && target.cards.length >= target.wipLimit; return <option key={target.id} value={target.id} disabled={full}>{target.title || 'Etapa sin nombre'}{full ? ' (límite WIP alcanzado)' : ''}</option>; })}</select></label>
            <div className="card-actions"><button onClick={() => duplicateCard(column.id, card)} title="Duplicar tarjeta" aria-label={`Duplicar tarjeta ${card.title || cardIndex + 1}`}><Icon name="copy" size={13} /> Duplicar</button><button ref={(element) => { if (element) deleteButtonRefs.current.set(card.id, element); else deleteButtonRefs.current.delete(card.id); }} className="danger-action" onClick={() => removeCard(column.id, card.id)} title="Eliminar tarjeta" aria-label={`Eliminar tarjeta ${card.title || cardIndex + 1}`}><Icon name="trash" size={13} /> Eliminar</button></div>
          </article>;
        })}
        {cardSearch.trim() && visibleCards.length === 0 && <p className="board-column-empty">Sin coincidencias en esta etapa.</p>}
        <button ref={(element) => { if (element) addButtonRefs.current.set(column.id, element); else addButtonRefs.current.delete(column.id); }} className="add-card" onClick={() => addCard(column.id)} disabled={column.wipLimit !== undefined && column.cards.length >= column.wipLimit}><Icon name="plus" size={14} /> Añadir tarjeta</button>
      </section>;
    })}</div>
  </WorkspaceFrame>;
}

function TimelineEditor({ project, onBack, onChange, onToast }: { project: Project; onBack: () => void; onChange: (project: Project) => void; onToast: (message: string) => void }) {
  const items = project.data?.timeline ?? [];
  const titleInputRefs = useRef<Record<string, HTMLInputElement | null>>({});
  const focusPhaseId = useRef('');
  useEffect(() => {
    const normalized = normalizeTimelineDependencies(items);
    if (JSON.stringify(normalized) !== JSON.stringify(items)) onChange({ ...project, data: { ...project.data, timeline: normalized } });
  }, [project.id]);
  useEffect(() => {
    const phaseId = focusPhaseId.current;
    if (!phaseId) return;
    const frame = window.requestAnimationFrame(() => { titleInputRefs.current[phaseId]?.focus(); focusPhaseId.current = ''; });
    return () => window.cancelAnimationFrame(frame);
  }, [items]);
  const update = (id: string, patch: Partial<TimelineItem>) => onChange({ ...project, data: { ...project.data, timeline: items.map((item) => item.id === id ? { ...item, ...patch } : item) } });
  const add = () => { const next = { id: createLocalId('phase'), title: 'Nueva fase', date: '', duration: '', detail: 'Define el resultado de esta fase.', dependsOn: [] as string[] }; focusPhaseId.current = next.id; onChange({ ...project, data: { ...project.data, timeline: [...items, next] } }); onToast('Fase añadida'); };
  const duplicate = (item: TimelineItem) => { const copy = { ...item, id: createLocalId('phase'), title: `${item.title} · copia`, dependsOn: [] }; focusPhaseId.current = copy.id; onChange({ ...project, data: { ...project.data, timeline: [...items, copy] } }); onToast('Fase duplicada sin copiar dependencias'); };
  const move = (index: number, direction: -1 | 1) => { const target = index + direction; if (target < 0 || target >= items.length) return; const next = [...items]; [next[index], next[target]] = [next[target], next[index]]; onChange({ ...project, data: { ...project.data, timeline: next } }); };
  const togglePhaseDependency = (id: string, targetId: string) => { const next = toggleDependency(items, id, targetId); if (next === items) { onToast('Esa dependencia crearía un ciclo; no se aplicó.'); return; } onChange({ ...project, data: { ...project.data, timeline: next } }); };
  const remove = (id: string) => { if (items.length <= 1) return; const index = items.findIndex((item) => item.id === id); const next = items.filter((item) => item.id !== id).map((item) => ({ ...item, dependsOn: item.dependsOn?.filter((dependencyId) => dependencyId !== id) })); focusPhaseId.current = next[Math.max(0, index - 1)]?.id ?? ''; onChange({ ...project, data: { ...project.data, timeline: next } }); onToast('Fase eliminada y dependencias entrantes limpiadas'); };
  return <WorkspaceFrame project={project} onBack={onBack} onExport={(format) => { downloadProject(project, format); onToast('Cronograma descargado'); }}>
    <div className="specialized-heading"><div><span className="section-kicker">Cronograma</span><h1>{project.name}</h1><p>Planifica fechas, duración, dependencias y entregables.</p></div><button className="secondary-button" onClick={add}><Icon name="plus" size={15} /> Añadir fase</button></div>
    <section className="timeline-workspace" aria-label="Fases del cronograma">{items.map((item, index) => { const phaseName = item.title || `Fase ${index + 1} sin título`; return <article className="timeline-item" key={item.id} aria-labelledby={`timeline-phase-title-${index}`}><span className="timeline-index" aria-hidden="true">{index + 1}</span><div><h2 id={`timeline-phase-title-${index}`} className="sr-only">Fase {index + 1}: {phaseName}</h2><input className="timeline-date" aria-label={`Fecha de ${phaseName}`} value={item.date} placeholder="Fecha o AAAA-MM-DD" onChange={(event) => update(item.id, { date: event.target.value })} /><input ref={(element) => { titleInputRefs.current[item.id] = element; }} className="timeline-title" aria-label={`Nombre de ${phaseName}`} value={item.title} onChange={(event) => update(item.id, { title: event.target.value })} /><label className="timeline-duration">Duración<input aria-label={`Duración de ${phaseName}`} value={item.duration ?? ''} placeholder="p. ej. 2 semanas" onChange={(event) => update(item.id, { duration: event.target.value })} /></label><textarea aria-label={`Entregable de ${phaseName}`} value={item.detail} placeholder="Define el resultado de esta fase" onChange={(event) => update(item.id, { detail: event.target.value })} rows={2} /><fieldset className="timeline-dependencies"><legend>Depende de</legend>{items.filter((candidate) => candidate.id !== item.id).map((candidate, candidateIndex) => { const candidateName = candidate.title || `Fase ${candidateIndex + 1} sin título`; return <label key={candidate.id}><input type="checkbox" checked={item.dependsOn?.includes(candidate.id) ?? false} aria-label={`${phaseName} depende de ${candidateName}`} onChange={() => togglePhaseDependency(item.id, candidate.id)} />{candidateName}</label>; })}</fieldset><div className="timeline-actions"><button onClick={() => move(index, -1)} disabled={index === 0} title="Subir fase" aria-label={`Subir ${phaseName}`}><Icon name="back" size={14} /> Subir</button><button onClick={() => move(index, 1)} disabled={index === items.length - 1} title="Bajar fase" aria-label={`Bajar ${phaseName}`}><Icon name="arrow" size={14} /> Bajar</button><button onClick={() => duplicate(item)} title="Duplicar fase" aria-label={`Duplicar ${phaseName}`}><Icon name="copy" size={14} /> Duplicar</button><button className="delete-slide" onClick={() => remove(item.id)} disabled={items.length <= 1} aria-label={`Eliminar ${phaseName}`}><Icon name="trash" size={14} /> Eliminar</button></div></div></article>; })}</section>
  </WorkspaceFrame>;
}


type EditorProps = { project: Project; allProjects: Project[]; onBack: () => void; onOpenAssistant: () => void; onOpenProject: (projectId: string) => void; onChange: (project: Project) => void; onToast: (message: string) => void; onTemplatesChange: (templates: LocalTemplate[]) => void; onCreateDerived: (source: Project, targetType: 'document' | 'presentation') => void };
type WorkspaceEditorProps = EditorProps & { saveStatus: WorkspaceSaveStatus; saveError: string; storageMode: 'cargando' | 'indexeddb' | 'localStorage'; onRetrySave: () => void };

function Editor({ project, allProjects, onBack, onOpenAssistant, onOpenProject, onChange, onToast, onTemplatesChange, onCreateDerived, saveStatus, saveError, storageMode, onRetrySave }: WorkspaceEditorProps) {
  const [activeTool, setActiveTool] = useState<WorkspaceToolId | null>(null);
  const [, refreshHistory] = useState(0);
  const historyRef = useRef<{ projectId: string; past: Project[]; future: Project[]; present: Project; lastAt: number; lastKey: string }>({ projectId: project.id, past: [], future: [], present: structuredClone(project), lastAt: 0, lastKey: '' });
  if (historyRef.current.projectId !== project.id) historyRef.current = { projectId: project.id, past: [], future: [], present: structuredClone(project), lastAt: 0, lastKey: '' };
  else if (project.updated > historyRef.current.present.updated) historyRef.current.present = structuredClone(project);
  useEffect(() => { setActiveTool(null); }, [project.id]);

  const commitChange = (next: Project) => {
    const stack = historyRef.current;
    const previous = stack.present;
    const comparable = (value: Project) => { const { updated: _updated, history: _history, ...content } = value; return JSON.stringify(content); };
    if (comparable(previous) !== comparable(next)) {
      const now = Date.now();
      const key = JSON.stringify(collectProjectDiff(previous, next).map(({ entity, id, field }) => [entity, id, field]));
      if (!(stack.lastKey === key && now - stack.lastAt <= 700)) stack.past.push(structuredClone(previous));
      if (stack.past.length > 80) stack.past.shift();
      stack.future = [];
      stack.present = structuredClone(next);
      stack.lastAt = now;
      stack.lastKey = key;
      refreshHistory((value) => value + 1);
    }
    onChange(next);
  };
  const undo = () => {
    const stack = historyRef.current;
    const previous = stack.past.pop();
    if (!previous) return;
    stack.future.push(structuredClone(stack.present));
    stack.present = structuredClone(previous);
    stack.lastAt = 0;
    stack.lastKey = '';
    refreshHistory((value) => value + 1);
    onChange(previous);
    onToast('Cambio deshecho');
  };
  const redo = () => {
    const stack = historyRef.current;
    const next = stack.future.pop();
    if (!next) return;
    stack.past.push(structuredClone(stack.present));
    stack.present = structuredClone(next);
    stack.lastAt = 0;
    stack.lastKey = '';
    refreshHistory((value) => value + 1);
    onChange(next);
    onToast('Cambio rehecho');
  };
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target?.matches('input, textarea, select, [contenteditable="true"]') || !(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== 'z') return;
      event.preventDefault();
      if (event.shiftKey) redo(); else undo();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  });

  const editor = project.type === 'document'
    ? <DocumentEditor project={project} onBack={onBack} onChange={commitChange} onToast={onToast} onCreateDerived={onCreateDerived} />
    : project.type === 'presentation'
      ? <PresentationEditor project={project} allProjects={allProjects} onBack={onBack} onChange={commitChange} onToast={onToast} />
      : project.type === 'board'
        ? <BoardEditor project={project} allProjects={allProjects} onOpenProject={onOpenProject} onBack={onBack} onChange={commitChange} onToast={onToast} />
        : project.type === 'timeline'
          ? <TimelineEditor project={project} onBack={onBack} onChange={commitChange} onToast={onToast} />
          : project.type === 'matrix' || project.type === 'cycle' || project.type === 'venn'
            ? <SemanticDiagramEditor project={project} onBack={onBack} onChange={commitChange} onToast={onToast} exportMenu={<ExportMenu project={project} onExport={(format) => { downloadProject(project, format); onToast('Proyecto descargado'); }} />} />
            : <CanvasEditor project={project} allProjects={allProjects} onBack={onBack} onChange={commitChange} onToast={onToast} onTemplatesChange={onTemplatesChange} onCreateDerived={onCreateDerived} />;
  return <WorkspaceSaveProvider value={{ status: saveStatus, storageMode, error: saveError, onRetry: onRetrySave }}><div className="workspace-editor-root" data-workspace-accent={project.data?.workspaceAccent ?? 'default'}>{editor}<WorkspaceToolDock activeTool={activeTool} onSelect={setActiveTool} project={project} onChange={commitChange} onToast={onToast} onOpenAssistant={onOpenAssistant} history={{ canUndo: historyRef.current.past.length > 0, canRedo: historyRef.current.future.length > 0, undo, redo }} /></div></WorkspaceSaveProvider>;
}

function CanvasEditor({ project, allProjects, onBack, onChange, onToast, onTemplatesChange, onCreateDerived }: Omit<EditorProps, 'onOpenAssistant' | 'onOpenProject'>) {
  const [selectedNodeId, setSelectedNodeId] = useState('');
  const [selectedNodeIds, setSelectedNodeIds] = useState<string[]>([]);
  const [selectedEdgeId, setSelectedEdgeId] = useState('');
  const [edgeDropNodeId, setEdgeDropNodeId] = useState('');
  const [edgePointerPosition, setEdgePointerPosition] = useState<{ edgeId: string; endpoint: 'from' | 'to'; x: number; y: number } | null>(null);
  const [multiSelectMode, setMultiSelectMode] = useState(false);
  const [marqueeMode, setMarqueeMode] = useState(false);
  const [marqueeRect, setMarqueeRect] = useState<CanvasRect | null>(null);
  const [connectMode, setConnectMode] = useState(false);
  const [connectSourceId, setConnectSourceId] = useState('');
  const [inspectorOpen, setInspectorOpen] = useState(false);
  const [outlineOpen, setOutlineOpen] = useState(false);
  const [canvasWindowIndex, setCanvasWindowIndex] = useState(0);
  const [zoom, setZoom] = useState(100);
  const [gridVisible, setGridVisible] = useState(true);
  const [snapToGrid, setSnapToGrid] = useState(true);
  const [extracting, setExtracting] = useState(false);
  const [aiMode, setAiMode] = useState<LocalAnalysisMode>('rules');
  const [analysis, setAnalysis] = useState<LocalAnalysisResult | null>(null);
  const [analysisError, setAnalysisError] = useState('');
  const [analysisProgress, setAnalysisProgress] = useState<LocalAnalysisProgress | null>(null);
  const [edgeTargetId, setEdgeTargetId] = useState('');
  const [edgeLabel, setEdgeLabel] = useState('');
  const [edgeDirection, setEdgeDirection] = useState<EdgeDirection>('forward');
  const [edgeFromPort, setEdgeFromPort] = useState<EdgePort>('auto');
  const [edgeToPort, setEdgeToPort] = useState<EdgePort>('auto');
  const [savedTemplates, setSavedTemplates] = useState<LocalTemplate[]>(() => readLocalTemplates(localStorage));
  useEffect(() => { setCanvasWindowIndex(0); }, [project.id]);
  useLayoutEffect(() => {
    if (!window.matchMedia('(max-width: 720px)').matches) return;
    const viewport = document.querySelector<HTMLElement>('.diagram-canvas');
    const root = viewport?.querySelector<HTMLElement>('.diagram-node');
    if (!viewport || !root) return;
    const frame = window.requestAnimationFrame(() => {
      const width = viewport.scrollWidth || 760;
      const rootX = (Number.parseFloat(root.style.left) / 100) * width;
      viewport.scrollLeft = Math.max(0, rootX - viewport.clientWidth / 2);
    });
    return () => window.cancelAnimationFrame(frame);
  }, [project.id]);
  const changeProject = (next: Project, _coalesceKey?: string) => onChange(next);
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target?.matches('input, textarea, select, [contenteditable="true"]')) return;
      if (event.key === 'Escape' && (marqueeStartRef.current || marqueeMode)) { event.preventDefault(); marqueeStartRef.current = null; setMarqueeRect(null); setMarqueeMode(false); onToast('Selección por área cancelada'); return; }
      if (event.key === 'Escape' && reconnectingEndpointRef.current) { event.preventDefault(); reconnectingEndpointRef.current = null; setEdgeDropNodeId(''); setEdgePointerPosition(null); onToast('Reconexión cancelada; el conector no cambió'); return; }
      if (event.key === 'Escape' && connectMode) { event.preventDefault(); setConnectMode(false); setConnectSourceId(''); onToast('Modo Conectar cancelado'); return; }
      if (event.key === 'Escape' && selectedEdgeId) { event.preventDefault(); setSelectedEdgeId(''); onToast('Conector deseleccionado'); return; }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  });
  const draggingNodeRef = useRef<string | null>(null);
  const draggingGroupRef = useRef<{ ids: string[]; startX: number; startY: number; width: number; height: number; origins: Map<string, { x: number; y: number }> } | null>(null);
  const reconnectingEndpointRef = useRef<{ edgeId: string; endpoint: 'from' | 'to' } | null>(null);
  const pointerPointsRef = useRef(new Map<number, { x: number; y: number }>());
  const pinchStartRef = useRef<{ distance: number; zoom: number } | null>(null);
  const lastPinchAtRef = useRef(0);
  const marqueeStartRef = useRef<{ point: { x: number; y: number }; mode: CanvasSelectionMode; selection: string[] } | null>(null);
  const lastMarqueeAtRef = useRef(0);
  const type = typeFor(project.type);
  const selectedNode = project.nodes.find((node) => node.id === selectedNodeId);
  const selectedEdge = project.edges.find((edge) => edge.id === selectedEdgeId);
  const selectedEdgeFrom = selectedEdge ? project.nodes.find((node) => node.id === selectedEdge.from) : undefined;
  const selectedEdgeTo = selectedEdge ? project.nodes.find((node) => node.id === selectedEdge.to) : undefined;
  const selectCanvasNode = (nodeId: string, additive = false) => {
    const next = additive
      ? selectedNodeIds.includes(nodeId) ? selectedNodeIds.filter((id) => id !== nodeId) : [...selectedNodeIds, nodeId]
      : [nodeId];
    setSelectedNodeIds(next);
    setSelectedNodeId(next.includes(nodeId) ? nodeId : next[next.length - 1] ?? '');
    setSelectedEdgeId('');
    return next;
  };

  const updateNode = (patch: Partial<DiagramNode>) => {
    if (!selectedNode) return;
    changeProject({ ...project, nodes: project.nodes.map((node) => node.id === selectedNode.id ? { ...node, ...patch } : node) });
  };

  const connectNodes = (fromId: string, toId: string) => {
    if (fromId === toId) { onToast('Elige dos elementos distintos'); return false; }
    const source = project.nodes.find((node) => node.id === fromId);
    const target = project.nodes.find((node) => node.id === toId);
    if (!source || !target) { onToast('No se encontró el origen o el destino'); return false; }
    if (project.edges.some((edge) => edge.from === fromId && edge.to === toId)) { onToast('Ya existe un conector en esa dirección'); return false; }
    const edge = createConnectorEdge({ id: createLocalId('edge'), from: fromId, to: toId, direction: edgeDirection, fromPort: edgeFromPort, toPort: edgeToPort, label: edgeLabel });
    const edges = [...project.edges, edge];
    changeProject({ ...project, edges, pages: project.pages.map((page) => ({ ...page, edgeIds: [...new Set([...page.edgeIds, edge.id])] })) });
    onToast(`Conector creado: ${source.label} → ${target.label}`);
    return true;
  };

  const handleCanvasNodeClick = (nodeId: string) => {
    if (!connectMode) return;
    setSelectedNodeId(nodeId);
    if (!connectSourceId) { setConnectSourceId(nodeId); const source = project.nodes.find((node) => node.id === nodeId); onToast(`Origen «${source?.label ?? 'elemento'}» listo; ahora selecciona el destino`); return; }
    if (connectSourceId === nodeId) { setConnectSourceId(''); onToast('Origen cancelado; selecciona un nuevo elemento'); return; }
    if (connectNodes(connectSourceId, nodeId)) setConnectSourceId('');
  };

  const createManualEdge = () => {
    if (!selectedNode || !edgeTargetId) return;
    if (connectNodes(selectedNode.id, edgeTargetId)) setEdgeLabel('');
  };

  const addConnectedNode = () => {
    if (!selectedNode) return;
    const next = appendConnectedNode(project, selectedNode.id, createLocalId('node'), edgeDirection, edgeLabel.trim() || 'relacionado con');
    changeProject(next);
    setSelectedNodeId(next.nodes[next.nodes.length - 1].id); setSelectedNodeIds([next.nodes[next.nodes.length - 1].id]); setSelectedEdgeId('');
    setInspectorOpen(true);
    onToast(`Elemento conectado a «${selectedNode.label}»`);
  };

  const connectToExistingNode = () => {
    if (!selectedNode) return;
    setConnectMode(true);
    setMultiSelectMode(false);
    setConnectSourceId(selectedNode.id);
    setInspectorOpen(false);
    onToast(`Elige un destino para «${selectedNode.label}»; Esc cancela`);
  };

  const updateEdge = (edgeId: string, patch: Partial<GlyphindEdge>) => {
    const current = project.edges.find((edge) => edge.id === edgeId);
    if (!current) return;
    let edges = project.edges;
    const validNodeIds = new Set(project.nodes.map((node) => node.id));
    try {
      if (patch.from && patch.from !== current.from) edges = reconnectConnector(edges, edgeId, 'from', patch.from, validNodeIds);
      if (patch.to && patch.to !== current.to) edges = reconnectConnector(edges, edgeId, 'to', patch.to, validNodeIds);
    } catch (error) { onToast(error instanceof Error ? error.message : 'No se pudo reconectar el conector'); return; }
    edges = edges.map((edge) => edge.id === edgeId ? { ...edge, ...patch, from: patch.from ?? current.from, to: patch.to ?? current.to } : edge);
    changeProject({ ...project, edges });
  };

  const startEdgeReconnection = (event: React.PointerEvent<HTMLButtonElement>, edgeId: string, endpoint: 'from' | 'to') => {
    event.stopPropagation();
    reconnectingEndpointRef.current = { edgeId, endpoint };
    const edge = project.edges.find((item) => item.id === edgeId);
    const node = edge ? project.nodes.find((item) => item.id === (endpoint === 'from' ? edge.from : edge.to)) : undefined;
    setEdgePointerPosition(node ? { edgeId, endpoint, x: node.x + (endpoint === 'from' ? 3 : -3), y: node.y } : null);
    event.currentTarget.setPointerCapture(event.pointerId);
    onToast(`Arrastra el extremo ${endpoint === 'from' ? 'de origen' : 'de destino'} hasta otro elemento; Esc cancela`);
  };

  const finishEdgeReconnection = (event: React.PointerEvent<HTMLElement>) => {
    const reconnecting = reconnectingEndpointRef.current;
    if (!reconnecting) return;
    reconnectingEndpointRef.current = null;
    setEdgeDropNodeId('');
    setEdgePointerPosition(null);
    const target = document.elementFromPoint(event.clientX, event.clientY)?.closest<HTMLElement>('[data-node-id]')?.dataset.nodeId;
    if (!target) { onToast('Suelta el extremo sobre un elemento; el conector no cambió'); return; }
    updateEdge(reconnecting.edgeId, { [reconnecting.endpoint]: target });
  };

  const removeEdge = (edgeId: string) => {
    const edges = project.edges.filter((edge) => edge.id !== edgeId);
    changeProject({ ...project, edges, pages: project.pages.map((page) => ({ ...page, edgeIds: page.edgeIds.filter((id) => id !== edgeId) })) });
    onToast('Conector eliminado');
  };

  const addNode = () => {
    const node: DiagramNode = { id: `node-${Date.now()}`, label: 'Nuevo elemento', detail: 'Añade una descripción', x: 38, y: 68, tone: 'orange' };
    const previous = project.nodes[project.nodes.length - 1];
    const nextEdges = previous ? [...project.edges, { id: `edge-${previous.id}-${node.id}`, from: previous.id, to: node.id, direction: 'forward' as const, relation: 'siguiente', confidence: 1 }] : project.edges;
    changeProject({ ...project, nodes: [...project.nodes, node], edges: nextEdges, pages: project.pages.map((page) => ({ ...page, nodeIds: [...page.nodeIds, node.id], edgeIds: nextEdges.map((edge) => edge.id) })) });
    setSelectedNodeId(node.id); setSelectedNodeIds([node.id]); setSelectedEdgeId('');
    onToast('Elemento añadido al lienzo');
  };

  const duplicateNode = () => {
    if (!selectedNode) return;
    const node: DiagramNode = { ...selectedNode, id: `node-${Date.now()}`, label: `${selectedNode.label} · copia`, x: Math.min(88, selectedNode.x + 8), y: Math.min(84, selectedNode.y + 8) };
    changeProject({ ...project, nodes: [...project.nodes, node], pages: project.pages.map((page) => ({ ...page, nodeIds: [...page.nodeIds, node.id] })) });
    setSelectedNodeId(node.id); setSelectedNodeIds([node.id]); setSelectedEdgeId('');
    onToast('Elemento duplicado');
  };

  const deleteNode = () => {
    if (!selectedNode || project.nodes.length <= 1) return;
    const remaining = project.nodes.filter((node) => node.id !== selectedNode.id);
    const nextEdges = project.edges.filter((edge) => edge.from !== selectedNode.id && edge.to !== selectedNode.id);
    changeProject({ ...project, nodes: remaining, edges: nextEdges, pages: project.pages.map((page) => ({ ...page, nodeIds: page.nodeIds.filter((id) => id !== selectedNode.id), edgeIds: page.edgeIds.filter((id) => nextEdges.some((edge) => edge.id === id)) })) });
    setSelectedNodeId(remaining[0].id); setSelectedNodeIds([remaining[0].id]); setSelectedEdgeId('');
    onToast('Elemento eliminado');
  };

  const setSelectedShape = (shape: NodeShape) => {
    if (!selectedNode) { onToast('Selecciona un elemento para cambiar su forma'); return; }
    updateNode({ shape });
    onToast(shape === 'pill' ? 'Forma pastilla aplicada' : 'Forma cuadro aplicada');
  };

  const fitCanvas = () => {
    if (['mindmap', 'concept', 'team', 'community'].includes(project.type)) {
      const branches = Math.max(1, project.nodes.length - 1);
      const nextNodes = project.nodes.map((node, index) => {
        if (index === 0) return { ...node, x: 50, y: 50 };
        const angle = -Math.PI / 2 + ((index - 1) / branches) * Math.PI * 2;
        return { ...node, x: 50 + Math.cos(angle) * 34, y: 50 + Math.sin(angle) * 32 };
      });
      changeProject({ ...project, nodes: nextNodes });
      setZoom(100);
      onToast('Mapa organizado alrededor de su nodo central');
      return;
    }
    const columns = Math.min(4, Math.max(2, Math.ceil(Math.sqrt(project.nodes.length))));
    const rows = Math.ceil(project.nodes.length / columns);
    const nextNodes = project.nodes.map((node, index) => ({
      ...node,
      x: 12 + (index % columns) * (76 / Math.max(1, columns - 1)),
      y: 18 + Math.floor(index / columns) * (64 / Math.max(1, rows - 1)),
    }));
    changeProject({ ...project, nodes: nextNodes });
    setZoom(100);
    onToast('Lienzo ajustado al flujo');
  };

  const alignSelection = (axis: CanvasLayoutAxis, strategy: CanvasAlignmentStrategy) => {
    if (selectedNodeIds.length < 2) return;
    const nodes = alignSelectedNodes(project.nodes, selectedNodeIds, axis, strategy);
    changeProject({ ...project, nodes });
    onToast(`Alineados ${selectedNodeIds.length} centros; los conectores se recalcularon automáticamente`);
  };

  const distributeSelection = (axis: CanvasLayoutAxis) => {
    if (selectedNodeIds.length < 3) return;
    const nodes = distributeSelectedNodes(project.nodes, selectedNodeIds, axis);
    changeProject({ ...project, nodes });
    onToast(`Distribuidos ${selectedNodeIds.length} elementos; los conectores se recalcularon automáticamente`);
  };

  const updateZoom = (delta: number) => {
    const nextZoom = Math.max(50, Math.min(175, zoom + delta));
    setZoom(nextZoom);
  };

  const resetZoom = () => { setZoom(100); onToast('Zoom restablecido al 100%'); };

  const distanceBetweenPointers = () => {
    const points = [...pointerPointsRef.current.values()];
    if (points.length < 2) return 0;
    return Math.hypot(points[0].x - points[1].x, points[0].y - points[1].y);
  };
  const canvasPointFromPointer = (event: React.PointerEvent<HTMLElement>) => {
    const canvas = event.currentTarget.closest<HTMLElement>('.diagram-canvas');
    const layer = canvas?.querySelector<HTMLElement>('.canvas-zoom-layer');
    const rect = layer?.getBoundingClientRect();
    if (!rect || rect.width <= 0 || rect.height <= 0) return null;
    return {
      x: Math.max(0, Math.min(100, ((event.clientX - rect.left) / rect.width) * 100)),
      y: Math.max(0, Math.min(100, ((event.clientY - rect.top) / rect.height) * 100)),
    };
  };
  const handleCanvasPointerDown = (event: React.PointerEvent<HTMLElement>) => {
    pointerPointsRef.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (pointerPointsRef.current.size >= 2) {
      draggingNodeRef.current = null;
      draggingGroupRef.current = null;
      const distance = distanceBetweenPointers();
      if (distance > 0) pinchStartRef.current = { distance, zoom };
      event.preventDefault();
      return;
    }
    const target = event.target instanceof Element ? event.target : null;
    const interactive = target?.closest('.diagram-node, .connector-hit-target, .canvas-edge-handle');
    const canvasSurface = target === event.currentTarget || Boolean(target?.closest('.canvas-zoom-layer'));
    if (marqueeMode && event.button === 0 && canvasSurface && !interactive) {
      const point = canvasPointFromPointer(event);
      if (!point) return;
      const mode: CanvasSelectionMode = event.shiftKey ? 'add' : event.ctrlKey || event.metaKey ? 'toggle' : 'replace';
      marqueeStartRef.current = { point, mode, selection: [...selectedNodeIds] };
      setMarqueeRect({ minX: point.x, minY: point.y, maxX: point.x, maxY: point.y });
      event.currentTarget.setPointerCapture(event.pointerId);
      event.preventDefault();
    }
  };
  const handleCanvasPointerMove = (event: React.PointerEvent<HTMLElement>) => {
    if (reconnectingEndpointRef.current) {
      const candidate = document.elementFromPoint(event.clientX, event.clientY)?.closest<HTMLElement>('[data-node-id]')?.dataset.nodeId ?? '';
      setEdgeDropNodeId(candidate);
      const point = canvasPointFromPointer(event);
      if (point) setEdgePointerPosition({ ...reconnectingEndpointRef.current, ...point });
    }
    if (!pointerPointsRef.current.has(event.pointerId)) return;
    pointerPointsRef.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    const marqueeStart = marqueeStartRef.current;
    if (marqueeStart) {
      const point = canvasPointFromPointer(event);
      if (point) setMarqueeRect(normalizeCanvasRect(marqueeStart.point, point));
      event.preventDefault();
      return;
    }
    if (pointerPointsRef.current.size < 2 || !pinchStartRef.current) return;
    const distance = distanceBetweenPointers();
    if (!distance) return;
    const nextZoom = Math.max(50, Math.min(175, pinchStartRef.current.zoom * (distance / pinchStartRef.current.distance)));
    setZoom(Math.round(nextZoom));
    draggingNodeRef.current = null;
    draggingGroupRef.current = null;
    event.preventDefault();
  };
  const finishMarqueeSelection = (event: React.PointerEvent<HTMLElement>) => {
    const start = marqueeStartRef.current;
    if (!start) return;
    const end = canvasPointFromPointer(event);
    marqueeStartRef.current = null;
    setMarqueeRect(null);
    lastMarqueeAtRef.current = Date.now();
    if (!end) return;
    const next = selectNodesInRectangle(activeCanvasNodes, start.point, end, start.selection, start.mode);
    setSelectedNodeIds(next);
    setSelectedNodeId(next[next.length - 1] ?? '');
    setSelectedEdgeId('');
    event.preventDefault();
    onToast(`${next.length} elementos seleccionados por área`);
  };
  const handleCanvasPointerEnd = (event: React.PointerEvent<HTMLElement>) => {
    pointerPointsRef.current.delete(event.pointerId);
    if (pinchStartRef.current && pointerPointsRef.current.size < 2) {
      pinchStartRef.current = null;
      lastPinchAtRef.current = Date.now();
    }
  };
  const handleWheelZoom = (event: React.WheelEvent<HTMLElement>) => {
    event.preventDefault();
    const magnitude = Math.max(1, Math.min(16, Math.abs(event.deltaY) * 0.08));
    setZoom((current) => Math.max(50, Math.min(175, current + (event.deltaY < 0 ? magnitude : -magnitude))));
  };

  const moveNode = (event: React.PointerEvent<HTMLElement>) => {
    const group = draggingGroupRef.current;
    const id = draggingNodeRef.current;
    if ((!group && !id) || pointerPointsRef.current.size >= 2 || pinchStartRef.current || reconnectingEndpointRef.current) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const layer = event.currentTarget.querySelector<HTMLElement>('.canvas-zoom-layer');
    const stepX = layer && layer.clientWidth > 0 ? 18 / layer.clientWidth * 100 : 2.5;
    const stepY = layer && layer.clientHeight > 0 ? 18 / layer.clientHeight * 100 : 2.5;
    const shouldSnap = snapToGrid && !event.altKey;
    if (group) {
      const zoomScale = Math.max(0.5, zoom / 100);
      const xValues = [...group.origins.values()].map((point) => point.x);
      const yValues = [...group.origins.values()].map((point) => point.y);
      const rawX = ((event.clientX - group.startX) / rect.width) * 100 / zoomScale;
      const rawY = ((event.clientY - group.startY) / rect.height) * 100 / zoomScale;
      const movementX = shouldSnap ? snapCanvasCoordinate(rawX, stepX) : rawX;
      const movementY = shouldSnap ? snapCanvasCoordinate(rawY, stepY) : rawY;
      const deltaX = Math.max(5 - Math.min(...xValues), Math.min(95 - Math.max(...xValues), movementX));
      const deltaY = Math.max(5 - Math.min(...yValues), Math.min(95 - Math.max(...yValues), movementY));
      changeProject({ ...project, nodes: project.nodes.map((node) => {
        const origin = group.origins.get(node.id);
        return origin ? { ...node, x: origin.x + deltaX, y: origin.y + deltaY } : node;
      }) }, `drag:${group.ids.join(',')}`);
      return;
    }
    const rawX = ((event.clientX - rect.left) / rect.width) * 100;
    const rawY = ((event.clientY - rect.top) / rect.height) * 100;
    const x = Math.max(5, Math.min(95, shouldSnap ? snapCanvasCoordinate(rawX, stepX) : rawX));
    const y = Math.max(5, Math.min(95, shouldSnap ? snapCanvasCoordinate(rawY, stepY) : rawY));
    changeProject({ ...project, nodes: project.nodes.map((node) => node.id === id ? { ...node, x, y } : node) }, `drag:${id}`);
  };

  const stopMovingNode = () => { draggingNodeRef.current = null; draggingGroupRef.current = null; };

  const canvasOrganizerTypes = diagramTypes.filter((item) => ['flow', 'concept', 'mindmap', 'matrix', 'pyramid', 'cycle', 'venn', 'custom'].includes(item.id));
  const changeCanvasFormat = (nextType: string) => {
    if (nextType === project.type) return;
    const nextNodes = (defaultNodes[nextType] ?? defaultNodes.flow).map((node) => ({ ...node, id: `${node.id}-${Date.now()}` }));
    const nextEdges = createEdgesFromNodes(nextType, nextNodes);
    changeProject({ ...project, type: nextType, nodes: nextNodes, edges: nextEdges, pages: [{ id: 'page-main', title: 'Página principal', nodeIds: nextNodes.map((node) => node.id), edgeIds: nextEdges.map((edge) => edge.id) }], sources: [] });
    setSelectedNodeId(nextNodes[0]?.id ?? ''); setSelectedNodeIds(nextNodes[0] ? [nextNodes[0].id] : []); setSelectedEdgeId('');
    onToast(`Formato cambiado a ${typeFor(nextType).label}`);
  };

  const applyTemplate = () => {
    const nextNodes = (defaultNodes[project.type] ?? defaultNodes.flow).map((node) => ({ ...node, id: `${node.id}-${Date.now()}` }));
    const nextEdges = createEdgesFromNodes(project.type, nextNodes);
    changeProject({ ...project, nodes: nextNodes, edges: nextEdges, pages: [{ id: 'page-main', title: 'Página principal', nodeIds: nextNodes.map((node) => node.id), edgeIds: nextEdges.map((edge) => edge.id) }], sources: [] });
    setSelectedNodeId(nextNodes[0]?.id ?? ''); setSelectedNodeIds(nextNodes[0] ? [nextNodes[0].id] : []); setSelectedEdgeId('');
    onToast('Plantilla aplicada al lienzo');
  };

  const saveLocalTemplate = () => {
    try {
      const entry = createLocalTemplate(project);
      const next = [...savedTemplates, entry];
      writeLocalTemplates(next, localStorage);
      setSavedTemplates(next);
      onTemplatesChange(next);
      onToast('Plantilla guardada solo en este dispositivo');
    } catch (error) { onToast(error instanceof Error ? error.message : 'No se pudo guardar la plantilla'); }
  };

  const canvasWindowCount = Math.max(1, Math.ceil(project.nodes.length / CANVAS_WINDOW_SIZE));
  const canvasVirtualized = project.nodes.length > CANVAS_WINDOW_SIZE;
  const activeCanvasNodes = canvasVirtualized ? project.nodes.slice(canvasWindowIndex * CANVAS_WINDOW_SIZE, (canvasWindowIndex + 1) * CANVAS_WINDOW_SIZE) : project.nodes;
  const activeCanvasNodeIds = new Set(activeCanvasNodes.map((node) => node.id));
  const activeCanvasEdges = connectorEdges(project).filter(({ from, to }) => activeCanvasNodeIds.has(from.id) && activeCanvasNodeIds.has(to.id));
  const crossWindowEdgeCount = canvasVirtualized ? project.edges.filter((edge) => activeCanvasNodeIds.has(edge.from) !== activeCanvasNodeIds.has(edge.to)).length : 0;
  const changeCanvasWindow = (index: number) => { setCanvasWindowIndex(Math.max(0, Math.min(canvasWindowCount - 1, index))); setSelectedNodeId(''); setSelectedNodeIds([]); setSelectedEdgeId(''); };
  useEffect(() => { if (canvasWindowIndex >= canvasWindowCount) setCanvasWindowIndex(canvasWindowCount - 1); }, [canvasWindowCount, canvasWindowIndex]);

  const applyLocalTemplate = (template: LocalTemplate) => {
    try {
      const next = applyTemplateProject(project, template);
      changeProject(next);
      setSelectedNodeId(next.nodes[0]?.id ?? ''); setSelectedNodeIds(next.nodes[0] ? [next.nodes[0].id] : []); setSelectedEdgeId('');
      onToast(`Plantilla «${template.name}» aplicada`);
    } catch (error) { onToast(error instanceof Error ? error.message : 'No se pudo aplicar la plantilla'); }
  };

  const analyzeNodeInformation = async (requestedMode: LocalAnalysisMode = aiMode) => {
    if (!selectedNode || extracting) return;
    setExtracting(true);
    setAnalysisError('');
    setAnalysisProgress(requestedMode === 'model' ? { stage: 'starting' } : null);
    try {
      let raw = selectedNode.content?.trim() ?? '';
      const sourceUrl = selectedNode.sourceUrl?.trim() ?? '';
      if (sourceUrl) {
        setAnalysisProgress({ stage: 'fetching' });
        const controller = new AbortController();
        const timeout = window.setTimeout(() => controller.abort(), 20_000);
        try { raw = await readBoundedTextResponse(await fetch(sourceUrl, { signal: controller.signal })); }
        finally { window.clearTimeout(timeout); }
      }
      if (!raw) raw = `<h1>${selectedNode.label}</h1><p>${selectedNode.detail || 'Explora este bloque, identifica sus ideas principales y propón una estructura útil.'}</p><h2>Preguntas para ampliar</h2><p>¿Qué conceptos, pasos, ejemplos y decisiones están relacionados con este elemento?</p>`;
      if (new TextEncoder().encode(raw).byteLength > MAX_WEB_SOURCE_BYTES) throw new Error('El contenido pegado supera 1 MB; usa un fragmento más corto para mantener el análisis local ligero.');
      const result = await analyzeLocally(raw, sourceUrl || undefined, requestedMode, setAnalysisProgress);
      setAnalysis(result);
      if (result.modelError) setAnalysisError(`La IA semántica local no estuvo disponible: ${result.modelError}. Las reglas locales sí produjeron una propuesta.`);
      onToast(result.modelUsed ? 'IA semántica ejecutada en este dispositivo' : 'Sugerencia local lista para revisar');
    } catch (error) {
      const message = error instanceof Error ? error.message : 'No se pudo analizar la información';
      setAnalysisError(error instanceof DOMException && error.name === 'AbortError' ? 'La URL tardó más de 20 segundos; pega el HTML o texto o vuelve a intentarlo.' : message.includes('Failed to fetch') ? 'No se pudo leer la URL por CORS. Pega el HTML o texto; Glyphind no oculta un proxy remoto.' : message);
      onToast('Revisa el contenido del bloque o vuelve a intentarlo');
    } finally {
      setExtracting(false);
      setAnalysisProgress(null);
    }
  };

  const acceptAnalysis = () => {
    if (!selectedNode || !analysis) return;
    const stamp = Date.now();
    const sourceRecords: GlyphindSource[] = analysis.evidence.slice(0, 8).map((item, index) => ({
      id: `source-${stamp}-${index}`,
      kind: item.kind,
      ...(item.url ? { url: item.url } : {}),
      title: item.title,
      capturedAt: new Date().toISOString(),
      fragment: item.fragment,
      selector: item.selector,
      generatedBy: item.generatedBy ?? 'rules',
      confidence: item.confidence,
    }));
    const facts = (analysis.keySentences.length ? analysis.keySentences : analysis.paragraphs).slice(0, 8);
    sourceRecords.forEach((record, index) => { if (facts[index]) record.fragment = facts[index].slice(0, 280); });
    const sections = facts.map((fact, index) => analysis.sections[index] || fact.split(/[.!?]/)[0].trim().split(/\s+/).slice(0, 7).join(' '));
    const generated = sections.map((section, index): DiagramNode => ({
      id: `node-${stamp}-${index}`,
      label: section,
      detail: facts[index] || 'Sección extraída de la fuente.',
      content: facts[index] || '',
      sourceUrl: selectedNode.sourceUrl,
      evidenceId: sourceRecords[index]?.id,
      inference: 'rules',
      confidence: sourceRecords[index]?.confidence,
      x: 18 + (index % 3) * 32,
      y: 18 + Math.floor(index / 3) * 28,
      tone: ['blue', 'lilac', 'green', 'orange'][index % 4],
      shape: project.type === 'mindmap' ? 'pill' : 'card',
    }));
    const base = { ...selectedNode, label: analysis.title, detail: `${analysis.summary}${analysis.keywords.length ? `\n\nPalabras clave: ${analysis.keywords.join(', ')}` : ''}`, content: selectedNode.content, inference: analysis.modelUsed ? 'local-model' as const : 'rules' as const, confidence: 0.9, evidenceId: sourceRecords[0]?.id };
    const generatedEdges: GlyphindEdge[] = generated.map((node, index) => ({ id: `edge-${selectedNode.id}-${node.id}`, from: selectedNode.id, to: node.id, relation: 'sección extraída por reglas', direction: 'forward', confidence: sourceRecords[index]?.confidence ?? 0.8 }));
    const nextEdges = [...project.edges.filter((edge) => !generatedEdges.some((item) => item.id === edge.id)), ...generatedEdges];
    const nextNodes = [{ ...base, x: project.type === 'mindmap' ? 50 : base.x, y: project.type === 'mindmap' ? 50 : base.y }, ...project.nodes.filter((node) => node.id !== selectedNode.id), ...generated];
    changeProject({ ...project, nodes: nextNodes, edges: nextEdges, sources: [...project.sources, ...sourceRecords], pages: project.pages.map((page) => ({ ...page, nodeIds: nextNodes.map((node) => node.id), edgeIds: nextEdges.map((edge) => edge.id) })) });
    setSelectedNodeId(selectedNode.id); setSelectedNodeIds([selectedNode.id]); setSelectedEdgeId('');
    setAnalysis(null);
    setAnalysisError('');
    onToast(`${generated.length} tarjetas creadas con evidencia trazable`);
  };

  return (
    <div className="editor-shell canvas-editor-shell">
      <header className="editor-topbar"><button className="back-link" onClick={onBack}><Icon name="back" size={17} /> Proyectos</button><div className="editor-breadcrumb"><span>/</span><span>{project.name}</span><span className="editor-type-pill" style={{ color: type.color, backgroundColor: type.soft }}><Icon name={type.icon} size={13} /> {type.label}</span></div><div className="editor-actions"><WorkspaceSaveIndicator /><WorkspaceTools project={project} onExport={(format) => { downloadProject(project, format); onToast('Copia exportada'); }} /><ExportMenu project={project} onExport={(format) => { downloadProject(project, format); onToast('Copia exportada'); }} /></div></header>
      <main className="editor-main canvas-editor-main"><div className="editor-heading"><div><span className="section-kicker">Lienzo de composición</span><h1>{project.name}</h1><p>Resume, conecta y transforma información en un organizador visual.</p></div><div className="canvas-format-tools"><label>Formato<select value={project.type} onChange={(event) => changeCanvasFormat(event.target.value)}>{canvasOrganizerTypes.map((item) => <option value={item.id} key={item.id}>{item.label}</option>)}</select></label><button className="secondary-button" onClick={applyTemplate}><Icon name="spark" size={15} /> Plantilla inicial</button><button className="secondary-button" onClick={saveLocalTemplate}>Guardar en biblioteca</button><button className="secondary-button" onClick={() => onCreateDerived(project, 'document')}><Icon name="edit" size={15} /> Documento</button><button className="secondary-button" onClick={() => onCreateDerived(project, 'presentation')}><Icon name="grid" size={15} /> Presentación</button>{savedTemplates.length > 0 && <label className="template-picker">Mis plantillas<select aria-label="Aplicar plantilla guardada" defaultValue="" onChange={(event) => { const template = savedTemplates.find((item) => item.id === event.target.value); if (template) applyLocalTemplate(template); event.currentTarget.value = ""; }}><option value="">Elegir…</option>{savedTemplates.map((template) => <option key={template.id} value={template.id}>{template.name}</option>)}</select></label>}</div></div><div className={`editor-workspace canvas-full-workspace ${inspectorOpen ? '' : 'inspector-is-closed'}`}><section className="canvas-section"><div className="canvas-header"><span><span className="canvas-live-dot" /> Lienzo de trabajo</span><span className={`canvas-help ${connectMode ? 'connect-mode-help' : ''}`} role={connectMode ? 'status' : undefined} aria-live={connectMode ? 'polite' : undefined}>{connectMode ? connectSourceId ? `Origen: ${project.nodes.find((node) => node.id === connectSourceId)?.label ?? 'elemento'}. Toca el destino; Esc cancela.` : 'Modo Conectar: toca el origen y luego el destino. Esc cancela.' : marqueeMode ? 'Arrastra sobre el fondo para seleccionar elementos; Shift añade y Ctrl/⌘ alterna.' : 'Arrastra nodos; usa Multiselección o Shift/Ctrl/⌘+clic para agrupar.'}</span>{canvasVirtualized && <div className="canvas-window-controls" role="navigation" aria-label="Ventanas del lienzo"><button onClick={() => changeCanvasWindow(canvasWindowIndex - 1)} disabled={canvasWindowIndex === 0}>← Vista anterior</button><span aria-live="polite">Vista {canvasWindowIndex + 1} de {canvasWindowCount} · {activeCanvasNodes.length} nodos</span><button onClick={() => changeCanvasWindow(canvasWindowIndex + 1)} disabled={canvasWindowIndex === canvasWindowCount - 1}>Vista siguiente →</button>{crossWindowEdgeCount > 0 && <small>{crossWindowEdgeCount} conectores cruzan vistas y no se dibujan aquí.</small>}</div>}{!inspectorOpen && <button className="reopen-inspector" onClick={() => setInspectorOpen(true)}>Abrir propiedades <Icon name="arrow" size={13} /></button>}<button type="button" className={`canvas-marquee-toggle ${marqueeMode ? 'is-active' : ''}`} onClick={() => { setMarqueeMode((active) => !active); setMarqueeRect(null); marqueeStartRef.current = null; }} aria-pressed={marqueeMode} title="Arrastra sobre un espacio vacío para seleccionar varios elementos">{marqueeMode ? 'Terminar selección' : 'Seleccionar área'}</button><button className="outline-toggle" onClick={() => setOutlineOpen((open) => !open)} aria-expanded={outlineOpen}><Icon name="command" size={13} /> {outlineOpen ? 'Ocultar esquema' : 'Vista de esquema'}</button></div>{connectMode ? <div className="canvas-context-tools is-connecting" role="region" aria-label="Modo conectar activo"><span><strong>Conectar con existente</strong><small role="status" aria-live="polite">Origen: {project.nodes.find((node) => node.id === connectSourceId)?.label ?? 'elemento'}. Selecciona un destino en el lienzo.</small></span><button type="button" className="secondary-button" onClick={() => { setConnectMode(false); setConnectSourceId(''); onToast('Modo Conectar cancelado'); }}>Cancelar</button></div> : selectedEdge ? <div className="canvas-context-tools canvas-edge-tools" role="region" aria-label="Editar la relación seleccionada"><div className="canvas-context-summary"><span className="section-kicker">Relación seleccionada</span><strong>{project.nodes.find((node) => node.id === selectedEdge.from)?.label ?? 'Origen'} → {project.nodes.find((node) => node.id === selectedEdge.to)?.label ?? 'Destino'}</strong><small>Arrastra los puntos del lienzo o usa estos controles. Los anclajes y metadatos se conservan.</small></div><label>Origen<select aria-label="Cambiar origen de la relación" value={selectedEdge.from} onChange={(event) => updateEdge(selectedEdge.id, { from: event.target.value })}>{project.nodes.filter((node) => node.id !== selectedEdge.to).map((node) => <option value={node.id} key={node.id}>{node.label}</option>)}</select></label><label>Destino<select aria-label="Cambiar destino de la relación" value={selectedEdge.to} onChange={(event) => updateEdge(selectedEdge.id, { to: event.target.value })}>{project.nodes.filter((node) => node.id !== selectedEdge.from).map((node) => <option value={node.id} key={node.id}>{node.label}</option>)}</select></label><label>Etiqueta<input aria-label="Etiqueta de la relación seleccionada" value={selectedEdge.label ?? selectedEdge.relation ?? ''} onChange={(event) => updateEdge(selectedEdge.id, { label: event.target.value, relation: event.target.value })} /></label><label>Flechas<select aria-label="Dirección de la relación seleccionada" value={selectedEdge.direction} onChange={(event) => updateEdge(selectedEdge.id, { direction: event.target.value as EdgeDirection })}><option value="forward">→ Hacia destino</option><option value="backward">← Hacia origen</option><option value="both">↔ Ambos sentidos</option><option value="none">— Sin flecha</option></select></label><button type="button" className="delete-element" onClick={() => { removeEdge(selectedEdge.id); setSelectedEdgeId(''); }}><Icon name="trash" size={14} /> Eliminar relación</button><button type="button" className="secondary-button" onClick={() => setSelectedEdgeId('')}>Cerrar</button></div> : selectedNodeIds.length > 1 ? <div className="canvas-context-tools canvas-selection-tools" role="region" aria-label="Organizar selección múltiple"><div className="canvas-context-summary"><span className="section-kicker">Organizar selección</span><strong>{selectedNodeIds.length} elementos</strong><small>Los extremos de conectores siguen anclados y sus rutas se recalculan.</small></div><div className="canvas-layout-actions"><div className="canvas-layout-group" aria-label="Alinear centros en horizontal"><span>Centros X</span><button type="button" onClick={() => alignSelection('x', 'min')}>Izq.</button><button type="button" onClick={() => alignSelection('x', 'average')}>Centro</button><button type="button" onClick={() => alignSelection('x', 'max')}>Der.</button></div><div className="canvas-layout-group" aria-label="Alinear centros en vertical"><span>Centros Y</span><button type="button" onClick={() => alignSelection('y', 'min')}>Arriba</button><button type="button" onClick={() => alignSelection('y', 'average')}>Centro</button><button type="button" onClick={() => alignSelection('y', 'max')}>Abajo</button></div><div className="canvas-layout-group" aria-label="Distribuir selección"><span>Distribuir</span><button type="button" disabled={selectedNodeIds.length < 3} onClick={() => distributeSelection('x')}>Horizontal</button><button type="button" disabled={selectedNodeIds.length < 3} onClick={() => distributeSelection('y')}>Vertical</button></div></div><button type="button" className="secondary-button" onClick={() => { setSelectedNodeIds([]); setSelectedNodeId(''); }}>Quitar selección</button></div> : selectedNode && <div className="canvas-context-tools" role="region" aria-label="Acciones del elemento seleccionado"><div className="canvas-context-summary"><span className="section-kicker">Acciones del elemento</span><strong>{selectedNode.label}</strong></div><label>Dirección del nuevo conector<select value={edgeDirection} onChange={(event) => setEdgeDirection(event.target.value as EdgeDirection)} aria-label="Dirección del nuevo conector"><option value="forward">Seleccionado → nuevo</option><option value="backward">Nuevo → seleccionado</option><option value="both">Ambos sentidos</option><option value="none">Sin flecha</option></select></label><button type="button" className="secondary-button" onClick={addConnectedNode}><Icon name="add" size={14} /> Añadir conectado</button><button type="button" className="secondary-button" onClick={connectToExistingNode}><Icon name="share" size={14} /> Conectar con existente</button></div>}<div className={`diagram-canvas ${gridVisible ? '' : 'grid-is-hidden'} ${marqueeMode ? 'is-marquee-mode' : ''}`} onClick={() => { if (Date.now() - lastPinchAtRef.current < 250 || marqueeMode || Date.now() - lastMarqueeAtRef.current < 350) return; setSelectedNodeId(''); setSelectedNodeIds([]); setSelectedEdgeId(''); }} onWheel={handleWheelZoom} onPointerDown={handleCanvasPointerDown} onPointerMove={(event) => { handleCanvasPointerMove(event); moveNode(event); }} onPointerUp={(event) => { finishEdgeReconnection(event); finishMarqueeSelection(event); handleCanvasPointerEnd(event); stopMovingNode(); }} onPointerCancel={(event) => { if (reconnectingEndpointRef.current) { reconnectingEndpointRef.current = null; setEdgeDropNodeId(''); setEdgePointerPosition(null); onToast('Reconexión cancelada; el conector no cambió'); } if (marqueeStartRef.current) { marqueeStartRef.current = null; setMarqueeRect(null); } handleCanvasPointerEnd(event); stopMovingNode(); }}><div className="canvas-zoom-layer" style={{ transform: `scale(${zoom / 100})` }}><svg className="canvas-lines" viewBox="0 0 100 100" preserveAspectRatio="none" role="group" aria-label="Relaciones del lienzo"><defs><marker id="glyphind-arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse"><path d="M 0 0 L 10 5 L 0 10 z" fill="#9d9a91" /></marker></defs>{activeCanvasEdges.map(({ edge, from, to }) => <g key={edge.id}><path className={`connector-line ${selectedEdgeId === edge.id ? 'is-selected' : ''}`} d={connectorPath(from, to, edge.fromPort, edge.toPort)} markerEnd={edge.direction === "forward" || edge.direction === "both" ? "url(#glyphind-arrow)" : undefined} markerStart={edge.direction === "backward" || edge.direction === "both" ? "url(#glyphind-arrow)" : undefined} /><path className="connector-hit-target" d={connectorPath(from, to, edge.fromPort, edge.toPort)} role="button" tabIndex={0} aria-label={`Seleccionar relación: ${from.label} ${edge.label || edge.relation || 'se relaciona con'} ${to.label}`} onClick={(event) => { event.stopPropagation(); setSelectedEdgeId(edge.id); setSelectedNodeIds([]); setSelectedNodeId(''); }} onKeyDown={(event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); event.stopPropagation(); setSelectedEdgeId(edge.id); setSelectedNodeIds([]); setSelectedNodeId(''); } }} />{(edge.label || edge.relation) && <text className="edge-label" x={(from.x + to.x) / 2} y={(from.y + to.y) / 2 - 2}>{edge.label || edge.relation}</text>}</g>)}{edgePointerPosition && selectedEdge && selectedEdgeFrom && selectedEdgeTo && <path className="connector-preview-line" d={connectorPath(edgePointerPosition.endpoint === 'from' ? { ...selectedEdgeFrom, x: edgePointerPosition.x, y: edgePointerPosition.y } : selectedEdgeFrom, edgePointerPosition.endpoint === 'to' ? { ...selectedEdgeTo, x: edgePointerPosition.x, y: edgePointerPosition.y } : selectedEdgeTo, selectedEdge.fromPort, selectedEdge.toPort)} />}</svg>{activeCanvasNodes.map((node) => <button key={node.id} data-node-id={node.id} className={`diagram-node node-${node.tone} shape-${shapeForNode(project.type, node, project.nodes.findIndex((item) => item.id === node.id))} ${selectedNodeIds.includes(node.id) ? 'is-selected' : ''} ${connectSourceId === node.id ? 'is-connect-source' : ''} ${edgeDropNodeId === node.id ? 'is-edge-drop-target' : ''}`} style={{ left: `${node.x}%`, top: `${node.y}%`, borderLeftColor: colorForNode(node) }} onPointerDown={(event) => { handleCanvasPointerDown(event); event.stopPropagation(); const nextSelection = selectCanvasNode(node.id, multiSelectMode || event.shiftKey || event.ctrlKey || event.metaKey); if (pointerPointsRef.current.size < 2 && !connectMode && nextSelection.includes(node.id)) { draggingNodeRef.current = node.id; const canvasRect = event.currentTarget.closest('.diagram-canvas')?.getBoundingClientRect(); const origins = new Map(project.nodes.filter((item) => nextSelection.includes(item.id)).map((item) => [item.id, { x: item.x, y: item.y }])); draggingGroupRef.current = { ids: [...origins.keys()], startX: event.clientX, startY: event.clientY, width: canvasRect?.width ?? 1, height: canvasRect?.height ?? 1, origins }; event.currentTarget.setPointerCapture(event.pointerId); } else { draggingNodeRef.current = null; draggingGroupRef.current = null; } }} aria-label={connectMode ? `${node.label}. ${connectSourceId ? connectSourceId === node.id ? 'Tocar otra vez cancela la selección de origen' : 'Seleccionar como destino' : 'Seleccionar como origen'}` : `${node.label}. ${node.detail}. Usa Shift, Ctrl o Command para ampliar la selección.`} onClick={(event) => { event.stopPropagation(); if (event.detail === 0) selectCanvasNode(node.id, multiSelectMode || event.shiftKey || event.ctrlKey || event.metaKey); handleCanvasNodeClick(node.id); }}><span className="node-grip"><i /><i /><i /></span>{node.kind === 'image' && node.sourceUrl && <img className="node-image-preview" src={node.sourceUrl} alt="" />}<em className="node-kind-badge">{node.kind === 'source' ? 'Fuente' : node.kind === 'table' ? 'Tabla' : node.kind === 'diagram' ? 'Diagrama' : 'Texto'}</em><strong>{node.label}</strong><small>{node.detail}</small>{node.linkedProjectId && <em className="linked-block-badge">Bloque vinculado</em>}</button>)}{selectedEdge && selectedEdgeFrom && selectedEdgeTo && activeCanvasNodeIds.has(selectedEdge.from) && activeCanvasNodeIds.has(selectedEdge.to) && <><button type="button" className={`canvas-edge-handle ${edgeDropNodeId ? 'is-dragging' : ''}`} tabIndex={-1} aria-hidden="true" style={{ left: `${edgePointerPosition?.edgeId === selectedEdge.id && edgePointerPosition.endpoint === 'from' ? edgePointerPosition.x : selectedEdgeFrom.x + 3}%`, top: `${edgePointerPosition?.edgeId === selectedEdge.id && edgePointerPosition.endpoint === 'from' ? edgePointerPosition.y : selectedEdgeFrom.y}%` }} aria-label={`Arrastrar origen de la relación desde ${selectedEdgeFrom.label}`} title="Arrastra el origen a otro elemento" onPointerDown={(event) => startEdgeReconnection(event, selectedEdge.id, 'from')} onClick={(event) => event.stopPropagation()}>↔</button><button type="button" className={`canvas-edge-handle ${edgeDropNodeId ? 'is-dragging' : ''}`} tabIndex={-1} aria-hidden="true" style={{ left: `${edgePointerPosition?.edgeId === selectedEdge.id && edgePointerPosition.endpoint === 'to' ? edgePointerPosition.x : selectedEdgeTo.x - 3}%`, top: `${edgePointerPosition?.edgeId === selectedEdge.id && edgePointerPosition.endpoint === 'to' ? edgePointerPosition.y : selectedEdgeTo.y}%` }} aria-label={`Arrastrar destino de la relación desde ${selectedEdgeTo.label}`} title="Arrastra el destino a otro elemento" onPointerDown={(event) => startEdgeReconnection(event, selectedEdge.id, 'to')} onClick={(event) => event.stopPropagation()}>↔</button></>}{marqueeRect && <div className="canvas-selection-marquee" aria-hidden="true" style={{ left: `${marqueeRect.minX}%`, top: `${marqueeRect.minY}%`, width: `${marqueeRect.maxX - marqueeRect.minX}%`, height: `${marqueeRect.maxY - marqueeRect.minY}%` }} />}</div></div><div className="canvas-footer"><span>{canvasVirtualized ? `${activeCanvasNodes.length} visibles de ${project.nodes.length} elementos` : `${project.nodes.length} elementos`} · {zoom}%</span><span>Arrastra para mover · Shift/Ctrl/⌘ o Multiselección para agrupar · Ajuste {snapToGrid ? 'activo' : 'desactivado'} · Alt/Option = movimiento libre temporal</span></div></section>{inspectorOpen && <aside className="properties-panel"><div className="properties-head"><div><span className="section-kicker">Propiedades</span><h2>Editar selección</h2></div><button className="icon-button" aria-label="Cerrar propiedades" onClick={() => setInspectorOpen(false)}><Icon name="close" size={16} /></button></div>{selectedNode ? <div className="properties-content"><div className="selected-preview" style={{ backgroundColor: type.soft, color: type.color }}><Icon name={type.icon} size={21} /><span>{type.label}</span></div><label className="field-label">Título<input value={selectedNode.label} onChange={(event) => updateNode({ label: event.target.value })} /></label><label className="field-label">Descripción<textarea value={selectedNode.detail} onChange={(event) => updateNode({ detail: event.target.value })} rows={4} /></label><label className="field-label">Bloque vinculado<select value={selectedNode.linkedProjectId ?? ''} onChange={(event) => updateNode({ linkedProjectId: event.target.value || undefined, linkedProjectMode: event.target.value ? 'open' : undefined })}><option value="">Sin vínculo</option>{allProjects.filter((candidate) => candidate.id !== project.id).map((candidate) => <option key={candidate.id} value={candidate.id}>{candidate.name}</option>)}</select></label>{selectedNode.linkedProjectId && <p className="linked-block-help">Este bloque puede representar y llevar a otro proyecto del espacio de trabajo.</p>}<details className="advanced-source-tools"><summary>Fuentes y resumen avanzado</summary><label className="field-label">Fuente web (URL)<input type="url" value={selectedNode.sourceUrl ?? ''} onChange={(event) => updateNode({ sourceUrl: event.target.value })} placeholder="https://sitio.com/articulo" /></label><label className="field-label">Contenido fuente<textarea value={selectedNode.content ?? ''} onChange={(event) => updateNode({ content: event.target.value })} rows={4} placeholder="Pega aquí texto o HTML para resumirlo." /></label><label className="field-label">Modo de análisis<select value={aiMode} onChange={(event) => setAiMode(event.target.value as LocalAnalysisMode)}><option value="rules">Reglas offline · sin red</option><option value="model">IA semántica local · primera descarga con red</option></select></label><p className="analysis-mode-help">{localAiModes[aiMode].description}</p><button className="extract-button" onClick={() => analyzeNodeInformation()} disabled={extracting}><Icon name="spark" size={15} /> {extracting ? (analysisProgress?.stage === 'fetching' ? 'Leyendo URL…' : analysisProgress?.stage === 'downloading' ? `Descargando modelo${analysisProgress.progress !== undefined ? ` · ${Math.round(analysisProgress.progress)}%` : '…'}` : analysisProgress?.stage === 'generating' ? 'Priorizando frases…' : analysisProgress?.stage === 'loading' ? 'Preparando modelo…' : 'Analizando en Worker…') : `Analizar con ${localAiModes[aiMode].label}`}</button>{extracting && <p className="analysis-progress" role="status" aria-live="polite">{analysisProgress?.stage === 'fetching' ? 'Leyendo la fuente web directamente; puede fallar si el sitio no permite CORS.' : analysisProgress?.stage === 'downloading' ? `Descargando ${analysisProgress.file ?? 'modelo'}${analysisProgress.progress !== undefined ? ` (${Math.round(analysisProgress.progress)}%)` : ''}. La primera descarga puede tardar.` : analysisProgress?.stage === 'generating' ? 'La IA compara la fuente con sus frases y conserva el texto literal.' : 'Preparando el análisis local.'}</p>}</details><details className="advanced-source-tools connector-editor"><summary>Conectores ({project.edges.filter((edge) => edge.from === selectedNode.id || edge.to === selectedNode.id).length})</summary><label className="field-label">Nodo de destino<select value={edgeTargetId} onChange={(event) => setEdgeTargetId(event.target.value)}><option value="">Selecciona un elemento…</option>{project.nodes.filter((node) => node.id !== selectedNode.id).map((node) => <option value={node.id} key={node.id}>{node.label}</option>)}</select></label><label className="field-label">Puerto de origen<select value={edgeFromPort} onChange={(event) => setEdgeFromPort(event.target.value as EdgePort)}><option value="auto">Automático</option><option value="top">Superior</option><option value="right">Derecho</option><option value="bottom">Inferior</option><option value="left">Izquierdo</option></select></label><label className="field-label">Puerto de destino<select value={edgeToPort} onChange={(event) => setEdgeToPort(event.target.value as EdgePort)}><option value="auto">Automático</option><option value="top">Superior</option><option value="right">Derecho</option><option value="bottom">Inferior</option><option value="left">Izquierdo</option></select></label><label className="field-label">Etiqueta del conector<input value={edgeLabel} onChange={(event) => setEdgeLabel(event.target.value)} placeholder="p. ej. depende de" /></label><label className="field-label">Dirección<select value={edgeDirection} onChange={(event) => setEdgeDirection(event.target.value as EdgeDirection)}><option value="forward">Desde el seleccionado → destino</option><option value="backward">Destino → seleccionado</option><option value="both">Ambos sentidos</option><option value="none">Sin flecha</option></select></label><button className="extract-button" onClick={createManualEdge} disabled={!edgeTargetId}><Icon name="add" size={14} /> Crear conector</button><div className="connector-list">{project.edges.filter((edge) => edge.from === selectedNode.id || edge.to === selectedNode.id).map((edge) => <div className="connector-row" key={edge.id}><strong>{project.nodes.find((node) => node.id === edge.from)?.label} → {project.nodes.find((node) => node.id === edge.to)?.label}</strong><input aria-label="Etiqueta del conector" value={edge.label ?? edge.relation ?? ""} onChange={(event) => updateEdge(edge.id, { label: event.target.value, relation: event.target.value })} placeholder="Sin etiqueta" /><select aria-label="Dirección del conector" value={edge.direction} onChange={(event) => updateEdge(edge.id, { direction: event.target.value as EdgeDirection })}><option value="forward">→</option><option value="backward">←</option><option value="both">↔</option><option value="none">—</option></select><select aria-label="Puerto de origen del conector" value={edge.fromPort ?? 'auto'} onChange={(event) => updateEdge(edge.id, { fromPort: event.target.value as EdgePort })}><option value="auto">A: Auto</option><option value="top">A: Arriba</option><option value="right">A: Derecha</option><option value="bottom">A: Abajo</option><option value="left">A: Izquierda</option></select><select aria-label="Puerto de destino del conector" value={edge.toPort ?? 'auto'} onChange={(event) => updateEdge(edge.id, { toPort: event.target.value as EdgePort })}><option value="auto">B: Auto</option><option value="top">B: Arriba</option><option value="right">B: Derecha</option><option value="bottom">B: Abajo</option><option value="left">B: Izquierda</option></select><button className="delete-element" onClick={() => removeEdge(edge.id)} aria-label="Eliminar conector"><Icon name="trash" size={13} /></button></div>)}</div></details><label className="field-label">Tipo de bloque<select value={selectedNode.kind ?? 'text'} onChange={(event) => updateNode({ kind: event.target.value as DiagramNode['kind'] })}><option value="text">Texto</option><option value="image">Imagen</option><option value="source">Fuente</option><option value="table">Tabla</option><option value="diagram">Diagrama</option></select></label><label className="field-label">Forma<select value={shapeForNode(project.type, selectedNode, project.nodes.findIndex((node) => node.id === selectedNode.id))} onChange={(event) => updateNode({ shape: event.target.value as NodeShape })}><option value="card">Tarjeta</option><option value="circle">Círculo</option><option value="pill">Píldora</option><option value="diamond">Decisión</option><option value="hexagon">Hexágono</option></select></label><div className="color-picker-field"><span className="field-label">Color</span><ColorWheel value={colorForNode(selectedNode)} onChange={(color) => updateNode({ colorHex: color })} /><div className="color-swatches">{Object.entries(toneColors).map(([tone, color]) => <button type="button" key={tone} className="color-swatch" style={{ backgroundColor: color }} aria-label={`Usar color ${tone}`} onClick={() => updateNode({ tone, colorHex: color })} />)}</div></div><div className="property-actions"><button className="delete-element" onClick={duplicateNode}><Icon name="copy" size={15} /> Duplicar</button><button className="delete-element" onClick={deleteNode} disabled={project.nodes.length <= 1}><Icon name="trash" size={15} /> Eliminar</button></div></div> : <div className="properties-empty"><span><Icon name="command" size={23} /></span><p>Selecciona un elemento para editarlo.</p></div>}<button className="add-element-button" onClick={addNode}><Icon name="plus" size={15} /> Añadir elemento</button></aside>}{outlineOpen && <OutlinePanel project={project} selectedNodeId={selectedNodeId} onSelect={(id) => { setSelectedNodeId(id); setSelectedNodeIds([id]); setSelectedEdgeId(''); setInspectorOpen(true); }} onClose={() => setOutlineOpen(false)} />}</div><aside className="canvas-tools"><div className="tool-group"><span className="tool-label">Editar</span><button className={`tool-button ${connectMode ? '' : 'is-active'}`} title="Seleccionar elementos" aria-pressed={!connectMode} onClick={() => { setConnectMode(false); setConnectSourceId(''); setMultiSelectMode(false); }}><Icon name="command" /><span>Seleccionar</span></button><button className={`tool-button ${multiSelectMode ? 'is-active' : ''}`} title="Toca varios elementos para seleccionarlos juntos" aria-label="Activar o desactivar multiselección" aria-pressed={multiSelectMode} onClick={() => setMultiSelectMode((active) => !active)}><Icon name="command" /><span>Multiselección</span></button><button className="tool-button" title="Añadir elemento" onClick={addNode}><Icon name="add" /><span>Añadir</span></button><button className="tool-button" title="Duplicar elemento" onClick={duplicateNode} disabled={!selectedNode}><Icon name="copy" /><span>Duplicar</span></button><button className="tool-button" title="Eliminar elemento" onClick={deleteNode} disabled={!selectedNode || project.nodes.length <= 1}><Icon name="trash" /><span>Eliminar</span></button></div><div className="tools-line" /><div className="tool-group"><span className="tool-label">Organizar</span><button className="tool-button" title="Ordenar automáticamente" onClick={fitCanvas}><Icon name="flow" /><span>Ordenar</span></button><button className="tool-button shape-tool shape-card-tool" title="Aplicar forma cuadro" onClick={() => setSelectedShape('card')}><span>Cuadro</span></button><button className="tool-button shape-tool shape-pill-tool" title="Aplicar forma pastilla" onClick={() => setSelectedShape('pill')}><span>Pastilla</span></button></div><div className="tools-line" /><div className="tool-group tool-group-view"><span className="tool-label">Vista</span><div className="zoom-controls"><button className="tool-button" title="Alejar" onClick={() => updateZoom(-25)} disabled={zoom <= 50}>−</button><button className="zoom-value zoom-button" title="Restablecer zoom" onClick={resetZoom}>{zoom}%</button><button className="tool-button" title="Acercar" onClick={() => updateZoom(25)} disabled={zoom >= 175}>+</button><button className={`tool-button ${gridVisible ? 'is-active' : ''}`} title="Mostrar u ocultar cuadrícula" aria-label="Mostrar u ocultar cuadrícula" aria-pressed={gridVisible} onClick={() => setGridVisible((visible) => !visible)}><Icon name="grid" /><span>Cuadrícula</span></button><button className={`tool-button ${snapToGrid ? 'is-active' : ''}`} title={snapToGrid ? 'Ajuste activo; mantén Alt/Option al arrastrar para mover libremente' : 'Ajuste desactivado'} aria-label="Activar o desactivar ajuste a rejilla" aria-pressed={snapToGrid} onClick={() => setSnapToGrid((active) => !active)}><Icon name="command" /><span>Ajustar</span></button><button className={`tool-button ${connectMode ? 'is-active' : ''}`} title="Conectar nodos: toca origen y destino" aria-label="Conectar nodos" aria-pressed={connectMode} onClick={() => { const next = !connectMode; setConnectMode(next); setConnectSourceId(''); if (next) setMultiSelectMode(false); onToast(next ? 'Toca primero el origen y después el destino; Esc cancela' : 'Modo Conectar desactivado'); }}><Icon name="share" /><span>Conectar</span></button></div></div></aside>{analysis && <AnalysisReview result={analysis} error={analysisError} mode={aiMode} onModeChange={setAiMode} onRetry={() => { void analyzeNodeInformation(); }} onAccept={acceptAnalysis} onDiscard={() => { setAnalysis(null); setAnalysisError(''); }} />}</main>
    </div>
  );
}

type AppErrorBoundaryState = { error: Error | null };
class AppErrorBoundary extends Component<{ children: ReactNode }, AppErrorBoundaryState> {
  state: AppErrorBoundaryState = { error: null };
  static getDerivedStateFromError(error: Error): AppErrorBoundaryState { return { error }; }
  componentDidCatch(error: Error, info: ErrorInfo) { console.error('Glyphind render error', error, info.componentStack); }
  render() {
    if (!this.state.error) return this.props.children;
    return <main className="app-error-screen"><div className="app-error-card"><span className="section-kicker">Recuperación de Glyphind</span><h1>No se pudo mostrar esta sección</h1><p>El proyecto sigue guardado localmente. Puedes intentar renderizarlo otra vez sin perder tu trabajo.</p><code>{this.state.error.message || 'Error de renderizado'}</code><div><button className="primary-button" onClick={() => this.setState({ error: null })}>Intentar de nuevo</button><button className="secondary-button" onClick={() => window.location.reload()}>Recargar app</button></div></div></main>;
  }
}
createRoot(document.getElementById('root')!).render(<AppErrorBoundary><StrictMode><App /></StrictMode></AppErrorBoundary>);


function InstallHelpModal({ onClose }: { onClose: () => void }) {
  const appUrl = 'https://innovamotivatechmasalladelosli-blip.github.io/glyphind/?source=pwa';
  const chromeIntent = 'intent://innovamotivatechmasalladelosli-blip.github.io/glyphind/?source=pwa#Intent;scheme=https;package=com.android.chrome;end';
  return <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.currentTarget === event.target) onClose(); }}><section className="project-modal install-help-modal" role="dialog" aria-modal="true" aria-labelledby="install-help-title"><div className="modal-head"><div><span className="section-kicker">Instalar Glyphind</span><h2 id="install-help-title">El visor actual no puede instalar aplicaciones web.</h2><p className="ai-builder-intro">Abre Glyphind en Chrome para que Android muestre el instalador real. Tus proyectos permanecen guardados en este dispositivo.</p></div><button type="button" className="icon-button" onClick={onClose} aria-label="Cerrar"><Icon name="close" /></button></div><ol className="install-steps"><li>Abre Glyphind en Chrome con el botón de abajo.</li><li>Espera a que cargue la página y pulsa <strong>Instalar como app</strong>.</li><li>Confirma la instalación. El botón desaparecerá al abrirla como aplicación.</li></ol><div className="modal-foot"><a className="primary-button" href={chromeIntent}>Abrir en Chrome</a><a className="secondary-button" href={appUrl}>Abrir en navegador</a></div></section></div>;
}

function AiBuilderModal({ question, setQuestion, name, setName, type, setType, text, setText, url, setUrl, mode, setMode, busy, progress, error, proxyAvailable, onOpenProxyConsent, onSubmit, onClose }: {
  question: string;
  setQuestion: (value: string) => void;
  name: string;
  setName: (value: string) => void;
  type: string;
  setType: (value: string) => void;
  text: string;
  setText: (value: string) => void;
  url: string;
  setUrl: (value: string) => void;
  mode: LocalAnalysisMode;
  setMode: (value: LocalAnalysisMode) => void;
  busy: boolean;
  progress: LocalAnalysisProgress | null;
  error: string;
  proxyAvailable: boolean;
  onOpenProxyConsent: () => void;
  onSubmit: (event: FormEvent) => void;
  onClose: () => void;
}) {
  const progressText = progress?.stage === 'fetching'
    ? 'Leyendo el texto fuente…'
    : progress?.stage === 'downloading'
      ? `Descargando el modelo local${progress.progress !== undefined ? ` · ${Math.round(progress.progress)}%` : '…'}`
      : progress?.stage === 'loading'
        ? 'Preparando el modelo en este dispositivo…'
        : progress?.stage === 'generating'
          ? 'Comparando frases de la fuente y organizando hallazgos…'
          : 'Iniciando análisis local…';
  return (
    <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.currentTarget === event.target && !busy) onClose(); }}>
      <form className="project-modal ai-builder-modal" onSubmit={onSubmit} aria-labelledby="ai-builder-title">
        <div className="modal-head"><div><span className="section-kicker">Investigación y creación · en tu dispositivo</span><h2 id="ai-builder-title">Escribe un tema y deja que Glyphind lo organice.</h2><p className="ai-builder-intro">Puedes iniciar solo con una pregunta, pegar contenido o controlar la investigación con fuentes opcionales.</p></div><button type="button" className="icon-button" onClick={onClose} disabled={busy} aria-label="Cerrar generador"><Icon name="close" /></button></div>
        <label className="field-label">Tema o pregunta de investigación<input autoFocus value={question} onChange={(event) => setQuestion(event.target.value)} placeholder="Ejemplo: ¿Cómo mejorar la educación digital?" /></label>
        <label className="field-label">Fuentes opcionales (una URL por línea)<textarea value={url} onChange={(event) => setUrl(event.target.value)} rows={3} placeholder="Puedes dejarlo vacío o agregar hasta 8 sitios web" /></label>
        <label className="field-label">Contenido adicional opcional<textarea className="ai-builder-source" value={text} onChange={(event) => setText(event.target.value)} rows={6} maxLength={1_000_000} placeholder="Pega aquí artículos, apuntes o una explicación para complementar la investigación." /></label>
        <div className="ai-builder-meta"><span>{text.length.toLocaleString('es-MX')} caracteres</span><span>Las frases originales quedan como detalle y fuente de cada tarjeta.</span></div>
        <div className="ai-builder-fields">
          <label className="field-label">Nombre del proyecto<input value={name} onChange={(event) => setName(event.target.value)} placeholder="Se toma del título si lo dejas vacío" /></label>
          <label className="field-label">Qué quieres crear<select value={type} onChange={(event) => setType(event.target.value)}><option value="mindmap">Mapa mental</option><option value="concept">Mapa conceptual</option><option value="flow">Flujo de trabajo</option><option value="document">Documento estructurado</option><option value="presentation">Presentación</option><option value="board">Tablero de acciones</option><option value="timeline">Cronograma</option><option value="matrix">Matriz comparativa</option><option value="cycle">Ciclo de mejora</option><option value="venn">Comparación de conjuntos</option></select></label>
        </div>
        <label className="field-label">Motor local<select value={mode} onChange={(event) => setMode(event.target.value as LocalAnalysisMode)}><option value="model">IA semántica local · recomendado</option><option value="rules">Extracción offline · sin descarga</option></select></label>
        <div className="ai-builder-privacy"><Icon name="save" size={15} /><span><strong>Sin fuentes también funciona.</strong> Sin URLs crea una investigación guiada con preguntas, contexto y siguientes pasos; con URLs opcionales contrasta el contenido que autorices. El análisis semántico y la estructura se ejecutan localmente. No usa datos externos inventados ni requiere claves.</span></div>
        {error && <p className="ai-builder-error" role="alert">{error}</p>}
        {proxyAvailable && <div className="ai-builder-proxy-cta"><span>¿Quieres intentar con la URL sin volver a consultarla directamente?</span><button type="button" className="secondary-button" onClick={onOpenProxyConsent}>Autorizar una lectura</button></div>}
        {busy && <p className="ai-builder-progress" role="status" aria-live="polite">{progressText}</p>}
        <div className="modal-foot"><span>Podrás editar, deshacer y exportar el resultado después.</span><div><button type="button" className="secondary-button" onClick={onClose} disabled={busy}>Cancelar</button><button type="submit" className="primary-button" disabled={busy || (!question.trim() && !text.trim() && !url.trim())}><Icon name="spark" size={15} /> {busy ? 'Investigando…' : 'Investigar y crear'}</button></div></div>
      </form>
    </div>
  );
}

function CombineProjectsModal({ projects, selectedIds, outputType, onToggle, onOutputTypeChange, onSubmit, onClose }: {
  projects: Project[];
  selectedIds: string[];
  outputType: 'flow' | 'document' | 'presentation';
  onToggle: (id: string) => void;
  onOutputTypeChange: (type: 'flow' | 'document' | 'presentation') => void;
  onSubmit: () => void;
  onClose: () => void;
}) {
  return <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.currentTarget === event.target) onClose(); }}><section className="project-modal combine-projects-modal" role="dialog" aria-modal="true" aria-labelledby="combine-title"><div className="modal-head"><div><span className="section-kicker">Ecosistema de trabajo</span><h2 id="combine-title">Combinar proyectos</h2><p className="ai-builder-intro">Selecciona proyectos y conviértelos en un resultado nuevo. Los originales no se modifican.</p></div><button type="button" className="icon-button" onClick={onClose} aria-label="Cerrar"><Icon name="close" /></button></div><span className="field-label">1. Elige qué proyectos quieres unir</span><div className="combine-project-list">{projects.map((project) => <label className="combine-project-option" key={project.id}><input type="checkbox" checked={selectedIds.includes(project.id)} onChange={() => onToggle(project.id)} /><span><strong>{project.name}</strong><small>{typeFor(project.type).label} · {project.nodes.length} elementos</small></span></label>)}</div><span className="field-label">2. Decide qué quieres obtener</span><div className="combine-output-grid">{([['flow', 'Mapa / flujo', 'Un lienzo con todos los bloques'], ['document', 'Documento', 'Un texto ordenado por proyecto'], ['presentation', 'Presentación', 'Una diapositiva por proyecto']] as const).map(([value, label, description]) => <button type="button" className={`combine-output-option ${outputType === value ? 'is-active' : ''}`} key={value} onClick={() => onOutputTypeChange(value)}><strong>{label}</strong><small>{description}</small></button>)}</div><div className="modal-foot"><span>{selectedIds.length} seleccionados · puedes editar el resultado después</span><div><button type="button" className="secondary-button" onClick={onClose}>Cancelar</button><button type="button" className="primary-button" onClick={onSubmit} disabled={selectedIds.length < 2}>Combinar ahora</button></div></div></section></div>;
}
