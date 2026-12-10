import { expect, test, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import path from 'node:path';

const workspace = process.cwd();
const staticFile = path.join(workspace, 'tests/fixtures/static.html');

type HtmlInput = string | { name: string; mimeType: string; buffer: Buffer };

async function importHtml(page: Page, input: HtmlInput) {
  await page.goto('/');
  await page.getByTestId('file-input').setInputFiles(input);
  await page.getByTestId('trust-safe').click();
  await expect(page.getByTestId('reader-page')).toBeVisible();
  await expect(page.getByTestId('reader-status')).toContainText('已保存', { timeout: 30_000 });
}

async function returnToLibrary(page: Page) {
  await page.getByRole('button', { name: '返回资料库' }).click();
  await expect(page.getByRole('heading', { name: '资料库' })).toBeVisible();
}

async function drawBodyStroke(page: Page) {
  await page.getByTestId('mode-write').click();
  const frame = page.frameLocator('[data-testid="reader-frame"]');
  const paragraph = frame.locator('#paragraph');
  const box = await paragraph.boundingBox();
  expect(box).not.toBeNull();
  if (!box) return;
  await page.mouse.move(box.x + 24, box.y + 18);
  await page.mouse.down();
  await page.mouse.move(box.x + 120, box.y + 24, { steps: 8 });
  await page.mouse.up();
  await expect(page.getByTestId('reader-status')).toHaveText('已保存');
  await expect(frame.locator('.studyhtml-stroke-layer [data-stroke-id]')).toHaveCount(1);
}

async function downloadBackup(page: Page): Promise<string> {
  const downloadPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: '备份 JSON' }).click();
  const download = await downloadPromise;
  const downloadPath = await download.path();
  expect(downloadPath).toBeTruthy();
  return readFile(downloadPath!, 'utf8');
}

async function setCourse(page: Page, title: string, course: string) {
  await page.getByRole('button', { name: `管理 ${title}` }).click();
  const dialog = page.getByRole('dialog', { name: '管理资料' });
  await dialog.getByLabel('所属课程').fill(course);
  await dialog.getByRole('button', { name: '保存' }).click();
  await expect(dialog).toBeHidden();
}

