export type LocalChatMessage = {
  role: 'system' | 'user' | 'assistant';
  content: string;
};

export type LocalChatProgress = {
  stage: 'downloading' | 'loading' | 'ready' | 'generating';
  progress?: number;
  file?: string;
};

type WorkerResponse =
  | { id: number; type: 'progress'; progress: LocalChatProgress }
  | { id: number; type: 'token'; token: string }
  | { id: number; type: 'done' }
  | { id: number; type: 'error'; error: string };

type PendingRequest = {
  resolve: () => void;
  reject: (error: Error) => void;
  onProgress?: (progress: LocalChatProgress) => void;
  onToken?: (token: string) => void;
  isGeneration?: boolean;
};

let worker: Worker | null = null;
let sequence = 0;
let generationInFlight = false;
let modelReady = false;
const pending = new Map<number, PendingRequest>();

function errorMessage(error: unknown, fallback: string): string {
  return error instanceof Error && error.message ? error.message : fallback;
}

function failPending(message: string): void {
  const error = new Error(message);
  for (const request of pending.values()) request.reject(error);
  pending.clear();
  generationInFlight = false;
  modelReady = false;
  worker?.terminate();
  worker = null;
}

function getWorker(): Worker {
  if (worker) return worker;
  const instance = new Worker(new URL('../workers/chat.worker.ts', import.meta.url), { type: 'module' });
  instance.onmessage = (event: MessageEvent<WorkerResponse>) => {
    const response = event.data;
    const request = pending.get(response.id);
    if (!request) return;
    if (response.type === 'progress') {
      request.onProgress?.(response.progress);
      return;
    }
    if (response.type === 'token') {
      request.onToken?.(response.token);
      return;
    }
    pending.delete(response.id);
    if (response.type === 'done') {
      if (request.isGeneration) generationInFlight = false;
      request.resolve();
    } else {
      if (request.isGeneration) generationInFlight = false;
      request.reject(new Error(response.error));
    }
  };
  instance.onerror = () => failPending('El chat local dejó de responder. Vuelve a intentarlo.');
  instance.onmessageerror = () => failPending('No se pudo leer la respuesta del chat local.');
  worker = instance;
  return instance;
}

function send(
  message: Record<string, unknown>,
  onProgress?: (progress: LocalChatProgress) => void,
  onToken?: (token: string) => void,
  isGeneration = false,
): Promise<void> {
  const id = ++sequence;
  return new Promise<void>((resolve, reject) => {
    pending.set(id, { resolve, reject, onProgress, onToken, isGeneration });
    try {
      getWorker().postMessage({ ...message, id });
    } catch (error) {
      pending.delete(id);
      reject(new Error(errorMessage(error, 'No se pudo iniciar el chat local.')));
    }
  });
}

/** Sólo indica si el Worker de esta página todavía tiene preparado el modelo. */
export function isLocalChatModelReady(): boolean {
  return modelReady && worker !== null;
}

/** Descarga e inicializa el modelo sólo cuando la aplicación lo solicita explícitamente. */
export function prepareLocalChatModel(onProgress?: (progress: LocalChatProgress) => void): Promise<void> {
  return send({ action: 'prepare' }, onProgress, undefined, false).then(() => { modelReady = true; });
}

/** Genera una respuesta en el dispositivo y entrega los fragmentos conforme aparecen. */
export function streamLocalChat(
  messages: LocalChatMessage[],
  onToken: (token: string) => void,
  onProgress?: (progress: LocalChatProgress) => void,
): Promise<void> {
  if (generationInFlight) {
    return Promise.reject(new Error('Ya hay una respuesta del chat local en generación.'));
  }
  generationInFlight = true;
  return send({ action: 'generate', messages }, onProgress, onToken, true).catch((error: unknown) => {
    generationInFlight = false;
    throw error;
  });
}
