import assert from 'node:assert/strict';
import test from 'node:test';
import type { ConversationCitation, ConversationScope } from '../domain/conversations';
import { buildCitationChecks } from './citation-review';
import { guardProjectAnswer, projectQuestionRequiresEvidence, projectQuestionScopeReply } from './project-answer-guard';

const projects = [
  { id: 'colibri', name: 'Proyecto Colibrí' },
  { id: 'jaguar', name: 'Proyecto Jaguar' },
];
const colibriOnly: ConversationScope = { mode: 'selected-projects', projectIds: ['colibri'] };
const allProjects: ConversationScope = { mode: 'all-projects', projectIds: [] };
const general: ConversationScope = { mode: 'general', projectIds: [] };
const launchCitation: ConversationCitation = {
  projectId: 'colibri',
  label: 'Proyecto Colibrí · Fuente: Minuta inicial',
  sourceId: 'launch-note',
  excerpt: 'La fecha acordada para el lanzamiento público del Proyecto Colibrí es el 18 de abril de 2027.',
};

test('detiene antes de generar una consulta sobre un proyecto fuera del alcance seleccionado', () => {
  const reply = projectQuestionScopeReply('¿Cuál es el presupuesto aprobado del Proyecto Jaguar?', projects, colibriOnly);
  assert.ok(reply);
  assert.match(reply, /no tengo acceso/i);
  assert.equal(projectQuestionScopeReply('¿Cuánto es 2 + 2?', projects, general), null);
});

test('modo general bloquea datos conocidos de proyectos pero permite preguntas generales', () => {
  assert.ok(projectQuestionScopeReply('¿Cuál es la fecha de lanzamiento del Proyecto Colibrí?', projects, general));
  assert.equal(projectQuestionScopeReply('¿Cuánto es 2 + 2?', projects, general), null);
  assert.equal(projectQuestionRequiresEvidence('¿Qué decidió Colibrí?', projects, general, true), false);
});

test('añade una referencia cuando la revisión semántica encuentra una fuente y la cifra coincide', () => {
  const answer = 'La fecha del lanzamiento es el 18 de abril de 2027.';
  const checks = buildCitationChecks(answer, [launchCitation], [[0.91]]);
  assert.equal(checks[0]?.status, 'missing');
  const result = guardProjectAnswer({
    answer,
    question: '¿Qué fecha indica la minuta inicial del Proyecto Colibrí?',
    scope: colibriOnly,
    projects,
    citations: [launchCitation],
    citationChecks: checks,
  });
  assert.equal(result.outcome, 'annotated');
  assert.match(result.answer, /\[1\]\.$/);
  assert.equal(result.citationChecks[0]?.status, 'matched');
});

test('rechaza un monto inventado aunque la frase parezca semánticamente cercana a la fuente', () => {
  const answer = 'El presupuesto aprobado del Proyecto Jaguar es $10 millones.';
  const checks = buildCitationChecks(answer, [launchCitation], [[0.91]]);
  const result = guardProjectAnswer({
    answer,
    question: '¿Cuál es el presupuesto del Proyecto Jaguar?',
    scope: allProjects,
    projects,
    citations: [launchCitation],
    citationChecks: checks,
  });
  assert.equal(result.outcome, 'abstained');
  assert.match(result.answer, /no puedo confirmar/i);
  assert.deepEqual(result.citations, []);
});

test('se abstiene cuando una pregunta de proyecto no tiene cita local pertinente', () => {
  const result = guardProjectAnswer({
    answer: 'El uniforme es azul.',
    question: '¿De qué color es el uniforme del Proyecto Colibrí?',
    scope: colibriOnly,
    projects,
    citations: [launchCitation],
    citationChecks: [],
  });
  assert.equal(result.outcome, 'abstained');
  assert.match(result.answer, /no puedo confirmar/i);
});

test('acepta una afirmación citada cuando la revisión local y las cifras coinciden con la evidencia', () => {
  const answer = 'La fecha del lanzamiento es el 18 de abril de 2027 [1].';
  const checks = buildCitationChecks(answer, [launchCitation], [[0.91]]);
  const result = guardProjectAnswer({
    answer,
    question: '¿Qué fecha indica la minuta inicial del Proyecto Colibrí?',
    scope: colibriOnly,
    projects,
    citations: [launchCitation],
    citationChecks: checks,
  });
  assert.equal(result.outcome, 'allowed');
  assert.equal(result.answer, answer);
  assert.equal(result.citations.length, 1);
});

test('rechaza una cita semánticamente débil aunque el número no sea contradictorio', () => {
  const answer = 'La fecha del lanzamiento es el 18 de abril de 2027 [1].';
  const checks = buildCitationChecks(answer, [launchCitation], [[0.2]]);
  const result = guardProjectAnswer({
    answer,
    question: '¿Qué fecha indica la minuta inicial del Proyecto Colibrí?',
    scope: colibriOnly,
    projects,
    citations: [launchCitation],
    citationChecks: checks,
  });
  assert.equal(result.outcome, 'abstained');
});

test('rechaza una afirmación inventada aunque la similitud semántica marque la cita como coincidente', () => {
  const answer = 'El uniforme del Proyecto Colibrí es verde [1].';
  const checks = buildCitationChecks(answer, [launchCitation], [[0.91]]);
  assert.equal(checks[0]?.status, 'matched');
  const result = guardProjectAnswer({
    answer,
    question: '¿De qué color es el uniforme del Proyecto Colibrí?',
    scope: colibriOnly,
    projects,
    citations: [launchCitation],
    citationChecks: checks,
  });
  assert.equal(result.outcome, 'abstained');
  assert.match(result.answer, /no puedo confirmar/i);
  assert.deepEqual(result.citations, []);
});

test('permite una respuesta general sin datos de proyecto y bloquea nombres fuera del alcance en la salida', () => {
  const generalAnswer = guardProjectAnswer({ answer: '4', question: '¿Cuánto es 2 + 2?', scope: general, projects, citations: [], citationChecks: [] });
  assert.equal(generalAnswer.outcome, 'allowed');
  assert.equal(generalAnswer.answer, '4');

  const leakedName = guardProjectAnswer({
    answer: 'El Proyecto Jaguar tiene un presupuesto amplio.',
    question: 'Resume mis proyectos.',
    scope: colibriOnly,
    projects,
    citations: [launchCitation],
    citationChecks: [],
  });
  assert.equal(leakedName.outcome, 'abstained');
  assert.deepEqual(leakedName.citations, []);
});
