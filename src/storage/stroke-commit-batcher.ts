import type { Stroke } from '../core/types';

interface PendingCommit {
  strokes: Stroke[];
  resolve: () => void;
  reject: (error: unknown) => void;
}

export interface StrokeCommitBatcher {
  enqueue: (strokes: Stroke[]) => Promise<void>;
  flush: () => Promise<void>;
  getStats: () => {
    pendingBatches: number;
    pendingStrokes: number;
    flushCount: number;
    savedStrokes: number;
    totalSaveMs: number;
    maxSaveMs: number;
    lastSaveMs: number;
  };
}

export function createStrokeCommitBatcher(
  save: (strokes: Stroke[]) => Promise<void>,
  delayMs = 50,
): StrokeCommitBatcher {
  let pending: PendingCommit[] = [];
  let timer: ReturnType<typeof setTimeout> | null = null;
  let tail: Promise<void> = Promise.resolve();
  let flushCount = 0;
  let savedStrokes = 0;
  let totalSaveMs = 0;
  let maxSaveMs = 0;
  let lastSaveMs = 0;

  function clearTimer() {
    if (timer === null) return;
    clearTimeout(timer);
    timer = null;
  }

  function flush(): Promise<void> {
    clearTimer();
    if (!pending.length) return tail;
    const batch = pending;
    pending = [];
    const strokes = batch.flatMap((item) => item.strokes);
    const operation = tail.then(async () => {
      const startedAt = typeof performance !== 'undefined' ? performance.now() : Date.now();
      flushCount += 1;
      try {
        await save(strokes);
        savedStrokes += strokes.length;
        batch.forEach((item) => item.resolve());
      } catch (error) {
        batch.forEach((item) => item.reject(error));
        throw error;
      } finally {
        const duration = (typeof performance !== 'undefined' ? performance.now() : Date.now()) - startedAt;
        lastSaveMs = duration;
        maxSaveMs = Math.max(maxSaveMs, duration);
        totalSaveMs += duration;
      }
    });
    tail = operation.then(() => undefined, () => undefined);
    return tail;
  }

  function enqueue(strokes: Stroke[]): Promise<void> {
    if (!strokes.length) return Promise.resolve();
    return new Promise<void>((resolve, reject) => {
      pending.push({ strokes, resolve, reject });
      if (timer !== null) return;
      timer = setTimeout(() => {
        timer = null;
        void flush();
      }, delayMs);
    });
  }

  return {
    enqueue,
    flush,
    getStats: () => ({
      pendingBatches: pending.length,
      pendingStrokes: pending.reduce((count, item) => count + item.strokes.length, 0),
      flushCount,
      savedStrokes,
      totalSaveMs,
      maxSaveMs,
      lastSaveMs,
    }),
  };
}
