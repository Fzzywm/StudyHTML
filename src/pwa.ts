import { useCallback, useEffect, useRef, useState } from 'react';

import { detectPlatform, type PlatformKind } from './platform/detect';

const baseUrl = import.meta.env.BASE_URL.endsWith('/')
  ? import.meta.env.BASE_URL
  : `${import.meta.env.BASE_URL}/`;

export const PWA_SW_URL = `${baseUrl}sw.js`;
export const PWA_SCOPE = baseUrl;

export type PwaAvailability = 'ready' | 'insecure' | 'unsupported';
export type StoragePressure = 'unknown' | 'ok' | 'warning' | 'critical';

export interface PwaEnvironment {
  isSecureContext: boolean;
  serviceWorker?: ServiceWorkerContainer;
  platform?: PlatformKind;
}

export interface PwaStatus {
  availability: PwaAvailability;
  offline: boolean;
  updateAvailable: boolean;
  canUpdate: boolean;
  updating: boolean;
  storagePressure: StoragePressure;
  error: string | null;
  applyUpdate: () => void;
}

export interface PwaWriteState {
  readerUnsaved: boolean;
  settingsDirty: boolean;
  importing: boolean;
  jsonImporting: boolean;
  backupBusy: boolean;
  restoreBusy: boolean;
  pendingDatabaseWrites: number;
}

export function hasPendingPwaWrites(state: PwaWriteState): boolean {
  return state.readerUnsaved ||
    state.settingsDirty ||
    state.importing ||
    state.jsonImporting ||
    state.backupBusy ||
    state.restoreBusy ||
    state.pendingDatabaseWrites > 0;
}

export function getPwaAvailability(environment: PwaEnvironment): PwaAvailability {
  if ((environment.platform ?? 'web') === 'android') return 'unsupported';
  if (!environment.isSecureContext) return 'insecure';
  if (!environment.serviceWorker) return 'unsupported';
  return 'ready';
}

export async function registerPwa(
  environment: PwaEnvironment,
): Promise<ServiceWorkerRegistration | null> {
  if (getPwaAvailability(environment) !== 'ready') return null;
  return environment.serviceWorker!.register(PWA_SW_URL, {
    scope: PWA_SCOPE,
    updateViaCache: 'none',
  });
}

export function canApplyPwaUpdate(
  hasUnsavedChanges: boolean,
  registration: ServiceWorkerRegistration | null,
  hasPendingWrites: () => boolean = () => false,
): boolean {
  return !hasUnsavedChanges && !hasPendingWrites() && Boolean(registration?.waiting);
}

export function requestPwaUpdate(registration: ServiceWorkerRegistration | null): boolean {
  if (!registration?.waiting) return false;
  registration.waiting.postMessage({ type: 'SKIP_WAITING' });
  return true;
}

export async function prepareAndRequestPwaUpdate(
  registration: ServiceWorkerRegistration | null,
  prepare: (() => Promise<void>) | undefined,
  hasPendingWrites: () => boolean = () => false,
): Promise<void> {
  if (!registration?.waiting) throw new Error('当前没有等待安装的新版本。');
  await prepare?.();
  if (hasPendingWrites()) throw new Error('仍有未保存的本地写入，已取消更新。请稍后重试。');
  if (!requestPwaUpdate(registration)) throw new Error('等待安装的新版本已不可用，请重新检查更新。');
}

export function storagePressure(estimate: { usage?: number; quota?: number }): StoragePressure {
  if (!estimate.quota || estimate.quota <= 0) return 'unknown';
  const ratio = (estimate.usage || 0) / estimate.quota;
  if (ratio >= 0.95) return 'critical';
  if (ratio >= 0.8) return 'warning';
  return 'ok';
}

function browserEnvironment(): PwaEnvironment {
  return {
    isSecureContext: window.isSecureContext,
    serviceWorker: navigator.serviceWorker,
    platform: detectPlatform(),
  };
}

