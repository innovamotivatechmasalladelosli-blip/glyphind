import type { LocalChatMessage } from './localChat';

export const CLOUDFLARE_CHAT_MODEL_ID = '@cf/meta/llama-3.3-70b-instruct-fp8-fast';
export const CLOUDFLARE_CHAT_MAX_TOKENS = 2048;
export const CLOUDFLARE_CHAT_PRICING_URL = 'https://developers.cloudflare.com/workers-ai/models/llama-3.3-70b-instruct-fp8-fast/';
const ENDPOINT_STORAGE_KEY = 'glyphind-cloudflare-chat-url-v1';
const TOKEN_SESSION_KEY = 'glyphind-cloudflare-chat-token-v1';
const MAX_MESSAGES = 10;
const MAX_PROMPT_CHARS = 80_000;

type StringStore = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

export type CloudflareChatInfo = {
  provider: 'cloudflare-workers-ai';
  model: typeof CLOUDFLARE_CHAT_MODEL_ID;
  maxTokens: number;
};

function endpointStore(): StringStore | undefined {
  return typeof localStorage === 'undefined' ? undefined : localStorage;
}

function tokenStore(): StringStore | undefined {
  return typeof sessionStorage === 'undefined' ? undefined : sessionStorage;
}

export function normalizeCloudflareChatUrl(input: string): string {
  let url: URL;
  try {
    url = new URL(input.trim());
  } catch {
    throw new Error('Escribe la URL HTTPS del Worker de Cloudflare.');
  }
  if (url.protocol !== 'https:') throw new Error('El Worker de Cloudflare debe usar HTTPS.');
  if (url.username || url.password || url.search || url.hash) {
    throw new Error('La URL del Worker no puede incluir credenciales, parámetros ni fragmentos.');
  }
  if (url.pathname !== '/' || url.port) {
    throw new Error('Pega sólo el origen HTTPS del Worker, sin rutas ni puertos personalizados.');
  }
  return url.origin;
}

export function validateCloudflareGatewayToken(input: string): string {
  const token = input.trim();
  if (token.length < 32 || token.length > 512 || /\s/.test(token)) {
    throw new Error('La clave de acceso del Worker debe tener entre 32 y 512 caracteres, sin espacios.');
  }
  return token;
}

export function readCloudflareChatUrl(storage: Pick<Storage, 'getItem'> | undefined = endpointStore()): string {
  if (!storage) return '';
  try {
    const value = storage.getItem(ENDPOINT_STORAGE_KEY) ?? '';
    return value ? normalizeCloudflareChatUrl(value) : '';
  } catch {
    return '';
  }
}

/** El token vive en sessionStorage, no en historial, exportaciones ni localStorage. */
export function readCloudflareChatToken(storage: Pick<Storage, 'getItem'> | undefined = tokenStore()): string {
  if (!storage) return '';
  try {
    return storage.getItem(TOKEN_SESSION_KEY) ?? '';
  } catch {
    return '';
  }
}

export function saveCloudflareChatUrl(input: string, storage: Pick<Storage, 'setItem'> | undefined = endpointStore()): string {
  const url = normalizeCloudflareChatUrl(input);
  storage?.setItem(ENDPOINT_STORAGE_KEY, url);
  return url;
}

export function saveCloudflareChatToken(input: string, storage: Pick<Storage, 'setItem'> | undefined = tokenStore()): void {
  const token = validateCloudflareGatewayToken(input);
  storage?.setItem(TOKEN_SESSION_KEY, token);
}

export function clearCloudflareChatToken(storage: Pick<Storage, 'removeItem'> | undefined = tokenStore()): void {
  storage?.removeItem(TOKEN_SESSION_KEY);
}

function bearerHeaders(token: string, accept: string): HeadersInit {
  return { Authorization: `Bearer ${validateCloudflareGatewayToken(token)}`, Accept: accept };
}

async function responseError(response: Response): Promise<string> {
  try {
    const payload = await response.json() as { error?: unknown };
    return typeof payload.error === 'string' ? ` ${payload.error.slice(0, 240)}` : '';
  } catch {
    return '';
  }
}

/** Verifica configuración y autenticación sin enviar prompts ni ejecutar inferencia. */
export async function inspectCloudflareChatWorker(
  baseUrl: string,
  token: string,
  fetcher: typeof fetch = fetch,
): Promise<CloudflareChatInfo> {
  const endpoint = normalizeCloudflareChatUrl(baseUrl);
  const accessToken = validateCloudflareGatewayToken(token);
  let response: Response;
  try {
    response = await fetcher(`${endpoint}/healthz`, {
      method: 'GET',
      headers: bearerHeaders(accessToken, 'application/json'),
      credentials: 'omit',
      cache: 'no-store',
      redirect: 'error',
    });
  } catch {
    throw new Error('No se pudo verificar el Worker. Revisa la URL, la clave y el permiso CORS para el origen de Glyphind.');
  }
  if (!response.ok) throw new Error(`El Worker respondió HTTP ${response.status}.${await responseError(response)}`);
  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    throw new Error('El Worker respondió con datos que no son JSON válido.');
  }
  if (!payload || typeof payload !== 'object') throw new Error('El Worker no devolvió información de configuración válida.');
  const info = payload as { provider?: unknown; model?: unknown; maxTokens?: unknown };
  if (info.provider !== 'cloudflare-workers-ai' || info.model !== CLOUDFLARE_CHAT_MODEL_ID) {
    throw new Error('El Worker no confirma el proveedor Cloudflare Workers AI y el modelo Llama 3.3 70B esperado.');
  }
  if (!Number.isInteger(info.maxTokens) || Number(info.maxTokens) < 1 || Number(info.maxTokens) > CLOUDFLARE_CHAT_MAX_TOKENS) {
    throw new Error('El Worker devolvió un límite de respuesta no permitido.');
  }
  return { provider: 'cloudflare-workers-ai', model: CLOUDFLARE_CHAT_MODEL_ID, maxTokens: Number(info.maxTokens) };
}

