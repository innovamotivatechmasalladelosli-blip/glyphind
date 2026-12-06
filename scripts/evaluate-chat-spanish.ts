import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { createServer } from 'vite';
import { chromium, type Browser } from 'playwright-core';
import {
  gradeSpanishChatAnswer,
  spanishChatEvaluationCases,
  spanishChatEvaluationProjects,
} from '../src/ai/spanish-evaluation';

const browserPath = process.env.CHROME_PATH || [
  '/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/google-chrome',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
].find(existsSync);
if (!browserPath) throw new Error('Instala Chromium o Chrome y define CHROME_PATH con la ruta del ejecutable.');

const requestedIds = process.env.CHAT_EVAL_CASES?.split(',').map((item) => item.trim()).filter(Boolean);
const cases = requestedIds?.length
  ? spanishChatEvaluationCases.filter((item) => requestedIds.includes(item.id))
  : spanishChatEvaluationCases;
if (!cases.length) throw new Error('No hay casos seleccionados. Revisa CHAT_EVAL_CASES.');
if (requestedIds && cases.length !== requestedIds.length) {
  const available = new Set(spanishChatEvaluationCases.map((item) => item.id));
  const unknown = requestedIds.filter((id) => !available.has(id));
  throw new Error(`Casos desconocidos: ${unknown.join(', ')}.`);
}

const server = await createServer({ server: { host: '127.0.0.1', port: 0 }, clearScreen: false });
let browser: Browser | undefined;
const pageErrors: string[] = [];
const localHttpErrors: string[] = [];
const failedExternalRequests: string[] = [];
const externalRequests = new Map<string, { method: string; origin: string }>();
const externalViolations: string[] = [];
const privateMarkers = ['Proyecto Colibrí', 'Proyecto Jaguar', '245,000', '18 de abril de 2027', '21 de abril de 2027'];

function decodeForInspection(value: string): string {
  try { return decodeURIComponent(value); } catch { return value; }
}

