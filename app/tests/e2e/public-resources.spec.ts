import { test, expect, type Page } from '@playwright/test';

const restorationAsset = /\/assets\/restoration-plan-[^/]+\.pdf(?:\?.*)?$/;
const restorationPath = '/resources/founding-documents/restoration-plan';
const agreementPath = '/resources/founding-documents/adopt-a-creek-agreement';
let documentBackendRequests: string[];
let pageErrors: string[];

test.beforeEach(({ page, context }) => {
  documentBackendRequests = [];
  pageErrors = [];
  context.on('request', request => {
    if (/firebasestorage\.googleapis\.com|\/(listPublicDocuments|getDocumentContent)(?:\?|$)/.test(request.url())) {
      documentBackendRequests.push(request.url());
    }
  });
  const trackErrors = (target: Page) => target.on('pageerror', error => pageErrors.push(error.message));
  trackErrors(page);
  context.on('page', trackErrors);
});

test.afterEach(() => {
  expect(documentBackendRequests).toEqual([]);
  expect(pageErrors).toEqual([]);
});

async function readyPdf(page: Page, title = 'Restoration Plan', pageNumber = 1) {
  const preview = page.getByRole('document', { name: `${title} PDF preview` });
  await expect(preview).toHaveAttribute('aria-busy', 'false');
  await expect(preview.getByRole('img', { name: `Page ${pageNumber} of ${title}`, exact: true })).toBeVisible();
  await expect(page.locator('iframe, embed, object, a[download]')).toHaveCount(0);
  await expect(page.getByRole('button', { name: /download|print|read page text|show pdf image/i })).toHaveCount(0);
  return preview;
}

for (const failure of ['HTTP 503', 'HTML fallback', 'network failure']) {
  test(`static PDF recovers from ${failure} without a document backend`, async ({ page }) => {
    let attempts = 0;
    await page.route(restorationAsset, async route => {
      if (++attempts > 1) return route.continue();
      if (failure === 'network failure') return route.abort('failed');
      return route.fulfill({
        status: failure === 'HTTP 503' ? 503 : 200,
        contentType: 'text/html',
        body: '<html><body>Temporarily unavailable</body></html>',
      });
    });
    await page.goto(restorationPath);
    await expect(page.getByRole('alert')).toHaveText('Could not load this document.');
    await expect(page.getByRole('document', { name: /PDF preview$/ })).toHaveCount(0);
    await page.getByRole('button', { name: 'Try again' }).click();
    await readyPdf(page);
    expect(attempts).toBe(2);
    await page.getByRole('button', { name: 'Next PDF page' }).click();
    await readyPdf(page, 'Restoration Plan', 2);
    await page.getByRole('link', { name: 'Back to Resources' }).click();
    await expect(page.getByRole('region', { name: 'Founding documents' })).toBeVisible();
  });
}

test('corrupt PDF shows a rendering error and leaves other documents usable', async ({ page }) => {
  await page.route(restorationAsset, route => route.fulfill({
    contentType: 'application/pdf', body: '%PDF-1.7\nThis is not a valid PDF.',
  }));
  await page.goto(restorationPath);
  await expect(page.getByRole('alert')).toHaveText('Could not render this PDF.');
  await expect(page.getByRole('document', { name: 'Restoration Plan PDF preview' })).toHaveAttribute('aria-busy', 'false');
  await page.getByRole('link', { name: 'Back to Resources' }).click();
  await page.getByRole('link', { name: /Adopt A Creek Agreement/ }).click();
  await readyPdf(page, 'Adopt A Creek Agreement');
});

test('leaving a pending PDF aborts it without a late error on the next document', async ({ page }) => {
  let release!: () => void;
  let intercepted!: () => void;
  const pending = new Promise<void>(resolve => { release = resolve; });
  const started = new Promise<void>(resolve => { intercepted = resolve; });
  let handled!: () => void;
  const completed = new Promise<void>(resolve => { handled = resolve; });
  await page.route(restorationAsset, async route => {
    intercepted();
    await pending;
    // The route may already be canceled by AbortController when fulfilled.
    await route.fulfill({ status: 503, body: 'Unavailable' }).catch(() => {});
    handled();
  });
  await page.goto(restorationPath);
  try {
    await started;
    await expect(page.getByRole('status', { name: '' }).filter({ hasText: 'Loading document' })).toBeVisible();
    const canceled = page.waitForEvent('requestfailed', request => restorationAsset.test(request.url()));
    await page.getByRole('link', { name: 'Back to Resources' }).click();
    await canceled;
    release();
    await completed;
    await page.getByRole('link', { name: /Adopt A Creek Agreement/ }).click();
    await readyPdf(page, 'Adopt A Creek Agreement');
    await expect(page.getByRole('alert')).toHaveCount(0);
  } finally { release(); }
});

