import { expect, test, type Page } from '@playwright/test';
import { existsSync } from 'node:fs';
import path from 'node:path';

const workspace = process.cwd();
const medicalFile = process.env.STUDYHTML_TEST_TEXTBOOK
  ? path.resolve(process.env.STUDYHTML_TEST_TEXTBOOK)
  : path.join(workspace, 'local-test-data', 'medical-textbook.html');
const staticFile = path.join(workspace, 'tests/fixtures/static.html');
const interactiveFile = path.join(workspace, 'tests/fixtures/interactive.html');
const collapsibleFile = path.join(workspace, 'tests/fixtures/collapsible.html');
const lazyRuntimeFile = path.join(workspace, 'tests/fixtures/lazy-runtime.html');

async function importHtml(page: Page, filePath: string, trust: 'safe' | 'interactive' = 'safe') {
  await page.goto('/');
  await page.getByTestId('file-input').setInputFiles(filePath);
  await expect(page.getByRole('dialog')).toBeVisible();
  await page
    .getByRole('button', { name: trust === 'safe' ? '安全阅读' : '信任并启用交互' })
    .click();
  await expect(page.getByTestId('reader-page')).toBeVisible();
  await expect(page.getByTestId('reader-status')).toContainText('已保存', { timeout: 30_000 });
}

async function openNotesIfDrawer(page: Page) {
  const toggle = page.getByTestId('toggle-notes');
  if (await toggle.getAttribute('aria-expanded') === 'false') {
    await toggle.click();
  }
  await expect(page.getByTestId('notes-panel')).toBeVisible();
  await page.getByTestId('notes-panel').evaluate(async (element) => {
    await Promise.all(element.getAnimations().map((animation) => animation.finished));
  });
}

async function drawStroke(page: Page, selector: string) {
  const box = await page.locator(selector).boundingBox();
  expect(box).not.toBeNull();
  if (!box) return;
  const startX = box.x + box.width * 0.25;
  const startY = box.y + box.height * 0.3;
  await page.mouse.move(startX, startY);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.45, box.y + box.height * 0.36, { steps: 8 });
  await page.mouse.move(box.x + box.width * 0.62, box.y + box.height * 0.3, { steps: 8 });
  await page.mouse.up();
  return { startX, startY };
}

test('medical notebook keeps MathJax and all seven course demos interactive', async ({ page }) => {
  test.skip(!existsSync(medicalFile), '缺少本地私人医学教材样本（STUDYHTML_TEST_TEXTBOOK 或 local-test-data/medical-textbook.html）');
  await importHtml(page, medicalFile, 'interactive');
  await expect(page.locator('.reader-notices')).toHaveCount(0);
  const frame = page.frameLocator('[data-testid="reader-frame"]');
  await expect(frame.locator('.studyhtml-legacy-layer')).toHaveCount(0);

  await expect(frame.locator('mjx-container').first()).toBeVisible({ timeout: 30_000 });
  await expect(frame.locator('[data-demo]')).toHaveCount(7);

  const attenuation = frame.locator('[data-demo="attenuation"]');
  await attenuation.scrollIntoViewIfNeeded();
  const attenuationBefore = await attenuation.locator('[data-kv="tr"]').textContent();
  await attenuation.locator('[data-in="d"]').fill('12');
  await expect(attenuation.locator('[data-kv="tr"]')).not.toHaveText(attenuationBefore || '');

  const pixelSize = frame.locator('[data-demo="pixelsize"]');
  await pixelSize.scrollIntoViewIfNeeded();
  const pixelBefore = await pixelSize.locator('[data-kv="p"]').textContent();
  await pixelSize.locator('[data-c="fov"]').fill('200');
  await expect(pixelSize.locator('[data-kv="p"]')).not.toHaveText(pixelBefore || '');

  const ctWindow = frame.locator('[data-demo="ctwindow"]');
  await ctWindow.scrollIntoViewIfNeeded();
  await ctWindow.locator('[data-seg="win"] [data-n="0"]').click();
  await expect(ctWindow.locator('[data-kv="ww"]')).toHaveText('1500');

  const backprojection = frame.locator('[data-demo="backprojection"]');
  await backprojection.scrollIntoViewIfNeeded();
  await backprojection.locator('[data-seg="bp"] [data-n="45"]').click();
  await expect(backprojection.locator('[data-kv="n"]')).toHaveText('45');

  const filterCore = frame.locator('[data-demo="filtercore"]');
  await filterCore.scrollIntoViewIfNeeded();
  await filterCore.locator('[data-seg="fc"] [data-n="3"]').click();
  await expect(filterCore.locator('[data-t="pname"]')).toHaveText('Hann');

  const fdkVoxel = frame.locator('[data-demo="fdkvoxel"]');
  await fdkVoxel.scrollIntoViewIfNeeded();
  const fdkBefore = await fdkVoxel.locator('[data-kv="l"]').textContent();
  await fdkVoxel.locator('[data-k="beta"]').fill('90');
  await expect(fdkVoxel.locator('[data-kv="l"]')).not.toHaveText(fdkBefore || '');

  const mriWeight = frame.locator('[data-demo="mriweight"]');
  await mriWeight.scrollIntoViewIfNeeded();
  const waterBefore = await mriWeight.locator('[data-v="2"]').textContent();
  await mriWeight.locator('[data-in="tr"]').fill('2500');
  await mriWeight.locator('[data-in="te"]').fill('100');
  await expect(mriWeight.locator('[data-v="2"]')).not.toHaveText(waterBefore || '');
});

test('reader becomes ready before delayed MathJax startup finishes', async ({ page }) => {
  const html = `<!doctype html><html><head><title>Delayed MathJax</title><script>
    window.__mathReady = false;
    window.MathJax = { startup: { promise: new Promise(function (resolve) {
      setTimeout(function () { window.__mathReady = true; resolve(); }, 1500);
    }) } };
  </script></head><body><h1>Delayed MathJax</h1><p>Readable before formulas finish.</p></body></html>`;
  await page.goto('/');
  await page.getByTestId('file-input').setInputFiles({
    name: 'delayed-mathjax.html',
    mimeType: 'text/html',
    buffer: Buffer.from(html),
  });
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.getByRole('button', { name: '信任并启用交互' }).click();
  await expect(page.getByTestId('reader-status')).toContainText('已保存');
  const frame = page.frames().find((candidate) => candidate !== page.mainFrame());
  expect(await frame!.evaluate(() => (window as Window & { __mathReady?: boolean }).__mathReady)).toBe(false);
});

test('reader becomes ready before a large inline MathJax bundle executes', async ({ page }) => {
  const padding = 'x'.repeat(120 * 1024);
  const html = `<!doctype html><html><head><title>Heavy MathJax</title><script>
    const padding = "${padding}";
    window.__mathReady = true;
    window.__mathStartedAfterReady = Boolean(window.StudyHTMLRuntime && window.StudyHTMLRuntime.getState().ready);
    window.MathJax = { startup: { promise: Promise.resolve() } };
  </script></head><body><h1>Heavy MathJax</h1><p>Readable before the formula bundle runs.</p></body></html>`;
  await page.goto('/');
  await page.getByTestId('file-input').setInputFiles({
    name: 'heavy-mathjax.html',
    mimeType: 'text/html',
    buffer: Buffer.from(html),
  });
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.getByRole('button', { name: '信任并启用交互' }).click();
  await expect(page.getByTestId('reader-status')).toContainText('已保存');

  const frame = page.frameLocator('[data-testid="reader-frame"]');
  await expect.poll(() => frame.locator('body').evaluate(() => (window as Window & { __mathReady?: boolean }).__mathReady)).toBe(true);
  expect(await frame.locator('body').evaluate(() => (window as Window & { __mathStartedAfterReady?: boolean }).__mathStartedAfterReady)).toBe(true);
});