function tokenFromEvent(data: string): { token: string; done: boolean } {
  if (data === '[DONE]') return { token: '', done: true };
  let event: unknown;
  try {
    event = JSON.parse(data);
  } catch {
    throw new Error('Cloudflare AI envió un fragmento de respuesta inválido.');
  }
  if (!event || typeof event !== 'object') return { token: '', done: false };
  const record = event as {
    response?: unknown;
    error?: unknown;
    choices?: Array<{ delta?: { content?: unknown } }>;
  };
  if (typeof record.error === 'string') throw new Error(record.error.slice(0, 300));
  if (record.error && typeof record.error === 'object' && typeof (record.error as { message?: unknown }).message === 'string') {
    throw new Error(String((record.error as { message: string }).message).slice(0, 300));
  }
  // Cloudflare Workers AI streams { response: string } events; the alternate branch supports
  // OpenAI-compatible Workers AI streaming if the gateway is switched without changing the client.
  const value = typeof record.response === 'string' ? record.response : record.choices?.[0]?.delta?.content;
  if (typeof value === 'string') return { token: value, done: false };
  if (Array.isArray(value)) {
    return {
      token: value.flatMap((part) => part && typeof part === 'object' && typeof (part as { text?: unknown }).text === 'string'
        ? [(part as { text: string }).text]
        : []).join(''),
      done: false,
    };
  }
  return { token: '', done: false };
}

function dispatchSseLine(line: string, onToken: (token: string) => void): boolean {
  if (!line.startsWith('data:')) return false;
  const data = line.slice(5).trim();
  if (!data) return false;
  const event = tokenFromEvent(data);
  if (event.token) onToken(event.token);
  return event.done;
}

/** Envía sólo los mensajes exactos que la persona aprobó en la vista previa; nunca hace fallback. */
export async function streamCloudflareChat(
  baseUrl: string,
  token: string,
  messages: LocalChatMessage[],
  onToken: (token: string) => void,
  fetcher: typeof fetch = fetch,
  signal?: AbortSignal,
): Promise<void> {
  const endpoint = normalizeCloudflareChatUrl(baseUrl);
  const accessToken = validateCloudflareGatewayToken(token);
  if (!messages.length || messages.length > MAX_MESSAGES || messages.some((message) =>
    !['system', 'user', 'assistant'].includes(message.role) || typeof message.content !== 'string' || !message.content.trim()
  )) {
    throw new Error('El prompt cloud no tiene un formato permitido.');
  }
  if (messages.reduce((sum, message) => sum + message.content.length, 0) > MAX_PROMPT_CHARS) {
    throw new Error('El prompt supera el límite de seguridad del Worker. Reduce el contexto o el historial antes de enviar.');
  }

  let response: Response;
  try {
    response = await fetcher(`${endpoint}/v1/chat/completions`, {
      method: 'POST',
      headers: {
        ...bearerHeaders(accessToken, 'text/event-stream'),
        'Content-Type': 'application/json',
      },
      credentials: 'omit',
      cache: 'no-store',
      redirect: 'error',
      body: JSON.stringify({ messages }),
      signal,
    });
  } catch {
    throw new Error('No se pudo enviar la solicitud aprobada a Cloudflare. No se cambió a un modelo local; puedes reintentar o elegirlo manualmente.');
  }
  if (!response.ok) throw new Error(`Cloudflare Workers AI respondió HTTP ${response.status}.${await responseError(response)} No hubo fallback automático.`);
  if (!response.headers.get('content-type')?.toLowerCase().includes('text/event-stream')) {
    throw new Error('Cloudflare Workers AI no devolvió una respuesta en streaming. No hubo fallback automático.');
  }
  if (!response.body) throw new Error('Cloudflare Workers AI no habilitó la respuesta en streaming. No hubo fallback automático.');

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let finished = false;
  try {
    while (!finished) {
      const { value, done } = await reader.read();
      buffer += decoder.decode(value, { stream: !done });
      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() ?? '';
      for (const line of lines) {
        if (dispatchSseLine(line, onToken)) {
          finished = true;
          break;
        }
      }
      if (done) {
        if (buffer) dispatchSseLine(buffer, onToken);
        break;
      }
    }
  } catch (error) {
    if (error instanceof Error && /Cloudflare AI envió|prompt cloud|límite|HTTPS|Worker/.test(error.message)) throw error;
    throw new Error('La respuesta de Cloudflare se interrumpió. Se conserva cualquier texto recibido y no hubo fallback automático.');
  } finally {
    if (finished) await reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
}
