import { afterEach, describe, expect, it, vi } from 'vitest';
import { detectPlatform } from './detect';

afterEach(() => vi.unstubAllGlobals());

describe('detectPlatform', () => {
  it('defaults to the Web/PWA platform', () => {
    vi.stubGlobal('__STUDYHTML_PLATFORM__', undefined);
    vi.stubGlobal('StudyHTMLNative', undefined);

    expect(detectPlatform()).toBe('web');
  });

  it('uses the compile-time Android marker', () => {
    vi.stubGlobal('__STUDYHTML_PLATFORM__', 'android');
    vi.stubGlobal('StudyHTMLNative', undefined);

    expect(detectPlatform()).toBe('android');
  });

  it('recognizes the native bridge object as a fail-closed fallback', () => {
    vi.stubGlobal('__STUDYHTML_PLATFORM__', undefined);
    vi.stubGlobal('StudyHTMLNative', { postMessage: vi.fn() });

    expect(detectPlatform()).toBe('android');
  });
});
