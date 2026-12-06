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
    page.on('pageerror', (error) => errors.push(error.message));
    await page.goto(url, { waitUntil: 'domcontentloaded' });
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
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, `${width}px: editor desborda horizontalmente`);
    await context.close();
    console.log(`✓ Encabezado del editor: ${width}px`);
  }
} finally {
  await browser?.close();
  await server.close();
}
