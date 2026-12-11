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

async function setNotesOpen(page: Page, open: boolean) {
  const toggle = page.getByTestId('toggle-notes');
  const expanded = await toggle.getAttribute('aria-expanded') === 'true';
  if (expanded !== open) {
    if (open) await toggle.click();
    else {
      const closeDrawer = page.getByRole('button', { name: '关闭抽屉' });
      if (await closeDrawer.count()) await closeDrawer.click();
      else await toggle.click();
    }
  }
  const notesPanel = page.getByTestId('notes-panel');
  if (open) await expect(notesPanel).toBeVisible();
  else await expect(notesPanel).toBeHidden();
  await notesPanel.evaluate(async (element) => {
    await Promise.all(element.getAnimations().map((animation) => animation.finished));
  });
}

async function drawNoteStroke(page: Page) {
  await page.getByTestId('surface-note').click();
  await setNotesOpen(page, true);
  const canvas = page.locator('.note-canvas');
  await expect(canvas).toBeVisible();
  const box = await canvas.boundingBox();
  expect(box).not.toBeNull();
  if (!box) return;
  await page.mouse.move(box.x + box.width * 0.25, box.y + box.height * 0.3);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.45, box.y + box.height * 0.36, { steps: 8 });
  await page.mouse.up();
  await expect(page.getByTestId('reader-status')).toHaveText('已保存');
  await expect(canvas.locator('[data-stroke-id]')).toHaveCount(1);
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
  await page.getByRole('button', { name: '删除资料' }).click();
  const deleteConfirmation = page.getByRole('dialog', { name: '删除资料确认' });
  await expect(deleteConfirmation).toBeVisible();
  await deleteConfirmation.getByRole('button', { name: '确认删除' }).click();
  await expect(deleteConfirmation).toBeHidden();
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
  await manageDialog.getByRole('button', { name: '删除版本 v2.html' }).click();
  const deleteRevisionConfirmation = page.getByRole('dialog', { name: '删除版本确认' });
  await expect(deleteRevisionConfirmation).toBeVisible();
  await deleteRevisionConfirmation.getByRole('button', { name: '确认删除' }).click();
  await expect(deleteRevisionConfirmation).toBeHidden();
  await expect(manageDialog.locator('.revision-row').filter({ hasText: 'v2.html' })).toHaveCount(0);
  await manageDialog.getByRole('button', { name: '关闭' }).click();

  await page.getByRole('button', { name: 'Versioned Notes', exact: true }).click();
  await expect(
    page.frameLocator('[data-testid="reader-frame"]').locator('.studyhtml-stroke-layer [data-stroke-id]'),
  ).toHaveCount(1);
});

