import { expect, test, type Page } from '@playwright/test';
import path from 'node:path';

const routedFile = path.join(process.cwd(), 'tests/fixtures/routed.html');

type RoutedRuntimeState = {
  ready: boolean;
  routeId: string | null;
  routeReady: boolean;
  settings: { mode: string };
  strokes: Array<{ id: string; routeId?: string }>;
};

async function importRouted(page: Page, trust: 'safe' | 'interactive' = 'interactive') {
  await page.goto('/');
  await page.getByTestId('file-input').setInputFiles(routedFile);
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.getByRole('button', { name: trust === 'safe' ? '安全阅读' : '信任并启用交互' }).click();
  await expect(page.getByTestId('reader-page')).toBeVisible();
  await expect(page.getByTestId('reader-status')).toContainText('已保存', { timeout: 30_000 });
}

async function openTocIfDrawer(page: Page) {
  const toggle = page.getByTestId('toggle-toc');
  if (await toggle.getAttribute('aria-expanded') === 'false') await toggle.click();
  await expect(page.getByTestId('toc-panel')).toBeVisible();
  await page.getByTestId('toc-panel').evaluate(async (element) => {
    await Promise.all(element.getAnimations().map((animation) => animation.finished));
  });
}

async function runtimeState(page: Page): Promise<RoutedRuntimeState> {
  return page.frameLocator('[data-testid="reader-frame"]').locator('body').evaluate(() =>
    (window as unknown as Window & {
      StudyHTMLRuntime: { getState: () => RoutedRuntimeState };
    }).StudyHTMLRuntime.getState(),
  );
}

async function frameScrollY(page: Page): Promise<number> {
  return page.frameLocator('[data-testid="reader-frame"]').locator('body').evaluate(() => window.scrollY);
}

async function drawStroke(page: Page, selector: string) {
  const box = await page.frameLocator('[data-testid="reader-frame"]').locator(selector).boundingBox();
  expect(box).not.toBeNull();
  if (!box) return;
  await page.mouse.move(box.x + box.width * 0.2, box.y + box.height * 0.35);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.42, box.y + box.height * 0.42, { steps: 8 });
  await page.mouse.up();
}

