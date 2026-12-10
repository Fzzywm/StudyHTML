import { CloudOff, Download, HardDrive, Info, RefreshCw, TriangleAlert } from 'lucide-react';
import type { PwaAvailability, StoragePressure } from '../pwa';

interface PwaNoticeProps {
  availability: PwaAvailability;
  offline: boolean;
  updateAvailable: boolean;
  canUpdate: boolean;
  updating?: boolean;
  storagePressure: StoragePressure;
  error: string | null;
  onUpdate: () => void;
}

export function PwaNotice({
  availability,
  offline,
  updateAvailable,
  canUpdate,
  updating = false,
  storagePressure,
  error,
  onUpdate,
}: PwaNoticeProps) {
  const showInsecure = availability === 'insecure';
  const showUnsupported = availability === 'unsupported';
  const showStorage = storagePressure === 'warning' || storagePressure === 'critical';
  if (!offline && !updateAvailable && !error && !showInsecure && !showUnsupported && !showStorage) return null;

  return (
    <section className="pwa-notice" data-testid="pwa-notice" aria-label="离线与更新状态" role="status" aria-live="polite">
      {updateAvailable && (
        <div className="pwa-notice-item update">
          <Download size={16} aria-hidden="true" />
          <span>发现新版本。更新后会重新载入当前页面，本地资料和笔记会保留。</span>
          <button
            type="button"
            className="secondary-button compact-button"
            data-testid="pwa-update"
            disabled={updating}
            onClick={onUpdate}
          >
            <RefreshCw size={15} aria-hidden="true" />
            {updating ? '正在保存并更新…' : canUpdate ? '更新并重新载入' : '保存并更新'}
          </button>
        </div>
      )}
      {offline && (
        <div className="pwa-notice-item">
          <CloudOff size={16} aria-hidden="true" />
          <span>当前离线，已缓存的应用外壳和本地资料仍可使用。</span>
        </div>
      )}
      {showInsecure && (
        <div className="pwa-notice-item">
          <Info size={16} aria-hidden="true" />
          <span>当前为 HTTP 非安全上下文，离线缓存不可用；导入、阅读和本地保存不受影响。</span>
        </div>
      )}
      {showUnsupported && (
        <div className="pwa-notice-item">
          <Info size={16} aria-hidden="true" />
          <span>当前浏览器不支持 Service Worker，离线缓存不可用；现有功能继续可用。</span>
        </div>
      )}
      {showStorage && (
        <div className="pwa-notice-item warning">
          <HardDrive size={16} aria-hidden="true" />
          <span>{storagePressure === 'critical' ? '本地存储空间紧张，请立即备份 JSON。' : '本地存储空间较为紧张，请及时备份 JSON。'}</span>
        </div>
      )}
      {error && (
        <div className="pwa-notice-item error" role="alert">
          <TriangleAlert size={16} aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}
    </section>
  );
}
