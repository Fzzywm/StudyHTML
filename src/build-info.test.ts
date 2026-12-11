import { describe, expect, it } from 'vitest';
import { BUILD_ID } from './build-info';
import { APP_VERSION } from './version';

describe('build identity', () => {
  it('exposes a non-empty build id and candidate version', () => {
    expect(BUILD_ID.length).toBeGreaterThan(0);
    expect(BUILD_ID).toMatch(/^(?:[0-9a-f]{7,}(?:-dirty)?-[0-9a-f]{12}|unknown)$/);
    expect(APP_VERSION).toBe('0.6.1-alpha');
  });
});
