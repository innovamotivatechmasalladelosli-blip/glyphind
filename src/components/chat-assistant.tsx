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

  const sendMessage = async (event: FormEvent) => {
    event.preventDefault();
    const question = current?.draft?.trim() ?? '';
    if (!current || !question || busy || modelState !== 'ready') return;
    if (current.scope.mode === 'selected-projects' && !projects.some((project) => current.scope.projectIds.includes(project.id))) {
      setError('Selecciona al menos un proyecto disponible o cambia el alcance de la conversación.');
      return;
    }
    setError('');
    setBusy(true);
    const userMessage: ConversationMessage = { id: createLocalId('message'), role: 'user', content: question, createdAt: Date.now(), scope: current.scope };
    const assistantId = createLocalId('message');
    activeGeneratingMessageIdsRef.current.add(assistantId);
    const withUser = appendConversationMessage(current, userMessage);
    const withAssistant = appendConversationMessage(withUser, { id: assistantId, role: 'assistant', content: '', createdAt: Date.now(), status: 'generating', scope: current.scope });
    setCurrent(withAssistant);
    try {
      const scopeReply = projectQuestionScopeReply(question, projects, current.scope);
      if (scopeReply) {
        setCurrent((conversation) => conversation ? updateMessage(conversation, assistantId, (message) => ({
          ...message,
          status: 'complete',
          citations: [],
          citationChecks: [],
          content: scopeReply,
        })) : conversation);
        setModelProgress('Consulta detenida por la regla local de alcance; no se recuperó contexto fuera de la selección.');
        return;
      }
      const recentProjectQuestions = current.messages
        .filter((message) => message.role === 'user' && message.status !== 'error' && message.content.trim() && priorMessageWithinScope(message.scope, current.scope))
        .slice(-2)
        .map((message) => message.content.trim());
      const contextQuery = [...recentProjectQuestions, question].join('\n');
      const context = await retrieveProjectContextSemantically(contextQuery, projects, current.scope, (progress) => setModelProgress(contextProgressLabel(progress)));
      const requiresEvidence = projectQuestionRequiresEvidence(question, projects, current.scope, context.citations.length > 0);
      if (requiresEvidence && !context.citations.length) {
        const guarded = guardProjectAnswer({ answer: '', question, scope: current.scope, projects, citations: [], citationChecks: [] });
        setCurrent((conversation) => conversation ? updateMessage(conversation, assistantId, (message) => ({
          ...message,
          status: 'complete',
          citations: [],
          citationChecks: [],
          content: guarded.answer,
        })) : conversation);
        setModelProgress('Me abstuve: no encontré una fuente local pertinente dentro del alcance.');
        return;
      }
      const priorMessages: LocalChatMessage[] = current.messages
        .filter((message) => message.status !== 'generating' && message.content.trim() && priorMessageWithinScope(message.scope, current.scope))
        .slice(-8)
        .map(({ role, content }) => ({ role, content }));
      const prompt = buildLocalChatPrompt({
        question,
        priorMessages,
        scope: current.scope,
        contextText: context.contextText,
        retrievalMode: context.retrievalMode,
      });
      let generatedAnswer = '';
      await streamLocalChat(prompt, (token) => {
        generatedAnswer += token;
        if (!requiresEvidence) {
          setCurrent((conversation) => conversation ? updateMessage(conversation, assistantId, (message) => ({ ...message, content: message.content + token })) : conversation);
        }
      }, (progress) => {
        if (progress.stage === 'generating') setModelProgress(modelProgressLabel(progress));
      });
      const finalAnswer = generatedAnswer.trim() || 'No pude producir una respuesta útil con el contexto disponible. Intenta reformular la pregunta.';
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
      const guarded = guardProjectAnswer({
        answer: finalAnswer,
        question,
        scope: current.scope,
        projects,
        citations: context.citations,
        citationChecks: citationChecks ?? [],
      });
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
          ? 'Respuesta local contrastada y enlazada a evidencia pertinente.'
          : 'Respuesta local revisada; el contenido del proyecto no salió del dispositivo.';
      setModelProgress(`${outcomeLabel}${context.retrievalMode === 'lexical' ? ' La búsqueda semántica no estuvo disponible; se usaron coincidencias de palabras.' : ''}`);
    } catch (generationError) {
      const message = generationError instanceof Error ? generationError.message : 'No se pudo generar la respuesta.';
      setError(message);
      if (!isLocalChatModelReady()) {
        setModelState('error');
        setModelError('El modelo local dejó de estar disponible. Vuelve a preparar el chat para reintentarlo.');
        setModelProgress('');
      }
      setCurrent((conversation) => conversation ? updateMessage(conversation, assistantId, (item) => ({ ...item, status: 'error', content: item.content || 'No se pudo generar una respuesta. Puedes volver a intentarlo.' })) : conversation);
    } finally {
      activeGeneratingMessageIdsRef.current.delete(assistantId);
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
                <summary>Privacidad y procesamiento local</summary>
                <p className="chat-privacy-note"><strong>Local:</strong> mensajes y proyectos se procesan en este dispositivo. La primera consulta sobre proyectos puede descargar el modelo semántico local; sus textos no se envían y los pesos se reutilizan desde la caché. El alcance elegido se guarda con esta conversación.</p>
              </details>
            </section>

            {modelState === 'idle' && <section className="chat-model-gate"><span className="chat-model-icon"><AssistantIcon name="spark" size={20} /></span><div><h3>Activa el modelo local para empezar</h3><p>La descarga incluye solo sus pesos; tus mensajes y proyectos se quedan en este dispositivo.</p><button className="primary-button" onClick={() => void prepareModel()}>Preparar chat local <AssistantIcon name="arrow" size={14} /></button></div></section>}
            {modelState === 'loading' && <div className="chat-model-progress" role="status" aria-live="polite"><span className="chat-spinner" />{modelProgress || 'Preparando modelo…'}</div>}
            {modelState === 'error' && <div className="chat-model-error" role="alert"><p>{modelError}</p><button className="secondary-button" onClick={() => void prepareModel()}>Reintentar preparación</button></div>}
            {modelState === 'ready' && <div className="chat-model-ready" role="status">{modelProgress || 'Modelo local listo'}</div>}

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
            <div className="chat-cloud-note"><span>Nube opcional</span><span className="chat-cloud-note-copy">No está configurada en esta versión. Si se habilita, verás exactamente qué contenido se enviará y aprobarás cada envío.</span></div>
            </div>
            <form className="chat-compose" onSubmit={sendMessage}>
              <label className="sr-only" htmlFor="chat-prompt">Mensaje para el asistente</label>
              <textarea id="chat-prompt" value={currentDraft} onChange={(event) => setCurrent((value) => value ? { ...value, draft: event.target.value, updatedAt: nextConversationUpdatedAt(value) } : value)} placeholder={modelState === 'ready' ? 'Escribe una pregunta…' : 'Escribe aquí; prepara el modelo local para enviar'} rows={2} disabled={busy || currentIsDeleting} onKeyDown={(event) => { if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); event.currentTarget.form?.requestSubmit(); } }} />
              <div className="chat-compose-footer"><span className={`chat-save-status is-${currentSaveState}`} role="status" aria-live="polite">{currentIsDeleting ? 'Eliminando conversación…' : currentSaveLabel} · {scopeLabel}</span><button className="primary-button" type="submit" disabled={!currentDraft.trim() || busy || currentIsDeleting || modelState !== 'ready'}>{busy ? 'Generando…' : 'Enviar'} <AssistantIcon name="arrow" size={14} /></button></div>
            </form>
          </div>
        </div>
      </section>
    </div>
  );
}
