import assert from 'node:assert/strict';
import test from 'node:test';
import { DEFAULT_LOCAL_SERVER_URL, isLikelyCloudModelId, listLocalServerModels, normalizeLocalServerUrl, parseLocalServerModels, readLocalServerSettings, saveLocalServerSettings, streamLocalServerChat } from './local-server';

function response(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

function memoryStorage() {
  const values = new Map<string, string>();
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value); },
  };
}

test('normaliza loopback HTTP y servidores remotos solo mediante HTTPS', () => {
  assert.equal(normalizeLocalServerUrl(' http://localhost:11434/ '), 'http://localhost:11434/v1');
  assert.equal(normalizeLocalServerUrl('http://127.0.0.1:1234/v1/'), 'http://127.0.0.1:1234/v1');
  assert.equal(normalizeLocalServerUrl('http://[::1]:1234/v1'), 'http://[::1]:1234/v1');
  assert.equal(normalizeLocalServerUrl('https://localhost:1234/v1'), 'https://localhost:1234/v1');
  assert.equal(normalizeLocalServerUrl('https://192.168.1.20:11434/v1'), 'https://192.168.1.20:11434/v1');
  assert.equal(normalizeLocalServerUrl('https://10.0.0.8:11434'), 'https://10.0.0.8:11434/v1');
  assert.equal(normalizeLocalServerUrl('https://172.16.4.5:1234/v1'), 'https://172.16.4.5:1234/v1');
  assert.equal(normalizeLocalServerUrl('https://[fd12::1]:1234/v1'), 'https://[fd12::1]:1234/v1');
  assert.equal(normalizeLocalServerUrl('https://glyphind-pc.local:1234/v1'), 'https://glyphind-pc.local:1234/v1');
  assert.equal(normalizeLocalServerUrl('https://glyphind-pc.tailnet.ts.net/v1'), 'https://glyphind-pc.tailnet.ts.net/v1');
  assert.throws(() => normalizeLocalServerUrl('https://api.example.com/v1'), /solo acepta servidores locales/i);
  assert.throws(() => normalizeLocalServerUrl('http://192.168.1.20:11434/v1'), /debe usar HTTPS/i);
  assert.throws(() => normalizeLocalServerUrl('http://glyphind-pc.local:1234/v1'), /debe usar HTTPS/i);
  assert.throws(() => normalizeLocalServerUrl('http://203.0.113.8:11434/v1'), /solo acepta servidores locales/i);
  assert.throws(() => normalizeLocalServerUrl('http://172.32.0.1:11434/v1'), /solo acepta servidores locales/i);
  assert.throws(() => normalizeLocalServerUrl('http://glyphind-pc.tailnet.ts.net/v1'), /solo acepta servidores locales/i);
  assert.throws(() => normalizeLocalServerUrl('http://not-local.example/v1'), /solo acepta servidores locales/i);
  assert.throws(() => normalizeLocalServerUrl('http://localhost:11434/v1/chat/completions'), /ruta \/v1/i);
  assert.throws(() => normalizeLocalServerUrl('http://user:secret@localhost:11434/v1'), /credenciales/i);
  assert.throws(() => normalizeLocalServerUrl('http://localhost:11434/v1?api_key=x'), /credenciales/i);
});

test('el catálogo valida el formato, elimina duplicados y oculta nombres de modelos cloud', () => {
  assert.equal(isLikelyCloudModelId('qwen3-coder:480b-cloud'), true);
  assert.equal(isLikelyCloudModelId('qwen2.5-coder:7b'), false);
  assert.deepEqual(parseLocalServerModels({ data: [
    { id: 'qwen2.5-coder:3b' },
    { id: 'qwen3:8b-cloud' },
    { id: 'qwen2.5-coder:3b' },
    { id: '  deepseek-coder:6.7b  ' },
    { name: 'sin-id' },
    null,
  ] }), [{ id: 'qwen2.5-coder:3b' }, { id: 'deepseek-coder:6.7b' }]);
  assert.throws(() => parseLocalServerModels({ models: [] }), /catálogo/i);
});

