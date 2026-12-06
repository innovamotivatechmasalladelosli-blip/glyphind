import { normalizeChatConversation, type ChatConversation } from '../domain/conversations';

const DB_NAME = 'glyphind-conversations';
const DB_VERSION = 1;
const STORE_NAME = 'conversations';
const FALLBACK_PREFIX = 'glyphind-conversation-v1:';

export type ConversationStorageMode = 'indexeddb' | 'localStorage';

export interface ConversationBackend {
  get(id: string): Promise<unknown | undefined>;
  list(): Promise<unknown[]>;
  put(conversation: ChatConversation): Promise<void>;
  delete(id: string): Promise<void>;
}

export interface KeyValueStorage {
  readonly length: number;
  key(index: number): string | null;
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export type ConversationRepository = {
  load(id: string): Promise<ChatConversation | undefined>;
  list(): Promise<ChatConversation[]>;
  save(conversation: ChatConversation): Promise<ConversationStorageMode>;
  delete(id: string): Promise<void>;
};

type RepositoryOptions = {
  backend?: ConversationBackend;
  fallbackStorage?: KeyValueStorage | null;
};

function fallbackKey(id: string) {
  return `${FALLBACK_PREFIX}${encodeURIComponent(id)}`;
}

function getBrowserStorage(): KeyValueStorage | undefined {
  try {
    return typeof window !== 'undefined' ? window.localStorage : undefined;
  } catch {
    return undefined;
  }
}

function readFallback(storage: KeyValueStorage | undefined, id: string): ChatConversation | undefined {
  if (!storage) return undefined;
  try {
    const raw = storage.getItem(fallbackKey(id));
    if (!raw) return undefined;
    const parsed = normalizeChatConversation(JSON.parse(raw));
    return parsed?.id === id ? parsed : undefined;
  } catch {
    return undefined;
  }
}

function listFallback(storage: KeyValueStorage | undefined): ChatConversation[] {
  if (!storage) return [];
  const conversations: ChatConversation[] = [];
  for (let index = 0; index < storage.length; index += 1) {
    try {
      const key = storage.key(index);
      if (!key?.startsWith(FALLBACK_PREFIX)) continue;
      const raw = storage.getItem(key);
      if (!raw) continue;
      const conversation = normalizeChatConversation(JSON.parse(raw));
      if (conversation) conversations.push(conversation);
    } catch {
      // Un registro corrupto no debe impedir la lectura de los demás.
    }
  }
  return conversations;
}

function preferNewest(current: ChatConversation | undefined, candidate: ChatConversation | undefined) {
  if (!candidate) return current;
  return !current || candidate.updatedAt > current.updatedAt ? candidate : current;
}

function isIndexedDbUnavailable(error: unknown) {
  return error instanceof Error && error.message === 'IndexedDB no disponible';
}

export function createConversationRepository(options: RepositoryOptions = {}): ConversationRepository {
  const backend = options.backend;
  const storage = 'fallbackStorage' in options ? options.fallbackStorage ?? undefined : getBrowserStorage();

  return {
    async load(id) {
      let indexed: ChatConversation | undefined;
      try {
        const value = await backend?.get(id);
        const normalized = normalizeChatConversation(value);
        if (normalized?.id === id) indexed = normalized;
      } catch {
        // Se prueba el respaldo local ante errores de IndexedDB.
      }
      return preferNewest(indexed, readFallback(storage, id));
    },

    async list() {
      const byId = new Map<string, ChatConversation>();
      for (const conversation of listFallback(storage)) byId.set(conversation.id, conversation);
      try {
        const records = await backend?.list();
        for (const record of records ?? []) {
          const conversation = normalizeChatConversation(record);
          if (conversation) {
            const newest = preferNewest(byId.get(conversation.id), conversation);
            if (newest) byId.set(conversation.id, newest);
          }
        }
      } catch {
        // Se conserva la lista disponible en el respaldo local.
      }
      return [...byId.values()].sort((left, right) => right.updatedAt - left.updatedAt || right.createdAt - left.createdAt);
    },

    async save(input) {
      const conversation = normalizeChatConversation(input);
      if (!conversation) throw new Error('La conversación no cumple el formato local esperado.');
      let indexedDbSaved = false;
      let indexedDbError: unknown;
      try {
        if (!backend) throw new Error('IndexedDB no disponible');
        await backend.put(conversation);
        indexedDbSaved = true;
      } catch (error) {
        indexedDbError = error;
      }
      let fallbackSaved = false;
      try {
        storage?.setItem(fallbackKey(conversation.id), JSON.stringify(conversation));
        fallbackSaved = Boolean(storage);
      } catch {
        // La escritura durable de IndexedDB aún puede haber terminado correctamente.
      }
      if (indexedDbSaved) return 'indexeddb';
      if (fallbackSaved) return 'localStorage';
      const detail = indexedDbError instanceof Error ? ` ${indexedDbError.message}` : '';
      throw new Error(`No se pudo guardar la conversación localmente.${detail}`);
    },

    async delete(id) {
      const failures: unknown[] = [];
      if (backend) {
        try {
          await backend.delete(id);
        } catch (error) {
          if (!isIndexedDbUnavailable(error)) failures.push(error);
        }
      }
      if (storage) {
        try {
          storage.removeItem(fallbackKey(id));
        } catch (error) {
          failures.push(error);
        }
      }
      if (failures.length > 0) {
        const detail = failures
          .map((error) => error instanceof Error ? error.message : String(error))
          .filter(Boolean)
          .join(' ');
        throw new Error(`No se pudo eliminar la conversación de todos los almacenes locales.${detail ? ` ${detail}` : ''}`);
      }
    },
  };
}

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof window === 'undefined' || !('indexedDB' in window)) {
      reject(new Error('IndexedDB no disponible'));
      return;
    }
    const request = window.indexedDB.open(DB_NAME, DB_VERSION);
    request.onerror = () => reject(request.error ?? new Error('No se pudo abrir el almacén de conversaciones'));
    request.onblocked = () => reject(new Error('El almacén de conversaciones está ocupado en otra pestaña'));
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        const store = db.createObjectStore(STORE_NAME, { keyPath: 'id' });
        store.createIndex('updatedAt', 'updatedAt', { unique: false });
      }
    };
    request.onsuccess = () => {
      request.result.onversionchange = () => request.result.close();
      resolve(request.result);
    };
  });
}

