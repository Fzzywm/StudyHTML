import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { AlertTriangle, LoaderCircle, X } from 'lucide-react';

interface ConfirmDialogProps {
  title: string;
  description: ReactNode;
  confirmLabel?: string;
  busyLabel?: string;
  busy?: boolean;
  error?: string | null;
  onConfirm: () => void | Promise<void>;
  onCancel: () => void;
}

export function ConfirmDialog({
  title,
  description,
  confirmLabel = '确认删除',
  busyLabel = '正在删除…',
  busy = false,
  error = null,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  const titleId = useId();
  const descriptionId = useId();
  const submittingRef = useRef(false);
  const [submitting, setSubmitting] = useState(false);
  const isBusy = busy || submitting;

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      if (!isBusy) onCancel();
    };
    const handleAndroidBack = (event: Event) => {
      event.preventDefault();
      if (!isBusy) onCancel();
    };
    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('studyhtml:back', handleAndroidBack);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('studyhtml:back', handleAndroidBack);
    };
  }, [isBusy, onCancel]);

  async function confirm() {
    if (isBusy || submittingRef.current) return;
    submittingRef.current = true;
    setSubmitting(true);
    try {
      await onConfirm();
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  }

  return (
    <div
      className="modal-backdrop"
      role="presentation"
      onClick={(event) => {
        if (event.target === event.currentTarget && !isBusy) onCancel();
      }}
    >
      <section
        className="trust-dialog confirm-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descriptionId}
        aria-busy={isBusy}
      >
        <button
          type="button"
          className="icon-button dialog-close"
          aria-label="关闭确认"
          disabled={isBusy}
          onClick={onCancel}
        >
          <X size={19} />
        </button>
        <div className="dialog-icon confirm-icon"><AlertTriangle size={24} /></div>
        <h2 id={titleId}>{title}</h2>
        <p id={descriptionId} className="confirm-description">{description}</p>
        {error && <div className="notice error" role="alert">{error}</div>}
        <div className="confirm-actions">
          <button type="button" className="secondary-button" disabled={isBusy} onClick={onCancel} autoFocus>
            取消
          </button>
          <button type="button" className="danger-button" disabled={isBusy} onClick={() => void confirm()}>
            {isBusy && <LoaderCircle size={16} className="spin" />}
            {isBusy ? busyLabel : confirmLabel}
          </button>
        </div>
      </section>
    </div>
  );
}
