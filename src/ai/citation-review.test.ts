import assert from 'node:assert/strict';
import test from 'node:test';
import { buildCitationChecks } from './citation-review';
import type { ConversationCitation } from '../domain/conversations';
const citations: ConversationCitation[] = [
  { projectId: 'p1', label: 'Plan de producto · Nota', excerpt: 'La accesibilidad será prioritaria para esta iteración.' },
  { projectId: 'p2', label: 'Cronograma · Entrega', excerpt: 'La revisión final está planeada para junio.' },
];
test('evalúa cada frase citada por separado y marca el respaldo semánticamente débil', () => {
  const answer = 'La accesibilidad será prioritaria [1]. La entrega final será en septiembre [2].';
  const checks = buildCitationChecks(answer, citations, [[0.84, 0.21], [0.19, 0.31]]);
  assert.equal(checks.length, 2);
  assert.equal(checks[0]?.status, 'matched');
  assert.equal(checks[0]?.citations[0], 1);
  assert.equal(checks[1]?.status, 'review');
  assert.equal(checks[1]?.citations[0], 2);
});
test('detecta una frase similar al contexto que no lleva referencia', () => {
  const checks = buildCitationChecks('La accesibilidad será prioritaria en esta iteración.', citations, [[0.78, 0.22]]);
  assert.deepEqual(checks, [{ claim: 'La accesibilidad será prioritaria en esta iteración.', citations: [1], status: 'missing' }]);
});
test('marca las citas inexistentes y el modo sin embeddings como revisión manual', () => {
  const invalid = buildCitationChecks('El equipo prioriza privacidad [9].', citations, [[0.75, 0.2]]);
  assert.equal(invalid[0]?.status, 'review');
  assert.deepEqual(buildCitationChecks('La accesibilidad importa [1].', citations)[0], {
    claim: 'La accesibilidad importa.', citations: [1], status: 'unavailable',
  });
});
test('no marca frases generales no relacionadas con los proyectos como afirmaciones sin cita', () => {
  assert.deepEqual(buildCitationChecks('En general, una buena planificación ayuda.', citations, [[0.12, 0.16]]), []);
});
