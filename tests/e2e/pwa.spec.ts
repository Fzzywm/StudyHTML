import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { readFile, writeFile } from 'node:fs/promises';
import { networkInterfaces } from 'node:os';
import path from 'node:path';

const workspace = process.cwd();
const swPath = path.join(workspace, 'dist', 'sw.js');
const privateMarker = 'PWA_PRIVATE_DOCUMENT_MARKER_7d4c2e';

type CacheEntry = { cache: string; url: string };

async function importPrivateDocument(page: Page) {
  await page.goto('/');
  await page.getByTestId('file-input').setInputFiles({
    name: 'pwa-private.html',
    mimeType: 'text/html',
    buffer: Buffer.from(
      `<!doctype html><html><head><title>PWA Private Notes</title></head><body><h1 id="one">PWA Private Notes</h1><p id="paragraph">${privateMarker}</p><div style="height: 1200px"></div></body></html>`,
    ),
  });
  await page.getByTestId('trust-safe').click();
  await expect(page.getByTestId('reader-page')).toBeVisible();
  await expect(page.getByTestId('reader-status')).toContainText('已保存', { timeout: 30_000 });
}

async function drawBodyStroke(page: Page, waitForSave = true) {
  await page.getByTestId('mode-write').click();
  const paragraph = page.frameLocator('[data-testid="reader-frame"]').locator('#paragraph');
  const box = await paragraph.boundingBox();
  expect(box).not.toBeNull();
  if (!box) return;
  await page.mouse.move(box.x + 24, box.y + 18);
  await page.mouse.down();
  await page.mouse.move(box.x + 120, box.y + 24, { steps: 8 });
  await page.mouse.up();
  if (waitForSave) await expect(page.getByTestId('reader-status')).toHaveText('已保存');
  await expect(
    page.frameLocator('[data-testid="reader-frame"]').locator('.studyhtml-stroke-layer [data-stroke-id]'),
  ).toHaveCount(1);
}

async function returnToLibrary(page: Page) {
  await page.getByRole('button', { name: '返回资料库' }).click();
  await expect(page.getByRole('heading', { name: '资料库' })).toBeVisible();
}

async function waitForActiveWorker(page: Page) {
  await expect.poll(() => page.evaluate(async () => {
    const registration = await navigator.serviceWorker.getRegistration();
    return Boolean(navigator.serviceWorker.controller && registration?.active);
  }), { timeout: 20_000 }).toBe(true);
}

async function cacheEntries(page: Page): Promise<CacheEntry[]> {
  return page.evaluate(async () => {
    const entries: CacheEntry[] = [];
    for (const cacheName of await caches.keys()) {
      const cache = await caches.open(cacheName);
      for (const request of await cache.keys()) entries.push({ cache: cacheName, url: request.url });
    }
    return entries;
  });
}

async function databaseCounts(page: Page) {
  return page.evaluate(async () => {
    const request = indexedDB.open('studyhtml');
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const count = (store: string) => new Promise<number>((resolve, reject) => {
      const transaction = db.transaction(store, 'readonly');
      const countRequest = transaction.objectStore(store).count();
      countRequest.onsuccess = () => resolve(countRequest.result);
      countRequest.onerror = () => reject(countRequest.error);
    });
    try {
      return { documents: await count('documents'), strokes: await count('strokes') };
    } finally {
      db.close();
    }
  });
}

test('manifest is served correctly and the production Service Worker activates at root scope', async ({ page, request }) => {
  const manifestResponse = await request.get('/manifest.webmanifest');
  expect(manifestResponse.ok()).toBe(true);
  expect(manifestResponse.headers()['content-type']).toContain('application/manifest+json');

  await page.goto('/');
  await expect(page.locator('link[rel="manifest"]')).toHaveAttribute('href', '/manifest.webmanifest');
  await waitForActiveWorker(page);

  const state = await page.evaluate(async () => {
    const registration = await navigator.serviceWorker.getRegistration();
    return {
      scope: registration?.scope,
      active: registration?.active?.state,
      script: registration?.active?.scriptURL,
    };
  });
  expect(state).toEqual({
    scope: new URL('/', page.url()).href,
    active: 'activated',
    script: new URL('/sw.js', page.url()).href,
  });

  const entries = await cacheEntries(page);
  expect(entries.some((entry) => new URL(entry.url).pathname === '/index.html')).toBe(true);
  expect(entries.some((entry) => new URL(entry.url).pathname === '/offline.html')).toBe(true);
  expect(entries.some((entry) => /\/assets\/.*-[A-Za-z0-9_-]+\.(?:js|css)$/.test(new URL(entry.url).pathname))).toBe(true);
});