test('listar modelos consulta loopback o una URL privada HTTPS sin enviar credenciales', async () => {
  let requestedUrl = '';
  let requestedInit: RequestInit | undefined;
  const models = await listLocalServerModels('http://localhost:11434', async (input, init) => {
    requestedUrl = String(input);
    requestedInit = init;
    return response({ data: [{ id: 'qwen2.5-coder:7b' }] });
  });
  assert.equal(requestedUrl, 'http://localhost:11434/v1/models');
  assert.equal(requestedInit?.method, 'GET');
  assert.equal(requestedInit?.credentials, 'omit');
  assert.deepEqual(models, [{ id: 'qwen2.5-coder:7b' }]);

  let lanRequestInit: RequestInit | undefined;
  await listLocalServerModels('https://192.168.1.20:11434/v1', async (_input, init) => {
    lanRequestInit = init;
    return response({ data: [{ id: 'qwen2.5-coder:7b' }] });
  });
  assert.equal(lanRequestInit?.credentials, 'omit');
  await assert.rejects(() => listLocalServerModels('https://api.example.com/v1', async () => response({ data: [] })), /solo acepta servidores locales/i);
});

test('el streaming procesa eventos SSE fragmentados y deja de leer en [DONE]', async () => {
  const encoder = new TextEncoder();
  const chunks = [
    'data: {"choices":[{"delta":{"content":"Hola "}}]}\n\n',
    'data: {"choices":[{"delta":{"content":"mundo"}}]}\n\n',
    'data: [DONE]\n\n',
  ];
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(encoder.encode(chunk));
      controller.close();
    },
  });
  const tokens: string[] = [];
  let requestedUrl = '';
  let requestBody = '';
  await streamLocalServerChat('http://localhost:1234/v1', 'qwen2.5-coder:3b', [
    { role: 'user', content: 'Escribe una función' },
  ], (token) => tokens.push(token), async (input, init) => {
    requestedUrl = String(input);
    requestBody = String(init?.body ?? '');
    return new Response(body, { status: 200, headers: { 'Content-Type': 'text/event-stream' } });
  });
  assert.equal(requestedUrl, 'http://localhost:1234/v1/chat/completions');
  assert.deepEqual(tokens, ['Hola ', 'mundo']);
  assert.equal(JSON.parse(requestBody).stream, true);
  assert.equal(JSON.parse(requestBody).model, 'qwen2.5-coder:3b');
  assert.equal(JSON.parse(requestBody).max_tokens, 4096);
});

test('el streaming a un endpoint LAN HTTPS conserva la respuesta y no envía credenciales', async () => {
  const tokens: string[] = [];
  await streamLocalServerChat('https://192.168.1.20:11434/v1', 'qwen2.5-coder:3b', [
    { role: 'user', content: 'Escribe una función' },
  ], (token) => tokens.push(token), async (_input, init) => {
    assert.equal(init?.credentials, 'omit');
    return new Response('data: {"choices":[{"delta":{"content":"Hola"}}]}\n\ndata: [DONE]\n\n', {
      status: 200,
      headers: { 'Content-Type': 'text/event-stream' },
    });
  });
  assert.deepEqual(tokens, ['Hola']);
});

test('el streaming rechaza endpoints públicos y modelos cloud antes del envío', async () => {
  let called = false;
  const fakeFetch = async () => { called = true; return response({}); };
  await assert.rejects(() => streamLocalServerChat('https://api.example.com/v1', 'qwen2.5-coder:7b', [{ role: 'user', content: 'x' }], () => undefined, fakeFetch), /solo acepta servidores locales/i);
  await assert.rejects(() => streamLocalServerChat('http://192.168.1.20:11434/v1', 'qwen2.5-coder:7b', [{ role: 'user', content: 'x' }], () => undefined, fakeFetch), /debe usar HTTPS/i);
  await assert.rejects(() => streamLocalServerChat(DEFAULT_LOCAL_SERVER_URL, 'qwen3:8b-cloud', [{ role: 'user', content: 'x' }], () => undefined, fakeFetch), /modelo descargado/i);
  assert.equal(called, false);
});

test('los ajustes locales se guardan y vuelven a validarse al leerlos', () => {
  const storage = memoryStorage();
  assert.deepEqual(readLocalServerSettings(storage), { baseUrl: DEFAULT_LOCAL_SERVER_URL, model: '' });
  saveLocalServerSettings({ baseUrl: 'http://localhost:1234', model: 'qwen2.5-coder:3b' }, storage);
  assert.deepEqual(readLocalServerSettings(storage), { baseUrl: 'http://localhost:1234/v1', model: 'qwen2.5-coder:3b' });
  assert.throws(() => saveLocalServerSettings({ baseUrl: 'https://example.com/v1', model: 'x' }, storage), /solo acepta servidores locales/i);
});
