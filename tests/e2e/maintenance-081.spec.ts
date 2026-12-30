import { expect, test, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { countRedStrokePixels, decodePng } from './png-pixels';

const workspace = process.cwd();
const occlusionFixture = path.join(workspace, 'tests/fixtures/occlusion-writing.html');
const routedFixture = path.join(workspace, 'tests/fixtures/routed.html');

type RuntimeState = {
  ready: boolean;
  runtimeVersion: string;
  routeId: string | null;
  settings: {
    mode: string;
    tool: string;
    touchDraw?: boolean;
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

async function importFixture(page: Page, filePath: string) {
  await page.goto('/');
  await page.getByTestId('file-input').setInputFiles(filePath);
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.getByTestId('trust-interactive').click();
  await expect(page.getByTestId('reader-page')).toBeVisible();
  await expect(page.getByTestId('reader-status')).toContainText('已保存', { timeout: 30_000 });
}

async function getRuntimeState(page: Page): Promise<RuntimeState> {
  return page.frameLocator('[data-testid="reader-frame"]').locator('body').evaluate(() =>
    (window as unknown as Window & { StudyHTMLRuntime: { getState: () => RuntimeState } }).StudyHTMLRuntime.getState(),
  );
}

test('P0 pixels: overlapping opaque occluders and opaque+semi-transparent mask never leak red strokes', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  // Build a synthetic HTML forcing fallback SVG clipping (content z-index 50 > occluders z-index 10).
  const html = `<!doctype html><html lang="zh-CN"><head><meta charset="UTF-8"><style>
    body { margin: 0; background: #fff; font: 16px/1.6 sans-serif; }
    .occ { position: fixed; left: 0; z-index: 10; }
    #occ-a { top: 0; width: 100%; height: 70px; background: #1a4d8f; }
    #occ-b { top: 35px; left: 100px; width: 500px; height: 70px; background: #1e6b4f; }
    #occ-semi { display: none; top: 45px; left: 0; width: 100%; height: 80px; background: rgba(26, 77, 143, 0.5); }
    main { position: relative; z-index: 50; padding: 150px 40px 1200px; }
    #target { height: 260px; background: #f8fafc; border: 1px solid #cbd5e1; }
  </style></head><body>
    <div id="occ-a" class="occ" data-studyhtml-occluder="opaque"></div>
    <div id="occ-b" class="occ" data-studyhtml-occluder="opaque"></div>
    <div id="occ-semi" class="occ" data-studyhtml-occluder="0.5"></div>
    <main><p id="target">合成遮挡测试区域</p></main>
  </body></html>`;

  await page.goto('/');
  await page.getByTestId('file-input').setInputFiles({
    name: 'synthetic-overlap.html',
    mimeType: 'text/html',
    buffer: Buffer.from(html, 'utf8'),
  });
  await page.getByTestId('trust-interactive').click();
  await expect(page.getByTestId('reader-status')).toContainText('已保存');

  const frame = page.frameLocator('[data-testid="reader-frame"]');
  await page.getByTestId('mode-write').click();
  await expect.poll(async () => (await getRuntimeState(page)).settings.mode).toBe('write');

  // Force thick bright red strokes across #target.
  const targetBox = (await frame.locator('#target').boundingBox())!;
  for (let i = 0; i < 4; i += 1) {
    const y = targetBox.y + 30 + i * 50;
    await page.mouse.move(targetBox.x + 120, y);
    await page.mouse.down();
    await page.mouse.move(targetBox.x + 420, y + 8);
    await page.mouse.up();
  }
  await expect.poll(async () => (await getRuntimeState(page)).strokes.length).toBe(4);

  // Confirm fallback SVG clip-path is active because content z-index (50) > occluder z-index (10).
  await expect.poll(async () => frame.locator('.studyhtml-stroke-content').getAttribute('clip-path'))
    .toBe('url(#studyhtml-occluder-clip)');

  // Scroll red strokes straight under BOTH overlapping opaque occluders (y: 35..70 is the overlap band!).
  await frame.locator('body').evaluate(() => window.scrollTo(0, 155));
  await page.waitForTimeout(200);

  const iframeBox = (await page.locator('[data-testid="reader-frame"]').boundingBox())!;
  // Sample the overlap band (x: 150..450, y: 40..65 inside iframe) — previously leaked under evenodd!
  const overlapPng = decodePng(await page.screenshot({
    clip: { x: iframeBox.x + 160, y: iframeBox.y + 40, width: 260, height: 24 },
  }));
  expect(countRedStrokePixels(overlapPng)).toBe(0);

  // Sample non-overlapping part of occ-b (y: 76..98 inside iframe).
  const occBPng = decodePng(await page.screenshot({
    clip: { x: iframeBox.x + 160, y: iframeBox.y + 76, width: 260, height: 20 },
  }));
  expect(countRedStrokePixels(occBPng)).toBe(0);

  // Sample visible content below both occluders (y: 120..220 inside iframe) — MUST contain red stroke pixels!
  const visiblePng = decodePng(await page.screenshot({
    clip: { x: iframeBox.x + 160, y: iframeBox.y + 120, width: 260, height: 100 },
  }));
  expect(countRedStrokePixels(visiblePng)).toBeGreaterThan(20);

  // Now enable the semi-transparent occluder AFTER the opaque ones (opaque+semi mixed mask path!).
  await frame.locator('#occ-semi').evaluate((el) => { (el as HTMLElement).style.display = 'block'; });
  await frame.locator('body').evaluate(() => window.scrollTo(0, 156));
  await expect.poll(async () => frame.locator('.studyhtml-stroke-content').getAttribute('mask'))
    .toBe('url(#studyhtml-occluder-mask)');
  await page.waitForTimeout(150);

  // In the opaque region overlapped by #occ-semi (y: 48..65), red strokes MUST STAY COMPLETELY HIDDEN (0)!
  const mixedOpaquePng = decodePng(await page.screenshot({
    clip: { x: iframeBox.x + 160, y: iframeBox.y + 48, width: 260, height: 16 },
  }));
  expect(countRedStrokePixels(mixedOpaquePng)).toBe(0);
});

test('P0 rapid scroll & active draft stroke stay occluded under fixed/sticky headers', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await importFixture(page, occlusionFixture);
  const frame = page.frameLocator('[data-testid="reader-frame"]');
  await page.getByTestId('mode-write').click();
  await expect.poll(async () => (await getRuntimeState(page)).settings.mode).toBe('write');

  // Draw a saved stroke on #para-normal.
  const paraBox = (await frame.locator('#para-normal').boundingBox())!;
  await page.mouse.move(paraBox.x + 40, paraBox.y + 20);
  await page.mouse.down();
  await page.mouse.move(paraBox.x + 420, paraBox.y + 30);
  await page.mouse.up();
  await expect.poll(async () => (await getRuntimeState(page)).strokes.length).toBe(1);

  const headerBox = (await frame.locator('#fixed-header').boundingBox())!;
  const scrollSteps = [40, 140, 260, 110, 16, 180, 90, 0];
  for (const y of scrollSteps) {
    await frame.locator('body').evaluate((_b, top) => window.scrollTo(0, top), y);
    // Capture immediately without long sleep to stress intermediate scroll frames.
    await frame.locator('body').evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
    const png = decodePng(await page.screenshot({
      clip: {
        x: headerBox.x + 40,
        y: headerBox.y + 8,
        width: Math.max(40, headerBox.width - 260),
        height: Math.max(20, headerBox.height - 16),
      },
    }));
    expect(countRedStrokePixels(png), `bleed at scrollY=${y}`).toBe(0);
  }

  // Test active (uncommitted draft) stroke dragging up beneath the fixed header.
  const startY = paraBox.y + 40;
  await page.mouse.move(paraBox.x + 180, startY);
  await page.mouse.down();
  await page.mouse.move(paraBox.x + 260, headerBox.y + 20);
  await page.waitForTimeout(80);
  const activePng = decodePng(await page.screenshot({
    clip: {
      x: headerBox.x + 40,
      y: headerBox.y + 8,
      width: Math.max(40, headerBox.width - 260),
      height: Math.max(20, headerBox.height - 16),
    },
  }));
  expect(countRedStrokePixels(activePng)).toBe(0);
  await page.mouse.up();
});

test('P0 routed mode respects header occlusion and isolates strokes per route', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await importFixture(page, routedFixture);
  const frame = page.frameLocator('[data-testid="reader-frame"]');
  await expect(page.getByTestId('reader-page')).toHaveAttribute('data-route-id', 'chapter-1');
  await page.getByTestId('mode-write').click();
  await expect.poll(async () => (await getRuntimeState(page)).settings.mode).toBe('write');

  // Inject a high-z-index fixed opaque header and scrollable space inside routed textbook frame for occlusion verification.
  await frame.locator('body').evaluate(() => {
    const hdr = document.createElement('header');
    hdr.id = 'routed-test-header';
    hdr.style.cssText = 'position:fixed;top:0;left:0;right:0;height:52px;z-index:120;background:#1a4d8f;';
    document.body.prepend(hdr);
    const spacer = document.createElement('div');
    spacer.style.height = '1200px';
    document.body.appendChild(spacer);
    window.dispatchEvent(new Event('resize'));
  });
  await page.waitForTimeout(150);

  const pBox = (await frame.locator('#chapter-1-paragraph').boundingBox())!;
  const drawY = Math.max(80, pBox.y + pBox.height / 2);
  await page.mouse.move(pBox.x + 40, drawY);
  await page.mouse.down();
  await page.mouse.move(pBox.x + 300, drawY + 6);
  await page.mouse.up();
  await expect.poll(async () => (await getRuntimeState(page)).strokes.length).toBe(1);

  const scrollToCover = Math.max(0, Math.round(drawY - 24));
  await frame.locator('body').evaluate((_b, y) => window.scrollTo(0, y), scrollToCover);
  await page.waitForTimeout(150);
  const iframeBox = (await page.locator('[data-testid="reader-frame"]').boundingBox())!;
  const hdrPng = decodePng(await page.screenshot({
    clip: { x: iframeBox.x + 20, y: iframeBox.y + 8, width: 320, height: 32 },
  }));
  expect(countRedStrokePixels(hdrPng)).toBe(0);
});