test('offline refresh uses the cached shell and hashed assets without caching user HTML or JSON', async ({ page, context }) => {
  await importPrivateDocument(page);
  await drawBodyStroke(page);
  await returnToLibrary(page);
  await waitForActiveWorker(page);

  const assetUrl = await page.evaluate(() => {
    const script = document.querySelector<HTMLScriptElement>('script[type="module"][src]');
    return script?.src || '';
  });
  expect(assetUrl).toMatch(/\/assets\/.*-[A-Za-z0-9_-]+\.js$/);
  const cachedScript = await page.evaluate(async (url) => {
    const response = await caches.match(url);
    return response ? { type: response.headers.get('content-type'), body: (await response.text()).slice(0, 40) } : null;
  }, assetUrl);
  expect(cachedScript?.type).toContain('javascript');
  expect(cachedScript?.body).not.toContain('<!doctype html>');

  const pageErrors: string[] = [];
  const consoleMessages: string[] = [];
  page.on('pageerror', (error) => pageErrors.push(error.message));
  page.on('console', (message) => consoleMessages.push(`${message.type()}: ${message.text()}`));
  await context.setOffline(true);
  await page.reload();
  expect(pageErrors).toEqual([]);
  expect(consoleMessages.filter((message) => message.startsWith('error:'))).toEqual([]);
  await expect(page.getByRole('heading', { name: '资料库' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'PWA Private Notes', exact: true })).toBeVisible();
  await expect(page.getByTestId('pwa-notice')).toContainText('当前离线');

  const cachedAsset = await page.evaluate(async (url) => {
    const response = await fetch(url);
    return { ok: response.ok, type: response.headers.get('content-type') };
  }, assetUrl);
  expect(cachedAsset.ok).toBe(true);
  expect(cachedAsset.type).toContain('javascript');

  await page.getByRole('button', { name: 'PWA Private Notes', exact: true }).click();
  await expect(page.getByTestId('reader-status')).toContainText('已保存');
  const noticeBox = await page.getByTestId('pwa-notice').boundingBox();
  const workspaceBox = await page.locator('.reader-workspace').boundingBox();
  expect(noticeBox).not.toBeNull();
  expect(workspaceBox).not.toBeNull();
  expect(noticeBox!.y + noticeBox!.height).toBeLessThanOrEqual(workspaceBox!.y + 1);
  await expect(
    page.frameLocator('[data-testid="reader-frame"]').locator('.studyhtml-stroke-layer [data-stroke-id]'),
  ).toHaveCount(1);

  const entries = await cacheEntries(page);
  expect(entries.some((entry) => new URL(entry.url).pathname.endsWith('.json'))).toBe(false);
  expect(entries.some((entry) => new URL(entry.url).protocol === 'blob:')).toBe(false);
  for (const entry of entries) {
    const response = await page.evaluate(async (url) => {
      const cache = await caches.open(url.cache);
      const cached = await cache.match(url.url);
      return cached ? cached.text() : '';
    }, entry);
    expect(response).not.toContain(privateMarker);
  }
});

test('navigation shows an explicit offline error when index.html is not cached', async ({ page, context }) => {
  await page.goto('/');
  await waitForActiveWorker(page);
  await page.evaluate(async () => {
    for (const cacheName of await caches.keys()) {
      const cache = await caches.open(cacheName);
      for (const request of await cache.keys()) {
        const pathname = new URL(request.url).pathname;
        if (pathname === '/' || pathname === '/index.html') await cache.delete(request);
      }
    }
  });

  await context.setOffline(true);
  await page.reload();
  await expect(page.getByRole('heading', { name: '应用外壳尚未缓存' })).toBeVisible();
  await expect(page.getByRole('button', { name: '重新加载' })).toBeVisible();
  await expect(page.locator('body')).not.toHaveText('资料库');
});

test('non-application navigation does not replace the cached application shell', async ({ page }) => {
  await page.goto('/');
  await waitForActiveWorker(page);
  const cachedShell = () => page.evaluate(async () => {
    const response = await caches.match('/index.html');
    return response ? response.text() : null;
  });
  const before = await cachedShell();
  expect(before).toContain('<div id="root"></div>');

  await page.goto('/offline.html');
  await expect(page.getByRole('heading', { name: '应用外壳尚未缓存' })).toBeVisible();
  expect(await cachedShell()).toBe(before);
});

