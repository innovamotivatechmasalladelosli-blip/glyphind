import assert from 'node:assert/strict';
import test from 'node:test';
import {
  CLOUDFLARE_CHAT_MAX_TOKENS,
  CLOUDFLARE_CHAT_MODEL_ID,
  clearCloudflareChatToken,
  inspectCloudflareChatWorker,
  normalizeCloudflareChatUrl,
  readCloudflareChatToken,
  readCloudflareChatUrl,
  saveCloudflareChatToken,
  saveCloudflareChatUrl,
  streamCloudflareChat,
  validateCloudflareGatewayToken,
} from './cloudflare-chat';
import { handleCloudflareChatRequest, type CloudflareChatEnvironment } from '../../workers/chat-ai/index';

const APP_ORIGIN = 'https://innovamotivatechmasalladelosli-blip.github.io';
const TOKEN = 'local-test-token-'.padEnd(48, 'x');
const MESSAGES = [
  { role: 'system' as const, content: 'Responde en español.' },
  { role: 'user' as const, content: 'Pregunta de prueba.' },
];

function memoryStore(): Storage {
  const data = new Map<string, string>();
  return {
    get length() { return data.size; },
    clear: () => data.clear(),
    getItem: (key: string) => data.get(key) ?? null,
    key: (index: number) => [...data.keys()][index] ?? null,
    removeItem: (key: string) => { data.delete(key); },
    setItem: (key: string, value: string) => { data.set(key, String(value)); },
  };
}

test('valida y normaliza sólo el origen HTTPS del Worker', () => {
  assert.equal(normalizeCloudflareChatUrl(' https://glyphind-ai.example.workers.dev/ '), 'https://glyphind-ai.example.workers.dev');
  assert.throws(() => normalizeCloudflareChatUrl('http://glyphind-ai.example.workers.dev'), /HTTPS/);
  assert.throws(() => normalizeCloudflareChatUrl('https://glyphind-ai.example.workers.dev/chat'), /origen/);
  assert.throws(() => normalizeCloudflareChatUrl('https://user:pass@glyphind-ai.example.workers.dev'), /credenciales/);
  assert.throws(() => normalizeCloudflareChatUrl('https://glyphind-ai.example.workers.dev?token=secret'), /credenciales/);
});

test('guarda endpoint en localStorage y el token sólo en sessionStorage', () => {
  const local = memoryStore();
  const session = memoryStore();
  assert.equal(saveCloudflareChatUrl('https://glyphind-ai.example.workers.dev/', local), 'https://glyphind-ai.example.workers.dev');
  saveCloudflareChatToken(TOKEN, session);
  assert.equal(readCloudflareChatUrl(local), 'https://glyphind-ai.example.workers.dev');
  assert.equal(readCloudflareChatToken(session), TOKEN);
  assert.equal(readCloudflareChatToken(local), '');
  clearCloudflareChatToken(session);
  assert.equal(readCloudflareChatToken(session), '');
});

test('rechaza claves de gateway ausentes, débiles o con espacios', () => {
  assert.equal(validateCloudflareGatewayToken(TOKEN), TOKEN);
  assert.throws(() => validateCloudflareGatewayToken('short'), /32 y 512/);
  assert.throws(() => validateCloudflareGatewayToken('x'.repeat(16) + ' ' + 'x'.repeat(16)), /sin espacios/);
});

test('la verificación de Worker usa sólo GET healthz y confirma modelo fijo sin inferencia', async () => {
  const calls: Array<{ url: string; init?: RequestInit }> = [];
  const info = await inspectCloudflareChatWorker('https://glyphind-ai.example.workers.dev', TOKEN, async (input, init) => {
    calls.push({ url: String(input), init });
    return new Response(JSON.stringify({ provider: 'cloudflare-workers-ai', model: CLOUDFLARE_CHAT_MODEL_ID, maxTokens: CLOUDFLARE_CHAT_MAX_TOKENS }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  });
  assert.equal(info.model, CLOUDFLARE_CHAT_MODEL_ID);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'https://glyphind-ai.example.workers.dev/healthz');
  assert.equal(calls[0].init?.method, 'GET');
  assert.equal(calls[0].init?.credentials, 'omit');
  assert.match(new Headers(calls[0].init?.headers).get('Authorization') ?? '', /^Bearer /);
});

test('la vista previa aprobada es el único contenido del POST y el cliente consume SSE fragmentado', async () => {
  const calls: Array<{ url: string; init?: RequestInit }> = [];
  const encoded = new TextEncoder().encode('data: {"response":"Hola"}\n\ndata: {"response":", mundo"}\n\n');
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(encoded.slice(0, 15));
      controller.enqueue(encoded.slice(15));
      controller.close();
    },
  });
  let answer = '';
  await streamCloudflareChat('https://glyphind-ai.example.workers.dev', TOKEN, MESSAGES, (token) => { answer += token; }, async (input, init) => {
    calls.push({ url: String(input), init });
    return new Response(stream, { status: 200, headers: { 'Content-Type': 'text/event-stream; charset=utf-8' } });
  });
  assert.equal(answer, 'Hola, mundo');
  assert.equal(calls[0].url, 'https://glyphind-ai.example.workers.dev/v1/chat/completions');
  assert.equal(calls[0].init?.method, 'POST');
  assert.equal(calls[0].init?.credentials, 'omit');
  assert.deepEqual(JSON.parse(String(calls[0].init?.body)), { messages: MESSAGES });
  assert.equal((JSON.parse(String(calls[0].init?.body)) as { model?: string }).model, undefined);
});