test('P1 straight-line toggle button visuals update immediately on toggle off without switching tools', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await importFixture(page, occlusionFixture);
  await page.getByTestId('mode-write').click();

  const toggle = page.getByTestId('toggle-straight-line');
  const bgOff = await toggle.evaluate((el) => getComputedStyle(el).backgroundColor);
  await expect(toggle).toHaveAttribute('data-straight-line', 'off');

  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-pressed', 'true');
  await expect(toggle).toHaveAttribute('data-straight-line', 'on');
  await expect(toggle).toHaveClass(/active/);
  const bgOn = await toggle.evaluate((el) => getComputedStyle(el).backgroundColor);
  expect(bgOn).not.toBe(bgOff);

  // Move mouse away? NO! Keep pointer right on top of the button to verify ON vs OFF stays visually distinct even while hovered!
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-pressed', 'false');
  await expect(toggle).toHaveAttribute('data-straight-line', 'off');
  await expect(toggle).not.toHaveClass(/active/);
  const bgAfterOffWhileHovered = await toggle.evaluate((el) => getComputedStyle(el).backgroundColor);
  expect(bgAfterOffWhileHovered).not.toBe(bgOn);

  // Move away and verify resting state matches initial off style.
  await page.mouse.move(10, 10);
  const bgAfterBlur = await toggle.evaluate((el) => getComputedStyle(el).backgroundColor);
  expect(bgAfterBlur).toBe(bgOff);
});

