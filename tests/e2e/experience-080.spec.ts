import { expect, test, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { countRedStrokePixels, decodePng } from './png-pixels';

const workspace = process.cwd();
const occlusionFixture = path.join(workspace, 'tests/fixtures/occlusion-writing.html');
const largeContinuousFixture = path.join(workspace, 'tests/fixtures/large-continuous.html');
const routedFixture = path.join(workspace, 'tests/fixtures/routed.html');

type RuntimeState = {
  ready: boolean;
  runtimeVersion: string;
  routeId: string | null;
  settings: {
    mode: string;
    tool: string;
    penStraightLine?: boolean;
    highlighterStraightLine?: boolean;
  };
  strokes: Array<{
    id: string;
    tool: string;
    routeId?: string;
    points: Array<{ x: number; y: number; pressure: number; anchor?: string }>;
  }>;
};

async function importFixture(page: Page, filePath: string, trust: 'safe' | 'interactive' = 'interactive') {
  await page.goto('/');
  await page.getByTestId('file-input').setInputFiles(filePath);
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.getByTestId(trust === 'safe' ? 'trust-safe' : 'trust-interactive').click();
  await expect(page.getByTestId('reader-page')).toBeVisible();
  await expect(page.getByTestId('reader-status')).toContainText('已保存', { timeout: 30_000 });
}

async function getRuntimeState(page: Page): Promise<RuntimeState> {
  return page.frameLocator('[data-testid="reader-frame"]').locator('body').evaluate(() =>
    (window as unknown as Window & { StudyHTMLRuntime: { getState: () => RuntimeState } }).StudyHTMLRuntime.getState(),
  );
}

async function drawCurvedLine(page: Page, box: { x: number; y: number; width: number; height: number }, sx: number, sy: number, ex: number, ey: number) {
  const startX = box.x + box.width * sx;
  const startY = box.y + box.height * sy;
  const endX = box.x + box.width * ex;
  const endY = box.y + box.height * ey;
  await page.mouse.move(startX, startY);
  await page.mouse.down();
  for (let i = 1; i <= 8; i += 1) {
    const t = i / 8;
    const wave = Math.sin(t * Math.PI) * 32;
    await page.mouse.move(startX + (endX - startX) * t, startY + (endY - startY) * t + wave);
  }
  await page.mouse.move(endX, endY);
  await page.mouse.up();
}

async function exportDiagnostics(page: Page) {
  const downloadPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: '导出 JSON' }).click();
  const download = await downloadPromise;
  const filePath = await download.path();
  return JSON.parse(await readFile(filePath!, 'utf8')) as {
    counters: Record<string, number>;
    timings: Record<string, { count: number; totalMs: number; maxMs: number; lastMs: number }>;
    runtimeSnapshots: Array<{ counters?: Record<string, number>; timings?: Record<string, { count: number; totalMs: number; maxMs: number }> }>;
  };
}

