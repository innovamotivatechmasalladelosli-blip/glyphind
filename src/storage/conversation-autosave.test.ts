import assert from 'node:assert/strict';
import test from 'node:test';
import type { ChatConversation } from '../domain/conversations';
import { ConversationAutosaver } from './conversation-autosave';

function fixture(updatedAt: number): ChatConversation {
  return {
    schemaVersion: 1, id: 'conversation-autosave', title: 'Prueba', createdAt: 1, updatedAt,
    scope: { mode: 'all-projects', projectIds: [] }, messages: [],
  };
}

test('coalesce los cambios pendientes y persiste la versión más reciente', async () => {
  const saved: number[] = [];
  const autosaver = new ConversationAutosaver(async (conversation) => { saved.push(conversation.updatedAt); }, 60);
  autosaver.schedule(fixture(2));
  autosaver.schedule(fixture(3));
  await autosaver.flush();
  assert.deepEqual(saved, [3]);
});

test('serializa escrituras de una conversación para que una versión anterior no cierre sobre la nueva', async () => {
  const saved: number[] = [];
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
  }, 60);

  autosaver.schedule(fixture(2));
  const flush = autosaver.flush('conversation-autosave');
  await firstStarted;
  autosaver.schedule(fixture(3));
  releaseFirst?.();
  await flush;
  assert.deepEqual(saved, [2, 3]);
});
