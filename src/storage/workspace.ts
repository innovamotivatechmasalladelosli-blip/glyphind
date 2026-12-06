import { mergeChatConversations, type ChatConversation } from '../domain/conversations';
import { migrateProjects, type Project } from '../domain/model';
import { recoverableSnapshots } from './recovery';
import { conversationRepository } from './conversations';

const DB_NAME = 'glyphind-local-first';
const DB_VERSION = 1;
const ACTIVE_KEY = 'active-workspace';
const LEGACY_KEY = 'glyphind-projects-v1';

type StoredWorkspace = { key: string; savedAt: number; projects: Project[] };
type StoredSnapshot = { id: string; savedAt: number; projects: Project[]; conversations?: unknown[] };

function canUseIndexedDb() {
  return typeof window !== 'undefined' && 'indexedDB' in window;
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (!canUseIndexedDb()) return reject(new Error('IndexedDB no disponible'));
    const request = window.indexedDB.open(DB_NAME, DB_VERSION);
    request.onerror = () => reject(request.error ?? new Error('No se pudo abrir IndexedDB'));
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains('workspace')) db.createObjectStore('workspace', { keyPath: 'key' });
      if (!db.objectStoreNames.contains('snapshots')) db.createObjectStore('snapshots', { keyPath: 'id' });
    };
    request.onsuccess = () => resolve(request.result);
  });
}

function readLocalFallback(): Project[] {
  try {
    const raw = window.localStorage.getItem(LEGACY_KEY);
    return raw ? migrateProjects(JSON.parse(raw)) : [];
  } catch {
    return [];
  }
}

async function restoreSnapshotConversations(values: unknown[] | undefined) {
  if (!values?.length) return;
  try {
    const existing = await conversationRepository.list();
    const merged = mergeChatConversations(existing, values);
    const currentById = new Map(existing.map((conversation) => [conversation.id, conversation]));
    for (const conversation of merged) {
      const current = currentById.get(conversation.id);
      if (!current || conversation.updatedAt > current.updatedAt) {
        try { await conversationRepository.save(conversation); } catch { /* La recuperación de proyectos sigue disponible aunque falle el almacén de chats. */ }
      }
    }
  } catch {
    // Los proyectos deben poder recuperarse aunque el almacén separado de conversaciones no responda.
  }
}

export async function loadWorkspace(): Promise<{ projects: Project[]; recoveredFromSnapshot: boolean; storageMode: 'indexeddb' | 'localStorage' }> {
  const fallback = readLocalFallback();
  let db: IDBDatabase | undefined;
  let workspace: StoredWorkspace | undefined;
  let snapshots: StoredSnapshot[] = [];
  let storageMode: 'indexeddb' | 'localStorage' = 'localStorage';
  try {
    const openedDb = await openDb();
    db = openedDb;
    const result = await new Promise<{ workspace?: StoredWorkspace; snapshots: StoredSnapshot[] }>((resolve, reject) => {
      const transaction = openedDb.transaction(['workspace', 'snapshots'], 'readonly');
      const workspaceRequest = transaction.objectStore('workspace').get(ACTIVE_KEY);
      const snapshotsRequest = transaction.objectStore('snapshots').getAll();
      let workspaceResult: StoredWorkspace | undefined;
      let snapshotsResult: StoredSnapshot[] = [];
      workspaceRequest.onsuccess = () => { workspaceResult = workspaceRequest.result as StoredWorkspace | undefined; };
      snapshotsRequest.onsuccess = () => { snapshotsResult = snapshotsRequest.result as StoredSnapshot[]; };
      transaction.onerror = () => reject(transaction.error ?? new Error('No se pudo leer el workspace'));
      transaction.oncomplete = () => resolve({ workspace: workspaceResult, snapshots: snapshotsResult });
    });
    workspace = result.workspace;
    snapshots = result.snapshots;
    storageMode = 'indexeddb';
  } catch {
    // Se intenta fallback local incluso cuando el activo de IndexedDB falla.
  } finally {
    db?.close();
  }

  const candidates = recoverableSnapshots<Project>(snapshots) as unknown as StoredSnapshot[];
  if (Array.isArray(workspace?.projects)) {
    try {
      const projects = migrateProjects(workspace.projects);
      await restoreSnapshotConversations(candidates[0]?.conversations);
      return { projects, recoveredFromSnapshot: false, storageMode };
    } catch { /* busca un snapshot consistente */ }
  }
  for (const snapshot of candidates) {
    try {
      const projects = migrateProjects(snapshot.projects);
      await restoreSnapshotConversations(snapshot.conversations);
      return { projects, recoveredFromSnapshot: true, storageMode };
    } catch { /* sigue con el siguiente snapshot */ }
  }
  return { projects: fallback, recoveredFromSnapshot: false, storageMode };
}