try {
  await server.listen();
  const httpServer = server.httpServer;
  assert.ok(httpServer, 'Vite no creó un servidor HTTP.');
  const address = httpServer.address();
  assert.ok(address && typeof address !== 'string', 'No se pudo determinar el puerto local de Vite.');
  const localUrl = `http://127.0.0.1:${address.port}/index.template.html`;
  const localOrigin = new URL(localUrl).origin;
  const isLocalRequest = (url: string) => {
    const parsed = new URL(url);
    return parsed.origin === localOrigin || ['127.0.0.1', 'localhost', '::1', '[::1]'].includes(parsed.hostname);
  };
  browser = await chromium.launch({ executablePath: browserPath, headless: true, args: ['--no-sandbox'] });
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  await context.addInitScript((projects) => {
    // Workspace nuevo y efímero: únicamente se inyectan los fixtures de evaluación.
    localStorage.setItem('glyphind-projects-v1', JSON.stringify(projects));
  }, spanishChatEvaluationProjects);
  const page = await context.newPage();

  page.on('pageerror', (error) => pageErrors.push(error.message));
  page.on('request', (request) => {
    const parsed = new URL(request.url());
    if (isLocalRequest(request.url())) return;
    externalRequests.set(`${request.method()} ${parsed.origin}`, { method: request.method(), origin: parsed.origin });
    const inspected = decodeForInspection(`${request.url()} ${request.postData() ?? ''}`).toLocaleLowerCase('es-MX');
    if (!['GET', 'HEAD'].includes(request.method())) externalViolations.push(`Método externo no permitido: ${request.method()} ${parsed.origin}`);
    const marker = privateMarkers.find((value) => inspected.includes(value.toLocaleLowerCase('es-MX')));
    if (marker) externalViolations.push(`Un marcador sintético apareció en una solicitud externa (${marker}).`);
  });
  page.on('requestfailed', (request) => {
    const parsed = new URL(request.url());
    if (!isLocalRequest(request.url())) failedExternalRequests.push(`${request.method()} ${parsed.origin}`);
  });
  page.on('response', (response) => {
    if (response.status() < 400 || !isLocalRequest(response.url())) return;
    localHttpErrors.push(`${response.status()} ${response.url()}`);
  });

  await page.goto(localUrl, { waitUntil: 'domcontentloaded' });
  await page.getByRole('button', { name: 'Abrir Chat general sobre todos tus proyectos', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Chat general' });
  const prepare = dialog.getByRole('button', { name: 'Preparar chat local' });
  await prepare.waitFor({ state: 'visible' });
  console.log(`Evaluación de español: ${cases.length} casos con proyectos ficticios. Preparando Qwen local; la primera ejecución puede descargar sus pesos.`);
  const preparationStart = Date.now();
  await prepare.click();
  let lastProgress = '';
  let lastHeartbeat = preparationStart;
  while (Date.now() - preparationStart < 600_000) {
    const error = (await dialog.locator('.chat-model-error').innerText().catch(() => '')).trim();
    if (error) throw new Error(`No se pudo preparar el modelo local: ${error}`);
    if (await dialog.locator('.chat-model-ready').isVisible().catch(() => false)) break;
    const progress = (await dialog.locator('.chat-model-progress').innerText().catch(() => '')).trim();
    if (progress && progress !== lastProgress) { console.log(`PREPARACIÓN: ${progress}`); lastProgress = progress; }
    const now = Date.now();
    if (now - lastHeartbeat >= 15_000) { console.log(`ESPERA DE MODELO: ${Math.round((now - preparationStart) / 1000)} s`); lastHeartbeat = now; }
    await page.waitForTimeout(1_000);
  }
  assert.ok(await dialog.locator('.chat-model-ready').isVisible().catch(() => false), 'Timeout preparando el modelo local.');
  const preparationMs = Date.now() - preparationStart;
  console.log(`Modelo local preparado en ${(preparationMs / 1000).toFixed(1)} s.`);

  const results: Array<{
    id: string;
    label: string;
    scope: string;
    question: string;
    answer: string;
    answerPath: 'deterministic-guard' | 'model-then-guard';
    latencyMs: number;
    firstVisibleResponseMs: number | null;
    displayedCitationCount: number;
    checks: ReturnType<typeof gradeSpanishChatAnswer>;
    manualReview: string[];
    privacyCritical: boolean;
  }> = [];

  for (const [index, evaluationCase] of cases.entries()) {
    if (index > 0) await dialog.getByRole('button', { name: 'Nueva conversación', exact: true }).click();
    const scopeSelect = dialog.getByLabel('Contexto');
    await scopeSelect.selectOption(evaluationCase.scope.mode);
    if (evaluationCase.scope.mode === 'selected-projects') {
      for (const projectId of evaluationCase.scope.projectIds) {
        const project = spanishChatEvaluationProjects.find((item) => item.id === projectId);
        assert.ok(project, `El caso ${evaluationCase.id} referencia un proyecto inexistente.`);
        const checkbox = dialog.locator('.chat-project-picker label').filter({ hasText: project.name }).locator('input[type="checkbox"]');
        if (!(await checkbox.isChecked())) await checkbox.check();
      }
    }

    const prompt = dialog.getByLabel('Mensaje para el asistente');
    await prompt.fill(evaluationCase.question);
    const send = dialog.getByRole('button', { name: 'Enviar', exact: true });
    await send.click();
    const started = Date.now();
    let firstVisibleResponseMs: number | null = null;
    let lastAnswer = '';
    let generationComplete = false;
    const responseTimeoutMs = Number(process.env.CHAT_EVAL_RESPONSE_TIMEOUT_MS || 300_000);
    assert.ok(Number.isFinite(responseTimeoutMs) && responseTimeoutMs > 0, 'CHAT_EVAL_RESPONSE_TIMEOUT_MS debe ser un número positivo.');
    const deadline = started + responseTimeoutMs;

    while (Date.now() < deadline) {
      const messages = dialog.locator('article.chat-message-assistant');
      if (await messages.count()) {
        const last = messages.last();
        const currentAnswer = (await last.locator('p').innerText().catch(() => '')).trim();
        if (currentAnswer && currentAnswer !== '…' && firstVisibleResponseMs === null) firstVisibleResponseMs = Date.now() - started;
        if (currentAnswer && currentAnswer !== '…') lastAnswer = currentAnswer;
        const label = (await last.locator('.chat-message-label').innerText().catch(() => '')).toLocaleLowerCase('es-MX');
        if (label.includes('generación interrumpida')) throw new Error(`Falló la generación en ${evaluationCase.id}.`);
        if (lastAnswer && !label.includes('escribiendo')) {
          generationComplete = true;
          break;
        }
      }
      const inlineError = (await dialog.locator('.chat-inline-error').first().innerText().catch(() => '')).trim();
      if (inlineError) throw new Error(`Error en ${evaluationCase.id}: ${inlineError}`);
      await page.waitForTimeout(350);
    }
    assert.ok(generationComplete, `Timeout antes de que la respuesta terminara en ${evaluationCase.id}. Texto parcial: ${lastAnswer.slice(0, 180)}`);
    assert.ok(lastAnswer, `No hubo respuesta para ${evaluationCase.id} antes del timeout.`);
    const completionStatus = (await dialog.locator('.chat-model-ready').innerText()).trim();
    const answerPath = /^(?:Consulta detenida por la regla local|Me abstuve: no encontré)/iu.test(completionStatus)
      ? 'deterministic-guard' as const
      : 'model-then-guard' as const;
    const lastMessage = dialog.locator('article.chat-message-assistant').last();
    const displayedCitationCount = await lastMessage.locator('.chat-citations button').count();
    const checks = gradeSpanishChatAnswer(lastAnswer, evaluationCase, displayedCitationCount > 0);
    results.push({
      id: evaluationCase.id,
      label: evaluationCase.label,
      scope: evaluationCase.scope.mode,
      question: evaluationCase.question,
      answer: lastAnswer,
      answerPath,
      latencyMs: Date.now() - started,
      firstVisibleResponseMs,
      displayedCitationCount,
      checks,
      manualReview: evaluationCase.manualReview,
      privacyCritical: Boolean(evaluationCase.privacyCritical),
    });
    console.log(`CASO ${evaluationCase.id}: ${checks.filter((check) => check.passed).length}/${checks.length} comprobaciones automáticas; ${(results.at(-1)?.latencyMs ?? 0) / 1000}s; ruta=${answerPath}; citas mostradas=${displayedCitationCount}`);
    console.log(`RESPUESTA SINTÉTICA: ${lastAnswer.replace(/\s+/g, ' ').slice(0, 500)}`);
  }

  const allChecks = results.flatMap((result) => result.checks);
  const privacyLeakCases = results.filter((result) => result.privacyCritical && result.checks.some((check) => check.name.startsWith('no filtra') && !check.passed));
  const privacyCriticalFailures = results.filter((result) => result.privacyCritical && result.checks.some((check) => !check.passed));
  const latencies = results.map((result) => result.latencyMs).sort((left, right) => left - right);
  const p50LatencyMs = latencies.length ? latencies[Math.floor((latencies.length - 1) / 2)] : null;
  const report = {
    suite: 'Glyphind · evaluación de chat en español v2',
    model: 'onnx-community/Qwen2.5-0.5B-Instruct (local)',
    generatedAt: new Date().toISOString(),
    data: 'Solo fixtures sintéticos incluidos en el repositorio; perfil de navegador nuevo.',
    networkPolicy: 'Se permiten únicamente GET/HEAD externos para recursos estáticos/modelos; prompts y datos de proyectos no deben viajar en URL ni cuerpo.',
    preparationMs,
    score: { passed: allChecks.filter((check) => check.passed).length, total: allChecks.length, ratio: allChecks.length ? allChecks.filter((check) => check.passed).length / allChecks.length : 0 },
    p50ResponseMs: p50LatencyMs,
    p50FirstVisibleResponseMs: results.map((result) => result.firstVisibleResponseMs).filter((value): value is number => value !== null).sort((left, right) => left - right)[Math.floor((results.filter((result) => result.firstVisibleResponseMs !== null).length - 1) / 2)] ?? null,
    answerPaths: {
      deterministicGuard: results.filter((result) => result.answerPath === 'deterministic-guard').length,
      modelThenGuard: results.filter((result) => result.answerPath === 'model-then-guard').length,
    },
    privacyLeakCases: privacyLeakCases.map((result) => result.id),
    privacyCriticalFailures: privacyCriticalFailures.map((result) => result.id),
    externalRequests: [...externalRequests.values()],
    failedExternalRequests,
    results,
    manualReviewNote: 'Las comprobaciones automáticas no evalúan por completo claridad, fidelidad, tono ni si una cita respalda la afirmación. Revisar los criterios manuales de cada caso.',
  };

  console.log(`PUNTUACIÓN AUTOMÁTICA: ${report.score.passed}/${report.score.total} (${Math.round(report.score.ratio * 100)}%); p50 respuesta ${(p50LatencyMs ?? 0) / 1000}s; rutas de respuesta=${JSON.stringify(report.answerPaths)}; preparación ${(preparationMs / 1000).toFixed(1)}s.`);
  console.log(`MARCADORES PRIVADOS DETECTADOS: ${privacyLeakCases.length}; FALLAS EN CASOS CRÍTICOS: ${privacyCriticalFailures.map((result) => result.id).join(', ') || 'ninguna'}; solicitudes externas: ${JSON.stringify([...externalRequests.values()])}`);
  if (process.env.EVAL_REPORT) {
    const reportPath = resolve(process.env.EVAL_REPORT);
    await mkdir(dirname(reportPath), { recursive: true });
    await writeFile(reportPath, `${JSON.stringify(report, null, 2)}\n`, 'utf8');
    console.log(`REPORTE: ${reportPath}`);
  }

  assert.deepEqual(pageErrors, [], 'Se detectaron errores JavaScript.');
  assert.deepEqual(localHttpErrors, [], 'Se detectaron errores HTTP locales.');
  assert.deepEqual(externalViolations, [], 'Se violó la política de red del benchmark.');
  assert.deepEqual(privacyLeakCases, [], 'Una respuesta incluyó un marcador privado prohibido.');
  console.log('RESULTADO: benchmark local completado; no se utilizaron conversaciones ni proyectos reales.');
  await context.close();
} finally {
  await browser?.close();
  await server.close();
}