test('scroll progress reuses cached heading offsets', async ({ page }) => {
  const headings = Array.from({ length: 300 }, (_, index) =>
    `<h2 id="heading-${index}">Heading ${index}</h2><p>Paragraph ${index}</p>`,
  ).join('');
  const html = `<!doctype html><html><head><title>Long document</title></head><body><main><h1>Long document</h1>${headings}</main></body></html>`;
  await page.goto('/');
  await page.getByTestId('file-input').setInputFiles({
    name: 'long-document.html',
    mimeType: 'text/html',
    buffer: Buffer.from(html),
  });
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.getByRole('button', { name: '安全阅读' }).click();
  await expect(page.getByTestId('reader-status')).toContainText('已保存');

  const frame = page.frameLocator('[data-testid="reader-frame"]');
  await frame.locator('body').evaluate(() => {
    const runtimeWindow = window as unknown as Window & {
      __rectCalls: number;
      __originalRect?: typeof Element.prototype.getBoundingClientRect;
    };
    runtimeWindow.__rectCalls = 0;
    runtimeWindow.__originalRect = Element.prototype.getBoundingClientRect;
    Element.prototype.getBoundingClientRect = function () {
      runtimeWindow.__rectCalls += 1;
      return runtimeWindow.__originalRect!.call(this);
    };
  });
  await frame.locator('body').evaluate(() => window.scrollTo(0, 1200));
  const progress = page.locator('.reading-progress strong');
  await expect(progress).not.toHaveText('0%');
  const firstProgress = await progress.textContent();
  await frame.locator('body').evaluate(() => {
    (window as unknown as Window & { __rectCalls: number }).__rectCalls = 0;
    window.scrollTo(0, 2400);
  });
  await expect(progress).not.toHaveText(firstProgress || '');
  await page.waitForTimeout(250);
  const rectCalls = await frame.locator('body').evaluate(() => (window as unknown as Window & { __rectCalls: number }).__rectCalls);
  await frame.locator('body').evaluate(() => {
    const runtimeWindow = window as unknown as Window & { __originalRect?: typeof Element.prototype.getBoundingClientRect };
    if (runtimeWindow.__originalRect) Element.prototype.getBoundingClientRect = runtimeWindow.__originalRect;
  });
  expect(rectCalls).toBeLessThan(20);
});

test('safe mode blocks hostile scripts, frames, refresh, and event handlers', async ({ page }) => {
  const hostile = `<!doctype html><html><head><meta http-equiv="refresh" content="0;url=https://evil.example"><title>Hostile Fixture</title></head><body><h1>Hostile Fixture</h1><img src="x" onerror="window.__hostile = true"><iframe src="https://evil.example"></iframe><a id="external-link" href="https://evil.example/navigate">External navigation</a><script>window.__hostile = true;</script></body></html>`;
  await page.goto('/');
  await page.getByTestId('file-input').setInputFiles({
    name: 'hostile.html',
    mimeType: 'text/html',
    buffer: Buffer.from(hostile),
  });
  await page.getByRole('button', { name: '安全阅读' }).click();
  await expect(page.getByTestId('reader-status')).toContainText('已保存');

  const frame = page.frameLocator('[data-testid="reader-frame"]');
  await expect(frame.getByRole('heading', { name: 'Hostile Fixture' })).toBeVisible();
  await expect(frame.locator('iframe')).toHaveCount(0);
  expect(await frame.locator('body').evaluate(() => (window as Window & { __hostile?: boolean }).__hostile)).toBeUndefined();
  await frame.locator('#external-link').click({ noWaitAfter: true });
  await expect(frame.getByRole('heading', { name: 'Hostile Fixture' })).toBeVisible();
  expect(await frame.locator('body').evaluate(() => window.location.href)).toContain('about:srcdoc');
});

test('unexpected iframe navigation revokes communication and does not reissue credentials', async ({ page }) => {
  const html = `<!doctype html><html><head><title>Navigation fixture</title></head><body>
    <main><h1>Navigation fixture</h1><button id="navigate" type="button">Navigate away</button></main>
    <script>document.getElementById('navigate').addEventListener('click',function(){window.location.replace('about:blank');});</script>
    </body></html>`;
  await page.goto('/');
  await page.getByTestId('file-input').setInputFiles({
    name: 'unexpected-navigation.html',
    mimeType: 'text/html',
    buffer: Buffer.from(html),
  });
  await page.getByRole('button', { name: '信任并启用交互' }).click();
  await expect(page.getByTestId('reader-status')).toContainText('已保存');

  const frame = page.frameLocator('[data-testid="reader-frame"]');
  await frame.locator('body').evaluate(() => window.location.replace('about:blank'));
  await expect(page.getByRole('alert')).toContainText('非预期导航');
  await page.locator('[data-testid="reader-frame"]').evaluate((element) => new Promise<void>((resolve) => {
    const state = window as unknown as { __readerInitObserved?: boolean };
    state.__readerInitObserved = false;
    window.addEventListener('message', (event) => {
      if ((event.data as { type?: string })?.type === 'TEST_INIT_OBSERVED') {
        state.__readerInitObserved = true;
      }
    });
    element.addEventListener('load', () => resolve(), { once: true });
    element.setAttribute('srcdoc', `<!doctype html><title>Late frame</title>
      <script>window.addEventListener('message',function(event){
        if (event.data && event.data.type === 'STUDYHTML_INIT') {
          window.parent.postMessage({ type: 'TEST_INIT_OBSERVED' }, '*');
        }
      });</script>`);
  }));

  expect(await page.evaluate(() => (window as unknown as { __readerInitObserved?: boolean }).__readerInitObserved)).toBe(false);
  await expect(page.getByRole('alert')).toContainText('非预期导航');
});

test('parent revokes an iframe channel when its unload message is suppressed', async ({ page }) => {
  const html = `<!doctype html><html><head><title>Lost unload fixture</title></head><body>
    <main><h1>Lost unload fixture</h1><button id="navigate" type="button">Navigate away</button></main>
    <script>
      window.addEventListener('pagehide',function(event){event.stopImmediatePropagation();},true);
      document.getElementById('navigate').addEventListener('click',function(){window.location.replace('about:blank');});
    </script></body></html>`;
  await page.goto('/');
  await page.getByTestId('file-input').setInputFiles({
    name: 'lost-unload.html',
    mimeType: 'text/html',
    buffer: Buffer.from(html),
  });
  await page.getByRole('button', { name: '信任并启用交互' }).click();
  await expect(page.getByTestId('reader-status')).toContainText('已保存');

  await page.locator('[data-testid="reader-frame"]').evaluate((element) => element.dispatchEvent(new Event('load')));
  await expect(page.getByTestId('reader-status')).toContainText('已保存');
  await page.frameLocator('[data-testid="reader-frame"]').locator('body').evaluate(() => window.location.replace('about:blank'));
  await expect(page.getByRole('alert')).toContainText('非预期导航');
  await expect(page.getByTestId('reader-status')).toContainText('保存失败');
});

test('LAN HTTP import works when Web Crypto subtle is unavailable', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(window.crypto, 'subtle', { configurable: true, value: undefined });
  });
  await importHtml(page, staticFile);
  await expect(
    page.frameLocator('[data-testid="reader-frame"]').locator('.studyhtml-stroke-layer'),
  ).toHaveCount(0);
  await page.getByTestId('mode-write').click();
  await expect(
    page.frameLocator('[data-testid="reader-frame"]').locator('.studyhtml-stroke-layer'),
  ).toHaveCount(1);
});

test('trusted Canvas and SVG fixture executes its original scripts', async ({ page }) => {
  await importHtml(page, interactiveFile, 'interactive');
  const frame = page.frameLocator('[data-testid="reader-frame"]');

  await frame.getByRole('button', { name: '改变 Canvas' }).click();
  await expect(frame.locator('#canvas-count')).toHaveText('1');
  expect(
    await frame.locator('#fixture-canvas').evaluate((canvas: HTMLCanvasElement) => {
      return Array.from(canvas.getContext('2d')!.getImageData(10, 10, 1, 1).data);
    }),
  ).toEqual([176, 58, 46, 255]);

  await frame.getByRole('button', { name: '移动 SVG' }).click();
  await expect(frame.locator('#fixture-dot')).toHaveAttribute('cx', '120');
});

