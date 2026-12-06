import { createLocalId } from './ids';

export type ConversationScope = {
  mode: 'all-projects' | 'selected-projects' | 'general';
  projectIds: string[];
};

export type ConversationCitation = {
  projectId: string;
  label: string;
  sourceId?: string;
  nodeId?: string;
  excerpt?: string;
};

export type CitationCheck = {
  claim: string;
  citations: number[];
  status: 'matched' | 'review' | 'missing' | 'unavailable';
};

export type ConversationMessage = {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  createdAt: number;
  status?: 'complete' | 'generating' | 'error';
  scope?: ConversationScope;
  citations?: ConversationCitation[];
  citationChecks?: CitationCheck[];
};

export type ChatConversation = {
  schemaVersion: 1;
  id: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  scope: ConversationScope;
  draft?: string;
  messages: ConversationMessage[];
};

const MAX_MESSAGES = 5_000;
const MAX_PROJECT_IDS = 2_000;
const MAX_CITATIONS_PER_MESSAGE = 200;
const MAX_CITATION_CHECKS = 100;
const MAX_CLAIM_LENGTH = 2_000;
const MAX_TEXT_LENGTH = 250_000;

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value));
}

function uniqueStrings(value: unknown, maxItems: number): string[] | null {
  if (!Array.isArray(value) || value.length > maxItems) return null;
  const values: string[] = [];
  for (const item of value) {
    if (typeof item !== 'string' || !item.trim() || item.length > 200) return null;
    if (!values.includes(item)) values.push(item);
  }
  return values;
}

function normalizeScope(value: unknown): ConversationScope | null {
  if (!isRecord(value)) return null;
  const mode = value.mode;
  if (mode !== 'all-projects' && mode !== 'selected-projects' && mode !== 'general') return null;
  const projectIds = uniqueStrings(value.projectIds, MAX_PROJECT_IDS);
  return projectIds ? { mode, projectIds } : null;
}

function normalizeCitation(value: unknown): ConversationCitation | null {
  if (!isRecord(value) || typeof value.projectId !== 'string' || !value.projectId.trim() || typeof value.label !== 'string' || !value.label.trim()) return null;
  if (value.projectId.length > 200 || value.label.length > 500) return null;
  const citation: ConversationCitation = { projectId: value.projectId, label: value.label };
  for (const key of ['sourceId', 'nodeId', 'excerpt'] as const) {
    const item = value[key];
    if (item === undefined) continue;
    if (typeof item !== 'string' || item.length > (key === 'excerpt' ? MAX_TEXT_LENGTH : 200)) return null;
    citation[key] = item;
  }
  return citation;
}

function normalizeCitationCheck(value: unknown): CitationCheck | null {
  if (!isRecord(value) || typeof value.claim !== 'string' || !value.claim.trim() || value.claim.length > MAX_CLAIM_LENGTH) return null;
  if (value.status !== 'matched' && value.status !== 'review' && value.status !== 'missing' && value.status !== 'unavailable') return null;
  if (!Array.isArray(value.citations) || value.citations.length > MAX_CITATIONS_PER_MESSAGE) return null;
  const citations: number[] = [];
  for (const citation of value.citations) {
    if (!Number.isInteger(citation) || (citation as number) < 1 || (citation as number) > MAX_CITATIONS_PER_MESSAGE) return null;
    if (!citations.includes(citation as number)) citations.push(citation as number);
  }
  return { claim: value.claim, citations, status: value.status };
}

function normalizeMessage(value: unknown): ConversationMessage | null {
  if (!isRecord(value) || typeof value.id !== 'string' || !value.id.trim() || value.id.length > 200) return null;
  if (value.role !== 'user' && value.role !== 'assistant') return null;
  if (typeof value.content !== 'string' || value.content.length > MAX_TEXT_LENGTH || !Number.isFinite(value.createdAt)) return null;
  if (value.status !== undefined && value.status !== 'complete' && value.status !== 'generating' && value.status !== 'error') return null;
  let scope: ConversationScope | undefined;
  if (value.scope !== undefined) {
    const normalizedScope = normalizeScope(value.scope);
    if (!normalizedScope) return null;
    scope = normalizedScope;
  }
  let citations: ConversationCitation[] | undefined;
  if (value.citations !== undefined) {
    if (!Array.isArray(value.citations) || value.citations.length > MAX_CITATIONS_PER_MESSAGE) return null;
    citations = [];
    for (const item of value.citations) {
      const citation = normalizeCitation(item);
      if (!citation) return null;
      citations.push(citation);
    }
  }
  let citationChecks: CitationCheck[] | undefined;
  if (value.citationChecks !== undefined) {
    if (!Array.isArray(value.citationChecks) || value.citationChecks.length > MAX_CITATION_CHECKS) return null;
    citationChecks = [];
    for (const item of value.citationChecks) {
      const check = normalizeCitationCheck(item);
      if (!check) return null;
      citationChecks.push(check);
    }
  }
  return {
    id: value.id,
    role: value.role,
    content: value.content,
    createdAt: Number(value.createdAt),
    ...(value.status ? { status: value.status } : {}),
    ...(scope ? { scope } : {}),
    ...(citations ? { citations } : {}),
    ...(citationChecks ? { citationChecks } : {}),
  };
}