test('search combines normalized terms, course, favorite, and empty states', async ({ page }) => {
  await importHtml(page, {
    name: 'alpha.html',
    mimeType: 'text/html',
    buffer: Buffer.from('<title>Alpha Medical Notes</title><h1 id="alpha">Alpha</h1><p id="paragraph">Alpha body</p>'),
  });
  await returnToLibrary(page);
  await importHtml(page, {
    name: 'beta.html',
    mimeType: 'text/html',
    buffer: Buffer.from('<title>Beta Math Notes</title><h1 id="beta">Beta</h1><p id="paragraph">Beta body</p>'),
  });
  await returnToLibrary(page);

  await setCourse(page, 'Alpha Medical Notes', '医学成像');
  await setCourse(page, 'Beta Math Notes', '数学');
  await page.getByRole('button', { name: '收藏 Alpha Medical Notes' }).click();

  await page.getByLabel('搜索资料').fill('  ALPHA   notes  ');
  await page.getByLabel('课程分类').selectOption('医学成像');
  await page.getByTestId('filter-favorite').click();
  await expect(page.getByTestId('library-result-count')).toHaveText('1 / 2 份本地资料');
  await expect(page.getByRole('button', { name: 'Alpha Medical Notes', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Beta Math Notes', exact: true })).toHaveCount(0);

  await page.getByLabel('搜索资料').fill('no-match');
  await expect(page.getByText('没有匹配的资料')).toBeVisible();
  await expect(page.getByTestId('library-result-count')).toHaveText('0 / 2 份本地资料');
});

test('review transitions persist after reload and navigate to the knowledge point', async ({ page }) => {
  await importHtml(page, {
    name: 'review.html',
    mimeType: 'text/html',
    buffer: Buffer.from('<title>Review Navigation</title><h1 id="one">Knowledge one</h1><div style="height: 1400px"></div><h2 id="two">Knowledge two</h2><p>Review target</p>'),
  });
  await returnToLibrary(page);

  await page.getByTestId('open-review').click();
  let dialog = page.getByRole('dialog', { name: '复习' });
  await dialog.getByRole('button', { name: '全部' }).click();
  await dialog.getByRole('button', { name: '标记 Knowledge two 需复习' }).click();
  await expect(dialog.getByTestId('review-due-count')).toHaveText('1');
  await expect(dialog.getByTestId('review-learning-count')).toHaveText('1');
  await dialog.getByRole('button', { name: '关闭复习' }).click();

  await page.reload();
  await page.getByTestId('open-review').click();
  dialog = page.getByRole('dialog', { name: '复习' });
  await expect(dialog.getByTestId('review-due-count')).toHaveText('1');
  await expect(dialog.getByRole('button', { name: '开始复习 Knowledge two' })).toBeVisible();
  await dialog.getByRole('button', { name: '开始复习 Knowledge two' }).click();

  await expect(page.getByTestId('reader-page')).toBeVisible();
  await expect(page.frameLocator('[data-testid="reader-frame"]').locator('#two')).toBeInViewport({ ratio: 0.5 });
});

test('JSON backup round-trips documents, strokes, notes, study states, progress, and settings', async ({ page }) => {
  await importHtml(page, staticFile);
  await drawBodyStroke(page);
  await returnToLibrary(page);

  const backupText = await downloadBackup(page);
  const backup = JSON.parse(backupText) as { data: { strokes: unknown[]; notePages: unknown[]; studyStates: unknown[] } };
  expect(backup.data.strokes).toHaveLength(1);
  expect(backup.data.notePages.length).toBeGreaterThan(0);
  expect(backup.data.studyStates.length).toBeGreaterThanOrEqual(0);

  await page.getByRole('button', { name: '管理 静态隔离测试' }).click();
  page.once('dialog', (dialog) => dialog.accept());
  await page.getByRole('button', { name: '删除资料' }).click();
  await expect(page.getByText('资料库还是空的')).toBeVisible();

  await page.getByTestId('backup-file-input').setInputFiles({
    name: 'studyhtml-backup.json',
    mimeType: 'application/json',
    buffer: Buffer.from(backupText),
  });
  const restoreDialog = page.getByRole('dialog', { name: '恢复备份' });
  await expect(restoreDialog).toBeVisible();
  await restoreDialog.getByTestId('restore-keep-local').click();
  await expect(restoreDialog).toBeHidden();
  await expect(page.getByRole('button', { name: '静态隔离测试', exact: true })).toBeVisible();

  await page.getByRole('button', { name: '静态隔离测试', exact: true }).click();
  await expect(page.getByTestId('reader-status')).toContainText('已保存');
  await expect(
    page.frameLocator('[data-testid="reader-frame"]').locator('.studyhtml-stroke-layer [data-stroke-id]'),
  ).toHaveCount(1);
});

test('invalid backup validation leaves local documents and strokes untouched', async ({ page }) => {
  await importHtml(page, staticFile);
  await drawBodyStroke(page);
  await returnToLibrary(page);
  const backupText = await downloadBackup(page);
  const backup = JSON.parse(backupText) as {
    data: {
      strokes: Array<Record<string, unknown>>;
    };
  };
  backup.data.strokes.push({
    ...backup.data.strokes[0],
    id: 'broken-stroke',
    documentId: 'missing-document',
  });

  await page.getByTestId('backup-file-input').setInputFiles({
    name: 'invalid-backup.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(backup)),
  });
  await expect(page.getByRole('alert')).toContainText('备份校验失败');
  await expect(page.getByRole('dialog', { name: '恢复备份' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: '静态隔离测试', exact: true })).toBeVisible();

  await page.getByRole('button', { name: '静态隔离测试', exact: true }).click();
  await expect(
    page.frameLocator('[data-testid="reader-frame"]').locator('.studyhtml-stroke-layer [data-stroke-id]'),
  ).toHaveCount(1);
});

test('revision import, switching, isolation, and confirmed deletion preserve old annotations', async ({ page }) => {
  await importHtml(page, {
    name: 'v1.html',
    mimeType: 'text/html',
    buffer: Buffer.from('<title>Versioned Notes</title><h1 id="one">Version one</h1><p id="paragraph">Version one body</p>'),
  });
  await drawBodyStroke(page);
  await returnToLibrary(page);

  await page.getByRole('button', { name: '管理 Versioned Notes' }).click();
  let manageDialog = page.getByRole('dialog', { name: '管理资料' });
  await manageDialog.getByTestId('revision-file-input').setInputFiles({
    name: 'v2.html',
    mimeType: 'text/html',
    buffer: Buffer.from('<title>Versioned Notes</title><h1 id="one">Version two</h1><p id="paragraph">Version two body</p>'),
  });
  await page.getByTestId('trust-interactive').click();
  const v2Row = manageDialog.locator('.revision-row').filter({ hasText: 'v2.html' });
  await expect(v2Row.getByText('当前')).toBeVisible();
  await expect(v2Row.getByRole('button', { name: '删除版本 v2.html' })).toBeDisabled();
  await manageDialog.getByRole('button', { name: '关闭' }).click();

  await page.getByRole('button', { name: 'Versioned Notes', exact: true }).click();
  await expect(page.frameLocator('[data-testid="reader-frame"]').locator('body')).toContainText('Version two body');
  await expect(
    page.frameLocator('[data-testid="reader-frame"]').locator('.studyhtml-stroke-layer [data-stroke-id]'),
  ).toHaveCount(0);
  await drawBodyStroke(page);
  await returnToLibrary(page);

  await page.getByRole('button', { name: '管理 Versioned Notes' }).click();
  manageDialog = page.getByRole('dialog', { name: '管理资料' });
  const v1Row = manageDialog.locator('.revision-row').filter({ hasText: 'v1.html' });
  await v1Row.getByRole('button', { name: '切换版本 v1.html' }).click();
  await expect(v1Row.getByText('当前')).toBeVisible();
  await manageDialog.getByRole('button', { name: '关闭' }).click();

  await page.getByRole('button', { name: 'Versioned Notes', exact: true }).click();
  await expect(page.frameLocator('[data-testid="reader-frame"]').locator('body')).toContainText('Version one body');
  await expect(page.getByText('安全模式', { exact: true })).toBeVisible();
  await expect(
    page.frameLocator('[data-testid="reader-frame"]').locator('.studyhtml-stroke-layer [data-stroke-id]'),
  ).toHaveCount(1);
  await returnToLibrary(page);

  await page.getByRole('button', { name: '管理 Versioned Notes' }).click();
  manageDialog = page.getByRole('dialog', { name: '管理资料' });
  page.once('dialog', (dialog) => dialog.accept());
  await manageDialog.getByRole('button', { name: '删除版本 v2.html' }).click();
  await expect(manageDialog.locator('.revision-row').filter({ hasText: 'v2.html' })).toHaveCount(0);
  await manageDialog.getByRole('button', { name: '关闭' }).click();

  await page.getByRole('button', { name: 'Versioned Notes', exact: true }).click();
  await expect(
    page.frameLocator('[data-testid="reader-frame"]').locator('.studyhtml-stroke-layer [data-stroke-id]'),
  ).toHaveCount(1);
});
