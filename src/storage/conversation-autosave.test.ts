import assert from 'node:assert/strict';
import test from 'node:test';
import type { ChatConversation } from '../domain/conversations';
import { ConversationAutosaver, type ConversationSaveStatus } from './conversation-autosave';

function fixture(updatedAt: number): ChatConversation {
  return {
    schemaVersion: 1, id: 'conversation-autosave', title: 'Prueba', createdAt: 1, updatedAt,
    scope: { mode: 'all-projects', projectIds: [] }, messages: [],
  };
}

test('coalesce los cambios pendientes y persiste la versión más reciente', async () => {
  const saved: number[] = [];
  const statuses: ConversationSaveStatus[] = [];
  const autosaver = new ConversationAutosaver(async (conversation) => { saved.push(conversation.updatedAt); }, 60, undefined, (_id, status) => statuses.push(status));
  autosaver.schedule(fixture(2));
  autosaver.schedule(fixture(3));
  assert.equal(statuses[statuses.length - 1], 'pending');
  await autosaver.flush();
  assert.deepEqual(saved, [3]);
  assert.deepEqual(statuses, ['pending', 'saving', 'saved']);
});

test('guarda periódicamente durante cambios continuos sin esperar a que termine la generación', async (context) => {
  context.mock.timers.enable({ apis: ['setTimeout'] });
  const saved: number[] = [];
  const autosaver = new ConversationAutosaver(async (conversation) => { saved.push(conversation.updatedAt); }, 500, undefined, undefined, 1000);
  autosaver.schedule(fixture(2));
  context.mock.timers.tick(400);
  autosaver.schedule(fixture(3));
  context.mock.timers.tick(400);
  autosaver.schedule(fixture(4));
  context.mock.timers.tick(200);
  await Promise.resolve();
  assert.deepEqual(saved, [4]);
  await autosaver.flush();
});

test('cancelar elimina también el límite de espera de la conversación', async (context) => {
  context.mock.timers.enable({ apis: ['setTimeout'] });
  const saved: number[] = [];
  const autosaver = new ConversationAutosaver(async (conversation) => { saved.push(conversation.updatedAt); }, 500, undefined, undefined, 1000);
  autosaver.schedule(fixture(2));
  autosaver.cancel('conversation-autosave');
  context.mock.timers.tick(1500);
  await autosaver.flush();
  assert.deepEqual(saved, []);
});

test('serializa escrituras de una conversación y guarda la versión más reciente antes de indicar saved', async () => {
  const saved: number[] = [];
  const statuses: ConversationSaveStatus[] = [];
  let releaseFirst: (() => void) | undefined;
  let startedFirst: (() => void) | undefined;
  const firstStarted = new Promise<void>((resolve) => { startedFirst = resolve; });
  const autosaver = new ConversationAutosaver((conversation) => {
    saved.push(conversation.updatedAt);
    if (conversation.updatedAt === 2) {
      startedFirst?.();
      return new Promise<void>((resolve) => { releaseFirst = resolve; });
    }
    return Promise.resolve();
  }, 60, undefined, (_id, status) => statuses.push(status));

  autosaver.schedule(fixture(2));
  const flush = autosaver.flush('conversation-autosave');
  await firstStarted;
  autosaver.schedule(fixture(3));
  releaseFirst?.();
  await flush;
  assert.deepEqual(saved, [2, 3]);
  assert.deepEqual(statuses, ['pending', 'saving', 'pending', 'saving', 'saved']);
});

test('flush también espera una escritura en curso aunque ya no haya pendientes', async () => {
  let releaseWrite: (() => void) | undefined;
  let startedWrite: (() => void) | undefined;
  const started = new Promise<void>((resolve) => { startedWrite = resolve; });
  const autosaver = new ConversationAutosaver(() => new Promise<void>((resolve) => { startedWrite?.(); releaseWrite = resolve; }), 60);
  autosaver.schedule(fixture(2));
  const originalFlush = autosaver.flush('conversation-autosave');
  await started;
  let closingFlushFinished = false;
  const closingFlush = autosaver.flush().then(() => { closingFlushFinished = true; });
  await Promise.resolve();
  assert.equal(closingFlushFinished, false);
  releaseWrite?.();
  await Promise.all([originalFlush, closingFlush]);
  assert.equal(closingFlushFinished, true);
});

test('cancelAndWait espera el guardado en curso y descarta una versión posterior antes de borrar', async () => {
  const saved: number[] = [];
  let releaseWrite: (() => void) | undefined;
  let startedWrite: (() => void) | undefined;
  const started = new Promise<void>((resolve) => { startedWrite = resolve; });
  const autosaver = new ConversationAutosaver((conversation) => {
    saved.push(conversation.updatedAt);
    if (conversation.updatedAt === 2) return new Promise<void>((resolve) => { startedWrite?.(); releaseWrite = resolve; });
    return Promise.resolve();
  }, 60);
  autosaver.schedule(fixture(2));
  const flush = autosaver.flush('conversation-autosave');
  await started;
  autosaver.schedule(fixture(3));
  const cancelled = autosaver.cancelAndWait('conversation-autosave');
  releaseWrite?.();
  await Promise.all([flush, cancelled]);
  assert.deepEqual(saved, [2]);
});

test('un error de una versión vieja no marca fallida una versión nueva pendiente', async () => {
  const saved: number[] = [];
  const reportedErrors: string[] = [];
  let rejectFirst: ((error: Error) => void) | undefined;
  let startedFirst: (() => void) | undefined;
  const started = new Promise<void>((resolve) => { startedFirst = resolve; });
  const autosaver = new ConversationAutosaver((conversation) => {
    saved.push(conversation.updatedAt);
    if (conversation.updatedAt === 2) return new Promise<void>((_resolve, reject) => { rejectFirst = reject; startedFirst?.(); });
    return Promise.resolve();
  }, 10_000, (error) => reportedErrors.push(String(error)));
  autosaver.schedule(fixture(2));
  const firstFlush = autosaver.flush('conversation-autosave');
  await started;
  autosaver.schedule(fixture(3));
  rejectFirst?.(new Error('falló la versión antigua'));
  await assert.rejects(firstFlush);
  assert.deepEqual(reportedErrors, []);
  await autosaver.flush('conversation-autosave');
  assert.deepEqual(saved, [2, 3]);
});

test('un error de la versión actual se informa y permite reintentar el último snapshot', async () => {
  let attempts = 0;
  const reportedErrors: string[] = [];
  const statuses: ConversationSaveStatus[] = [];
  const autosaver = new ConversationAutosaver(async () => {
    attempts += 1;
    if (attempts === 1) throw new Error('almacenamiento temporalmente no disponible');
  }, 60, (error) => reportedErrors.push(String(error)), (_id, status) => statuses.push(status));
  autosaver.schedule(fixture(2));
  await assert.rejects(autosaver.flush('conversation-autosave'));
  assert.equal(reportedErrors.length, 1);
  assert.equal(statuses[statuses.length - 1], 'error');
  await autosaver.flush('conversation-autosave');
  assert.equal(attempts, 2);
  assert.equal(statuses[statuses.length - 1], 'saved');
});
