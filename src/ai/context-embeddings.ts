export type ContextEmbeddingProgress = { stage: 'downloading' | 'loading' | 'embedding'; progress?: number; file?: string };
type WorkerResponse =
  | { id: number; type: 'progress'; progress: ContextEmbeddingProgress }
  | { id: number; type: 'done'; vectors: number[][] }
  | { id: number; type: 'error'; error: string };
type PendingRequest = {
  resolve: (vectors: number[][]) => void;
  reject: (error: Error) => void;
  onProgress?: (progress: ContextEmbeddingProgress) => void;
};
let worker: Worker | null = null;
let sequence = 0;
const pending = new Map<number, PendingRequest>();
const vectorCache = new Map<string, number[]>();
const VECTOR_CACHE_LIMIT = 4_096;
function cacheVector(text: string, vector: number[]): void {
  vectorCache.delete(text);
  vectorCache.set(text, vector);
  while (vectorCache.size > VECTOR_CACHE_LIMIT) {
    const oldest = vectorCache.keys().next().value as string | undefined;
    if (oldest === undefined) break;
    vectorCache.delete(oldest);
  }
}
function failPending(message: string): void {
  for (const request of pending.values()) request.reject(new Error(message));
  pending.clear();
  worker?.terminate();
  worker = null;
}
function getWorker(): Worker {
  if (worker) return worker;
  const instance = new Worker(new URL('../workers/context-search.worker.ts', import.meta.url), { type: 'module' });
  instance.onmessage = (event: MessageEvent<WorkerResponse>) => {
    const response = event.data;
    const request = pending.get(response.id);
    if (!request) return;
    if (response.type === 'progress') {
      request.onProgress?.(response.progress);
      return;
    }
    pending.delete(response.id);
    if (response.type === 'done') request.resolve(response.vectors);
    else request.reject(new Error(response.error));
  };
  instance.onerror = () => failPending('El buscador semántico local dejó de responder.');
  instance.onmessageerror = () => failPending('No se pudo leer la respuesta del buscador semántico local.');
  worker = instance;
  return instance;
}
/** Embebe consultas y pasajes en el dispositivo; sólo se descargan los pesos del modelo. */
export function embedLocalContext(texts: string[], onProgress?: (progress: ContextEmbeddingProgress) => void): Promise<number[][]> {
  if (!texts.length) return Promise.resolve([]);
  const vectors: (number[] | undefined)[] = new Array(texts.length);
  const missingIndexes = new Map<string, number[]>();
  texts.forEach((text, index) => {
    const cached = vectorCache.get(text);
    if (cached) {
      vectorCache.delete(text);
      vectorCache.set(text, cached);
      vectors[index] = cached;
    } else {
      missingIndexes.set(text, [...(missingIndexes.get(text) ?? []), index]);
    }
  });
  if (!missingIndexes.size) return Promise.resolve(vectors.map((vector) => vector ?? []));
  const missingTexts = [...missingIndexes.keys()];
  const id = ++sequence;
  return new Promise<number[][]>((resolve, reject) => {
    pending.set(id, {
      onProgress,
      reject,
      resolve: (computed) => {
        if (computed.length !== missingTexts.length) {
          reject(new Error('El buscador semántico local devolvió embeddings incompletos.'));
          return;
        }
        computed.forEach((vector, index) => {
          const text = missingTexts[index];
          if (text === undefined) return;
          cacheVector(text, vector);
          for (const outputIndex of missingIndexes.get(text) ?? []) vectors[outputIndex] = vector;
        });
        resolve(vectors.map((vector) => vector ?? []));
      },
    });
    try {
      getWorker().postMessage({ id, texts: missingTexts });
    } catch (error) {
      pending.delete(id);
      reject(error instanceof Error ? error : new Error('No se pudo iniciar la búsqueda semántica local.'));
    }
  });
}
