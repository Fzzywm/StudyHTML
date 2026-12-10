import { IncrementalSha256, utf8ByteLength, utf8Chunks } from './encoding';

export type NativeFileKind = 'html' | 'backup' | 'legacy' | 'revision';
export type NativeExportKind = 'backup' | 'diagnostics';

export interface NativeLifecycleEvent {
  type: 'final-save';
  reason: 'pause' | 'stop';
  requestId: string;
}

interface NativeBridgeObject {
  postMessage?: (message: string) => unknown | Promise<unknown>;
  addEventListener?: (type: 'message', listener: (event: MessageEvent) => void) => void;
  removeEventListener?: (type: 'message', listener: (event: MessageEvent) => void) => void;
}

interface NativeResponse {
  v: number;
  id?: string | null;
  ok: boolean;
  result?: Record<string, unknown>;
  error?: { code?: string; message?: string };
}

declare global {
  interface Window {
    StudyHTMLNative?: NativeBridgeObject;
  }
}

const CHUNK_BYTES = 256 * 1024;
const MAX_CHUNKS = 4096;
const TOKEN_PATTERN = /^[a-f0-9]{32}$/;
const IDLESS_SECURITY_ERRORS = new Set(['forbidden', 'stale_view']);
let requestSequence = 0;

export class NativeBridgeError extends Error {
  constructor(public readonly code: string, message: string) {
    super(message);
    this.name = 'NativeBridgeError';
  }
}

function nextRequestId(): string {
  requestSequence += 1;
  if (typeof globalThis.crypto?.randomUUID === 'function') return globalThis.crypto.randomUUID();
  return `web-${Date.now().toString(36)}-${requestSequence.toString(36)}-${Math.random().toString(36).slice(2)}`;
}

function nativeBridge(): Required<NativeBridgeObject> {
  const bridge = window.StudyHTMLNative;
  if (!bridge || typeof bridge.postMessage !== 'function') {
    throw new NativeBridgeError('unavailable', '安全原生桥接不可用。');
  }
  return bridge as Required<NativeBridgeObject>;
}

function isMatchingResponse(response: NativeResponse, id: string): boolean {
  return response.id === id || (
    response.id == null
    && response.ok === false
    && IDLESS_SECURITY_ERRORS.has(response.error?.code || '')
  );
}

async function request(op: string, payload: Record<string, unknown> = {}): Promise<Record<string, unknown>> {
  const id = nextRequestId();
  const message = JSON.stringify({ v: 1, id, op, payload });
  const bridge = nativeBridge();
  let timer: number | undefined;
  let listener: ((event: MessageEvent) => void) | undefined;
  const cleanup = () => {
    if (timer !== undefined) window.clearTimeout(timer);
    if (listener) bridge.removeEventListener?.('message', listener);
  };
  try {
    const raw = await new Promise<unknown>((resolve, reject) => {
      listener = (event: MessageEvent) => {
        if (typeof event.data !== 'string') return;
        let response: NativeResponse;
        try {
          response = JSON.parse(event.data) as NativeResponse;
        } catch {
          return;
        }
        if (!response || !isMatchingResponse(response, id)) return;
        cleanup();
        resolve(response);
      };
      bridge.addEventListener?.('message', listener);
      const timeoutMs = op.startsWith('pick') || op === 'exportStart' ? 300_000 : 20_000;
      timer = window.setTimeout(() => {
        cleanup();
        reject(new NativeBridgeError('timeout', '原生文件操作超时。'));
      }, timeoutMs);
      try {
        bridge.postMessage?.(message);
      } catch (reason) {
        cleanup();
        reject(reason);
      }
    });
    const response = (typeof raw === 'string' ? JSON.parse(raw) : raw) as NativeResponse;
    if (
      !response ||
      response.v !== 1 ||
      !isMatchingResponse(response, id) ||
      typeof response.ok !== 'boolean'
    ) {
      throw new NativeBridgeError('invalid_response', '原生桥接返回了无效响应。');
    }
    if (!response.ok) {
      throw new NativeBridgeError(
        response.error?.code || 'native_error',
        response.error?.message || '原生文件操作失败。',
      );
    }
    return response.result || {};
  } catch (reason) {
    if (reason instanceof NativeBridgeError) throw reason;
    if (reason instanceof SyntaxError) throw new NativeBridgeError('invalid_response', '原生桥接响应无法解析。');
    throw new NativeBridgeError('bridge_failure', '安全原生桥接调用失败。');
  } finally {
    cleanup();
  }
}

function requireToken(value: unknown): string {
  if (typeof value !== 'string' || !TOKEN_PATTERN.test(value)) {
    throw new NativeBridgeError('invalid_response', '原生桥接返回了无效会话标识。');
  }
  return value;
}

