import { afterEach, describe, expect, it, vi } from 'vitest';
import { createHash } from 'node:crypto';
import {
  acknowledgeNativeEvent,
  exportNativeFile,
  NativeBridgeError,
  pickNativeFile,
  subscribeNativeEvents,
} from './native-bridge';

type Reply = {
  v: number;
  id?: string | null;
  ok: boolean;
  result?: Record<string, unknown>;
  error?: { code: string; message: string };
};

function installBridge(handler: (request: Record<string, unknown>) => Reply | Promise<Reply>) {
  const listeners = new Set<(event: MessageEvent) => void>();
  const postMessage = vi.fn((raw: string) => {
    const request = JSON.parse(raw) as Record<string, unknown>;
    void Promise.resolve(handler(request)).then((reply) => {
      const event = new MessageEvent('message', { data: JSON.stringify(reply) });
      for (const listener of listeners) listener(event);
    });
  });
  const bridge = {
    postMessage,
    addEventListener: (_type: 'message', listener: (event: MessageEvent) => void) => listeners.add(listener),
    removeEventListener: (_type: 'message', listener: (event: MessageEvent) => void) => listeners.delete(listener),
  };
  Object.defineProperty(window, 'StudyHTMLNative', {
    configurable: true,
    value: bridge,
  });
  return postMessage;
}

function readFile(file: File): Promise<ArrayBuffer> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as ArrayBuffer);
    reader.onerror = () => reject(reader.error || new Error('Could not read test file'));
    reader.readAsArrayBuffer(file);
  });
}