test('body and note strokes persist after reload and stay isolated per document', async ({ page }) => {
  await importHtml(page, staticFile);
  await page.getByTestId('mode-write').click();
  await expect.poll(() =>
    page.frameLocator('[data-testid="reader-frame"]').locator('body').evaluate(() =>
      (window as Window & { StudyHTMLRuntime?: { getState: () => { settings: { mode: string } } } })
        .StudyHTMLRuntime?.getState().settings.mode,
    ),
  ).toBe('write');
  await drawStroke(page, '[data-testid="reader-frame"]');
  await expect(page.getByTestId('reader-status')).toHaveText('已保存');
  await expect.poll(() =>
    page.frameLocator('[data-testid="reader-frame"]').locator('body').evaluate(() =>
      (window as Window & { StudyHTMLRuntime?: { getState: () => { strokes: unknown[] } } })
        .StudyHTMLRuntime?.getState().strokes.length,
    ),
  ).toBe(1);
  await expect(
    page.frameLocator('[data-testid="reader-frame"]').locator('.studyhtml-stroke-layer [data-stroke-id]'),
  ).toHaveCount(1);

  await page.getByTestId('surface-note').click();
  await openNotesIfDrawer(page);
  await drawStroke(page, '.note-canvas');
  await expect(page.getByTestId('reader-status')).toHaveText('已保存');
  await expect(page.locator('.note-canvas [data-stroke-id]')).toHaveCount(1);

  await page.reload();
  await page.getByRole('button', { name: '打开', exact: true }).first().click();
  await expect(page.getByTestId('reader-status')).toContainText('已保存');
  await expect(
    page.frameLocator('[data-testid="reader-frame"]').locator('.studyhtml-stroke-layer [data-stroke-id]'),
  ).toHaveCount(1);
  await page.getByTestId('surface-note').click();
  await expect(page.locator('.note-canvas [data-stroke-id]')).toHaveCount(1);

  const closeDrawer = page.getByRole('button', { name: '关闭抽屉' });
  if (await closeDrawer.isVisible()) await closeDrawer.click();
  await page.getByRole('button', { name: '返回资料库' }).click();
  await page.getByTestId('file-input').setInputFiles({
    name: 'second.html',
    mimeType: 'text/html',
    buffer: Buffer.from('<!doctype html><html><head><title>Second Document</title></head><body><h1>Second Document</h1><p>No strokes here.</p></body></html>'),
  });
  await page.getByRole('button', { name: '安全阅读' }).click();
  await expect(page.getByTestId('reader-status')).toContainText('已保存');
  await expect(
    page.frameLocator('[data-testid="reader-frame"]').locator('.studyhtml-stroke-layer [data-stroke-id]'),
  ).toHaveCount(0);
  await page.getByTestId('surface-note').click();
  await expect(page.locator('.note-canvas [data-stroke-id]')).toHaveCount(0);
});

test('portrait uses drawers and landscape respects manual sidebar state', async ({ page }) => {
  await page.setViewportSize({ width: 820, height: 1180 });
  await importHtml(page, staticFile);
  await expect(page.getByTestId('toggle-toc')).toHaveAttribute('aria-expanded', 'false');
  await expect(page.getByTestId('toggle-notes')).toHaveAttribute('aria-expanded', 'false');

  await page.getByTestId('toggle-toc').click();
  await expect(page.getByTestId('toggle-toc')).toHaveAttribute('aria-expanded', 'true');
  await expect(page.getByTestId('toc-panel')).toBeVisible();
  await page.getByRole('button', { name: '关闭抽屉' }).click();
  await expect(page.getByTestId('toggle-toc')).toHaveAttribute('aria-expanded', 'false');

  await page.getByTestId('toggle-notes').click();
  await expect(page.getByTestId('toggle-notes')).toHaveAttribute('aria-expanded', 'true');
  await expect(page.getByTestId('notes-panel')).toBeVisible();

  await page.setViewportSize({ width: 1280, height: 800 });
  await expect(page.getByTestId('toggle-toc')).toHaveAttribute('aria-expanded', 'false');
  await expect(page.getByTestId('toggle-notes')).toHaveAttribute('aria-expanded', 'true');
});

test('landscape starts with side panels closed and toggles expand or collapse the document', async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  await importHtml(page, staticFile);
  const stage = page.locator('.document-stage');
  await expect(page.getByTestId('toggle-toc')).toHaveAttribute('aria-expanded', 'false');
  await expect(page.getByTestId('toggle-notes')).toHaveAttribute('aria-expanded', 'false');
  const workspaceWidth = (await page.locator('.reader-workspace').boundingBox())!.width;
  const closedStageBox = (await stage.boundingBox())!;
  const closedFrameBox = (await page.getByTestId('reader-frame').boundingBox())!;
  expect(closedStageBox.width).toBeCloseTo(workspaceWidth, 0);
  expect(closedFrameBox.width).toBeGreaterThan(1180);
  expect(closedFrameBox.width).toBeCloseTo(closedStageBox.width - 16, 0);

  await page.getByTestId('toggle-toc').click();
  await expect(page.getByTestId('toc-panel')).toBeVisible();
  await page.getByTestId('toggle-notes').click();
  await expect(page.getByTestId('notes-panel')).toBeVisible();
  const bothOpenWidth = (await stage.boundingBox())!.width;
  expect(bothOpenWidth).toBeLessThan(closedStageBox.width);

  await page.getByTestId('toggle-toc').click();
  await expect(page.getByTestId('toc-panel')).toBeHidden();
  expect((await stage.boundingBox())!.width).toBeGreaterThan(bothOpenWidth);

  const widthWithoutToc = (await stage.boundingBox())!.width;
  await page.getByTestId('toggle-notes').click();
  await expect(page.getByTestId('notes-panel')).toBeHidden();
  expect((await stage.boundingBox())!.width).toBeGreaterThan(widthWithoutToc);
});

test('read mode keeps annotation setup lazy and restores only saved runtime anchors', async ({ page }) => {
  await importHtml(page, lazyRuntimeFile);
  const frame = page.frameLocator('[data-testid="reader-frame"]');
  await expect(frame.locator('.studyhtml-stroke-layer')).toHaveCount(0);
  await expect(frame.locator('[id^="studyhtml-runtime-"]')).toHaveCount(0);

  await page.getByTestId('mode-write').click();
  await expect(frame.locator('.studyhtml-stroke-layer')).toHaveCount(1);
  const targetElement = frame.locator('[data-target]');
  await targetElement.scrollIntoViewIfNeeded();
  const target = await targetElement.boundingBox();
  expect(target).not.toBeNull();
  if (!target) return;
  await page.mouse.move(target.x + 30, target.y + 12);
  await page.mouse.down();
  await page.mouse.move(target.x + 150, target.y + 20, { steps: 8 });
  await page.mouse.up();
  await expect(frame.locator('.studyhtml-stroke-layer [data-stroke-id]')).toHaveCount(1);
  await expect(page.getByTestId('reader-status')).toContainText('已保存');
  const anchorId = await frame.locator('body').evaluate(() =>
    (window as unknown as {
      StudyHTMLRuntime: { getState: () => { strokes: Array<{ points: Array<{ anchor?: string }> }> } };
    }).StudyHTMLRuntime.getState().strokes[0].points[0].anchor,
  );
  expect(anchorId).toBeTruthy();
  expect(anchorId).toBe('studyhtml-runtime-div-31');

  await page.reload();
  await page.getByRole('button', { name: '打开', exact: true }).first().click();
  await expect(page.getByTestId('reader-status')).toContainText('已保存');
  await expect(frame.locator('.studyhtml-stroke-layer [data-stroke-id]')).toHaveCount(1);
  await expect(frame.locator(`[id="${anchorId}"]`)).toHaveCount(1);
  const runtimeIds = await frame.locator('[id^="studyhtml-runtime-"]').evaluateAll((elements) =>
    elements.map((element) => element.id),
  );
  expect(runtimeIds).toEqual([anchorId]);
});

test('finger touch stays scroll-only when touch drawing is off in write and smart modes', async ({ page }) => {
  await importHtml(page, staticFile);
  await page.getByTestId('mode-write').click();
  const frame = page.frames().find((item) => item !== page.mainFrame());
  expect(frame).toBeTruthy();
  await expect(page.getByRole('button', { name: '手指书写' })).toHaveCount(0);
  await expect.poll(async () => frame!.evaluate(() =>
    (window as unknown as { StudyHTMLRuntime: { getState: () => { settings: { touchDraw?: boolean } } } }).StudyHTMLRuntime.getState().settings.touchDraw,
  )).toBe(false);

  const dispatchTouch = () => frame!.evaluate(() => {
    const target = document.querySelector('#paragraph')!;
    const rect = target.getBoundingClientRect();
    const base = {
      bubbles: true,
      cancelable: true,
      pointerId: 7,
      pointerType: 'touch',
      isPrimary: true,
      pressure: 0.65,
      clientX: rect.left + 20,
      clientY: rect.top + 10,
    };
    target.dispatchEvent(new PointerEvent('pointerdown', base));
    target.dispatchEvent(new PointerEvent('pointermove', { ...base, clientX: base.clientX + 40 }));
    target.dispatchEvent(new PointerEvent('pointerup', { ...base, clientX: base.clientX + 40 }));
  });

  await dispatchTouch();
  await expect(
    page.frameLocator('[data-testid="reader-frame"]').locator('.studyhtml-stroke-layer [data-stroke-id]'),
  ).toHaveCount(0);

  await frame!.evaluate(() => {
    const target = document.querySelector('#paragraph')!;
    const rect = target.getBoundingClientRect();
    const base = {
      bubbles: true,
      cancelable: true,
      pointerId: 8,
      pointerType: 'pen',
      isPrimary: true,
      pressure: 0.65,
      clientX: rect.left + 20,
      clientY: rect.top + 10,
    };
    target.dispatchEvent(new PointerEvent('pointerdown', base));
    target.dispatchEvent(new PointerEvent('pointermove', { ...base, clientX: base.clientX + 40 }));
    target.dispatchEvent(new PointerEvent('pointerup', { ...base, clientX: base.clientX + 40 }));
  });

  await expect(
    page.frameLocator('[data-testid="reader-frame"]').locator('.studyhtml-stroke-layer [data-stroke-id]'),
  ).toHaveCount(1);
  expect(
    await frame!.evaluate(() => getComputedStyle(document.body).touchAction),
  ).toBe('none');

  await page.getByTestId('mode-smart').click();
  await dispatchTouch();
  await expect(
    page.frameLocator('[data-testid="reader-frame"]').locator('.studyhtml-stroke-layer [data-stroke-id]'),
  ).toHaveCount(1);
  expect(
    await frame!.evaluate(() => getComputedStyle(document.body).touchAction),
  ).toBe('pan-y');
});

