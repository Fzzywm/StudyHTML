import { expect, test, type Page } from '@playwright/test';

async function disableDvh(page: Page) {
  await page.route('**/assets/*.css', async (route) => {
    const response = await route.fetch();
    const body = (await response.text()).replaceAll('100dvh', '100unsupported');
    await route.fulfill({ response, body });
  });
}

async function setSidebars(page: Page, tocOpen: boolean, notesOpen: boolean) {
  const scrim = page.locator('.drawer-scrim');
  if (await scrim.isVisible()) await scrim.evaluate((element: HTMLButtonElement) => element.click());
  for (const [testId, expected] of [
    ['toggle-toc', tocOpen],
    ['toggle-notes', notesOpen],
  ] as const) {
    const toggle = page.getByTestId(testId);
    if ((await toggle.getAttribute('aria-expanded')) !== String(expected)) await toggle.click();
  }
  await expect(page.getByTestId('toggle-toc')).toHaveAttribute('aria-expanded', String(tocOpen));
  await expect(page.getByTestId('toggle-notes')).toHaveAttribute('aria-expanded', String(notesOpen));
}

async function expectReaderFillsViewport(page: Page) {
  await page.evaluate(() => new Promise<void>((resolve) => {
    requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
  }));
  const geometry = await page.evaluate(() => {
    const rect = (selector: string) => document.querySelector(selector)!.getBoundingClientRect();
    const visual = window.visualViewport;
    return {
      innerHeight,
      innerWidth,
      documentScrollHeight: document.documentElement.scrollHeight,
      documentScrollWidth: document.documentElement.scrollWidth,
      reader: rect('.reader-page'),
      workspace: rect('.reader-workspace'),
      frame: rect('.document-frame'),
      visualBottom: visual ? visual.height + visual.offsetTop : innerHeight,
    };
  });

  expect(geometry.documentScrollHeight).toBeLessThanOrEqual(geometry.innerHeight + 1);
  expect(geometry.documentScrollWidth).toBeLessThanOrEqual(geometry.innerWidth + 1);
  expect(geometry.reader.height).toBeGreaterThan(geometry.innerHeight * 0.95);
  expect(Math.abs(geometry.visualBottom - geometry.reader.bottom)).toBeLessThanOrEqual(1);
  expect(geometry.workspace.bottom - geometry.frame.bottom).toBeLessThanOrEqual(24);
}

test('reader keeps its viewport height when dvh declarations are unsupported', async ({ page }) => {
  await disableDvh(page);
  await page.setViewportSize({ width: 1284, height: 834 });
  await page.goto('/');
  await page.getByTestId('file-input').setInputFiles({
    name: 'viewport-fallback.html',
    mimeType: 'text/html',
    buffer: Buffer.from('<!doctype html><title>Viewport fallback</title><h1>Viewport fallback</h1><p>Reader geometry.</p><div style="height: 1400px"></div>'),
  });

  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  const dialogBox = await dialog.boundingBox();
  expect(dialogBox).not.toBeNull();
  expect(dialogBox!.y).toBeGreaterThanOrEqual(0);
  expect(dialogBox!.y + dialogBox!.height).toBeLessThanOrEqual(834);
  await page.getByTestId('trust-safe').click();
  await expect(page.getByTestId('reader-status')).toContainText('已保存');

  for (const viewport of [
    { width: 1284, height: 834 },
    { width: 834, height: 1112 },
  ]) {
    await page.setViewportSize(viewport);
    const combinations = viewport.width >= 1100
      ? [[false, false], [false, true], [true, false], [true, true]] as const
      : [[false, false], [true, false], [false, true]] as const;
    for (const [tocOpen, notesOpen] of combinations) {
      await setSidebars(page, tocOpen, notesOpen);
      await expectReaderFillsViewport(page);
    }
  }
});