test('P0: opaque fixed and sticky headers clip scrolled body strokes without deleting data', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await importFixture(page, occlusionFixture, 'interactive');
  const frame = page.frameLocator('[data-testid="reader-frame"]');

  await page.getByTestId('mode-write').click();
  await expect.poll(async () => (await getRuntimeState(page)).settings.mode).toBe('write');

  // Draw on ordinary paragraph below the sticky banner.
  const paraBox = await frame.locator('#para-normal').boundingBox();
  expect(paraBox).not.toBeNull();
  await drawCurvedLine(page, paraBox!, 0.15, 0.4, 0.75, 0.5);
  await expect(page.getByTestId('reader-status')).toHaveText('已保存');
  await expect.poll(async () => (await getRuntimeState(page)).strokes.length).toBe(1);

  const beforeScrollPoints = (await getRuntimeState(page)).strokes[0].points.length;

  // Verify red stroke pixels are genuinely visible before scrolling under headers.
  const preScrollPng = decodePng(await page.screenshot({
    clip: {
      x: Math.max(0, paraBox!.x + 10),
      y: Math.max(0, paraBox!.y + 5),
      width: Math.max(40, paraBox!.width - 20),
      height: Math.max(30, paraBox!.height - 10),
    },
  }));
  expect(countRedStrokePixels(preScrollPng)).toBeGreaterThan(20);

  // Compositor stacking order places the stroke overlay strictly below fixed (100) and sticky (80) headers.
  const overlayZ = await frame.locator('.studyhtml-stroke-layer').evaluate((el) => Number((el as HTMLElement).style.zIndex));
  expect(overlayZ).toBeGreaterThanOrEqual(2);
  expect(overlayZ).toBeLessThan(80);

  // Scroll the paragraph behind the fixed/sticky headers.
  const scrollTargetY = await frame.locator('#para-normal').evaluate((el) => {
    const top = el.getBoundingClientRect().top + window.scrollY;
    return Math.max(0, top - 16);
  });
  await frame.locator('body').evaluate((_body, y) => window.scrollTo(0, y), scrollTargetY);
  await page.waitForTimeout(200);

  // True pixel-level assertion: opaque fixed header has ZERO red stroke bleed-through.
  const headerBox = await frame.locator('#fixed-header').boundingBox();
  expect(headerBox).not.toBeNull();
  const headerPng = decodePng(await page.screenshot({
    clip: {
      x: headerBox!.x + 40,
      y: headerBox!.y + 10,
      width: Math.max(40, headerBox!.width - 240),
      height: Math.max(20, headerBox!.height - 20),
    },
  }));
  expect(countRedStrokePixels(headerPng)).toBe(0);

  // Also test the semi-transparent header case (compositor blends rgba(26, 77, 143, 0.75) naturally — zero pure-red bleed).
  await frame.locator('#fixed-header').evaluate((el) => {
    (el as HTMLElement).style.background = 'rgba(26, 77, 143, 0.75)';
  });
  await page.waitForTimeout(100);
  const semiPng = decodePng(await page.screenshot({
    clip: {
      x: headerBox!.x + 40,
      y: headerBox!.y + 10,
      width: Math.max(40, headerBox!.width - 240),
      height: Math.max(20, headerBox!.height - 20),
    },
  }));
  expect(countRedStrokePixels(semiPng)).toBe(0);
  await frame.locator('#fixed-header').evaluate((el) => {
    (el as HTMLElement).style.background = '#1a4d8f';
  });
  await page.waitForTimeout(100);

  // Verify data was not modified or truncated.
  const midScrollState = await getRuntimeState(page);
  expect(midScrollState.strokes).toHaveLength(1);
  expect(midScrollState.strokes[0].points).toHaveLength(beforeScrollPoints);

  // Scroll back to top and confirm stroke is still intact and visibly red.
  await frame.locator('body').evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(200);
  await expect(frame.locator('.studyhtml-stroke-layer [data-stroke-id]')).toHaveCount(1);
  const restoredPng = decodePng(await page.screenshot({
    clip: {
      x: Math.max(0, paraBox!.x + 10),
      y: Math.max(0, paraBox!.y + 5),
      width: Math.max(40, paraBox!.width - 20),
      height: Math.max(30, paraBox!.height - 10),
    },
  }));
  expect(countRedStrokePixels(restoredPng)).toBeGreaterThan(20);
  const afterScrollState = await getRuntimeState(page);
  expect(afterScrollState.strokes[0].points).toHaveLength(beforeScrollPoints);

  // Switch to read mode and confirm header button still operates normally.
  await page.getByTestId('mode-read').click();
  await expect.poll(async () => (await getRuntimeState(page)).settings.mode).toBe('read');
  await frame.locator('#header-action-btn').click();
  await expect(frame.locator('#header-action-count')).toHaveText('1');
});