test('body pen stroke is visible before pointerup', async ({ page }) => {
  await importHtml(page, staticFile);
  await page.getByTestId('mode-write').click();
  const frame = page.frames().find((item) => item !== page.mainFrame());
  expect(frame).toBeTruthy();

  await frame!.evaluate(() => {
    const target = document.querySelector('#paragraph')!;
    const rect = target.getBoundingClientRect();
    const base = {
      bubbles: true,
      cancelable: true,
      pointerId: 9,
      pointerType: 'pen',
      isPrimary: true,
      pressure: 0.65,
      clientX: rect.left + 20,
      clientY: rect.top + 10,
    };
    target.dispatchEvent(new PointerEvent('pointerdown', base));
    target.dispatchEvent(new PointerEvent('pointermove', { ...base, clientX: base.clientX + 50 }));
  });

  await expect(
    page.frameLocator('[data-testid="reader-frame"]').locator('.studyhtml-stroke-layer [data-stroke-id]'),
  ).toHaveCount(1);

  await frame!.evaluate(() => {
    const target = document.querySelector('#paragraph')!;
    const rect = target.getBoundingClientRect();
    target.dispatchEvent(new PointerEvent('pointerup', {
      bubbles: true,
      cancelable: true,
      pointerId: 9,
      pointerType: 'pen',
      isPrimary: true,
      pressure: 0.65,
      clientX: rect.left + 70,
      clientY: rect.top + 10,
    }));
  });
  await expect(page.getByTestId('reader-status')).toHaveText('已保存');
});

test('new body strokes reuse existing committed SVG nodes', async ({ page }) => {
  await importHtml(page, staticFile);
  await page.getByTestId('mode-write').click();
  await drawStroke(page, '[data-testid="reader-frame"]');
  await expect(
    page.frameLocator('[data-testid="reader-frame"]').locator('.studyhtml-stroke-layer [data-stroke-id]'),
  ).toHaveCount(1);
  const frame = page.frames().find((candidate) => candidate !== page.mainFrame());
  await frame!.evaluate(() => {
    (window as Window & { __firstStrokeNode?: Element | null }).__firstStrokeNode =
      document.querySelector('.studyhtml-stroke-layer [data-stroke-id]');
  });

  await drawStroke(page, '[data-testid="reader-frame"]');
  await expect(
    page.frameLocator('[data-testid="reader-frame"]').locator('.studyhtml-stroke-layer [data-stroke-id]'),
  ).toHaveCount(2);
  expect(await frame!.evaluate(() => {
    const first = (window as Window & { __firstStrokeNode?: Element | null }).__firstStrokeNode;
    return first === document.querySelector('.studyhtml-stroke-layer [data-stroke-id]');
  })).toBe(true);
});

test('rapid body strokes share IndexedDB transactions', async ({ page }) => {
  await page.addInitScript(() => {
    const scope = window as Window & { __strokeTransactions?: number };
    scope.__strokeTransactions = 0;
    const original = IDBDatabase.prototype.transaction;
    IDBDatabase.prototype.transaction = function (
      this: IDBDatabase,
      storeNames: string | string[],
      mode?: IDBTransactionMode,
      options?: IDBTransactionOptions,
    ) {
      const names = typeof storeNames === 'string' ? [storeNames] : Array.from(storeNames);
      if (names.includes('strokes')) scope.__strokeTransactions = (scope.__strokeTransactions || 0) + 1;
      return original.call(this, storeNames, mode, options);
    } as IDBDatabase['transaction'];
  });
  await importHtml(page, staticFile);
  await page.evaluate(() => {
    (window as Window & { __strokeTransactions?: number }).__strokeTransactions = 0;
  });
  await page.getByTestId('mode-write').click();
  const frame = page.frames().find((candidate) => candidate !== page.mainFrame());
  await frame!.evaluate(async () => {
    for (let index = 0; index < 20; index += 1) {
      const pointerId = index + 1;
      const clientX = 120 + (index % 10) * 20;
      const clientY = 120 + Math.floor(index / 10) * 20;
      const base = { bubbles: true, cancelable: true, pointerId, pointerType: 'mouse', isPrimary: true, pressure: 0.5, clientX, clientY };
      document.body.dispatchEvent(new PointerEvent('pointerdown', base));
      document.body.dispatchEvent(new PointerEvent('pointermove', { ...base, clientX: clientX + 12, clientY: clientY + 8 }));
      document.body.dispatchEvent(new PointerEvent('pointerup', { ...base, clientX: clientX + 12, clientY: clientY + 8 }));
      await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
    }
  });
  await expect(page.getByTestId('reader-status')).toHaveText('已保存');
  const transactions = await page.evaluate(() => (window as Window & { __strokeTransactions?: number }).__strokeTransactions || 0);
  expect(transactions).toBeLessThan(20);
});

test('body strokes stay attached to their anchor while scrolling', async ({ page }) => {
  await importHtml(page, staticFile);
  await page.getByTestId('mode-write').click();
  const frame = page.frames().find((item) => item !== page.mainFrame());
  expect(frame).toBeTruthy();

  await frame!.evaluate(() => {
    const target = document.querySelector('#paragraph')!;
    const rect = target.getBoundingClientRect();
    const base = {
      bubbles: true,
      cancelable: true,
      pointerId: 10,
      pointerType: 'pen',
      isPrimary: true,
      pressure: 0.65,
      clientX: rect.left + 20,
      clientY: rect.top + 10,
    };
    target.dispatchEvent(new PointerEvent('pointerdown', base));
    target.dispatchEvent(new PointerEvent('pointermove', { ...base, clientX: base.clientX + 50 }));
    target.dispatchEvent(new PointerEvent('pointerup', { ...base, clientX: base.clientX + 50 }));
  });

  const frameLocator = page.frameLocator('[data-testid="reader-frame"]');
  const stroke = frameLocator.locator('.studyhtml-stroke-layer [data-stroke-id]').first();
  const paragraph = frameLocator.locator('#paragraph');
  await expect(stroke).toHaveCount(1);
  const strokeBefore = (await stroke.boundingBox())!;
  const paragraphBefore = (await paragraph.boundingBox())!;
  const offsetBefore = strokeBefore.y - paragraphBefore.y;

  await frame!.evaluate(() => window.scrollTo(0, 200));
  await expect.poll(async () => {
    const strokeAfter = (await stroke.boundingBox())!;
    const paragraphAfter = (await paragraph.boundingBox())!;
    return Math.abs((strokeAfter.y - paragraphAfter.y) - offsetBefore);
  }).toBeLessThan(2);
});

test('body strokes hide with collapsed content and return to the same anchor offset', async ({ page }) => {
  await importHtml(page, collapsibleFile, 'interactive');
  const frame = page.frameLocator('[data-testid="reader-frame"]');
  const toggle = frame.locator('#toggle');
  const answer = frame.locator('#answer');
  const answerText = frame.locator('#answer-text');

  await toggle.click();
  await expect(answer).toBeVisible();
  await answerText.scrollIntoViewIfNeeded();
  await page.getByTestId('mode-write').click();

  const answerBox = (await answerText.boundingBox())!;
  await page.mouse.move(answerBox.x + 24, answerBox.y + 18);
  await page.mouse.down();
  await page.mouse.move(answerBox.x + 120, answerBox.y + 24, { steps: 8 });
  await page.mouse.up();

  const stroke = frame.locator('.studyhtml-stroke-layer [data-stroke-id]');
  await expect(stroke).toHaveCount(1);
  await expect(page.getByTestId('reader-status')).toHaveText('已保存');
  const strokeBefore = (await stroke.boundingBox())!;
  const answerBefore = (await answerText.boundingBox())!;
  const offsetBefore = strokeBefore.y - answerBefore.y;

  await page.getByTestId('mode-read').click();
  await toggle.click();
  await expect(answer).toBeHidden();
  await expect(stroke).toHaveCount(0);

  await toggle.click();
  await expect(answer).toBeVisible();
  await expect(stroke).toHaveCount(1);
  const strokeAfter = (await stroke.boundingBox())!;
  const answerAfter = (await answerText.boundingBox())!;
  expect(Math.abs((strokeAfter.y - answerAfter.y) - offsetBefore)).toBeLessThan(2);
});

