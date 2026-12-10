import { describe, expect, it, vi } from 'vitest';
import { StrokeHistory } from './stroke';
import { appendPointerSamples, pressureOrFallback } from './pointer';
import type { Stroke } from '../core/types';

function makeStroke(id: string): Stroke {
  return {
    id,
    documentId: 'doc',
    revisionId: 'rev',
    surface: 'body',
    tool: 'pen',
    color: '#112233',
    size: 3,
    opacity: 1,
    coordinateSpace: 'body-fixed-width-v1',
    points: [{ x: 0.1, y: 10, pressure: 0.5 }],
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
}

describe('stroke history', () => {
  it('adds, removes, undoes, and redoes strokes', () => {
    const history = new StrokeHistory();
    history.add(makeStroke('one'));
    expect(history.canUndo).toBe(true);
    history.remove('one');
    expect(history.list()).toHaveLength(0);
    expect(history.undo()).toBe(true);
    expect(history.list().map((stroke) => stroke.id)).toEqual(['one']);
    expect(history.redo()).toBe(true);
    expect(history.list()).toHaveLength(0);
  });

  it('drops redo history after a new stroke', () => {
    const history = new StrokeHistory();
    history.add(makeStroke('one'));
    history.remove('one');
    history.undo();
    expect(history.canRedo).toBe(true);
    history.add(makeStroke('two'));
    expect(history.canRedo).toBe(false);
  });

  it('removes and restores a batch of strokes as one history command', () => {
    const history = new StrokeHistory();
    history.add(makeStroke('one'));
    history.add(makeStroke('two'));

    expect(history.removeMany(['one', 'two', 'missing']).map((stroke) => stroke.id)).toEqual(['one', 'two']);
    expect(history.list()).toHaveLength(0);
    expect(history.undo()).toBe(true);
    expect(history.list().map((stroke) => stroke.id)).toEqual(['one', 'two']);
  });

  it('reconciles rolled-back strokes without discarding unrelated history', () => {
    const history = new StrokeHistory();
    history.add(makeStroke('saved'));
    history.add(makeStroke('failed'));

    history.reconcile([makeStroke('saved')], ['failed']);

    expect(history.list().map((stroke) => stroke.id)).toEqual(['saved']);
    expect(history.undo()).toBe(true);
    expect(history.list()).toEqual([]);
    expect(history.redo()).toBe(true);
    expect(history.list().map((stroke) => stroke.id)).toEqual(['saved']);
  });

  it('keeps successful batch deletions undoable after a failed deletion is restored', () => {
    const history = new StrokeHistory();
    history.add(makeStroke('deleted'));
    history.add(makeStroke('restored'));
    history.removeMany(['deleted', 'restored']);

    history.reconcile([makeStroke('restored')], ['restored']);

    expect(history.list().map((stroke) => stroke.id)).toEqual(['restored']);
    expect(history.undo()).toBe(true);
    expect(history.list().map((stroke) => stroke.id)).toEqual(
      expect.arrayContaining(['deleted', 'restored']),
    );
    expect(history.redo()).toBe(true);
    expect(history.list().map((stroke) => stroke.id)).toEqual(['restored']);
  });

  it('preserves earlier add history when a deletion write fails', () => {
    const history = new StrokeHistory();
    const stroke = makeStroke('one');
    history.add(stroke);
    history.removeMany(['one']);
    const commandId = history.lastCommand!.id;

    history.reconcile([stroke], ['one'], { commandId, stack: null, historyInstanceId: history.instanceId });

    expect(history.canUndo).toBe(true);
    expect(history.undo()).toBe(true);
    expect(history.list()).toEqual([]);
  });

  it('restores failed undo and redo commands to their original stack', () => {
    const history = new StrokeHistory();
    const stroke = makeStroke('one');
    history.add(stroke);
    history.undoChanges();
    const undoCommandId = history.lastCommand!.id;

    history.reconcile([stroke], ['one'], {
      commandId: undoCommandId,
      stack: 'undo',
      historyInstanceId: history.instanceId,
    });
    expect(history.canUndo).toBe(true);
    expect(history.undo()).toBe(true);
    expect(history.list()).toEqual([]);

    history.redoChanges();
    const redoCommandId = history.lastCommand!.id;
    history.reconcile([], ['one'], {
      commandId: redoCommandId,
      stack: 'redo',
      historyInstanceId: history.instanceId,
    });
    expect(history.canRedo).toBe(true);
    expect(history.redo()).toBe(true);
    expect(history.list().map((item) => item.id)).toEqual(['one']);
  });

  it('ignores rollback commands from a previous history instance', () => {
    const first = new StrokeHistory();
    first.add(makeStroke('old'));
    const rollback = {
      commandId: first.lastCommand!.id,
      stack: null,
      historyInstanceId: first.instanceId,
    };
    const second = new StrokeHistory();
    second.add(makeStroke('new'));

    second.reconcile([makeStroke('new')], ['old'], rollback);

    expect(second.canUndo).toBe(true);
    expect(second.undo()).toBe(true);
    expect(second.list()).toEqual([]);
  });

  it('prunes abandoned commands but retains commands with in-flight rollback context', () => {
    const history = new StrokeHistory();
    history.add(makeStroke('one'));
    history.removeMany(['one']);
    const commandId = history.lastCommand!.id;
    history.undo();
    history.add(makeStroke('two'));

    history.reconcile([makeStroke('two')], ['one'], {
      commandId,
      stack: 'undo',
      historyInstanceId: history.instanceId,
    });
    history.undo();
    history.undo();
    expect(history.list()).toEqual([]);

    const retained = new StrokeHistory();
    retained.add(makeStroke('one'));
    retained.removeMany(['one']);
    const retainedId = retained.lastCommand!.id;
    retained.undo();
    retained.retainCommand(retainedId);
    retained.add(makeStroke('two'));
    retained.reconcile([makeStroke('two')], ['one'], {
      commandId: retainedId,
      stack: 'undo',
      historyInstanceId: retained.instanceId,
    });
    retained.undo();
    retained.undo();
    expect(retained.list().map((stroke) => stroke.id)).toEqual(['one']);
  });

  it('keeps a command until all in-flight writes release it', () => {
    const history = new StrokeHistory();
    history.add(makeStroke('one'));
    const commandId = history.lastCommand!.id;
    history.undo();
    history.retainCommand(commandId);
    history.retainCommand(commandId);
    history.releaseCommand(commandId);
    history.add(makeStroke('two'));

    history.reconcile([makeStroke('one'), makeStroke('two')], ['one'], {
      commandId,
      stack: 'undo',
      historyInstanceId: history.instanceId,
    });
    history.undo();
    expect(history.list().map((stroke) => stroke.id)).toEqual(['one']);
    expect(history.undo()).toBe(true);
    expect(history.list()).toEqual([]);
  });

  it('uses collision-resistant instance ids after a module reload', async () => {
    const first = new StrokeHistory();
    vi.resetModules();
    const { StrokeHistory: ReloadedStrokeHistory } = await import('./stroke');
    const second = new ReloadedStrokeHistory();

    expect(second.instanceId).not.toBe(first.instanceId);
  });
});

describe('pointer pressure', () => {
  it('uses device pressure and falls back for zero or invalid values', () => {
    expect(pressureOrFallback(0.75)).toBe(0.75);
    expect(pressureOrFallback(0)).toBe(0.5);
    expect(pressureOrFallback(Number.NaN)).toBe(0.5);
  });

  it('appends coalesced samples without duplicating the previous point', () => {
    const points = [{ x: 0, y: 0, pressure: 0.5 }];
    const samples = [
      { clientX: 0, clientY: 0, pressure: 0.5 },
      { clientX: 10, clientY: 20, pressure: 0.7 },
    ];
    const event = {
      getCoalescedEvents: () => samples,
    } as unknown as PointerEvent;

    appendPointerSamples(points, event, (sample) => ({
      x: sample.clientX,
      y: sample.clientY,
      pressure: sample.pressure,
    }));

    expect(points).toEqual([
      { x: 0, y: 0, pressure: 0.5 },
      { x: 10, y: 20, pressure: 0.7 },
    ]);
  });
});