test('P1: special content regions are writable while no-annotation and occluders are rejected with diagnostics', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await importFixture(page, occlusionFixture, 'interactive');
  const frame = page.frameLocator('[data-testid="reader-frame"]');

  await page.getByTestId('open-reader-diagnostics').click();
  await page.getByRole('button', { name: '开始记录' }).click();
  await page.getByRole('button', { name: '关闭诊断' }).click();

  await page.getByTestId('mode-write').click();
  await expect.poll(async () => (await getRuntimeState(page)).settings.mode).toBe('write');

  const writableSelectors = [
    '#para-normal',
    '#card-text',
    '#formula-block',
    '#diagram-svg',
    '#diagram-canvas',
    '#inline-img',
  ];

  let expectedCount = 0;
  for (const selector of writableSelectors) {
    const loc = frame.locator(selector);
    await loc.scrollIntoViewIfNeeded();
    await page.waitForTimeout(150);
    const box = await loc.boundingBox();
    expect(box, `boundingBox for ${selector}`).not.toBeNull();
    // Draw in the lower half to avoid overlapping sticky/fixed headers.
    await drawCurvedLine(page, box!, 0.25, 0.55, 0.65, 0.65);
    expectedCount += 1;
    await expect.poll(async () => (await getRuntimeState(page)).strokes.length, { message: `after ${selector}` })
      .toBe(expectedCount);
  }

  // Attempt to write on explicit data-studyhtml-no-annotation area -> must be rejected.
  const noAnn = frame.locator('#no-ann-paragraph');
  await noAnn.scrollIntoViewIfNeeded();
  await page.waitForTimeout(150);
  const noAnnBox = await noAnn.boundingBox();
  expect(noAnnBox).not.toBeNull();
  await drawCurvedLine(page, noAnnBox!, 0.2, 0.5, 0.7, 0.5);
  await page.waitForTimeout(150);
  expect((await getRuntimeState(page)).strokes).toHaveLength(expectedCount);

  // Attempt to write directly on the fixed topbar -> must be rejected by occluder guard.
  const headerBox = await frame.locator('#fixed-header').boundingBox();
  expect(headerBox).not.toBeNull();
  await drawCurvedLine(page, headerBox!, 0.2, 0.5, 0.5, 0.5);
  await page.waitForTimeout(150);
  expect((await getRuntimeState(page)).strokes).toHaveLength(expectedCount);

  // Wait for the periodic runtime snapshot to arrive before stopping recording.
  await page.waitForTimeout(1100);
  await page.getByTestId('open-reader-diagnostics').click();
  await page.getByRole('button', { name: '停止记录' }).click();
  const report = await exportDiagnostics(page);
  const lastRuntimeCounters = [...report.runtimeSnapshots].reverse().find((s) => s.counters)?.counters || {};
  expect(lastRuntimeCounters['hw-pointerdown']).toBeGreaterThanOrEqual(expectedCount + 2);
  expect(lastRuntimeCounters['hw-accepted']).toBe(expectedCount);
  expect(lastRuntimeCounters['hw-commit']).toBe(expectedCount);
  expect(lastRuntimeCounters['hw-reject-no-annotation']).toBeGreaterThanOrEqual(1);
  expect(lastRuntimeCounters['hw-reject-occluder']).toBeGreaterThanOrEqual(1);
  expect(report.counters['hw-save-ok']).toBe(expectedCount);
});