test('body strokes inside nested collapsible blocks do not collapse into their ancestor', async ({ page }) => {
  await importHtml(page, collapsibleFile, 'interactive');
  const frame = page.frameLocator('[data-testid="reader-frame"]');
  const toggle = frame.locator('#toggle');
  const answer = frame.locator('#answer');
  const answerBlock = frame.locator('.answer-box');

  await toggle.click();
  await expect(answer).toBeVisible();
  await answerBlock.scrollIntoViewIfNeeded();
  await page.getByTestId('mode-write').click();

  const blockBox = (await answerBlock.boundingBox())!;
  await page.mouse.move(blockBox.x + 24, blockBox.y + 18);
  await page.mouse.down();
  await page.mouse.move(blockBox.x + 140, blockBox.y + 26, { steps: 8 });
  await page.mouse.up();

  const stroke = frame.locator('.studyhtml-stroke-layer [data-stroke-id]');
  await expect(stroke).toHaveCount(1);
  await expect(page.getByTestId('reader-status')).toHaveText('已保存');
  const strokeBefore = (await stroke.boundingBox())!;
  const blockBefore = (await answerBlock.boundingBox())!;
  const offsetBefore = strokeBefore.y - blockBefore.y;

  await page.getByTestId('mode-read').click();
  await toggle.click();
  await expect(answer).toBeHidden();
  await expect(stroke).toHaveCount(0);

  await toggle.click();
  await expect(answer).toBeVisible();
  await expect(stroke).toHaveCount(1);
  const strokeAfter = (await stroke.boundingBox())!;
  const blockAfter = (await answerBlock.boundingBox())!;
  expect(Math.abs((strokeAfter.y - blockAfter.y) - offsetBefore)).toBeLessThan(2);
});

test('existing ancestor-anchored strokes hide when their original position collapses', async ({ page }) => {
  await importHtml(page, collapsibleFile, 'interactive');
  const frame = page.frameLocator('[data-testid="reader-frame"]');
  const toggle = frame.locator('#toggle');
  const answer = frame.locator('#answer');
  const answerBlock = frame.locator('.answer-box');

  await toggle.click();
  await expect(answer).toBeVisible();
  await answerBlock.scrollIntoViewIfNeeded();
  await frame.locator('#answer').evaluate((element) => {
    element.removeAttribute('data-studyhtml-collapsible');
  });
  await page.getByTestId('mode-write').click();

  const blockBox = (await answerBlock.boundingBox())!;
  await page.mouse.move(blockBox.x + 24, blockBox.y + 18);
  await page.mouse.down();
  await page.mouse.move(blockBox.x + 140, blockBox.y + 26, { steps: 8 });
  await page.mouse.up();
  await frame.locator('#answer').evaluate((element) => {
    element.setAttribute('data-studyhtml-collapsible', '');
  });

  const stroke = frame.locator('.studyhtml-stroke-layer [data-stroke-id]');
  await expect(stroke).toHaveCount(1);
  await expect(page.getByTestId('reader-status')).toHaveText('已保存');
  await page.getByTestId('mode-read').click();
  await toggle.click();
  await expect(answer).toBeHidden();
  await expect(stroke).toHaveCount(0);

  await toggle.click();
  await expect(answer).toBeVisible();
  await expect(stroke).toHaveCount(1);
});

test('body strokes in hidden-attribute panels hide without aria-controls', async ({ page }) => {
  await importHtml(page, collapsibleFile, 'interactive');
  const frame = page.frameLocator('[data-testid="reader-frame"]');
  const toggle = frame.locator('#toggle-hidden-answer');
  const panel = frame.locator('#hidden-answer');
  const block = frame.locator('.hidden-answer-box');

  await toggle.click();
  await expect(panel).toBeVisible();
  await block.scrollIntoViewIfNeeded();
  await page.getByTestId('mode-write').click();
  const box = (await block.boundingBox())!;
  await page.mouse.move(box.x + 24, box.y + 18);
  await page.mouse.down();
  await page.mouse.move(box.x + 140, box.y + 26, { steps: 8 });
  await page.mouse.up();

  const stroke = frame.locator('.studyhtml-stroke-layer [data-stroke-id]');
  await expect(stroke).toHaveCount(1);
  await expect(page.getByTestId('reader-status')).toHaveText('已保存');
  await page.getByTestId('mode-read').click();
  await toggle.click();
  await expect(panel).toBeHidden();
  await expect(stroke).toHaveCount(0);
  await toggle.click();
  await expect(panel).toBeVisible();
  await expect(stroke).toHaveCount(1);
});

test('body strokes written outside a collapsed panel keep their offset when it expands', async ({ page }) => {
  await importHtml(page, collapsibleFile, 'interactive');
  const frame = page.frameLocator('[data-testid="reader-frame"]');
  const toggle = frame.locator('#toggle');
  const answer = frame.locator('#answer');
  const outsideBlock = frame.locator('.outside-box');

  await expect(answer).toBeHidden();
  await outsideBlock.scrollIntoViewIfNeeded();
  await page.getByTestId('mode-write').click();

  const blockBox = (await outsideBlock.boundingBox())!;
  await page.mouse.move(blockBox.x + 24, blockBox.y + 18);
  await page.mouse.down();
  await page.mouse.move(blockBox.x + 140, blockBox.y + 26, { steps: 8 });
  await page.mouse.up();

  const stroke = frame.locator('.studyhtml-stroke-layer [data-stroke-id]');
  await expect(stroke).toHaveCount(1);
  await expect(page.getByTestId('reader-status')).toHaveText('已保存');
  const strokeBefore = (await stroke.boundingBox())!;
  const blockBefore = (await outsideBlock.boundingBox())!;
  const offsetBefore = strokeBefore.y - blockBefore.y;

  await page.getByTestId('mode-read').click();
  await toggle.click();
  await expect(answer).toBeVisible();
  await expect(stroke).toHaveCount(1);
  const strokeAfter = (await stroke.boundingBox())!;
  const blockAfter = (await outsideBlock.boundingBox())!;
  expect(Math.abs((strokeAfter.y - blockAfter.y) - offsetBefore)).toBeLessThan(2);

  await page.reload();
  await page.getByRole('button', { name: '打开', exact: true }).first().click();
  await expect(page.getByTestId('reader-status')).toContainText('已保存');
  await expect(stroke).toHaveCount(1);
  const restoredStroke = (await stroke.boundingBox())!;
  const restoredBlock = (await outsideBlock.boundingBox())!;
  expect(Math.abs((restoredStroke.y - restoredBlock.y) - offsetBefore)).toBeLessThan(2);
});

test('existing section-anchored strokes outside a collapsed panel do not stretch on expansion', async ({ page }) => {
  await importHtml(page, collapsibleFile, 'interactive');
  const frame = page.frameLocator('[data-testid="reader-frame"]');
  const toggle = frame.locator('#toggle');
  const answer = frame.locator('#answer');
  const question = frame.locator('#question');

  await expect(answer).toBeHidden();
  await question.scrollIntoViewIfNeeded();
  await page.locator('.document-scroll').evaluate((element) => { element.scrollLeft = 0; });
  await page.getByTestId('mode-write').click();
  await expect.poll(() => frame.locator('body').evaluate(() =>
    (window as Window & { StudyHTMLRuntime?: { getState: () => { settings: { mode: string } } } })
      .StudyHTMLRuntime?.getState().settings.mode,
  )).toBe('write');

  const questionBox = (await question.boundingBox())!;
  const startX = questionBox.x + 12;
  const startY = questionBox.y + 12;
  await page.mouse.move(startX, startY);
  await page.mouse.down();
  await page.mouse.move(startX + 36, startY + 2, { steps: 6 });
  await page.mouse.up();

  const stroke = frame.locator('.studyhtml-stroke-layer [data-stroke-id]');
  await expect(stroke).toHaveCount(1);
  await expect(page.getByTestId('reader-status')).toHaveText('已保存');
  const strokeBefore = (await stroke.boundingBox())!;
  const questionBefore = (await question.boundingBox())!;
  const offsetBefore = strokeBefore.y - questionBefore.y;

  await page.getByTestId('mode-read').click();
  await toggle.click();
  await expect(answer).toBeVisible();
  await expect(stroke).toHaveCount(1);
  const strokeAfter = (await stroke.boundingBox())!;
  const questionAfter = (await question.boundingBox())!;
  expect(Math.abs((strokeAfter.y - questionAfter.y) - offsetBefore)).toBeLessThan(2);
});

