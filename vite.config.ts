import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { sourceFingerprint } from './scripts/build-identity.mjs';

function buildId(): string {
  try {
    const commit = execFileSync('git', ['rev-parse', '--short', 'HEAD'], { encoding: 'utf8' }).trim();
    const dirty = execFileSync('git', ['status', '--porcelain'], { encoding: 'utf8' }).trim() ? '-dirty' : '';
    return `${commit}${dirty}-${sourceFingerprint(path.resolve('.'))}` || 'unknown';
  } catch {
    return 'unknown';
  }
}

export default defineConfig(({ mode }) => ({
  base: mode === 'android' ? './' : '/',
  plugins: [react()],
  define: {
    __STUDYHTML_BUILD_ID__: JSON.stringify(buildId()),
    __STUDYHTML_PLATFORM__: JSON.stringify(mode === 'android' ? 'android' : 'web'),
  },
  test: {
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.ts'],
    include: ['src/**/*.test.{ts,tsx}'],
    restoreMocks: true,
  },
}));