export function normalizeChatConversation(value: unknown): ChatConversation | null {
  if (!isRecord(value) || value.schemaVersion !== 1) return null;
  if (typeof value.id !== 'string' || !value.id.trim() || value.id.length > 200) return null;
  if (typeof value.title !== 'string' || value.title.length > 500) return null;
  if (value.draft !== undefined && (typeof value.draft !== 'string' || value.draft.length > MAX_TEXT_LENGTH)) return null;
  if (!Number.isFinite(value.createdAt) || !Number.isFinite(value.updatedAt) || !isRecord(value.scope)) return null;
  const scope = normalizeScope(value.scope);
  if (!scope || !Array.isArray(value.messages) || value.messages.length > MAX_MESSAGES) return null;
  const messages: ConversationMessage[] = [];
  for (const item of value.messages) {
    const message = normalizeMessage(item);
    if (!message) return null;
    messages.push(message);
  }
  return {
    schemaVersion: 1,
    id: value.id,
    title: value.title,
    createdAt: Number(value.createdAt),
    updatedAt: Number(value.updatedAt),
    scope,
    ...(typeof value.draft === 'string' && value.draft ? { draft: value.draft } : {}),
    messages,
  };
}

export function mergeChatConversations(existing: ChatConversation[], incoming: unknown[]): ChatConversation[] {
  const byId = new Map<string, ChatConversation>();
  for (const value of [...existing, ...incoming]) {
    const conversation = normalizeChatConversation(value);
    if (!conversation) continue;
    const current = byId.get(conversation.id);
    if (!current || conversation.updatedAt > current.updatedAt) byId.set(conversation.id, conversation);
  }
  return [...byId.values()].sort((left, right) => right.updatedAt - left.updatedAt || right.createdAt - left.createdAt);
}

/** Convierte en error las respuestas que quedaron generando al cerrar una sesión. */
export function recoverInterruptedConversations(
  conversations: ChatConversation[],
  now = Date.now(),
  activeGeneratingMessageIds: ReadonlySet<string> = new Set(),
): ChatConversation[] {
  return conversations.map((conversation) => {
    let recovered = false;
    const messages = conversation.messages.map((message) => {
      if (message.status !== 'generating' || activeGeneratingMessageIds.has(message.id)) return message;
      recovered = true;
      return { ...message, status: 'error' as const };
    });
    if (!recovered) return conversation;
    return { ...conversation, updatedAt: nextConversationUpdatedAt(conversation, now), messages };
  });
}

export function createChatConversation(now = Date.now()): ChatConversation {
  return {
    schemaVersion: 1,
    id: createLocalId('conversation'),
    title: 'Nueva conversación',
    createdAt: now,
    updatedAt: now,
    scope: { mode: 'all-projects', projectIds: [] },
    messages: [],
  };
}

export function hasConversationMessages(conversation: ChatConversation): boolean {
  return conversation.messages.length > 0;
}

export function hasConversationContent(conversation: ChatConversation): boolean {
  return hasConversationMessages(conversation)
    || Boolean(conversation.draft?.trim())
    || conversation.scope.mode !== 'all-projects'
    || conversation.scope.projectIds.length > 0;
}

export function nextConversationUpdatedAt(conversation: ChatConversation, now = Date.now()): number {
  return Math.max(now, conversation.updatedAt + 1);
}

export function appendConversationMessage(
  conversation: ChatConversation,
  message: ConversationMessage,
  updatedAt = Date.now(),
): ChatConversation {
  const normalized = normalizeChatConversation({
    ...conversation,
    ...(message.role === 'user' ? { draft: '' } : {}),
    title: conversation.messages.length === 0 && message.role === 'user'
      ? (message.content.trim().slice(0, 80) || 'Nueva conversación')
      : conversation.title,
    updatedAt: nextConversationUpdatedAt(conversation, updatedAt),
    messages: [...conversation.messages, message],
  });
  if (!normalized) throw new Error('No se pudo validar la conversación antes de guardarla.');
  return normalized;
}
