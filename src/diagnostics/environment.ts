import { BUILD_ID } from '../build-info';
import { APP_VERSION } from '../version';

export interface DiagnosticEnvironment extends Record<string, unknown> {
  appVersion: string;
  buildId: string;
  userAgent: string;
  platform: string;
  language: string;
  hardwareConcurrency: number | null;
  deviceMemory: number | null;
  viewport: {
    width: number;
    height: number;
    devicePixelRatio: number;
    visualViewport: { width: number; height: number; offsetTop: number; scale: number } | null;
  };
  orientation: string;
  displayMode: string;
  online: boolean;
  secureContext: boolean;
  loadedAssets: string[];
  cacheNames: string[];
  serviceWorker: {
    controlled: boolean;
    scriptURL: string | null;
    scope: string | null;
    activeState: string | null;
    waiting: boolean;
  } | null;
  memory: {
    usedJSHeapSize: number;
    totalJSHeapSize: number;
    jsHeapSizeLimit: number;
  } | null;
  storage: { usage: number | null; quota: number | null };
  capabilities: {
    cssSupports: boolean;
    dynamicViewportUnits: boolean | null;
    safeAreaInsets: boolean | null;
    indexedDB: boolean;
    messageChannel: boolean;
    pointerEvents: boolean;
    resizeObserver: boolean;
    coalescedEvents: boolean;
  };
  webView: { provider: string | null; version: string | null };
  unavailable: string[];
}

export interface StudyHTMLPlatformDiagnostics {
  webView?: { provider?: unknown; version?: unknown };
}

declare global {
  interface Window {
    StudyHTMLPlatform?: StudyHTMLPlatformDiagnostics;
  }
}

function displayMode(): string {
  if (typeof matchMedia !== 'function') return 'unavailable';
  for (const mode of ['standalone', 'minimal-ui', 'fullscreen']) {
    if (matchMedia(`(display-mode: ${mode})`).matches) return mode;
  }
  return 'browser';
}

function boundedString(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim().slice(0, 80) : null;
}

function collectCapabilities(unavailable: string[]): DiagnosticEnvironment['capabilities'] {
  const css = globalThis.CSS;
  const cssSupports = typeof css?.supports === 'function';
  let dynamicViewportUnits: boolean | null = null;
  let safeAreaInsets: boolean | null = null;
  if (cssSupports) {
    try {
      dynamicViewportUnits = css.supports('height', '100dvh');
      safeAreaInsets = css.supports('bottom', 'env(safe-area-inset-bottom)');
    } catch {
      unavailable.push('cssSupports');
    }
  } else {
    unavailable.push('cssSupports');
  }
  const pointerEvents = typeof PointerEvent === 'function';
  const coalescedEvents = pointerEvents && typeof PointerEvent.prototype.getCoalescedEvents === 'function';
  const capabilities = {
    cssSupports,
    dynamicViewportUnits,
    safeAreaInsets,
    indexedDB: 'indexedDB' in globalThis,
    messageChannel: typeof MessageChannel === 'function',
    pointerEvents,
    resizeObserver: typeof ResizeObserver === 'function',
    coalescedEvents,
  };
  for (const key of ['indexedDB', 'messageChannel', 'pointerEvents', 'resizeObserver', 'coalescedEvents'] as const) {
    if (!capabilities[key]) unavailable.push(key);
  }
  return capabilities;
}

export async function collectDiagnosticEnvironment(): Promise<DiagnosticEnvironment> {
  const unavailable: string[] = [];
  const visual = globalThis.visualViewport;
  if (!visual) unavailable.push('visualViewport');
  if (typeof performance === 'undefined' || typeof performance.getEntriesByType !== 'function') {
    unavailable.push('resourceTiming');
  }
  if (typeof caches === 'undefined') unavailable.push('caches');
  if (!navigator.serviceWorker) unavailable.push('serviceWorker');
  if (!navigator.storage?.estimate) unavailable.push('storageEstimate');
  const memory = typeof performance === 'undefined'
    ? undefined
    : (performance as Performance & {
      memory?: { usedJSHeapSize: number; totalJSHeapSize: number; jsHeapSizeLimit: number };
    }).memory;
  if (!memory) unavailable.push('jsHeapSize');

  const loadedAssets = typeof performance !== 'undefined' && typeof performance.getEntriesByType === 'function'
    ? performance.getEntriesByType('resource')
      .map((entry) => {
        try {
          const url = new URL(entry.name);
          return url.pathname.startsWith('/assets/') ? url.pathname : null;
        } catch {
          return null;
        }
      })
      .filter((path): path is string => Boolean(path))
    : [];

  let cacheNames: string[] = [];
  if (typeof caches !== 'undefined') {
    try {
      cacheNames = await caches.keys();
    } catch {
      unavailable.push('cacheStorage');
    }
  }

  let serviceWorker: DiagnosticEnvironment['serviceWorker'] = null;
  if (navigator.serviceWorker) {
    try {
      const registration = await navigator.serviceWorker.getRegistration();
      const controller = navigator.serviceWorker.controller;
      serviceWorker = {
        controlled: Boolean(controller),
        scriptURL: controller?.scriptURL || registration?.active?.scriptURL || registration?.waiting?.scriptURL || null,
        scope: registration?.scope || null,
        activeState: registration?.active?.state || null,
        waiting: Boolean(registration?.waiting),
      };
    } catch {
      unavailable.push('serviceWorkerRegistration');
    }
  }

  let storage: DiagnosticEnvironment['storage'] = { usage: null, quota: null };
  if (navigator.storage?.estimate) {
    try {
      const estimate = await navigator.storage.estimate();
      storage = { usage: estimate.usage ?? null, quota: estimate.quota ?? null };
    } catch {
      unavailable.push('storageEstimate');
    }
  }

  const deviceMemory = (navigator as Navigator & { deviceMemory?: number }).deviceMemory;
  const capabilities = collectCapabilities(unavailable);
  const webView = window.StudyHTMLPlatform?.webView;
  return {
    appVersion: APP_VERSION,
    buildId: BUILD_ID,
    userAgent: navigator.userAgent || 'unavailable',
    platform: navigator.platform || 'unavailable',
    language: navigator.language || 'unavailable',
    hardwareConcurrency: navigator.hardwareConcurrency || null,
    deviceMemory: deviceMemory ?? null,
    viewport: {
      width: innerWidth,
      height: innerHeight,
      devicePixelRatio,
      visualViewport: visual
        ? { width: visual.width, height: visual.height, offsetTop: visual.offsetTop, scale: visual.scale }
        : null,
    },
    orientation: screen.orientation?.type || (innerWidth >= innerHeight ? 'landscape' : 'portrait'),
    displayMode: displayMode(),
    online: navigator.onLine,
    secureContext: globalThis.isSecureContext ?? false,
    loadedAssets,
    cacheNames,
    serviceWorker,
    memory: memory
      ? {
        usedJSHeapSize: memory.usedJSHeapSize,
        totalJSHeapSize: memory.totalJSHeapSize,
        jsHeapSizeLimit: memory.jsHeapSizeLimit,
      }
      : null,
    storage,
    capabilities,
    webView: {
      provider: boundedString(webView?.provider),
      version: boundedString(webView?.version),
    },
    unavailable,
  };
}
