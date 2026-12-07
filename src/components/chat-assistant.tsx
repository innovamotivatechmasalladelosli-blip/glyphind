import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { appendConversationMessage, createChatConversation, hasConversationContent, nextConversationUpdatedAt, recoverInterruptedConversations, type ChatConversation, type CitationCheck, type ConversationMessage, type ConversationScope } from '../domain/conversations';
import { createLocalId } from '../domain/ids';
import type { Project } from '../domain/model';
import { retrieveProjectContextSemantically } from '../ai/project-context';
import { buildLocalChatPrompt } from '../ai/chat-prompt';
import { citationChecksUnavailable, reviewAnswerCitations } from '../ai/citation-review';
import { guardProjectAnswer, priorMessageWithinScope, projectQuestionRequiresEvidence, projectQuestionScopeReply } from '../ai/project-answer-guard';
import type { ContextEmbeddingProgress } from '../ai/context-embeddings';
import { isLocalChatModelReady, prepareLocalChatModel, streamLocalChat, type LocalChatMessage, type LocalChatProgress } from '../ai/localChat';
import { DEFAULT_LOCAL_SERVER_URL, listLocalServerModels, normalizeLocalServerUrl, readLocalServerSettings, saveLocalServerSettings, streamLocalServerChat } from '../ai/local-server';
import { clearCloudflareChatToken, CLOUDFLARE_CHAT_MAX_TOKENS, CLOUDFLARE_CHAT_MODEL_ID, inspectCloudflareChatWorker, readCloudflareChatToken, readCloudflareChatUrl, saveCloudflareChatToken, saveCloudflareChatUrl, streamCloudflareChat } from '../ai/cloudflare-chat';
import { CloudflareChatConsent } from './cloudflare-chat-consent';
import { ConversationAutosaver, type ConversationSaveStatus } from '../storage/conversation-autosave';
import { conversationRepository } from '../storage/conversations';
import { persistWorkspaceRecoverySnapshot } from '../storage/workspace';

type Props = {
  projects: Project[];
  onClose: () => void;
  onOpenProject: (projectId: string) => void;
};

type SaveState = 'loading' | 'clean' | ConversationSaveStatus;

type ModelState = 'idle' | 'loading' | 'ready' | 'error';
type ChatBackend = 'browser' | 'server' | 'cloudflare';
type PendingCloudConsent = {
  conversationId: string;
  question: string;
  scope: ConversationScope;
  prompt: LocalChatMessage[];
  context: Awaited<ReturnType<typeof retrieveProjectContextSemantically>>;
  requiresEvidence: boolean;
};

function AssistantIcon({ name, size = 16 }: { name: 'spark' | 'plus' | 'close' | 'trash' | 'arrow'; size?: number }) {
  const paths = {
    spark: 'm12 3 1.2 5.8L19 10l-5.8 1.2L12 17l-1.2-5.8L5 10l5.8-1.2zM19 16l.5 2.5L22 19l-2.5.5L19 22l-.5-2.5L16 19l2.5-.5z',
    plus: 'M12 5v14M5 12h14',
    close: 'M6 6l12 12M18 6 6 18',
    trash: 'M5 7h14M10 11v5M14 11v5M7 7l1 13h8l1-13M9 7V4h6v3',
    arrow: 'M5 12h13M13 6l6 6-6 6',
  };
  return <svg className="icon" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={paths[name]} /></svg>;
}

const modelProgressLabel = (progress: LocalChatProgress) => {
  if (progress.stage === 'downloading') return `Descargando ${progress.file ?? 'modelo'}${progress.progress !== undefined ? ` · ${Math.round(progress.progress)}%` : '…'}`;
  if (progress.stage === 'loading') return 'Preparando modelo local…';
  if (progress.stage === 'generating') return 'Generando respuesta local…';
  return 'Modelo listo';
};

const contextProgressLabel = (progress: ContextEmbeddingProgress) => {
  if (progress.stage === 'downloading') return `Descargando modelo semántico local${progress.progress !== undefined ? ` · ${Math.round(progress.progress)}%` : '…'}`;
  if (progress.stage === 'loading') return 'Preparando búsqueda semántica local…';
  return `Buscando y revisando contexto local${progress.progress !== undefined ? ` · ${Math.round(progress.progress)}%` : '…'}`;
};

function updateMessage(conversation: ChatConversation, messageId: string, update: (message: ConversationMessage) => ConversationMessage): ChatConversation {
  return { ...conversation, updatedAt: nextConversationUpdatedAt(conversation), messages: conversation.messages.map((message) => message.id === messageId ? update(message) : message) };
}

function normalizeConversationSearch(value: string): string {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('es-MX');
}

function conversationSearchText(conversation: ChatConversation, projects: Project[]): string {
  const projectNames = conversation.scope.mode === 'all-projects'
    ? projects.map((project) => project.name)
    : conversation.scope.mode === 'selected-projects'
      ? projects.filter((project) => conversation.scope.projectIds.includes(project.id)).map((project) => project.name)
      : [];
  return [
    conversation.title,
    conversation.draft,
    ...projectNames,
    ...conversation.messages.flatMap((message) => [message.content, ...(message.citations ?? []).flatMap((citation) => [citation.label, citation.excerpt])]),
  ].filter(Boolean).join(' ');
}

function conversationScopeLabel(conversation: ChatConversation, projectCount: number): string {
  if (conversation.scope.mode === 'general') return 'Sin contexto de proyectos';
  if (conversation.scope.mode === 'all-projects') return `Todos los proyectos (${projectCount})`;
  const count = conversation.scope.projectIds.length;
  return `${count} ${count === 1 ? 'proyecto seleccionado' : 'proyectos seleccionados'}`;
}

function conversationSaveLabel(status: ConversationSaveStatus | undefined, isPersisted: boolean): string {
  if (status === 'error') return 'Error al guardar';
  if (status === 'saving') return 'Guardando…';
  if (status === 'pending') return 'Pendiente de guardado…';
  return status === 'saved' || isPersisted ? 'Guardado' : 'Pendiente de guardado…';
}

