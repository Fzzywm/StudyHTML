import { createRef } from 'react';
import { act, fireEvent, render } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { ReaderSettings, Stroke } from '../core/types';
import { DiagnosticsRecorder } from '../diagnostics/recorder';
import { NoteCanvas, type NoteCanvasHandle } from './NoteCanvas';

const settings: ReaderSettings = {
  mode: 'write',
  tool: 'pen',
  color: '#112233',
  size: 3,
  eraserSize: 32,
  touchDraw: false,
  notesWidth: 320,
  showToc: true,
  showNotes: true,
  layout: 'fixed',
};

function pointerEvent(type: string, values: Record<string, unknown>): Event {
  const { clientX = 265, clientY = 390, ...properties } = values;
  const event = new MouseEvent(type, {
    bubbles: true,
    cancelable: true,
    clientX: Number(clientX),
    clientY: Number(clientY),
  });
  Object.defineProperties(event, {
    pointerId: { value: 1 },
    pointerType: { value: 'pen' },
    pressure: { value: 0.6 },
    getCoalescedEvents: { value: () => [] },
    ...Object.fromEntries(Object.entries(properties).map(([key, value]) => [key, { value }])),
  });
  return event;
}

describe('NoteCanvas', () => {
  it('commits a stroke in fixed logical canvas coordinates', () => {
    const onCommit = vi.fn();
    const onHistoryChange = vi.fn();
    const { container } = render(
      <NoteCanvas
        documentId="doc"
        revisionId="rev"
        notePageId="doc:note:k1"
        strokes={[]}
        settings={settings}
        onCommit={onCommit}
        onDelete={vi.fn()}
        onHistoryChange={onHistoryChange}
      />,
    );
    const svg = container.querySelector('svg')!;
    vi.spyOn(svg, 'getBoundingClientRect').mockReturnValue({
      left: 20,
      top: 40,
      width: 490,
      height: 700,
      right: 510,
      bottom: 740,
      x: 20,
      y: 40,
      toJSON: () => ({}),
    });
    fireEvent(svg, pointerEvent('pointerdown', {}));
    fireEvent(svg, pointerEvent('pointerup', {}));

    expect(onCommit).toHaveBeenCalledTimes(1);
    const stroke = onCommit.mock.calls[0][0] as Stroke;
    expect(stroke.coordinateSpace).toBe('note-fixed-canvas-v1');
    expect(stroke.notePageId).toBe('doc:note:k1');
    expect(stroke.points[0]).toMatchObject({ x: 490, y: 700, pressure: 0.6 });
    expect(onHistoryChange).toHaveBeenLastCalledWith({ canUndo: true, canRedo: false });
  });

  it('discards a cancelled pointer without committing it', () => {
    const onCommit = vi.fn();
    const { container } = render(
      <NoteCanvas
        documentId="doc"
        revisionId="rev"
        notePageId="doc:note:k1"
        strokes={[]}
        settings={settings}
        onCommit={onCommit}
        onDelete={vi.fn()}
      />,
    );
    const svg = container.querySelector('svg')!;
    fireEvent(svg, pointerEvent('pointerdown', {}));
    fireEvent(svg, pointerEvent('pointercancel', {}));
    expect(onCommit).not.toHaveBeenCalled();
  });

  it('commits a 2-point straight line with uniform pressure when straight-line mode is enabled for the active tool', () => {
    const onCommit = vi.fn();
    const { container } = render(
      <NoteCanvas
        documentId="doc"
        revisionId="rev"
        notePageId="doc:note:k1"
        strokes={[]}
        settings={{ ...settings, tool: 'highlighter', highlighterStraightLine: true, penStraightLine: false }}
        onCommit={onCommit}
        onDelete={vi.fn()}
      />,
    );
    const svg = container.querySelector('svg')!;
    vi.spyOn(svg, 'getBoundingClientRect').mockReturnValue({
      left: 0,
      top: 0,
      width: 490,
      height: 700,
      right: 490,
      bottom: 700,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    });
    fireEvent(svg, pointerEvent('pointerdown', { clientX: 50, clientY: 100, pressure: 0.4 }));
    fireEvent(svg, pointerEvent('pointermove', { clientX: 120, clientY: 220, pressure: 0.8 }));
    fireEvent(svg, pointerEvent('pointermove', { clientX: 200, clientY: 50, pressure: 0.9 }));
    fireEvent(svg, pointerEvent('pointerup', { clientX: 300, clientY: 100, pressure: 0.7 }));

    expect(onCommit).toHaveBeenCalledTimes(1);
    const stroke = onCommit.mock.calls[0][0] as Stroke;
    expect(stroke.tool).toBe('highlighter');
    expect(stroke.points).toHaveLength(2);
    expect(stroke.points[0].pressure).toBe(0.4);
    expect(stroke.points[1].pressure).toBe(0.4);
    expect(stroke.points[1].x).toBeGreaterThan(stroke.points[0].x);
  });

  it('keeps freehand strokes when straight-line mode is enabled only for the other tool', () => {
    const onCommit = vi.fn();
    const { container } = render(
      <NoteCanvas
        documentId="doc"
        revisionId="rev"
        notePageId="doc:note:k1"
        strokes={[]}
        settings={{ ...settings, tool: 'pen', highlighterStraightLine: true, penStraightLine: false }}
        onCommit={onCommit}
        onDelete={vi.fn()}
      />,
    );
    const svg = container.querySelector('svg')!;
    vi.spyOn(svg, 'getBoundingClientRect').mockReturnValue({
      left: 0,
      top: 0,
      width: 490,
      height: 700,
      right: 490,
      bottom: 700,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    });
    fireEvent(svg, pointerEvent('pointerdown', { clientX: 50, clientY: 100, pressure: 0.5 }));
    fireEvent(svg, pointerEvent('pointermove', { clientX: 120, clientY: 220, pressure: 0.6 }));
    fireEvent(svg, pointerEvent('pointermove', { clientX: 200, clientY: 150, pressure: 0.7 }));
    fireEvent(svg, pointerEvent('pointerup', { clientX: 300, clientY: 120, pressure: 0.5 }));

    expect(onCommit).toHaveBeenCalledTimes(1);
    const stroke = onCommit.mock.calls[0][0] as Stroke;
    expect(stroke.points.length).toBeGreaterThan(2);
  });

  it('keeps an active draft intact when update preparation is requested', () => {
    const onCommit = vi.fn();
    const ref = createRef<NoteCanvasHandle>();
    const { container } = render(
      <NoteCanvas
        ref={ref}
        documentId="doc"
        revisionId="rev"
        notePageId="doc:note:k1"
        strokes={[]}
        settings={settings}
        onCommit={onCommit}
        onDelete={vi.fn()}
      />,
    );
    const svg = container.querySelector('svg')!;
    vi.spyOn(svg, 'getBoundingClientRect').mockReturnValue({
      left: 0,
      top: 0,
      width: 490,
      height: 700,
      right: 490,
      bottom: 700,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    });

    fireEvent(svg, pointerEvent('pointerdown', {}));
    expect(ref.current?.prepareFinalSave()).toBe(false);
    expect(onCommit).not.toHaveBeenCalled();

    fireEvent(svg, pointerEvent('pointerup', {}));
    expect(ref.current?.prepareFinalSave()).toBe(true);
    expect(onCommit).toHaveBeenCalledTimes(1);
  });

  it('blocks new note input while update preparation owns the surface', () => {
    const onCommit = vi.fn();
    const ref = createRef<NoteCanvasHandle>();
    const { container } = render(
      <NoteCanvas
        ref={ref}
        documentId="doc"
        revisionId="rev"
        notePageId="doc:note:k1"
        strokes={[]}
        settings={settings}
        onCommit={onCommit}
        onDelete={vi.fn()}
      />,
    );
    const svg = container.querySelector('svg')!;
    vi.spyOn(svg, 'getBoundingClientRect').mockReturnValue({
      left: 0,
      top: 0,
      width: 490,
      height: 700,
      right: 490,
      bottom: 700,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    });

    expect(ref.current?.prepareFinalSave()).toBe(true);
    fireEvent(svg, pointerEvent('pointerdown', {}));
    fireEvent(svg, pointerEvent('pointerup', {}));
    expect(onCommit).not.toHaveBeenCalled();

    ref.current?.cancelFinalSavePreparation();
    fireEvent(svg, pointerEvent('pointerdown', {}));
    fireEvent(svg, pointerEvent('pointerup', {}));
    expect(onCommit).toHaveBeenCalledTimes(1);
  });

  it('ignores a second pointer while the first pointer is drawing', () => {
    const onCommit = vi.fn();
    const { container } = render(
      <NoteCanvas
        documentId="doc"
        revisionId="rev"
        notePageId="doc:note:k1"
        strokes={[]}
        settings={settings}
        onCommit={onCommit}
        onDelete={vi.fn()}
      />,
    );
    const svg = container.querySelector('svg')!;
    vi.spyOn(svg, 'getBoundingClientRect').mockReturnValue({
      left: 20,
      top: 40,
      width: 490,
      height: 700,
      right: 510,
      bottom: 740,
      x: 20,
      y: 40,
      toJSON: () => ({}),
    });

    fireEvent(svg, pointerEvent('pointerdown', { pointerId: 1, clientX: 100 }));
    fireEvent(svg, pointerEvent('pointerdown', { pointerId: 2, clientX: 300 }));
    fireEvent(svg, pointerEvent('pointermove', { pointerId: 1, clientX: 200 }));
    fireEvent(svg, pointerEvent('pointerup', { pointerId: 1, clientX: 200 }));
    fireEvent(svg, pointerEvent('pointerup', { pointerId: 2, clientX: 300 }));

    expect(onCommit).toHaveBeenCalledTimes(1);
    const stroke = onCommit.mock.calls[0][0] as Stroke;
    expect(stroke.points.map((point) => point.x)).toEqual([160, 360]);
  });

  it('batches draft rendering to one animation frame per pointer burst', () => {
    const callbacks: FrameRequestCallback[] = [];
    const request = vi.fn((callback: FrameRequestCallback) => {
      callbacks.push(callback);
      return callbacks.length;
    });
    vi.stubGlobal('requestAnimationFrame', request);
    vi.stubGlobal('cancelAnimationFrame', vi.fn());
    const { container } = render(
      <NoteCanvas
        documentId="doc"
        revisionId="rev"
        notePageId="doc:note:k1"
        strokes={[]}
        settings={settings}
        onCommit={vi.fn()}
        onDelete={vi.fn()}
      />,
    );
    const svg = container.querySelector('svg')!;
    vi.spyOn(svg, 'getBoundingClientRect').mockReturnValue({
      left: 0,
      top: 0,
      width: 490,
      height: 700,
      right: 490,
      bottom: 700,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    });

    fireEvent(svg, pointerEvent('pointerdown', { clientX: 100 }));
    for (let index = 1; index <= 20; index += 1) {
      fireEvent(svg, pointerEvent('pointermove', { clientX: 100 + index * 4, clientY: 200 + index }));
    }

    expect(request).toHaveBeenCalledTimes(1);
    vi.unstubAllGlobals();
  });

  it('records note pointer and layout-read evidence only while diagnostics are active', () => {
    const diagnostics = new DiagnosticsRecorder({
      environmentProvider: async () => ({}),
      scheduleFrame: () => () => undefined,
    });
    diagnostics.start();
    const { container } = render(
      <NoteCanvas
        documentId="doc"
        revisionId="rev"
        notePageId="doc:note:k1"
        strokes={[]}
        settings={settings}
        onCommit={vi.fn()}
        onDelete={vi.fn()}
        diagnostics={diagnostics}
      />,
    );
    const svg = container.querySelector('svg')!;
    vi.spyOn(svg, 'getBoundingClientRect').mockReturnValue({
      left: 0,
      top: 0,
      width: 490,
      height: 700,
      right: 490,
      bottom: 700,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    });

    fireEvent(svg, pointerEvent('pointerdown', { clientX: 100 }));
    fireEvent(svg, pointerEvent('pointermove', { clientX: 140 }));
    fireEvent(svg, pointerEvent('pointerup', { clientX: 140 }));
    diagnostics.stop();

    expect(diagnostics.getSnapshot().counters['note-layout-read']).toBeGreaterThanOrEqual(3);
    expect(diagnostics.getSnapshot().counters['note-pointermove']).toBe(1);
    expect(diagnostics.getSnapshot().pointers['note:pen'].count).toBeGreaterThanOrEqual(2);
  });

  it('records note draft timing through the React layout commit', () => {
    const callbacks: FrameRequestCallback[] = [];
    vi.stubGlobal('requestAnimationFrame', vi.fn((callback: FrameRequestCallback) => {
      callbacks.push(callback);
      return callbacks.length;
    }));
    vi.stubGlobal('cancelAnimationFrame', vi.fn());
    const diagnostics = new DiagnosticsRecorder({
      environmentProvider: async () => ({}),
      scheduleFrame: () => () => undefined,
    });
    diagnostics.start();
    const { container } = render(
      <NoteCanvas
        documentId="doc"
        revisionId="rev"
        notePageId="doc:note:k1"
        strokes={[]}
        settings={settings}
        onCommit={vi.fn()}
        onDelete={vi.fn()}
        diagnostics={diagnostics}
      />,
    );
    const svg = container.querySelector('svg')!;
    vi.spyOn(svg, 'getBoundingClientRect').mockReturnValue({
      left: 0,
      top: 0,
      width: 490,
      height: 700,
      right: 490,
      bottom: 700,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    });

    fireEvent(svg, pointerEvent('pointerdown', { clientX: 100 }));
    expect(callbacks).toHaveLength(1);
    act(() => callbacks.shift()!(16));

    expect(diagnostics.getSnapshot().timings['note-draft-render']).toMatchObject({
      count: 1,
      totalMs: expect.any(Number),
    });
    diagnostics.stop();
    vi.unstubAllGlobals();
  });

  it('does not treat finger touch as a pen when touch drawing is disabled', () => {
    const onCommit = vi.fn();
    const { container } = render(
      <NoteCanvas
        documentId="doc"
        revisionId="rev"
        notePageId="doc:note:k1"
        strokes={[]}
        settings={settings}
        onCommit={onCommit}
        onDelete={vi.fn()}
      />,
    );
    const svg = container.querySelector('svg')!;
    fireEvent(svg, pointerEvent('pointerdown', { pointerType: 'touch', pressure: 0.5 }));
    fireEvent(svg, pointerEvent('pointerup', { pointerType: 'touch', pressure: 0.5 }));
    expect(onCommit).not.toHaveBeenCalled();
  });

  it('shows an eraser cursor and uses the adjustable eraser radius', () => {
    const onDelete = vi.fn();
    const now = new Date().toISOString();
    const stroke: Stroke = {
      id: 'existing',
      documentId: 'doc',
      revisionId: 'rev',
      surface: 'note',
      tool: 'pen',
      color: '#112233',
      size: 3,
      opacity: 1,
      coordinateSpace: 'note-fixed-canvas-v1',
      notePageId: 'doc:note:k1',
      points: [{ x: 490, y: 700, pressure: 0.6 }],
      createdAt: now,
      updatedAt: now,
    };
    const eraserSettings = { ...settings, tool: 'eraser' as const, eraserSize: 80 };
    const { container } = render(
      <NoteCanvas
        documentId="doc"
        revisionId="rev"
        notePageId="doc:note:k1"
        strokes={[stroke]}
        settings={eraserSettings}
        onCommit={vi.fn()}
        onDelete={onDelete}
      />,
    );
    const svg = container.querySelector('svg')!;
    vi.spyOn(svg, 'getBoundingClientRect').mockReturnValue({
      left: 20,
      top: 40,
      width: 490,
      height: 700,
      right: 510,
      bottom: 740,
      x: 20,
      y: 40,
      toJSON: () => ({}),
    });

    fireEvent(svg, pointerEvent('pointermove', { clientX: 280, clientY: 390 }));
    expect(container.querySelector('.note-eraser-cursor')).not.toBeNull();
    fireEvent(svg, pointerEvent('pointerdown', { clientX: 280, clientY: 390 }));
    expect(onDelete).toHaveBeenCalledWith('existing', expect.objectContaining({ stack: null }));
  });

  it('erases multiple note strokes through one atomic batch callback', () => {
    const onDeleteBatch = vi.fn();
    const now = new Date().toISOString();
    const makeStroke = (id: string, x: number): Stroke => ({
      id,
      documentId: 'doc',
      revisionId: 'rev',
      surface: 'note',
      tool: 'pen',
      color: '#112233',
      size: 3,
      opacity: 1,
      coordinateSpace: 'note-fixed-canvas-v1',
      notePageId: 'doc:note:k1',
      points: [{ x, y: 700, pressure: 0.6 }],
      createdAt: now,
      updatedAt: now,
    });
    const { container } = render(
      <NoteCanvas
        documentId="doc"
        revisionId="rev"
        notePageId="doc:note:k1"
        strokes={[makeStroke('one', 490), makeStroke('two', 500)]}
        settings={{ ...settings, tool: 'eraser', eraserSize: 80 }}
        onCommit={vi.fn()}
        onDelete={vi.fn()}
        onDeleteBatch={onDeleteBatch}
      />,
    );
    const svg = container.querySelector('svg')!;
    vi.spyOn(svg, 'getBoundingClientRect').mockReturnValue({
      left: 20,
      top: 40,
      width: 490,
      height: 700,
      right: 510,
      bottom: 740,
      x: 20,
      y: 40,
      toJSON: () => ({}),
    });

    fireEvent(svg, pointerEvent('pointerdown', { clientX: 265, clientY: 390 }));

    expect(onDeleteBatch).toHaveBeenCalledTimes(1);
    expect(onDeleteBatch.mock.calls[0][0]).toEqual(expect.arrayContaining(['one', 'two']));
    expect(onDeleteBatch.mock.calls[0][0]).toHaveLength(2);
  });

  it('exposes undo and redo commands', () => {
    const onCommit = vi.fn();
    const onDelete = vi.fn();
    const ref = createRef<NoteCanvasHandle>();
    const { container } = render(
      <NoteCanvas
        ref={ref}
        documentId="doc"
        revisionId="rev"
        notePageId="doc:note:k1"
        strokes={[]}
        settings={settings}
        onCommit={onCommit}
        onDelete={onDelete}
      />,
    );
    expect(ref.current?.undo()).toBe(false);
    expect(ref.current?.redo()).toBe(false);
  });

  it('reconciles a failed note write without clearing unrelated undo history', () => {
    const onCommit = vi.fn();
    const onDelete = vi.fn();
    const ref = createRef<NoteCanvasHandle>();
    const { container } = render(
      <NoteCanvas
        ref={ref}
        documentId="doc"
        revisionId="rev"
        notePageId="doc:note:k1"
        strokes={[]}
        settings={settings}
        onCommit={onCommit}
        onDelete={onDelete}
      />,
    );
    const svg = container.querySelector('svg')!;
    fireEvent(svg, pointerEvent('pointerdown', { clientX: 100 }));
    fireEvent(svg, pointerEvent('pointerup', { clientX: 120 }));
    fireEvent(svg, pointerEvent('pointerdown', { clientX: 200 }));
    fireEvent(svg, pointerEvent('pointerup', { clientX: 220 }));
    const saved = onCommit.mock.calls[0][0] as Stroke;
    const failed = onCommit.mock.calls[1][0] as Stroke;

    act(() => ref.current?.reconcile([saved], [failed.id]));

    expect(ref.current?.undo()).toBe(true);
    expect(onDelete).toHaveBeenCalledWith(saved.id, expect.objectContaining({ stack: 'undo' }));
  });

  it('keeps reconciled history scoped to the active note page', () => {
    const onDeleteBatch = vi.fn();
    const ref = createRef<NoteCanvasHandle>();
    const now = new Date().toISOString();
    const makeStroke = (id: string, notePageId: string): Stroke => ({
      id,
      documentId: 'doc',
      revisionId: 'rev',
      surface: 'note',
      tool: 'pen',
      color: '#112233',
      size: 3,
      opacity: 1,
      coordinateSpace: 'note-fixed-canvas-v1',
      notePageId,
      points: [{ x: 100, y: 100, pressure: 0.5 }],
      createdAt: now,
      updatedAt: now,
    });
    const current = makeStroke('current', 'doc:note:k1');
    const otherPage = makeStroke('other-page', 'doc:note:k2');
    render(
      <NoteCanvas
        ref={ref}
        documentId="doc"
        revisionId="rev"
        notePageId="doc:note:k1"
        strokes={[current]}
        settings={settings}
        onCommit={vi.fn()}
        onDelete={vi.fn()}
        onDeleteBatch={onDeleteBatch}
      />,
    );

    act(() => ref.current?.reconcile([current, otherPage], ['failed']));
    act(() => ref.current?.clear());

    expect(onDeleteBatch).toHaveBeenCalledWith(['current'], expect.objectContaining({ stack: null }));
  });

  it('does not rerender committed strokes while drafting a new stroke', () => {
    const now = new Date().toISOString();
    const points = [{ x: 100, y: 100, pressure: 0.5 }];
    let pointReads = 0;
    const committed: Stroke = {
      id: 'committed',
      documentId: 'doc',
      revisionId: 'rev',
      surface: 'note',
      tool: 'pen',
      color: '#112233',
      size: 3,
      opacity: 1,
      coordinateSpace: 'note-fixed-canvas-v1',
      notePageId: 'doc:note:k1',
      points,
      createdAt: now,
      updatedAt: now,
    };
    Object.defineProperty(committed, 'points', {
      configurable: true,
      get() {
        pointReads += 1;
        return points;
      },
    });
    const { container } = render(
      <NoteCanvas
        documentId="doc"
        revisionId="rev"
        notePageId="doc:note:k1"
        strokes={[committed]}
        settings={settings}
        onCommit={vi.fn()}
        onDelete={vi.fn()}
      />,
    );
    const readsAfterCommit = pointReads;
    expect(readsAfterCommit).toBeGreaterThan(0);
    const svg = container.querySelector('svg')!;
    vi.spyOn(svg, 'getBoundingClientRect').mockReturnValue({
      left: 0,
      top: 0,
      width: 490,
      height: 700,
      right: 490,
      bottom: 700,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    });

    fireEvent(svg, pointerEvent('pointerdown', { clientX: 200, clientY: 200 }));
    fireEvent(svg, pointerEvent('pointermove', { clientX: 240, clientY: 220 }));

    expect(pointReads).toBe(readsAfterCommit);
  });
});