test('P1: large continuous document uses instant jump for far TOC navigation and records nav timings', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await importFixture(page, largeContinuousFixture, 'interactive');
  const frame = page.frameLocator('[data-testid="reader-frame"]');
  await expect(frame.locator('#heading-80')).toBeAttached({ timeout: 15_000 });

  await page.getByTestId('open-reader-diagnostics').click();
  await page.getByRole('button', { name: '开始记录' }).click();
  await page.getByRole('button', { name: '关闭诊断' }).click();

  await page.getByTestId('toggle-toc').click();
  await expect(page.getByTestId('toc-panel')).toBeVisible();
  const started = Date.now();
  await page.locator('.toc-item').filter({ hasText: '第 80 节' }).click();
  await expect.poll(async () => frame.locator('body').evaluate(() => window.scrollY)).toBeGreaterThan(10000);
  const elapsedMs = Date.now() - started;
  expect(elapsedMs).toBeLessThan(2000);

  await page.waitForTimeout(1100);
  await page.getByTestId('open-reader-diagnostics').click();
  await page.getByRole('button', { name: '停止记录' }).click();
  const report = await exportDiagnostics(page);
  expect(report.timings['nav-click-to-send']?.count).toBeGreaterThanOrEqual(1);
  const lastRuntimeTimings = [...report.runtimeSnapshots].reverse().find((s) => s.timings)?.timings || {};
  expect(lastRuntimeTimings['nav-scroll']?.count).toBeGreaterThanOrEqual(1);
});

test('P2: straight-line mode works independently for pen and highlighter across body, notes, undo/redo, and reload', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await importFixture(page, occlusionFixture, 'interactive');
  const frame = page.frameLocator('[data-testid="reader-frame"]');

  await page.getByTestId('mode-write').click();
  await expect.poll(async () => (await getRuntimeState(page)).settings.mode).toBe('write');

  // Default: both pen and highlighter are freehand.
  const straightToggle = page.getByTestId('toggle-straight-line');
  await expect(straightToggle).toHaveAttribute('aria-pressed', 'false');

  // Enable straight-line ONLY for highlighter.
  await page.getByTestId('tool-highlighter').click();
  await straightToggle.click();
  await expect(straightToggle).toHaveAttribute('aria-pressed', 'true');

  // Switch back to pen -> must still be freehand.
  await page.getByTestId('tool-pen').click();
  await expect(straightToggle).toHaveAttribute('aria-pressed', 'false');

  // Draw curved input with freehand pen -> multiple points (> 2).
  const paraBox = await frame.locator('#para-normal').boundingBox();
  expect(paraBox).not.toBeNull();
  await drawCurvedLine(page, paraBox!, 0.1, 0.4, 0.5, 0.4);
  await expect.poll(async () => (await getRuntimeState(page)).strokes.length).toBe(1);
  expect((await getRuntimeState(page)).strokes[0].points.length).toBeGreaterThan(2);

  // Switch to highlighter -> straight-line mode must still be remembered as ON!
  await page.getByTestId('tool-highlighter').click();
  await expect(straightToggle).toHaveAttribute('aria-pressed', 'true');
  await drawCurvedLine(page, paraBox!, 0.1, 0.7, 0.8, 0.7);
  await expect.poll(async () => (await getRuntimeState(page)).strokes.length).toBe(2);
  const highlighterStroke = (await getRuntimeState(page)).strokes[1];
  expect(highlighterStroke.tool).toBe('highlighter');
  expect(highlighterStroke.points).toHaveLength(2);

  // Eraser disables straight-line toggle.
  await page.getByTestId('tool-eraser').click();
  await expect(straightToggle).toBeDisabled();

  // Undo & redo keep straight-line geometry intact.
  await page.getByRole('button', { name: '撤销', exact: true }).click();
  await expect.poll(async () => (await getRuntimeState(page)).strokes.length).toBe(1);
  await page.getByRole('button', { name: '重做', exact: true }).click();
  await expect.poll(async () => (await getRuntimeState(page)).strokes.length).toBe(2);
  expect((await getRuntimeState(page)).strokes[1].points).toHaveLength(2);

  // Draw straight line on independent NoteCanvas too.
  await page.getByTestId('tool-highlighter').click();
  await page.getByTestId('surface-note').click();
  await expect(page.getByTestId('notes-panel')).toBeVisible();
  const noteCanvas = page.locator('.note-canvas');
  const noteBox = await noteCanvas.boundingBox();
  expect(noteBox).not.toBeNull();
  await drawCurvedLine(page, noteBox!, 0.15, 0.25, 0.85, 0.6);
  await expect(page.getByTestId('reader-status')).toHaveText('已保存');
  await expect(noteCanvas.locator('[data-stroke-id]')).toHaveCount(1);

  // Reload preserves straight-line toggle memory and both strokes.
  await page.waitForTimeout(400);
  await page.reload();
  await page.getByRole('button', { name: '打开', exact: true }).first().click();
  await expect(page.getByTestId('reader-page')).toBeVisible();
  await expect(page.getByTestId('reader-status')).toContainText('已保存');
  await expect(page.getByTestId('toggle-straight-line')).toHaveAttribute('aria-pressed', 'true');
  const reloadedState = await getRuntimeState(page);
  expect(reloadedState.strokes).toHaveLength(2);
  expect(reloadedState.strokes.find((s) => s.tool === 'highlighter')?.points).toHaveLength(2);
});