test('a new cache version waits for confirmation and preserves IndexedDB across the update', async ({ page }) => {
  await importPrivateDocument(page);
  await drawBodyStroke(page);
  await waitForActiveWorker(page);
  await page.evaluate(() => {
    (window as Window & { __beforePwaUpdate?: boolean }).__beforePwaUpdate = true;
  });
  const before = await databaseCounts(page);
  expect(before).toEqual({ documents: 1, strokes: 1 });

  const original = await readFile(swPath, 'utf8');
  const updated = original.replace('studyhtml-shell-v0.8.0-alpha-1', 'studyhtml-shell-v0.8.0-alpha-2');
  expect(updated).not.toBe(original);
  try {
    await writeFile(swPath, updated, 'utf8');
    await page.evaluate(async () => {
      const registration = await navigator.serviceWorker.getRegistration();
      await registration?.update();
    });

    await expect(page.getByTestId('pwa-notice')).toContainText('发现新版本');
    await page.getByRole('button', { name: '笔色 #1a4d8f' }).click();
    await expect(page.getByTestId('pwa-update')).toHaveText('保存并更新');
    await expect(page.getByTestId('pwa-update')).toBeEnabled();
    expect(await page.evaluate(() => (window as Window & { __beforePwaUpdate?: boolean }).__beforePwaUpdate)).toBe(true);

    await Promise.all([
      page.waitForNavigation({ waitUntil: 'load' }),
      page.getByRole('button', { name: '更新并重新载入' }).click(),
    ]);
    await expect(page.getByRole('heading', { name: '资料库' })).toBeVisible();
    await waitForActiveWorker(page);
    expect(await databaseCounts(page)).toEqual(before);
    expect((await cacheEntries(page)).some((entry) => entry.cache.includes('v0.8.0-alpha-2'))).toBe(true);
    expect((await cacheEntries(page)).some((entry) => entry.cache.includes('v0.8.0-alpha-1'))).toBe(false);

    await page.getByRole('button', { name: 'PWA Private Notes', exact: true }).click();
    await expect(page.getByTestId('reader-status')).toContainText('已保存');
    await expect(page.getByRole('button', { name: '笔色 #1a4d8f' })).toHaveAttribute('aria-pressed', 'true');
    await expect(
      page.frameLocator('[data-testid="reader-frame"]').locator('.studyhtml-stroke-layer [data-stroke-id]'),
    ).toHaveCount(1);
  } finally {
    await writeFile(swPath, original, 'utf8');
  }
});

test('update flushes a pending stroke and the latest scroll progress before reloading', async ({ page }) => {
  await importPrivateDocument(page);
  await drawBodyStroke(page, false);
  const frame = page.frameLocator('[data-testid="reader-frame"]');
  await frame.locator('body').evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await expect.poll(() => frame.locator('body').evaluate(() => window.scrollY)).toBeGreaterThan(0);
  await waitForActiveWorker(page);

  const original = await readFile(swPath, 'utf8');
  const updated = original.replace('studyhtml-shell-v0.8.0-alpha-1', 'studyhtml-shell-v0.8.0-alpha-2');
  expect(updated).not.toBe(original);
  try {
    await writeFile(swPath, updated, 'utf8');
    await page.evaluate(async () => {
      const registration = await navigator.serviceWorker.getRegistration();
      await registration?.update();
    });
    await expect(page.getByTestId('pwa-notice')).toContainText('发现新版本');

    await Promise.all([
      page.waitForNavigation({ waitUntil: 'load' }),
      page.getByTestId('pwa-update').click(),
    ]);
    await expect(page.getByRole('heading', { name: '资料库' })).toBeVisible();
    await page.getByRole('button', { name: 'PWA Private Notes', exact: true }).click();
    await expect(page.getByTestId('reader-status')).toContainText('已保存');
    await expect(
      page.frameLocator('[data-testid="reader-frame"]').locator('.studyhtml-stroke-layer [data-stroke-id]'),
    ).toHaveCount(1);
    await expect.poll(() => page.frameLocator('[data-testid="reader-frame"]').locator('body').evaluate(() => window.scrollY))
      .toBeGreaterThan(0);
  } finally {
    await writeFile(swPath, original, 'utf8');
  }
});

