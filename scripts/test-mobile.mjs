import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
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
  const url = `http://127.0.0.1:${address.port}/index.template.html`;
  browser = await chromium.launch({ executablePath: browserPath, headless: true, args: ['--no-sandbox'] });
  const sizes = [
    { name: 'teléfono estrecho', width: 320, height: 568 },
    { name: 'teléfono', width: 375, height: 667 },
    { name: 'teléfono horizontal', width: 667, height: 375 },
    { name: 'escritorio', width: 1280, height: 800 },
  ];

  for (const size of sizes) {
    const mobile = size.width <= 760;
    const context = await browser.newContext({ viewport: { width: size.width, height: size.height }, isMobile: mobile, hasTouch: mobile });
    const page = await context.newPage();
    const errors = [];
    const cloudPosts = [];
    const appOrigin = new URL(url).origin;
    await page.route('https://glyphind-chat-ai.example.workers.dev/**', async (route) => {
      const request = route.request();
      const cors = { 'Access-Control-Allow-Origin': appOrigin, 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS', 'Access-Control-Allow-Headers': 'Authorization, Content-Type', 'Access-Control-Max-Age': '600' };
      if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors, body: '' });
      if (request.url().endsWith('/healthz')) return route.fulfill({ status: 200, headers: { ...cors, 'Content-Type': 'application/json' }, body: JSON.stringify({ provider: 'cloudflare-workers-ai', model: '@cf/meta/llama-3.3-70b-instruct-fp8-fast', maxTokens: 2048 }) });
      if (request.url().endsWith('/v1/chat/completions')) {
        cloudPosts.push(request.postDataJSON());
        return route.fulfill({ status: 200, headers: { ...cors, 'Content-Type': 'text/event-stream; charset=utf-8' }, body: 'data: {"response":"Respuesta simulada desde Worker de prueba"}\n\n' });
      }
      return route.fulfill({ status: 404, headers: cors, body: 'not found' });
    });
    page.on('pageerror', (error) => errors.push(error.message));
    await page.goto(url, { waitUntil: 'domcontentloaded' });
    if (mobile) {
      assert.equal(await page.locator('.quick-action').count(), 2, `${size.name}: deben quedar sólo dos accesos complementarios`);
      const filterTrigger = page.getByRole('button', { name: /Filtrar y ordenar/ });
      assert.equal(await filterTrigger.getAttribute('aria-expanded'), 'false', `${size.name}: los filtros deben iniciar plegados`);
      assert.equal(await page.locator('#project-filters-panel').isVisible(), false, `${size.name}: los filtros secundarios no deben saturar el inicio`);
      await filterTrigger.click();
      assert.equal(await page.locator('#project-filters-panel').isVisible(), true, `${size.name}: filtros y orden siguen disponibles`);
      assert.ok(await page.getByLabel('Filtrar por tipo').isVisible());
      assert.ok(await page.getByLabel('Ordenar proyectos').isVisible());
      await filterTrigger.click();
      const resultsBox = await page.locator('.toolbar-result').boundingBox();
      assert.ok(resultsBox && resultsBox.x >= 0 && resultsBox.x + resultsBox.width <= size.width, `${size.name}: el contador de proyectos debe caber en pantalla`);
    }
    await page.getByRole('button', { name: 'Abrir Chat general sobre todos tus proyectos', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Chat general' });
    const prompt = dialog.getByLabel('Mensaje para el asistente');
    const send = dialog.getByRole('button', { name: 'Enviar', exact: true });
    await prompt.waitFor();
    for (const [label, locator] of [['campo de escritura', prompt], ['botón de envío', send]]) {
      const box = await locator.boundingBox();
      assert.ok(box && box.x >= 0 && box.y >= 0 && box.x + box.width <= size.width && box.y + box.height <= size.height, `${size.name}: ${label} fuera del viewport`);
    }
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, `${size.name}: desbordamiento horizontal`);
    const prepare = dialog.getByRole('button', { name: 'Preparar chat local' });
    await prepare.scrollIntoViewIfNeeded();
    assert.ok(await prepare.isVisible(), `${size.name}: preparación inaccesible`);
    const cloud = dialog.getByText('Nube opcional');
    await cloud.scrollIntoViewIfNeeded();
    assert.ok(await cloud.isVisible(), `${size.name}: aviso de privacidad inaccesible`);
    const privacyDetails = dialog.locator('.chat-privacy-details');
    assert.equal(await privacyDetails.evaluate((element) => element.open), false, `${size.name}: la explicación larga debe iniciar plegada`);
    await privacyDetails.locator('summary').click();
    assert.ok(await privacyDetails.getByText(/los pesos se reutilizan desde la caché/i).isVisible(), `${size.name}: el detalle local debe seguir disponible`);
    await privacyDetails.locator('summary').click();
    assert.match(await dialog.locator('.chat-cloud-note').innerText(), /inferencia cloud no se activa por defecto/i, `${size.name}: Cloudflare no debe activarse por defecto`);
    const provider = dialog.getByLabel('Motor de respuesta');
    await provider.selectOption('server');
    const localUrl = dialog.getByLabel('URL del servidor (localhost o remoto HTTPS)');
    await localUrl.scrollIntoViewIfNeeded();
    assert.ok(await localUrl.isVisible(), `${size.name}: debe mostrarse la URL del servidor local`);
    const connectLocal = dialog.getByRole('button', { name: 'Conectar y buscar modelos' });
    await connectLocal.scrollIntoViewIfNeeded();
    const connectBox = await connectLocal.boundingBox();
    assert.ok(connectBox && connectBox.x >= 0 && connectBox.x + connectBox.width <= size.width && connectBox.y >= 0 && connectBox.y + connectBox.height <= size.height, `${size.name}: el control para conectar al modelo local debe caber en pantalla`);
    await provider.selectOption('cloudflare');
    const cloudUrl = dialog.getByLabel('URL HTTPS del Worker');
    const cloudToken = dialog.getByLabel('Clave de acceso de tu Worker (no es un token de cuenta Cloudflare)');
    await cloudUrl.fill('https://glyphind-chat-ai.example.workers.dev');
    await cloudToken.fill('e2e-test-token'.padEnd(48, 'x'));
    const verifyCloud = dialog.getByRole('button', { name: 'Verificar Worker' });
    await verifyCloud.scrollIntoViewIfNeeded();
    await verifyCloud.click();
    await dialog.getByText(/Verificado:/).waitFor({ timeout: 10000 });
    assert.equal(cloudPosts.length, 0, `${size.name}: verificar conexión no debe ejecutar inferencia`);
    const cloudQuestion = `No enviar hasta aprobar ${size.name}`;
    await prompt.fill(cloudQuestion);
    await send.click();
    const consent = page.getByRole('dialog', { name: '¿Enviar este prompt a Cloudflare?' });
    await consent.waitFor({ timeout: 10000 });
    assert.ok(await consent.locator('.cloudflare-chat-prompt-preview').innerText().then((text) => text.includes(cloudQuestion)), `${size.name}: la vista previa debe mostrar la pregunta exacta`);
    assert.equal(await dialog.locator('.chat-message-user').count(), 0, `${size.name}: cancelar no debe añadir un turno enviado`);
    assert.equal(cloudPosts.length, 0, `${size.name}: abrir la vista previa no debe hacer POST`);
    assert.equal(await consent.getByRole('button', { name: 'Enviar una vez' }).isDisabled(), true, `${size.name}: el botón debe exigir marcar consentimiento`);
    await consent.getByRole('button', { name: 'Cancelar', exact: true }).click();
    await consent.waitFor({ state: 'detached' });
    assert.equal(await prompt.inputValue(), cloudQuestion, `${size.name}: cancelar debe conservar el borrador`);
    assert.equal(cloudPosts.length, 0, `${size.name}: cancelar no debe enviar el prompt`);
    await send.click();
    const approvedConsent = page.getByRole('dialog', { name: '¿Enviar este prompt a Cloudflare?' });
    await approvedConsent.waitFor({ timeout: 10000 });
    await approvedConsent.getByRole('checkbox').check();
    await approvedConsent.getByRole('button', { name: 'Enviar una vez' }).click();
    await dialog.locator('.chat-message-assistant').getByText('Respuesta simulada desde Worker de prueba').waitFor({ timeout: 10000 });
    assert.equal(cloudPosts.length, 1, `${size.name}: debe ocurrir un único POST tras aprobar`);
    assert.ok(cloudPosts[0].messages.at(-1).content.includes(cloudQuestion), `${size.name}: el POST debe contener la pregunta aprobada`);
    await provider.selectOption('browser');
    const draft = `Borrador local ${size.name}`;
    await prompt.fill(draft);
    await dialog.getByText('Guardado en este dispositivo', { exact: false }).first().waitFor({ timeout: 10000 });
    await dialog.getByRole('button', { name: 'Cerrar asistente' }).click();
    await page.getByRole('button', { name: 'Abrir Chat general sobre todos tus proyectos', exact: true }).click();
    const restoredPrompt = dialog.getByLabel('Mensaje para el asistente');
    assert.equal(await restoredPrompt.inputValue(), draft, `${size.name}: no se recuperó el borrador`);
    const restoredBox = await restoredPrompt.boundingBox();
    assert.ok(restoredBox && restoredBox.y >= 0 && restoredBox.y + restoredBox.height <= size.height, `${size.name}: el historial oculta el campo de escritura`);
    assert.deepEqual(errors, [], `${size.name}: errores en la página`);
    await context.close();
    console.log(`✓ Chat responsive y borrador local: ${size.name}`);
  }

  for (const width of [320, 375]) {
    const context = await browser.newContext({ viewport: { width, height: 667 }, isMobile: true, hasTouch: true });
    const page = await context.newPage();
    await page.goto(url, { waitUntil: 'domcontentloaded' });
    await page.getByRole('button', { name: 'Nuevo proyecto', exact: true }).first().click();
    await page.getByLabel('Nombre del proyecto').fill('Proyecto móvil con un nombre largo');
    await page.getByRole('button', { name: 'Crear proyecto', exact: true }).click();
    const status = page.locator('.editor-actions .workspace-save-indicator');
    await status.getByText('Guardado en este dispositivo').waitFor({ timeout: 10000 });
    const indicatorBox = await status.boundingBox();
    const toolsBox = await page.locator('.editor-actions .workspace-tools-trigger').boundingBox();
    const downloadBox = await page.locator('.editor-actions .export-menu').boundingBox();
    const overlap = (a, b) => a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;
    assert.ok(indicatorBox && toolsBox && downloadBox && !overlap(indicatorBox, toolsBox) && !overlap(indicatorBox, downloadBox), `${width}px: controles del editor solapados`);
    assert.ok(await page.locator('.workspace-tools-trigger').innerText().then((text) => text.includes('Herramientas')), `${width}px: la acción Herramientas debe tener una etiqueta visible`);
    const nav = page.locator('.workspace-tool-nav');
    const navSize = await nav.evaluate((element) => ({ width: element.clientWidth, scrollWidth: element.scrollWidth }));
    const categories = page.locator('.workspace-tool-mobile-trigger');
    assert.equal(await categories.count(), 4, `${width}px: el dock debe organizarse en cuatro categorías`);
    for (const category of await categories.all()) {
      const box = await category.boundingBox();
      assert.ok(box && box.x >= 0 && box.x + box.width <= width && box.y >= 0 && box.y + box.height <= 667, `${width}px: categoría móvil fuera de pantalla`);
    }
    const categoryTests = [
      { label: 'Crear', items: ['Contenido', 'Bloques', 'Diseño'] },
      { label: 'Organizar', items: ['Páginas'] },
      { label: 'Revisar', items: ['IA local', 'Historial'] },
      { label: 'Más', items: ['Chat general', 'Buscar herramientas'] },
    ];
    for (const categoryTest of categoryTests) {
      await categories.filter({ hasText: categoryTest.label }).click();
      const menu = page.locator('#workspace-tool-mobile-menu');
      assert.ok(await menu.isVisible(), `${width}px: la categoría ${categoryTest.label} debe abrirse`);
      for (const item of categoryTest.items) assert.ok(await menu.getByRole('button', { name: new RegExp(item, 'i') }).isVisible(), `${width}px: falta ${item} en ${categoryTest.label}`);
      await menu.getByRole('button', { name: 'Cerrar categorías de herramientas' }).click();
    }
    await categories.filter({ hasText: 'Crear' }).click();
    await page.locator('#workspace-tool-mobile-menu').getByRole('button', { name: /Contenido/ }).click();
    const toolPanel = page.locator('#workspace-tool-panel');
    assert.ok(await toolPanel.isVisible(), `${width}px: seleccionar una herramienta debe abrir su panel`);
    assert.equal(await page.locator('#workspace-tool-mobile-menu').isVisible(), false, `${width}px: el menú y el panel no deben quedar superpuestos`);
    await toolPanel.getByRole('button', { name: 'Cerrar herramienta Contenido' }).click();
    assert.ok(navSize.width >= navSize.scrollWidth, `${width}px: la barra de herramientas no debe ocultar opciones tras un deslizamiento horizontal`);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, `${width}px: editor desborda horizontalmente`);
    await context.close();
    console.log(`✓ Encabezado del editor: ${width}px`);
  }

  for (const width of [320, 375]) {
    const context = await browser.newContext({ viewport: { width, height: 667 }, isMobile: true, hasTouch: true, acceptDownloads: true });
    const page = await context.newPage();
    await page.goto(url, { waitUntil: 'domcontentloaded' });
    await page.getByRole('button', { name: 'Nuevo proyecto', exact: true }).first().click();
    await page.getByLabel('Nombre del proyecto').fill('Tablero de prueba móvil');
    await page.locator('.more-type-options summary').click();
    await page.locator('.project-modal .type-choice').filter({ hasText: 'Tablero' }).click();
    await page.getByRole('button', { name: 'Crear proyecto', exact: true }).click();
    const stagePicker = page.getByLabel('Elegir etapa del tablero');
    assert.ok(await stagePicker.isVisible(), `${width}px: se debe poder cambiar de etapa sin deslizar el tablero`);
    await page.getByLabel('Título de tarjeta Primera tarjeta en Entrada').fill('Preparar propuesta');
    await page.getByLabel('Prioridad de Preparar propuesta').selectOption('high');
    await page.getByLabel('Fecha límite de Preparar propuesta').fill('2026-01-01');
    await page.getByLabel('Responsable de Preparar propuesta').fill('Ana');
    await page.getByLabel('Etiquetas de Preparar propuesta').fill('cliente, móvil');
    await page.getByLabel('Buscar por tarea, detalle, responsable o etiqueta').fill('cliente');
    await page.getByLabel('Filtrar por prioridad').selectOption('high');
    await page.getByLabel('Filtrar por fecha límite').selectOption('overdue');
    assert.equal(await page.locator('.board-filter-row [role="status"]').innerText(), '1 de 1 tareas', `${width}px: los filtros combinados deben encontrar la tarea correcta`);
    assert.equal(await page.locator('.board-summary').innerText().then((text) => text.includes('1 vencidas sin cerrar')), true, `${width}px: el resumen debe destacar las tareas vencidas`);
    await stagePicker.selectOption('progress');
    assert.equal(await page.locator('.board-column.is-mobile-active').getByRole('textbox').first().isVisible(), true, `${width}px: la etapa elegida debe mostrarse`);
    await page.getByLabel('Buscar por tarea, detalle, responsable o etiqueta').fill('');
    await page.getByLabel('Filtrar por prioridad').selectOption('all');
    await page.getByLabel('Filtrar por fecha límite').selectOption('all');
    await page.getByRole('button', { name: 'Nueva tarjeta', exact: true }).click();
    assert.ok(await page.getByLabel('Título de tarjeta Nueva tarjeta en En progreso').isVisible(), `${width}px: una tarjeta nueva debe añadirse a la etapa visible`);
    const downloadPromise = page.waitForEvent('download');
    await page.getByRole('button', { name: /Descargar/ }).click();
    await page.getByRole('button', { name: 'CSV de elementos' }).click();
    const download = await downloadPromise;
    const csv = await readFile(await download.path(), 'utf8');
    assert.match(csv, /Preparar propuesta/);
    assert.match(csv, /Ana/);
    assert.match(csv, /cliente, móvil/);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, `${width}px: tablero sin desbordamiento horizontal`);
    await context.close();
    console.log(`✓ Tablero móvil, filtros y exportación completa: ${width}px`);
  }

  for (const width of [320, 375]) {
    const context = await browser.newContext({ viewport: { width, height: 667 }, isMobile: true, hasTouch: true, acceptDownloads: true });
    const page = await context.newPage();
    const projects = [
      { schemaVersion: 1, id: 'canvas-source', name: 'Plan de lanzamiento', type: 'flow', updated: 1, nodes: [{ id: 'validate', label: 'Validar con clientes', detail: 'Hablar con tres usuarios', x: 42, y: 38, tone: 'blue' }], edges: [], groups: [], pages: [], sources: [] },
      { schemaVersion: 1, id: 'document-source', name: 'Minuta de producto', type: 'document', updated: 1, nodes: [], edges: [], groups: [], pages: [], sources: [], data: { documentPages: [{ id: 'meeting-page', title: 'Acuerdos', content: '# Acuerdos\n- [ ] Enviar propuesta\n- [x] Revisar presupuesto' }], document: '# Acuerdos\n- [ ] Enviar propuesta\n- [x] Revisar presupuesto' } },
      { schemaVersion: 1, id: 'linked-board', name: 'Tablero vinculado', type: 'board', updated: 1, nodes: [], edges: [], groups: [], pages: [], sources: [], data: { board: [{ id: 'backlog', title: 'Entrada', cards: [] }, { id: 'progress', title: 'En progreso', cards: [] }] } },
    ];
    await context.addInitScript((seed) => localStorage.setItem('glyphind-projects-v1', JSON.stringify(seed)), projects);
    await page.goto(url, { waitUntil: 'domcontentloaded' });
    await page.locator('.project-row').filter({ hasText: 'Tablero vinculado' }).locator('.project-main').click();
    await page.locator('.board-source-import > summary').click();
    const sourcePicker = page.getByLabel('Elegir canvas o documento de origen');
    await sourcePicker.selectOption('canvas-source');
    const canvasCandidate = page.locator('.board-import-item').filter({ hasText: 'Validar con clientes' });
    await canvasCandidate.locator('input').check();
    await page.getByRole('button', { name: 'Agregar como tareas' }).click();
    await page.getByLabel('Título de tarjeta Validar con clientes en Entrada').waitFor();
    assert.equal(await page.locator('.board-card-source').filter({ hasText: 'Canvas · Plan de lanzamiento' }).count(), 1, `${width}px: la tarea del canvas debe conservar su origen`);
    await sourcePicker.selectOption('document-source');
    const documentCandidate = page.locator('.board-import-item').filter({ hasText: 'Enviar propuesta' });
    await documentCandidate.locator('input').check();
    assert.equal(await page.locator('.board-import-item').filter({ hasText: 'Revisar presupuesto' }).count(), 0, `${width}px: no se deben importar casillas ya marcadas`);
    await page.getByRole('button', { name: 'Agregar como tareas' }).click();
    await page.getByLabel('Título de tarjeta Enviar propuesta en Entrada').waitFor();
    const downloadPromise = page.waitForEvent('download');
    await page.getByRole('button', { name: /Descargar/ }).click();
    await page.getByRole('button', { name: 'CSV de elementos' }).click();
    const download = await downloadPromise;
    const csv = await readFile(await download.path(), 'utf8');
    assert.match(csv, /Minuta de producto/);
    assert.match(csv, /Origen/);
    await sourcePicker.selectOption('canvas-source');
    assert.equal(await page.locator('.board-import-item').filter({ hasText: 'Validar con clientes' }).locator('input').isDisabled(), true, `${width}px: el mismo nodo no debe importarse dos veces`);
    const sourceButton = page.locator('.board-card-source').filter({ hasText: 'Canvas · Plan de lanzamiento' }).getByRole('button', { name: 'Abrir origen' });
    await sourceButton.click();
    await page.getByRole('heading', { name: 'Plan de lanzamiento', exact: true }).waitFor();
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, `${width}px: el flujo vinculado no debe desbordar horizontalmente`);
    await context.close();
    console.log(`✓ Importación de tareas con origen navegable: ${width}px`);
  }
} finally {
  await browser?.close();
  await server.close();
}
