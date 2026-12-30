import { expect, test, type Page } from '@playwright/test';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import type { DiagnosticReport } from '../../src/diagnostics/recorder';

const workspace = process.cwd();
const medicalFile = process.env.STUDYHTML_TEST_TEXTBOOK
  ? path.resolve(process.env.STUDYHTML_TEST_TEXTBOOK)
  : path.join(workspace, 'local-test-data', 'medical-textbook.html');

async function importHtml(
  page: Page,
  input: string | { name: string; mimeType: string; buffer: Buffer },
  trust: 'safe' | 'interactive' = 'safe',
) {
  await page.getByTestId('file-input').setInputFiles(input);
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.getByRole('button', {
    name: trust === 'safe' ? '安全阅读' : '信任并启用交互',
  }).click();
  await expect(page.getByTestId('reader-page')).toBeVisible();
  await expect(page.getByTestId('reader-status')).toContainText('已保存', { timeout: 30_000 });
}

async function exportDiagnostics(page: Page): Promise<DiagnosticReport> {
  const downloadPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: '导出 JSON' }).click();
  const download = await downloadPromise;
  const downloadPath = await download.path();
  expect(downloadPath).not.toBeNull();
  return JSON.parse(await readFile(downloadPath!, 'utf8')) as DiagnosticReport;
}

test('diagnostics captures medical import, runtime geometry, and sanitized timing evidence', async ({ page }) => {
  test.skip(!existsSync(medicalFile), '缺少本地私人医学教材样本（STUDYHTML_TEST_TEXTBOOK 或 local-test-data/medical-textbook.html）');
  await page.setViewportSize({ width: 1284, height: 834 });
  await page.goto('/');
  await page.getByTestId('open-diagnostics').click();
  await page.getByRole('button', { name: '开始记录' }).click();
  await page.getByRole('button', { name: '关闭诊断' }).click();

  await importHtml(page, medicalFile, 'interactive');
  const frame = page.frameLocator('[data-testid="reader-frame"]');
  await expect(frame.locator('mjx-container').first()).toBeVisible({ timeout: 30_000 });
  await page.getByTestId('toggle-toc').click();
  await page.getByTestId('toggle-notes').click();
  await frame.locator('body').evaluate(() => window.scrollTo(0, 800));
  await page.waitForTimeout(600);

  await page.getByTestId('open-reader-diagnostics').click();
  await page.getByRole('button', { name: '停止记录' }).click();
  const report = await exportDiagnostics(page);
  const eventNames = report.events.map((event) => event.name);

  expect(report.environment.appVersion).toBe('0.8.1-alpha');
  expect(report.environment.buildId).not.toBe('dev');
  expect(report.runtimeVersion).toContain('0.8.1-alpha-runtime');
  expect(eventNames).toEqual(expect.arrayContaining([
    'file-selected',
    'analysis-complete',
    'trust-confirmed',
    'reader-ready',
    'runtime:runtime-ready',
    'runtime:mathjax-complete',
  ]));
  expect(report.timings['file-read']).toBeDefined();
  expect(report.timings['document-analysis']).toBeDefined();
  expect(report.timings['database-import']).toBeDefined();
  expect(report.timings['document-copy']).toBeDefined();
  expect(report.timings['document-copy'].count).toBeGreaterThan(0);
  expect(report.outerLayouts.length).toBeGreaterThan(0);
  expect(report.runtimeSnapshots.some((snapshot) => snapshot.layout && snapshot.nodes)).toBe(true);
  expect(report.runtimeSnapshots.some((snapshot) => snapshot.layout?.overlayHeight !== undefined)).toBe(true);

  const json = JSON.stringify(report);
  expect(json).not.toContain('medical-textbook.html');
  expect(json).not.toContain('"points"');
  expect(json).not.toContain('"strokeId"');
});

