import {
  forwardRef,
  memo,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import type { ReaderSettings, Stroke, StrokePoint } from '../core/types';
import {
  acceptsPointer,
  appendPointerSamples,
  captureNotePoint,
  hitsMappedStroke,
  isStraightLineEnabled,
  pressureOrFallback,
  StrokeHistory,
  updateStraightLinePoints,
} from '../runtime/handwriting-core.js';
import type { HistoryRollback } from '../runtime/handwriting-core.js';
import type { DiagnosticsRecorder } from '../diagnostics/recorder';

export interface NoteCanvasHandle {
  undo: () => boolean;
  redo: () => boolean;
  clear: () => void;
  cancelActiveInput: () => void;
  reconcile: (strokes: Stroke[], affectedIds: string[], rollback?: HistoryRollback) => void;
  prepareFinalSave: () => boolean;
  cancelFinalSavePreparation: () => void;
}

interface NoteCanvasProps {
  documentId: string;
  revisionId: string;
  notePageId: string;
  strokes: Stroke[];
  settings: ReaderSettings;
  onCommit: (stroke: Stroke, rollback?: HistoryRollback) => void | Promise<void>;
  onCommitBatch?: (strokes: Stroke[], rollback?: HistoryRollback) => void | Promise<void>;
  onDelete: (id: string, rollback?: HistoryRollback) => void | Promise<void>;
  onDeleteBatch?: (ids: string[], rollback?: HistoryRollback) => void | Promise<void>;
  onHistoryChange?: (history: { canUndo: boolean; canRedo: boolean }) => void;
  diagnostics?: DiagnosticsRecorder;
}

interface ActiveDraw {
  stroke: Stroke;
  pointerId: number;
  element: SVGSVGElement;
  straightLine: boolean;
}

interface ActiveErase {
  pointerId: number;
  element: SVGSVGElement;
}

interface EraserCursor {
  x: number;
  y: number;
  size: number;
}

const LOGICAL_WIDTH = 980;
const LOGICAL_HEIGHT = 1400;

function createId(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID();
  return `stroke-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

const StrokeShape = memo(function StrokeShape({ stroke }: { stroke: Stroke }) {
  const baseWidth = stroke.size * (stroke.tool === 'highlighter' ? 3 : 1);
  const opacity = stroke.tool === 'highlighter' ? 0.35 : stroke.opacity;
  if (stroke.points.length === 1) {
    return (
      <circle
        cx={stroke.points[0].x}
        cy={stroke.points[0].y}
        r={baseWidth / 2}
        fill={stroke.color}
        fillOpacity={opacity}
        data-stroke-id={stroke.id}
      />
    );
  }
  const runs: Array<{ bucket: number; pressureSum: number; count: number; d: string }> = [];
  let current: (typeof runs)[number] | null = null;
  for (let index = 1; index < stroke.points.length; index += 1) {
    const pressure = (stroke.points[index - 1].pressure + stroke.points[index].pressure) / 2;
    const bucket = stroke.tool === 'highlighter' ? 0 : Math.max(0, Math.min(2, Math.floor(pressure * 3)));
    if (!current || current.bucket !== bucket) {
      current = {
        bucket,
        pressureSum: pressure,
        count: 1,
        d: `M${stroke.points[index - 1].x},${stroke.points[index - 1].y}L${stroke.points[index].x},${stroke.points[index].y}`,
      };
      runs.push(current);
    } else {
      current.d += `L${stroke.points[index].x},${stroke.points[index].y}`;
      current.pressureSum += pressure;
      current.count += 1;
    }
  }
  return (
    <g data-stroke-id={stroke.id} style={stroke.tool === 'highlighter' ? { mixBlendMode: 'multiply' } : undefined}>
      {runs.map((run, index) => {
        const average = run.pressureSum / Math.max(1, run.count);
        const factor = stroke.tool === 'highlighter' ? 1 : 0.55 + average * 0.9;
        return (
          <path
            key={index}
            d={run.d}
            fill="none"
            stroke={stroke.color}
            strokeOpacity={opacity}
            strokeWidth={baseWidth * factor}
            strokeLinecap="round"
            strokeLinejoin="round"
            vectorEffect="non-scaling-stroke"
          />
        );
      })}
    </g>
  );
});

const CommittedStrokes = memo(function CommittedStrokes({ strokes }: { strokes: Stroke[] }) {
  return <>{strokes.map((stroke) => <StrokeShape key={stroke.id} stroke={stroke} />)}</>;
});

export const NoteCanvas = forwardRef<NoteCanvasHandle, NoteCanvasProps>(function NoteCanvas(
  {
    documentId,
    revisionId,
    notePageId,
    strokes,
    settings,
    onCommit,
    onCommitBatch,
    onDelete,
    onDeleteBatch,
    onHistoryChange,
    diagnostics,
  },
  ref,
) {
  const svgRef = useRef<SVGSVGElement>(null);
  const activeRef = useRef<ActiveDraw | null>(null);
  const activeEraseRef = useRef<ActiveErase | null>(null);
  const updateInputLockedRef = useRef(false);
  const historyRef = useRef<StrokeHistory | null>(null);
  if (!historyRef.current) {
    historyRef.current = new StrokeHistory();
    historyRef.current.replaceAll(strokes);
  }
  const erasedIdsRef = useRef(new Set<string>());
  const draftFrameRef = useRef<number | null>(null);
  const [draft, setDraft] = useState<Stroke | null>(null);
  const [eraserCursor, setEraserCursor] = useState<EraserCursor | null>(null);
  const [historyVersion, setHistoryVersion] = useState(0);
  const lastPointerAtRef = useRef<number | null>(null);
  const draftScheduledAtRef = useRef<number | null>(null);

  diagnostics?.count('note-react-render');

  useEffect(() => {
    onHistoryChange?.({
      canUndo: historyRef.current!.canUndo,
      canRedo: historyRef.current!.canRedo,
    });
  }, [historyVersion, onHistoryChange]);

  useEffect(() => {
    if (settings.tool !== 'eraser' || settings.mode === 'read') setEraserCursor(null);
  }, [settings.mode, settings.tool]);

  useEffect(() => () => {
    if (draftFrameRef.current !== null) cancelAnimationFrame(draftFrameRef.current);
  }, []);

  useLayoutEffect(() => {
    const scheduledAt = draftScheduledAtRef.current;
    if (scheduledAt === null) return;
    draftScheduledAtRef.current = null;
    const now = typeof performance !== 'undefined' && typeof performance.now === 'function'
      ? performance.now()
      : Date.now();
    diagnostics?.recordDuration('note-draft-render', Math.max(0, now - scheduledAt));
  }, [diagnostics, draft]);

  function logicalPoint(event: PointerEvent): StrokePoint {
    diagnostics?.count('note-layout-read');
    const rect = svgRef.current!.getBoundingClientRect();
    return captureNotePoint(event.clientX, event.clientY, rect, LOGICAL_WIDTH, LOGICAL_HEIGHT, pressureOrFallback(event.pressure));
  }

  function recordPointer(event: PointerEvent) {
    if (!diagnostics) return;
    const at = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const coalesced = typeof event.getCoalescedEvents === 'function' ? event.getCoalescedEvents().length : 0;
    diagnostics.recordPointer({
      surface: 'note',
      pointerType: event.pointerType,
      pressure: event.pressure,
      intervalMs: lastPointerAtRef.current === null ? undefined : at - lastPointerAtRef.current,
      coalescedEvents: coalesced,
    });
    lastPointerAtRef.current = at;
  }

  function updateEraserCursor(event: PointerEvent) {
    if (settings.tool !== 'eraser' || settings.mode === 'read') {
      setEraserCursor(null);
      return;
    }
    const svg = svgRef.current;
    const frame = svg?.parentElement;
    if (!svg || !frame) return;
    const rect = frame.getBoundingClientRect();
    setEraserCursor({
      x: event.clientX - rect.left,
      y: event.clientY - rect.top,
      size: settings.eraserSize * (rect.width / LOGICAL_WIDTH),
    });
  }

  function scheduleDraftRender() {
    if (draftFrameRef.current !== null) return;
    draftFrameRef.current = requestAnimationFrame(() => {
      draftFrameRef.current = null;
      const active = activeRef.current;
      if (active) {
        if (diagnostics?.isRecording()) draftScheduledAtRef.current = performance.now();
        setDraft({ ...active.stroke });
      }
    });
  }

  function cancelDraftRender() {
    if (draftFrameRef.current === null) return;
    cancelAnimationFrame(draftFrameRef.current);
    draftFrameRef.current = null;
  }

  function cancelActiveInput() {
    const active = activeRef.current;
    const eraser = activeEraseRef.current;
    activeRef.current = null;
    activeEraseRef.current = null;
    if (active) {
      try {
        active.element.releasePointerCapture(active.pointerId);
      } catch {
        // Capture may already be gone.
      }
    }
    if (eraser) {
      try {
        eraser.element.releasePointerCapture(eraser.pointerId);
      } catch {
        // Capture may already be gone.
      }
      setEraserCursor(null);
    }
    cancelDraftRender();
    setDraft(null);
    if (active || eraser) diagnostics?.endScope('handwriting');
  }

  function eraseAt(event: PointerEvent) {
    const point = logicalPoint(event);
    const radius = settings.eraserSize / 2;
    const removed: Stroke[] = [];
    for (let index = strokes.length - 1; index >= 0; index -= 1) {
      const stroke = strokes[index];
      if (erasedIdsRef.current.has(stroke.id)) continue;
      const hit = hitsMappedStroke(stroke.points, point, radius);
      if (hit) removed.push(stroke);
    }
    if (removed.length) {
      const ids = removed.map((stroke) => stroke.id);
      ids.forEach((id) => erasedIdsRef.current.add(id));
      historyRef.current!.removeMany(ids);
      void deleteBatch(ids, currentRollback(null));
      setHistoryVersion((value) => value + 1);
    }
  }

  function commitBatch(strokes: Stroke[], rollback?: HistoryRollback): void | Promise<void> {
    const commandRollback = rollback || currentRollback(null);
    if (onCommitBatch) return trackWrite(onCommitBatch(strokes, commandRollback), commandRollback);
    strokes.forEach((stroke) => void trackWrite(onCommit(stroke, commandRollback), commandRollback));
  }

  function deleteBatch(ids: string[], rollback?: HistoryRollback): void | Promise<void> {
    if (onDeleteBatch) return trackWrite(onDeleteBatch(ids, rollback), rollback);
    ids.forEach((id) => void trackWrite(onDelete(id, rollback), rollback));
  }

  function currentRollback(stack: HistoryRollback['stack']): HistoryRollback | undefined {
    const command = historyRef.current!.lastCommand;
    if (!command) return undefined;
    historyRef.current!.retainCommand(command.id);
    return { commandId: command.id, stack, historyInstanceId: historyRef.current!.instanceId };
  }

  function trackWrite(result: void | Promise<void>, rollback?: HistoryRollback): Promise<void> {
    return Promise.resolve(result)
      .catch(() => undefined)
      .then(() => {
        if (rollback) historyRef.current!.releaseCommand(rollback.commandId);
      });
  }

  function onPointerDown(event: ReactPointerEvent<SVGSVGElement>) {
    if (updateInputLockedRef.current) return;
    if (!acceptsPointer(event.nativeEvent, settings)) return;
    if (activeRef.current || activeEraseRef.current) return;
    event.preventDefault();
    diagnostics?.count('note-pointerdown');
    recordPointer(event.nativeEvent);
    updateEraserCursor(event.nativeEvent);
    if (settings.tool === 'eraser') {
      activeEraseRef.current = { pointerId: event.pointerId, element: event.currentTarget };
      try {
        event.currentTarget.setPointerCapture(event.pointerId);
      } catch {
        // Synthetic events may not be capturable.
      }
      eraseAt(event.nativeEvent);
      diagnostics?.endScope('handwriting');
      return;
    }
    diagnostics?.beginScope('handwriting');
    const now = new Date().toISOString();
    const stroke: Stroke = {
      id: createId(),
      documentId,
      revisionId,
      surface: 'note',
      notePageId,
      tool: settings.tool,
      color: settings.color,
      size: settings.size,
      opacity: settings.tool === 'highlighter' ? 0.35 : 1,
      coordinateSpace: 'note-fixed-canvas-v1',
      logicalWidth: LOGICAL_WIDTH,
      logicalHeight: LOGICAL_HEIGHT,
      points: [logicalPoint(event.nativeEvent)],
      createdAt: now,
      updatedAt: now,
    };
    activeRef.current = {
      stroke,
      pointerId: event.pointerId,
      element: event.currentTarget,
      straightLine: isStraightLineEnabled(settings, settings.tool),
    };
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // Synthetic events may not be capturable.
    }
    scheduleDraftRender();
  }

  function onPointerMove(event: ReactPointerEvent<SVGSVGElement>) {
    if (activeRef.current || activeEraseRef.current) {
      diagnostics?.count('note-pointermove');
      recordPointer(event.nativeEvent);
    }
    if (settings.tool === 'eraser') updateEraserCursor(event.nativeEvent);
    const eraser = activeEraseRef.current;
    if (eraser && eraser.pointerId === event.pointerId) {
      event.preventDefault();
      eraseAt(event.nativeEvent);
      return;
    }
    const active = activeRef.current;
    if (!active || active.pointerId !== event.pointerId) return;
    event.preventDefault();
    if (active.straightLine) {
      updateStraightLinePoints(active.stroke.points, logicalPoint(event.nativeEvent));
    } else {
      appendPointerSamples(active.stroke.points, event.nativeEvent, (sample) => logicalPoint(sample));
    }
    scheduleDraftRender();
  }

  function finishPointer(event: ReactPointerEvent<SVGSVGElement>, cancelled: boolean) {
    diagnostics?.count('note-pointerup');
    recordPointer(event.nativeEvent);
    const eraser = activeEraseRef.current;
    if (eraser && eraser.pointerId === event.pointerId) {
      event.preventDefault();
      activeEraseRef.current = null;
      try {
        eraser.element.releasePointerCapture(event.pointerId);
      } catch {
        // Capture may already be gone.
      }
      if (event.pointerType === 'touch') setEraserCursor(null);
    diagnostics?.endScope('handwriting');
      return;
    }
    const active = activeRef.current;
    if (!active || active.pointerId !== event.pointerId) return;
    event.preventDefault();
    activeRef.current = null;
    try {
      active.element.releasePointerCapture(event.pointerId);
    } catch {
      // Capture may already be gone.
    }
    cancelDraftRender();
    setDraft(null);
    diagnostics?.endScope('handwriting');
    if (cancelled) return;
    const finalPoint = logicalPoint(event.nativeEvent);
    if (active.straightLine) {
      updateStraightLinePoints(active.stroke.points, finalPoint);
    } else {
      const lastPoint = active.stroke.points[active.stroke.points.length - 1];
      if (Math.abs(finalPoint.x - lastPoint.x) + Math.abs(finalPoint.y - lastPoint.y) > 0.01) {
        active.stroke.points.push(finalPoint);
      }
    }
    active.stroke.updatedAt = new Date().toISOString();
    historyRef.current!.add(active.stroke);
    setHistoryVersion((value) => value + 1);
    const rollback = currentRollback(null);
    void trackWrite(onCommit(active.stroke, rollback), rollback);
  }

  useImperativeHandle(ref, () => ({
    undo() {
      const changes = historyRef.current!.undoChanges();
      if (!changes) return false;
      const rollback = currentRollback('undo');
      changes.added.forEach((stroke) => erasedIdsRef.current.delete(stroke.id));
      if (changes.removed.length) void deleteBatch(changes.removed.map((stroke) => stroke.id), rollback);
      if (changes.added.length) void commitBatch(changes.added, rollback);
      setHistoryVersion((value) => value + 1);
      return true;
    },
    redo() {
      const changes = historyRef.current!.redoChanges();
      if (!changes) return false;
      const rollback = currentRollback('redo');
      changes.removed.forEach((stroke) => erasedIdsRef.current.add(stroke.id));
      if (changes.removed.length) void deleteBatch(changes.removed.map((stroke) => stroke.id), rollback);
      if (changes.added.length) {
        changes.added.forEach((stroke) => erasedIdsRef.current.delete(stroke.id));
        void commitBatch(changes.added, rollback);
      }
      setHistoryVersion((value) => value + 1);
      return true;
    },
    clear() {
      cancelActiveInput();
      const removed = historyRef.current!.clear();
      if (!removed.length) return;
      removed.forEach((stroke) => erasedIdsRef.current.add(stroke.id));
      void deleteBatch(removed.map((stroke) => stroke.id), currentRollback(null));
      setHistoryVersion((value) => value + 1);
    },
    cancelActiveInput,
    reconcile(nextStrokes, affectedIds, rollback) {
      const scoped = nextStrokes.filter((stroke) =>
        stroke.documentId === documentId &&
        stroke.revisionId === revisionId &&
        stroke.notePageId === notePageId,
      );
      historyRef.current!.reconcile(scoped, affectedIds, rollback);
      affectedIds.forEach((id) => erasedIdsRef.current.delete(id));
      setHistoryVersion((value) => value + 1);
    },
    prepareFinalSave() {
      if (activeRef.current || activeEraseRef.current) return false;
      updateInputLockedRef.current = true;
      return true;
    },
    cancelFinalSavePreparation() {
      updateInputLockedRef.current = false;
    },
  }), [commitBatch, deleteBatch, documentId, historyVersion, notePageId, revisionId]);

  function handlePointerLeave() {
    if (!activeRef.current && !activeEraseRef.current) setEraserCursor(null);
  }

  return (
    <div className="note-canvas-frame" data-history-version={historyVersion}>
      {eraserCursor && (
        <div
          className="note-eraser-cursor"
          style={{
            left: eraserCursor.x,
            top: eraserCursor.y,
            width: eraserCursor.size,
            height: eraserCursor.size,
          }}
        />
      )}
      <svg
        ref={svgRef}
        className="note-canvas"
        viewBox={`0 0 ${LOGICAL_WIDTH} ${LOGICAL_HEIGHT}`}
        role="img"
        aria-label="固定逻辑画布独立笔记"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={(event) => finishPointer(event, false)}
        onPointerCancel={(event) => finishPointer(event, true)}
        onLostPointerCapture={(event) => {
          if (activeEraseRef.current?.pointerId === event.pointerId) {
            activeEraseRef.current = null;
            setEraserCursor(null);
            return;
          }
          finishPointer(event, true);
        }}
        onPointerLeave={handlePointerLeave}
      >
        <rect width={LOGICAL_WIDTH} height={LOGICAL_HEIGHT} fill="var(--paper)" />
        <CommittedStrokes strokes={strokes} />
        {draft && <StrokeShape stroke={draft} />}
      </svg>
    </div>
  );
});
