export type WorkspaceToolId = 'content' | 'design' | 'blocks' | 'ai' | 'pages' | 'history';
export type WorkspaceCommandId = WorkspaceToolId | 'assistant' | 'add-block' | 'undo' | 'redo';
export type WorkspaceCommandGroup = 'Asistente' | 'Herramientas' | 'Acciones';

export type WorkspaceCommand = {
  id: WorkspaceCommandId;
  label: string;
  description: string;
  keywords: string[];
  group: WorkspaceCommandGroup;
  disabled?: boolean;
};

export function buildWorkspaceCommands(canUndo: boolean, canRedo: boolean): WorkspaceCommand[] {
  return [
    { id: 'assistant', label: 'Abrir Chat general', description: 'Pregunta sobre todos tus proyectos; conversaciones y borradores se guardan localmente.', keywords: ['chat', 'asistente', 'conversación', 'proyectos', 'autoguardado', 'local'], group: 'Asistente' },
    { id: 'content', label: 'Abrir Contenido', description: 'Notas y contexto compartidos entre editores.', keywords: ['notas', 'brief', 'contexto', 'referencias'], group: 'Herramientas' },
    { id: 'design', label: 'Abrir Diseño', description: 'Cambiar el color de acento de este proyecto.', keywords: ['color', 'apariencia', 'visual', 'tema'], group: 'Herramientas' },
    { id: 'blocks', label: 'Abrir Bloques', description: 'Ver acciones para añadir un elemento del tipo de proyecto.', keywords: ['elementos', 'estructura', 'crear', 'sección', 'tarjeta'], group: 'Herramientas' },
    { id: 'ai', label: 'Abrir IA local', description: 'Analizar contenido en este dispositivo; no se envía a la nube.', keywords: ['análisis', 'resumen', 'hallazgos', 'inteligencia artificial', 'offline'], group: 'Herramientas' },
    { id: 'pages', label: 'Abrir Páginas', description: 'Consultar y editar páginas de apoyo del proyecto.', keywords: ['páginas', 'apuntes', 'apoyo', 'notas'], group: 'Herramientas' },
    { id: 'history', label: 'Abrir Historial', description: 'Revisar cambios y deshacer o rehacer.', keywords: ['cambios', 'versiones', 'deshacer', 'rehacer'], group: 'Herramientas' },
    { id: 'add-block', label: 'Añadir elemento compatible', description: 'Agregar una sección, diapositiva, tarjeta, fase, opción o bloque.', keywords: ['crear', 'añadir', 'agregar', 'tarjeta', 'fase', 'diapositiva', 'opción', 'nodo'], group: 'Acciones' },
    { id: 'undo', label: 'Deshacer último cambio', description: 'Revertir el cambio más reciente de esta sesión.', keywords: ['cambios', 'revertir', 'volver', 'atrás'], group: 'Acciones', disabled: !canUndo },
    { id: 'redo', label: 'Rehacer cambio', description: 'Restaurar un cambio que se deshizo.', keywords: ['repetir', 'restaurar'], group: 'Acciones', disabled: !canRedo },
  ];
}

function normalizeSearch(value: string): string {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('es-MX').trim();
}

export function filterWorkspaceCommands(commands: WorkspaceCommand[], query: string): WorkspaceCommand[] {
  const terms = normalizeSearch(query).split(/\s+/).filter(Boolean);
  if (!terms.length) return commands;
  return commands.filter((command) => {
    const searchable = normalizeSearch([command.label, command.description, ...command.keywords].join(' '));
    return terms.every((term) => searchable.includes(term));
  });
}
