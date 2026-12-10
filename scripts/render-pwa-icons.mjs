import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { chromium } from '@playwright/test';

const root = process.cwd();
const browser = await chromium.launch({ headless: true });
try {
  const page = await browser.newPage();
  for (const [source, outputs] of [
    ['icon.svg', [['icon-192.png', 192], ['icon-512.png', 512]]],
    ['icon-maskable.svg', [['icon-maskable-512.png', 512]]],
  ]) {
    const svg = await readFile(path.join(root, 'public', 'icons', source), 'utf8');
    for (const [name, size] of outputs) {
      await page.setViewportSize({ width: size, height: size });
      await page.setContent(`<style>html,body{margin:0;width:${size}px;height:${size}px;overflow:hidden}svg{display:block;width:${size}px;height:${size}px}</style>${svg}`);
      await page.screenshot({ path: path.join(root, 'public', 'icons', name), omitBackground: false });
    }
  }
} finally {
  await browser.close();
}
