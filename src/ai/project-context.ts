import type { ConversationCitation, ConversationScope } from '../domain/conversations';
import type {
  BoardCard,
  DocumentPage,
  Project,
  Slide,
  TimelineItem,
} from '../domain/model';

export type ProjectContextOptions = {
  maxResults?: number;
  maxChars?: number;
};

export type ProjectContextResult = {
  contextText: string;
  citations: ConversationCitation[];
};

type SearchItem = {
  projectId: string;
  projectName: string;
  label: string;
  text: string;
  nodeId?: string;
  sourceId?: string;
  order: number;
};

type RankedItem = SearchItem & { score: number };

const DEFAULT_MAX_RESULTS = 12;
const DEFAULT_MAX_CHARS = 8_000;
const MAX_EXCERPT_CHARS = 700;
const STOP_WORDS = new Set(
  'a al algo ante bajo cada como con contra cual cuando de del desde donde dos e el ella ellas ellos en entre es esa esas ese esos esta estas este estos fue ha hay la las le les lo los más me mi mis muy no nos o para por que qué se sin sobre su sus también te tiene todo un una uno unos y ya'.split(' '),
);

function normalize(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLocaleLowerCase('es-MX');
}

function terms(value: string): string[] {
  const seen = new Set<string>();
  for (const term of normalize(value).match(/[\p{L}\p{N}]{2,}/gu) ?? []) {
    if (!STOP_WORDS.has(term)) seen.add(term);
  }
  return [...seen];
}

function clean(value: unknown): string {
  return typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '';
}

function excerpt(value: string, queryTerms: string[]): string {
  const text = clean(value);
  if (text.length <= MAX_EXCERPT_CHARS) return text;
  const normalized = normalize(text);
  const position = queryTerms
    .map((term) => normalized.indexOf(term))
    .filter((index) => index >= 0)
    .sort((a, b) => a - b)[0];
  const start = Math.max(0, Math.min(position ?? 0, text.length - MAX_EXCERPT_CHARS));
  const prefix = start > 0 ? '…' : '';
  const suffix = start + MAX_EXCERPT_CHARS < text.length ? '…' : '';
  return `${prefix}${text.slice(start, start + MAX_EXCERPT_CHARS - prefix.length - suffix.length).trim()}${suffix}`;
}

function addItem(items: SearchItem[], project: Project, item: Omit<SearchItem, 'projectId' | 'projectName' | 'order'>) {
  if (!item.text.trim()) return;
  items.push({ ...item, projectId: project.id, projectName: project.name, order: items.length });
}

function collectProjectItems(project: Project): SearchItem[] {
  const items: SearchItem[] = [];
  addItem(items, project, { label: `Proyecto: ${project.name}`, text: `${project.name} ${project.type}` });

  for (const node of project.nodes) {
    addItem(items, project, {
      label: `Nodo: ${node.label}`,
      nodeId: node.id,
      text: [node.label, node.detail, node.content, node.sourceUrl].filter(Boolean).join(' '),
    });
  }
  const nodeLabels = new Map(project.nodes.map((node) => [node.id, node.label]));
  for (const edge of project.edges) {
    addItem(items, project, {
      label: `Relación: ${nodeLabels.get(edge.from) ?? edge.from} → ${nodeLabels.get(edge.to) ?? edge.to}`,
      nodeId: edge.id,
      text: [nodeLabels.get(edge.from), nodeLabels.get(edge.to), edge.label, edge.relation].filter(Boolean).join(' '),
    });
  }
  for (const source of project.sources) {
    addItem(items, project, {
      label: `Fuente: ${source.title || source.id}`,
      sourceId: source.id,
      text: [source.title, source.fragment, source.url, source.selector].filter(Boolean).join(' '),
    });
  }
  for (const page of project.pages) {
    addItem(items, project, {
      label: `Página: ${page.title}`,
      nodeId: page.id,
      text: [page.title, ...page.nodeIds.map((id) => nodeLabels.get(id) ?? id)].join(' '),
    });
  }

  const data = project.data;
  if (!data) return items;
  if (data.document) addItem(items, project, { label: 'Documento', text: data.document });
  for (const page of data.documentPages ?? []) addItem(items, project, documentPageItem(page));
  for (const slide of data.slides ?? []) addItem(items, project, slideItem(slide));
  for (const column of data.board ?? []) {
    addItem(items, project, { label: `Columna: ${column.title}`, nodeId: column.id, text: column.title });
    for (const card of column.cards) addItem(items, project, boardCardItem(column.title, card));
  }
  for (const timeline of data.timeline ?? []) addItem(items, project, timelineItem(timeline));
  if (data.matrix) {
    addItem(items, project, {
      label: 'Matriz',
      text: [...data.matrix.columns, ...Object.entries(data.matrix.cells).flatMap(([row, cells]) => [row, ...Object.values(cells)])].join(' '),
    });
  }
  if (data.workspaceContent) addItem(items, project, { label: 'Contenido del espacio', text: data.workspaceContent });
  for (const page of data.workspacePages ?? []) addItem(items, project, { label: `Nota: ${page.title}`, nodeId: page.id, text: [page.title, page.content].join(' ') });
  return items;
}

