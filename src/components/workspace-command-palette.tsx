import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { buildWorkspaceCommands, filterWorkspaceCommands, type WorkspaceCommandId } from '../domain/workspace-commands';

type WorkspaceCommandPaletteProps = {
  canUndo: boolean;
  canRedo: boolean;
  projectType?: string;
  onRun: (id: WorkspaceCommandId) => void;
  onClose: () => void;
  triggerRef: { current: HTMLButtonElement | null };
};

export function WorkspaceCommandPalette({ canUndo, canRedo, projectType, onRun, onClose, triggerRef }: WorkspaceCommandPaletteProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const commands = useMemo(() => buildWorkspaceCommands(canUndo, canRedo, projectType), [canUndo, canRedo, projectType]);
  const matches = useMemo(() => filterWorkspaceCommands(commands, query), [commands, query]);
  const activeCommand = matches[activeIndex];

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (!dialog.open) dialog.showModal();
    inputRef.current?.focus();
    return () => {
      if (dialog.open) dialog.close();
      triggerRef.current?.focus();
    };
  }, [triggerRef]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  useEffect(() => {
    if (activeIndex >= matches.length) setActiveIndex(Math.max(0, matches.length - 1));
  }, [activeIndex, matches.length]);

  const runCommand = (id: WorkspaceCommandId) => {
    const command = commands.find((item) => item.id === id);
    if (!command || command.disabled) return;
    onRun(id);
    onClose();
  };

  const handleSearchKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setActiveIndex((index) => Math.min(index + 1, Math.max(0, matches.length - 1)));
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActiveIndex((index) => Math.max(0, index - 1));
    } else if (event.key === 'Home' && matches.length) {
      event.preventDefault();
      setActiveIndex(0);
    } else if (event.key === 'End' && matches.length) {
      event.preventDefault();
      setActiveIndex(matches.length - 1);
    } else if (event.key === 'Enter' && activeCommand && !activeCommand.disabled) {
      event.preventDefault();
      runCommand(activeCommand.id);
    }
  };

  return <dialog id="workspace-command-dialog" ref={dialogRef} className="workspace-command-dialog" aria-labelledby="workspace-command-title" onCancel={(event) => { event.preventDefault(); onClose(); }}>
    <div className="workspace-command-shell">
      <header className="workspace-command-head">
        <div><span className="section-kicker">Glyphind · acceso rápido</span><h2 id="workspace-command-title">Buscar herramientas y acciones</h2></div>
        <button type="button" className="icon-button" aria-label="Cerrar búsqueda de herramientas" onClick={onClose}>×</button>
      </header>
      <div className="workspace-command-search">
        <span aria-hidden="true">⌕</span>
        <input
          ref={inputRef}
          type="search"
          role="combobox"
          aria-label="Buscar chat, herramienta o acción"
          aria-autocomplete="list"
          aria-expanded="true"
          aria-controls="workspace-command-results"
          aria-describedby="workspace-command-hint"
          aria-activedescendant={activeCommand ? `workspace-command-${activeCommand.id}` : undefined}
          placeholder="Ej. chat, proyectos, notas, IA local, deshacer…"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={handleSearchKeyDown}
          autoComplete="off"
          spellCheck={false}
        />
        <kbd>Esc</kbd>
      </div>
      <p className="workspace-command-hint" id="workspace-command-hint">Usa ↑ y ↓ para recorrer, Enter para ejecutar y Esc para cerrar. La búsqueda acepta palabras sin acento.</p>
      <div id="workspace-command-results" className="workspace-command-results" role="listbox" aria-label="Resultados de herramientas y acciones">
        {(['Asistente', 'Herramientas', 'Acciones'] as const).map((group) => {
          const grouped = matches.map((command, index) => ({ command, index })).filter(({ command }) => command.group === group);
          if (!grouped.length) return null;
          return <section className="workspace-command-group" key={group} role="group" aria-label={group}>
            <h3>{group}</h3>
            {grouped.map(({ command, index }) => <div
              key={command.id}
              id={`workspace-command-${command.id}`}
              className={`workspace-command-option ${index === activeIndex ? 'is-active' : ''} ${command.disabled ? 'is-disabled' : ''}`}
              role="option"
              aria-selected={index === activeIndex}
              aria-disabled={command.disabled || undefined}
              onMouseMove={() => setActiveIndex(index)}
              onClick={() => runCommand(command.id)}
            >
              <span className="workspace-command-option-copy"><strong>{command.label}</strong><small>{command.description}</small></span>
              {command.id === 'undo' || command.id === 'redo' ? <kbd>{command.id === 'undo' ? '⌘/Ctrl Z' : '⇧⌘/Ctrl Z'}</kbd> : command.id === 'add-block' ? <kbd>Acción</kbd> : <kbd>Abrir</kbd>}
            </div>)}
          </section>;
        })}
        {!matches.length && <p className="workspace-command-empty" role="status">No hay herramientas o acciones que coincidan. Prueba con otra palabra.</p>}
      </div>
      <footer className="workspace-command-footer"><span>Los cambios siguen guardándose localmente.</span><kbd>⌘K / Ctrl K</kbd></footer>
    </div>
  </dialog>;
}