for (const path of [
  '/documents?from=old', '/documents/doc-1?from=bookmark', '/documentDetail',
  '/resources/founding-documents/missing', '/resources/founding-documents/%2Fprivate',
]) {
  test(`cold document link ${path} falls back without fetching arbitrary files`, async ({ page }) => {
    const assets: string[] = [];
    page.on('request', request => { if (/\/assets\/[^/]+\.pdf/.test(request.url())) assets.push(request.url()); });
    await page.goto(path);
    if (!path.startsWith('/resources/')) await expect(page).toHaveURL(/\/resources$/);
    await expect(page.getByRole('heading', { name: 'Resources', exact: true })).toBeVisible();
    await expect(page.getByRole('region', { name: 'Founding documents' })).toBeVisible();
    await expect(page.getByRole('document', { name: /PDF preview$/ })).toHaveCount(0);
    expect(assets).toEqual([]);
    await page.getByRole('link', { name: /Restoration Plan/ }).click();
    await readyPdf(page);
  });
}

test('both founding document hrefs open working preview pages in new tabs', async ({ page, context }) => {
  await page.goto('/resources');
  for (const [title, path] of [['Restoration Plan', restorationPath], ['Adopt A Creek Agreement', agreementPath]]) {
    const link = page.getByRole('region', { name: 'Founding documents' }).getByRole('link', { name: new RegExp(title) });
    const opened = context.waitForEvent('page');
    await link.click({ button: 'middle' });
    const popup = await opened;
    try {
      await expect(popup).toHaveURL(new RegExp(`${path}$`));
      await readyPdf(popup, title);
      await expect(popup).toHaveTitle(new RegExp(`^${title} \\|`));
    } finally { await popup.close(); }
  }
  await expect(page.getByRole('region', { name: 'Founding documents' })).toBeVisible();
});

test('mobile drawer still navigates when a page backend is unavailable', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route('**/listPolls', route => {
    if (route.request().method() === 'OPTIONS') return route.continue();
    return route.fulfill({
      status: 503,
      headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': route.request().headers().origin },
      body: JSON.stringify({ error: { status: 'UNAVAILABLE', message: 'Polls are temporarily unavailable.' } }),
    });
  });
  await page.goto('/polls');
  await expect(page.getByRole('alert')).toBeVisible();
  await page.getByRole('button', { name: 'Open navigation' }).click();
  const drawer = page.getByRole('dialog', { name: 'Site navigation' });
  await expect(drawer.getByRole('link', { name: 'Polls' })).toHaveAttribute('aria-current', 'page');
  await drawer.getByRole('link', { name: 'Resources' }).click();
  await expect(drawer).toHaveCount(0);
  await expect(page.getByRole('alert')).toHaveCount(0);
  await page.getByRole('link', { name: /Restoration Plan/ }).click();
  await readyPdf(page);
});

test('drawer cleans up across browser history and the exact desktop breakpoint', async ({ page }) => {
  await page.setViewportSize({ width: 1023, height: 900 });
  await page.goto('/resources');
  const opener = page.getByRole('button', { name: 'Open navigation' });
  await opener.click();
  const drawer = page.getByRole('dialog', { name: 'Site navigation' });
  await drawer.getByRole('link', { name: 'Events' }).click();
  await expect(page).toHaveURL(/\/events$/);
  await opener.click();
  await page.goBack();
  await expect(page).toHaveURL(/\/resources$/);
  await expect(drawer).toHaveCount(0);
  expect(await page.evaluate(() => document.body.style.overflow)).toBe('');
  await opener.click();
  await page.setViewportSize({ width: 1024, height: 900 });
  await expect(drawer).toHaveCount(0);
  await expect(opener).toBeHidden();
  await expect(page.getByRole('navigation', { name: 'Primary navigation' })).toBeVisible();
  expect(await page.evaluate(() => document.body.style.overflow)).toBe('');
  await page.setViewportSize({ width: 1023, height: 900 });
  await expect(opener).toBeVisible();
  await expect(drawer).toHaveCount(0);
  await opener.click();
  await page.getByRole('button', { name: 'Close navigation' }).click();
  await expect(opener).toBeFocused();
});
