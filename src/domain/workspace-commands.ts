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

function addBlockCommand(projectType?: string): Pick<WorkspaceCommand, 'label' | 'description' | 'keywords'> {
  const byType: Record<string, Pick<WorkspaceCommand, 'label' | 'description' | 'keywords'>> = {
    document: { label: 'Añadir sección', description: 'Crear una nueva página editable dentro de este documento.', keywords: ['crear', 'sección', 'página', 'documento', 'texto'] },
    presentation: { label: 'Añadir diapositiva', description: 'Agregar una diapositiva editable a esta presentación.', keywords: ['crear', 'diapositiva', 'presentación', 'slide'] },
    board: { label: 'Añadir tarjeta', description: 'Crear una tarjeta en el primer carril con espacio disponible; respeta el límite WIP.', keywords: ['crear', 'tarjeta', 'tablero', 'kanban', 'pendiente'] },
    timeline: { label: 'Añadir fase', description: 'Agregar una fase al cronograma para completar fecha, duración y entregable.', keywords: ['crear', 'fase', 'cronograma', 'fecha', 'hito'] },
    matrix: { label: 'Añadir opción', description: 'Crear una opción con celdas listas para comparar en la matriz.', keywords: ['crear', 'opción', 'matriz', 'criterio', 'comparar'] },
    cycle: { label: 'Añadir paso', description: 'Agregar un paso y actualizar el orden de este ciclo.', keywords: ['crear', 'paso', 'ciclo', 'proceso', 'secuencia'] },
    venn: { label: 'Añadir elemento', description: 'Agregar un elemento sin asignar para clasificarlo en los conjuntos.', keywords: ['crear', 'elemento', 'conjunto', 'venn', 'clasificar'] },
    tasks: { label: 'Añadir pendiente', description: 'Agregar un bloque de trabajo al lienzo de pendientes.', keywords: ['crear', 'pendiente', 'tarea', 'lista'] },
    team: { label: 'Añadir rol o persona', description: 'Agregar un bloque para organizar roles y personas del equipo.', keywords: ['crear', 'rol', 'persona', 'equipo', 'miembro'] },
    community: { label: 'Añadir grupo o miembro', description: 'Agregar un bloque para organizar grupos y relaciones de la comunidad.', keywords: ['crear', 'grupo', 'miembro', 'comunidad', 'relación'] },
  };
  return byType[projectType ?? ''] ?? {
    label: 'Añadir bloque al lienzo',
    description: 'Crear un bloque editable en este diagrama.',
    keywords: ['crear', 'añadir', 'agregar', 'bloque', 'nodo', 'lienzo', 'tarjeta', 'fase', 'diapositiva', 'opción'],
  };
}

export function buildWorkspaceCommands(canUndo: boolean, canRedo: boolean, projectType?: string): WorkspaceCommand[] {
  const addBlock = addBlockCommand(projectType);
  return [
    { id: 'assistant', label: 'Abrir Chat general', description: 'Pregunta sobre todos tus proyectos; conversaciones y borradores se guardan localmente.', keywords: ['chat', 'asistente', 'conversación', 'proyectos', 'autoguardado', 'local'], group: 'Asistente' },
    { id: 'content', label: 'Abrir Contenido', description: 'Notas y contexto compartidos entre editores.', keywords: ['notas', 'brief', 'contexto', 'referencias'], group: 'Herramientas' },
    { id: 'design', label: 'Abrir Diseño', description: 'Cambiar el color de acento de este proyecto.', keywords: ['color', 'apariencia', 'visual', 'tema'], group: 'Herramientas' },
    { id: 'blocks', label: 'Abrir Bloques', description: 'Ver acciones para añadir un elemento del tipo de proyecto.', keywords: ['elementos', 'estructura', 'crear', 'sección', 'tarjeta'], group: 'Herramientas' },
    { id: 'ai', label: 'Abrir IA local', description: 'Analizar contenido en este dispositivo; no se envía a la nube.', keywords: ['análisis', 'resumen', 'hallazgos', 'inteligencia artificial', 'offline'], group: 'Herramientas' },
    { id: 'pages', label: 'Abrir Páginas', description: 'Consultar y editar páginas de apoyo del proyecto.', keywords: ['páginas', 'apuntes', 'apoyo', 'notas'], group: 'Herramientas' },
    { id: 'history', label: 'Abrir Historial', description: 'Revisar cambios y deshacer o rehacer.', keywords: ['cambios', 'versiones', 'deshacer', 'rehacer'], group: 'Herramientas' },
    { id: 'add-block', ...addBlock, group: 'Acciones' },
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