test('P2: sidebar default settings start closed, honor all combinations, and do not reset mid-session', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await importFixture(page, routedFixture, 'interactive');

  // Fresh install defaults: both closed.
  await expect(page.getByTestId('toggle-toc')).toHaveAttribute('aria-expanded', 'false');
  await expect(page.getByTestId('toggle-notes')).toHaveAttribute('aria-expanded', 'false');

  // Manually open TOC and switch route -> manual state must NOT reset.
  await page.getByTestId('toggle-toc').click();
  await expect(page.getByTestId('toc-panel')).toBeVisible();
  await page.locator('.toc-item').filter({ hasText: '第二章' }).click();
  await expect(page.getByTestId('reader-page')).toHaveAttribute('data-route-id', 'chapter-2');
  await expect(page.getByTestId('toggle-toc')).toHaveAttribute('aria-expanded', 'true');
  await expect(page.getByTestId('toggle-notes')).toHaveAttribute('aria-expanded', 'false');

  // Return to library and verify re-entering resets to global default (both closed).
  await page.getByRole('button', { name: '返回资料库' }).click();
  await expect(page.getByRole('heading', { name: '资料库' })).toBeVisible();
  await page.getByRole('button', { name: '打开', exact: true }).first().click();
  await expect(page.getByTestId('toggle-toc')).toHaveAttribute('aria-expanded', 'false');
  await expect(page.getByTestId('toggle-notes')).toHaveAttribute('aria-expanded', 'false');

  // Configure TOC = ON, Notes = OFF via Settings dialog.
  await page.getByRole('button', { name: '返回资料库' }).click();
  await page.getByTestId('open-settings').click();
  await expect(page.getByTestId('setting-default-show-toc')).not.toBeChecked();
  await expect(page.getByTestId('setting-default-show-notes')).not.toBeChecked();
  await page.getByTestId('setting-default-show-toc').check();
  await page.getByRole('button', { name: '完成' }).click();
  await page.waitForTimeout(400);

  // Reload and confirm persisted setting applies on open.
  await page.reload();
  await page.getByRole('button', { name: '打开', exact: true }).first().click();
  await expect(page.getByTestId('toggle-toc')).toHaveAttribute('aria-expanded', 'true');
  await expect(page.getByTestId('toggle-notes')).toHaveAttribute('aria-expanded', 'false');

  // Verify narrow viewport still keeps both closed on entry.
  await page.getByRole('button', { name: '返回资料库' }).click();
  await page.setViewportSize({ width: 820, height: 1180 });
  await page.getByRole('button', { name: '打开', exact: true }).first().click();
  await expect(page.getByTestId('toggle-toc')).toHaveAttribute('aria-expanded', 'false');
  await expect(page.getByTestId('toggle-notes')).toHaveAttribute('aria-expanded', 'false');
});
