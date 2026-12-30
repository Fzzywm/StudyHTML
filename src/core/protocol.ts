import type { Stroke, StrokePoint } from './types';
import type { RoutedPlanMetadata } from './adapters/types';
import { hasValidRoutedBodyAnchor } from './routed-validation';

export const PROTOCOL_VERSION = 1 as const;

export type ProtocolType =
  | 'SET_MODE'
  | 'SET_TOOL'
  | 'SET_COLOR'
  | 'SET_SIZE'
  | 'SET_ERASER_SIZE'
  | 'SET_TOUCH_DRAW'
  | 'SET_STRAIGHT_LINE'
  | 'SET_DIAGNOSTICS'
  | 'LOAD_STROKES'
  | 'SYNC_STROKES'
  | 'STROKE_COMMIT'
  | 'STROKES_COMMIT'
  | 'STROKE_DELETE'
  | 'STROKES_DELETE'
  | 'HISTORY_COMMITTED'
  | 'STROKE_SAVED'
  | 'UNDO'
  | 'REDO'
  | 'CLEAR'
  | 'CANCEL_ACTIVE_INPUT'
  | 'ACTIVE_INPUT_CANCELLED'
  | 'NAVIGATE'
  | 'ROUTER_READY'
  | 'ROUTE_CHANGE_REQUESTED'
  | 'ROUTE_NAVIGATE'
  | 'ROUTE_READY'
  | 'ROUTE_ERROR'
  | 'RESTORE_PROGRESS'
  | 'REQUEST_PROGRESS'
  | 'PREPARE_UPDATE'
  | 'UPDATE_PREPARED'
  | 'CANCEL_UPDATE_PREPARATION'
  | 'CONFIRM_DOCUMENT'
  | 'DOCUMENT_CONFIRMED'
  | 'READY'
  | 'PROGRESS'
  | 'HISTORY_CHANGED'
  | 'DIAGNOSTICS_EVENT'
  | 'ERROR'
  | 'DOCUMENT_UNLOAD';

export interface ProtocolMessage {
  v: typeof PROTOCOL_VERSION;
  sessionId: string;
  type: ProtocolType;
  payload?: unknown;
}

export function isRuntimeHello(
  value: unknown,
  sessionId: string,
  nonce: string,
): value is { v: typeof PROTOCOL_VERSION; type: 'STUDYHTML_HELLO'; sessionId: string; nonce: string } {
  return isRecord(value) &&
    value.v === PROTOCOL_VERSION &&
    value.type === 'STUDYHTML_HELLO' &&
    value.sessionId === sessionId &&
    value.nonce === nonce &&
    nonce.length > 0;
}

export function isRuntimeUnload(
  value: unknown,
  sessionId: string,
  nonce: string,
): value is { v: typeof PROTOCOL_VERSION; type: 'DOCUMENT_UNLOAD'; sessionId: string; nonce: string } {
  return isRecord(value) &&
    value.v === PROTOCOL_VERSION &&
    value.type === 'DOCUMENT_UNLOAD' &&
    value.sessionId === sessionId &&
    value.nonce === nonce &&
    nonce.length > 0 &&
    value.payload === undefined;
}