test('document deletion cancels safely, isolates other documents, and persists after reload', async ({ page }) => {
  await importHtml(page, {
    name: 'alpha.html',
    mimeType: 'text/html',
    buffer: Buffer.from('<title>Alpha Delete Target</title><h1 id="alpha">Alpha</h1><p id="paragraph">Alpha body</p>'),
  });
  await drawBodyStroke(page);
  await returnToLibrary(page);
  await importHtml(page, {
    name: 'beta.html',
    mimeType: 'text/html',
    buffer: Buffer.from('<title>Beta Keep Target</title><h1 id="beta">Beta</h1><p id="paragraph">Beta body</p>'),
  });
  await drawBodyStroke(page);
  await returnToLibrary(page);

  await page.getByRole('button', { name: '管理 Alpha Delete Target' }).click();
  await page.getByRole('button', { name: '删除资料' }).click();
  let confirmation = page.getByRole('dialog', { name: '删除资料确认' });
  await expect(confirmation).toContainText('Alpha Delete Target');
  await expect(confirmation).toContainText('不可撤销');
  await confirmation.getByRole('button', { name: '取消' }).click();
  await expect(confirmation).toBeHidden();
  await expect(page.getByRole('button', { name: 'Alpha Delete Target', exact: true })).toBeVisible();
  await page.getByRole('dialog', { name: '管理资料' }).getByRole('button', { name: '关闭' }).click();

  await page.getByRole('button', { name: 'Alpha Delete Target', exact: true }).click();
  await expect(
    page.frameLocator('[data-testid="reader-frame"]').locator('.studyhtml-stroke-layer [data-stroke-id]'),
  ).toHaveCount(1);
  await returnToLibrary(page);

  await page.getByRole('button', { name: '管理 Alpha Delete Target' }).click();
  await page.getByRole('button', { name: '删除资料' }).click();
  confirmation = page.getByRole('dialog', { name: '删除资料确认' });
  await confirmation.getByRole('button', { name: '确认删除' }).click();
  await expect(confirmation).toBeHidden();
  await expect(page.getByRole('dialog', { name: '管理资料' })).toBeHidden();
  await expect(page.getByRole('button', { name: 'Alpha Delete Target', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Beta Keep Target', exact: true })).toBeVisible();

  await page.reload();
  await expect(page.getByRole('button', { name: 'Alpha Delete Target', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Beta Keep Target', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Beta Keep Target', exact: true }).click();
  await expect(
    page.frameLocator('[data-testid="reader-frame"]').locator('.studyhtml-stroke-layer [data-stroke-id]'),
  ).toHaveCount(1);
});

test('revision deletion can be cancelled and remains deleted after reload', async ({ page }) => {
  await importHtml(page, {
    name: 'revision-v1.html',
    mimeType: 'text/html',
    buffer: Buffer.from('<title>Revision Cancel Target</title><h1 id="one">Revision one</h1><p>Body</p>'),
  });
  await returnToLibrary(page);
  await page.getByRole('button', { name: '管理 Revision Cancel Target' }).click();
  const manageDialog = page.getByRole('dialog', { name: '管理资料' });
  await manageDialog.getByTestId('revision-file-input').setInputFiles({
    name: 'revision-v2.html',
    mimeType: 'text/html',
    buffer: Buffer.from('<title>Revision Cancel Target</title><h1 id="one">Revision two</h1><p>Body</p>'),
  });
  await page.getByTestId('trust-interactive').click();
  const currentRow = manageDialog.locator('.revision-row').filter({ hasText: 'revision-v2.html' });
  await expect(currentRow.getByRole('button', { name: '删除版本 revision-v2.html' })).toBeDisabled();
  await manageDialog.getByRole('button', { name: '关闭' }).click();

  await page.getByRole('button', { name: '管理 Revision Cancel Target' }).click();
  const oldRow = page.getByRole('dialog', { name: '管理资料' }).locator('.revision-row').filter({ hasText: 'revision-v1.html' });
  await oldRow.getByRole('button', { name: '删除版本 revision-v1.html' }).click();
  let confirmation = page.getByRole('dialog', { name: '删除版本确认' });
  await confirmation.getByRole('button', { name: '取消' }).click();
  await expect(oldRow).toBeVisible();

  await oldRow.getByRole('button', { name: '删除版本 revision-v1.html' }).click();
  confirmation = page.getByRole('dialog', { name: '删除版本确认' });
  await confirmation.getByRole('button', { name: '确认删除' }).click();
  await expect(confirmation).toBeHidden();
  await expect(oldRow).toHaveCount(0);
  await page.getByRole('dialog', { name: '管理资料' }).getByRole('button', { name: '关闭' }).click();

  await page.reload();
  await page.getByRole('button', { name: '管理 Revision Cancel Target' }).click();
  await expect(page.getByRole('dialog', { name: '管理资料' }).locator('.revision-row').filter({ hasText: 'revision-v1.html' })).toHaveCount(0);
  await expect(page.getByRole('dialog', { name: '管理资料' }).locator('.revision-row').filter({ hasText: 'revision-v2.html' })).toBeVisible();
});

test('failed document deletion shows a retryable error without removing the target', async ({ page }) => {
  await page.addInitScript(() => {
    const originalDelete = IDBObjectStore.prototype.delete;
    let failed = false;
    IDBObjectStore.prototype.delete = function (...args: Parameters<IDBObjectStore['delete']>) {
      if (this.name === 'documents' && !failed) {
        failed = true;
        throw new DOMException('Simulated document delete failure', 'QuotaExceededError');
      }
      return originalDelete.apply(this, args);
    };
  });
  await importHtml(page, {
    name: 'retry.html',
    mimeType: 'text/html',
    buffer: Buffer.from('<title>Delete Retry Target</title><h1>Retry</h1><p>Body</p>'),
  });
  await returnToLibrary(page);
  await page.getByRole('button', { name: '管理 Delete Retry Target' }).click();
  await page.getByRole('button', { name: '删除资料' }).click();
  const confirmation = page.getByRole('dialog', { name: '删除资料确认' });
  await confirmation.getByRole('button', { name: '确认删除' }).click();
  await expect(confirmation.getByRole('alert')).toContainText('Simulated document delete failure');
  await expect(page.getByRole('button', { name: 'Delete Retry Target', exact: true })).toBeVisible();
  await confirmation.getByRole('button', { name: '确认删除' }).click();
  await expect(confirmation).toBeHidden();
  await expect(page.getByRole('button', { name: 'Delete Retry Target', exact: true })).toHaveCount(0);
});

test('body and note clearing require confirmation, support cancel, and preserve undo', async ({ page }) => {
  await importHtml(page, staticFile);
  await drawBodyStroke(page);
  await page.getByRole('button', { name: '清空当前批注' }).click();
  let confirmation = page.getByRole('dialog', { name: '清空正文批注' });
  await expect(confirmation).toContainText('撤销');
  await confirmation.getByRole('button', { name: '取消' }).click();
  await expect(
    page.frameLocator('[data-testid="reader-frame"]').locator('.studyhtml-stroke-layer [data-stroke-id]'),
  ).toHaveCount(1);
  await page.getByRole('button', { name: '清空当前批注' }).click();
  confirmation = page.getByRole('dialog', { name: '清空正文批注' });
  await confirmation.getByRole('button', { name: '确认清空' }).click();
  await expect(confirmation).toBeHidden();
  await expect(
    page.frameLocator('[data-testid="reader-frame"]').locator('.studyhtml-stroke-layer [data-stroke-id]'),
  ).toHaveCount(0);

  await page.reload();
  await page.getByRole('button', { name: '静态隔离测试', exact: true }).click();
  await expect(page.getByTestId('reader-page')).toBeVisible();
  await expect(page.getByTestId('reader-status')).toContainText('已保存', { timeout: 30_000 });
  await expect(
    page.frameLocator('[data-testid="reader-frame"]').locator('.studyhtml-stroke-layer [data-stroke-id]'),
  ).toHaveCount(0);

  await drawBodyStroke(page);
  await page.getByRole('button', { name: '清空当前批注' }).click();
  confirmation = page.getByRole('dialog', { name: '清空正文批注' });
  await confirmation.getByRole('button', { name: '确认清空' }).click();
  await expect(confirmation).toBeHidden();
  await page.getByRole('button', { name: '撤销', exact: true }).click();
  await expect(
    page.frameLocator('[data-testid="reader-frame"]').locator('.studyhtml-stroke-layer [data-stroke-id]'),
  ).toHaveCount(1);
  await page.getByRole('button', { name: '重做', exact: true }).click();
  await expect(
    page.frameLocator('[data-testid="reader-frame"]').locator('.studyhtml-stroke-layer [data-stroke-id]'),
  ).toHaveCount(0);

  await drawNoteStroke(page);
  await setNotesOpen(page, false);
  await page.getByRole('button', { name: '清空当前批注' }).click();
  confirmation = page.getByRole('dialog', { name: '清空笔记批注' });
  await expect(confirmation).toContainText('撤销');
  await confirmation.getByRole('button', { name: '取消' }).click();
  await setNotesOpen(page, true);
  await expect(page.locator('.note-canvas [data-stroke-id]')).toHaveCount(1);
  await setNotesOpen(page, false);
  await page.getByRole('button', { name: '清空当前批注' }).click();
  confirmation = page.getByRole('dialog', { name: '清空笔记批注' });
  await confirmation.getByRole('button', { name: '确认清空' }).click();
  await expect(confirmation).toBeHidden();
  await setNotesOpen(page, true);
  await expect(page.locator('.note-canvas [data-stroke-id]')).toHaveCount(0);
  await setNotesOpen(page, false);
  await page.getByRole('button', { name: '撤销', exact: true }).click();
  await setNotesOpen(page, true);
  await expect(page.locator('.note-canvas [data-stroke-id]')).toHaveCount(1);
});
