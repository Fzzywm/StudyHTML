import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const root = process.cwd();

function pngDimensions(file: string): { width: number; height: number } {
  const bytes = readFileSync(path.join(root, file));
  expect(bytes.subarray(1, 4).toString('ascii')).toBe('PNG');
  return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
}

function netlifyHeadersFor(urlPath: string): Record<string, string> {
  const lines = readFileSync(path.join(root, 'public/_headers'), 'utf8').split(/\r?\n/);
  const headers: Record<string, string> = {};
  let inSection = false;

  for (const line of lines) {
    if (!line.trim()) {
      inSection = false;
      continue;
    }
    if (!/^\s/.test(line)) {
      inSection = line.trim() === urlPath;
      continue;
    }
    if (!inSection) continue;
    const separator = line.indexOf(':');
    if (separator === -1) continue;
    headers[line.slice(0, separator).trim().toLowerCase()] = line.slice(separator + 1).trim();
  }

  return headers;
}

describe('PWA manifest and install assets', () => {
  it('declares standalone metadata, root scope and required icon purposes', () => {
    const manifest = JSON.parse(readFileSync(path.join(root, 'public/manifest.webmanifest'), 'utf8'));

    expect(manifest).toMatchObject({
      id: '/',
      name: 'StudyHTML 本地笔记阅读器',
      short_name: 'StudyHTML',
      start_url: '/',
      scope: '/',
      display: 'standalone',
      theme_color: '#f4f6f8',
      background_color: '#f3f5f7',
      lang: 'zh-CN',
    });
    expect(manifest.icons).toEqual(expect.arrayContaining([
      expect.objectContaining({ src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' }),
      expect.objectContaining({ src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' }),
      expect.objectContaining({ src: '/icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' }),
    ]));
  });

  it('ships valid 192 and 512 pixel PNG icons', () => {
    expect(pngDimensions('public/icons/icon-192.png')).toEqual({ width: 192, height: 192 });
    expect(pngDimensions('public/icons/icon-512.png')).toEqual({ width: 512, height: 512 });
    expect(pngDimensions('public/icons/icon-maskable-512.png')).toEqual({ width: 512, height: 512 });
  });

  it('links install metadata and safe-area viewport from index.html', () => {
    const html = readFileSync(path.join(root, 'index.html'), 'utf8');

    expect(html).toContain('rel="manifest"');
    expect(html).toContain('href="%BASE_URL%manifest.webmanifest"');
    expect(html).toContain('viewport-fit=cover');
    expect(html).toContain('apple-mobile-web-app-capable');
    expect(html).toContain('name="theme-color"');
  });

  it('serves the manifest with an install-safe MIME type on Netlify', () => {
    expect(netlifyHeadersFor('/manifest.webmanifest')['content-type'])
      .toBe('application/manifest+json; charset=utf-8');
  });

  it('keeps the Service Worker updateable and hashed assets immutable on Netlify', () => {
    expect(netlifyHeadersFor('/sw.js')['cache-control'])
      .toBe('no-cache, no-store, must-revalidate');
    expect(netlifyHeadersFor('/assets/*')['cache-control'])
      .toBe('public, max-age=31536000, immutable');
  });

  it('preserves safe-area padding in narrow layouts and defines coarse-pointer touch targets', () => {
    const css = readFileSync(path.join(root, 'src/styles.css'), 'utf8');

    expect(css).toContain('padding: calc(20px + env(safe-area-inset-top)) calc(16px + env(safe-area-inset-right)) calc(12px + env(safe-area-inset-bottom)) calc(16px + env(safe-area-inset-left));');
    expect(css).toContain('padding: 14px calc(16px + env(safe-area-inset-right)) calc(40px + env(safe-area-inset-bottom)) calc(16px + env(safe-area-inset-left));');
    expect(css).toContain('@media (pointer: coarse)');
    expect(css).toContain('min-height: 44px;');
  });
});
