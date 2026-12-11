import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from './App';
import {
  createBackup,
  db,
  importDocument,
  loadProgress,
  loadStrokes,
  saveProgress,
  saveStroke,
  updateDocumentMetadata,
} from './storage';
import { exportNativeFile, pickNativeFile } from './platform/native-bridge';
import { FinalSaveCoordinator } from './core/final-save';
import type { Stroke } from './core/types';

vi.mock('./platform/native-bridge', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./platform/native-bridge')>();
  return { ...actual, exportNativeFile: vi.fn(), pickNativeFile: vi.fn() };
});

const originalCreateObjectURL = URL.createObjectURL;
const originalRevokeObjectURL = URL.revokeObjectURL;
const originalMatchMedia = window.matchMedia;
let downloadedName = '';

beforeEach(async () => {
  await db.delete();
  await db.open();
  vi.mocked(exportNativeFile).mockReset();
  vi.mocked(pickNativeFile).mockReset();
  downloadedName = '';
  window.matchMedia = vi.fn().mockImplementation((query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: vi.fn(),
    removeListener: vi.fn(),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    dispatchEvent: vi.fn(),
  }));
  URL.createObjectURL = vi.fn(() => 'blob:studyhtml-backup');
  URL.revokeObjectURL = vi.fn();
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
    downloadedName = this.download;
  });
});

afterEach(() => {
  cleanup();
  URL.createObjectURL = originalCreateObjectURL;
  URL.revokeObjectURL = originalRevokeObjectURL;
  window.matchMedia = originalMatchMedia;
  vi.unstubAllGlobals();
  Reflect.deleteProperty(window, 'StudyHTMLNative');
});

async function seedDocument(title = 'Phase four document') {
  return importDocument({
    html: '<h1 id="one">Knowledge one</h1><p>Phase four body</p>',
    fileName: 'phase-four.html',
    trust: 'static',
  }).then((imported) => updateDocumentMetadata(imported.document.id, { title }).then(() => imported));
}

async function renderLibrary() {
  render(<App />);
  await screen.findByRole('button', { name: 'Phase four document' });
}

function fileWithText(name: string, text: string, mimeType: string): File {
  const file = new File([text], name, { type: mimeType });
  Object.defineProperty(file, 'text', { value: async () => text });
  return file;
}

function backupFile(text: string): File {
  return fileWithText('studyhtml-backup.json', text, 'application/json');
}

function deferred<T = void>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function installResponsiveNativeBridge() {
  const listeners = new Set<(event: MessageEvent) => void>();
  const postMessage = vi.fn(async (raw: string) => {
    const request = JSON.parse(raw) as { id: string };
    const response = { v: 1, id: request.id, ok: true, result: {} };
    for (const listener of [...listeners]) {
      listener(new MessageEvent('message', { data: JSON.stringify(response) }));
    }
    return response;
  });
  Object.defineProperty(window, 'StudyHTMLNative', {
    configurable: true,
    value: {
      postMessage,
      addEventListener: (_type: string, listener: (event: MessageEvent) => void) => listeners.add(listener),
      removeEventListener: (_type: string, listener: (event: MessageEvent) => void) => listeners.delete(listener),
    },
  });
  return postMessage;
}