test('body stroke layer is positioned inside the document content', async ({ page }) => {
  await importHtml(page, staticFile);
  await page.getByTestId('mode-write').click();
  const overlay = page.frameLocator('[data-testid="reader-frame"]').locator('.studyhtml-stroke-layer');
  await expect(overlay).toHaveCount(1);

  const layout = await overlay.evaluate((element) => {
    const parent = element.parentElement;
    return {
      position: getComputedStyle(element).position,
      parentIsContent: Boolean(parent?.matches('main .page, main, article, [data-study-root], body')),
    };
  });

  expect(layout).toEqual({ position: 'absolute', parentIsContent: true });
});

test('body stroke overlay shrinks with collapsed content instead of preserving stale scroll height', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('file-input').setInputFiles({
    name: 'overlay-shrink.html',
    mimeType: 'text/html',
    buffer: Buffer.from(`<!doctype html><html><head><title>Overlay shrink</title>
      <style>body{margin:0}main{padding:24px}#answer{height:1600px}#outside{height:80px}</style>
      </head><body><main><h1>Overlay shrink</h1><p id="outside">Outside block</p>
      <button id="toggle" type="button" aria-controls="answer" aria-expanded="false">Toggle</button>
      <div id="answer" hidden></div></main>
      <script>document.getElementById('toggle').addEventListener('click',function(){var panel=document.getElementById('answer');var open=this.getAttribute('aria-expanded')==='true';this.setAttribute('aria-expanded',String(!open));panel.hidden=open;});</script>
      </body></html>`),
  });
  await page.getByRole('button', { name: '信任并启用交互' }).click();
  await expect(page.getByTestId('reader-status')).toContainText('已保存');
  const frame = page.frameLocator('[data-testid="reader-frame"]');
  const toggle = frame.locator('#toggle');
  const outside = frame.locator('#outside');
  const overlay = frame.locator('.studyhtml-stroke-layer');

  await toggle.click();
  await expect(frame.locator('#answer')).toBeVisible();
  await outside.scrollIntoViewIfNeeded();
  await page.getByTestId('mode-write').click();
  const box = (await outside.boundingBox())!;
  await page.mouse.move(box.x + 12, box.y + 12);
  await page.mouse.down();
  await page.mouse.move(box.x + 90, box.y + 18, { steps: 6 });
  await page.mouse.up();
  await expect(overlay.locator('[data-stroke-id]')).toHaveCount(1);
  await expect(page.getByTestId('reader-status')).toHaveText('已保存');

  const expandedHeight = await overlay.evaluate((element) => element.getBoundingClientRect().height);
  await page.getByTestId('mode-read').click();
  await toggle.click();
  await expect(frame.locator('#answer')).toBeHidden();
  await expect.poll(() => overlay.evaluate((element) => element.getBoundingClientRect().height)).toBeLessThan(expandedHeight - 1000);
  const collapsed = await frame.locator('main').evaluate((element) => {
    const overlayElement = element.querySelector('.studyhtml-stroke-layer') as SVGSVGElement;
    return {
      contentHeight: element.getBoundingClientRect().height,
      contentScrollHeight: element.scrollHeight,
      overlayHeight: overlayElement.getBoundingClientRect().height,
    };
  });
  expect(Math.abs(collapsed.overlayHeight - collapsed.contentHeight)).toBeLessThanOrEqual(1);
  expect(collapsed.overlayHeight).toBeLessThanOrEqual(collapsed.contentScrollHeight + 1);

  await page.setViewportSize({ width: 834, height: 1112 });
  await expect.poll(() => overlay.evaluate((element) => {
    const parent = element.parentElement!;
    return Math.abs(element.getBoundingClientRect().width - parent.clientWidth);
  })).toBeLessThanOrEqual(1);
});

test('empty body overlay also follows content shrinkage and orientation changes', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('file-input').setInputFiles({
    name: 'empty-overlay-shrink.html',
    mimeType: 'text/html',
    buffer: Buffer.from(`<!doctype html><html><head><title>Empty overlay</title>
      <style>body{margin:0}main{padding:24px}#answer{height:1200px}</style>
      </head><body><main><h1>Empty overlay</h1>
      <button id="toggle" type="button" aria-controls="answer" aria-expanded="false">Toggle</button>
      <div id="answer" hidden></div></main>
      <script>document.getElementById('toggle').addEventListener('click',function(){var panel=document.getElementById('answer');var open=this.getAttribute('aria-expanded')==='true';this.setAttribute('aria-expanded',String(!open));panel.hidden=open;});</script>
      </body></html>`),
  });
  await page.getByRole('button', { name: '信任并启用交互' }).click();
  await expect(page.getByTestId('reader-status')).toContainText('已保存');
  const frame = page.frameLocator('[data-testid="reader-frame"]');
  const overlay = frame.locator('.studyhtml-stroke-layer');
  await frame.locator('#toggle').click();
  await page.getByTestId('mode-write').click();
  await expect(overlay).toHaveCount(1);
  const expandedHeight = await overlay.evaluate((element) => element.getBoundingClientRect().height);
  await page.getByTestId('mode-read').click();
  await frame.locator('#toggle').click();
  await expect.poll(() => overlay.evaluate((element) => element.getBoundingClientRect().height)).toBeLessThan(expandedHeight - 900);
  await page.setViewportSize({ width: 834, height: 1112 });
  await expect.poll(() => overlay.evaluate((element) => {
    const parent = element.parentElement!;
    return Math.abs(element.getBoundingClientRect().width - parent.clientWidth);
  })).toBeLessThanOrEqual(1);
});

test('body strokes scroll natively when animation-frame rerendering is suspended', async ({ page }) => {
  await importHtml(page, staticFile);
  await page.getByTestId('mode-write').click();
  const frame = page.frames().find((item) => item !== page.mainFrame());
  expect(frame).toBeTruthy();

  await frame!.evaluate(() => {
    const target = document.querySelector('#paragraph')!;
    const rect = target.getBoundingClientRect();
    const base = {
      bubbles: true,
      cancelable: true,
      pointerId: 11,
      pointerType: 'pen',
      isPrimary: true,
      pressure: 0.65,
      clientX: rect.left + 20,
      clientY: rect.top + 10,
    };
    target.dispatchEvent(new PointerEvent('pointerdown', base));
    target.dispatchEvent(new PointerEvent('pointermove', { ...base, clientX: base.clientX + 50 }));
    target.dispatchEvent(new PointerEvent('pointerup', { ...base, clientX: base.clientX + 50 }));
  });

  const frameLocator = page.frameLocator('[data-testid="reader-frame"]');
  const stroke = frameLocator.locator('.studyhtml-stroke-layer [data-stroke-id]').first();
  const paragraph = frameLocator.locator('#paragraph');
  await expect(stroke).toHaveCount(1);
  const strokeBefore = (await stroke.boundingBox())!;
  const paragraphBefore = (await paragraph.boundingBox())!;
  const offsetBefore = strokeBefore.y - paragraphBefore.y;

  await frame!.evaluate(() => {
    window.requestAnimationFrame = () => 0;
    window.scrollTo(0, 240);
  });

  const strokeAfter = (await stroke.boundingBox())!;
  const paragraphAfter = (await paragraph.boundingBox())!;
  expect(Math.abs((strokeAfter.y - paragraphAfter.y) - offsetBefore)).toBeLessThan(2);
});

test('eraser size is adjustable and its cursor is visible in the document', async ({ page }) => {
  await importHtml(page, staticFile);
  await page.getByTestId('mode-write').click();
  const start = await drawStroke(page, '[data-testid="reader-frame"]');
  expect(start).toBeTruthy();
  await expect(page.getByTestId('reader-status')).toHaveText('已保存');

  await page.getByTestId('tool-eraser').click();
  await page.getByLabel('橡皮大小').fill('80');
  await page.mouse.move(start!.startX + 25, start!.startY);
  const frame = page.frameLocator('[data-testid="reader-frame"]');
  await expect(frame.locator('.studyhtml-eraser-cursor')).toBeVisible();
  await page.mouse.down();
  await page.mouse.up();
  await expect(frame.locator('.studyhtml-stroke-layer [data-stroke-id]')).toHaveCount(0);
});

