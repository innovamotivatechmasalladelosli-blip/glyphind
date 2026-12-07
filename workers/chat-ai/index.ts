export const CLOUDFLARE_CHAT_MODEL_ID = '@cf/meta/llama-3.3-70b-instruct-fp8-fast';
export const CLOUDFLARE_CHAT_MAX_TOKENS = 2048;
const MAX_REQUEST_BYTES = 512_000;
const MAX_MESSAGES = 10;
const MAX_PROMPT_CHARS = 80_000;
const CHAT_PATH = '/v1/chat/completions';
const HEALTH_PATH = '/healthz';

type ChatMessage = { role: 'system' | 'user' | 'assistant'; content: string };
type WorkersAiBinding = {
  run(model: string, input: { messages: ChatMessage[]; stream: true; max_tokens: number }): Promise<ReadableStream<Uint8Array>>;
};
type RateLimitBinding = { limit(input: { key: string }): Promise<{ success: boolean }> };

export type CloudflareChatEnvironment = {
  AI?: WorkersAiBinding;
  GLYPHIND_GATEWAY_TOKEN?: string;
  ALLOWED_ORIGINS?: string;
  CHAT_AI_RATE_LIMIT?: RateLimitBinding;
};

class WorkerRequestError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
    this.name = 'WorkerRequestError';
  }
}

function allowedOrigins(env: CloudflareChatEnvironment): Set<string> {
  return new Set((env.ALLOWED_ORIGINS ?? '').split(',').map((origin) => origin.trim()).filter(Boolean));
}

function corsHeaders(origin: string): Headers {
  return new Headers({
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Authorization, Content-Type',
    'Access-Control-Max-Age': '600',
    'Vary': 'Origin',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  });
}

function jsonResponse(origin: string, status: number, payload: Record<string, unknown>, extraHeaders?: HeadersInit): Response {
  const headers = corsHeaders(origin);
  headers.set('Content-Type', 'application/json; charset=utf-8');
  if (extraHeaders) new Headers(extraHeaders).forEach((value, key) => headers.set(key, value));
  return new Response(JSON.stringify(payload), { status, headers });
}

function sameSecret(left: string, right: string): boolean {
  if (left.length !== right.length) return false;
  let difference = 0;
  for (let index = 0; index < left.length; index += 1) difference |= left.charCodeAt(index) ^ right.charCodeAt(index);
  return difference === 0;
}

function isAuthorized(request: Request, env: CloudflareChatEnvironment): boolean {
  const secret = env.GLYPHIND_GATEWAY_TOKEN ?? '';
  if (secret.length < 32 || secret.length > 512 || /\s/.test(secret)) return false;
  const authorization = request.headers.get('authorization') ?? '';
  const match = /^Bearer ([^\s]+)$/.exec(authorization);
  return Boolean(match && sameSecret(match[1], secret));
}

async function readLimitedJson(request: Request): Promise<unknown> {
  const contentType = request.headers.get('content-type')?.split(';')[0].trim().toLowerCase();
  if (contentType !== 'application/json') throw new WorkerRequestError(415, 'La solicitud debe usar application/json.');
  const declaredLength = request.headers.get('content-length');
  if (declaredLength && Number.isFinite(Number(declaredLength)) && Number(declaredLength) > MAX_REQUEST_BYTES) {
    throw new WorkerRequestError(413, 'El prompt supera el límite de tamaño del Worker.');
  }
  if (!request.body) throw new WorkerRequestError(400, 'Falta el cuerpo de la solicitud.');

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let byteCount = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      byteCount += value.byteLength;
      if (byteCount > MAX_REQUEST_BYTES) {
        await reader.cancel();
        throw new WorkerRequestError(413, 'El prompt supera el límite de tamaño del Worker.');
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  const bytes = new Uint8Array(byteCount);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  let raw: string;
  try {
    raw = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    throw new WorkerRequestError(400, 'El cuerpo no es texto UTF-8 válido.');
  }
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    throw new WorkerRequestError(400, 'El cuerpo no contiene JSON válido.');
  }
}

