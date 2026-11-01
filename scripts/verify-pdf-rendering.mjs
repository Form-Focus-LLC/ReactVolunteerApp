import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, firefox } from '@playwright/test';
import { build } from 'vite';
import AxeBuilder from '@axe-core/playwright';

// Exercise the real component, worker, runtime assets, and Hosting CSP with
// local fixtures. No PDFs or test harness are included in the deployed site.
const repo = fileURLToPath(new URL('../', import.meta.url));
const uploadPreview = process.argv.includes('--upload-preview');
const fixtures = process.argv.slice(2).filter(arg => arg !== '--upload-preview').map(file => path.resolve(file));
assert.ok(fixtures.length, 'Pass one or more PDF fixture paths.');
const output = await mkdtemp(path.join(tmpdir(), 'pdf-render-regression-'));
await build({
  root: path.join(repo, 'app'),
  configFile: path.join(repo, 'app/vite.config.ts'),
  logLevel: 'warn',
  build: {
    outDir: path.join(output, 'dist'),
    rolldownOptions: { input: path.join(repo, 'app/tests/pdf-rendering/index.html') },
  },
});
const firebaseConfig = JSON.parse(await readFile(path.join(repo, 'firebase.json'), 'utf8'));
const csp = firebaseConfig.hosting.headers.find(rule => rule.source === '**'
  && rule.headers.some(header => header.key === 'Content-Security-Policy'))
  .headers.find(header => header.key === 'Content-Security-Policy').value;