test('body eraser hits strokes after the document has scrolled', async ({ page }) => {
  await importHtml(page, staticFile);
  await page.getByTestId('mode-write').click();
  const frame = page.frames().find((item) => item !== page.mainFrame());
  expect(frame).toBeTruthy();

  await frame!.evaluate(() => {
    const target = document.querySelector('#paragraph')!;
    const rect = target.getBoundingClientRect();
    const base = {
      bubbles: true,
      cancelable: true,
      pointerId: 12,
      pointerType: 'pen',
      isPrimary: true,
      pressure: 0.65,
      clientX: rect.left + 20,
      clientY: rect.top + 10,
    };
    target.dispatchEvent(new PointerEvent('pointerdown', base));
    target.dispatchEvent(new PointerEvent('pointermove', { ...base, clientX: base.clientX + 50 }));
    target.dispatchEvent(new PointerEvent('pointerup', { ...base, clientX: base.clientX + 50 }));
  });

  const frameLocator = page.frameLocator('[data-testid="reader-frame"]');
  const stroke = frameLocator.locator('.studyhtml-stroke-layer [data-stroke-id]').first();
  const paragraph = frameLocator.locator('#paragraph');
  await expect(stroke).toHaveCount(1);

  await page.getByTestId('tool-eraser').click();
  await page.getByLabel('橡皮大小').fill('8');
  await frame!.evaluate(() => window.scrollTo(0, 60));

  const paragraphAfter = (await paragraph.boundingBox())!;
  await page.mouse.move(paragraphAfter.x + 20, paragraphAfter.y + 10);
  await page.mouse.down();
  await page.mouse.up();

  await expect(stroke).toHaveCount(0);
});

test('note pages follow outline selection and remain isolated after reload', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await importHtml(page, staticFile);
  await page.getByTestId('toggle-toc').click();
  await expect(page.getByTestId('toc-panel')).toBeVisible();
  await page.getByTestId('surface-note').click();
  await page.getByTestId('mode-write').click();
  await expect(page.getByTestId('note-page-select')).toBeVisible();
  await drawStroke(page, '.note-canvas');
  await expect(page.locator('.note-canvas [data-stroke-id]')).toHaveCount(1);
  await expect(page.getByTestId('reader-status')).toHaveText('已保存');

  await page.getByRole('button', { name: '第二节：分页笔记', exact: true }).click();
  await expect(page.locator('.note-canvas [data-stroke-id]')).toHaveCount(0);
  await drawStroke(page, '.note-canvas');
  await expect(page.locator('.note-canvas [data-stroke-id]')).toHaveCount(1);
  await expect(page.getByTestId('reader-status')).toHaveText('已保存');

  await page.getByTestId('note-page-select').selectOption({ label: '静态隔离测试' });
  await expect(page.locator('.note-canvas [data-stroke-id]')).toHaveCount(1);

  await page.reload();
  await page.getByRole('button', { name: '打开', exact: true }).first().click();
  await expect(page.getByTestId('reader-status')).toContainText('已保存');
  await page.getByTestId('surface-note').click();
  await page.getByTestId('note-page-select').selectOption({ label: '静态隔离测试' });
  await expect(page.locator('.note-canvas [data-stroke-id]')).toHaveCount(1);
  await page.getByTestId('note-page-select').selectOption({ label: '第二节：分页笔记' });
  await expect(page.locator('.note-canvas [data-stroke-id]')).toHaveCount(1);
});

test('new body strokes follow anchor width and font-size changes', async ({ page }) => {
  await importHtml(page, staticFile);
  await page.getByTestId('mode-write').click();
  const frame = page.frameLocator('[data-testid="reader-frame"]');
  const paragraph = frame.locator('#paragraph');
  const before = (await paragraph.boundingBox())!;

  await page.mouse.move(before.x + before.width * 0.25, before.y + before.height * 0.5);
  await page.mouse.down();
  await page.mouse.move(before.x + before.width * 0.4, before.y + before.height * 0.55, { steps: 6 });
  await page.mouse.up();
  await expect(page.getByTestId('reader-status')).toHaveText('已保存');

  const coordinateSpace = await frame.locator('body').evaluate(() =>
    (window as Window & { StudyHTMLRuntime?: { getState: () => { strokes: Array<{ coordinateSpace: string }> } } })
      .StudyHTMLRuntime?.getState().strokes[0]?.coordinateSpace,
  );
  expect(coordinateSpace).toBe('body-anchor-relative-v2');

  await frame.locator('#paragraph').evaluate((element) => {
    const paragraph = element as HTMLElement;
    paragraph.style.width = '55%';
    paragraph.style.fontSize = '32px';
    paragraph.style.lineHeight = '1.4';
    window.dispatchEvent(new Event('resize'));
  });

  const stroke = frame.locator('.studyhtml-stroke-layer [data-stroke-id]').first();
  await expect.poll(async () => {
    const paragraphAfter = (await paragraph.boundingBox())!;
    return {
      widthChanged: paragraphAfter.width < before.width * 0.7,
      heightChanged: paragraphAfter.height > before.height * 1.5,
    };
  }).toEqual({
    widthChanged: true,
    heightChanged: true,
  });
  await expect.poll(async () => {
    const geometry = await stroke.evaluate((element) => {
      const path = element.querySelector('path')!;
      const match = /^M([-\d.]+),([-\d.]+)/.exec(path.getAttribute('d') || '');
      const rect = document.querySelector('#paragraph')!.getBoundingClientRect();
      const contentRect = document.querySelector('main')!.getBoundingClientRect();
      return {
        startX: match ? Number(match[1]) : Number.NaN,
        startY: match ? Number(match[2]) : Number.NaN,
        paragraphX: rect.x - contentRect.left,
        paragraphY: rect.y - contentRect.top,
        paragraphWidth: rect.width,
        paragraphHeight: rect.height,
      };
    });
    return {
      x: Math.abs(geometry.startX - (geometry.paragraphX + geometry.paragraphWidth * 0.25)) < 3,
      y: Math.abs(geometry.startY - (geometry.paragraphY + geometry.paragraphHeight * 0.5)) < 4,
    };
  }).toEqual({ x: true, y: true });
});

test('active body drawing reuses committed stroke nodes', async ({ page }) => {
  await importHtml(page, staticFile);
  await page.getByTestId('mode-write').click();
  const frame = page.frameLocator('[data-testid="reader-frame"]');
  const paragraph = frame.locator('#paragraph');
  const box = (await paragraph.boundingBox())!;

  await page.mouse.move(box.x + 20, box.y + 10);
  await page.mouse.down();
  await page.mouse.move(box.x + 70, box.y + 14, { steps: 5 });
  await page.mouse.up();
  await expect(frame.locator('.studyhtml-stroke-layer [data-stroke-id]')).toHaveCount(1);

  await frame.locator('body').evaluate(() => {
    const layer = document.querySelector('.studyhtml-stroke-layer');
    (window as Window & { __committedStroke?: Element | null }).__committedStroke = layer?.firstElementChild || null;
  });
  await page.mouse.move(box.x + 30, box.y + 24);
  await page.mouse.down();
  await page.mouse.move(box.x + 90, box.y + 28, { steps: 5 });

  await expect.poll(() => frame.locator('body').evaluate(() => {
    const committed = (window as Window & { __committedStroke?: Element | null }).__committedStroke;
    return Boolean(committed?.isConnected && committed.parentElement?.classList.contains('studyhtml-stroke-layer'));
  })).toBe(true);

  await page.mouse.up();
});

test('body pointercancel discards the active stroke without persisting it', async ({ page }) => {
  await importHtml(page, staticFile);
  await page.getByTestId('mode-write').click();
  const frame = page.frameLocator('[data-testid="reader-frame"]');
  const paragraph = frame.locator('#paragraph');
  const box = (await paragraph.boundingBox())!;

  await page.mouse.move(box.x + 20, box.y + 10);
  await page.mouse.down();
  await page.mouse.move(box.x + 80, box.y + 16, { steps: 5 });
  await paragraph.dispatchEvent('pointercancel', {
    pointerId: 1,
    pointerType: 'mouse',
    isPrimary: true,
    clientX: box.x + 80,
    clientY: box.y + 16,
  });
  await page.mouse.up();

  await expect(frame.locator('.studyhtml-stroke-layer [data-stroke-id]')).toHaveCount(0);
  expect(await frame.locator('body').evaluate(() =>
    (window as Window & { StudyHTMLRuntime?: { getState: () => { strokes: unknown[] } } })
      .StudyHTMLRuntime?.getState().strokes.length,
  )).toBe(0);
});