function decodeBase64(value: unknown): Uint8Array {
  if (typeof value !== 'string' || value.length > 349_528 || value.length % 4 !== 0) {
    throw new NativeBridgeError('invalid_response', '原生桥接返回了无效文件分片。');
  }
  try {
    const binary = atob(value);
    const bytes = new Uint8Array(binary.length);
    for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
    return bytes;
  } catch {
    throw new NativeBridgeError('invalid_response', '原生桥接返回了无效文件分片。');
  }
}

function encodeBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let index = 0; index < bytes.length; index += 1) binary += String.fromCharCode(bytes[index]);
  return btoa(binary);
}

function verifyDigest(actual: unknown, expected: string): void {
  if (typeof actual !== 'string' || !/^[a-f0-9]{64}$/.test(actual)) {
    throw new NativeBridgeError('invalid_response', '原生桥接未返回有效完整性校验值。');
  }
  if (actual !== expected) {
    throw new NativeBridgeError('integrity_error', '文件完整性校验失败。');
  }
}

export async function pickNativeFile(kind: NativeFileKind, maxBytes: number): Promise<File> {
  const op = {
    html: 'pickHtml',
    backup: 'pickBackup',
    legacy: 'pickLegacy',
    revision: 'pickRevision',
  }[kind];
  const started = await request(op);
  const token = requireToken(started.token);
  const name = typeof started.name === 'string' && started.name.trim() ? started.name : 'imported-file';
  const mimeType = typeof started.mimeType === 'string' ? started.mimeType : 'application/octet-stream';
  const declaredSize = typeof started.size === 'number' ? started.size : -1;
  if (declaredSize > maxBytes) {
    await request('importAbort', { token }).catch(() => undefined);
    throw new NativeBridgeError('file_too_large', '文件超过本阶段允许的大小。');
  }

  const chunks: ArrayBuffer[] = [];
  const digest = new IncrementalSha256();
  let total = 0;
  try {
    for (let index = 0; index < MAX_CHUNKS; index += 1) {
      const part = await request('importRead', { token });
      const bytes = decodeBase64(part.data);
      if (bytes.length > CHUNK_BYTES || total + bytes.length > maxBytes) {
        throw new NativeBridgeError('file_too_large', '文件超过本阶段允许的大小。');
      }
      if (bytes.length) {
        chunks.push(bytes.buffer as ArrayBuffer);
        digest.update(bytes);
      }
      total += bytes.length;
      if (part.eof === true) break;
      if (index === MAX_CHUNKS - 1) throw new NativeBridgeError('file_too_large', '文件分片数量超过限制。');
    }
    const finished = await request('importFinish', { token });
    if (Number(finished.size) !== total || (declaredSize >= 0 && declaredSize !== total)) {
      throw new NativeBridgeError('size_mismatch', '文件大小不一致。');
    }
    verifyDigest(finished.sha256, digest.digest());
    return new File(chunks, name, { type: mimeType });
  } catch (reason) {
    await request('importAbort', { token }).catch(() => undefined);
    throw reason;
  }
}

export async function exportNativeFile(
  kind: NativeExportKind,
  fileName: string,
  content: string,
  maxBytes: number,
): Promise<void> {
  const size = utf8ByteLength(content);
  if (size > maxBytes) throw new NativeBridgeError('file_too_large', '导出文件超过本阶段允许的大小。');
  const started = await request('exportStart', {
    kind,
    fileName,
    mimeType: 'application/json',
    size,
  });
  const token = requireToken(started.token);
  const digest = new IncrementalSha256();
  try {
    for (const chunk of utf8Chunks(content, CHUNK_BYTES)) {
      await request('exportWrite', { token, data: encodeBase64(chunk) });
      digest.update(chunk);
    }
    const finished = await request('exportEnd', { token });
    if (Number(finished.size) !== size) throw new NativeBridgeError('size_mismatch', '导出文件大小不一致。');
    verifyDigest(finished.sha256, digest.digest());
  } catch (reason) {
    await request('exportAbort', { token }).catch(() => undefined);
    throw reason;
  }
}

export function subscribeNativeEvents(handler: (event: NativeLifecycleEvent) => void): () => void {
  const listener = (event: Event) => {
    const detail = (event as CustomEvent<unknown>).detail;
    if (!detail || typeof detail !== 'object') return;
    const candidate = detail as Partial<NativeLifecycleEvent>;
    if (
      candidate.type !== 'final-save' ||
      (candidate.reason !== 'pause' && candidate.reason !== 'stop') ||
      typeof candidate.requestId !== 'string' ||
      !TOKEN_PATTERN.test(candidate.requestId)
    ) return;
    handler(candidate as NativeLifecycleEvent);
  };
  window.addEventListener('studyhtml-native-event', listener);
  return () => window.removeEventListener('studyhtml-native-event', listener);
}

export async function acknowledgeNativeEvent(requestId: string): Promise<void> {
  if (!TOKEN_PATTERN.test(requestId)) throw new NativeBridgeError('invalid_response', '生命周期会话标识无效。');
  await request('lifecycleAck', { requestId });
}