const mime = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm' };
const server = createServer(async (req, res) => {
  const requested = new URL(req.url, 'http://localhost').pathname;
  const file = path.resolve(output, 'dist', `.${requested}`);
  if (!file.startsWith(`${path.join(output, 'dist')}${path.sep}`)) {
    res.writeHead(403).end();
    return;
  }
  try {
    res.setHeader('Content-Security-Policy', csp);
    res.setHeader('Content-Type', mime[path.extname(file)] || 'application/octet-stream');
    res.end(await readFile(file));
  } catch {
    res.writeHead(404).end();
  }
});
await new Promise((resolve, reject) => {
  server.once('error', reject);
  server.listen(0, '127.0.0.1', resolve);
});
const origin = `http://127.0.0.1:${server.address().port}`;
let browser;
try {
  const browserName = process.env.PDF_TEST_BROWSER || 'chromium';
  assert.ok(['chromium', 'firefox'].includes(browserName), 'Unknown PDF test browser');
  const deviceScaleFactor = Number(process.env.PDF_TEST_DPR || 1);
  browser = await (browserName === 'firefox' ? firefox : chromium).launch();
  console.log(`PDF renderer: ${browserName}, device scale ${deviceScaleFactor}`);
  for (const [index, fixture] of fixtures.entries()) {
    const context = await browser.newContext({ viewport: { width: 800, height: 1100 }, deviceScaleFactor });
    const page = await context.newPage();
    const errors = [];
    const assets = new Set();
    page.on('pageerror', error => errors.push(error.message));
    page.on('console', message => {
      if (/Unable to decode|Cannot load|Ensure that|Dependent image|Refused to|violates.*policy|Could not render/i.test(message.text())) {
        errors.push(message.text());
      }
    });
    page.on('response', response => {
      if (response.url().includes('/pdfjs/')) {
        assets.add(new URL(response.url()).pathname);
        if (!response.ok()) errors.push(`Asset ${response.status()}: ${response.url()}`);
      }
    });
    const externalRequests = [];
    await page.route('**/*', route => {
      if (route.request().url().startsWith(origin)) return route.continue();
      externalRequests.push(new URL(route.request().url()).origin);
      return route.abort();
    });
    await page.goto(`${origin}/tests/pdf-rendering/index.html${uploadPreview ? '?upload-preview' : ''}`);
    await page.getByLabel('PDF fixture').setInputFiles(fixture);
    if (uploadPreview) {
      const thumb = page.getByRole('img', { name: `First page of ${path.basename(fixture)}`, exact: true });
      await thumb.waitFor();
      await page.waitForFunction(() => document.querySelector('section img')?.naturalWidth > 0);
      const thumbnailUrl = await thumb.getAttribute('src');
      assert.ok(thumbnailUrl.startsWith('blob:'));
      await page.screenshot({ path: path.join(output, `upload-${index + 1}-thumbnail.png`), fullPage: true });
      const opener = page.getByRole('button', { name: `Expand PDF preview for ${path.basename(fixture)}`, exact: true });
      await opener.focus();
      await page.keyboard.press('Enter');
      const dialog = page.getByRole('dialog');
      await dialog.waitFor();
      const ready = () => page.waitForFunction(() => document.querySelector('[role="document"]')?.getAttribute('aria-busy') === 'false');
      await ready();
      assert.equal(await page.getByRole('alert').count(), 0);
      await page.getByRole('button', { name: 'Next PDF page' }).click();
      await ready();
      assert.ok(await page.getByRole('img', { name: `Page 2 of ${path.basename(fixture)}`, exact: true }).isVisible());
      await page.screenshot({ path: path.join(output, `upload-${index + 1}-expanded.png`), fullPage: true });
      await page.setViewportSize({ width: 320, height: 720 });
      await page.waitForTimeout(200);
      await ready();
      await page.getByRole('button', { name: 'Read page text' }).click();
      assert.ok((await page.getByRole('region', { name: 'Text of page 2', exact: true }).innerText()).length);
      assert.ok(await dialog.evaluate(node => node.scrollWidth <= window.innerWidth + 1), 'Expanded preview overflows mobile viewport');
      await page.screenshot({ path: path.join(output, `upload-${index + 1}-mobile.png`), fullPage: true });
      const a11y = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22a', 'wcag22aa']).analyze();
      assert.deepEqual(a11y.violations.map(v => ({ id: v.id, targets: v.nodes.map(n => n.target) })), [], 'Upload preview accessibility violations');
      for (let tab = 0; tab < 8; tab++) {
        await page.keyboard.press('Tab');
        assert.ok(await dialog.evaluate(node => node.contains(document.activeElement)), 'Focus escaped modal');
      }
      await page.keyboard.press('Escape');
      assert.equal(await dialog.count(), 0);
      assert.ok(await opener.evaluate(node => node === document.activeElement));
      assert.ok(await page.getByText('Submissions: 0', { exact: true }).isVisible());
      await page.getByRole('button', { name: 'Clear selection' }).click();
      assert.equal(await page.getByRole('region', { name: 'Selected PDF preview' }).count(), 0);
      assert.deepEqual(errors, [], 'Upload preview rendering errors');
      assert.deepEqual(externalRequests, [], 'Local preview must not contact any external service');
      console.log(`${path.basename(fixture)}: thumbnail, keyboard expand/close, page navigation, mobile text, focus restoration, accessibility, clear, and zero external requests passed.`);
      await context.close();
      continue;
    }
    const document = page.getByRole('document');
    const hashes = new Map();
    let renderedPages = 0;
    const verifyPage = async () => {
      await page.waitForFunction(() => document.querySelector('[role="document"]')?.getAttribute('aria-busy') === 'false');
      assert.equal(await page.getByRole('alert').count(), 0, 'PDF render reported an error');
      const canvas = document.getByRole('img');
      const softwareCanvas = await canvas.evaluate(node => node.getContext('2d').getContextAttributes().willReadFrequently);
      assert.equal(softwareCanvas, true, 'PDF canvas must retain the PDF.js software-rendering preference');
      const label = `${page.viewportSize().width}px-${await canvas.getAttribute('aria-label')}`;
      const pixels = await canvas.evaluate(node => node.toDataURL());
      if (hashes.has(label)) assert.ok(pixels === hashes.get(label), `${label} changed on revisit`);
      else {
        hashes.set(label, pixels);
        await writeFile(path.join(output, `fixture-${index + 1}-page-${hashes.size}.png`),
          Buffer.from(pixels.split(',')[1], 'base64'));
      }
      renderedPages++;
    };
    for (const width of [320, 390, 800, 1440, 1920, 800, 1920]) {
      await page.setViewportSize({ width, height: 1100 });
      // Allow ResizeObserver and React to commit before waiting for rendering.
      await page.waitForTimeout(200);
      await verifyPage();
      for (let cycle = 0; cycle < 2; cycle++) {
        while (await page.getByRole('button', { name: 'Next PDF page' }).isEnabled()) {
          await page.getByRole('button', { name: 'Next PDF page' }).click();
          await verifyPage();
        }
        while (await page.getByRole('button', { name: 'Previous PDF page' }).isEnabled()) {
          await page.getByRole('button', { name: 'Previous PDF page' }).click();
          await verifyPage();
        }
      }
    }
    // Text mode must remain selectable/readable without a download, including
    // on phone screens. This is not a semantic PDF accessibility certification.
    await page.setViewportSize({ width: 320, height: 720 });
    await page.getByRole('button', { name: 'Read page text' }).click();
    await page.getByRole('region', { name: 'Text of page 1', exact: true }).waitFor();
    assert.ok(await page.getByRole('region', { name: 'Text of page 1', exact: true }).innerText(), 'Missing PDF text view');
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'PDF text view overflows the viewport');
    await page.screenshot({ path: path.join(output, `fixture-${index + 1}-mobile-text.png`), fullPage: true });
    await page.getByRole('button', { name: 'Show PDF image' }).click();
    await verifyPage();
    assert.deepEqual(errors, [], 'PDF runtime errors');
    console.log(`${path.basename(fixture)}: ${hashes.size} page/size combinations, ${renderedPages} renders, identical pixels on revisits; ${assets.size} runtime assets loaded.`);
    console.log([...assets].join('\n'));
    await context.close();
  }
  console.log(`PDF screenshots: ${output}`);
} finally {
  await browser?.close();
  await new Promise(resolve => server.close(resolve));
}
