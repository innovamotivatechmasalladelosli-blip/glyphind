import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { appendConversationMessage, createChatConversation, hasConversationMessages, type ChatConversation, type ConversationMessage, type ConversationScope } from '../domain/conversations';
import { createLocalId } from '../domain/ids';
import type { Project } from '../domain/model';
import { retrieveProjectContext } from '../ai/project-context';
import { prepareLocalChatModel, streamLocalChat, type LocalChatMessage, type LocalChatProgress } from '../ai/localChat';
import { ConversationAutosaver } from '../storage/conversation-autosave';
import { conversationRepository } from '../storage/conversations';
import { persistWorkspaceRecoverySnapshot } from '../storage/workspace';

type Props = {
  projects: Project[];
  onClose: () => void;
  onOpenProject: (projectId: string) => void;
};

type SaveState = 'loading' | 'draft' | 'saving' | 'saved' | 'error';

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

function updateMessage(conversation: ChatConversation, messageId: string, update: (message: ConversationMessage) => ConversationMessage): ChatConversation {
  return { ...conversation, updatedAt: Date.now(), messages: conversation.messages.map((message) => message.id === messageId ? update(message) : message) };
}

export function ChatAssistant({ projects, onClose, onOpenProject }: Props) {
  const [conversations, setConversations] = useState<ChatConversation[]>([]);
  const [current, setCurrent] = useState<ChatConversation | null>(null);
  const [saveState, setSaveState] = useState<SaveState>('loading');
  const [modelState, setModelState] = useState<ModelState>('idle');
  const [modelProgress, setModelProgress] = useState('');
  const [modelError, setModelError] = useState('');
  const [error, setError] = useState('');
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const projectsRef = useRef(projects);
  projectsRef.current = projects;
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
      setSaveState('saved');
    },
    500,
    (saveError) => {
      setSaveState('error');
      setError(saveError instanceof Error ? saveError.message : 'No se pudo guardar esta conversación.');
    },
  ), []);

  useEffect(() => {
    let mounted = true;
    conversationRepository.list().then((items) => {
      if (!mounted) return;
      setConversations(items);
      setCurrent(items[0] ?? createChatConversation());
      setSaveState('saved');
    }).catch(() => {
      if (!mounted) return;
      const fresh = createChatConversation();
      setCurrent(fresh);
      setSaveState('error');
      setError('No se pudo leer el historial local. Aún puedes iniciar una conversación nueva.');
    });
    return () => {
      mounted = false;
      void autosaver.flush().catch(() => undefined);
    };
  }, [autosaver]);

  useEffect(() => {
    if (!current) return;
    if (!hasConversationMessages(current)) {
      autosaver.cancel(current.id);
      setSaveState('draft');
      return;
    }
    setSaveState('saving');
    autosaver.schedule(current);
    setConversations((items) => {
      const next = [current, ...items.filter((item) => item.id !== current.id)];
      return next.sort((left, right) => right.updatedAt - left.updatedAt);
    });
  }, [current, autosaver]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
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
    setCurrent((value) => value ? { ...value, scope, updatedAt: Date.now() } : value);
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
    const question = draft.trim();
    if (!current || !question || busy || modelState !== 'ready') return;
    if (current.scope.mode === 'selected-projects' && current.scope.projectIds.length === 0) {
      setError('Selecciona al menos un proyecto o cambia el alcance de la conversación.');
      return;
    }
    setDraft('');
    setError('');
    setBusy(true);
    const userMessage: ConversationMessage = { id: createLocalId('message'), role: 'user', content: question, createdAt: Date.now() };
    const assistantId = createLocalId('message');
    const withUser = appendConversationMessage(current, userMessage);
    const withAssistant = appendConversationMessage(withUser, { id: assistantId, role: 'assistant', content: '', createdAt: Date.now(), status: 'generating' });
    setCurrent(withAssistant);
    try {
      const context = retrieveProjectContext(question, projects, current.scope);
      const priorMessages: LocalChatMessage[] = current.messages
        .filter((message) => message.status !== 'generating' && message.content.trim())
        .slice(-8)
        .map(({ role, content }) => ({ role, content }));
      const contextBlock = context.contextText
        ? `Contexto local de proyectos; cita las referencias [n] cuando uses estos datos:\n${context.contextText}`
        : current.scope.mode === 'general'
          ? 'No se seleccionó contexto de proyectos. Responde como asistente general y no afirmes conocer datos privados de Glyphind.'
          : 'No se encontraron fragmentos relevantes en los proyectos del alcance elegido. Dilo con claridad y no inventes datos de Glyphind.';
      const prompt: LocalChatMessage[] = [
        { role: 'system', content: 'Eres el asistente general de Glyphind. Responde en español, con claridad y de forma útil. Para afirmaciones sobre proyectos, usa sólo el contexto entregado, cita con [1], [2], etc. y reconoce cuando falte evidencia. Puedes responder preguntas generales, pero distingue claramente el conocimiento general de los datos de los proyectos. No inventes nombres, fechas ni resultados.' },
        ...priorMessages,
        { role: 'user', content: `${contextBlock}\n\nPregunta: ${question}` },
      ];
      await streamLocalChat(prompt, (token) => {
        setCurrent((conversation) => conversation ? updateMessage(conversation, assistantId, (message) => ({ ...message, content: message.content + token })) : conversation);
      }, (progress) => {
        if (progress.stage === 'generating') setModelProgress(modelProgressLabel(progress));
      });
      setCurrent((conversation) => conversation ? updateMessage(conversation, assistantId, (message) => ({
        ...message,
        status: 'complete',
        citations: context.citations,
        content: message.content.trim() || 'No pude producir una respuesta útil con el contexto disponible. Intenta reformular la pregunta.',
      })) : conversation);
      setModelProgress('Respuesta generada localmente; el contenido del proyecto no salió del dispositivo.');
    } catch (generationError) {
      const message = generationError instanceof Error ? generationError.message : 'No se pudo generar la respuesta.';
      setError(message);
      setCurrent((conversation) => conversation ? updateMessage(conversation, assistantId, (item) => ({ ...item, status: 'error', content: item.content || 'No se pudo generar una respuesta. Puedes volver a intentarlo.' })) : conversation);
    } finally {
      setBusy(false);
    }
  };

  const removeConversation = async (conversation: ChatConversation) => {
    if (busy || !window.confirm(`¿Eliminar la conversación «${conversation.title}» de este dispositivo?`)) return;
    autosaver.cancel(conversation.id);
    try {
      await conversationRepository.delete(conversation.id);
      const remaining = await conversationRepository.list();
      await persistWorkspaceRecoverySnapshot(projectsRef.current, remaining);
      setConversations(remaining);
      setCurrent((selected) => selected?.id === conversation.id ? (remaining[0] ?? createChatConversation()) : selected);
    } catch (deleteError) {
      setError(deleteError instanceof Error ? deleteError.message : 'No se pudo eliminar la conversación.');
    }
  };

  const closeAssistant = async () => {
    if (busy) return;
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
  const scopeLabel = current?.scope.mode === 'all-projects' ? 'Todos los proyectos' : current?.scope.mode === 'selected-projects' ? `${current.scope.projectIds.length} proyectos seleccionados` : 'Chat general';

  return (
    <div className="chat-assistant-backdrop" role="presentation" onMouseDown={(event) => { if (event.currentTarget === event.target) void closeAssistant(); }}>
      <section ref={dialogRef} className="chat-assistant" role="dialog" aria-modal="true" aria-labelledby="chat-assistant-title" tabIndex={-1}>
        <header className="chat-assistant-header">
          <div className="chat-assistant-brand"><span className="chat-assistant-mark"><AssistantIcon name="spark" size={17} /></span><div><span className="section-kicker">Glyphind · asistente de proyectos</span><h2 id="chat-assistant-title">Chat general</h2></div></div>
          <div className="chat-assistant-head-actions"><span className="chat-local-badge"><i /> Local por defecto</span><button ref={closeButtonRef} className="icon-button" onClick={() => void closeAssistant()} disabled={busy} aria-label="Cerrar asistente"><AssistantIcon name="close" size={16} /></button></div>
        </header>

        <div className="chat-assistant-layout">
          <aside className="chat-history" aria-label="Historial de conversaciones">
            <button className="chat-new-button" onClick={startNewConversation} disabled={busy}><AssistantIcon name="plus" size={14} /> Nueva conversación</button>
            <div className="chat-history-title"><span>Conversaciones</span><small>{conversations.length}</small></div>
            <div className="chat-history-list">
              {conversations.map((conversation) => (
                <div className={`chat-history-row ${current?.id === conversation.id ? 'is-active' : ''}`} key={conversation.id}>
                  <button onClick={() => selectConversation(conversation)} disabled={busy} title={conversation.title}>
                    <strong>{conversation.title || 'Nueva conversación'}</strong>
                    <small>{conversation.messages.length} mensajes · {new Date(conversation.updatedAt).toLocaleDateString('es-MX')}</small>
                  </button>
                  <button className="chat-delete-button" onClick={() => void removeConversation(conversation)} disabled={busy} aria-label={`Eliminar ${conversation.title}`} title="Eliminar conversación"><AssistantIcon name="trash" size={13} /></button>
                </div>
              ))}
              {conversations.length === 0 && <p className="chat-history-empty">Tus chats se guardarán en este dispositivo.</p>}
            </div>
            <div className="chat-history-foot">Guardado local · autoguardado activo</div>
          </aside>

          <div className="chat-main">
            <section className="chat-scope" aria-label="Alcance del asistente">
              <div className="chat-scope-topline"><label htmlFor="chat-scope-select">Contexto</label><select id="chat-scope-select" value={current?.scope.mode ?? 'all-projects'} disabled={!current || busy} onChange={(event) => updateScope({ mode: event.target.value as ConversationScope['mode'], projectIds: event.target.value === 'selected-projects' ? current?.scope.projectIds ?? [] : [] })}><option value="all-projects">Todos los proyectos</option><option value="selected-projects">Elegir proyectos</option><option value="general">Chat general, sin proyectos</option></select><span>{scopeLabel}</span></div>
              {current?.scope.mode === 'selected-projects' && <div className="chat-project-picker" aria-label="Proyectos incluidos">{projects.length ? projects.map((project) => <label key={project.id}><input type="checkbox" checked={current.scope.projectIds.includes(project.id)} disabled={busy} onChange={() => updateScope({ mode: 'selected-projects', projectIds: current.scope.projectIds.includes(project.id) ? current.scope.projectIds.filter((id) => id !== project.id) : [...current.scope.projectIds, project.id] })} /><span>{project.name}</span></label>) : <span>No hay proyectos todavía.</span>}</div>}
              <p className="chat-privacy-note"><strong>Local:</strong> el texto y los proyectos se procesan en este dispositivo. La primera activación descarga un modelo; después se reutiliza la caché del navegador.</p>
            </section>

            {modelState === 'idle' && <section className="chat-model-gate"><span className="chat-model-icon"><AssistantIcon name="spark" size={20} /></span><div><h3>Activa el modelo local para empezar</h3><p>La descarga sólo trae los pesos del modelo. Tus mensajes y proyectos no se envían a Hugging Face ni a otro servicio.</p><button className="primary-button" onClick={() => void prepareModel()}>Preparar chat local <AssistantIcon name="arrow" size={14} /></button></div></section>}
            {modelState === 'loading' && <div className="chat-model-progress" role="status" aria-live="polite"><span className="chat-spinner" />{modelProgress || 'Preparando modelo…'}</div>}
            {modelState === 'error' && <div className="chat-model-error" role="alert"><p>{modelError}</p><button className="secondary-button" onClick={() => void prepareModel()}>Reintentar preparación</button></div>}
            {modelState === 'ready' && <div className="chat-model-ready" role="status">{modelProgress || 'Modelo local listo'}</div>}

            <div className="chat-messages" aria-label="Mensajes de la conversación" aria-live="polite">
              {currentMessages.length === 0 && <div className="chat-empty"><span><AssistantIcon name="spark" size={22} /></span><h3>¿Qué quieres resolver?</h3><p>Pregunta sobre tus proyectos, compara ideas o pide ayuda general. Las respuestas sobre Glyphind mostrarán de qué proyecto provienen.</p><div className="chat-suggestions"><button onClick={() => setDraft('¿Qué proyectos tengo y de qué trata cada uno?')} disabled={modelState !== 'ready' || busy}>Resume mis proyectos</button><button onClick={() => setDraft('Compara los temas principales de mis proyectos.')} disabled={modelState !== 'ready' || busy}>Compara proyectos</button></div></div>}
              {currentMessages.map((message) => <article className={`chat-message chat-message-${message.role} ${message.status === 'error' ? 'has-error' : ''}`} key={message.id}><div className="chat-message-label">{message.role === 'user' ? 'Tú' : 'Glyphind'}{message.status === 'generating' && <span> · escribiendo</span>}</div><p>{message.content || (message.status === 'generating' ? '…' : '')}</p>{Boolean(message.citations?.length) && <div className="chat-citations" aria-label="Fuentes del proyecto">{message.citations?.map((citation, index) => <button type="button" key={`${citation.projectId}-${citation.sourceId ?? citation.nodeId ?? index}`} onClick={() => onOpenProject(citation.projectId)} title={citation.excerpt ?? citation.label}>[{index + 1}] {citation.label}</button>)}</div>}</article>)}
              <div ref={messagesEndRef} />
            </div>

            {error && <div className="chat-inline-error" role="alert">{error}</div>}
            <form className="chat-compose" onSubmit={sendMessage}>
              <label className="sr-only" htmlFor="chat-prompt">Mensaje para el asistente</label>
              <textarea id="chat-prompt" value={draft} onChange={(event) => setDraft(event.target.value)} placeholder={modelState === 'ready' ? 'Escribe una pregunta…' : 'Prepara primero el modelo local'} rows={2} disabled={modelState !== 'ready' || busy} onKeyDown={(event) => { if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); event.currentTarget.form?.requestSubmit(); } }} />
              <div className="chat-compose-footer"><span>{saveState === 'draft' ? 'Borrador · se guarda al enviar' : saveState === 'saving' ? 'Guardando…' : saveState === 'saved' ? 'Conversación guardada' : saveState === 'error' ? 'Error de guardado' : 'Cargando historial…'} · {scopeLabel}</span><button className="primary-button" type="submit" disabled={!draft.trim() || busy || modelState !== 'ready'}>{busy ? 'Generando…' : 'Enviar'} <AssistantIcon name="arrow" size={14} /></button></div>
            </form>
            <div className="chat-cloud-note"><span>Nube opcional</span> No está configurada en esta versión. Al habilitarla, se mostrará el contexto exacto y se pedirá aprobación antes de cada envío.</div>
          </div>
        </div>
      </section>
    </div>
  );
}
