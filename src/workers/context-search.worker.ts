type Progress = { stage: 'downloading' | 'loading' | 'embedding'; progress?: number; file?: string };
type ContextSearchRequest = { id: number; texts: string[] };
type ContextSearchResponse = { id: number; type: 'progress'; progress: Progress } | { id: number; type: 'done'; vectors: number[][] } | { id: number; type: 'error'; error: string };
type Tensor = { data: ArrayLike<number>; dims: number[] };
type EmbeddingGenerator = (texts: string[], options: Record<string, unknown>) => Promise<Tensor>;
const MODEL_ID = 'Xenova/multilingual-e5-small';
export {};
let generator: EmbeddingGenerator | null = null;
let queue = Promise.resolve();
function post(response: ContextSearchResponse) { self.postMessage(response); }
function progress(id: number, status: Progress) { post({ id, type: 'progress', progress: status }); }
async function getGenerator(id: number): Promise<EmbeddingGenerator> {
  if (generator) return generator;
  progress(id, { stage: 'downloading', file: MODEL_ID });
  const transformers = await import('@huggingface/transformers');
  transformers.env.useBrowserCache = true;
  transformers.env.allowLocalModels = false;
  const result = await transformers.pipeline('feature-extraction', MODEL_ID, {
    dtype: 'q8',
    progress_callback: (event: { status?: string; file?: string; progress?: number }) => {
      const stage = event.status === 'progress' || event.status === 'download' || event.status === 'downloading' ? 'downloading' : 'loading';
      progress(id, { stage, ...(event.file ? { file: event.file.split('/').pop() } : {}), ...(typeof event.progress === 'number' ? { progress: Math.max(0, Math.min(100, event.progress)) } : {}) });
    },
  }) as unknown as EmbeddingGenerator;
  generator = result;
  return result;
}
function chunk<T>(values: T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let index = 0; index < values.length; index += size) chunks.push(values.slice(index, index + size));
  return chunks;
}
async function embed(request: ContextSearchRequest): Promise<void> {
  const model = await getGenerator(request.id);
  const vectors: number[][] = [];
  const batches = chunk(request.texts, 24);
  for (let index = 0; index < batches.length; index += 1) {
    progress(request.id, { stage: 'embedding', progress: batches.length ? (index / batches.length) * 100 : 100 });
    const output = await model(batches[index] ?? [], { pooling: 'mean', normalize: true });
    const [rows, width] = output.dims;
    const batch = batches[index] ?? [];
    if (!width || rows !== batch.length || output.data.length < rows * width) throw new Error('El modelo semántico devolvió embeddings incompletos.');
    for (let row = 0; row < rows; row += 1) {
      vectors.push(Array.from({ length: width }, (_, column) => Number(output.data[row * width + column])));
    }
  }
  progress(request.id, { stage: 'embedding', progress: 100 });
  post({ id: request.id, type: 'done', vectors });
}
self.onmessage = (event: MessageEvent<ContextSearchRequest>) => {
  const request = event.data;
  queue = queue.then(() => embed(request)).catch((error: unknown) => {
    post({ id: request.id, type: 'error', error: error instanceof Error && error.message ? error.message : 'No se pudo ejecutar la búsqueda semántica local.' });
  });
};
