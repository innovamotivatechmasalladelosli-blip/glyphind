import assert from 'node:assert/strict';
import test from 'node:test';
import { buildWorkspaceCommands, filterWorkspaceCommands } from './workspace-commands';

test('la paleta ofrece herramientas comunes y acciones frecuentes', () => {
  const commands = buildWorkspaceCommands(true, false);
  assert.ok(commands.some((command) => command.id === 'assistant' && command.group === 'Asistente'));
  assert.ok(commands.some((command) => command.id === 'content'));
  assert.ok(commands.some((command) => command.id === 'ai'));
  assert.ok(commands.some((command) => command.id === 'add-block'));
  assert.equal(commands.find((command) => command.id === 'undo')?.disabled, false);
  assert.equal(commands.find((command) => command.id === 'redo')?.disabled, true);
});

test('la búsqueda encuentra el Chat general por proyecto, conversación y guardado local', () => {
  const commands = buildWorkspaceCommands(true, true);
  assert.deepEqual(filterWorkspaceCommands(commands, 'chat proyectos'), [{
    id: 'assistant',
    label: 'Abrir Chat general',
    description: 'Pregunta sobre todos tus proyectos; conversaciones y borradores se guardan localmente.',
    keywords: ['chat', 'asistente', 'conversación', 'proyectos', 'autoguardado', 'local'],
    group: 'Asistente',
  }]);
  assert.deepEqual(filterWorkspaceCommands(commands, 'autoguardado'), [{
    id: 'assistant',
    label: 'Abrir Chat general',
    description: 'Pregunta sobre todos tus proyectos; conversaciones y borradores se guardan localmente.',
    keywords: ['chat', 'asistente', 'conversación', 'proyectos', 'autoguardado', 'local'],
    group: 'Asistente',
  }]);
});

test('la búsqueda ignora acentos y permite términos en distinto orden', () => {
  const commands = buildWorkspaceCommands(true, true);
  assert.deepEqual(filterWorkspaceCommands(commands, 'IA LOCAL').map((command) => command.id), ['ai']);
  assert.deepEqual(filterWorkspaceCommands(commands, 'anadir tarjeta').map((command) => command.id), ['blocks', 'add-block']);
  assert.deepEqual(filterWorkspaceCommands(commands, 'cambios deshacer').map((command) => command.id), ['history', 'undo']);
});

test('la acción de crear usa el nombre, la ayuda y las palabras clave del editor activo', () => {
  const expectations = [
    ['document', 'Añadir sección', 'página'],
    ['presentation', 'Añadir diapositiva', 'slide'],
    ['board', 'Añadir tarjeta', 'kanban'],
    ['timeline', 'Añadir fase', 'hito'],
    ['matrix', 'Añadir opción', 'criterio'],
    ['cycle', 'Añadir paso', 'secuencia'],
    ['venn', 'Añadir elemento', 'clasificar'],
  ] as const;
  for (const [projectType, label, searchableTerm] of expectations) {
    const commands = buildWorkspaceCommands(true, true, projectType);
    const addBlock = commands.find((command) => command.id === 'add-block');
    assert.equal(addBlock?.label, label);
    assert.ok(addBlock?.description);
    assert.ok(filterWorkspaceCommands(commands, searchableTerm).some((command) => command.id === 'add-block'));
  }
  assert.equal(buildWorkspaceCommands(true, true, 'mindmap').find((command) => command.id === 'add-block')?.label, 'Añadir bloque al lienzo');
});

test('la búsqueda vacía devuelve el catálogo completo y una búsqueda sin coincidencias queda vacía', () => {
  const commands = buildWorkspaceCommands(false, false);
  assert.equal(filterWorkspaceCommands(commands, '   ').length, commands.length);
  assert.deepEqual(filterWorkspaceCommands(commands, 'exportar a la nube'), []);
});
