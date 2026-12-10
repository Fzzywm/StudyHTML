import { describe, expect, it, vi } from 'vitest';
import {
  canApplyPwaUpdate,
  getPwaAvailability,
  hasPendingPwaWrites,
  prepareAndRequestPwaUpdate,
  registerPwa,
  requestPwaUpdate,
  storagePressure,
  type PwaEnvironment,
} from './pwa';

function environment(overrides: Partial<PwaEnvironment> = {}): PwaEnvironment {
  return {
    isSecureContext: true,
    serviceWorker: {
      register: vi.fn().mockResolvedValue({ waiting: null }),
    } as unknown as ServiceWorkerContainer,
    ...overrides,
  };
}

describe('PWA registration and update policy', () => {
  it('treats every unresolved local write as an update blocker', () => {
    const idle = {
      readerUnsaved: false,
      settingsDirty: false,
      importing: false,
      jsonImporting: false,
      backupBusy: false,
      restoreBusy: false,
      pendingDatabaseWrites: 0,
    };

    expect(hasPendingPwaWrites(idle)).toBe(false);
    for (const key of Object.keys(idle) as Array<keyof typeof idle>) {
      expect(hasPendingPwaWrites({ ...idle, [key]: key === 'pendingDatabaseWrites' ? 1 : true }), key).toBe(true);
    }
  });

  it('does not register outside a secure context', async () => {
    const register = vi.fn();
    const env = environment({
      isSecureContext: false,
      serviceWorker: { register } as unknown as ServiceWorkerContainer,
    });

    expect(getPwaAvailability(env)).toBe('insecure');
    await expect(registerPwa(env)).resolves.toBeNull();
    expect(register).not.toHaveBeenCalled();
  });

  it('reports unsupported browsers without throwing', async () => {
    const env = environment({ serviceWorker: undefined });

    expect(getPwaAvailability(env)).toBe('unsupported');
    await expect(registerPwa(env)).resolves.toBeNull();
  });

  it('never registers the Web Service Worker in the Android app', async () => {
    const register = vi.fn();
    const env = environment({
      platform: 'android',
      serviceWorker: { register } as unknown as ServiceWorkerContainer,
    });

    expect(getPwaAvailability(env)).toBe('unsupported');
    await expect(registerPwa(env)).resolves.toBeNull();
    expect(register).not.toHaveBeenCalled();
  });

  it('registers the root Service Worker without caching the update check', async () => {
    const register = vi.fn().mockResolvedValue({ waiting: null });
    const env = environment({
      serviceWorker: { register } as unknown as ServiceWorkerContainer,
    });

    await expect(registerPwa(env)).resolves.toEqual({ waiting: null });
    expect(register).toHaveBeenCalledWith('/sw.js', {
      scope: '/',
      updateViaCache: 'none',
    });
  });

  it('blocks updates while writes are unresolved and only activates a waiting worker on request', () => {
    const postMessage = vi.fn();
    const registration = {
      waiting: { postMessage },
    } as unknown as ServiceWorkerRegistration;

    expect(canApplyPwaUpdate(true, registration)).toBe(false);
    expect(canApplyPwaUpdate(false, registration)).toBe(true);
    expect(canApplyPwaUpdate(false, { waiting: null } as unknown as ServiceWorkerRegistration)).toBe(false);
    expect(postMessage).not.toHaveBeenCalled();

    expect(requestPwaUpdate(registration)).toBe(true);
    expect(postMessage).toHaveBeenCalledWith({ type: 'SKIP_WAITING' });
  });

  it('checks live pending writes when an update is confirmed', () => {
    const registration = {
      waiting: { postMessage: vi.fn() },
    } as unknown as ServiceWorkerRegistration;
    let pending = true;

    expect(canApplyPwaUpdate(false, registration, () => pending)).toBe(false);
    pending = false;
    expect(canApplyPwaUpdate(false, registration, () => pending)).toBe(true);
  });

  it('finishes the final save barrier before asking the waiting worker to activate', async () => {
    const calls: string[] = [];
    const registration = {
      waiting: {
        postMessage: vi.fn(() => calls.push('skip-waiting')),
      },
    } as unknown as ServiceWorkerRegistration;

    await prepareAndRequestPwaUpdate(registration, async () => {
      await Promise.resolve();
      calls.push('prepared');
    });

    expect(calls).toEqual(['prepared', 'skip-waiting']);
  });

  it('does not activate the worker when final preparation fails', async () => {
    const postMessage = vi.fn();
    const registration = { waiting: { postMessage } } as unknown as ServiceWorkerRegistration;

    await expect(prepareAndRequestPwaUpdate(registration, async () => {
      throw new Error('settings save failed');
    })).rejects.toThrow('settings save failed');

    expect(postMessage).not.toHaveBeenCalled();
  });

  it('does not activate the worker when a write appears after preparation', async () => {
    const postMessage = vi.fn();
    const registration = { waiting: { postMessage } } as unknown as ServiceWorkerRegistration;

    await expect(prepareAndRequestPwaUpdate(
      registration,
      async () => undefined,
      () => true,
    )).rejects.toThrow('仍有未保存的本地写入');

    expect(postMessage).not.toHaveBeenCalled();
  });
});

describe('storage pressure', () => {
  it('classifies quota pressure and unknown estimates', () => {
    expect(storagePressure({ usage: 0, quota: 0 })).toBe('unknown');
    expect(storagePressure({ usage: 50, quota: 100 })).toBe('ok');
    expect(storagePressure({ usage: 80, quota: 100 })).toBe('warning');
    expect(storagePressure({ usage: 95, quota: 100 })).toBe('critical');
  });
});
