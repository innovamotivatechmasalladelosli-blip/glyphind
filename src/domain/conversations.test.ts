import assert from 'node:assert/strict';
import test from 'node:test';
import { appendConversationMessage, createChatConversation, hasConversationContent, hasConversationMessages, mergeChatConversations, normalizeChatConversation, recoverInterruptedConversations, type ChatConversation } from './conversations';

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
    citationChecks: [{ claim: 'La decisión aparece en el documento del proyecto.', citations: [1], status: 'matched' }],
  }, 120);
  assert.equal(updated.updatedAt, 120);
  assert.equal(updated.messages[0].citations?.[0].sourceId, 'source-1');
  assert.deepEqual(updated.messages[0].citationChecks?.[0], { claim: 'La decisión aparece en el documento del proyecto.', citations: [1], status: 'matched' });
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

test('cada mutación avanza updatedAt aunque Date.now devuelva el mismo milisegundo', () => {
  const original = { ...conversationFixture(), updatedAt: 500 };
  const first = appendConversationMessage(original, {
    id: 'message-1', role: 'user', content: 'Primera versión', createdAt: 500,
  }, 500);
  assert.equal(first.updatedAt, 501);
  const second = appendConversationMessage(first, {
    id: 'message-2', role: 'assistant', content: 'Respuesta', createdAt: 500,
  }, 500);
  assert.equal(second.updatedAt, 502);
});

test('un borrador vacío no es persistible hasta que contiene un mensaje', () => {
  const draft = conversationFixture();
  assert.equal(hasConversationMessages(draft), false);
  assert.equal(hasConversationContent(draft), false);
  const active = appendConversationMessage(draft, { id: 'message-1', role: 'user', content: 'Hola', createdAt: 200 });
  assert.equal(hasConversationMessages(active), true);
  assert.equal(hasConversationContent(active), true);
  assert.equal(hasConversationMessages(draft), false);
});

test('un borrador escrito se conserva y se limpia al enviar el mensaje', () => {
  const withDraft = { ...conversationFixture(), draft: 'Compara mis proyectos', updatedAt: 150 };
  const normalized = normalizeChatConversation(withDraft);
  assert.equal(normalized?.draft, 'Compara mis proyectos');
  assert.equal(hasConversationContent(normalized!), true);
  assert.equal(normalizeChatConversation({ ...withDraft, draft: 7 }), null);
  const sent = appendConversationMessage(normalized!, { id: 'message-1', role: 'user', content: 'Compara mis proyectos', createdAt: 200 }, 210);
  assert.equal(sent.draft, undefined);
  assert.equal(sent.title, 'Compara mis proyectos');
});

test('un cambio de alcance en una conversación vacía también cuenta como contenido guardable', () => {
  const scoped = { ...conversationFixture(), scope: { mode: 'general' as const, projectIds: [] } };
  assert.equal(hasConversationContent(scoped), true);
  assert.equal(hasConversationContent(conversationFixture()), false);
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
  assert.equal(normalizeChatConversation({ ...input, messages: [{ id: 'm1', role: 'assistant', content: 'x', createdAt: 1, citationChecks: [{ claim: 'x', citations: [0], status: 'matched' }] }] }), null);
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

test('recupera todas las conversaciones interrumpidas y avanza sus timestamps', () => {
  const first = { ...conversationFixture(), id: 'first', updatedAt: 100, messages: [{ id: 'm1', role: 'assistant' as const, content: 'Parte recibida', createdAt: 90, status: 'generating' as const }] };
  const second = { ...conversationFixture(), id: 'second', updatedAt: 200, messages: [{ id: 'm2', role: 'assistant' as const, content: '', createdAt: 190, status: 'generating' as const }] };
  const recovered = recoverInterruptedConversations([first, second], 500);
  assert.equal(recovered[0].messages[0].status, 'error');
  assert.equal(recovered[0].messages[0].content, 'Parte recibida');
  assert.equal(recovered[0].updatedAt, 500);
  assert.equal(recovered[1].messages[0].status, 'error');
  assert.equal(recovered[1].updatedAt, 500);
});

test('no recupera un mensaje que pertenece a una generación todavía activa', () => {
  const conversation = { ...conversationFixture(), messages: [{ id: 'active', role: 'assistant' as const, content: 'En curso', createdAt: 100, status: 'generating' as const }] };
  const recovered = recoverInterruptedConversations([conversation], 500, new Set(['active']));
  assert.strictEqual(recovered[0], conversation);
  assert.equal(recovered[0].messages[0].status, 'generating');
  assert.equal(recovered[0].updatedAt, 100);
});

test('no-op para conversaciones sin generaciones interrumpidas', () => {
  const conversation = { ...conversationFixture(), messages: [{ id: 'done', role: 'assistant' as const, content: 'Completa', createdAt: 100, status: 'complete' as const }] };
  const recovered = recoverInterruptedConversations([conversation], 500);
  assert.strictEqual(recovered[0], conversation);
});


test('conserva el alcance de cada mensaje para filtrar historial al cambiar el alcance de conversación', () => {
  const selectedScope = { mode: 'selected-projects' as const, projectIds: ['p1'] };
  const withUser = appendConversationMessage(conversationFixture(), {
    id: 'user-scoped', role: 'user', content: 'Consulta del proyecto seleccionado', createdAt: 200, scope: selectedScope,
  });
  const withAssistant = appendConversationMessage(withUser, {
    id: 'assistant-scoped', role: 'assistant', content: 'Respuesta local', createdAt: 210, scope: selectedScope,
  });
  const normalized = normalizeChatConversation(withAssistant);
  assert.deepEqual(normalized?.messages.map((message) => message.scope), [selectedScope, selectedScope]);
  assert.equal(normalizeChatConversation({
    ...withAssistant,
    messages: [{ id: 'bad-scope', role: 'assistant', content: 'x', createdAt: 1, scope: { mode: 'wide-open', projectIds: [] } }],
  }), null);
});