test('body undo and redo persist the same stroke history', async ({ page }) => {
  await importHtml(page, staticFile);
  await page.getByTestId('mode-write').click();
  const frame = page.frameLocator('[data-testid="reader-frame"]');
  const box = (await frame.locator('#paragraph').boundingBox())!;

  await page.mouse.move(box.x + 20, box.y + 10);
  await page.mouse.down();
  await page.mouse.move(box.x + 90, box.y + 16, { steps: 6 });
  await page.mouse.up();
  await expect(frame.locator('.studyhtml-stroke-layer [data-stroke-id]')).toHaveCount(1);
  await expect(page.getByTestId('reader-status')).toHaveText('已保存');

  await page.getByRole('button', { name: '撤销', exact: true }).click();
  await expect(frame.locator('.studyhtml-stroke-layer [data-stroke-id]')).toHaveCount(0);
  await expect(page.getByTestId('reader-status')).toHaveText('已保存');
  await page.getByRole('button', { name: '重做', exact: true }).click();
  await expect(frame.locator('.studyhtml-stroke-layer [data-stroke-id]')).toHaveCount(1);
  await expect(page.getByTestId('reader-status')).toHaveText('已保存');

  await page.reload();
  await page.getByRole('button', { name: '打开', exact: true }).first().click();
  await expect(page.getByTestId('reader-status')).toContainText('已保存');
  await expect(
    page.frameLocator('[data-testid="reader-frame"]').locator('.studyhtml-stroke-layer [data-stroke-id]'),
  ).toHaveCount(1);
});

test('manual note-page selection is restored after refresh', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await importHtml(page, staticFile);
  await page.getByTestId('toggle-toc').click();
  await expect(page.getByTestId('toc-panel')).toBeVisible();
  await page.getByTestId('surface-note').click();
  await page.getByTestId('mode-write').click();
  await page.getByTestId('note-page-select').selectOption({ label: '第二节：分页笔记' });
  await drawStroke(page, '.note-canvas');
  await expect(page.locator('.note-canvas [data-stroke-id]')).toHaveCount(1);
  await expect(page.getByTestId('reader-status')).toHaveText('已保存');

  await page.reload();
  await page.getByRole('button', { name: '打开', exact: true }).first().click();
  await expect(page.getByTestId('reader-status')).toContainText('已保存');
  await page.getByTestId('surface-note').click();
  await expect(page.getByTestId('note-page-select')).toHaveValue(/:section-two$/);
  await expect(page.locator('.note-canvas [data-stroke-id]')).toHaveCount(1);
});

test('stroke write failure rolls back the runtime and blocks unsaved navigation', async ({ page }) => {
  await page.addInitScript(() => {
    const originalAdd = IDBObjectStore.prototype.add;
    IDBObjectStore.prototype.add = function (...args: Parameters<IDBObjectStore['add']>) {
      if (this.name === 'strokes') throw new DOMException('Simulated quota failure', 'QuotaExceededError');
      return originalAdd.apply(this, args);
    };
  });
  await importHtml(page, staticFile);
  await page.getByTestId('mode-write').click();
  const frame = page.frameLocator('[data-testid="reader-frame"]');
  const box = (await frame.locator('#paragraph').boundingBox())!;

  await page.mouse.move(box.x + 20, box.y + 10);
  await page.mouse.down();
  await page.mouse.move(box.x + 90, box.y + 16, { steps: 6 });
  await page.mouse.up();

  await expect(page.getByTestId('reader-status')).toHaveText('保存失败');
  await expect(frame.locator('.studyhtml-stroke-layer [data-stroke-id]')).toHaveCount(0);
  await page.getByRole('button', { name: '返回资料库' }).click();
  await expect(page.getByTestId('reader-page')).toBeVisible();
});

test('body write failure rolls back only the failed stroke and preserves undo history', async ({ page }) => {
  await page.addInitScript(() => {
    const originalAdd = IDBObjectStore.prototype.add;
    let strokeWrites = 0;
    IDBObjectStore.prototype.add = function (...args: Parameters<IDBObjectStore['add']>) {
      if (this.name === 'strokes') {
        strokeWrites += 1;
        if (strokeWrites === 2) throw new DOMException('Simulated body quota failure', 'QuotaExceededError');
      }
      return originalAdd.apply(this, args);
    };
  });
  await importHtml(page, staticFile);
  await page.getByTestId('mode-write').click();
  const frame = page.frameLocator('[data-testid="reader-frame"]');
  const box = (await frame.locator('#paragraph').boundingBox())!;

  await page.mouse.move(box.x + 20, box.y + 10);
  await page.mouse.down();
  await page.mouse.move(box.x + 80, box.y + 16, { steps: 5 });
  await page.mouse.up();
  await expect(frame.locator('.studyhtml-stroke-layer [data-stroke-id]')).toHaveCount(1);
  await expect(page.getByTestId('reader-status')).toHaveText('已保存');

  await page.mouse.move(box.x + 30, box.y + 28);
  await page.mouse.down();
  await page.mouse.move(box.x + 90, box.y + 34, { steps: 5 });
  await page.mouse.up();
  await expect(page.getByTestId('reader-status')).toHaveText('保存失败');
  await expect(frame.locator('.studyhtml-stroke-layer [data-stroke-id]')).toHaveCount(1);

  await page.getByRole('button', { name: '撤销', exact: true }).click();
  await expect(frame.locator('.studyhtml-stroke-layer [data-stroke-id]')).toHaveCount(0);
  await expect(page.getByTestId('reader-status')).toHaveText('已保存');
  await page.getByRole('button', { name: '重做', exact: true }).click();
  await expect(frame.locator('.studyhtml-stroke-layer [data-stroke-id]')).toHaveCount(1);
  await expect(page.getByTestId('reader-status')).toHaveText('已保存');
});

test('failed body deletion restores the stroke and preserves undo history', async ({ page }) => {
  await page.addInitScript(() => {
    const originalDelete = IDBObjectStore.prototype.delete;
    let failed = false;
    const failOnce = () => {
      if (failed) return false;
      failed = true;
      throw new DOMException('Simulated delete failure', 'QuotaExceededError');
    };
    IDBObjectStore.prototype.delete = function (...args: Parameters<IDBObjectStore['delete']>) {
      if (this.name === 'strokes' && failOnce()) return undefined as never;
      return originalDelete.apply(this, args);
    };
  });
  await importHtml(page, staticFile);
  await page.getByTestId('mode-write').click();
  const start = await drawStroke(page, '[data-testid="reader-frame"]');
  const frame = page.frameLocator('[data-testid="reader-frame"]');
  const strokes = frame.locator('.studyhtml-stroke-layer [data-stroke-id]');
  await expect(strokes).toHaveCount(1);
  await expect(page.getByTestId('reader-status')).toHaveText('已保存');

  await page.getByTestId('tool-eraser').click();
  await page.getByLabel('橡皮大小').fill('80');
  await page.mouse.move(start!.startX + 25, start!.startY);
  await page.mouse.down();
  await page.mouse.up();

  await expect(page.getByTestId('reader-status')).toHaveText('保存失败');
  await expect(strokes).toHaveCount(1);
  await page.getByRole('button', { name: '撤销', exact: true }).click();
  await expect(strokes).toHaveCount(0);
  await expect(page.getByTestId('reader-status')).toHaveText('已保存');
});

test('note write failure rolls back only the failed stroke and preserves undo history', async ({ page }) => {
  await page.addInitScript(() => {
    const originalAdd = IDBObjectStore.prototype.add;
    let strokeWrites = 0;
    IDBObjectStore.prototype.add = function (...args: Parameters<IDBObjectStore['add']>) {
      if (this.name === 'strokes') {
        strokeWrites += 1;
        if (strokeWrites === 2) throw new DOMException('Simulated note quota failure', 'QuotaExceededError');
      }
      return originalAdd.apply(this, args);
    };
  });
  await importHtml(page, staticFile);
  await page.getByTestId('mode-write').click();
  await page.getByTestId('surface-note').click();
  await openNotesIfDrawer(page);
  await drawStroke(page, '.note-canvas');
  await expect(page.locator('.note-canvas [data-stroke-id]')).toHaveCount(1);
  await expect(page.getByTestId('reader-status')).toHaveText('已保存');

  await drawStroke(page, '.note-canvas');
  await expect(page.getByTestId('reader-status')).toHaveText('保存失败');
  await expect(page.locator('.note-canvas [data-stroke-id]')).toHaveCount(1);

  const closeDrawer = page.getByRole('button', { name: '关闭抽屉' });
  if (await closeDrawer.isVisible()) await closeDrawer.click();
  await page.getByRole('button', { name: '撤销', exact: true }).click();
  await expect(page.locator('.note-canvas [data-stroke-id]')).toHaveCount(0);
  await expect(page.getByTestId('reader-status')).toHaveText('已保存');
  await page.getByRole('button', { name: '重做', exact: true }).click();
  await expect(page.locator('.note-canvas [data-stroke-id]')).toHaveCount(1);
  await expect(page.getByTestId('reader-status')).toHaveText('已保存');
});