test('routed textbook navigates both ways, isolates strokes, and restores the last route', async ({ page }) => {
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 1280, height: 800 });
  await importRouted(page, 'interactive');
  await openTocIfDrawer(page);

  await expect(page.locator('.toc-item')).toHaveCount(3);
  await expect(page.getByTestId('reader-page')).toHaveAttribute('data-route-id', 'chapter-1');
  const frame = page.frameLocator('[data-testid="reader-frame"]');
  await expect(frame.getByRole('heading', { name: '第一章：动态渲染' })).toBeVisible();

  await page.getByTestId('mode-write').click();
  await expect.poll(async () => (await runtimeState(page)).settings.mode).toBe('write');
  await drawStroke(page, '#chapter-1-paragraph');
  await expect(page.getByTestId('reader-status')).toHaveText('已保存');
  await expect.poll(async () => (await runtimeState(page)).strokes.map((stroke) => stroke.routeId))
    .toEqual(['chapter-1']);

  await page.getByTestId('mode-read').click();
  await expect.poll(async () => (await runtimeState(page)).settings.mode).toBe('read');
  const renderCount = await frame.locator('body').evaluate(() =>
    (window as Window & { __routeRenderCount?: number }).__routeRenderCount,
  );
  await frame.getByRole('button', { name: '重新渲染本章' }).click();
  await expect.poll(() => frame.locator('body').evaluate(() =>
    (window as Window & { __routeRenderCount?: number }).__routeRenderCount,
  )).toBe((renderCount || 0) + 1);
  await expect.poll(async () => (await runtimeState(page)).strokes.map((stroke) => stroke.routeId))
    .toEqual(['chapter-1']);

  await page.locator('.toc-item').filter({ hasText: '第二章：稳定锚点' }).click();
  await expect(page.getByTestId('reader-page')).toHaveAttribute('data-route-id', 'chapter-2');
  await expect(frame.getByRole('heading', { name: '第二章：稳定锚点' })).toBeVisible();
  await expect(page.getByTestId('note-page-select')).toHaveValue(/unit-chapter-2$/);
  await expect.poll(async () => (await runtimeState(page)).strokes).toHaveLength(0);
  await page.getByTestId('mode-write').click();
  await expect.poll(async () => (await runtimeState(page)).settings.mode).toBe('write');
  await drawStroke(page, '#chapter-2-paragraph');
  await expect(page.getByTestId('reader-status')).toHaveText('已保存');
  await expect.poll(async () => (await runtimeState(page)).strokes.map((stroke) => stroke.routeId))
    .toEqual(['chapter-2']);

  await page.getByRole('button', { name: '清空当前批注' }).click();
  const clearConfirmation = page.getByRole('dialog', { name: '清空正文批注' });
  await clearConfirmation.getByRole('button', { name: '确认清空' }).click();
  await expect(clearConfirmation).toBeHidden();
  await expect.poll(async () => (await runtimeState(page)).strokes).toHaveLength(0);
  await page.getByRole('button', { name: '撤销', exact: true }).click();
  await expect.poll(async () => (await runtimeState(page)).strokes.map((stroke) => stroke.routeId))
    .toEqual(['chapter-2']);
  await page.getByRole('button', { name: '重做', exact: true }).click();
  await expect.poll(async () => (await runtimeState(page)).strokes).toHaveLength(0);
  await page.getByRole('button', { name: '撤销', exact: true }).click();
  await expect.poll(async () => (await runtimeState(page)).strokes.map((stroke) => stroke.routeId))
    .toEqual(['chapter-2']);

  await page.getByTestId('mode-read').click();
  await expect.poll(async () => (await runtimeState(page)).settings.mode).toBe('read');
  await frame.locator('[data-route]').evaluateAll((buttons) => {
    const chapter2 = buttons.find((button) => button.getAttribute('data-route') === 'chapter-2') as HTMLButtonElement | undefined;
    const chapter3 = buttons.find((button) => button.getAttribute('data-route') === 'chapter-3') as HTMLButtonElement | undefined;
    chapter2?.click();
    chapter3?.click();
  });
  await expect(page.getByTestId('reader-page')).toHaveAttribute('data-route-id', 'chapter-3');
  await expect(frame.getByRole('heading', { name: '第三章：局部交互' })).toBeVisible();
  await expect.poll(async () => (await runtimeState(page)).strokes).toHaveLength(0);
  await frame.getByRole('button', { name: '增加计数' }).click();
  await expect(frame.locator('#count')).toHaveText('1');

  await page.locator('.toc-item').filter({ hasText: '第二章：稳定锚点' }).click();
  await expect(page.getByTestId('reader-page')).toHaveAttribute('data-route-id', 'chapter-2');
  await expect.poll(async () => (await runtimeState(page)).strokes.map((stroke) => stroke.routeId))
    .toEqual(['chapter-2']);

  await frame.locator('body').evaluate(() => window.scrollTo(0, 240));
  await expect.poll(() => frameScrollY(page)).toBeGreaterThan(200);
  await page.waitForTimeout(700);
  await page.evaluate(() => window.dispatchEvent(new Event('pagehide')));
  await page.waitForTimeout(300);
  await page.reload();
  await page.getByRole('button', { name: '打开', exact: true }).first().click();
  await expect(page.getByTestId('reader-page')).toHaveAttribute('data-route-id', 'chapter-2');
  await expect(page.getByTestId('note-page-select')).toHaveValue(/unit-chapter-2$/);
  await expect.poll(async () => (await runtimeState(page)).strokes.map((stroke) => stroke.routeId))
    .toEqual(['chapter-2']);
  await expect.poll(() => frameScrollY(page)).toBeGreaterThan(200);
});

test('routed safe mode keeps the outline but disables navigation and body writing', async ({ page }) => {
  await importRouted(page, 'safe');
  await openTocIfDrawer(page);

  await expect(page.locator('.reader-notices')).toContainText('动态导航及正文书写不可用');
  await expect(page.locator('.toc-item')).toHaveCount(3);
  await expect(page.locator('.toc-item').first()).toBeDisabled();
  const frame = page.frameLocator('[data-testid="reader-frame"]');
  expect(await frame.locator('body').evaluate(() =>
    (window as Window & { StudyHTMLRouter?: unknown }).StudyHTMLRouter,
  )).toBeUndefined();

  const closeDrawer = page.getByRole('button', { name: '关闭抽屉' });
  if (await closeDrawer.isVisible()) await closeDrawer.click();
  await page.getByTestId('mode-write').click();
  await drawStroke(page, '#route-root p');
  await expect.poll(async () => (await runtimeState(page)).strokes).toHaveLength(0);
});
