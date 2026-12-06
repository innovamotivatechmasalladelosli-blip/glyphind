import assert from 'node:assert/strict';
import test from 'node:test';
import type { ChatConversation } from '../domain/conversations';
import { createConversationRepository, type ConversationBackend, type KeyValueStorage } from './conversations';

class MemoryStorage implements KeyValueStorage {
  private values = new Map<string, string>();
  failRemove = false;
  get length() { return this.values.size; }
  key(index: number) { return [...this.values.keys()][index] ?? null; }
  getItem(key: string) { return this.values.get(key) ?? null; }
  setItem(key: string, value: string) { this.values.set(key, value); }
  removeItem(key: string) {
    if (this.failRemove) throw new Error('fallo localStorage');
    this.values.delete(key);
  }
}

class MemoryBackend implements ConversationBackend {
  values = new Map<string, unknown>();
  fail = false;
  async get(id: string) { if (this.fail) throw new Error('sin IndexedDB'); return this.values.get(id); }
  async list() { if (this.fail) throw new Error('sin IndexedDB'); return [...this.values.values()]; }
  async put(value: ChatConversation) { if (this.fail) throw new Error('sin IndexedDB'); this.values.set(value.id, value); }
  async delete(id: string) { if (this.fail) throw new Error('sin IndexedDB'); this.values.delete(id); }
}

function fixture(id: string, updatedAt: number): ChatConversation {
  return {
    schemaVersion: 1, id, title: id, createdAt: 1, updatedAt,
    scope: { mode: 'all-projects', projectIds: [] }, messages: [],
  };
}

test('guarda conversaciones por separado, las lista por actualización y las carga por ID', async () => {
  const backend = new MemoryBackend();
  const storage = new MemoryStorage();
  const repository = createConversationRepository({ backend, fallbackStorage: storage });
  const older = fixture('older', 10);
  const newer = fixture('newer', 20);

  assert.equal(await repository.save(older), 'indexeddb');
  assert.equal(await repository.save(newer), 'indexeddb');
  assert.deepEqual((await repository.list()).map((item) => item.id), ['newer', 'older']);
  assert.deepEqual(await repository.load('older'), older);
});

test('usa localStorage como fallback y lo lee cuando IndexedDB no está disponible', async () => {
  const backend = new MemoryBackend();
  backend.fail = true;
  const storage = new MemoryStorage();
  const repository = createConversationRepository({ backend, fallbackStorage: storage });
  const saved = fixture('fallback', 30);

  assert.equal(await repository.save(saved), 'localStorage');
  assert.deepEqual(await repository.load(saved.id), saved);
  assert.deepEqual((await repository.list()).map((item) => item.id), ['fallback']);
});

test('si ambas escrituras fallan, informa el error en lugar de fingir que guardó', async () => {
  const backend = new MemoryBackend();
  backend.fail = true;
  const storage = new MemoryStorage();
  storage.setItem = () => { throw new Error('quota'); };
  const repository = createConversationRepository({ backend, fallbackStorage: storage });
  await assert.rejects(repository.save(fixture('unavailable', 40)), /No se pudo guardar/);
});

test('al combinar almacenes conserva el registro con la fecha de actualización más reciente', async () => {
  const backend = new MemoryBackend();
  backend.values.set('same', fixture('same', 10));
  const storage = new MemoryStorage();
  storage.setItem('glyphind-conversation-v1:same', JSON.stringify(fixture('same', 50)));
  const repository = createConversationRepository({ backend, fallbackStorage: storage });
  assert.equal((await repository.load('same'))?.updatedAt, 50);
});

test('informa si IndexedDB falla al borrar aunque localStorage sí se elimine y permite reintentar', async () => {
  const backend = new MemoryBackend();
  const storage = new MemoryStorage();
  const conversation = fixture('partial-indexeddb', 60);
  backend.values.set(conversation.id, conversation);
  storage.setItem(`glyphind-conversation-v1:${conversation.id}`, JSON.stringify(conversation));
  const repository = createConversationRepository({ backend, fallbackStorage: storage });
  backend.fail = true;

  await assert.rejects(repository.delete(conversation.id), /No se pudo eliminar/);
  assert.equal(backend.values.has(conversation.id), true);
  assert.equal(storage.getItem(`glyphind-conversation-v1:${conversation.id}`), null);

  backend.fail = false;
  await repository.delete(conversation.id);
  assert.equal(await repository.load(conversation.id), undefined);
});

test('informa si localStorage falla al borrar aunque IndexedDB sí se elimine y permite reintentar', async () => {
  const backend = new MemoryBackend();
  const storage = new MemoryStorage();
  const conversation = fixture('partial-localstorage', 70);
  backend.values.set(conversation.id, conversation);
  storage.setItem(`glyphind-conversation-v1:${conversation.id}`, JSON.stringify(conversation));
  const repository = createConversationRepository({ backend, fallbackStorage: storage });
  storage.failRemove = true;

  await assert.rejects(repository.delete(conversation.id), /No se pudo eliminar/);
  assert.deepEqual(await repository.load(conversation.id), conversation);
  assert.equal(backend.values.has(conversation.id), false);

  storage.failRemove = false;
  await repository.delete(conversation.id);
  assert.equal(await repository.load(conversation.id), undefined);
});

test('omite un registro fallback JSON corrupto y continúa con los demás', async () => {
  const storage = new MemoryStorage();
  const valid = fixture('valid-after-corrupt', 80);
  storage.setItem('glyphind-conversation-v1:corrupt', '{no es JSON');
  storage.setItem(`glyphind-conversation-v1:${valid.id}`, JSON.stringify(valid));
  const repository = createConversationRepository({ fallbackStorage: storage });

  assert.deepEqual(await repository.list(), [valid]);
});
