import { expect, test, type Page } from '@playwright/test';
import path from 'node:path';

const workspace = process.cwd();
const standardFile = path.join(workspace, 'tests/fixtures/standard.html');
const genericFile = path.join(workspace, 'tests/fixtures/static.html');
const legacyFile = path.join(workspace, 'tests/fixtures/legacy.html');
const complexFile = path.join(workspace, 'tests/fixtures/complex.html');

async function importHtml(page: Page, filePath: string) {
  await page.goto('/');
  await page.getByTestId('file-input').setInputFiles(filePath);
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.getByRole('button', { name: '安全阅读' }).click();
  await expect(page.getByTestId('reader-page')).toBeVisible();
  await expect(page.getByTestId('reader-status')).toContainText('已保存', { timeout: 30_000 });
}

async function returnToLibrary(page: Page) {
  const closeDrawer = page.getByRole('button', { name: '关闭抽屉' });
  if (await closeDrawer.isVisible()) await closeDrawer.click();
  await page.getByRole('button', { name: '返回资料库' }).click();
  await expect(page.getByTestId('document-list')).toBeVisible();
}

async function openTocIfDrawer(page: Page) {
  const toggle = page.getByTestId('toggle-toc');
  if (await toggle.getAttribute('aria-expanded') === 'false') {
    await toggle.click();
  }
  await expect(page.getByTestId('toc-panel')).toBeVisible();
  await page.getByTestId('toc-panel').evaluate(async (element) => {
    await Promise.all(element.getAnimations().map((animation) => animation.finished));
  });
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

async function closeTocIfDrawer(page: Page) {
  if ((page.viewportSize()?.width || 0) >= 1100) return;
  if (await page.getByTestId('toggle-toc').getAttribute('aria-expanded') === 'true') {
    await page.getByRole('button', { name: '关闭抽屉' }).click();
  }
  await expect(page.getByTestId('toc-panel')).toBeHidden();
}

async function drawBodyStroke(page: Page) {
  await page.getByTestId('mode-write').click();
  const frame = page.frameLocator('[data-testid="reader-frame"]');
  const box = await frame.locator('body').boundingBox();
  expect(box).not.toBeNull();
  if (!box) return;
  await page.mouse.move(box.x + 80, box.y + 80);
  await page.mouse.down();
  await page.mouse.move(box.x + 150, box.y + 110, { steps: 8 });
  await page.mouse.up();
  await expect(page.getByTestId('reader-status')).toHaveText('已保存');
}

test('standard adapter exposes marked outline and stable anchors', async ({ page }) => {
  await importHtml(page, standardFile);
  await openTocIfDrawer(page);
  const frame = page.frameLocator('[data-testid="reader-frame"]');
  await expect(frame.locator('[data-study-root]')).toHaveCount(1);
  await expect(frame.locator('[data-study-chapter="alpha"]')).toHaveAttribute('id', /studyhtml-standard-/);
  await expect(frame.locator('[data-study-block="alpha-one"]')).toHaveAttribute('id', /^studyhtml-standard-/);
  await expect(page.getByRole('button', { name: 'Alpha Chapter', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Gamma Chapter', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Beta Chapter', exact: true })).toBeVisible();

  await returnToLibrary(page);
  await expect(page.locator('.document-row .badge.neutral').filter({ hasText: 'standard' })).toBeVisible();
});

test('generic adapter reads semantic headings and keeps anchored annotation mode', async ({ page }) => {
  await importHtml(page, genericFile);
  await openTocIfDrawer(page);
  const frame = page.frameLocator('[data-testid="reader-frame"]');
  await expect(frame.locator('main')).toHaveCount(1);
  await expect(page.getByRole('button', { name: '静态隔离测试', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: '第二节：分页笔记', exact: true })).toBeVisible();
  await expect(page.locator('.reader-notices')).toContainText('安全阅读已禁用原文脚本');
  await expect(page.locator('.reader-notices')).not.toContainText('固定布局区域');

  await returnToLibrary(page);
  await expect(page.locator('.document-row .badge.neutral').filter({ hasText: 'generic' })).toBeVisible();
});

test('legacy adapter builds concise knowledge-point outline', async ({ page }) => {
  await importHtml(page, legacyFile);
  await openTocIfDrawer(page);
  await expect(page.getByRole('button', { name: 'Legacy Notebook Fixture', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Knowledge Point One', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Knowledge Point Two', exact: true })).toBeVisible();

  await returnToLibrary(page);
  await expect(page.locator('.document-row .badge.neutral').filter({ hasText: 'legacy' })).toBeVisible();
});

test('complex page falls back to fixed regions and independent notes', async ({ page }) => {
  await importHtml(page, complexFile);
  await openTocIfDrawer(page);
  await expect(page.locator('.reader-notices')).toContainText('固定布局区域');
  await expect(page.getByTestId('toc-panel')).toContainText('没有可识别的标题');
  await closeTocIfDrawer(page);

  await drawBodyStroke(page);
  const coordinateSpace = await page.frameLocator('[data-testid="reader-frame"]').locator('body').evaluate(() =>
    (window as Window & { StudyHTMLRuntime?: { getState: () => { strokes: Array<{ coordinateSpace: string }> } } })
      .StudyHTMLRuntime?.getState().strokes[0]?.coordinateSpace,
  );
  expect(coordinateSpace).toBe('body-region-fixed-v1');

  await page.getByTestId('surface-note').click();
  await openNotesIfDrawer(page);
  await expect(page.getByTestId('note-page-select')).toHaveValue(/:main$/);
  const noteBox = await page.locator('.note-canvas').boundingBox();
  expect(noteBox).not.toBeNull();
  if (noteBox) {
    await page.mouse.move(noteBox.x + 40, noteBox.y + 40);
    await page.mouse.down();
    await page.mouse.move(noteBox.x + 100, noteBox.y + 80, { steps: 6 });
    await page.mouse.up();
  }
  await expect(page.locator('.note-canvas [data-stroke-id]')).toHaveCount(1);
});

test('library combines course, search, favorite, and review filters and manages metadata', async ({ page }) => {
  await importHtml(page, standardFile);
  await returnToLibrary(page);
  await importHtml(page, legacyFile);
  await returnToLibrary(page);

  await page.getByRole('button', { name: '管理 Standard Adapter Fixture' }).click();
  await page.getByLabel('资料标题').fill('Standard Course Notes');
  await page.getByLabel('所属课程').fill('Medical Imaging');
  await page.getByRole('button', { name: '保存', exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);

  await page.getByRole('button', { name: '收藏 Standard Course Notes' }).click();
  await page.getByRole('button', { name: '待复习 Standard Course Notes' }).click();
  await page.getByLabel('课程分类').selectOption('Medical Imaging');
  await page.getByLabel('搜索资料').fill('standard');
  await expect(page.locator('.document-row')).toHaveCount(1);
  await expect(page.locator('.document-row')).toContainText('Standard Course Notes');

  await page.getByTestId('filter-favorite').click();
  await expect(page.locator('.document-row')).toHaveCount(1);
  await page.getByTestId('filter-review').click();
  await expect(page.locator('.document-row')).toHaveCount(1);
  await page.getByLabel('搜索资料').fill('legacy');
  await expect(page.locator('.document-row')).toHaveCount(0);
  await expect(page.getByText('没有匹配的资料')).toBeVisible();
});

test('reader switches documents and restores each document progress', async ({ page }) => {
  await importHtml(page, standardFile);
  const frame = page.frameLocator('[data-testid="reader-frame"]');
  await frame.locator('body').evaluate(() => window.scrollTo(0, 420));
  await expect.poll(() => frame.locator('body').evaluate(() => window.scrollY)).toBeGreaterThan(300);
  await expect.poll(() => page.locator('.reading-progress strong').textContent()).not.toBe('0%');
  await expect(page.getByTestId('reader-status')).toHaveText('已保存');

  await returnToLibrary(page);
  await importHtml(page, genericFile);
  await returnToLibrary(page);
  await page.getByRole('button', { name: 'Standard Adapter Fixture', exact: true }).click();
  await expect(page.getByTestId('reader-status')).toContainText('已保存');

  const standardId = await page.getByTestId('document-switch').inputValue();
  await page.getByTestId('document-switch').selectOption({ label: '静态隔离测试' });
  await expect(page.locator('.reader-title-block strong')).toHaveText('静态隔离测试');
  await expect(page.getByTestId('reader-status')).toContainText('已保存');

  await page.getByTestId('document-switch').selectOption(standardId);
  await expect(page.locator('.reader-title-block strong')).toHaveText('Standard Adapter Fixture');
  await expect.poll(() =>
    page.frameLocator('[data-testid="reader-frame"]').locator('body').evaluate(() => window.scrollY),
  ).toBeGreaterThan(300);
});

test('pagehide flushes the latest reading position before reload', async ({ page }) => {
  await importHtml(page, standardFile);
  const frame = page.frameLocator('[data-testid="reader-frame"]');
  await frame.locator('body').evaluate(() => window.scrollTo(0, 360));
  await expect.poll(() => frame.locator('body').evaluate(() => window.scrollY)).toBeGreaterThan(300);
  await expect.poll(() => page.locator('.reading-progress strong').textContent()).not.toBe('0%');

  await page.evaluate(() => window.dispatchEvent(new Event('pagehide')));
  await page.waitForTimeout(250);
  await page.reload();
  await page.getByRole('button', { name: 'Standard Adapter Fixture', exact: true }).click();
  await expect(page.getByTestId('reader-status')).toContainText('已保存');
  await expect.poll(() =>
    page.frameLocator('[data-testid="reader-frame"]').locator('body').evaluate(() => window.scrollY),
  ).toBeGreaterThan(300);
});

test('TOC folds only direct descendants of the selected sibling branch', async ({ page }) => {
  await importHtml(page, standardFile);
  await openTocIfDrawer(page);
  await expect(page.locator('.toc-fold')).toHaveCount(2);
  await page.getByRole('button', { name: '折叠 Alpha Chapter' }).click();
  await expect(page.getByRole('button', { name: 'Alpha Chapter', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Gamma Chapter', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Beta Chapter', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: '展开 Alpha Chapter' })).toHaveAttribute('aria-expanded', 'false');
});

test('reader toggles adaptive layout and resizes the notes panel', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await importHtml(page, standardFile);
  await expect(page.getByTestId('reader-page')).toHaveClass(/fixed/);
  await page.getByRole('button', { name: '固定排版', exact: true }).click();
  await expect(page.getByTestId('reader-page')).toHaveClass(/adaptive/);
  await expect(page.getByRole('button', { name: '自适应', exact: true })).toBeVisible();

  await openNotesIfDrawer(page);
  const notesPanel = page.getByTestId('notes-panel');
  const before = (await notesPanel.boundingBox())!;
  const resizer = page.getByRole('separator', { name: '调整笔记栏宽度' });
  const resizerBox = (await resizer.boundingBox())!;
  const pointer = { pointerId: 7, pointerType: 'mouse', isPrimary: true, buttons: 1 };
  await resizer.dispatchEvent('pointerdown', {
    ...pointer,
    clientX: resizerBox.x + resizerBox.width / 2,
    clientY: resizerBox.y + 80,
  });
  await resizer.dispatchEvent('pointermove', {
    ...pointer,
    clientX: resizerBox.x - 80,
    clientY: resizerBox.y + 80,
  });
  await resizer.dispatchEvent('pointerup', { ...pointer, buttons: 0, clientX: resizerBox.x - 80, clientY: resizerBox.y + 80 });
  await expect.poll(async () => (await notesPanel.boundingBox())!.width).toBeGreaterThan(before.width + 40);
});

test('tablet header keeps document switch and actions inside the viewport', async ({ page }) => {
  await page.setViewportSize({ width: 820, height: 1180 });
  await importHtml(page, standardFile);
  for (const selector of ['.reader-title-block', '[data-testid="document-switch"]', '.save-status', '.reader-header-actions']) {
    const box = (await page.locator(selector).boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(820);
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(820);
});

test('legacy JSON migration validates identity and never writes across documents', async ({ page }) => {
  await importHtml(page, legacyFile);
  await returnToLibrary(page);
  await importHtml(page, legacyFile);
  await returnToLibrary(page);

  const json = JSON.stringify({
    version: 1,
    activeKpId: 'k1',
    learning: { k1: { mastery: 'mastered', favorite: true, review: false } },
    strokes: [{
      id: 'old-stroke',
      kpId: 'k1',
      target: 'body',
      tool: 'pen',
      color: '#112233',
      size: 3,
      opacity: 1,
      points: [{ x: 0.2, y: 0.3, pressure: 0.5, anchor: 'a0' }],
    }],
  });
  await page.getByTestId('json-file-input').setInputFiles({
    name: 'legacy-notes.json',
    mimeType: 'application/json',
    buffer: Buffer.from(json),
  });
  await expect(page.getByRole('dialog')).toBeVisible();
  const targetValue = await page.getByTestId('json-target-document').locator('option').nth(1).getAttribute('value');
  expect(targetValue).toBeTruthy();
  await page.getByTestId('json-target-document').selectOption(targetValue!);
  await page.getByTestId('confirm-json-import').click();
  await expect(page.locator('.notice.success')).toContainText('已导入 1 条笔迹和 1 个学习状态');

  const mismatched = JSON.stringify({
    version: 1,
    strokes: [{
      id: 'wrong-stroke',
      kpId: 'not-in-document',
      target: 'body',
      tool: 'pen',
      color: '#112233',
      size: 3,
      opacity: 1,
      points: [{ x: 0.2, y: 0.3, pressure: 0.5, anchor: 'a0' }],
    }],
  });
  await page.getByTestId('json-file-input').setInputFiles({
    name: 'wrong-notes.json',
    mimeType: 'application/json',
    buffer: Buffer.from(mismatched),
  });
  await page.getByTestId('json-target-document').selectOption(targetValue!);
  await page.getByTestId('confirm-json-import').click();
  await expect(page.getByRole('dialog').getByRole('alert')).toContainText('找不到知识点');

  await page.getByRole('button', { name: '关闭', exact: true }).click();
  const rows = page.locator('.document-row');
  await expect(rows).toHaveCount(2);
  await rows.first().getByRole('button', { name: '打开', exact: true }).click();
  await expect(page.getByTestId('reader-status')).toContainText('已保存');
  await expect(
    page.frameLocator('[data-testid="reader-frame"]').locator('.studyhtml-legacy-layer [data-stroke-id]'),
  ).toHaveCount(1);

  const legacyStroke = page.frameLocator('[data-testid="reader-frame"]')
    .locator('.studyhtml-legacy-layer [data-stroke-id]');
  const strokeBox = (await legacyStroke.boundingBox())!;
  await page.getByTestId('mode-write').click();
  await page.getByTestId('tool-eraser').click();
  await page.getByLabel('橡皮大小').fill('80');
  await page.mouse.click(strokeBox.x + strokeBox.width / 2, strokeBox.y + strokeBox.height / 2);
  await expect(legacyStroke).toHaveCount(0);

  const secondValue = await page.getByTestId('document-switch').locator('option').nth(1).getAttribute('value');
  expect(secondValue).toBeTruthy();
  await page.getByTestId('document-switch').selectOption(secondValue!);
  await expect(page.getByTestId('reader-status')).toContainText('已保存');
  await expect(
    page.frameLocator('[data-testid="reader-frame"]').locator('.studyhtml-legacy-layer [data-stroke-id]'),
  ).toHaveCount(0);
});
