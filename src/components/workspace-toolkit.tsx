import { useEffect, useRef, useState } from 'react';
import type { Project } from '../domain/model';
import type { WorkspaceCommandId, WorkspaceToolId } from '../domain/workspace-commands';
import { analyzeLocally, localAiModes } from '../ai/localAi';
import type { LocalAnalysisMode, LocalAnalysisProgress, LocalAnalysisResult } from '../workers/analysis.worker';
import { addWorkspaceBlock, applyWorkspaceAnalysis, extractWorkspaceText } from '../domain/workspace-tools';
import { createLocalId } from '../domain/ids';
import { HistoryDiff } from './history-diff';
import { WorkspaceCommandPalette } from './workspace-command-palette';
import { WorkspaceSaveIndicator } from './workspace-save-status';

export type { WorkspaceToolId } from '../domain/workspace-commands';
export type WorkspaceHistoryControls = { canUndo: boolean; canRedo: boolean; undo: () => void; redo: () => void };

const accentOptions = [
  { id: 'default', label: 'Terracota', color: '#ef815e' },
  { id: 'sage', label: 'Salvia', color: '#528b72' },
  { id: 'indigo', label: 'Índigo', color: '#6268c8' },
  { id: 'clay', label: 'Arcilla', color: '#b87944' },
] as const;

const toolLabels: Record<WorkspaceToolId, string> = {
  content: 'Contenido', design: 'Diseño', blocks: 'Bloques', ai: 'IA local', pages: 'Páginas', history: 'Historial',
};

const toolSymbols: Record<WorkspaceToolId, string> = {
  content: 'T', design: '◈', blocks: '▦', ai: '✳', pages: '▤', history: '↶',
};

const toolDescriptions: Record<WorkspaceToolId, string> = {
  content: 'Notas y contexto compartidos', design: 'Color de acento del proyecto', blocks: 'Añadir un elemento compatible',
  ai: 'Analizar el contenido en este dispositivo', pages: 'Páginas de apoyo del proyecto', history: 'Revisar, deshacer y rehacer cambios',
};