function documentPageItem(page: DocumentPage): Omit<SearchItem, 'projectId' | 'projectName' | 'order'> {
  return { label: `Página de documento: ${page.title}`, nodeId: page.id, text: [page.title, page.content].join(' ') };
}

function slideItem(slide: Slide): Omit<SearchItem, 'projectId' | 'projectName' | 'order'> {
  return { label: `Diapositiva: ${slide.title}`, nodeId: slide.id, text: [slide.title, slide.body].join(' ') };
}

function boardCardItem(columnTitle: string, card: BoardCard): Omit<SearchItem, 'projectId' | 'projectName' | 'order'> {
  return { label: `Tarjeta (${columnTitle}): ${card.title}`, nodeId: card.id, text: [columnTitle, card.title, card.detail].join(' ') };
}

function timelineItem(item: TimelineItem): Omit<SearchItem, 'projectId' | 'projectName' | 'order'> {
  return { label: `Cronograma: ${item.title}`, nodeId: item.id, text: [item.title, item.date, item.detail, item.duration].filter(Boolean).join(' ') };
}

function rank(item: SearchItem, queryTerms: string[]): number {
  const haystack = normalize(item.text);
  const label = normalize(item.label);
  const matches = queryTerms.filter((term) => haystack.includes(term));
  if (!matches.length) return 0;
  const uniqueMatches = new Set(matches).size;
  const exactLabelMatches = queryTerms.filter((term) => label.includes(term)).length;
  const phrase = normalize(item.text).includes(normalize(queryTerms.join(' '))) ? 2 : 0;
  return uniqueMatches * 10 + matches.length + exactLabelMatches * 4 + phrase;
}

function boundedInteger(value: number | undefined, fallback: number): number {
  return Number.isFinite(value) && (value as number) > 0 ? Math.floor(value as number) : fallback;
}

function citationFor(item: RankedItem, queryTerms: string[]): ConversationCitation {
  return {
    projectId: item.projectId,
    label: `${item.projectName} · ${item.label}`,
    ...(item.sourceId ? { sourceId: item.sourceId } : {}),
    ...(item.nodeId ? { nodeId: item.nodeId } : {}),
    excerpt: excerpt(item.text, queryTerms),
  };
}

export function retrieveProjectContext(
  question: string,
  projects: Project[],
  scope: ConversationScope,
  options: ProjectContextOptions = {},
): ProjectContextResult {
  if (scope.mode === 'general') return { contextText: '', citations: [] };
  const queryTerms = terms(question);
  if (!queryTerms.length) return { contextText: '', citations: [] };

  const allowedIds = scope.mode === 'selected-projects' ? new Set(scope.projectIds) : null;
  const items = projects
    .filter((project) => !allowedIds || allowedIds.has(project.id))
    .flatMap(collectProjectItems)
    .map((item) => ({ ...item, score: rank(item, queryTerms) }))
    .filter((item) => item.score > 0)
    .sort((a, b) => b.score - a.score || a.order - b.order || a.projectId.localeCompare(b.projectId));

  const maxResults = boundedInteger(options.maxResults, DEFAULT_MAX_RESULTS);
  const maxChars = boundedInteger(options.maxChars, DEFAULT_MAX_CHARS);
  const selected: RankedItem[] = [];
  const selectedLines: string[] = [];
  let usedChars = 0;
  for (const item of items) {
    if (selected.length >= maxResults) break;
    const citationNumber = selected.length + 1;
    const prefix = `[${citationNumber}] ${item.projectName} · ${item.label}: `;
    const line = `${prefix}${excerpt(item.text, queryTerms)}`;
    const separator = selected.length ? 1 : 0;
    if (usedChars + separator + line.length > maxChars) {
      if (selected.length > 0) continue;
      const availableExcerptChars = maxChars - prefix.length;
      if (availableExcerptChars <= 0) break;
      selected.push(item);
      selectedLines.push(`${prefix}${excerpt(item.text, queryTerms).slice(0, availableExcerptChars)}`);
      break;
    }
    selected.push(item);
    selectedLines.push(line);
    usedChars += separator + line.length;
  }

  return {
    contextText: selectedLines.join('\n'),
    citations: selected.map((item) => citationFor(item, queryTerms)),
  };
}