describe('App phase four workflows', () => {
  it('opens an existing revision without parsing its HTML twice', async () => {
    await seedDocument();
    await renderLibrary();
    const parse = vi.spyOn(DOMParser.prototype, 'parseFromString');

    fireEvent.click(screen.getByRole('button', { name: 'Phase four document' }));
    await screen.findByTestId('reader-frame');

    await waitFor(() => expect(parse).toHaveBeenCalledTimes(1));
    parse.mockRestore();
  });

  it('runs and acknowledges the shared final save for Android lifecycle events', async () => {
    vi.stubGlobal('__STUDYHTML_PLATFORM__', 'android');
    const postMessage = vi.fn(async (raw: string) => {
      const request = JSON.parse(raw) as { id: string };
      return { v: 1, id: request.id, ok: true, result: {} };
    });
    Object.defineProperty(window, 'StudyHTMLNative', {
      configurable: true,
      value: { postMessage },
    });
    await seedDocument();
    await renderLibrary();

    act(() => {
      window.dispatchEvent(new CustomEvent('studyhtml-native-event', {
        detail: { type: 'final-save', reason: 'stop', requestId: 'a'.repeat(32) },
      }));
    });

    await waitFor(() => expect(postMessage).toHaveBeenCalledTimes(1));
    expect(JSON.parse(postMessage.mock.calls[0][0] as string)).toMatchObject({
      op: 'lifecycleAck',
      payload: { requestId: 'a'.repeat(32) },
    });
    expect(await screen.findByText('Android 生命周期最终保存已完成。')).toBeInTheDocument();
  });

  it('defers the Android lifecycle acknowledgement until an active SAF export is idle and saved', async () => {
    vi.stubGlobal('__STUDYHTML_PLATFORM__', 'android');
    const exportDone = deferred<void>();
    vi.mocked(exportNativeFile).mockReturnValueOnce(exportDone.promise);
    const postMessage = installResponsiveNativeBridge();
    await seedDocument();
    await renderLibrary();

    fireEvent.click(screen.getByTestId('backup-json'));
    await waitFor(() => expect(exportNativeFile).toHaveBeenCalledTimes(1));
    expect(screen.getByTestId('backup-json')).toBeDisabled();

    const prepareSpy = vi.spyOn(FinalSaveCoordinator.prototype, 'prepare');
    try {
      act(() => {
        window.dispatchEvent(new CustomEvent('studyhtml-native-event', {
          detail: { type: 'final-save', reason: 'stop', requestId: 'b'.repeat(32) },
        }));
      });
      await act(async () => { await Promise.resolve(); });

      expect(postMessage).not.toHaveBeenCalled();
      expect(prepareSpy).not.toHaveBeenCalled();
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();

      await act(async () => {
        exportDone.resolve();
        await exportDone.promise;
      });

      await waitFor(() => expect(prepareSpy).toHaveBeenCalledTimes(1));
      await waitFor(() => expect(postMessage).toHaveBeenCalledTimes(1));
      expect(JSON.parse(postMessage.mock.calls[0][0] as string)).toMatchObject({
        op: 'lifecycleAck',
        payload: { requestId: 'b'.repeat(32) },
      });
      expect(await screen.findByText('Android 生命周期最终保存已完成。')).toBeInTheDocument();
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    } finally {
      prepareSpy.mockRestore();
    }
  });

  it('defers the Android lifecycle acknowledgement while HTML selection and parsing are active', async () => {
    vi.stubGlobal('__STUDYHTML_PLATFORM__', 'android');
    const picked = deferred<File>();
    vi.mocked(pickNativeFile).mockReturnValueOnce(picked.promise);
    const postMessage = installResponsiveNativeBridge();
    await seedDocument();
    await renderLibrary();

    fireEvent.click(screen.getByRole('button', { name: '导入 HTML' }));
    await waitFor(() => expect(pickNativeFile).toHaveBeenCalledTimes(1));

    const prepareSpy = vi.spyOn(FinalSaveCoordinator.prototype, 'prepare');
    try {
      act(() => {
        window.dispatchEvent(new CustomEvent('studyhtml-native-event', {
          detail: { type: 'final-save', reason: 'stop', requestId: '6'.repeat(32) },
        }));
      });
      await act(async () => { await Promise.resolve(); });

      expect(postMessage).not.toHaveBeenCalled();
      expect(prepareSpy).not.toHaveBeenCalled();

      await act(async () => {
        picked.resolve(fileWithText('picked.html', '<h1 id="picked">Picked document</h1><p>Body</p>', 'text/html'));
        await picked.promise;
      });

      await screen.findByRole('dialog', { name: '选择阅读方式' });
      await waitFor(() => expect(prepareSpy).toHaveBeenCalledTimes(1));
      await waitFor(() => expect(postMessage).toHaveBeenCalledTimes(1));
      expect(JSON.parse(postMessage.mock.calls[0][0] as string)).toMatchObject({
        op: 'lifecycleAck',
        payload: { requestId: '6'.repeat(32) },
      });
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    } finally {
      prepareSpy.mockRestore();
    }
  });

  it('defers the Android lifecycle acknowledgement while a diagnostics export is active', async () => {
    vi.stubGlobal('__STUDYHTML_PLATFORM__', 'android');
    const exportDone = deferred<void>();
    vi.mocked(exportNativeFile).mockReturnValueOnce(exportDone.promise);
    const postMessage = installResponsiveNativeBridge();
    await seedDocument();
    await renderLibrary();

    fireEvent.click(screen.getByTestId('open-diagnostics'));
    fireEvent.click(await screen.findByRole('button', { name: '导出 JSON' }));
    await waitFor(() => expect(exportNativeFile).toHaveBeenCalledTimes(1));

    const prepareSpy = vi.spyOn(FinalSaveCoordinator.prototype, 'prepare');
    try {
      act(() => {
        window.dispatchEvent(new CustomEvent('studyhtml-native-event', {
          detail: { type: 'final-save', reason: 'stop', requestId: '7'.repeat(32) },
        }));
      });
      await act(async () => { await Promise.resolve(); });

      expect(postMessage).not.toHaveBeenCalled();
      expect(prepareSpy).not.toHaveBeenCalled();

      await act(async () => {
        exportDone.resolve();
        await exportDone.promise;
      });

      await waitFor(() => expect(prepareSpy).toHaveBeenCalledTimes(1));
      await waitFor(() => expect(postMessage).toHaveBeenCalledTimes(1));
      expect(JSON.parse(postMessage.mock.calls[0][0] as string)).toMatchObject({
        op: 'lifecycleAck',
        payload: { requestId: '7'.repeat(32) },
      });
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    } finally {
      prepareSpy.mockRestore();
    }
  });

  it('does not allocate a Blob when exporting an Android backup', async () => {
    vi.stubGlobal('__STUDYHTML_PLATFORM__', 'android');
    vi.mocked(exportNativeFile).mockResolvedValueOnce();
    const OriginalBlob = globalThis.Blob;
    const blobConstructor = vi.fn(function () {
      throw new Error('Android backup must not allocate a Blob');
    });
    vi.stubGlobal('Blob', blobConstructor);

    try {
      await seedDocument();
      await renderLibrary();
      fireEvent.click(screen.getByTestId('backup-json'));

      await waitFor(() => expect(exportNativeFile).toHaveBeenCalledTimes(1));
      expect(blobConstructor).not.toHaveBeenCalled();
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    } finally {
      vi.stubGlobal('Blob', OriginalBlob);
    }
  });

  it('does not acknowledge an active Android transfer before the deferred save completes', async () => {
    vi.stubGlobal('__STUDYHTML_PLATFORM__', 'android');
    const exportDone = deferred<void>();
    vi.mocked(exportNativeFile).mockReturnValueOnce(exportDone.promise);
    const postMessage = installResponsiveNativeBridge();
    await seedDocument();
    await renderLibrary();

    fireEvent.click(screen.getByTestId('backup-json'));
    await waitFor(() => expect(exportNativeFile).toHaveBeenCalledTimes(1));

    const prepareSpy = vi.spyOn(FinalSaveCoordinator.prototype, 'prepare');
    vi.useFakeTimers();
    try {
      await act(async () => {
        window.dispatchEvent(new CustomEvent('studyhtml-native-event', {
          detail: { type: 'final-save', reason: 'stop', requestId: 'c'.repeat(32) },
        }));
        await vi.advanceTimersByTimeAsync(100);
      });

      expect(postMessage).not.toHaveBeenCalled();
      expect(prepareSpy).not.toHaveBeenCalled();
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();

      await act(async () => {
        await vi.advanceTimersByTimeAsync(5_000);
      });

      expect(postMessage).not.toHaveBeenCalled();
      expect(prepareSpy).not.toHaveBeenCalled();
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();

      await act(async () => {
        exportDone.resolve();
        await exportDone.promise;
        await vi.advanceTimersByTimeAsync(100);
      });

      expect(prepareSpy).toHaveBeenCalledTimes(1);
      expect(postMessage).toHaveBeenCalledTimes(1);
      expect(JSON.parse(postMessage.mock.calls[0][0] as string)).toMatchObject({
        op: 'lifecycleAck',
        payload: { requestId: 'c'.repeat(32) },
      });
      expect(screen.getByText('Android 生命周期最终保存已完成。')).toBeInTheDocument();
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    } finally {
      prepareSpy.mockRestore();
      vi.useRealTimers();
    }
  });

  it('coalesces an active-transfer pause and stop burst into one save before acknowledging both', async () => {
    vi.stubGlobal('__STUDYHTML_PLATFORM__', 'android');
    const exportDone = deferred<void>();
    vi.mocked(exportNativeFile).mockReturnValueOnce(exportDone.promise);
    const postMessage = installResponsiveNativeBridge();
    await seedDocument();
    await renderLibrary();

    fireEvent.click(screen.getByTestId('backup-json'));
    await waitFor(() => expect(exportNativeFile).toHaveBeenCalledTimes(1));

    const prepareSpy = vi.spyOn(FinalSaveCoordinator.prototype, 'prepare');
    vi.useFakeTimers();
    try {
      await act(async () => {
        window.dispatchEvent(new CustomEvent('studyhtml-native-event', {
          detail: { type: 'final-save', reason: 'pause', requestId: 'd'.repeat(32) },
        }));
        window.dispatchEvent(new CustomEvent('studyhtml-native-event', {
          detail: { type: 'final-save', reason: 'stop', requestId: 'e'.repeat(32) },
        }));
        await vi.advanceTimersByTimeAsync(100);
      });

      expect(postMessage).not.toHaveBeenCalled();
      expect(prepareSpy).not.toHaveBeenCalled();
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();

      await act(async () => {
        await vi.advanceTimersByTimeAsync(5_000);
      });
      expect(prepareSpy).not.toHaveBeenCalled();
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
      expect(postMessage).not.toHaveBeenCalled();

      await act(async () => {
        exportDone.resolve();
        await exportDone.promise;
        await vi.advanceTimersByTimeAsync(100);
      });

      expect(prepareSpy).toHaveBeenCalledTimes(1);
      expect(postMessage).toHaveBeenCalledTimes(2);
      const acknowledgedIds = postMessage.mock.calls.map(([raw]) => {
        const request = JSON.parse(raw as string) as { op: string; payload: { requestId: string } };
        expect(request.op).toBe('lifecycleAck');
        return request.payload.requestId;
      });
      expect(acknowledgedIds).toEqual(expect.arrayContaining(['d'.repeat(32), 'e'.repeat(32)]));
      expect(screen.getByText('Android 生命周期最终保存已完成。')).toBeInTheDocument();
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    } finally {
      prepareSpy.mockRestore();
      vi.useRealTimers();
    }
  });

  it('merges an active-transfer Android lifecycle burst into one save before acknowledging every request', async () => {
    vi.stubGlobal('__STUDYHTML_PLATFORM__', 'android');
    const exportDone = deferred<void>();
    vi.mocked(exportNativeFile).mockReturnValueOnce(exportDone.promise);
    const postMessage = installResponsiveNativeBridge();
    await seedDocument();
    await renderLibrary();

    fireEvent.click(screen.getByTestId('backup-json'));
    await waitFor(() => expect(exportNativeFile).toHaveBeenCalledTimes(1));

    const originalPrepare = FinalSaveCoordinator.prototype.prepare;
    const prepareSpy = vi.spyOn(FinalSaveCoordinator.prototype, 'prepare').mockImplementation(
      function (this: FinalSaveCoordinator, options = {}) {
        return originalPrepare.call(this, {
          ...options,
          freezeInputs: async () => {
            await new Promise<void>((resolve) => window.setTimeout(resolve, 600));
            await options.freezeInputs?.();
          },
        });
      },
    );

    vi.useFakeTimers();
    try {
      await act(async () => {
        window.dispatchEvent(new CustomEvent('studyhtml-native-event', {
          detail: { type: 'final-save', reason: 'pause', requestId: '3'.repeat(32) },
        }));
        window.dispatchEvent(new CustomEvent('studyhtml-native-event', {
          detail: { type: 'final-save', reason: 'stop', requestId: '4'.repeat(32) },
        }));
        await vi.advanceTimersByTimeAsync(100);
      });

      expect(postMessage).not.toHaveBeenCalled();
      expect(prepareSpy).not.toHaveBeenCalled();
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();

      await act(async () => {
        await vi.advanceTimersByTimeAsync(3_900);
        exportDone.resolve();
        await exportDone.promise;
        await vi.advanceTimersByTimeAsync(1_100);
      });

      expect(prepareSpy).toHaveBeenCalledTimes(1);
      expect(postMessage).toHaveBeenCalledTimes(2);
      const acknowledgedIds = postMessage.mock.calls.map(([raw]) => {
        const request = JSON.parse(raw as string) as { op: string; payload: { requestId: string } };
        expect(request.op).toBe('lifecycleAck');
        return request.payload.requestId;
      });
      expect(acknowledgedIds).toEqual(expect.arrayContaining(['3'.repeat(32), '4'.repeat(32)]));
      expect(screen.getByText('Android 生命周期最终保存已完成。')).toBeInTheDocument();
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();

      await act(async () => {
        window.dispatchEvent(new CustomEvent('studyhtml-native-event', {
          detail: { type: 'final-save', reason: 'stop', requestId: '5'.repeat(32) },
        }));
        await vi.advanceTimersByTimeAsync(700);
      });

      expect(prepareSpy).toHaveBeenCalledTimes(2);
      expect(postMessage).toHaveBeenCalledTimes(3);
      expect(JSON.parse(postMessage.mock.calls[2][0] as string)).toMatchObject({
        op: 'lifecycleAck',
        payload: { requestId: '5'.repeat(32) },
      });
    } finally {
      prepareSpy.mockRestore();
      vi.useRealTimers();
    }
  });

  it('cancels an Android final save when a transfer starts during preparation and releases the lock', async () => {
    vi.stubGlobal('__STUDYHTML_PLATFORM__', 'android');
    const exportDone = deferred<void>();
    vi.mocked(exportNativeFile).mockReturnValueOnce(exportDone.promise);
    const postMessage = vi.fn(async (raw: string) => {
      const request = JSON.parse(raw) as { id: string };
      return { v: 1, id: request.id, ok: true, result: {} };
    });
    Object.defineProperty(window, 'StudyHTMLNative', {
      configurable: true,
      value: { postMessage },
    });
    const imported = await seedDocument();
    await renderLibrary();

    const originalPrepare = FinalSaveCoordinator.prototype.prepare;
    let startTransfer = true;
    const prepareSpy = vi.spyOn(FinalSaveCoordinator.prototype, 'prepare').mockImplementation(
      function (this: FinalSaveCoordinator, options = {}) {
        return originalPrepare.call(this, {
          ...options,
          freezeInputs: async () => {
            if (startTransfer) {
              startTransfer = false;
              fireEvent.click(screen.getByTestId('backup-json'));
            }
            await options.freezeInputs?.();
          },
        });
      },
    );

    try {
      act(() => {
        window.dispatchEvent(new CustomEvent('studyhtml-native-event', {
          detail: { type: 'final-save', reason: 'stop', requestId: '1'.repeat(32) },
        }));
      });

      expect(await screen.findByRole('alert')).toHaveTextContent(/最终保存期间开始/);
      expect(postMessage).not.toHaveBeenCalled();

      await waitFor(() => expect(exportNativeFile).toHaveBeenCalledTimes(1));
      await act(async () => {
        exportDone.resolve();
        await exportDone.promise;
      });
      await waitFor(() => expect(postMessage).toHaveBeenCalledTimes(1));
      expect(JSON.parse(postMessage.mock.calls[0][0] as string)).toMatchObject({
        op: 'lifecycleAck',
        payload: { requestId: '1'.repeat(32) },
      });
      await waitFor(() => expect(screen.getByTestId('backup-json')).toBeEnabled());

      fireEvent.click(screen.getByRole('button', { name: '收藏 Phase four document' }));
      await waitFor(() => expect(
        screen.getByRole('button', { name: '收藏 Phase four document' }),
      ).toHaveAttribute('aria-pressed', 'true'));
      const studyStates = await db.studyStates.where('documentId').equals(imported.document.id).toArray();
      expect(studyStates.some((state) => state.favorite)).toBe(true);
    } finally {
      prepareSpy.mockRestore();
    }
  });

  it('downloads a JSON backup and restores conflicts only after an explicit strategy choice', async () => {
    const imported = await seedDocument();
    await renderLibrary();

    fireEvent.click(screen.getByRole('button', { name: '备份 JSON' }));
    await waitFor(() => expect(downloadedName).toMatch(/^studyhtml-backup-.*\.json$/));

    const backup = await createBackup();
    await updateDocumentMetadata(imported.document.id, { title: 'Local title' });
    fireEvent.change(screen.getByTestId('backup-file-input'), {
      target: { files: [backupFile(JSON.stringify(backup))] },
    });

    const dialog = await screen.findByRole('dialog', { name: '恢复备份' });
    expect(within(dialog).getByText(/1 项冲突/)).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: '保留本地数据并恢复' }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: '恢复备份' })).not.toBeInTheDocument());
    expect(await db.documents.get(imported.document.id)).toMatchObject({ title: 'Local title' });

    fireEvent.change(screen.getByTestId('backup-file-input'), {
      target: { files: [backupFile(JSON.stringify(backup))] },
    });
    const conflictDialog = await screen.findByRole('dialog', { name: '恢复备份' });
    fireEvent.click(within(conflictDialog).getByRole('button', { name: '使用备份数据覆盖冲突项' }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: '恢复备份' })).not.toBeInTheDocument());
    expect(await db.documents.get(imported.document.id)).toMatchObject({ title: 'Phase four document' });
  });

  it('refuses to export a backup that exceeds the restore size limit', async () => {
    await seedDocument();
    await renderLibrary();
    const OriginalBlob = globalThis.Blob;
    vi.stubGlobal('Blob', class extends OriginalBlob {
      override get size() {
        return 100 * 1024 * 1024 + 1;
      }
    });

    try {
      fireEvent.click(screen.getByRole('button', { name: '备份 JSON' }));
      expect(await screen.findByRole('alert')).toHaveTextContent(/100 MB/);
      expect(downloadedName).toBe('');
    } finally {
      vi.stubGlobal('Blob', OriginalBlob);
    }
  });

  it('rejects an invalid backup without changing local documents', async () => {
    const imported = await seedDocument();
    await renderLibrary();

    fireEvent.change(screen.getByTestId('backup-file-input'), {
      target: { files: [backupFile('{"format":"wrong"}')] },
    });

    expect(await screen.findByRole('alert')).toHaveTextContent(/备份校验失败/);
    expect(screen.queryByRole('dialog', { name: '恢复备份' })).not.toBeInTheDocument();
    expect(await db.documents.get(imported.document.id)).toMatchObject({ title: 'Phase four document' });
  });

  it('persists review transitions and refreshes the visible statistics', async () => {
    const imported = await seedDocument();
    await renderLibrary();

    fireEvent.click(screen.getByRole('button', { name: '复习' }));
    const dialog = await screen.findByRole('dialog', { name: '复习' });
    fireEvent.click(within(dialog).getByRole('button', { name: '全部' }));
    fireEvent.click(await within(dialog).findByRole('button', { name: '标记 Knowledge one 已掌握' }));

    await waitFor(async () => {
      const states = await db.studyStates
        .where('[documentId+revisionId]')
        .equals([imported.document.id, imported.revision.id])
        .toArray();
      expect(states.find((state) => state.anchorId === 'one')).toMatchObject({
        mastery: 'mastered',
        review: true,
        reviewCount: 1,
      });
    });
    await waitFor(() => expect(within(dialog).getByTestId('review-mastered-count')).toHaveTextContent('1'));
  });

  it('imports a new revision, protects current-version deletion, and switches back without losing old strokes', async () => {
    const imported = await seedDocument();
    const oldStroke: Stroke = {
      id: 'old-revision-stroke',
      documentId: imported.document.id,
      revisionId: imported.revision.id,
      surface: 'body',
      tool: 'pen',
      color: '#112233',
      size: 3,
      opacity: 1,
      coordinateSpace: 'body-fixed-width-v1',
      points: [{ x: 0.2, y: 20, pressure: 0.6 }],
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    await saveStroke(oldStroke);
    await saveProgress({
      id: imported.document.id,
      documentId: imported.document.id,
      revisionId: imported.revision.id,
      anchorId: 'one',
      scrollY: 120,
      ratio: 0.2,
      offset: 0,
      updatedAt: new Date().toISOString(),
    });
    await renderLibrary();

    fireEvent.click(screen.getByRole('button', { name: '管理 Phase four document' }));
    const manageDialog = await screen.findByRole('dialog', { name: '管理资料' });
    fireEvent.change(within(manageDialog).getByTestId('revision-file-input'), {
      target: {
        files: [fileWithText(
          'phase-four-v2.html',
          '<h1 id="one">Knowledge one</h1><h2 id="two">Knowledge two</h2><p>Version two</p>',
          'text/html',
        )],
      },
    });
    fireEvent.click(await screen.findByTestId('trust-safe'));

    await waitFor(async () => {
      const document = await db.documents.get(imported.document.id);
      expect(document?.currentRevisionId).not.toBe(imported.revision.id);
    });
    const currentDocument = (await db.documents.get(imported.document.id))!;
    const newRevisionId = currentDocument.currentRevisionId;
    await waitFor(() => {
      const row = within(manageDialog).getByTestId(`revision-${newRevisionId}`);
      expect(within(row).getByText('当前')).toBeInTheDocument();
      expect(within(row).getByRole('button', { name: /删除版本/ })).toBeDisabled();
    });
    expect(await loadStrokes(imported.document.id, imported.revision.id)).toHaveLength(1);
    expect(await loadStrokes(imported.document.id, newRevisionId)).toHaveLength(0);

    const oldRow = within(manageDialog).getByTestId(`revision-${imported.revision.id}`);
    fireEvent.click(within(oldRow).getByRole('button', { name: /切换版本/ }));
    await waitFor(async () => {
      expect((await db.documents.get(imported.document.id))?.currentRevisionId).toBe(imported.revision.id);
    });
    expect(await loadProgress(imported.document.id, imported.revision.id)).toMatchObject({ scrollY: 120 });
    expect(await loadStrokes(imported.document.id, imported.revision.id)).toHaveLength(1);

    const removableRow = within(manageDialog).getByTestId(`revision-${newRevisionId}`);
    fireEvent.click(within(removableRow).getByRole('button', { name: /删除版本/ }));
    const deleteConfirmation = within(screen.getByRole('dialog', { name: '删除版本确认' }));
    fireEvent.click(deleteConfirmation.getByRole('button', { name: '确认删除' }));
    await waitFor(() => {
      expect(within(manageDialog).queryByTestId(`revision-${newRevisionId}`)).not.toBeInTheDocument();
    });
    expect(await db.revisions.get(newRevisionId)).toBeUndefined();
    expect(await loadStrokes(imported.document.id, imported.revision.id)).toHaveLength(1);
  });
});