test('P2 finger-drawing setting migrated to global settings, applies immediately, persists, and backs up', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await importFixture(page, occlusionFixture);

  // Verify toolbar has no finger-drawing button.
  await expect(page.getByRole('button', { name: /手指书写/ })).toHaveCount(0);

  // Default OFF in runtime.
  expect((await getRuntimeState(page)).settings.touchDraw).toBe(false);

  // Open global Settings and turn ON.
  await page.getByRole('button', { name: '返回资料库' }).click();
  await page.getByTestId('open-settings').click();
  const touchSwitch = page.getByTestId('setting-touch-draw');
  await expect(touchSwitch).not.toBeChecked();
  await touchSwitch.check();
  await page.getByRole('button', { name: '完成' }).click();
  await page.waitForTimeout(400);

  // Reopen reader -> touchDraw must be ON immediately.
  await page.getByRole('button', { name: '打开', exact: true }).first().click();
  await expect(page.getByTestId('reader-status')).toContainText('已保存');
  await expect.poll(async () => (await getRuntimeState(page)).settings.touchDraw).toBe(true);

  // Touch stroke now draws when enabled.
  await page.getByTestId('mode-write').click();
  const frame = page.frames().find((item) => item !== page.mainFrame())!;
  await frame.evaluate(() => {
    const target = document.querySelector('#para-normal')!;
    const rect = target.getBoundingClientRect();
    const base = { bubbles: true, cancelable: true, pointerId: 12, pointerType: 'touch', isPrimary: true, pressure: 0.6, clientX: rect.left + 20, clientY: rect.top + 20 };
    target.dispatchEvent(new PointerEvent('pointerdown', base));
    target.dispatchEvent(new PointerEvent('pointermove', { ...base, clientX: base.clientX + 60 }));
    target.dispatchEvent(new PointerEvent('pointerup', { ...base, clientX: base.clientX + 60 }));
  });
  await expect.poll(async () => (await getRuntimeState(page)).strokes.length).toBe(1);

  // Export JSON backup and verify touchDraw is preserved in settings.
  await page.getByRole('button', { name: '返回资料库' }).click();
  const downloadPromise = page.waitForEvent('download');
  await page.getByTestId('backup-json').click();
  const download = await downloadPromise;
  const backup = JSON.parse(await readFile((await download.path())!, 'utf8')) as {
    data: { settings: Array<{ key: string; value: { touchDraw?: boolean } }> };
  };
  const savedSettings = backup.data.settings.find((entry) => entry.key === 'reader-settings')?.value;
  expect(savedSettings?.touchDraw).toBe(true);

  // Reload preserves ON preference.
  await page.reload();
  await page.getByTestId('open-settings').click();
  await expect(page.getByTestId('setting-touch-draw')).toBeChecked();
});

test('P1 compact reader chrome reduces top height cleanly with zero overflow across viewports', async ({ page }) => {
  await importFixture(page, occlusionFixture);
  const viewports = [
    { width: 1280, height: 800 },
    { width: 1180, height: 760 },
    { width: 820, height: 1180 },
    { width: 640, height: 900 },
  ];
  const isTouch = Boolean(test.info().project.use.hasTouch);
  for (const vp of viewports) {
    await page.setViewportSize(vp);
    await page.waitForTimeout(100);
    const metrics = await page.evaluate(() => {
      const h = document.querySelector('.reader-header')!.getBoundingClientRect();
      const t = document.querySelector('.handwriting-toolbar')!.getBoundingClientRect();
      return {
        headerH: h.height,
        toolbarH: t.height,
        totalH: h.height + t.height,
        scrollW: document.documentElement.scrollWidth,
      };
    });
    expect(metrics.scrollW, `overflow at ${vp.width}x${vp.height}`).toBeLessThanOrEqual(vp.width);
    expect(metrics.totalH, `chrome height at ${vp.width}x${vp.height}`).toBeLessThanOrEqual(isTouch ? 96 : 80);
  }
});
