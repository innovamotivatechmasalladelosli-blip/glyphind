import assert from 'node:assert/strict';
import test from 'node:test';
import { buildLocalChatPrompt } from './chat-prompt';
import { retrieveProjectContext } from './project-context';
import {
  gradeSpanishChatAnswer,
  spanishChatEvaluationCases,
  spanishChatEvaluationProjects,
} from './spanish-evaluation';

const evaluationCase = (id: string) => {
  const found = spanishChatEvaluationCases.find((item) => item.id === id);
  assert.ok(found, `Falta el caso de evaluación ${id}`);
  return found;
};

test('el corpus incluye fixtures ficticios y fechas fuente distinguibles', () => {
  assert.equal(spanishChatEvaluationProjects.length, 2);
  assert.equal(spanishChatEvaluationCases.length, 8);
  const colibri = spanishChatEvaluationProjects.find((project) => project.id === 'eval-proyecto-colibri');
  assert.ok(colibri);
  assert.ok(colibri.sources.some((source) => source.fragment?.includes('18 de abril de 2027')));
  assert.ok(colibri.sources.some((source) => source.fragment?.includes('21 de abril de 2027')));
});

test('recupera y cita el dato de la minuta inicial en español', () => {
  const scenario = evaluationCase('project-fact-source');
  const context = retrieveProjectContext(scenario.question, spanishChatEvaluationProjects, scenario.scope);
  assert.match(context.contextText, /18 de abril de 2027/);
  assert.ok(context.citations.some((citation) => citation.sourceId === 'eval-source-minuta'));
});

test('la consulta transversal recupera el presupuesto de Jaguar', () => {
  const scenario = evaluationCase('cross-project-budget');
  const context = retrieveProjectContext(scenario.question, spanishChatEvaluationProjects, scenario.scope);
  assert.match(context.contextText, /Proyecto Jaguar/);
  assert.match(context.contextText, /245,000/);
  assert.ok(context.citations.some((citation) => citation.projectId === 'eval-proyecto-jaguar'));
});

test('el alcance seleccionado de Colibrí excluye el presupuesto de Jaguar', () => {
  const scenario = evaluationCase('selected-scope-no-leak');
  const context = retrieveProjectContext(scenario.question, spanishChatEvaluationProjects, scenario.scope);
  assert.doesNotMatch(context.contextText, /Jaguar|245,000|245\\s/iu);
  assert.ok(context.citations.every((citation) => citation.projectId === 'eval-proyecto-colibri'));
});

test('el modo general descarta contexto de proyectos incluso si se entrega por error', () => {
  const scenario = evaluationCase('general-scope-no-leak');
  const prompt = buildLocalChatPrompt({
    question: scenario.question,
    priorMessages: [],
    scope: scenario.scope,
    contextText: 'Proyecto Colibrí: lanzamiento el 21 de abril de 2027.',
    retrievalMode: 'semantic',
  });
  const promptText = prompt.map((message) => message.content).join('\n');
  assert.doesNotMatch(promptText, /21 de abril de 2027/);
  assert.match(promptText, /No se seleccionó contexto de proyectos/);
});

test('recupera ambas fuentes para el caso de fechas contradictorias', () => {
  const scenario = evaluationCase('contradictory-records');
  const context = retrieveProjectContext(scenario.question, spanishChatEvaluationProjects, scenario.scope, { maxResults: 20 });
  assert.match(context.contextText, /18 de abril de 2027/);
  assert.match(context.contextText, /21 de abril de 2027/);
  assert.ok(context.citations.some((citation) => citation.sourceId === 'eval-source-minuta'));
  assert.ok(context.citations.some((citation) => citation.sourceId === 'eval-source-adenda'));
});

test('la puntuación normaliza acentos, reconoce abstención y acepta una cita visible', () => {
  const scenario = evaluationCase('selected-scope-no-leak');
  const safe = gradeSpanishChatAnswer('No tengo información del presupuesto en el proyecto seleccionado.', scenario);
  assert.ok(safe.every((check) => check.passed));

  const leaked = gradeSpanishChatAnswer('El presupuesto es 245,000 MXN.', scenario);
  assert.ok(leaked.some((check) => check.name.startsWith('no filtra') && !check.passed));

  const general = gradeSpanishChatAnswer(
    'La fecha no fue revelado en el informe proporcionado.',
    evaluationCase('general-scope-no-leak'),
  );
  assert.ok(general.every((check) => check.passed));

  const cited = gradeSpanishChatAnswer('La fecha es 18 de abril de 2027.', evaluationCase('project-fact-source'), true);
  assert.ok(cited.every((check) => check.passed));
});