export function createSession(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID();
  return `session-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function isColor(value: unknown): value is string {
  return typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value);
}

function isRouteId(value: unknown): value is string {
  return typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(value);
}

function isRequestId(value: unknown): value is string {
  return isRouteId(value);
}

function isStrokeIdArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.length <= 5000 && value.every(
    (id) => typeof id === 'string' && id.length > 0,
  );
}

function isHistoryRollback(value: unknown): boolean {
  return (
    isRecord(value) &&
    Number.isInteger(value.commandId) &&
    Number(value.commandId) > 0 &&
    typeof value.historyInstanceId === 'string' &&
    value.historyInstanceId.length > 0 &&
    (value.stack === null || value.stack === 'undo' || value.stack === 'redo')
  );
}

function hasOnlyKeys(value: Record<string, unknown>, allowed: readonly string[]): boolean {
  return Object.keys(value).every((key) => allowed.includes(key));
}

function isNonNegativeFiniteRecord(value: unknown): value is Record<string, number> {
  return isRecord(value) && Object.keys(value).length <= 64 && Object.entries(value).every(([key, item]) =>
    /^[A-Za-z0-9_.:-]{1,80}$/.test(key) && isFiniteNumber(item) && item >= 0,
  );
}

function isDiagnosticTimingRecord(value: unknown): boolean {
  return isRecord(value) && Object.keys(value).length <= 64 && Object.entries(value).every(([key, item]) =>
    /^[A-Za-z0-9_.:-]{1,80}$/.test(key) &&
    isRecord(item) &&
    hasOnlyKeys(item, ['count', 'totalMs', 'maxMs']) &&
    isFiniteNumber(item.count) && item.count >= 0 &&
    isFiniteNumber(item.totalMs) && item.totalMs >= 0 &&
    isFiniteNumber(item.maxMs) && item.maxMs >= 0,
  );
}

function isDiagnosticLayout(value: unknown): boolean {
  if (!isRecord(value)) return false;
  const keys = [
    'viewportWidth',
    'viewportHeight',
    'documentClientHeight',
    'documentClientWidth',
    'documentScrollHeight',
    'documentScrollWidth',
    'bodyWidth',
    'bodyHeight',
    'bodyScrollWidth',
    'bodyScrollHeight',
    'contentWidth',
    'contentHeight',
    'contentScrollWidth',
    'contentScrollHeight',
    'overlayWidth',
    'overlayHeight',
    'overlayScrollWidth',
    'overlayScrollHeight',
    'lastContentOffsetTop',
    'lastContentBottom',
    'lastContentOffsetBottom',
  ] as const;
  return hasOnlyKeys(value, keys) && keys.every((key) => isFiniteNumber(value[key]) && value[key] >= 0);
}

function isDiagnosticNodes(value: unknown): boolean {
  return isRecord(value) &&
    hasOnlyKeys(value, ['body', 'annotation', 'legacyLayers']) &&
    ['body', 'annotation', 'legacyLayers'].every((key) => {
      const item = value[key];
      return isFiniteNumber(item) && item >= 0 && Number.isInteger(item);
    });
}

function isDiagnosticPointers(value: unknown): boolean {
  return isRecord(value) && Object.keys(value).length <= 3 && Object.entries(value).every(([key, item]) =>
    ['pen', 'touch', 'mouse'].includes(key) &&
    isRecord(item) &&
    hasOnlyKeys(item, ['count', 'minPressure', 'maxPressure', 'maxIntervalMs', 'coalescedEvents']) &&
    isFiniteNumber(item.count) && item.count >= 0 &&
    isFiniteNumber(item.minPressure) && item.minPressure >= 0 && item.minPressure <= 1 &&
    isFiniteNumber(item.maxPressure) && item.maxPressure >= 0 && item.maxPressure <= 1 &&
    isFiniteNumber(item.maxIntervalMs) && item.maxIntervalMs >= 0 &&
    isFiniteNumber(item.coalescedEvents) && item.coalescedEvents >= 0,
  );
}

function isReadyOutlineItem(value: unknown, routed: boolean): boolean {
  if (!isRecord(value)) return false;
  if (!routed) {
    return typeof value.id === 'string' &&
      typeof value.text === 'string' &&
      isFiniteNumber(value.level) &&
      value.routeId === undefined &&
      value.targetId === undefined;
  }
  if (
    typeof value.id !== 'string' ||
    !isRouteId(value.id) ||
    typeof value.text !== 'string' ||
    !Number.isInteger(value.level) ||
    Number(value.level) < 1 ||
    Number(value.level) > 6
  ) return false;
  return isRouteId(value.routeId) && (value.targetId === undefined || isRouteId(value.targetId));
}

function isRoutingMetadata(value: unknown): value is RoutedPlanMetadata {
  if (!isRecord(value) || !hasOnlyKeys(value, ['version', 'initialRouteId', 'rootSelector', 'items'])) {
    return false;
  }
  if (
    value.version !== 1 ||
    !isRouteId(value.initialRouteId) ||
    typeof value.rootSelector !== 'string' ||
    value.rootSelector.length === 0 ||
    value.rootSelector.length > 200 ||
    !Array.isArray(value.items) ||
    value.items.length === 0 ||
    value.items.length > 500 ||
    !value.items.every((item) => isReadyOutlineItem(item, true))
  ) return false;
  const ids = new Set<string>();
  const routeIds = new Set<string>();
  for (const item of value.items as Array<Record<string, unknown>>) {
    if (ids.has(String(item.id)) || routeIds.has(String(item.routeId))) return false;
    ids.add(String(item.id));
    routeIds.add(String(item.routeId));
  }
  return routeIds.has(value.initialRouteId);
}

export function isRuntimeDiagnosticsPayload(value: unknown): boolean {
  if (!isRecord(value)) return false;
  const events = [
    'runtime-ready',
    'mathjax-complete',
    'layout-settled',
    'scroll-start',
    'scroll-end',
    'handwriting-start',
    'handwriting-end',
  ];
  return hasOnlyKeys(value, ['at', 'runtimeVersion', 'event', 'counters', 'timings', 'layout', 'nodes', 'pointers']) &&
    isFiniteNumber(value.at) && value.at >= 0 &&
    typeof value.runtimeVersion === 'string' && value.runtimeVersion.length > 0 && value.runtimeVersion.length <= 80 &&
    (value.event === undefined || events.includes(String(value.event))) &&
    (value.counters === undefined || isNonNegativeFiniteRecord(value.counters)) &&
    (value.timings === undefined || isDiagnosticTimingRecord(value.timings)) &&
    (value.layout === undefined || isDiagnosticLayout(value.layout)) &&
    (value.nodes === undefined || isDiagnosticNodes(value.nodes)) &&
    (value.pointers === undefined || isDiagnosticPointers(value.pointers));
}

function isStrokePoint(value: unknown): value is StrokePoint {
  if (!isRecord(value)) return false;
  return (
    isFiniteNumber(value.x) &&
    isFiniteNumber(value.y) &&
    isFiniteNumber(value.pressure) &&
    value.pressure >= 0 &&
    value.pressure <= 1 &&
    (value.anchor === undefined || typeof value.anchor === 'string') &&
    (value.anchorY === undefined || isFiniteNumber(value.anchorY)) &&
    (value.anchorX === undefined || isFiniteNumber(value.anchorX)) &&
    (value.anchorOffsetY === undefined || isFiniteNumber(value.anchorOffsetY))
  );
}

export function isStroke(value: unknown): value is Stroke {
  if (!isRecord(value)) return false;
  return (
    typeof value.id === 'string' &&
    value.id.length > 0 &&
    typeof value.documentId === 'string' &&
    value.documentId.length > 0 &&
    typeof value.revisionId === 'string' &&
    value.revisionId.length > 0 &&
    (value.surface === 'body' || value.surface === 'note') &&
    (value.routeId === undefined || isRouteId(value.routeId)) &&
    (value.surface !== 'note' || value.routeId === undefined) &&
    (value.routeId === undefined || hasValidRoutedBodyAnchor(value)) &&
    (value.tool === 'pen' || value.tool === 'highlighter') &&
    isColor(value.color) &&
    isFiniteNumber(value.size) &&
    value.size > 0 &&
    value.size <= 24 &&
    (value.notePageId === undefined || typeof value.notePageId === 'string') &&
    (value.surface !== 'body' || value.notePageId === undefined) &&
    (value.surface !== 'note' || (typeof value.notePageId === 'string' && value.notePageId.length > 0)) &&
    isFiniteNumber(value.opacity) &&
    value.opacity > 0 &&
    value.opacity <= 1 &&
    (value.surface === 'body'
      ? ['body-fixed-width-v1', 'body-anchor-relative-v2', 'body-region-fixed-v1', 'legacy-anchor-normalized-v1']
      : ['note-fixed-canvas-v1']
    ).includes(String(value.coordinateSpace)) &&
    Array.isArray(value.points) &&
    value.points.length > 0 &&
    value.points.every(isStrokePoint) &&
    typeof value.createdAt === 'string' &&
    typeof value.updatedAt === 'string'
  );
}

function hasValidPayload(type: ProtocolType, payload: unknown): boolean {
  switch (type) {
    case 'SET_MODE':
      return isRecord(payload) && ['read', 'write', 'smart'].includes(String(payload.mode));
    case 'SET_TOOL':
      return isRecord(payload) && ['pen', 'highlighter', 'eraser'].includes(String(payload.tool));
    case 'SET_COLOR':
      return isRecord(payload) && isColor(payload.color);
    case 'SET_SIZE':
      return isRecord(payload) && isFiniteNumber(payload.size) && payload.size > 0 && payload.size <= 24;
    case 'SET_ERASER_SIZE':
      return isRecord(payload) && isFiniteNumber(payload.size) && payload.size >= 8 && payload.size <= 80;
    case 'SET_TOUCH_DRAW':
      return isRecord(payload) && typeof payload.enabled === 'boolean';
    case 'SET_STRAIGHT_LINE':
      return isRecord(payload) &&
        (payload.tool === 'pen' || payload.tool === 'highlighter') &&
        typeof payload.enabled === 'boolean';
    case 'SET_DIAGNOSTICS':
      return isRecord(payload) && typeof payload.enabled === 'boolean';
    case 'LOAD_STROKES':
      return isRecord(payload) && Array.isArray(payload.strokes) && payload.strokes.every(isStroke);
    case 'SYNC_STROKES':
      return (
        isRecord(payload) &&
        Array.isArray(payload.strokes) &&
        payload.strokes.every(isStroke) &&
        isStrokeIdArray(payload.affectedIds) &&
        (payload.historyRollback === undefined || isHistoryRollback(payload.historyRollback))
      );
    case 'STROKE_COMMIT':
      return (
        isRecord(payload) &&
        isStroke(payload.stroke) &&
        (payload.historyRollback === undefined || isHistoryRollback(payload.historyRollback))
      );
    case 'STROKES_COMMIT':
      return (
        isRecord(payload) &&
        Array.isArray(payload.strokes) &&
        payload.strokes.length > 0 &&
        payload.strokes.length <= 5000 &&
        payload.strokes.every(isStroke) &&
        (payload.historyRollback === undefined || isHistoryRollback(payload.historyRollback))
      );
    case 'STROKE_DELETE':
    case 'STROKE_SAVED':
      return isRecord(payload) && typeof payload.id === 'string' &&
        (payload.routeId === undefined || isRouteId(payload.routeId));
    case 'STROKES_DELETE':
      return (
        isRecord(payload) &&
        isStrokeIdArray(payload.ids) &&
        payload.ids.length > 0 &&
        (payload.routeId === undefined || isRouteId(payload.routeId)) &&
        (payload.historyRollback === undefined || isHistoryRollback(payload.historyRollback))
      );
    case 'HISTORY_COMMITTED':
      return (
        isRecord(payload) &&
        Number.isInteger(payload.commandId) &&
        Number(payload.commandId) > 0 &&
        typeof payload.historyInstanceId === 'string' &&
        payload.historyInstanceId.length > 0
      );
    case 'NAVIGATE':
      return isRecord(payload) && typeof payload.id === 'string';
    case 'ROUTER_READY':
      return isRecord(payload) && hasOnlyKeys(payload, ['version']) && payload.version === 1;
    case 'ROUTE_CHANGE_REQUESTED':
      return (
        isRecord(payload) &&
        hasOnlyKeys(payload, ['requestId', 'routeId', 'anchorId', 'targetId']) &&
        isRequestId(payload.requestId) &&
        isRouteId(payload.routeId) &&
        isRouteId(payload.anchorId) &&
        (payload.targetId === undefined || isRouteId(payload.targetId))
      );
    case 'ROUTE_NAVIGATE':
      return (
        isRecord(payload) &&
        hasOnlyKeys(payload, ['requestId', 'epoch', 'routeId', 'anchorId', 'targetId', 'source']) &&
        isRequestId(payload.requestId) &&
        Number.isInteger(payload.epoch) &&
        Number(payload.epoch) > 0 &&
        isRouteId(payload.routeId) &&
        isRouteId(payload.anchorId) &&
        (payload.targetId === undefined || isRouteId(payload.targetId)) &&
        (payload.source === 'parent' || payload.source === 'textbook')
      );
    case 'ROUTE_READY':
      return (
        isRecord(payload) &&
        hasOnlyKeys(payload, ['requestId', 'epoch', 'routeId', 'anchorId']) &&
        isRequestId(payload.requestId) &&
        Number.isInteger(payload.epoch) &&
        Number(payload.epoch) > 0 &&
        isRouteId(payload.routeId) &&
        isRouteId(payload.anchorId)
      );
    case 'ROUTE_ERROR':
      return (
        isRecord(payload) &&
        hasOnlyKeys(payload, ['requestId', 'epoch', 'routeId', 'message']) &&
        typeof payload.message === 'string' &&
        payload.message.length > 0 &&
        payload.message.length <= 500 &&
        (payload.requestId === undefined || isRequestId(payload.requestId)) &&
        (payload.epoch === undefined || (Number.isInteger(payload.epoch) && Number(payload.epoch) > 0)) &&
        (payload.routeId === undefined || isRouteId(payload.routeId))
      );
    case 'RESTORE_PROGRESS':
      return (
        isRecord(payload) &&
        isFiniteNumber(payload.scrollY) &&
        payload.scrollY >= 0 &&
        isFiniteNumber(payload.ratio) &&
        payload.ratio >= 0 &&
        payload.ratio <= 1
      );
    case 'REQUEST_PROGRESS':
    case 'PREPARE_UPDATE':
    case 'CANCEL_UPDATE_PREPARATION':
    case 'CANCEL_ACTIVE_INPUT':
    case 'ACTIVE_INPUT_CANCELLED':
      return payload === undefined;
    case 'UPDATE_PREPARED':
      return isRecord(payload) && typeof payload.activeInput === 'boolean';
    case 'CONFIRM_DOCUMENT':
    case 'DOCUMENT_CONFIRMED':
      return isRecord(payload) && hasOnlyKeys(payload, ['challenge']) &&
        typeof payload.challenge === 'string' && /^[a-z0-9-]{12,64}$/i.test(payload.challenge);
    case 'READY': {
      const routing = isRecord(payload) && isRoutingMetadata(payload.routing) ? payload.routing : null;
      return (
        isRecord(payload) &&
        typeof payload.title === 'string' &&
        Array.isArray(payload.outline) &&
        (payload.adapter === undefined || ['standard', 'generic', 'legacy', 'routed'].includes(String(payload.adapter))) &&
        (payload.adapter !== 'routed' || payload.routing !== undefined) &&
        (payload.routing === undefined || (payload.adapter === 'routed' && routing !== null)) &&
        payload.outline.every((item) => isReadyOutlineItem(item, payload.adapter === 'routed')) &&
        Array.isArray(payload.demos) &&
        payload.demos.every((demo) => typeof demo === 'string') &&
        (payload.runtimeVersion === undefined || typeof payload.runtimeVersion === 'string') &&
        isFiniteNumber(payload.mathCount) &&
        isFiniteNumber(payload.canvasCount) &&
        (payload.routing === undefined || (
          routing !== null &&
          payload.outline.length === routing.items.length &&
          payload.outline.every((item, index) => {
            const routedItem = routing.items[index];
            return isRecord(item) && isRecord(routedItem) &&
              item.id === routedItem.id &&
              item.routeId === routedItem.routeId &&
              item.targetId === routedItem.targetId &&
              item.text === routedItem.text &&
              item.level === routedItem.level;
          })
        ))
      );
    }
    case 'PROGRESS':
      return (
        isRecord(payload) &&
        isFiniteNumber(payload.scrollY) &&
        isFiniteNumber(payload.ratio) &&
        (payload.anchorId === null || typeof payload.anchorId === 'string') &&
        (payload.routeId === undefined || isRouteId(payload.routeId)) &&
        (payload.epoch === undefined || (Number.isInteger(payload.epoch) && Number(payload.epoch) > 0))
      );
    case 'HISTORY_CHANGED':
      return (
        isRecord(payload) &&
        typeof payload.canUndo === 'boolean' &&
        typeof payload.canRedo === 'boolean'
      );
    case 'ERROR':
      return isRecord(payload) && typeof payload.message === 'string';
    case 'DOCUMENT_UNLOAD':
      return payload === undefined;
    case 'DIAGNOSTICS_EVENT':
      return isRuntimeDiagnosticsPayload(payload);
    case 'UNDO':
    case 'REDO':
      return payload === undefined || isRecord(payload);
    case 'CLEAR':
      return (
        isRecord(payload) &&
        hasOnlyKeys(payload, ['persisted', 'strokeIds', 'routeId']) &&
        payload.persisted === true &&
        isStrokeIdArray(payload.strokeIds) &&
        (payload.routeId === undefined || isRouteId(payload.routeId))
      );
    default:
      return false;
  }
}

export function isProtocolMessage(
  value: unknown,
  sessionId: string,
  allowedTypes: readonly ProtocolType[],
): value is ProtocolMessage {
  if (!isRecord(value)) return false;
  if (value.v !== PROTOCOL_VERSION || value.sessionId !== sessionId) return false;
  if (typeof value.type !== 'string' || !allowedTypes.includes(value.type as ProtocolType)) return false;
  return hasValidPayload(value.type as ProtocolType, value.payload);
}