export function WorkspaceToolDock({
  activeTool, onSelect, project, onChange, onToast, history, onOpenAssistant,
}: {
  activeTool: WorkspaceToolId | null;
  onSelect: (tool: WorkspaceToolId | null) => void;
  project: Project;
  onChange: (project: Project) => void;
  onToast: (message: string) => void;
  history: WorkspaceHistoryControls;
  onOpenAssistant: () => void;
}) {
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [mobileGroupOpen, setMobileGroupOpen] = useState<string | null>(null);
  const paletteTriggerRef = useRef<HTMLButtonElement>(null);
  const toolButtonRefs = useRef<Partial<Record<WorkspaceToolId, HTMLButtonElement | null>>>({});
  const mobileGroupButtonRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const panelCloseRef = useRef<HTMLButtonElement>(null);
  const returnFocusRef = useRef<HTMLElement | null>(null);
  const mobileGroups: { id: string; label: string; mobileLabel: string; symbol: string; tools: WorkspaceToolId[] }[] = [
    { id: 'create', label: 'Crear y editar', mobileLabel: 'Crear', symbol: '✳', tools: ['content', 'blocks', 'design'] },
    { id: 'organize', label: 'Organizar', mobileLabel: 'Organizar', symbol: '▤', tools: ['pages'] },
    { id: 'review', label: 'Revisar', mobileLabel: 'Revisar', symbol: '↶', tools: ['ai', 'history'] },
    { id: 'navigate', label: 'Navegación', mobileLabel: 'Más', symbol: '⌕', tools: [] },
  ];
  const closeToolPanel = (tool: WorkspaceToolId | null = activeTool) => {
    if (!tool) return;
    onSelect(null);
    const target = returnFocusRef.current ?? toolButtonRefs.current[tool] ?? paletteTriggerRef.current;
    requestAnimationFrame(() => target?.focus({ preventScroll: true }));
    returnFocusRef.current = null;
  };
  const selectTool = (tool: WorkspaceToolId, restoreTarget?: HTMLElement | null) => {
    if (activeTool === tool) {
      returnFocusRef.current = restoreTarget ?? toolButtonRefs.current[tool] ?? returnFocusRef.current;
      closeToolPanel(tool);
      return;
    }
    const focused = document.activeElement;
    returnFocusRef.current = restoreTarget ?? (focused instanceof HTMLElement && focused !== document.body
      ? focused.closest('#workspace-command-dialog') ? paletteTriggerRef.current : focused
      : toolButtonRefs.current[tool] ?? paletteTriggerRef.current);
    onSelect(tool);
  };
  const toggleMobileGroup = (groupId: string) => {
    const trigger = mobileGroupButtonRefs.current[groupId];
    if (activeTool) {
      returnFocusRef.current = trigger ?? null;
      onSelect(null);
    }
    setMobileGroupOpen((open) => open === groupId ? null : groupId);
  };
  const closeMobileGroup = (groupId: string, deferFocus = true) => {
    const trigger = mobileGroupButtonRefs.current[groupId];
    if (activeTool) {
      returnFocusRef.current = trigger ?? null;
      onSelect(null);
    }
    setMobileGroupOpen(null);
    if (deferFocus) requestAnimationFrame(() => trigger?.focus({ preventScroll: true }));
    else trigger?.focus({ preventScroll: true });
  };
  useEffect(() => {
    if (!activeTool) return;
    const frame = requestAnimationFrame(() => panelCloseRef.current?.focus({ preventScroll: true }));
    return () => cancelAnimationFrame(frame);
  }, [activeTool]);
  useEffect(() => {
    if (!activeTool || paletteOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      closeToolPanel(activeTool);
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [activeTool, paletteOpen]);
  useEffect(() => {
    if (!mobileGroupOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      const trigger = mobileGroupButtonRefs.current[mobileGroupOpen];
      setMobileGroupOpen(null);
      requestAnimationFrame(() => trigger?.focus({ preventScroll: true }));
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [mobileGroupOpen]);
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (paletteOpen || !(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey || event.key.toLowerCase() !== 'k') return;
      if (target?.closest('input, textarea, select, [contenteditable="true"]')) return;
      event.preventDefault();
      setPaletteOpen(true);
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [paletteOpen]);
  const runCommand = (id: WorkspaceCommandId) => {
    if (id === 'add-block') {
      const result = addWorkspaceBlock(project);
      if ('error' in result) onToast(result.error);
      else { onChange(result.project); onToast(result.message); }
      return;
    }
    if (id === 'assistant') { onOpenAssistant(); return; }
    if (id === 'undo') { history.undo(); return; }
    if (id === 'redo') { history.redo(); return; }
    onSelect(id);
  };
  const selectedMobileGroup = mobileGroups.find((group) => group.id === mobileGroupOpen);
  return <div className="workspace-tool-dock">
    {activeTool && <WorkspaceToolPanel tool={activeTool} project={project} onChange={onChange} onToast={onToast} history={history} onClose={() => closeToolPanel(activeTool)} closeButtonRef={panelCloseRef} />}
    {paletteOpen && <WorkspaceCommandPalette canUndo={history.canUndo} canRedo={history.canRedo} projectType={project.type} onRun={runCommand} onClose={() => setPaletteOpen(false)} triggerRef={paletteTriggerRef} />}
    <div className="workspace-tool-mobile-menu" id="workspace-tool-mobile-menu" role="region" aria-label={selectedMobileGroup ? `${selectedMobileGroup.label}: herramientas disponibles` : 'Herramientas móviles'} hidden={!selectedMobileGroup}>
      {selectedMobileGroup && <><div className="workspace-tool-mobile-menu-head"><strong>{selectedMobileGroup.label}</strong><button type="button" className="workspace-tool-mobile-menu-close" aria-label="Cerrar categorías de herramientas" onClick={() => { const trigger = mobileGroupButtonRefs.current[selectedMobileGroup.id]; setMobileGroupOpen(null); requestAnimationFrame(() => trigger?.focus({ preventScroll: true })); }}>×</button></div><div className="workspace-tool-mobile-menu-items">
        {selectedMobileGroup.tools.map((tool) => <button type="button" className="workspace-tool-mobile-item" key={tool} id={`workspace-tool-mobile-trigger-${tool}`} aria-controls={activeTool === tool ? 'workspace-tool-panel' : undefined} aria-expanded={activeTool === tool} aria-pressed={activeTool === tool} onClick={() => { selectTool(tool, mobileGroupButtonRefs.current[selectedMobileGroup.id]); setMobileGroupOpen(null); }}><span className="workspace-tool-mobile-symbol" aria-hidden="true">{toolSymbols[tool]}</span><span><strong>{toolLabels[tool]}</strong><small>{toolDescriptions[tool]}</small></span>{activeTool === tool && <span className="workspace-tool-mobile-active" aria-label="Herramienta abierta">✓</span>}</button>)}
        {selectedMobileGroup.id === 'navigate' && <><button type="button" className="workspace-tool-mobile-item" onClick={() => { closeMobileGroup('navigate', false); onOpenAssistant(); }}><span className="workspace-tool-mobile-symbol" aria-hidden="true">✳</span><span><strong>Chat general</strong><small>Conversaciones guardadas y proyectos</small></span></button><button type="button" className="workspace-tool-mobile-item" aria-haspopup="dialog" aria-expanded={paletteOpen} aria-controls="workspace-command-dialog" aria-keyshortcuts="Control+K Meta+K" onClick={() => { const trigger = mobileGroupButtonRefs.current.navigate; paletteTriggerRef.current = trigger; closeMobileGroup('navigate', false); setPaletteOpen(true); }}><span className="workspace-tool-mobile-symbol" aria-hidden="true">⌕</span><span><strong>Buscar herramientas</strong><small>Acciones y accesos rápidos · ⌘K</small></span></button></>}
      </div></>}
    </div>
    <nav className="workspace-tool-nav" aria-label="Herramientas disponibles en todos los editores">{mobileGroups.map((group) => <div className={`workspace-tool-group ${group.id === 'navigate' ? 'workspace-tool-navigation-group' : ''}`} role="group" aria-label={group.label} key={group.id}><span className="workspace-tool-group-label">{group.label}</span><button type="button" className="workspace-tool-mobile-trigger" ref={(element) => { mobileGroupButtonRefs.current[group.id] = element; }} aria-expanded={mobileGroupOpen === group.id} aria-controls="workspace-tool-mobile-menu" onClick={() => toggleMobileGroup(group.id)}><span aria-hidden="true">{group.symbol}</span>{group.mobileLabel}</button><div className="workspace-tool-group-buttons">{group.tools.map((tool) => <button type="button" key={tool} ref={(element) => { toolButtonRefs.current[tool] = element; }} id={`workspace-tool-trigger-${tool}`} title={toolDescriptions[tool]} aria-label={`${toolLabels[tool]}: ${toolDescriptions[tool]}`} aria-controls={activeTool === tool ? 'workspace-tool-panel' : undefined} aria-expanded={activeTool === tool} className={activeTool === tool ? 'is-active' : ''} aria-pressed={activeTool === tool} onClick={() => selectTool(tool)}><span aria-hidden="true">{toolSymbols[tool]}</span>{toolLabels[tool]}</button>)}</div>{group.id === 'navigate' && <div className="workspace-tool-group-buttons"><button type="button" className="workspace-chat-trigger" aria-label="Abrir Chat general sobre todos los proyectos" title="Chat general · todos tus proyectos" onClick={onOpenAssistant}><span aria-hidden="true">✳</span>Chat general</button><button type="button" ref={paletteTriggerRef} className="workspace-command-trigger" aria-haspopup="dialog" aria-expanded={paletteOpen} aria-controls="workspace-command-dialog" aria-keyshortcuts="Control+K Meta+K" title="Buscar chat, herramientas y acciones (Ctrl/Cmd+K)" onClick={(event) => { paletteTriggerRef.current = event.currentTarget; setPaletteOpen(true); }}><span aria-hidden="true">⌕</span>Buscar<kbd>⌘K</kbd></button></div>}</div>)}</nav>
  </div>;
}

export function WorkspaceToolPanel({
  tool, project, onChange, onToast, history, onClose, closeButtonRef,
}: {
  tool: WorkspaceToolId;
  project: Project;
  onChange: (project: Project) => void;
  onToast: (message: string) => void;
  history: WorkspaceHistoryControls;
  onClose: () => void;
  closeButtonRef: { current: HTMLButtonElement | null };
}) {
  const [pageId, setPageId] = useState('');
  const [aiMode, setAiMode] = useState<LocalAnalysisMode>('rules');
  const [analysis, setAnalysis] = useState<LocalAnalysisResult | null>(null);
  const [analysisError, setAnalysisError] = useState('');
  const [analysisProgress, setAnalysisProgress] = useState<LocalAnalysisProgress | null>(null);
  const [analyzing, setAnalyzing] = useState(false);
  const analysisRunRef = useRef(0);
  const analysisSourceRef = useRef<{ projectId: string; content: string; mode: LocalAnalysisMode } | null>(null);
  const currentAnalysisContent = extractWorkspaceText(project);
  const latestAnalysisContextRef = useRef({ projectId: project.id, content: currentAnalysisContent, mode: aiMode });
  latestAnalysisContextRef.current = { projectId: project.id, content: currentAnalysisContent, mode: aiMode };
  const analysisIsCurrent = Boolean(analysis && analysisSourceRef.current?.projectId === project.id && analysisSourceRef.current.content === currentAnalysisContent && analysisSourceRef.current.mode === aiMode);
  const pages = project.data?.workspacePages ?? [];
  const activePage = pages.find((page) => page.id === pageId) ?? pages[0];

  useEffect(() => {
    analysisRunRef.current += 1;
    setPageId('');
    setAnalysis(null);
    analysisSourceRef.current = null;
    setAnalysisError('');
    setAnalysisProgress(null);
    setAnalyzing(false);
  }, [project.id]);

  const updateData = (patch: Partial<NonNullable<Project['data']>>) => onChange({ ...project, data: { ...project.data, ...patch } });
  const runAnalysis = async () => {
    const context = latestAnalysisContextRef.current;
    const raw = context.content;
    if (!raw.trim()) {
      setAnalysisError('Agrega contenido al proyecto antes de analizarlo.');
      return;
    }
    const requestId = ++analysisRunRef.current;
    setAnalyzing(true);
    setAnalysis(null);
    analysisSourceRef.current = null;
    setAnalysisError('');
    setAnalysisProgress({ stage: 'starting' });
    try {
      const result = await analyzeLocally(raw, undefined, context.mode, (progress) => {
        if (analysisRunRef.current === requestId) setAnalysisProgress(progress);
      });
      const latest = latestAnalysisContextRef.current;
      if (analysisRunRef.current !== requestId) return;
      if (latest.projectId !== context.projectId || latest.content !== raw || latest.mode !== context.mode) {
        setAnalysis(null);
        setAnalysisError('El proyecto, el contenido o el modo cambió durante el análisis. Vuelve a analizar para aplicar hallazgos actuales.');
        return;
      }
      analysisSourceRef.current = context;
      setAnalysis(result);
    } catch (error) {
      if (analysisRunRef.current !== requestId) return;
      setAnalysisError(error instanceof Error ? error.message : 'No se pudo analizar el contenido local.');
    } finally {
      if (analysisRunRef.current === requestId) {
        setAnalyzing(false);
        setAnalysisProgress(null);
      }
    }
  };
  const addFindingsToContent = () => {
    if (!analysis || !analysisIsCurrent) return;
    const added = [`## Hallazgos de IA local: ${analysis.title}`, analysis.summary, ...analysis.keySentences.map((sentence) => `- ${sentence}`)].filter(Boolean).join('\n\n');
    updateData({ workspaceContent: [project.data?.workspaceContent?.trim(), added].filter(Boolean).join('\n\n') });
    onToast('Hallazgos añadidos a Contenido; revisa y edita antes de reutilizarlos');
  };
  const createPage = () => {
    const page = { id: createLocalId('workspace-page'), title: `Página ${pages.length + 1}`, content: '' };
    updateData({ workspacePages: [...pages, page] });
    setPageId(page.id);
    onToast('Página de apoyo creada y guardada localmente');
  };
  const updatePage = (id: string, patch: Partial<{ title: string; content: string }>) => updateData({ workspacePages: pages.map((page) => page.id === id ? { ...page, ...patch } : page) });
  const duplicatePage = () => {
    if (!activePage) return;
    const page = { ...activePage, id: createLocalId('workspace-page'), title: `${activePage.title} · copia` };
    const index = pages.findIndex((item) => item.id === activePage.id);
    const next = [...pages.slice(0, index + 1), page, ...pages.slice(index + 1)];
    updateData({ workspacePages: next });
    setPageId(page.id);
  };
  const deletePage = () => {
    if (!activePage || pages.length <= 1) return;
    const next = pages.filter((page) => page.id !== activePage.id);
    updateData({ workspacePages: next });
    setPageId(next[Math.max(0, pages.indexOf(activePage) - 1)]?.id ?? '');
    onToast('Página eliminada');
  };
  const block = () => {
    const result = addWorkspaceBlock(project);
    if ('error' in result) {
      onToast(result.error);
      return;
    }
    onChange(result.project);
    onToast(result.message);
  };
  const applyAnalysis = () => {
    if (!analysis || !analysisIsCurrent) return;
    const result = applyWorkspaceAnalysis(project, analysis);
    if ('error' in result) {
      onToast(result.error);
      return;
    }
    onChange(result.project);
    onToast(result.message);
  };

  return <section id="workspace-tool-panel" className="workspace-tool-panel" role="region" aria-labelledby="workspace-tool-panel-title">
    <div className="workspace-tool-panel-head"><div><span className="section-kicker">Herramienta transversal</span><h2 id="workspace-tool-panel-title">{toolLabels[tool]}</h2></div><div className="workspace-tool-panel-head-actions"><WorkspaceSaveIndicator compact /><button type="button" ref={closeButtonRef} className="icon-button workspace-tool-panel-close" aria-label={`Cerrar herramienta ${toolLabels[tool]}`} title="Cerrar herramienta (Esc)" onClick={onClose}>×</button></div></div>

    {tool === 'content' && <div className="workspace-tool-content"><label className="field-label" htmlFor="workspace-content-notes">Contenido complementario del proyecto</label><p className="workspace-tool-help">Notas comunes disponibles desde cualquier editor. El contenido especializado (documento, diapositivas, tablero o diagrama) permanece en su propio editor.</p><textarea id="workspace-content-notes" className="workspace-tool-textarea" value={project.data?.workspaceContent ?? ''} onChange={(event) => updateData({ workspaceContent: event.target.value })} placeholder="Escribe un brief, contexto, decisiones o material de referencia…" rows={5} /></div>}

    {tool === 'design' && <div className="workspace-design-options"><p className="workspace-tool-help">Elige el color de acento de la interfaz. Se guarda con el proyecto y se aplica en todos sus editores.</p>{accentOptions.map((option) => <button type="button" key={option.id} className={`workspace-accent-choice ${(project.data?.workspaceAccent ?? 'default') === option.id ? 'is-selected' : ''}`} onClick={() => updateData({ workspaceAccent: option.id })} aria-pressed={(project.data?.workspaceAccent ?? 'default') === option.id}><span style={{ backgroundColor: option.color }} /><strong>{option.label}</strong>{(project.data?.workspaceAccent ?? 'default') === option.id && <small>Actual</small>}</button>)}</div>}

    {tool === 'blocks' && <div className="workspace-block-tools"><p className="workspace-tool-help">Añade un elemento nativo al modelo actual: sección, diapositiva, tarjeta, fase, opción, paso o bloque de lienzo.</p><button type="button" className="primary-button" onClick={block}>＋ Añadir elemento compatible</button><p className="workspace-tool-help">Se respetan los criterios propios del editor, incluidos límites WIP, criterios de matriz y relaciones de ciclo.</p></div>}

    {tool === 'ai' && <div className="workspace-ai-tools"><p className="workspace-tool-help">Analiza texto del proyecto en un Worker del dispositivo. No se envía a un servidor ni se consulta ninguna URL desde este panel.</p><label className="field-label">Modo de análisis<select value={aiMode} onChange={(event) => setAiMode(event.target.value as LocalAnalysisMode)}><option value="rules">{localAiModes.rules.label}</option><option value="model">{localAiModes.model.label}</option></select></label><p className="workspace-tool-help">{localAiModes[aiMode].description}</p><button type="button" className="primary-button" onClick={() => void runAnalysis()} disabled={analyzing}>{analyzing ? analysisProgress?.stage === 'downloading' ? `Descargando modelo${analysisProgress.progress == null ? '…' : ` · ${Math.round(analysisProgress.progress)}%`}` : analysisProgress?.stage === 'generating' ? 'Analizando en este dispositivo…' : 'Preparando análisis…' : 'Analizar contenido local'}</button>{analysisError && <p className="workspace-tool-error" role="alert">{analysisError}</p>}{analysis && <article className="workspace-ai-result"><span className="section-kicker">{analysis.modelUsed ? 'Modelo local' : 'Reglas offline'} · {analysis.keywords.length} palabras clave</span><h3>{analysis.title}</h3><p>{analysis.summary}</p>{analysis.keySentences.length > 0 && <ul>{analysis.keySentences.map((sentence, index) => <li key={`${index}-${sentence}`}>{sentence}</li>)}</ul>}{analysis.modelError && <p className="workspace-tool-help">Nota del modelo: {analysis.modelError}</p>}{!analysisIsCurrent && <p className="workspace-tool-error" role="alert">Este resultado pertenece a una versión anterior del contenido o del modo. Vuelve a analizar antes de aplicarlo.</p>}<div className="workspace-ai-actions"><button type="button" className="primary-button" onClick={applyAnalysis} disabled={!analysisIsCurrent}>Aplicar hallazgos a este editor</button><button type="button" className="secondary-button" onClick={addFindingsToContent} disabled={!analysisIsCurrent}>Añadir hallazgos a Contenido</button></div></article>}</div>}

    {tool === 'pages' && <div className="workspace-pages-tools"><p className="workspace-tool-help">Páginas de apoyo comunes para notas y contexto. No reemplazan las páginas nativas de documentos ni las diapositivas de presentaciones.</p><div className="workspace-pages-toolbar"><div className="workspace-pages-list" role="tablist" aria-label="Páginas de apoyo">{pages.map((page, index) => <button type="button" role="tab" aria-selected={page.id === (activePage?.id ?? '')} className={page.id === activePage?.id ? 'is-active' : ''} key={page.id} onClick={() => setPageId(page.id)}>{page.title || `Página ${index + 1}`}</button>)}</div><button type="button" className="secondary-button" onClick={createPage}>＋ Página</button></div>{activePage ? <div className="workspace-page-editor"><input aria-label="Título de página de apoyo" value={activePage.title} onChange={(event) => updatePage(activePage.id, { title: event.target.value })} /><textarea aria-label={`Contenido de ${activePage.title}`} value={activePage.content} onChange={(event) => updatePage(activePage.id, { content: event.target.value })} placeholder="Escribe notas o contenido de apoyo…" rows={5} /><div><button type="button" className="secondary-button" onClick={duplicatePage}>Duplicar</button><button type="button" className="delete-element" onClick={deletePage} disabled={pages.length <= 1}>Eliminar</button></div></div> : <div className="workspace-pages-empty"><p>Aún no hay páginas de apoyo.</p><button type="button" className="primary-button" onClick={createPage}>Crear primera página</button></div>}</div>}

    {tool === 'history' && <div className="workspace-history-tools"><div className="workspace-history-actions"><button type="button" className="secondary-button" onClick={history.undo} disabled={!history.canUndo}>↶ Deshacer</button><button type="button" className="secondary-button" onClick={history.redo} disabled={!history.canRedo}>↷ Rehacer</button><span className="workspace-tool-help">Deshacer y rehacer cambios de esta sesión de edición.</span></div>{(project.history ?? []).length ? <ol className="workspace-history-list">{(project.history ?? []).slice(-20).reverse().map((operation) => <li key={operation.id}><strong>{operation.summary}</strong><time dateTime={operation.at}>{new Date(operation.at).toLocaleString()}</time>{Boolean(operation.changes?.length) && <HistoryDiff changes={operation.changes ?? []} />}</li>)}</ol> : <p className="workspace-tool-help">Los cambios nuevos aparecerán aquí con su diferencia de campos.</p>}</div>}
  </section>;
}
