import assert from 'node:assert/strict';
import test from 'node:test';
import { appendConversationMessage, createChatConversation, hasConversationMessages, mergeChatConversations, normalizeChatConversation, type ChatConversation } from './conversations';

function conversationFixture(): ChatConversation {
  return {
    schemaVersion: 1,
    id: 'conversation-test',
    title: 'Nueva conversación',
    createdAt: 100,
    updatedAt: 100,
    scope: { mode: 'all-projects', projectIds: [] },
    messages: [],
  };
}

test('crea conversaciones con alcance general a proyectos y guarda referencias citables', () => {
  const created = createChatConversation(123);
  assert.equal(created.createdAt, 123);
  assert.equal(created.updatedAt, 123);
  assert.equal(created.scope.mode, 'all-projects');
  assert.deepEqual(created.scope.projectIds, []);

  const updated = appendConversationMessage(conversationFixture(), {
    id: 'message-1',
    role: 'assistant',
    content: 'La decisión aparece en el documento del proyecto.',
    createdAt: 110,
    citations: [{ projectId: 'project-1', sourceId: 'source-1', label: 'Documento de producto', excerpt: 'Decisión registrada' }],
  }, 120);
  assert.equal(updated.updatedAt, 120);
  assert.equal(updated.messages[0].citations?.[0].sourceId, 'source-1');
});

test('el primer mensaje del usuario propone un título y no muta la conversación anterior', () => {
  const original = conversationFixture();
  const updated = appendConversationMessage(original, {
    id: 'message-1', role: 'user', content: '  Compara mis proyectos de investigación  ', createdAt: 200,
  }, 210);
  assert.equal(updated.title, 'Compara mis proyectos de investigación');
  assert.equal(original.messages.length, 0);
  assert.equal(original.title, 'Nueva conversación');
});

test('un borrador vacío no es persistible hasta que contiene un mensaje', () => {
  const draft = conversationFixture();
  assert.equal(hasConversationMessages(draft), false);
  const active = appendConversationMessage(draft, { id: 'message-1', role: 'user', content: 'Hola', createdAt: 200 });
  assert.equal(hasConversationMessages(active), true);
  assert.equal(hasConversationMessages(draft), false);
});

test('normaliza IDs de proyectos repetidos y rechaza datos/versiones inválidas', () => {
  const input = {
    ...conversationFixture(),
    scope: { mode: 'selected-projects', projectIds: ['p1', 'p1', 'p2'] },
  };
  const normalized = normalizeChatConversation(input);
  assert.deepEqual(normalized?.scope.projectIds, ['p1', 'p2']);
  assert.equal(normalizeChatConversation({ ...input, schemaVersion: 2 }), null);
  assert.equal(normalizeChatConversation({ ...input, messages: [{ id: 'm1', role: 'tool', content: 'x', createdAt: 1 }] }), null);
  assert.equal(normalizeChatConversation({ ...input, scope: { mode: 'selected-projects', projectIds: [''] } }), null);
});

test('fusiona respaldos sin reemplazar conversaciones locales más recientes', () => {
  const local = { ...conversationFixture(), title: 'Local reciente', updatedAt: 300 };
  const backupOld = { ...conversationFixture(), title: 'Respaldo anterior', updatedAt: 200 };
  const backupNew = { ...conversationFixture(), id: 'conversation-new', title: 'Desde respaldo', updatedAt: 250 };
  const merged = mergeChatConversations([local], [backupOld, backupNew, { id: 'invalido' }]);
  assert.deepEqual(merged.map(({ id }) => id), ['conversation-test', 'conversation-new']);
  assert.equal(merged[0].title, 'Local reciente');
  assert.equal(merged[1].title, 'Desde respaldo');
});
