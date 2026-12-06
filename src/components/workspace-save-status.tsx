import { createContext, useContext, type ReactNode } from 'react';
import type { WorkspaceSaveStatus } from '../storage/workspace-autosave';

export type WorkspaceStorageMode = 'cargando' | 'indexeddb' | 'localStorage';
export type WorkspaceSaveContextValue = {
  status: WorkspaceSaveStatus;
  storageMode: WorkspaceStorageMode;
  error?: string;
  onRetry: () => void;
};

const WorkspaceSaveContext = createContext<WorkspaceSaveContextValue>({
  status: 'loading',
  storageMode: 'cargando',
  error: undefined,
  onRetry: () => undefined,
});

export function WorkspaceSaveProvider({ value, children }: { value: WorkspaceSaveContextValue; children: ReactNode }) {
  return <WorkspaceSaveContext.Provider value={value}>{children}</WorkspaceSaveContext.Provider>;
}

export function WorkspaceSaveIndicator({ compact = false }: { compact?: boolean }) {
  const { status, storageMode, error, onRetry } = useContext(WorkspaceSaveContext);
  const label = status === 'loading' ? 'Preparando guardado…'
    : status === 'pending' ? 'Cambios pendientes…'
      : status === 'saving' ? 'Guardando…'
        : status === 'error' ? 'No se pudo guardar'
          : storageMode === 'localStorage' ? 'Guardado local · modo alternativo'
            : 'Guardado en este dispositivo';
  const title = status === 'error'
    ? `No se confirmó el guardado. ${error || 'Reintenta para conservar los cambios.'}`
    : storageMode === 'localStorage'
      ? 'Guardado local mediante el almacenamiento alternativo del navegador.'
      : 'Los proyectos se guardan en este dispositivo; no se envían a la nube.';
  return <span className={`workspace-save-indicator is-${status}${compact ? ' is-compact' : ''}`} role="status" aria-live="polite" title={title}>
    <i aria-hidden="true" />
    <span className="workspace-save-label">{label}</span>
    {status === 'error' && <button type="button" onClick={onRetry}>Reintentar</button>}
  </span>;
}
