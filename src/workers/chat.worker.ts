import { TextStreamer, env, pipeline } from '@huggingface/transformers';
import type { LocalChatMessage, LocalChatProgress } from '../ai/localChat';
import { hasWebGpuAdapter, localChatDtypeForDevice, type WebGpuAvailabilityProbe } from '../ai/model-backend';

type ProgressEvent = { status?: string; file?: string; progress?: number };
type GeneratorOptions = {
  max_new_tokens: number;
  do_sample: boolean;
  streamer: TextStreamer;
};
type LocalTextGenerator = {
  tokenizer: ConstructorParameters<typeof TextStreamer>[0];
  (messages: LocalChatMessage[], options: GeneratorOptions): Promise<unknown>;
};
type PrepareRequest = { id: number; action: 'prepare' };
type GenerateRequest = { id: number; action: 'generate'; messages: LocalChatMessage[] };
type ChatRequest = PrepareRequest | GenerateRequest;
type ChatResponse =
  | { id: number; type: 'progress'; progress: LocalChatProgress }
  | { id: number; type: 'token'; token: string }
  | { id: number; type: 'done' }
  | { id: number; type: 'error'; error: string };

const MODEL_ID = 'onnx-community/Qwen2.5-0.5B-Instruct';
let generator: LocalTextGenerator | null = null;
let loading: Promise<void> | null = null;
let generationInFlight = false;

function post(response: ChatResponse): void {
  self.postMessage(response);
}

function report(id: number, progress: LocalChatProgress): void {
  post({ id, type: 'progress', progress });
}

function messageFor(error: unknown, fallback: string): string {
  return error instanceof Error && error.message ? error.message : fallback;
}

function progressFor(event: ProgressEvent): LocalChatProgress {
  const stage = event.status === 'progress' || event.status === 'download' || event.status === 'downloading'
    ? 'downloading'
    : 'loading';
  const file = event.file?.split('/').pop();
  return {
    stage,
    ...(typeof event.progress === 'number' ? { progress: Math.max(0, Math.min(100, event.progress)) } : {}),
    ...(file ? { file } : {}),
  };
}

async function createGenerator(id: number, device?: 'webgpu'): Promise<LocalTextGenerator> {
  const result = await pipeline('text-generation', MODEL_ID, {
    dtype: localChatDtypeForDevice(device ? 'webgpu' : 'wasm'),
    ...(device ? { device } : {}),
    progress_callback: (event: ProgressEvent) => report(id, progressFor(event)),
  });
  return result as unknown as LocalTextGenerator;
}

async function prepare(id: number): Promise<void> {
  if (generator) {
    report(id, { stage: 'ready' });
    return;
  }
  if (!loading) {
    loading = (async () => {
      env.useBrowserCache = true;
      env.allowLocalModels = false;
      report(id, { stage: 'downloading', file: MODEL_ID });
      const gpu = typeof navigator !== 'undefined'
        ? (navigator as Navigator & { gpu?: WebGpuAvailabilityProbe }).gpu
        : undefined;
      if (await hasWebGpuAdapter(gpu)) {
        try {
          generator = await createGenerator(id, 'webgpu');
        } catch {
          report(id, { stage: 'loading', file: 'WASM (fallback)' });
          generator = await createGenerator(id);
        }
      } else {
        report(id, { stage: 'loading', file: 'WASM (CPU)' });
        generator = await createGenerator(id);
      }
      report(id, { stage: 'ready' });
    })();
  }
  const activeLoading = loading;
  try {
    await activeLoading;
  } finally {
    if (loading === activeLoading) loading = null;
  }
}

async function generate(request: GenerateRequest): Promise<void> {
  if (generationInFlight) throw new Error('Ya hay otra respuesta local en generación.');
  generationInFlight = true;
  try {
    if (!generator) throw new Error('El modelo local no está preparado. Llama primero a prepareLocalChatModel().');
    report(request.id, { stage: 'generating' });
    const streamer = new TextStreamer(generator.tokenizer, {
      skip_prompt: true,
      skip_special_tokens: true,
      callback_function: (token: string) => post({ id: request.id, type: 'token', token }),
    });
    await generator(request.messages, { max_new_tokens: 512, do_sample: false, streamer });
  } finally {
    generationInFlight = false;
  }
}

self.onmessage = (event: MessageEvent<ChatRequest>) => {
  const request = event.data;
  void (async () => {
    try {
      if (request.action === 'prepare') await prepare(request.id);
      else if (request.action === 'generate') await generate(request);
      else throw new Error('Acción de chat local desconocida.');
      post({ id: request.id, type: 'done' });
    } catch (error) {
      post({ id: request.id, type: 'error', error: messageFor(error, 'No se pudo ejecutar el chat local.') });
    }
  })();
};
