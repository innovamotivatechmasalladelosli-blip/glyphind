export type LocalServerMessage = {
  role: 'system' | 'user' | 'assistant';
  content: string;
};

export type LocalServerModel = { id: string };

export const DEFAULT_LOCAL_SERVER_URL = 'http://localhost:11434/v1';
const LOCAL_SERVER_SETTINGS_KEY = 'glyphind-local-server-settings-v1';
const CLOUD_MODEL_MARKER = /(^|[-_:])cloud($|[-_:])/i;

export type LocalServerSettings = {
  baseUrl: string;
  model: string;
};

function isPrivateIpv4(hostname: string): boolean {
  if (!/^\d{1,3}(?:\.\d{1,3}){3}$/.test(hostname)) return false;
  const octets = hostname.split('.').map(Number);
  if (octets.some((octet) => octet < 0 || octet > 255)) return false;
  return octets[0] === 10
    || (octets[0] === 172 && octets[1] >= 16 && octets[1] <= 31)
    || (octets[0] === 192 && octets[1] === 168);
}

function isUniqueLocalIpv6(hostname: string): boolean {
  const address = hostname.replace(/^\[|\]$/g, '').toLowerCase();
  return address.startsWith('fc') || address.startsWith('fd');
}

function isLocalHostname(hostname: string): boolean {
  return hostname.endsWith('.local') && hostname.length > '.local'.length;
}

export function normalizeLocalServerUrl(input: string): string {
  let url: URL;
  try {
    url = new URL(input.trim());
  } catch {
    throw new Error('Escribe una dirección válida de Ollama o LM Studio.');
  }

  const hostname = url.hostname.toLowerCase();
  const isLoopback = hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '[::1]';
  const isLanAddress = isPrivateIpv4(hostname) || isUniqueLocalIpv6(hostname) || isLocalHostname(hostname);
  const isTailnetHttps = url.protocol === 'https:' && hostname.endsWith('.ts.net') && hostname !== 'ts.net';
  if (isLanAddress && url.protocol === 'http:') {
    throw new Error('Para conectar otra computadora desde Glyphind HTTPS, el servidor remoto debe usar HTTPS. Usa Tailscale Serve o un certificado HTTPS confiable; HTTP por IP local no funciona de forma fiable en navegadores.');
  }
  if (!['http:', 'https:'].includes(url.protocol) || (!isLoopback && !isLanAddress && !isTailnetHttps)) {
    throw new Error('Por privacidad, Glyphind solo acepta servidores locales por HTTPS, localhost en este dispositivo o Tailscale (*.ts.net); no se aceptan servidores públicos.');
  }
  if (url.username || url.password || url.search || url.hash) {
    throw new Error('La dirección local no puede incluir credenciales, parámetros ni fragmentos.');
  }

  const path = url.pathname.replace(/\/+$/, '');
  if (path !== '' && path !== '/v1') {
    throw new Error('Usa la URL raíz del servidor o su ruta /v1, por ejemplo http://localhost:11434/v1.');
  }
  return `${url.origin}${path || '/v1'}`;
}

export function isLikelyCloudModelId(modelId: string): boolean {
  return CLOUD_MODEL_MARKER.test(modelId.trim());
}

export function parseLocalServerModels(payload: unknown): LocalServerModel[] {
  if (!payload || typeof payload !== 'object' || !Array.isArray((payload as { data?: unknown }).data)) {
    throw new Error('El servidor local no devolvió un catálogo de modelos compatible.');
  }
  const seen = new Set<string>();
  const models: LocalServerModel[] = [];
  for (const value of (payload as { data: unknown[] }).data.slice(0, 200)) {
    if (!value || typeof value !== 'object') continue;
    const id = (value as { id?: unknown }).id;
    if (typeof id !== 'string') continue;
    const modelId = id.trim();
    if (!modelId || modelId.length > 200 || seen.has(modelId) || isLikelyCloudModelId(modelId)) continue;
    seen.add(modelId);
    models.push({ id: modelId });
  }
  return models;
}

export async function listLocalServerModels(
  baseUrl: string,
  fetcher: typeof fetch = fetch,
): Promise<LocalServerModel[]> {
  const normalizedUrl = normalizeLocalServerUrl(baseUrl);
  let response: Response;
  try {
    response = await fetcher(`${normalizedUrl}/models`, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      credentials: 'omit',
      cache: 'no-store',
    });
  } catch {
    throw new Error('No se pudo conectar con el servidor local. Revisa dirección y puerto, CORS para este origen y el permiso de red local del navegador.');
  }
  if (!response.ok) throw new Error(`El servidor local respondió con error HTTP ${response.status}.`);
  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    throw new Error('El servidor local respondió con datos que no son JSON válido.');
  }
  return parseLocalServerModels(payload);
}

