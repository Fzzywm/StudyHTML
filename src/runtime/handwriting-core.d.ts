import type { Stroke, StrokePoint } from '../core/types';

export interface RectLike {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface BodyLayout {
  contentRect: RectLike;
  logicalWidth: number;
  anchorId?: string;
  anchorRect?: RectLike;
}

export interface HistoryChange {
  added: Stroke[];
  removed: Stroke[];
}

export interface HistoryRollback {
  commandId: number;
  stack: 'undo' | 'redo' | null;
  historyInstanceId: string;
}

export interface HistoryCommand {
  id: number;
  sequence: number;
  type: 'add' | 'remove';
  stroke?: Stroke;
  strokes?: Stroke[];
}

export class StrokeHistory {
  readonly canUndo: boolean;
  readonly canRedo: boolean;
  readonly lastCommand: HistoryCommand | null;
  readonly instanceId: string;
  list(): Stroke[];
  replaceAll(strokes: Stroke[]): void;
  reconcile(strokes: Stroke[], affectedIds: string[], rollback?: HistoryRollback): void;
  retainCommand(commandId: number): void;
  releaseCommand(commandId: number): void;
  add(stroke: Stroke): void;
  remove(id: string): Stroke | null;
  removeMany(ids: string[]): Stroke[];
  clear(): Stroke[];
  undoChanges(): HistoryChange | null;
  redoChanges(): HistoryChange | null;
  undo(): boolean;
  redo(): boolean;
}

export function pressureOrFallback(pressure: number): number;
export function pointerSamples(event: PointerEvent): PointerEvent[];
export function appendPointerSamples(
  points: StrokePoint[],
  event: PointerEvent,
  capture: (sample: PointerEvent) => StrokePoint,
  epsilon?: number,
): void;
export function captureBodyPoint(clientX: number, clientY: number, layout: BodyLayout, pressure: number): StrokePoint;
export function captureAnchoredBodyPoint(clientX: number, clientY: number, layout: BodyLayout, pressure: number): StrokePoint;
export function mapBodyPoint(point: StrokePoint, layout: BodyLayout): { x: number; y: number };
export function mapAnchoredBodyPoint(point: StrokePoint, layout: BodyLayout): { x: number; y: number };
export function captureNotePoint(
  clientX: number,
  clientY: number,
  displayedRect: RectLike,
  logicalWidth: number,
  logicalHeight: number,
  pressure: number,
): StrokePoint;
export function mapNotePoint(
  point: StrokePoint,
  displayedRect: RectLike,
  logicalWidth: number,
  logicalHeight: number,
): { x: number; y: number };
export function distanceToSegment(
  point: { x: number; y: number },
  start: { x: number; y: number },
  end: { x: number; y: number },
): number;
export function hitsMappedStroke(
  mapped: Array<{ x: number; y: number }>,
  point: { x: number; y: number },
  radius: number,
): boolean;
export function acceptsPointer(
  event: PointerEvent,
  settings: { mode: 'read' | 'write' | 'smart'; touchDraw: boolean },
): boolean;
export function isStraightLineEnabled(
  settings: { penStraightLine?: boolean; highlighterStraightLine?: boolean },
  tool: 'pen' | 'highlighter' | 'eraser',
): boolean;
export function updateStraightLinePoints(
  points: StrokePoint[],
  endPoint: StrokePoint,
  epsilon?: number,
): void;
