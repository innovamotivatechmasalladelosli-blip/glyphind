import assert from 'node:assert/strict';
import test from 'node:test';
import { syncPresentationSlides } from './presentation-slides';

const manual = { id: 'manual', title: 'Introducción', body: 'Contexto propio' };
const linked = { id: 'linked-1', title: 'Mi título editado', body: 'Notas escritas por mí', diagramProjectId: 'project-1' };
const generated = { id: 'diagram-project-2', title: 'Proyecto 2', body: 'Resumen actualizado', diagramProjectId: 'project-2' };

test('mantiene posición y edición de diapositivas vinculadas existentes y agrega proyectos nuevos', () => {
  const result = syncPresentationSlides([linked, manual], [
    { id: 'diagram-project-1', title: 'Nombre actualizado', body: 'Nuevo resumen', diagramProjectId: 'project-1' },
    generated,
  ]);
  assert.deepEqual(result, [linked, manual, generated]);
});

test('separa el vínculo perdido sin borrar título, notas ni posición de la diapositiva', () => {
  const result = syncPresentationSlides([linked, manual], []);
  assert.deepEqual(result, [
    { id: 'linked-1', title: 'Mi título editado', body: 'Notas escritas por mí' },
    manual,
  ]);
});

test('no duplica vínculos existentes al refrescar varios diagramas', () => {
  const result = syncPresentationSlides([linked], [
    { id: 'diagram-project-1', title: 'Generado', body: 'Resumen', diagramProjectId: 'project-1' },
  ]);
  assert.equal(result.length, 1);
  assert.equal(result[0], linked);
});
