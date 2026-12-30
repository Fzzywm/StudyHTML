import { afterEach, describe, expect, it, vi } from 'vitest';
import { collectDiagnosticEnvironment } from './environment';

afterEach(() => vi.unstubAllGlobals());

describe('collectDiagnosticEnvironment', () => {
  it('reports unsupported browser APIs instead of inventing values', async () => {
    vi.stubGlobal('caches', undefined);
    vi.stubGlobal('navigator', { onLine: true, language: 'zh-CN' });

    const environment = await collectDiagnosticEnvironment();

    expect(environment.unavailable).toEqual(expect.arrayContaining(['caches', 'serviceWorker', 'visualViewport']));
    expect(environment.serviceWorker).toBeNull();
    expect(environment.cacheNames).toEqual([]);
  });

  it('collects build, viewport, asset, cache, and Service Worker identity', async () => {
    const getRegistration = vi.fn().mockResolvedValue({ scope: '/', active: { state: 'activated' }, waiting: null });
    vi.stubGlobal('navigator', {
      onLine: false,
      language: 'zh-CN',
      serviceWorker: { controller: { scriptURL: 'http://localhost/sw.js' }, getRegistration },
    });
    vi.stubGlobal('caches', { keys: vi.fn().mockResolvedValue(['studyhtml-shell-test']) });
    vi.stubGlobal('innerWidth', 1280);
    vi.stubGlobal('innerHeight', 800);
    vi.stubGlobal('devicePixelRatio', 2);
    vi.stubGlobal('isSecureContext', true);
    vi.stubGlobal('matchMedia', vi.fn().mockReturnValue({ matches: true }));
    vi.spyOn(performance, 'getEntriesByType').mockReturnValue([
      { name: 'http://localhost/assets/index-12345678.js', initiatorType: 'script' },
      { name: 'http://localhost/assets/index-abcdefgh.css', initiatorType: 'link' },
      { name: 'http://localhost/private.html', initiatorType: 'fetch' },
    ] as unknown as PerformanceEntry[]);

    const environment = await collectDiagnosticEnvironment();

    expect(environment).toMatchObject({
      appVersion: '0.8.0-alpha',
      buildId: expect.any(String),
      viewport: { width: 1280, height: 800, devicePixelRatio: 2 },
      online: false,
      secureContext: true,
      displayMode: 'standalone',
      loadedAssets: [
        '/assets/index-12345678.js',
        '/assets/index-abcdefgh.css',
      ],
      cacheNames: ['studyhtml-shell-test'],
      serviceWorker: {
        controlled: true,
        scriptURL: 'http://localhost/sw.js',
        scope: '/',
        activeState: 'activated',
        waiting: false,
      },
    });
    expect(getRegistration).toHaveBeenCalledTimes(1);
  });

  it('reports CSS and API capabilities plus reserved WebView identity', async () => {
    vi.stubGlobal('navigator', { onLine: true, language: 'zh-CN', userAgent: 'test-agent', platform: 'test-platform' });
    vi.stubGlobal('caches', undefined);
    vi.stubGlobal('CSS', {
      supports: vi.fn((_property: string, value: string) => value === '100dvh'),
    });
    vi.stubGlobal('indexedDB', {});
    vi.stubGlobal('MessageChannel', class {});
    vi.stubGlobal('PointerEvent', class {
      getCoalescedEvents() {
        return [];
      }
    });
    vi.stubGlobal('ResizeObserver', class {});
    vi.stubGlobal('StudyHTMLPlatform', {
      webView: { provider: 'Android WebView', version: '123.0.0.0' },
    });

    const environment = await collectDiagnosticEnvironment();

    expect(environment.capabilities).toEqual({
      cssSupports: true,
      dynamicViewportUnits: true,
      safeAreaInsets: false,
      indexedDB: true,
      messageChannel: true,
      pointerEvents: true,
      resizeObserver: true,
      coalescedEvents: true,
    });
    expect(environment.webView).toEqual({ provider: 'Android WebView', version: '123.0.0.0' });
  });
});