function tokenFromEvent(data: string): string | null {
  if (data === '[DONE]') return null;
  let event: unknown;
  try {
    event = JSON.parse(data);
  } catch {
    throw new Error('El servidor local envió un fragmento de respuesta inválido.');
  }
  if (!event || typeof event !== 'object') return '';
  const record = event as {
    error?: unknown;
    choices?: Array<{ delta?: { content?: unknown } }>;
  };
  if (typeof record.error === 'string') throw new Error(record.error.slice(0, 400));
  const content = record.choices?.[0]?.delta?.content;
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return content.flatMap((part) => part && typeof part === 'object' && typeof (part as { text?: unknown }).text === 'string'
      ? [(part as { text: string }).text]
      : []).join('');
  }
  return '';
}

function dispatchEventLine(line: string, onToken: (token: string) => void): boolean {
  if (!line.startsWith('data:')) return false;
  const data = line.slice(5).trim();
  if (!data) return false;
  if (data === '[DONE]') return true;
  const token = tokenFromEvent(data);
  if (token) onToken(token);
  return false;
}

export async function streamLocalServerChat(
  baseUrl: string,
  model: string,
  messages: LocalServerMessage[],
  onToken: (token: string) => void,
  fetcher: typeof fetch = fetch,
): Promise<void> {
  const normalizedUrl = normalizeLocalServerUrl(baseUrl);
  const modelId = model.trim();
  if (!modelId || modelId.length > 200 || isLikelyCloudModelId(modelId)) {
    throw new Error('Selecciona un modelo descargado y disponible localmente.');
  }
  if (!messages.length || messages.some((message) => !['system', 'user', 'assistant'].includes(message.role) || typeof message.content !== 'string')) {
    throw new Error('El historial de mensajes no tiene un formato compatible.');
  }

  let response: Response;
  try {
    response = await fetcher(`${normalizedUrl}/chat/completions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream' },
      credentials: 'omit',
      cache: 'no-store',
      body: JSON.stringify({ model: modelId, messages, stream: true, max_tokens: 4096 }),
    });
  } catch {
    throw new Error('No se pudo enviar la consulta al servidor local. Revisa que siga activo, permita CORS para este origen y que el navegador autorice el acceso a la red local.');
  }
  if (!response.ok) {
    let details = '';
    try {
      const payload = await response.json() as { error?: unknown };
      if (typeof payload.error === 'string') details = ` ${payload.error.slice(0, 260)}`;
      else if (payload.error && typeof payload.error === 'object' && typeof (payload.error as { message?: unknown }).message === 'string') details = ` ${(payload.error as { message: string }).message.slice(0, 260)}`;
    } catch { /* El mensaje HTTP genérico sigue siendo suficiente. */ }
    throw new Error(`El servidor local respondió con error HTTP ${response.status}.${details}`);
  }
  if (!response.body) throw new Error('El servidor local no habilitó la respuesta en streaming.');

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
        if (dispatchEventLine(line, onToken)) {
          finished = true;
          break;
        }
      }
      if (done) {
        if (buffer) dispatchEventLine(buffer, onToken);
        break;
      }
    }
  } finally {
    if (finished) await reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
}

export function readLocalServerSettings(storage?: Pick<Storage, 'getItem'>): LocalServerSettings {
  const store = storage ?? (typeof localStorage === 'undefined' ? undefined : localStorage);
  if (!store) return { baseUrl: DEFAULT_LOCAL_SERVER_URL, model: '' };
  try {
    const raw = store.getItem(LOCAL_SERVER_SETTINGS_KEY);
    if (!raw) return { baseUrl: DEFAULT_LOCAL_SERVER_URL, model: '' };
    const parsed = JSON.parse(raw) as { baseUrl?: unknown; model?: unknown };
    const baseUrl = typeof parsed.baseUrl === 'string' ? normalizeLocalServerUrl(parsed.baseUrl) : DEFAULT_LOCAL_SERVER_URL;
    const model = typeof parsed.model === 'string' && parsed.model.length <= 200 && !isLikelyCloudModelId(parsed.model) ? parsed.model : '';
    return { baseUrl, model };
  } catch {
    return { baseUrl: DEFAULT_LOCAL_SERVER_URL, model: '' };
  }
}

export function saveLocalServerSettings(settings: LocalServerSettings, storage?: Pick<Storage, 'setItem'>): void {
  const store = storage ?? (typeof localStorage === 'undefined' ? undefined : localStorage);
  if (!store) return;
  const value = { baseUrl: normalizeLocalServerUrl(settings.baseUrl), model: settings.model.trim() };
  if (value.model.length > 200 || isLikelyCloudModelId(value.model)) throw new Error('Solo se guardan modelos locales conocidos por el servidor.');
  store.setItem(LOCAL_SERVER_SETTINGS_KEY, JSON.stringify(value));
}