export async function persistWorkspace(projects: Project[], conversations?: ChatConversation[]): Promise<'indexeddb' | 'localStorage'> {
  const normalized = migrateProjects(projects);
  let db: IDBDatabase | undefined;
  try {
    db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const savedAt = Date.now();
      const transaction = db!.transaction(['workspace', 'snapshots'], 'readwrite');
      const snapshots = transaction.objectStore('snapshots');
      const snapshotRequest = snapshots.getAll();
      transaction.objectStore('workspace').put({ key: ACTIVE_KEY, savedAt, projects: normalized } satisfies StoredWorkspace);
      snapshotRequest.onsuccess = () => {
        const latest = (recoverableSnapshots<Project>(snapshotRequest.result as StoredSnapshot[]) as unknown as StoredSnapshot[])[0];
        snapshots.put({
          id: `snapshot-${savedAt}-${Math.random().toString(36).slice(2, 7)}`,
          savedAt,
          projects: normalized,
          conversations: conversations ?? latest?.conversations ?? [],
        } satisfies StoredSnapshot);
      };
      snapshotRequest.onerror = () => reject(snapshotRequest.error ?? new Error('No se pudieron leer los snapshots'));
      transaction.onerror = () => reject(transaction.error ?? new Error('No se pudo escribir el snapshot'));
      transaction.oncomplete = () => resolve();
    });
    await trimSnapshots(db);
    return 'indexeddb';
  } catch (indexedDbError) {
    try {
      window.localStorage.setItem(LEGACY_KEY, JSON.stringify(normalized));
      return 'localStorage';
    } catch {
      throw new Error(indexedDbError instanceof Error
        ? `No se pudo guardar el workspace en IndexedDB ni en el almacenamiento local: ${indexedDbError.message}`
        : 'No se pudo guardar el workspace en IndexedDB ni en el almacenamiento local.');
    }
  } finally {
    db?.close();
  }
}

export async function persistWorkspaceRecoverySnapshot(projects: Project[], conversations: ChatConversation[]) {
  const normalized = migrateProjects(projects);
  let db: IDBDatabase | undefined;
  try {
    db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const transaction = db!.transaction('snapshots', 'readwrite');
      const store = transaction.objectStore('snapshots');
      const request = store.getAll();
      request.onsuccess = () => {
        const latest = (recoverableSnapshots<Project>(request.result as StoredSnapshot[]) as unknown as StoredSnapshot[])[0];
        const savedAt = latest?.savedAt ?? Date.now();
        store.put(latest
          ? { ...latest, conversations }
          : { id: `snapshot-${savedAt}-${Math.random().toString(36).slice(2, 7)}`, savedAt, projects: normalized, conversations });
      };
      request.onerror = () => reject(request.error ?? new Error('No se pudieron leer los snapshots'));
      transaction.onerror = () => reject(transaction.error ?? new Error('No se pudo guardar el snapshot de conversaciones'));
      transaction.oncomplete = () => resolve();
    });
    await trimSnapshots(db);
  } catch {
    // El historial tiene su propio autoguardado; la copia de recuperación del workspace es una protección adicional.
  } finally {
    db?.close();
  }
}

async function trimSnapshots(db: IDBDatabase) {
  try {
    const snapshots = await new Promise<StoredSnapshot[]>((resolve, reject) => {
      const request = db.transaction('snapshots', 'readonly').objectStore('snapshots').getAll();
      request.onerror = () => reject(request.error);
      request.onsuccess = () => resolve(request.result as StoredSnapshot[]);
    });
    const old = snapshots.sort((a, b) => b.savedAt - a.savedAt).slice(8);
    if (!old.length) return;
    await new Promise<void>((resolve, reject) => {
      const transaction = db.transaction('snapshots', 'readwrite');
      old.forEach((snapshot) => transaction.objectStore('snapshots').delete(snapshot.id));
      transaction.onerror = () => reject(transaction.error);
      transaction.oncomplete = () => resolve();
    });
  } catch {
    // La poda es una optimización; nunca debe impedir guardar.
  }
}

export function legacyStorageKey() {
  return LEGACY_KEY;
}