test('no interpreta respuestas HTTP no exitosas ni cambia a otro proveedor', async () => {
  let requestCount = 0;
  await assert.rejects(() => streamCloudflareChat('https://glyphind-ai.example.workers.dev', TOKEN, MESSAGES, () => undefined, async () => {
    requestCount += 1;
    return new Response(JSON.stringify({ error: 'Cuota agotada' }), { status: 429, headers: { 'Content-Type': 'application/json' } });
  }), /HTTP 429.*No hubo fallback/);
  assert.equal(requestCount, 1);
});

function workerEnvironment(options: { allowed?: boolean; rateAllowed?: boolean } = {}) {
  const calls: Array<{ model: string; input: { messages: unknown[]; stream: true; max_tokens: number } }> = [];
  const env: CloudflareChatEnvironment = {
    ALLOWED_ORIGINS: options.allowed === false ? 'https://other.example' : APP_ORIGIN,
    GLYPHIND_GATEWAY_TOKEN: TOKEN,
    CHAT_AI_RATE_LIMIT: { limit: async () => ({ success: options.rateAllowed !== false }) },
    AI: {
      run: async (model, input) => {
        calls.push({ model, input });
        return new ReadableStream<Uint8Array>({ start(controller) { controller.enqueue(new TextEncoder().encode('data: {"response":"Respuesta local de test"}\n\n')); controller.close(); } });
      },
    },
  };
  return { env, calls };
}

function request(path: string, method: string, body?: unknown, token = TOKEN): Request {
  return new Request(`https://glyphind-ai.example.workers.dev${path}`, {
    method,
    headers: {
      Origin: APP_ORIGIN,
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

test('el health check confirma el modelo fijo y no llama a AI.run', async () => {
  const { env, calls } = workerEnvironment();
  const response = await handleCloudflareChatRequest(request('/healthz', 'GET'), env);
  const payload = await response.json() as { model: string; maxTokens: number };
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('Access-Control-Allow-Origin'), APP_ORIGIN);
  assert.equal(payload.model, CLOUDFLARE_CHAT_MODEL_ID);
  assert.equal(payload.maxTokens, CLOUDFLARE_CHAT_MAX_TOKENS);
  assert.equal(calls.length, 0);
});

test('el Worker sólo reenvía mensajes validados al modelo fijo y aplica el rate limit', async () => {
  const { env, calls } = workerEnvironment();
  const response = await handleCloudflareChatRequest(request('/v1/chat/completions', 'POST', { messages: MESSAGES }), env);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('Content-Type'), 'text/event-stream; charset=utf-8');
  assert.equal(response.headers.get('Cache-Control'), 'no-store');
  assert.equal(calls.length, 1);
  assert.equal(calls[0].model, CLOUDFLARE_CHAT_MODEL_ID);
  assert.equal(calls[0].input.max_tokens, CLOUDFLARE_CHAT_MAX_TOKENS);
  assert.equal(calls[0].input.stream, true);
  assert.deepEqual(calls[0].input.messages, MESSAGES);
  assert.match(await response.text(), /Respuesta local de test/);
});

test('bloquea origen no permitido y token incorrecto antes de invocar el modelo', async () => {
  const blockedOrigin = workerEnvironment({ allowed: false });
  assert.equal((await handleCloudflareChatRequest(request('/v1/chat/completions', 'POST', { messages: MESSAGES }), blockedOrigin.env)).status, 403);
  const { env, calls } = workerEnvironment();
  assert.equal((await handleCloudflareChatRequest(request('/v1/chat/completions', 'POST', { messages: MESSAGES }, 'incorrect'), env)).status, 401);
  assert.equal(calls.length, 0);
});

test('rechaza un modelo impuesto por el cliente, un esquema inválido y exceso de tasa sin AI.run', async () => {
  const { env, calls } = workerEnvironment();
  const wrongModel = await handleCloudflareChatRequest(request('/v1/chat/completions', 'POST', { model: 'otro-modelo', messages: MESSAGES }), env);
  assert.equal(wrongModel.status, 400);
  const wrongRoles = await handleCloudflareChatRequest(request('/v1/chat/completions', 'POST', { messages: [{ role: 'system', content: 'reglas' }, { role: 'tool', content: 'no' }] }), env);
  assert.equal(wrongRoles.status, 400);
  const limited = workerEnvironment({ rateAllowed: false });
  const tooMany = await handleCloudflareChatRequest(request('/v1/chat/completions', 'POST', { messages: MESSAGES }), limited.env);
  assert.equal(tooMany.status, 429);
  assert.equal(limited.calls.length, 0);
  assert.equal(calls.length, 0);
});