export function ChatAssistant({ projects, onClose, onOpenProject }: Props) {
  const [conversations, setConversations] = useState<ChatConversation[]>([]);
  const [current, setCurrent] = useState<ChatConversation | null>(null);
  const [historyLoading, setHistoryLoading] = useState(true);
  const [saveStates, setSaveStates] = useState<Record<string, ConversationSaveStatus>>({});
  const [saveErrors, setSaveErrors] = useState<Record<string, string>>({});
  const [deletingConversationIds, setDeletingConversationIds] = useState<string[]>([]);
  const [modelState, setModelState] = useState<ModelState>(() => isLocalChatModelReady() ? 'ready' : 'idle');
  const [backend, setBackend] = useState<ChatBackend>('browser');
  const [serverBaseUrl, setServerBaseUrl] = useState(() => readLocalServerSettings().baseUrl || DEFAULT_LOCAL_SERVER_URL);
  const [serverModel, setServerModel] = useState(() => readLocalServerSettings().model);
  const [serverModels, setServerModels] = useState<string[]>([]);
  const [serverConnected, setServerConnected] = useState(false);
  const [serverBusy, setServerBusy] = useState(false);
  const [serverError, setServerError] = useState('');
  const [cloudflareUrl, setCloudflareUrl] = useState(() => readCloudflareChatUrl());
  const [cloudflareToken, setCloudflareToken] = useState(() => readCloudflareChatToken());
  const [cloudflareConnected, setCloudflareConnected] = useState(false);
  const [cloudflareBusy, setCloudflareBusy] = useState(false);
  const [cloudflareError, setCloudflareError] = useState('');
  const [cloudConsent, setCloudConsent] = useState<PendingCloudConsent | null>(null);
  const [cloudSending, setCloudSending] = useState(false);
  const [modelProgress, setModelProgress] = useState('');
  const [modelError, setModelError] = useState('');
  const [error, setError] = useState('');
  const [conversationSearch, setConversationSearch] = useState('');
  const [busy, setBusy] = useState(false);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const projectsRef = useRef(projects);
  projectsRef.current = projects;
  const persistedUpdatedAtRef = useRef(new Map<string, number>());
  const activeGeneratingMessageIdsRef = useRef(new Set<string>());
  const dialogRef = useRef<HTMLElement | null>(null);
  const closeButtonRef = useRef<HTMLButtonElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const busyRef = useRef(busy);
  busyRef.current = busy;
  const closeAssistantRef = useRef<() => Promise<void>>(async () => undefined);
  const autosaver = useMemo(() => new ConversationAutosaver(
    async (conversation) => {
      await conversationRepository.save(conversation);
      const savedConversations = await conversationRepository.list();
      await persistWorkspaceRecoverySnapshot(projectsRef.current, savedConversations);
      persistedUpdatedAtRef.current.set(conversation.id, conversation.updatedAt);
    },
    500,
    (saveError, conversationId) => {
      setSaveErrors((items) => ({ ...items, [conversationId]: saveError instanceof Error ? saveError.message : 'No se pudo guardar esta conversación.' }));
    },
    (conversationId, status) => {
      setSaveStates((items) => ({ ...items, [conversationId]: status }));
      if (status !== 'error') setSaveErrors((items) => {
        if (!(conversationId in items)) return items;
        const next = { ...items };
        delete next[conversationId];
        return next;
      });
    },
  ), []);

  useEffect(() => {
    let mounted = true;
    conversationRepository.list().then((items) => {
      if (!mounted) return;
      const recoveredItems = recoverInterruptedConversations(items, Date.now(), activeGeneratingMessageIdsRef.current);
      const recovered = recoveredItems.filter((conversation, index) => conversation !== items[index]);
      setConversations(recoveredItems);
      setCurrent(recoveredItems[0] ?? createChatConversation());
      items.forEach((conversation) => persistedUpdatedAtRef.current.set(conversation.id, conversation.updatedAt));
      setSaveStates(Object.fromEntries(items.map((conversation) => [conversation.id, 'saved' as const])));
      recovered.forEach((conversation) => autosaver.schedule(conversation));
      setHistoryLoading(false);
    }).catch(() => {
      if (!mounted) return;
      const fresh = createChatConversation();
      setCurrent(fresh);
      setHistoryLoading(false);
      setError('No se pudo leer el historial local. Aún puedes iniciar una conversación nueva.');
    });
    return () => {
      mounted = false;
      void autosaver.flush().catch(() => undefined);
    };
  }, [autosaver]);

  useEffect(() => {
    if (!current) return;
    const alreadyPersistedAt = persistedUpdatedAtRef.current.get(current.id);
    if (!hasConversationContent(current) && alreadyPersistedAt === undefined) {
      autosaver.cancel(current.id);
      return;
    }
    if (alreadyPersistedAt === current.updatedAt) return;
    autosaver.schedule(current);
    setConversations((items) => {
      const next = [current, ...items.filter((item) => item.id !== current.id)];
      return next.sort((left, right) => right.updatedAt - left.updatedAt);
    });
  }, [current, autosaver]);

  useEffect(() => {
    const flushPending = () => { void autosaver.flush().catch(() => undefined); };
    const flushWhenHidden = () => { if (document.visibilityState === 'hidden') flushPending(); };
    window.addEventListener('pagehide', flushPending);
    document.addEventListener('visibilitychange', flushWhenHidden);
    return () => {
      window.removeEventListener('pagehide', flushPending);
      document.removeEventListener('visibilitychange', flushWhenHidden);
    };
  }, [autosaver]);

  useEffect(() => {
    if (current?.messages.length) messagesEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [current?.messages.length, current?.messages[current.messages.length - 1]?.content]);

  const startNewConversation = () => {
    if (busy) return;
    setError('');
    setCurrent(createChatConversation());
  };

  const selectConversation = (conversation: ChatConversation) => {
    if (busy) return;
    setError('');
    setCurrent(conversation);
  };

  const updateScope = (scope: ConversationScope) => {
    setCurrent((value) => value ? { ...value, scope, updatedAt: nextConversationUpdatedAt(value) } : value);
  };

  const prepareModel = async () => {
    if (modelState === 'loading' || modelState === 'ready') return;
    setModelState('loading');
    setModelError('');
    setModelProgress('Preparando el modelo local…');
    try {
      await prepareLocalChatModel((progress) => setModelProgress(modelProgressLabel(progress)));
      setModelState('ready');
      setModelProgress('Modelo local listo; tus consultas se procesan en este dispositivo.');
    } catch (prepareError) {
      setModelState('error');
      setModelError(prepareError instanceof Error ? prepareError.message : 'No se pudo preparar el modelo local.');
      setModelProgress('');
    }
  };

  const connectLocalServer = async () => {
    if (serverBusy || busy) return;
    setServerBusy(true);
    setServerError('');
    setServerConnected(false);
    try {
      const baseUrl = normalizeLocalServerUrl(serverBaseUrl);
      const models = await listLocalServerModels(baseUrl);
      if (!models.length) throw new Error('No se encontraron modelos locales disponibles. Descarga uno en Ollama o carga uno en LM Studio y vuelve a buscar.');
      const selectedModel = models.some((model) => model.id === serverModel) ? serverModel : models[0].id;
      saveLocalServerSettings({ baseUrl, model: selectedModel });
      setServerBaseUrl(baseUrl);
      setServerModels(models.map((model) => model.id));
      setServerModel(selectedModel);
      setServerConnected(true);
        setModelProgress(`Conectado a ${selectedModel} en el servidor local configurado.`);
    } catch (connectionError) {
      setServerModels([]);
      setServerError(connectionError instanceof Error ? connectionError.message : 'No se pudo conectar con el servidor local.');
    } finally {
      setServerBusy(false);
    }
  };

  const connectCloudflareWorker = async () => {
    if (cloudflareBusy || busy) return;
    setCloudflareBusy(true);
    setCloudflareError('');
    setCloudflareConnected(false);
    try {
      const endpoint = saveCloudflareChatUrl(cloudflareUrl);
      saveCloudflareChatToken(cloudflareToken);
      const accessToken = readCloudflareChatToken();
      const info = await inspectCloudflareChatWorker(endpoint, accessToken);
      setCloudflareUrl(endpoint);
      setCloudflareConnected(true);
      setModelProgress(`Conectado a Cloudflare Workers AI · ${info.model} · la inferencia sólo ocurre después de aprobar cada prompt.`);
    } catch (connectionError) {
      setCloudflareError(connectionError instanceof Error ? connectionError.message : 'No se pudo verificar el Worker de Cloudflare.');
    } finally {
      setCloudflareBusy(false);
    }
  };

  const appendUserTurn = (conversation: ChatConversation, question: string, scope: ConversationScope) => {
    const userMessage: ConversationMessage = { id: createLocalId('message'), role: 'user', content: question, createdAt: Date.now(), scope };
    const assistantId = createLocalId('message');
    activeGeneratingMessageIdsRef.current.add(assistantId);
    const withUser = appendConversationMessage(conversation, userMessage);
    const withAssistant = appendConversationMessage(withUser, { id: assistantId, role: 'assistant', content: '', createdAt: Date.now(), status: 'generating', scope });
    setCurrent(withAssistant);
    return assistantId;
  };

  const finishAssistantTurn = async (
    assistantId: string,
    question: string,
    scope: ConversationScope,
    context: PendingCloudConsent['context'],
    answer: string,
    provider: ChatBackend,
  ) => {
    const finalAnswer = answer.trim() || 'No pude producir una respuesta útil con el contexto disponible. Intenta reformular la pregunta.';
    let citationChecks: CitationCheck[] | undefined;
    if (context.citations.length && context.retrievalMode === 'semantic') {
      try {
        citationChecks = await reviewAnswerCitations(finalAnswer, context.citations, (progress) => setModelProgress(contextProgressLabel(progress)));
      } catch {
        citationChecks = citationChecksUnavailable(finalAnswer, context.citations);
      }
    } else if (context.citations.length) {
      citationChecks = citationChecksUnavailable(finalAnswer, context.citations);
    }
    const guarded = guardProjectAnswer({ answer: finalAnswer, question, scope, projects, citations: context.citations, citationChecks: citationChecks ?? [] });
    setCurrent((conversation) => conversation ? updateMessage(conversation, assistantId, (message) => ({
      ...message,
      status: 'complete',
      citations: guarded.citations,
      citationChecks: guarded.citationChecks,
      content: guarded.answer,
    })) : conversation);
    const outcomeLabel = guarded.outcome === 'abstained'
      ? 'Me abstuve porque las fuentes del alcance no respaldaban la respuesta.'
      : guarded.outcome === 'annotated'
        ? 'Respuesta contrastada y enlazada a evidencia pertinente.'
        : provider === 'cloudflare'
          ? 'Respuesta de Cloudflare revisada; el prompt sólo se envió con tu aprobación.'
          : 'Respuesta local revisada; el contenido del proyecto no salió del dispositivo.';
    setModelProgress(`${outcomeLabel}${context.retrievalMode === 'lexical' ? ' La búsqueda semántica no estuvo disponible; se usaron coincidencias de palabras.' : ''}`);
  };

  const sendMessage = async (event: FormEvent) => {
    event.preventDefault();
    const conversation = current;
    const question = conversation?.draft?.trim() ?? '';
    if (!conversation || !question || busy || !chatReady) return;
    if (conversation.scope.mode === 'selected-projects' && !projects.some((project) => conversation.scope.projectIds.includes(project.id))) {
      setError('Selecciona al menos un proyecto disponible o cambia el alcance de la conversación.');
      return;
    }
    setError('');
    setBusy(true);
    let assistantId: string | null = null;
    let waitingForConsent = false;
    const beginTurn = () => {
      if (!assistantId) assistantId = appendUserTurn(conversation, question, conversation.scope);
      return assistantId;
    };
    try {
      const scopeReply = projectQuestionScopeReply(question, projects, conversation.scope);
      if (scopeReply) {
        const id = beginTurn();
        setCurrent((selected) => selected ? updateMessage(selected, id, (message) => ({
          ...message,
          status: 'complete',
          citations: [],
          citationChecks: [],
          content: scopeReply,
        })) : selected);
        setModelProgress('Consulta detenida por la regla local de alcance; no se recuperó contexto fuera de la selección.');
        return;
      }
      const recentProjectQuestions = conversation.messages
        .filter((message) => message.role === 'user' && message.status !== 'error' && message.content.trim() && priorMessageWithinScope(message.scope, conversation.scope))
        .slice(-2)
        .map((message) => message.content.trim());
      const contextQuery = [...recentProjectQuestions, question].join('\n');
      const context = await retrieveProjectContextSemantically(contextQuery, projects, conversation.scope, (progress) => setModelProgress(contextProgressLabel(progress)));
      const requiresEvidence = projectQuestionRequiresEvidence(question, projects, conversation.scope, context.citations.length > 0);
      if (requiresEvidence && !context.citations.length) {
        const guarded = guardProjectAnswer({ answer: '', question, scope: conversation.scope, projects, citations: [], citationChecks: [] });
        const id = beginTurn();
        setCurrent((selected) => selected ? updateMessage(selected, id, (message) => ({
          ...message,
          status: 'complete',
          citations: [],
          citationChecks: [],
          content: guarded.answer,
        })) : selected);
        setModelProgress('Me abstuve: no encontré una fuente local pertinente dentro del alcance.');
        return;
      }
      const priorMessages: LocalChatMessage[] = conversation.messages
        .filter((message) => message.status !== 'generating' && message.content.trim() && priorMessageWithinScope(message.scope, conversation.scope))
        .slice(-8)
        .map(({ role, content }) => ({ role, content }));
      const prompt = buildLocalChatPrompt({
        question,
        priorMessages,
        scope: conversation.scope,
        contextText: context.contextText,
        retrievalMode: context.retrievalMode,
      });
      if (backend === 'cloudflare') {
        setCloudConsent({ conversationId: conversation.id, question, scope: conversation.scope, prompt, context, requiresEvidence });
        setModelProgress('Contexto preparado localmente. Revisa el prompt completo; no se ha enviado a Cloudflare.');
        waitingForConsent = true;
        return;
      }
      const id = beginTurn();
      let generatedAnswer = '';
      const receiveToken = (token: string) => {
        generatedAnswer += token;
        if (!requiresEvidence) {
          setCurrent((selected) => selected ? updateMessage(selected, id, (message) => ({ ...message, content: message.content + token })) : selected);
        }
      };
      if (backend === 'browser') {
        await streamLocalChat(prompt, receiveToken, (progress) => {
          if (progress.stage === 'generating') setModelProgress(modelProgressLabel(progress));
        });
      } else if (backend === 'server') {
        setModelProgress(`Generando con ${serverModel} en el servidor local configurado…`);
        await streamLocalServerChat(serverBaseUrl, serverModel, prompt, receiveToken);
      }
      await finishAssistantTurn(id, question, conversation.scope, context, generatedAnswer, backend);
    } catch (generationError) {
      const message = generationError instanceof Error ? generationError.message : 'No se pudo generar la respuesta.';
      setError(message);
      if (backend === 'browser' && !isLocalChatModelReady()) {
        setModelState('error');
        setModelError('El modelo local dejó de estar disponible. Vuelve a preparar el chat para reintentarlo.');
        setModelProgress('');
      }
      if (assistantId) setCurrent((selected) => selected ? updateMessage(selected, assistantId as string, (item) => ({ ...item, status: 'error', content: item.content || 'No se pudo generar una respuesta. Puedes volver a intentarlo.' })) : selected);
    } finally {
      if (!waitingForConsent) {
        if (assistantId) activeGeneratingMessageIdsRef.current.delete(assistantId);
        setBusy(false);
      }
    }
  };

  const cancelCloudSend = () => {
    if (cloudSending) return;
    setCloudConsent(null);
    setBusy(false);
    setModelProgress('Envío cancelado; no se envió contenido a Cloudflare.');
  };

  const confirmCloudSend = async () => {
    const pendingConsent = cloudConsent;
    const conversation = current;
    if (!pendingConsent || !conversation || conversation.id !== pendingConsent.conversationId || cloudSending || !cloudflareConnected) return;
    setCloudSending(true);
    setError('');
    const assistantId = appendUserTurn(conversation, pendingConsent.question, pendingConsent.scope);
    let generatedAnswer = '';
    const receiveToken = (token: string) => {
      generatedAnswer += token;
      if (!pendingConsent.requiresEvidence) {
        setCurrent((selected) => selected ? updateMessage(selected, assistantId, (message) => ({ ...message, content: message.content + token })) : selected);
      }
    };
    setModelProgress(`Enviando una vez a Cloudflare · ${CLOUDFLARE_CHAT_MODEL_ID}…`);
    try {
      await streamCloudflareChat(cloudflareUrl, cloudflareToken, pendingConsent.prompt, receiveToken);
      await finishAssistantTurn(assistantId, pendingConsent.question, pendingConsent.scope, pendingConsent.context, generatedAnswer, 'cloudflare');
    } catch (generationError) {
      const message = generationError instanceof Error ? generationError.message : 'No se pudo completar la solicitud Cloudflare.';
      setError(message);
      setModelProgress('La solicitud Cloudflare falló; no hubo fallback automático. Se conserva la respuesta parcial si la hubo.');
      setCurrent((selected) => selected ? updateMessage(selected, assistantId, (item) => ({
        ...item,
        status: 'error',
        content: item.content || generatedAnswer || 'No se pudo generar una respuesta. Puedes volver a intentarlo con una nueva aprobación.',
      })) : selected);
    } finally {
      activeGeneratingMessageIdsRef.current.delete(assistantId);
      setCloudConsent(null);
      setCloudSending(false);
      setBusy(false);
    }
  };

  const removeConversation = async (conversation: ChatConversation) => {
    if (busy || deletingConversationIds.includes(conversation.id) || !window.confirm(`¿Eliminar la conversación «${conversation.title}» de este dispositivo?`)) return;
    setDeletingConversationIds((items) => [...items, conversation.id]);
    try {
      await autosaver.cancelAndWait(conversation.id);
      await conversationRepository.delete(conversation.id);
      const remaining = await conversationRepository.list();
      await persistWorkspaceRecoverySnapshot(projectsRef.current, remaining);
      persistedUpdatedAtRef.current.delete(conversation.id);
      setSaveStates((items) => { const next = { ...items }; delete next[conversation.id]; return next; });
      setSaveErrors((items) => { const next = { ...items }; delete next[conversation.id]; return next; });
      setConversations(remaining);
      setCurrent((selected) => selected?.id === conversation.id ? (remaining[0] ?? createChatConversation()) : selected);
    } catch (deleteError) {
      setError(deleteError instanceof Error ? deleteError.message : 'No se pudo eliminar la conversación.');
    } finally {
      setDeletingConversationIds((items) => items.filter((id) => id !== conversation.id));
    }
  };

  const closeAssistant = async () => {
    if (busy || deletingConversationIds.length > 0) return;
    try { await autosaver.flush(); } catch { /* El error de guardado ya es visible en el panel. */ }
    onClose();
  };
  closeAssistantRef.current = closeAssistant;

  useEffect(() => {
    previousFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    closeButtonRef.current?.focus();
    const handleDialogKeyDown = (event: KeyboardEvent) => {
      const dialog = dialogRef.current;
      if (!dialog) return;
      if (document.querySelector('.cloudflare-chat-consent-modal')) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        if (!busyRef.current) void closeAssistantRef.current();
        return;
      }
      if (event.key !== 'Tab') return;
      const focusable = [...dialog.querySelectorAll<HTMLElement>('a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])')]
        .filter((element) => element.getAttribute('aria-hidden') !== 'true');
      if (!focusable.length) { event.preventDefault(); dialog.focus(); return; }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (!dialog.contains(document.activeElement)) { event.preventDefault(); first.focus(); }
      else if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    };
    document.addEventListener('keydown', handleDialogKeyDown);
    return () => {
      document.removeEventListener('keydown', handleDialogKeyDown);
      previousFocusRef.current?.focus();
    };
  }, []);

  const currentMessages = current?.messages ?? [];
  const currentDraft = current?.draft ?? '';
  const searchTerms = normalizeConversationSearch(conversationSearch).trim().split(/\s+/).filter(Boolean);
  const visibleConversations = useMemo(() => conversations.filter((conversation) => {
    const searchable = normalizeConversationSearch(conversationSearchText(conversation, projects));
    return searchTerms.every((term) => searchable.includes(term));
  }), [conversations, conversationSearch, projects]);
  const scopeLabel = current?.scope.mode === 'all-projects' ? `Todos los proyectos (${projects.length})` : current?.scope.mode === 'selected-projects' ? `${current.scope.projectIds.length} proyectos seleccionados` : 'Chat general';
  const currentSaveState: SaveState = !current || historyLoading
    ? 'loading'
    : !hasConversationContent(current) && !persistedUpdatedAtRef.current.has(current.id)
      ? 'clean'
      : saveStates[current.id] ?? 'pending';
  const currentSaveLabel = currentSaveState === 'loading' ? 'Cargando historial…'
    : currentSaveState === 'clean' ? 'Sin cambios por guardar'
      : currentSaveState === 'pending' ? 'Pendiente de guardado…'
        : currentSaveState === 'saving' ? 'Guardando…'
          : currentSaveState === 'saved' ? 'Guardado en este dispositivo'
            : 'No se pudo guardar';
  const currentSaveError = current ? saveErrors[current.id] : undefined;
  const currentIsDeleting = Boolean(current && deletingConversationIds.includes(current.id));
  const missingProjectIds = current?.scope.mode === 'selected-projects'
    ? current.scope.projectIds.filter((id) => !projects.some((project) => project.id === id))
    : [];
  const chatReady = backend === 'browser'
    ? modelState === 'ready'
    : backend === 'server'
      ? serverConnected && Boolean(serverModel) && serverModels.includes(serverModel)
      : cloudflareConnected && Boolean(cloudflareUrl && cloudflareToken);

  return (
    <div className="chat-assistant-backdrop" role="presentation" onMouseDown={(event) => { if (event.currentTarget === event.target) void closeAssistant(); }}>
      <section ref={dialogRef} className="chat-assistant" role="dialog" aria-modal="true" aria-labelledby="chat-assistant-title" tabIndex={-1}>
        <header className="chat-assistant-header">
          <div className="chat-assistant-brand"><span className="chat-assistant-mark"><AssistantIcon name="spark" size={17} /></span><div><span className="section-kicker">Glyphind · asistente de proyectos</span><h2 id="chat-assistant-title">Chat general</h2></div></div>
          <div className="chat-assistant-head-actions"><span className="chat-local-badge"><i /> Local por defecto</span><button ref={closeButtonRef} className="icon-button" onClick={() => void closeAssistant()} disabled={busy || deletingConversationIds.length > 0} aria-label="Cerrar asistente"><AssistantIcon name="close" size={16} /></button></div>
        </header>

        <div className="chat-assistant-layout">
          <aside className="chat-history" aria-label="Historial de conversaciones">
            <div className="chat-history-actions">
              <button className="chat-new-button" onClick={startNewConversation} disabled={busy}><AssistantIcon name="plus" size={14} /> Nueva conversación</button>
              <label className="chat-history-search"><span aria-hidden="true">⌕</span><input type="search" aria-label="Buscar en conversaciones guardadas" placeholder="Buscar conversaciones…" value={conversationSearch} onChange={(event) => setConversationSearch(event.target.value)} /></label>
            </div>
            <div className="chat-history-title"><span>Conversaciones</span><small>{conversationSearch ? `${visibleConversations.length}/${conversations.length}` : conversations.length}</small></div>
            <div className="chat-history-list">
              {visibleConversations.map((conversation) => {
                const displayTitle = conversation.title === 'Nueva conversación' && conversation.draft?.trim() ? conversation.draft.trim().slice(0, 80) : conversation.title || 'Nueva conversación';
                const saveLabel = conversationSaveLabel(saveStates[conversation.id], persistedUpdatedAtRef.current.has(conversation.id));
                return (
                <div className={`chat-history-row ${current?.id === conversation.id ? 'is-active' : ''}`} key={conversation.id}>
                  <button onClick={() => selectConversation(conversation)} disabled={busy || deletingConversationIds.includes(conversation.id)} title={displayTitle} aria-pressed={current?.id === conversation.id}>
                    <strong>{displayTitle}</strong>
                    <small>{conversation.messages.length ? `${conversation.messages.length} mensajes` : conversation.draft ? 'Borrador sin enviar' : 'Sin mensajes'} · {conversationScopeLabel(conversation, projects.length)}</small>
                    <small className={`chat-history-save is-${saveStates[conversation.id] ?? (persistedUpdatedAtRef.current.has(conversation.id) ? 'saved' : 'pending')}`}>{saveLabel} · {new Date(conversation.updatedAt).toLocaleDateString('es-MX')}</small>
                  </button>
                  <button className="chat-delete-button" onClick={() => void removeConversation(conversation)} disabled={busy || deletingConversationIds.includes(conversation.id)} aria-label={`Eliminar ${displayTitle}`} title="Eliminar conversación"><AssistantIcon name="trash" size={13} /></button>
                </div>
              );})}
              {conversations.length === 0 && <p className="chat-history-empty">Tus chats se guardarán en este dispositivo.</p>}
              {conversations.length > 0 && visibleConversations.length === 0 && <p className="chat-history-empty">No hay conversaciones que coincidan con «{conversationSearch}».</p>}
            </div>
            <div className="chat-history-foot">Historial local · cada conversación se guarda automáticamente en este dispositivo.</div>
          </aside>

          <div className="chat-main">
            <div className="chat-scroll-region">
            <section className="chat-scope" aria-label="Alcance del asistente">
              <div className="chat-scope-topline"><label htmlFor="chat-scope-select">Contexto</label><select id="chat-scope-select" value={current?.scope.mode ?? 'all-projects'} disabled={!current || busy || currentIsDeleting} onChange={(event) => updateScope({ mode: event.target.value as ConversationScope['mode'], projectIds: event.target.value === 'selected-projects' ? current?.scope.projectIds ?? [] : [] })}><option value="all-projects">Todos los proyectos</option><option value="selected-projects">Elegir proyectos</option><option value="general">Chat general, sin proyectos</option></select><span>{scopeLabel}</span></div>
              {current?.scope.mode === 'selected-projects' && <div className="chat-project-picker" aria-label="Proyectos incluidos">{projects.length ? projects.map((project) => <label key={project.id}><input type="checkbox" checked={current.scope.projectIds.includes(project.id)} disabled={busy || currentIsDeleting} onChange={() => updateScope({ mode: 'selected-projects', projectIds: current.scope.projectIds.includes(project.id) ? current.scope.projectIds.filter((id) => id !== project.id) : [...current.scope.projectIds, project.id] })} /><span>{project.name}</span></label>) : <span>No hay proyectos todavía.</span>}</div>}
              {missingProjectIds.length > 0 && <p className="chat-scope-warning" role="status">{missingProjectIds.length} {missingProjectIds.length === 1 ? 'proyecto seleccionado ya no está disponible' : 'proyectos seleccionados ya no están disponibles'}. No se usarán como contexto. <button type="button" disabled={busy || currentIsDeleting} onClick={() => { if (current) updateScope({ mode: 'selected-projects', projectIds: current.scope.projectIds.filter((id) => !missingProjectIds.includes(id)) }); }}>Quitar del alcance</button></p>}
              <details className="chat-privacy-details">
                <summary>Privacidad, modelo y guardado</summary>
                <p className="chat-privacy-note">{backend === 'browser' ? <><strong>Modelo del navegador:</strong> mensajes y proyectos se procesan en este dispositivo. La primera consulta sobre proyectos puede descargar el modelo semántico local; sus textos no se envían y los pesos se reutilizan desde la caché.</> : backend === 'server' ? <><strong>Servidor local configurado:</strong> la consulta y el contexto seleccionado se envían por la URL HTTPS elegida a ese equipo, donde corre el modelo. El historial y los borradores se autoguardan en este teléfono y no se sincronizan automáticamente con la computadora.</> : <><strong>Cloudflare Workers AI:</strong> el prompt se prepara localmente y no se envía al verificar conexión. Cada solicitud muestra el prompt completo y requiere una aprobación nueva; el destino se identifica antes de enviar. La clave de acceso queda sólo en sessionStorage de esta pestaña, no en las conversaciones ni en localStorage.</>} El alcance elegido se guarda con esta conversación.</p>
              </details>
            </section>

            <div className="chat-model-provider">
              <label htmlFor="chat-provider-select">Motor de respuesta</label>
              <select id="chat-provider-select" value={backend} disabled={busy || currentIsDeleting} onChange={(event) => { setBackend(event.target.value as ChatBackend); setError(''); setModelProgress(''); }}>
                <option value="browser">Modelo integrado en el navegador · Qwen 0.5B</option>
                <option value="server">Ollama / LM Studio en este equipo o en la red</option>
                <option value="cloudflare">Cloudflare Workers AI · Llama 3.3 70B (por envío aprobado)</option>
              </select>
            </div>
            {backend === 'server' && <section className="chat-local-server-setup" aria-label="Configurar un modelo local de Ollama o LM Studio">
              <div className="chat-local-server-row">
                <label className="chat-local-server-url">URL del servidor (localhost o remoto HTTPS)<input type="url" value={serverBaseUrl} spellCheck={false} disabled={serverBusy || busy} onChange={(event) => { setServerBaseUrl(event.target.value); setServerConnected(false); setServerModels([]); setServerError(''); setServerModel(''); }} placeholder="https://equipo.tailnet.ts.net/v1" /></label>
                <button className="secondary-button" type="button" onClick={() => void connectLocalServer()} disabled={serverBusy || busy}>{serverBusy ? 'Buscando modelos…' : serverConnected ? 'Actualizar modelos' : 'Conectar y buscar modelos'}</button>
              </div>
              {serverModels.length > 0 && <label className="chat-local-server-model">Modelo disponible localmente<select value={serverModel} disabled={serverBusy || busy} onChange={(event) => { const model = event.target.value; setServerModel(model); if (serverConnected) saveLocalServerSettings({ baseUrl: serverBaseUrl, model }); }}><option value="">Elige un modelo…</option>{serverModels.map((model) => <option key={model} value={model}>{model}</option>)}</select></label>}
              {serverError && <p className="chat-local-server-error" role="alert">{serverError}</p>}
              {serverConnected && serverModel && <p className="chat-local-server-ready" role="status">Listo: <strong>{serverModel}</strong> · el modelo recibe la consulta y el contexto; el historial permanece autoguardado en este teléfono.</p>}
              <p className="chat-local-server-help">Para usar otra computadora, instala Tailscale en ambos equipos y únelos al mismo tailnet. En la computadora del modelo ejecuta <code>tailscale serve 11434</code> (Ollama) o <code>tailscale serve 1234</code> (LM Studio); pega aquí la URL HTTPS <code>https://equipo.tailnet.ts.net/v1</code> que muestra Tailscale. El servidor debe permitir CORS para <code>{window.location.origin}</code>.</p>
              <details className="chat-local-server-help-details">
                <summary>Detalles de seguridad y conexión</summary>
                <ul>
                  <li>El teléfono y la computadora deben pertenecer al mismo tailnet y poder acceder a la dirección HTTPS de Tailscale. Mantén el modelo escuchando solo en localhost; Serve lo publica en privado dentro del tailnet. No habilites Funnel ni reenvío de puertos.</li>
                  <li><strong>Ollama:</strong> agrega el origen exacto de Glyphind a <code>OLLAMA_ORIGINS</code> y reinicia Ollama. <strong>LM Studio:</strong> activa <em>Enable CORS</em> en los ajustes del servidor.</li>
                  <li>Chrome puede pedir permiso para acceder a la red local; concédelo para que el navegador llegue al tailnet. Un endpoint por IP privada también necesita HTTPS con certificado confiable.</li>
                  <li>Glyphind rechaza servidores HTTP remotos: desde el sitio HTTPS, los navegadores bloquean de forma no fiable solicitudes HTTP a otra computadora. El modelo sigue ejecutándose en el equipo elegido; aquí no se activa un modelo cloud.</li>
                </ul>
              </details>
            </section>}
            {backend === 'cloudflare' && <section className="chat-cloudflare-setup" aria-label="Configurar Cloudflare Workers AI">
              <div className="chat-cloudflare-heading"><strong>Cloudflare Workers AI</strong><span>Modelo fijo: Llama 3.3 70B · máximo {CLOUDFLARE_CHAT_MAX_TOKENS.toLocaleString('es-MX')} tokens de respuesta</span></div>
              <label className="chat-cloudflare-field">URL HTTPS del Worker<input type="url" value={cloudflareUrl} spellCheck={false} autoComplete="url" disabled={cloudflareBusy || busy} onChange={(event) => { setCloudflareUrl(event.target.value); setCloudflareConnected(false); setCloudflareError(''); }} placeholder="https://glyphind-chat-ai.example.workers.dev" /></label>
              <label className="chat-cloudflare-field">Clave de acceso de tu Worker (no es un token de cuenta Cloudflare)<input type="password" value={cloudflareToken} autoComplete="new-password" spellCheck={false} disabled={cloudflareBusy || busy} onChange={(event) => { setCloudflareToken(event.target.value); setCloudflareConnected(false); setCloudflareError(''); }} placeholder="Clave guardada sólo en esta pestaña" /></label>
              <div className="chat-cloudflare-actions"><button className="secondary-button" type="button" onClick={() => void connectCloudflareWorker()} disabled={cloudflareBusy || busy || !cloudflareUrl.trim() || !cloudflareToken.trim()}>{cloudflareBusy ? 'Verificando…' : cloudflareConnected ? 'Verificar conexión' : 'Verificar Worker'}</button>{cloudflareToken && <button className="chat-cloudflare-forget" type="button" disabled={cloudflareBusy || busy} onClick={() => { clearCloudflareChatToken(); setCloudflareToken(''); setCloudflareConnected(false); setCloudflareError(''); }}>Olvidar clave de esta pestaña</button>}</div>
              {cloudflareError && <p className="chat-cloudflare-error" role="alert">{cloudflareError}</p>}
              {cloudflareConnected && <p className="chat-cloudflare-ready" role="status">Verificado: <code>{cloudflareUrl}</code> · <code>{CLOUDFLARE_CHAT_MODEL_ID}</code>. La verificación no envió mensajes ni ejecutó inferencia.</p>}
              <p className="chat-cloudflare-help">Requiere un Worker independiente con binding AI, clave propia, origen permitido y límite de uso. Usa únicamente una URL que controles y confíes; el navegador no recibe credenciales de tu cuenta Cloudflare. El endpoint no se contacta con mensajes hasta que apruebes el prompt completo.</p>
              <p className="chat-cloudflare-cost">Precio publicado: US$0,293/M tokens de entrada y US$2,253/M de salida. <a href="https://developers.cloudflare.com/workers-ai/platform/pricing/" target="_blank" rel="noreferrer">Ver precios y cuota</a>.</p>
            </section>}
            {backend === 'browser' && modelState === 'idle' && <section className="chat-model-gate"><span className="chat-model-icon"><AssistantIcon name="spark" size={20} /></span><div><h3>Activa el modelo local para empezar</h3><p>La descarga incluye solo sus pesos; tus mensajes y proyectos se quedan en este dispositivo.</p><button className="primary-button" onClick={() => void prepareModel()}>Preparar chat local <AssistantIcon name="arrow" size={14} /></button></div></section>}
            {backend === 'browser' && modelState === 'loading' && <div className="chat-model-progress" role="status" aria-live="polite"><span className="chat-spinner" />{modelProgress || 'Preparando modelo…'}</div>}
            {backend === 'browser' && modelState === 'error' && <div className="chat-model-error" role="alert"><p>{modelError}</p><button className="secondary-button" onClick={() => void prepareModel()}>Reintentar preparación</button></div>}
            {backend === 'browser' && modelState === 'ready' && <div className="chat-model-ready" role="status">{modelProgress || 'Modelo local listo'}</div>}

            <div className="chat-messages" aria-label="Mensajes de la conversación" aria-live="polite">
              {currentMessages.length === 0 && <div className="chat-empty"><span><AssistantIcon name="spark" size={22} /></span><h3>¿Qué quieres resolver?</h3><p>Pregunta sobre tus proyectos, compara ideas o pide ayuda general. Las respuestas sobre Glyphind mostrarán de qué proyecto provienen.</p><div className="chat-suggestions"><button onClick={() => setCurrent((value) => value ? { ...value, draft: '¿Qué proyectos tengo y de qué trata cada uno?', updatedAt: nextConversationUpdatedAt(value) } : value)} disabled={busy}>Resume mis proyectos</button><button onClick={() => setCurrent((value) => value ? { ...value, draft: 'Compara los temas principales de mis proyectos.', updatedAt: nextConversationUpdatedAt(value) } : value)} disabled={busy}>Compara proyectos</button></div></div>}
              {currentMessages.map((message) => (
                <article className={`chat-message chat-message-${message.role} ${message.status === 'error' ? 'has-error' : ''}`} key={message.id}>
                  <div className="chat-message-label">{message.role === 'user' ? 'Tú' : 'Glyphind'}{message.status === 'generating' && <span> · escribiendo</span>}{message.status === 'error' && message.role === 'assistant' && <span> · generación interrumpida</span>}</div>
                  <p>{message.content || (message.status === 'generating' ? '…' : '')}</p>
                  {message.status === 'error' && message.role === 'assistant' && <small role="status">La respuesta no se completó. Se conservó el texto parcial; puedes pedir otra respuesta.</small>}
                  {Boolean(message.citationChecks?.length) && <section className="chat-citation-review" aria-label="Revisión local de citas">
                    <strong>Revisión por frase · orientativa</strong>
                    <ul>{message.citationChecks?.map((check, index) => <li className={`citation-check-${check.status}`} key={`${index}-${check.claim}`}>
                      <span>{check.status === 'matched' ? 'Coincidencia local alta' : check.status === 'missing' ? 'Posible cita faltante' : check.status === 'unavailable' ? 'No comprobable localmente' : 'Revisar cita'}{check.citations.length ? ` · ${check.citations.map((number) => `[${number}]`).join(', ')}` : ''}</span>
                      <q>{check.claim}</q>
                    </li>)}</ul>
                    <small>La similitud semántica ayuda a revisar el respaldo; no confirma por sí sola que una afirmación sea verdadera.</small>
                  </section>}
                  {Boolean(message.citations?.length) && <div className="chat-citations" aria-label="Fuentes del proyecto">{message.citations?.map((citation, index) => <button type="button" key={`${citation.projectId}-${citation.sourceId ?? citation.nodeId ?? index}`} onClick={() => onOpenProject(citation.projectId)} title={citation.excerpt ?? citation.label}>[{index + 1}] {citation.label}</button>)}</div>}
                </article>
              ))}
              <div ref={messagesEndRef} />
            </div>

            {error && <div className="chat-inline-error" role="alert">{error}</div>}
            {currentSaveError && <div className="chat-inline-error chat-save-error" role="alert"><span>No se pudo guardar en este dispositivo: {currentSaveError}</span><button type="button" className="secondary-button" onClick={() => { if (current) void autosaver.flush(current.id).catch(() => undefined); }}>Reintentar</button></div>}
            <div className="chat-cloud-note"><span>Nube opcional</span><span className="chat-cloud-note-copy">{backend === 'cloudflare' ? 'La pregunta y el contexto no salen del dispositivo antes de revisar y aprobar cada prompt.' : 'La inferencia cloud no se activa por defecto; puedes elegir Cloudflare para tareas avanzadas y aprobar cada envío.'}</span></div>
            </div>
            <form className="chat-compose" onSubmit={sendMessage}>
              <label className="sr-only" htmlFor="chat-prompt">Mensaje para el asistente</label>
              <textarea id="chat-prompt" value={currentDraft} onChange={(event) => setCurrent((value) => value ? { ...value, draft: event.target.value, updatedAt: nextConversationUpdatedAt(value) } : value)} placeholder={chatReady ? 'Escribe una pregunta…' : 'Escribe aquí; conecta o prepara un modelo local para enviar'} rows={2} disabled={busy || currentIsDeleting} onKeyDown={(event) => { if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); event.currentTarget.form?.requestSubmit(); } }} />
              <div className="chat-compose-footer"><span className={`chat-save-status is-${currentSaveState}`} role="status" aria-live="polite">{currentIsDeleting ? 'Eliminando conversación…' : currentSaveLabel} · {scopeLabel}</span><button className="primary-button" type="submit" disabled={!currentDraft.trim() || busy || currentIsDeleting || !chatReady}>{busy ? cloudConsent ? 'Revisa el envío…' : cloudSending ? 'Enviando…' : backend === 'cloudflare' ? 'Preparando…' : 'Generando…' : 'Enviar'} <AssistantIcon name="arrow" size={14} /></button></div>
            </form>
          </div>
        </div>
      </section>
      {cloudConsent && <CloudflareChatConsent endpoint={cloudflareUrl} messages={cloudConsent.prompt} busy={cloudSending} onCancel={cancelCloudSend} onConfirm={() => void confirmCloudSend()} />}
    </div>
  );
}