function runTransaction<T>(mode: IDBTransactionMode, action: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return openDatabase().then((db) => new Promise<T>((resolve, reject) => {
    let result: T;
    let settled = false;
    const close = () => db.close();
    try {
      const transaction = db.transaction(STORE_NAME, mode);
      const request = action(transaction.objectStore(STORE_NAME));
      request.onsuccess = () => { result = request.result; };
      request.onerror = () => {
        if (settled) return;
        settled = true;
        close();
        reject(request.error ?? new Error('Falló la operación de conversaciones'));
      };
      transaction.oncomplete = () => {
        if (settled) return;
        settled = true;
        close();
        resolve(result);
      };
      transaction.onerror = () => {
        if (settled) return;
        settled = true;
        close();
        reject(transaction.error ?? new Error('Falló la transacción de conversaciones'));
      };
      transaction.onabort = () => {
        if (settled) return;
        settled = true;
        close();
        reject(transaction.error ?? new Error('Se canceló la transacción de conversaciones'));
      };
    } catch (error) {
      close();
      reject(error);
    }
  }));
}

const indexedDbBackend: ConversationBackend = {
  get: (id) => runTransaction('readonly', (store) => store.get(id)),
  list: () => runTransaction('readonly', (store) => store.getAll()),
  put: async (conversation) => { await runTransaction('readwrite', (store) => store.put(conversation)); },
  delete: async (id) => { await runTransaction('readwrite', (store) => store.delete(id)); },
};

export const conversationRepository = createConversationRepository({ backend: indexedDbBackend });
