import { afterEach, describe, expect, it, vi } from 'vitest';
import { collectOuterLayout } from './layout';

afterEach(() => {
  document.body.innerHTML = '';
  vi.unstubAllGlobals();
});

describe('collectOuterLayout', () => {
  it('returns null outside the reader', () => {
    expect(collectOuterLayout()).toBeNull();
  });

  it('captures vertical geometry, grid rows, panels, and chrome heights', () => {
    document.body.innerHTML = `
      <div class="reader-page">
        <header class="reader-header"></header>
        <div class="handwriting-toolbar"></div>
        <div class="pwa-notice"></div>
        <div class="reader-notices"></div>
        <div class="reader-workspace toc-is-closed notes-is-closed">
          <aside class="toc-panel"></aside>
          <main class="document-stage"><div class="document-scroll"><iframe class="document-frame"></iframe></div></main>
          <aside class="notes-panel"></aside>
        </div>
      </div>`;
    const workspace = document.querySelector('.reader-workspace') as HTMLElement;
    Object.defineProperty(workspace, 'clientHeight', { value: 500 });
    Object.defineProperty(workspace, 'scrollHeight', { value: 500 });
    vi.spyOn(workspace, 'getBoundingClientRect').mockReturnValue({
      x: 0, y: 100, left: 0, top: 100, right: 1280, bottom: 600, width: 1280, height: 500, toJSON: () => ({}),
    });
    vi.spyOn(document.querySelector('.document-frame')!, 'getBoundingClientRect').mockReturnValue({
      x: 0, y: 100, left: 0, top: 100, right: 1280, bottom: 600, width: 1280, height: 500, toJSON: () => ({}),
    });

    const layout = collectOuterLayout();

    expect(layout).toMatchObject({
      workspace: { rect: { height: 500, bottom: 600 }, clientHeight: 500, scrollHeight: 500 },
      sidebars: { toc: 'none', notes: 'none' },
      gridTemplateRows: expect.any(String),
      gridTemplateColumns: expect.any(String),
      chrome: { header: expect.any(Object), toolbar: expect.any(Object), pwaNotice: expect.any(Object), notices: expect.any(Object) },
    });
    expect(layout?.unusedBottomPx).toBe(0);
  });

  it('reports the signed reader bottom gap against the visual viewport', () => {
    document.body.innerHTML = `
      <div class="reader-page">
        <div class="reader-workspace">
          <main class="document-stage"><div class="document-scroll"><iframe class="document-frame"></iframe></div></main>
        </div>
      </div>`;
    vi.stubGlobal('innerHeight', 800);
    vi.stubGlobal('visualViewport', { width: 1280, height: 580, offsetTop: 20, scale: 1 });
    vi.spyOn(document.querySelector('.reader-page')!, 'getBoundingClientRect').mockReturnValue({
      x: 0, y: 0, left: 0, top: 0, right: 1280, bottom: 580, width: 1280, height: 580, toJSON: () => ({}),
    });

    const layout = collectOuterLayout();

    expect(layout?.viewportBottomPx).toBe(600);
    expect(layout?.readerBottomGapPx).toBe(20);
  });
});
