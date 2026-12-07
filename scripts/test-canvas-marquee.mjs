import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { createServer } from 'vite';
import { chromium } from 'playwright-core';

const browserPath = process.env.CHROME_PATH || ['/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/google-chrome'].find(existsSync);
if (!browserPath) throw new Error('Instala Chromium o Chrome y define CHROME_PATH con la ruta del ejecutable.');

const seed = [{
  schemaVersion: 1,
  id: 'marquee-test',
  name: 'Prueba de selección por área',
  type: 'flow',
  updated: 1,
  nodes: [
    { id: 'node-a', label: 'Nodo A', detail: 'Primer elemento', x: 24, y: 26, tone: 'blue' },
    { id: 'node-b', label: 'Nodo B', detail: 'Segundo elemento', x: 52, y: 30, tone: 'green' },
    { id: 'node-c', label: 'Nodo C', detail: 'Fuera del área inicial', x: 84, y: 42, tone: 'gold' },
  ],
  edges: [],
  groups: [],
  pages: [],
  sources: [],
}];

const server = await createServer({ server: { host: '127.0.0.1', port: 0 }, clearScreen: false });
let browser;
try {
  await server.listen();
  const address = server.httpServer.address();
  browser = await chromium.launch({ executablePath: browserPath, headless: true, args: ['--no-sandbox'] });
  for (const viewport of [{ width: 320, height: 667 }, { width: 1280, height: 800 }]) {
    const context = await browser.newContext({ viewport, isMobile: viewport.width <= 760, hasTouch: viewport.width <= 760 });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await context.addInitScript((projects) => localStorage.setItem('glyphind-projects-v1', JSON.stringify(projects)), seed);
    await page.goto(`http://127.0.0.1:${address.port}/index.template.html`, { waitUntil: 'domcontentloaded' });
    await page.locator('.project-row').filter({ hasText: 'Prueba de selección por área' }).locator('.project-main').click();
    const canvas = page.locator('.diagram-canvas');
    await canvas.waitFor();
    await canvas.evaluate((element) => element.scrollIntoView({ block: 'center', inline: 'center' }));
    await page.evaluate(() => window.scrollBy(0, 300));
    const toggle = page.getByRole('button', { name: 'Seleccionar área' });
    await toggle.click();
    assert.equal(await page.getByRole('button', { name: 'Terminar selección' }).getAttribute('aria-pressed'), 'true');
    const layerBox = await page.locator('.canvas-zoom-layer').boundingBox();
    assert.ok(layerBox && layerBox.width > 0 && layerBox.height > 0);
    const drag = async (from, to) => {
      const currentBox = await page.locator('.canvas-zoom-layer').boundingBox();
      assert.ok(currentBox && currentBox.width > 0 && currentBox.height > 0);
      await page.mouse.move(currentBox.x + currentBox.width * from.x, currentBox.y + currentBox.height * from.y);
      await page.mouse.down();
      await page.mouse.move(currentBox.x + currentBox.width * to.x, currentBox.y + currentBox.height * to.y, { steps: 6 });
      const marqueeCount = await page.locator('.canvas-selection-marquee').count();
      await page.mouse.up();
      return marqueeCount;
    };
    await drag({ x: .05, y: .05 }, { x: .63, y: .35 });
    const selected = page.locator('.diagram-node.is-selected');
    await page.waitForFunction(() => document.querySelectorAll('.diagram-node.is-selected').length === 2);
    assert.deepEqual(await selected.evaluateAll((nodes) => nodes.map((node) => node.dataset.nodeId)), ['node-a', 'node-b']);
    await canvas.evaluate((element) => { element.scrollLeft = element.scrollWidth; });
    await canvas.evaluate((element) => element.scrollIntoView({ block: 'center', inline: 'center' }));
    await page.evaluate(() => window.scrollBy(0, 300));
    assert.equal(await page.getByRole('button', { name: 'Terminar selección' }).getAttribute('aria-pressed'), 'true');
    await page.keyboard.down('Shift');
    const secondMarquee = await drag({ x: .68, y: .48 }, { x: .96, y: .36 });
    await page.keyboard.up('Shift');
    await page.waitForTimeout(100);
    const afterShift = await selected.evaluateAll((nodes) => nodes.map((node) => node.dataset.nodeId));
    assert.equal(secondMarquee, 1, `${viewport.width}px: debe aparecer el rectángulo de selección durante el gesto`);
    assert.deepEqual(afterShift, ['node-a', 'node-b', 'node-c'], `La selección con Shift quedó así: ${afterShift.join(', ') || '(vacía)'}`);
    await page.keyboard.press('Escape');
    assert.equal(await page.getByRole('button', { name: 'Seleccionar área' }).getAttribute('aria-pressed'), 'false');
    assert.deepEqual(errors, []);
    await context.close();
    console.log(`✓ Selección por área, Shift y Escape: ${viewport.width}px`);
  }
} finally {
  await browser?.close();
  await server.close();
}