test('starting diagnostics in an open reader does not reload the iframe and records collapsed geometry', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 1284, height: 834 });
  await page.goto('/');
  await importHtml(page, {
    name: 'diagnostics-layout.html',
    mimeType: 'text/html',
    buffer: Buffer.from('<!doctype html><title>Diagnostics Layout</title><h1>Diagnostics Layout</h1><p>Layout evidence.</p><div style="height: 1600px"></div>'),
  });
  await page.getByTestId('reader-frame').evaluate((element) => {
    const state = window as Window & { __diagnosticFrameLoads?: number };
    state.__diagnosticFrameLoads = 0;
    element.addEventListener('load', () => {
      state.__diagnosticFrameLoads = (state.__diagnosticFrameLoads || 0) + 1;
    });
  });

  await page.getByTestId('open-reader-diagnostics').click();
  await page.getByRole('button', { name: '开始记录' }).click();
  await page.getByRole('button', { name: '关闭诊断' }).click();
  if (await page.getByTestId('toggle-toc').getAttribute('aria-expanded') === 'true') {
    await page.getByTestId('toggle-toc').click();
  }
  if (await page.getByTestId('toggle-notes').getAttribute('aria-expanded') === 'true') {
    await page.getByTestId('toggle-notes').click();
  }
  await expect(page.getByTestId('toc-panel')).toBeHidden();
  await expect(page.getByTestId('notes-panel')).toBeHidden();
  await page.frameLocator('[data-testid="reader-frame"]').locator('body').evaluate(() => window.scrollTo(0, 600));
  await page.waitForTimeout(600);

  const geometry = await page.evaluate(() => {
    const rect = (selector: string) => {
      const element = document.querySelector(selector);
      if (!element) return null;
      const box = element.getBoundingClientRect();
      return { top: box.top, bottom: box.bottom, width: box.width, height: box.height };
    };
    return {
      workspace: rect('.reader-workspace'),
      stage: rect('.document-stage'),
      scroll: rect('.document-scroll'),
      frame: rect('.document-frame'),
    };
  });
  console.info('both-collapsed baseline geometry', JSON.stringify(geometry));
  await page.frameLocator('[data-testid="reader-frame"]').locator('body').evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(100);
  await page.screenshot({ path: testInfo.outputPath('both-collapsed.png'), fullPage: true });

  await page.getByTestId('open-reader-diagnostics').click();
  await page.getByRole('button', { name: '停止记录' }).click();
  const report = await exportDiagnostics(page);
  const collapsed = report.outerLayouts.filter((layout) => {
    const snapshot = layout as { sidebars?: { toc: string; notes: string } };
    return snapshot.sidebars?.toc === 'none' && snapshot.sidebars?.notes === 'none';
  });

  expect(collapsed.length).toBeGreaterThan(0);
  expect(collapsed.at(-1)).toMatchObject({
    workspace: { rect: { bottom: expect.any(Number) } },
    stage: { rect: { bottom: expect.any(Number) } },
    scroll: { rect: { bottom: expect.any(Number) } },
    frame: { rect: { bottom: expect.any(Number) } },
    unusedBottomPx: expect.any(Number),
  });
  expect(await page.getByTestId('reader-frame').evaluate(() => (
    window as Window & { __diagnosticFrameLoads?: number }
  ).__diagnosticFrameLoads)).toBe(0);
});

test('one diagnostics recording can mark body, note, scrolling, and layout scenes', async ({ page }) => {
  await page.goto('/');
  await importHtml(page, {
    name: 'diagnostics-scenes.html',
    mimeType: 'text/html',
    buffer: Buffer.from('<!doctype html><title>Diagnostics Scenes</title><h1>Diagnostics Scenes</h1><div style="height: 1400px"></div>'),
  });
  await page.getByTestId('open-reader-diagnostics').click();
  await page.getByRole('button', { name: '开始记录' }).click();

  for (const scene of ['layout', 'scrolling', 'body-handwriting', 'note-handwriting']) {
    await page.getByRole('combobox', { name: '诊断场景' }).selectOption(scene);
    await page.getByRole('button', { name: '标记场景' }).click();
  }

  await page.getByRole('button', { name: '停止记录' }).click();
  const report = await exportDiagnostics(page);
  expect(report.sceneMarkers.map((marker) => marker.scene)).toEqual([
    'layout',
    'scrolling',
    'body-handwriting',
    'note-handwriting',
  ]);
  expect(report.environment.capabilities).toMatchObject({
    cssSupports: true,
    dynamicViewportUnits: true,
    indexedDB: true,
    messageChannel: true,
    pointerEvents: true,
    resizeObserver: true,
  });
  expect(report.outerLayouts.at(-1)).toHaveProperty('readerBottomGapPx');
});