function validateMessages(payload: unknown): ChatMessage[] {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) throw new WorkerRequestError(400, 'El formato del prompt no es válido.');
  const record = payload as Record<string, unknown>;
  if (Object.keys(record).length !== 1 || !Array.isArray(record.messages)) {
    throw new WorkerRequestError(400, 'El Worker sólo acepta una lista de mensajes; el modelo y los límites se fijan en el servidor.');
  }
  const rawMessages = record.messages;
  if (rawMessages.length < 2 || rawMessages.length > MAX_MESSAGES) throw new WorkerRequestError(413, 'El historial excede el límite de mensajes del Worker.');
  const messages: ChatMessage[] = [];
  let totalCharacters = 0;
  for (const item of rawMessages) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) throw new WorkerRequestError(400, 'Un mensaje del prompt tiene un formato inválido.');
    const message = item as Record<string, unknown>;
    if (!['system', 'user', 'assistant'].includes(String(message.role)) || typeof message.content !== 'string' || !message.content.trim()) {
      throw new WorkerRequestError(400, 'Cada mensaje debe incluir un rol y texto válidos.');
    }
    if (Object.keys(message).some((key) => key !== 'role' && key !== 'content')) throw new WorkerRequestError(400, 'El Worker no admite campos adicionales en los mensajes.');
    totalCharacters += message.content.length;
    if (totalCharacters > MAX_PROMPT_CHARS) throw new WorkerRequestError(413, 'El prompt supera el límite de texto del Worker. Reduce contexto o historial antes de enviar.');
    messages.push({ role: message.role as ChatMessage['role'], content: message.content });
  }
  if (messages[0].role !== 'system' || messages[messages.length - 1].role !== 'user') {
    throw new WorkerRequestError(400, 'El prompt debe comenzar con instrucciones del sistema y terminar con la pregunta actual.');
  }
  return messages;
}

async function rateLimit(request: Request, env: CloudflareChatEnvironment): Promise<boolean> {
  if (!env.CHAT_AI_RATE_LIMIT) throw new WorkerRequestError(503, 'El control de uso del Worker no está configurado.');
  try {
    const key = request.headers.get('cf-connecting-ip') || 'sin-ip';
    return (await env.CHAT_AI_RATE_LIMIT.limit({ key })).success;
  } catch {
    throw new WorkerRequestError(503, 'El control de uso no respondió; intenta más tarde.');
  }
}

export async function handleCloudflareChatRequest(request: Request, env: CloudflareChatEnvironment): Promise<Response> {
  const origin = request.headers.get('origin');
  if (!origin || !allowedOrigins(env).has(origin)) return new Response('Origen no permitido.', { status: 403, headers: { 'Cache-Control': 'no-store' } });
  const url = new URL(request.url);
  if (url.pathname !== HEALTH_PATH && url.pathname !== CHAT_PATH) return jsonResponse(origin, 404, { error: 'Ruta no encontrada.' });
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: corsHeaders(origin) });
  if (request.method === 'GET' && url.pathname === HEALTH_PATH) {
    if (!isAuthorized(request, env)) return jsonResponse(origin, env.GLYPHIND_GATEWAY_TOKEN ? 401 : 503, { error: env.GLYPHIND_GATEWAY_TOKEN ? 'La clave de acceso no es válida.' : 'Falta configurar la clave secreta del Worker.' });
    if (!env.AI) return jsonResponse(origin, 503, { error: 'El binding de Workers AI no está disponible.' });
    return jsonResponse(origin, 200, {
      provider: 'cloudflare-workers-ai',
      model: CLOUDFLARE_CHAT_MODEL_ID,
      maxTokens: CLOUDFLARE_CHAT_MAX_TOKENS,
    });
  }
  if (request.method !== 'POST' || url.pathname !== CHAT_PATH) {
    return jsonResponse(origin, 405, { error: 'Método no permitido.' }, { Allow: 'GET, POST, OPTIONS' });
  }
  if (!isAuthorized(request, env)) return jsonResponse(origin, env.GLYPHIND_GATEWAY_TOKEN ? 401 : 503, { error: env.GLYPHIND_GATEWAY_TOKEN ? 'La clave de acceso no es válida.' : 'Falta configurar la clave secreta del Worker.' });
  if (!env.AI) return jsonResponse(origin, 503, { error: 'El binding de Workers AI no está disponible.' });

  try {
    if (!(await rateLimit(request, env))) return jsonResponse(origin, 429, { error: 'Se alcanzó el límite temporal de solicitudes. Espera un minuto antes de intentarlo de nuevo.' }, { 'Retry-After': '60' });
    const messages = validateMessages(await readLimitedJson(request));
    let stream: ReadableStream<Uint8Array>;
    try {
      stream = await env.AI.run(CLOUDFLARE_CHAT_MODEL_ID, { messages, stream: true, max_tokens: CLOUDFLARE_CHAT_MAX_TOKENS });
    } catch {
      return jsonResponse(origin, 502, { error: 'Cloudflare AI no pudo completar la solicitud. No se intentó otro modelo.' });
    }
    const headers = corsHeaders(origin);
    headers.set('Content-Type', 'text/event-stream; charset=utf-8');
    headers.set('X-Accel-Buffering', 'no');
    return new Response(stream, { status: 200, headers });
  } catch (error) {
    const failure = error instanceof WorkerRequestError ? error : new WorkerRequestError(500, 'No se pudo procesar la solicitud.');
    return jsonResponse(origin, failure.status, { error: failure.message }, failure.status === 429 ? { 'Retry-After': '60' } : undefined);
  }
}

export default {
  fetch(request: Request, env: CloudflareChatEnvironment): Promise<Response> {
    return handleCloudflareChatRequest(request, env);
  },
};