export function usePwaStatus(
  hasUnsavedChanges: boolean,
  hasPendingWrites: () => boolean = () => false,
  prepareUpdate?: () => Promise<void>,
  cancelUpdate?: () => void,
): PwaStatus {
  const [availability, setAvailability] = useState<PwaAvailability>(() => getPwaAvailability(browserEnvironment()));
  const [offline, setOffline] = useState(() => !navigator.onLine);
  const [updateAvailable, setUpdateAvailable] = useState(false);
  const [canUpdate, setCanUpdate] = useState(false);
  const [updating, setUpdating] = useState(false);
  const [pressure, setPressure] = useState<StoragePressure>('unknown');
  const [error, setError] = useState<string | null>(null);
  const registrationRef = useRef<ServiceWorkerRegistration | null>(null);
  const unsavedRef = useRef(hasUnsavedChanges);
  const pendingWritesRef = useRef(hasPendingWrites);
  const prepareUpdateRef = useRef(prepareUpdate);
  const cancelUpdateRef = useRef(cancelUpdate);
  const updateRequestedRef = useRef(false);
  const updatingRef = useRef(false);
  unsavedRef.current = hasUnsavedChanges;
  pendingWritesRef.current = hasPendingWrites;
  prepareUpdateRef.current = prepareUpdate;
  cancelUpdateRef.current = cancelUpdate;

  const refreshCanUpdate = useCallback(() => {
    setCanUpdate(!updatingRef.current && canApplyPwaUpdate(
      unsavedRef.current,
      registrationRef.current,
      pendingWritesRef.current,
    ));
  }, []);

  const applyUpdate = useCallback(() => {
    if (updatingRef.current || !registrationRef.current?.waiting) return;
    updatingRef.current = true;
    setUpdating(true);
    setCanUpdate(false);
    setError(null);
    updateRequestedRef.current = true;
    void (async () => {
      try {
        await prepareAndRequestPwaUpdate(
          registrationRef.current,
          async () => {
            if (prepareUpdateRef.current) {
              await prepareUpdateRef.current();
            } else if (!canApplyPwaUpdate(
              unsavedRef.current,
              registrationRef.current,
              pendingWritesRef.current,
            )) {
              throw new Error('仍有未保存的本地写入，已取消更新。请稍后重试。');
            }
          },
          pendingWritesRef.current,
        );
      } catch (reason) {
        updateRequestedRef.current = false;
        updatingRef.current = false;
        cancelUpdateRef.current?.();
        setUpdating(false);
        setError(reason instanceof Error ? reason.message : '更新前保存失败，已取消更新。');
        refreshCanUpdate();
      }
    })();
  }, [refreshCanUpdate]);

  useEffect(() => {
    refreshCanUpdate();
  }, [hasUnsavedChanges, refreshCanUpdate, updateAvailable, updating]);

  useEffect(() => {
    if (!updateAvailable) return;
    refreshCanUpdate();
    const interval = window.setInterval(refreshCanUpdate, 250);
    return () => window.clearInterval(interval);
  }, [refreshCanUpdate, updateAvailable]);

  useEffect(() => {
    const environment = browserEnvironment();
    const nextAvailability = getPwaAvailability(environment);
    setAvailability(nextAvailability);
    setOffline(!navigator.onLine);
    if (nextAvailability !== 'ready') return;

    let disposed = false;
    const serviceWorker = navigator.serviceWorker;
    const handleOnline = () => setOffline(false);
    const handleOffline = () => setOffline(true);
    const handleControllerChange = () => {
      if (updateRequestedRef.current) window.location.reload();
    };
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    serviceWorker.addEventListener('controllerchange', handleControllerChange);

    void registerPwa(environment)
      .then((registration) => {
        if (disposed || !registration) return;
        registrationRef.current = registration;
        if (registration.waiting && serviceWorker.controller) setUpdateAvailable(true);
        registration.addEventListener('updatefound', () => {
          const installing = registration.installing;
          installing?.addEventListener('statechange', () => {
            if (installing.state === 'installed' && serviceWorker.controller) {
              setUpdateAvailable(true);
            }
          });
        });
      })
      .catch(() => {
        if (!disposed) setError('离线缓存启动失败；现有阅读和本地保存不受影响。');
      });

    return () => {
      disposed = true;
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      serviceWorker.removeEventListener('controllerchange', handleControllerChange);
    };
  }, []);

  useEffect(() => {
    let disposed = false;
    const updatePressure = () => {
      void navigator.storage?.estimate()
        .then((estimate) => {
          if (!disposed) setPressure(storagePressure(estimate));
        })
        .catch(() => {
          if (!disposed) setPressure('unknown');
        });
    };
    updatePressure();
    const interval = window.setInterval(updatePressure, 60_000);
    document.addEventListener('visibilitychange', updatePressure);
    return () => {
      disposed = true;
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', updatePressure);
    };
  }, []);

  return {
    availability,
    offline,
    updateAvailable,
    canUpdate,
    updating,
    storagePressure: pressure,
    error,
    applyUpdate,
  };
}
