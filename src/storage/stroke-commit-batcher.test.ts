import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Stroke } from '../core/types';
import { createStrokeCommitBatcher } from './stroke-commit-batcher';

function stroke(id: string): Stroke {
  return {
    id,
    documentId: 'document-1',
    revisionId: 'revision-1',
    surface: 'body',
    tool: 'pen',
    color: '#112233',
    size: 3,
    opacity: 1,
    coordinateSpace: 'body-anchor-relative-v2',
    points: [{ x: 0.2, y: 20, pressure: 0.5, anchor: 'anchor-1', anchorX: 0.2, anchorOffsetY: 0.1 }],
    createdAt: '2026-12-08T00:00:00.000Z',
    updatedAt: '2026-12-08T00:00:00.000Z',
  };
}

describe('stroke commit batcher', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('combines rapid commits into one ordered save', async () => {
    const save = vi.fn().mockResolvedValue(undefined);
    const batcher = createStrokeCommitBatcher(save, 50);
    const first = batcher.enqueue([stroke('one')]);
    const second = batcher.enqueue([stroke('two')]);
    const third = batcher.enqueue([stroke('three')]);

    await vi.advanceTimersByTimeAsync(50);
    await Promise.all([first, second, third]);

    expect(save).toHaveBeenCalledTimes(1);
    expect(save).toHaveBeenCalledWith([stroke('one'), stroke('two'), stroke('three')]);
  });

  it('rejects every caller when the combined save fails', async () => {
    const failure = new Error('disk full');
    const save = vi.fn().mockRejectedValue(failure);
    const batcher = createStrokeCommitBatcher(save, 50);
    const settled = Promise.allSettled([
      batcher.enqueue([stroke('one')]),
      batcher.enqueue([stroke('two')]),
    ]);

    await vi.advanceTimersByTimeAsync(50);
    const results = await settled;

    expect(results).toEqual([
      { status: 'rejected', reason: failure },
      { status: 'rejected', reason: failure },
    ]);
  });

  it('flushes pending work immediately and keeps later commits ordered', async () => {
    const calls: string[][] = [];
    const save = vi.fn(async (strokes: Stroke[]) => {
      calls.push(strokes.map((item) => item.id));
    });
    const batcher = createStrokeCommitBatcher(save, 50);
    const first = batcher.enqueue([stroke('one')]);
    await batcher.flush();
    const second = batcher.enqueue([stroke('two')]);
    await vi.advanceTimersByTimeAsync(50);
    await Promise.all([first, second]);

    expect(calls).toEqual([['one'], ['two']]);
  });

  it('exposes bounded queue and save timing statistics for diagnostics', async () => {
    const save = vi.fn().mockResolvedValue(undefined);
    const batcher = createStrokeCommitBatcher(save, 50);
    const first = batcher.enqueue([stroke('one')]);
    const second = batcher.enqueue([stroke('two'), stroke('three')]);

    expect(batcher.getStats()).toMatchObject({
      pendingBatches: 2,
      pendingStrokes: 3,
      flushCount: 0,
    });
    await batcher.flush();
    await Promise.all([first, second]);
    expect(batcher.getStats()).toMatchObject({
      pendingBatches: 0,
      pendingStrokes: 0,
      flushCount: 1,
      savedStrokes: 3,
    });
    expect(batcher.getStats().lastSaveMs).toBeGreaterThanOrEqual(0);
  });
});