test('failed final save cancels the update and keeps the active shell cache intact', async ({ page }) => {
  await page.addInitScript(() => {
    const originalPut = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (value: unknown, key?: IDBValidKey) {
      if (this.name === 'settings') throw new DOMException('Simulated settings quota failure', 'QuotaExceededError');
      return originalPut.call(this, value, key);
    };
  });
  await importPrivateDocument(page);
  await waitForActiveWorker(page);
  const cachedShell = () => page.evaluate(async () => {
    const response = await caches.match('/index.html');
    return response ? response.text() : null;
  });
  const before = await cachedShell();
  expect(before).toContain('<div id="root"></div>');

  const original = await readFile(swPath, 'utf8');
  const updated = original.replace('studyhtml-shell-v0.8.0-alpha-1', 'studyhtml-shell-v0.8.0-alpha-2');
  expect(updated).not.toBe(original);
  try {
    await writeFile(swPath, updated, 'utf8');
    await page.evaluate(async () => {
      const registration = await navigator.serviceWorker.getRegistration();
      await registration?.update();
    });
    await expect(page.getByTestId('pwa-notice')).toContainText('发现新版本');
    expect((await cacheEntries(page)).some((entry) => entry.cache.includes('v0.8.0-alpha-2'))).toBe(true);
    expect((await cacheEntries(page)).some((entry) => entry.cache.includes('v0.8.0-alpha-1'))).toBe(true);
    expect(await cachedShell()).toBe(before);

    await page.getByRole('button', { name: '笔色 #1a4d8f' }).click();
    await page.getByTestId('pwa-update').click();
    await expect(page.getByTestId('pwa-notice')).toContainText('Simulated settings quota failure');
    await expect(page.getByTestId('reader-page')).toBeVisible();
    await expect(page.getByTestId('pwa-update')).toHaveText('保存并更新');
    await expect(page.getByTestId('pwa-update')).toBeEnabled();
    expect(await cachedShell()).toBe(before);
    expect((await cacheEntries(page)).some((entry) => entry.cache.includes('v0.8.0-alpha-1'))).toBe(true);
  } finally {
    await writeFile(swPath, original, 'utf8');
  }
});

test('LAN HTTP remains usable when Service Worker is unavailable', async ({ page, context }) => {
  const address = Object.values(networkInterfaces())
    .flat()
    .find((entry) => entry?.family === 'IPv4' && !entry.internal)?.address;
  test.skip(!address, 'No non-loopback IPv4 interface is available for a real insecure HTTP origin.');

  await page.goto(`http://${address}:4173/`);
  expect(await page.evaluate(() => window.isSecureContext)).toBe(false);
  expect(await page.evaluate(() => 'serviceWorker' in navigator)).toBe(false);
  await expect(page.getByTestId('app-version')).toHaveText('版本 0.8.1-alpha');
  await expect(page.getByTestId('pwa-notice')).toContainText('离线缓存不可用');

  await page.getByTestId('file-input').setInputFiles({
    name: 'http-fallback.html',
    mimeType: 'text/html',
    buffer: Buffer.from('<title>HTTP Fallback</title><h1>HTTP Fallback</h1><p>Local import still works.</p>'),
  });
  await page.getByTestId('trust-safe').click();
  await expect(page.getByTestId('reader-status')).toContainText('已保存');
  await expect(
    page.frameLocator('[data-testid="reader-frame"]').locator('.studyhtml-stroke-layer'),
  ).toHaveCount(0);
  await page.getByTestId('mode-write').click();
  await expect(
    page.frameLocator('[data-testid="reader-frame"]').locator('.studyhtml-stroke-layer'),
  ).toHaveCount(1);
  expect(await context.serviceWorkers()).toHaveLength(0);
});

test('coarse-pointer reader controls provide 44 pixel touch targets', async ({ page }) => {
  test.skip(!test.info().project.use.hasTouch, 'Touch-target sizing applies to touch-enabled tablet contexts.');
  await importPrivateDocument(page);
  if (await page.getByTestId('toggle-notes').getAttribute('aria-expanded') === 'false') {
    await page.getByTestId('toggle-notes').click();
  }
  await expect(page.getByTestId('notes-panel')).toBeVisible();

  for (const selector of [
    '[data-testid="toggle-toc"]',
    '[data-testid="toggle-notes"]',
    '[data-testid="mode-write"]',
    '[data-testid="tool-pen"]',
    '[data-testid="toggle-straight-line"]',
    '.color-swatch',
    '.note-page-picker select',
  ]) {
    const box = await page.locator(selector).first().boundingBox();
    expect(box, selector).not.toBeNull();
    expect(box!.width, selector).toBeGreaterThanOrEqual(44);
    expect(box!.height, selector).toBeGreaterThanOrEqual(44);
  }

  await page.setViewportSize({ width: 1194, height: 834 });
  if (await page.getByTestId('toggle-notes').getAttribute('aria-expanded') === 'false') {
    await page.getByTestId('toggle-notes').click();
  }
  const resizerBox = await page.getByRole('separator', { name: '调整笔记栏宽度' }).boundingBox();
  expect(resizerBox).not.toBeNull();
  expect(resizerBox!.width).toBeGreaterThanOrEqual(44);
  expect(resizerBox!.height).toBeGreaterThanOrEqual(44);
});
