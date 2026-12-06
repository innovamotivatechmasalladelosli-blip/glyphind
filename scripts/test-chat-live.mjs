import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { createServer } from 'vite';
import { chromium } from 'playwright-core';

const browserPath = process.env.CHROME_PATH || [
  '/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/google-chrome',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
].find(existsSync);
if (!browserPath) throw new Error('Instala Chromium o Chrome y define CHROME_PATH con la ruta del ejecutable.');

const server = await createServer({ server: { host: '127.0.0.1', port: 0 }, clearScreen: false });
let browser;
try {
  await server.listen();
  const address = server.httpServer.address();
  const localUrl = `http://127.0.0.1:${address.port}/index.template.html`;
  browser = await chromium.launch({ executablePath: browserPath, headless: true, args: ['--no-sandbox'] });
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await context.newPage();
  const pageErrors = [];
  const failedRequests = [];
  const externalRequests = [];
  const localHttpErrors = [];
  const externalHttpErrors = [];

  page.on('pageerror', (error) => pageErrors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error' || message.type() === 'warning') console.log(`CONSOLE ${message.type()}: ${message.text().slice(0, 300)}`);
  });
  page.on('requestfailed', (request) => {
    const item = `${request.method()} ${request.url()} ${request.failure()?.errorText ?? ''}`;
    failedRequests.push(item);
  });
  page.on('request', (request) => {
    const parsed = new URL(request.url());
    if (!['127.0.0.1', 'localhost'].includes(parsed.hostname)) externalRequests.push({ method: request.method(), origin: parsed.origin });
  });
  page.on('response', (response) => {
    if (response.status() < 400) return;
    const item = `${response.status()} ${response.url()}`;
    if (new URL(response.url()).hostname === '127.0.0.1') localHttpErrors.push(item);
    else externalHttpErrors.push(item);
  });

  await page.goto(localUrl, { waitUntil: 'domcontentloaded' });
  await page.getByRole('button', { name: 'Abrir Chat general sobre todos tus proyectos', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Chat general' });
  const prepare = dialog.getByRole('button', { name: 'Preparar chat local' });
  await prepare.waitFor({ state: 'visible' });
  console.log('Preparando modelo local; la primera ejecución descarga sus pesos públicos.');
  await prepare.click();

  const started = Date.now();
  let lastState = '';
  let lastHeartbeat = 0;
  while (Date.now() - started < 600_000) {
    const error = await dialog.locator('.chat-model-error').innerText().catch(() => '');
    if (error) throw new Error(`Fallo de preparación: ${error}`);
    if (await dialog.locator('.chat-model-ready').isVisible().catch(() => false)) break;
    const progress = (await dialog.locator('.chat-model-progress').innerText().catch(() => '')).trim();
    const state = `${progress}|workers=${page.workers().length}|external=${externalRequests.length}`;
    if (state !== lastState) { console.log(`ESTADO: ${state}`); lastState = state; }
    const now = Date.now();
    if (now - lastHeartbeat >= 15_000) { console.log(`ESPERA: ${Math.round((now - started) / 1000)} s`); lastHeartbeat = now; }
    if (now - started > 45_000 && page.workers().length === 0) {
      throw new Error(`No se creó ningún Worker a los 45 s. Estado visible: ${(await dialog.innerText()).slice(0, 1200)}`);
    }
    await page.waitForTimeout(1_000);
  }
  assert.ok(await dialog.locator('.chat-model-ready').isVisible().catch(() => false), 'Timeout preparando el modelo local');
  console.log('Modelo local preparado.');

  const prompt = dialog.getByLabel('Mensaje para el asistente');
  await prompt.fill('Calcula 2 + 2. Responde solo con el resultado.');
  await dialog.getByRole('button', { name: 'Enviar', exact: true }).click();
  const deadline = Date.now() + 300_000;
  let answer = '';
  while (Date.now() < deadline) {
    const status = await dialog.locator('.chat-model-ready').innerText().catch(() => '');
    const messages = dialog.locator('article.chat-message-assistant');
    if (await messages.count()) answer = (await messages.last().locator('p').innerText().catch(() => '')).trim();
    if (status.includes('Respuesta generada localmente') && answer) break;
    await page.waitForTimeout(500);
  }

  assert.ok(answer, 'No se generó una respuesta');
  assert.match(answer, /\b4\b/, `Respuesta inesperada: ${answer}`);
  assert.deepEqual(pageErrors, [], 'Hubo errores de JavaScript en la página');
  assert.deepEqual(failedRequests, [], 'Hubo solicitudes fallidas');
  assert.deepEqual(localHttpErrors, [], 'Hubo errores HTTP en recursos locales');
  assert.equal(externalRequests.some(({ method }) => !['GET', 'HEAD'].includes(method)), false, 'Se observó una solicitud externa que podría enviar contenido');

  console.log(`RESPUESTA LOCAL: ${answer}`);
  console.log(`SOLICITUDES EXTERNAS (solo lectura): ${JSON.stringify([...new Map(externalRequests.map((item) => [JSON.stringify(item), item])).values()])}`);
  if (externalHttpErrors.length) console.log(`RESPUESTAS HTTP EXTERNAS DE ERROR (no bloqueantes): ${JSON.stringify(externalHttpErrors)}`);
  console.log('RESULTADO: smoke real del chat local completo; el prompt de prueba no se envió a un servicio externo.');
  await context.close();
} finally {
  await browser?.close();
  await server.close();
}
