export type PlatformKind = 'web' | 'android';

declare global {
  var __STUDYHTML_PLATFORM__: PlatformKind | undefined;
}

export function detectPlatform(): PlatformKind {
  if (globalThis.__STUDYHTML_PLATFORM__ === 'android') return 'android';
  if (globalThis.__STUDYHTML_PLATFORM__ === 'web') return 'web';
  return typeof window !== 'undefined' && Boolean((window as Window & { StudyHTMLNative?: unknown }).StudyHTMLNative)
    ? 'android'
    : 'web';
}
