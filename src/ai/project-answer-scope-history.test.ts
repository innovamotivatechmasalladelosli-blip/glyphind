import assert from 'node:assert/strict';
import test from 'node:test';
import type { ConversationScope } from '../domain/conversations';
import { priorMessageWithinScope } from './project-answer-guard';

const general: ConversationScope = { mode: 'general', projectIds: [] };
const selectedOne: ConversationScope = { mode: 'selected-projects', projectIds: ['p1'] };
const selectedTwo: ConversationScope = { mode: 'selected-projects', projectIds: ['p1', 'p2'] };
const all: ConversationScope = { mode: 'all-projects', projectIds: [] };

test('conserva sólo historial del mismo modo o de alcance de proyectos compatible', () => {
  assert.equal(priorMessageWithinScope(general, general), true);
  assert.equal(priorMessageWithinScope(general, selectedOne), false);
  assert.equal(priorMessageWithinScope(general, all), false);
  assert.equal(priorMessageWithinScope(selectedOne, selectedTwo), true);
  assert.equal(priorMessageWithinScope(selectedTwo, selectedOne), false);
  assert.equal(priorMessageWithinScope(all, general), false);
  assert.equal(priorMessageWithinScope(all, selectedOne), false);
  assert.equal(priorMessageWithinScope(selectedOne, all), true);
});

test('trata como no confiable el historial antiguo sin metadatos al estrechar el alcance', () => {
  assert.equal(priorMessageWithinScope(undefined, selectedOne), false);
  assert.equal(priorMessageWithinScope(undefined, general), false);
  assert.equal(priorMessageWithinScope(undefined, all), true);
});