afterEach(() => {
  Reflect.deleteProperty(window, 'StudyHTMLNative');
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('native bridge client', () => {
  it('receives replies from message events when postMessage returns void', async () => {
    installBridge((request) => ({ v: 1, id: String(request.id), ok: true, result: { platform: 'android' } }));

    await expect(acknowledgeNativeEvent('a'.repeat(32))).resolves.toBeUndefined();
  });

  it('uses a fallback request id when randomUUID is unavailable', async () => {
    vi.stubGlobal('crypto', { randomUUID: undefined });
    const postMessage = installBridge((request) => ({ v: 1, id: String(request.id), ok: true, result: {} }));

    await acknowledgeNativeEvent('a'.repeat(32));

    const request = JSON.parse(postMessage.mock.calls[0][0] as string) as { id: string };
    expect(request.id).toMatch(/^web-/);
  });

  it('allows the user to spend more than twenty seconds choosing an import file', async () => {
    vi.useFakeTimers();
    installBridge(async (request) => {
      if (request.op === 'pickHtml') {
        await new Promise((resolve) => setTimeout(resolve, 25_000));
        return { v: 1, id: String(request.id), ok: true, result: { token: 'a'.repeat(32), name: 'book.html', mimeType: 'text/html', size: 0 } };
      }
      if (request.op === 'importRead') return { v: 1, id: String(request.id), ok: true, result: { token: 'a'.repeat(32), data: '', eof: true, bytesRead: 0 } };
      if (request.op === 'importFinish') return { v: 1, id: String(request.id), ok: true, result: { token: 'a'.repeat(32), size: 0, sha256: createHash('sha256').update('').digest('hex') } };
      throw new Error(`Unexpected operation: ${request.op}`);
    });
    let settled = false;
    const pending = pickNativeFile('html', 1024).finally(() => { settled = true; });
    pending.catch(() => undefined);

    await vi.advanceTimersByTimeAsync(21_000);
    expect(settled).toBe(false);
    await vi.advanceTimersByTimeAsync(10_000);
    await expect(pending).resolves.toMatchObject({ name: 'book.html', size: 0 });
  });

  it('allows the user to spend more than twenty seconds choosing an export destination', async () => {
    vi.useFakeTimers();
    installBridge(async (request) => {
      if (request.op === 'exportStart') {
        await new Promise((resolve) => setTimeout(resolve, 25_000));
        return { v: 1, id: String(request.id), ok: true, result: { token: 'c'.repeat(32) } };
      }
      if (request.op === 'exportWrite') return { v: 1, id: String(request.id), ok: true, result: { token: 'c'.repeat(32), bytesWritten: 5 } };
      if (request.op === 'exportEnd') return { v: 1, id: String(request.id), ok: true, result: { token: 'c'.repeat(32), size: 5, sha256: createHash('sha256').update('hello').digest('hex') } };
      throw new Error(`Unexpected operation: ${request.op}`);
    });
    let settled = false;
    const pending = exportNativeFile('backup', 'backup.json', 'hello', 1024).finally(() => { settled = true; });
    pending.catch(() => undefined);

    await vi.advanceTimersByTimeAsync(21_000);
    expect(settled).toBe(false);
    await vi.advanceTimersByTimeAsync(10_000);
    await expect(pending).resolves.toBeUndefined();
  });

  it('fails closed when the trusted native object is absent', async () => {
    Reflect.deleteProperty(window, 'StudyHTMLNative');

    await expect(pickNativeFile('html', 1024)).rejects.toBeInstanceOf(NativeBridgeError);
  });

  it('reassembles bounded import chunks and verifies the native digest', async () => {
    const source = new Uint8Array([1, 2, 3, 4, 5]);
    const calls: string[] = [];
    const readSpy = vi.spyOn(FileReader.prototype, 'readAsArrayBuffer');
    const arrayBufferSpy = typeof Blob.prototype.arrayBuffer === 'function'
      ? vi.spyOn(Blob.prototype, 'arrayBuffer')
      : null;
    installBridge((request) => {
      const op = String(request.op);
      calls.push(op);
      if (op === 'pickHtml') {
        return { v: 1, id: String(request.id), ok: true, result: { token: 'a'.repeat(32), name: 'book.html', mimeType: 'text/html', size: source.length } };
      }
      if (op === 'importRead') {
        const first = calls.filter((item) => item === 'importRead').length === 1;
        return {
          v: 1,
          id: String(request.id),
          ok: true,
          result: {
            token: 'a'.repeat(32),
            data: first ? 'AQIDBAU=' : '',
            eof: !first,
            bytesRead: source.length,
          },
        };
      }
      if (op === 'importFinish') {
        return { v: 1, id: String(request.id), ok: true, result: { token: 'a'.repeat(32), size: source.length, sha256: createHash('sha256').update(source).digest('hex') } };
      }
      throw new Error(`Unexpected operation: ${op}`);
    });

    try {
      const file = await pickNativeFile('html', 1024);

      expect(file.name).toBe('book.html');
      expect(file.size).toBe(source.length);
      expect(calls).toEqual(['pickHtml', 'importRead', 'importRead', 'importFinish']);
      expect(readSpy).not.toHaveBeenCalled();
      expect(arrayBufferSpy?.mock.calls ?? []).toHaveLength(0);
      expect(Array.from(new Uint8Array(await readFile(file)))).toEqual([1, 2, 3, 4, 5]);
    } finally {
      readSpy.mockRestore();
      arrayBufferSpy?.mockRestore();
    }
  });

  it('rejects oversized imports before reading content', async () => {
    installBridge((request) => {
      if (request.op === 'importAbort') return { v: 1, id: String(request.id), ok: true, result: {} };
      return {
        v: 1,
        id: String(request.id),
        ok: true,
        result: { token: 'a'.repeat(32), name: 'large.html', mimeType: 'text/html', size: 2048 },
      };
    });

    await expect(pickNativeFile('html', 1024)).rejects.toThrow(/超过|too large/i);
  });

  it('exports bounded chunks and aborts a failed transfer', async () => {
    const writes: number[] = [];
    let failWrite = false;
    installBridge((request) => {
      const op = String(request.op);
      const id = String(request.id);
      if (op === 'exportStart') return { v: 1, id, ok: true, result: { token: 'c'.repeat(32) } };
      if (op === 'exportWrite') {
        if (failWrite) return { v: 1, id, ok: false, error: { code: 'write_failed', message: 'disk full' } };
        const data = String((request.payload as Record<string, unknown>).data);
        writes.push(atob(data).length);
        return { v: 1, id, ok: true, result: { token: 'c'.repeat(32), bytesWritten: writes.reduce((sum, value) => sum + value, 0) } };
      }
      if (op === 'exportEnd') return { v: 1, id, ok: true, result: { token: 'c'.repeat(32), size: 5, sha256: createHash('sha256').update('hello').digest('hex') } };
      if (op === 'exportAbort') return { v: 1, id, ok: true, result: {} };
      throw new Error(`Unexpected operation: ${op}`);
    });

    await exportNativeFile('backup', 'backup.json', 'hello', 1024);
    expect(writes).toEqual([5]);

    failWrite = true;
    await expect(exportNativeFile('backup', 'backup.json', 'hello', 1024)).rejects.toThrow('disk full');
  });

  it('exports multi-chunk UTF-8 without encoding the whole string', async () => {
    const source = 'StudyHTML 中文 😀'.repeat(20_000);
    const expected = new TextEncoder().encode(source);
    const writes: number[] = [];
    installBridge((request) => {
      const op = String(request.op);
      const id = String(request.id);
      if (op === 'exportStart') return { v: 1, id, ok: true, result: { token: 'c'.repeat(32) } };
      if (op === 'exportWrite') {
        const data = String((request.payload as Record<string, unknown>).data);
        writes.push(atob(data).length);
        return { v: 1, id, ok: true, result: { token: 'c'.repeat(32), bytesWritten: writes.reduce((sum, value) => sum + value, 0) } };
      }
      if (op === 'exportEnd') {
        return { v: 1, id, ok: true, result: { token: 'c'.repeat(32), size: expected.length, sha256: createHash('sha256').update(expected).digest('hex') } };
      }
      if (op === 'exportAbort') return { v: 1, id, ok: true, result: {} };
      throw new Error(`Unexpected operation: ${op}`);
    });
    const encodeSpy = vi.spyOn(TextEncoder.prototype, 'encode');

    try {
      await exportNativeFile('backup', 'backup.json', source, 1024 * 1024);

      expect(writes.length).toBeGreaterThan(1);
      expect(writes.every((size) => size <= 256 * 1024)).toBe(true);
      expect(writes.reduce((sum, size) => sum + size, 0)).toBe(expected.length);
      expect(encodeSpy).not.toHaveBeenCalled();
    } finally {
      encodeSpy.mockRestore();
    }
  });

  it('surfaces native security errors without retrying unsafe operations', async () => {
    const postMessage = installBridge(() => ({
      v: 1,
      id: null,
      ok: false,
      error: { code: 'forbidden', message: 'forbidden' },
    }));

    await expect(pickNativeFile('backup', 1024)).rejects.toMatchObject({ code: 'forbidden' });
    expect(postMessage).toHaveBeenCalledTimes(1);
  });

  it('accepts security errors whose JSON response omits the request id', async () => {
    const postMessage = installBridge(() => ({
      v: 1,
      ok: false,
      error: { code: 'forbidden', message: 'Bridge message too large' },
    }));

    await expect(pickNativeFile('backup', 1024)).rejects.toMatchObject({ code: 'forbidden' });
    expect(postMessage).toHaveBeenCalledTimes(1);
  });

  it('ignores unrelated id-less native failures instead of rejecting the active request', async () => {
    vi.useFakeTimers();
    installBridge(() => ({
      v: 1,
      ok: false,
      error: { code: 'write_failed', message: 'unrelated failure' },
    }));
    const pending = pickNativeFile('backup', 1024);
    pending.catch(() => undefined);

    await vi.advanceTimersByTimeAsync(300_001);

    await expect(pending).rejects.toMatchObject({ code: 'timeout' });
  });

  it('subscribes to native lifecycle events and acknowledges them through the bridge', async () => {
    const postMessage = installBridge((request) => ({ v: 1, id: String(request.id), ok: true, result: {} }));
    const handler = vi.fn();
    const unsubscribe = subscribeNativeEvents(handler);
    const detail = { type: 'final-save', reason: 'stop', requestId: 'a'.repeat(32) };

    window.dispatchEvent(new CustomEvent('studyhtml-native-event', { detail }));
    await acknowledgeNativeEvent(detail.requestId);
    unsubscribe();
    window.dispatchEvent(new CustomEvent('studyhtml-native-event', { detail }));

    expect(handler).toHaveBeenCalledTimes(1);
    expect(handler).toHaveBeenCalledWith(detail);
    expect(JSON.parse(postMessage.mock.calls[0][0] as string)).toMatchObject({
      op: 'lifecycleAck',
      payload: { requestId: detail.requestId },
    });
  });
});
