import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  ArrowLeftRight,
  BookOpen,
  Check,
  ChevronRight,
  GripVertical,
  ListChecks,
  LoaderCircle,
  Maximize2,
  Minimize2,
  NotebookPen,
  PanelLeft,
  PanelRight,
  ShieldCheck,
  Zap,
} from 'lucide-react';
import { buildDocumentCopy } from '../core/document';
import { hasValidRoutedBodyAnchor } from '../core/routed-validation';
import {
  createSession,
  isProtocolMessage,
  isRuntimeHello,
  isRuntimeUnload,
  PROTOCOL_VERSION,
  type ProtocolMessage,
  type ProtocolType,
} from '../core/protocol';
import type {
  AnnotationSurface,
  NotePage,
  OutlineItem,
  ReadingProgress,
  ReaderSettings,
  Stroke,
  StudyDocument,
  DocumentRevision,
} from '../core/types';
import { runtimeSource } from '../runtime/runtime-source';
import type { HistoryRollback } from '../runtime/handwriting-core.js';
import type { RoutedPlanMetadata } from '../core/adapters/types';
import { HandwritingToolbar } from './HandwritingToolbar';
import { NoteCanvas, type NoteCanvasHandle } from './NoteCanvas';
import { ConfirmDialog } from './ConfirmDialog';
import { collectOuterLayout } from '../diagnostics/layout';
import type { DiagnosticsRecorder, RuntimeDiagnosticsPayload } from '../diagnostics/recorder';

interface ReaderPageProps {
  document: StudyDocument;
  documents: StudyDocument[];
  revision: DocumentRevision;
  initialStrokes: Stroke[];
  initialNotePages: NotePage[];
  initialNotePageId?: string;
  initialProgress?: ReadingProgress;
  settings: ReaderSettings;
  error?: string | null;
  onSettingsChange: (patch: Partial<ReaderSettings>) => void;
  onBack: () => void;
  onSwitchDocument: (document: StudyDocument) => void;
  onStrokesCommit: (strokes: Stroke[]) => Promise<void>;
  onStrokesDelete: (
    ids: string[],
    documentId: string,
    revisionId: string,
    surface: AnnotationSurface,
    notePageId?: string,
    routeId?: string,
  ) => Promise<void>;
  onProgress: (progress: ReadingProgress) => Promise<void>;
  onEnsureNotePages: (outline: OutlineItem[]) => Promise<NotePage[]>;
  onNotePageChange: (documentId: string, revisionId: string, notePageId: string) => Promise<void>;
  onOpenReview?: (documentId: string) => void;
  initialNavigationAnchor?: string | null;
  navigationRequest?: { anchorId: string; requestId: number } | null;
  pwaNotice?: ReactNode;
  onUnsavedChange?: (unsaved: boolean) => void;
  diagnostics?: DiagnosticsRecorder;
  diagnosticsRecording?: boolean;
  onOpenDiagnostics?: () => void;
}

export interface ReaderPageHandle {
  prepareFinalSave: () => Promise<void>;
  cancelFinalSavePreparation: () => void;
}

type SaveStatus = 'loading' | 'saving' | 'saved' | 'error';
type HistoryState = { canUndo: boolean; canRedo: boolean };
type PendingClear = {
  documentId: string;
  revisionId: string;
  documentTitle: string;
  surface: AnnotationSurface;
  notePageId?: string;
  notePageTitle?: string;
  strokeIds: string[];
  routeId?: string;
};

type RouteNavigationRequest = {
  requestId: string;
  epoch: number;
  source: 'parent' | 'textbook';
  sourceRouteId?: string;
  sourceEpoch?: number;
  routeId: string;
  anchorId: string;
  targetId?: string;
  progress?: ReadingProgress;
};

const inboundTypes: ProtocolType[] = [
  'READY',
  'ROUTER_READY',
  'ROUTE_CHANGE_REQUESTED',
  'ROUTE_READY',
  'ROUTE_ERROR',
  'PROGRESS',
  'STROKE_COMMIT',
  'STROKES_COMMIT',
  'STROKE_DELETE',
  'STROKES_DELETE',
  'HISTORY_CHANGED',
  'DIAGNOSTICS_EVENT',
  'UPDATE_PREPARED',
  'ACTIVE_INPUT_CANCELLED',
  'DOCUMENT_CONFIRMED',
  'ERROR',
];

function statusLabel(status: SaveStatus): string {
  switch (status) {
    case 'loading':
      return '正在载入…';
    case 'saving':
      return '保存中…';
    case 'saved':
      return '已保存';
    case 'error':
      return '保存失败';
  }
}

function normalizedAnchor(anchorId: string | null): string | null {
  return anchorId?.replace(/^legacy:/, '') || null;
}

function findNotePage(pages: NotePage[], anchorId: string | null): NotePage | undefined {
  const normalized = normalizedAnchor(anchorId);
  if (normalized) {
    const matched = pages.find((page) => page.anchorId === normalized);
    if (matched) return matched;
  }
  return pages.find((page) => page.anchorId === null) || pages[0];
}

function mergeStrokes(current: Stroke[], incoming: Stroke[]): Stroke[] {
  const byId = new Map(current.map((stroke) => [stroke.id, stroke]));
  for (const stroke of incoming) byId.set(stroke.id, stroke);
  return [...byId.values()];
}

function rollbackStrokes(current: Stroke[], persisted: Stroke[], ids: string[]): Stroke[] {
  const affected = new Set(ids);
  return mergeStrokes(
    current.filter((stroke) => !affected.has(stroke.id)),
    persisted.filter((stroke) => affected.has(stroke.id)),
  );
}

function hasDescendant(outline: OutlineItem[], index: number): boolean {
  const level = outline[index].level;
  for (let candidateIndex = index + 1; candidateIndex < outline.length; candidateIndex += 1) {
    const candidateLevel = outline[candidateIndex].level;
    if (candidateLevel <= level) return false;
    if (candidateLevel > level) return true;
  }
  return false;
}

export const ReaderPage = forwardRef<ReaderPageHandle, ReaderPageProps>(function ReaderPage({
  document,
  documents,
  revision,
  initialStrokes,
  initialNotePages,
  initialNotePageId,
  initialProgress,
  settings,
  error,
  onSettingsChange,
  onBack,
  onSwitchDocument,
  onStrokesCommit,
  onStrokesDelete,
  onProgress,
  onEnsureNotePages,
  onNotePageChange,
  onOpenReview = () => undefined,
  initialNavigationAnchor,
  navigationRequest,
  pwaNotice,
  onUnsavedChange,
  diagnostics,
  diagnosticsRecording = false,
  onOpenDiagnostics,
}, ref) {
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const initialSettingsRef = useRef(settings);
  const portRef = useRef<MessagePort | null>(null);
  const runtimeWindowRef = useRef<Window | null>(null);
  const runtimeDiagnosticsEnabledRef = useRef<boolean | null>(null);
  const initialFrameLoadRef = useRef(false);
  const communicationRevokedRef = useRef(false);
  const handshakeClosedRef = useRef(false);
  const handshakeTimerRef = useRef<number | null>(null);
  const documentConfirmationRef = useRef<{ challenge: string; timeout: number } | null>(null);
  const firstInputMarkedRef = useRef(false);
  const noteCanvasRef = useRef<NoteCanvasHandle>(null);
  const pendingWritesRef = useRef(0);
  const pendingWritePromisesRef = useRef(new Set<Promise<boolean>>());
  const writeFailedRef = useRef(false);
  const writeFailuresRef = useRef({ stroke: 0, progress: 0, other: 0 });
  const strokeMutationSequenceRef = useRef(0);
  const latestStrokeMutationRef = useRef(new Map<string, number>());
  const persistedStrokeVersionRef = useRef(new Map<string, number>());
  const bodyStrokesRef = useRef(initialStrokes.filter((stroke) => stroke.surface === 'body'));
  const noteStrokesRef = useRef(initialStrokes.filter((stroke) => stroke.surface === 'note'));
  const persistedBodyStrokesRef = useRef(initialStrokes.filter((stroke) => stroke.surface === 'body'));
  const persistedNoteStrokesRef = useRef(initialStrokes.filter((stroke) => stroke.surface === 'note'));
  const anchorSyncRef = useRef({ initialized: false, anchor: null as string | null });
  const progressTimerRef = useRef<number | null>(null);
  const pendingProgressRef = useRef<ReadingProgress | null>(null);
  const progressRequestRef = useRef<{ resolve: () => void; timeout: number } | null>(null);
  const finalSavePreparationRef = useRef<{
    resolve: (activeInput: boolean) => void;
    reject: (error: Error) => void;
    timeout: number;
  } | null>(null);
  const activeInputCancellationRef = useRef<{
    resolve: () => void;
    reject: (error: Error) => void;
    timeout: number;
  } | null>(null);
  const activeInputCancellationPromiseRef = useRef<Promise<void> | null>(null);
  const routingRef = useRef<RoutedPlanMetadata | null>(null);
  const routeReadyRef = useRef(false);
  const activeRouteIdRef = useRef<string | null>(null);
  const routeEpochRef = useRef(0);
  const routeNavigationGenerationRef = useRef(0);
  const pendingRouteRef = useRef<RouteNavigationRequest | null>(null);
  const routeNavigationTimerRef = useRef<number | null>(null);
  const routerReadyTimerRef = useRef<number | null>(null);
  const initialRouteStartedRef = useRef(false);
  const initialProgressRestoredRef = useRef(false);
  const handledNavigationRequestRef = useRef<number | null>(null);
  const finalSaveInputLockedRef = useRef(false);
  const progressFlushQueueRef = useRef<Promise<void>>(Promise.resolve());
  const resizingRef = useRef(false);
  const [sessionId] = useState(createSession);
  const [nonce] = useState(() => createSession().replace(/[^a-z0-9]/gi, ''));
  const [runtimeListenerReady, setRuntimeListenerReady] = useState(false);
  const [ready, setReady] = useState(false);
  const readyRef = useRef(false);
  const [routing, setRouting] = useState<RoutedPlanMetadata | null>(null);
  const [routeReady, setRouteReady] = useState(false);
  const [activeRouteId, setActiveRouteId] = useState<string | null>(null);
  const [saveStatus, setSaveStatus] = useState<SaveStatus>('loading');
  const [runtimeError, setRuntimeError] = useState<string | null>(null);
  const [outline, setOutline] = useState<OutlineItem[]>([]);
  const [activeAnchor, setActiveAnchor] = useState<string | null>(() => normalizedAnchor(initialProgress?.anchorId || null));
  const activeAnchorRef = useRef(activeAnchor);
  activeAnchorRef.current = activeAnchor;
  const progressRatioRef = useRef(initialProgress?.ratio || 0);
  const progressFillRef = useRef<HTMLSpanElement>(null);
  const progressValueRef = useRef<HTMLElement>(null);
  const [noteStrokes, setNoteStrokes] = useState(() => initialStrokes.filter((stroke) => stroke.surface === 'note'));
  const [notePages, setNotePages] = useState(initialNotePages);
  const [activeNotePageId, setActiveNotePageId] = useState(
    () => {
      const restored = initialNotePages.find((page) => page.id === initialNotePageId);
      return restored?.id || findNotePage(initialNotePages, initialProgress?.anchorId || null)?.id || '';
    },
  );
  const activeNotePageIdRef = useRef(activeNotePageId);
  activeNotePageIdRef.current = activeNotePageId;
  const [bodyHistory, setBodyHistory] = useState<HistoryState>({ canUndo: false, canRedo: false });
  const [noteHistory, setNoteHistory] = useState<HistoryState>({ canUndo: false, canRedo: false });
  const [surface, setSurface] = useState<AnnotationSurface>('body');
  const [wideLayout, setWideLayout] = useState(() => window.matchMedia('(min-width: 1100px)').matches);
  const [tocOpen, setTocOpen] = useState(
    () => window.matchMedia('(min-width: 1100px)').matches && Boolean(initialSettingsRef.current.defaultShowToc),
  );
  const [notesOpen, setNotesOpen] = useState(
    () => window.matchMedia('(min-width: 1100px)').matches && Boolean(initialSettingsRef.current.defaultShowNotes),
  );
  const navStartedAtRef = useRef<number | null>(null);
  const [collapsedTocIds, setCollapsedTocIds] = useState<Set<string>>(() => new Set());
  const [pendingClear, setPendingClear] = useState<PendingClear | null>(null);
  const [clearBusy, setClearBusy] = useState(false);
  const [clearError, setClearError] = useState<string | null>(null);
  const clearBusyRef = useRef(false);

  diagnostics?.count('reader-react-render');

  const unmatchedCount = useMemo(
    () => initialStrokes.filter((stroke) => stroke.unmatched).length,
    [initialStrokes],
  );
  const activeHistory = surface === 'body' ? bodyHistory : noteHistory;
  const mainNotePageId = notePages.find((page) => page.anchorId === null)?.id || `${document.id}:main`;
  const outlineIds = useMemo(() => new Set(outline.map((item) => item.id)), [outline]);
  const notePageIds = useMemo(() => new Set(notePages.map((page) => page.id)), [notePages]);
  const orderedNotePages = useMemo(() => {
    const ordered: NotePage[] = [];
    const seen = new Set<string>();
    const pagesByAnchor = new Map(
      notePages.flatMap((page) => page.anchorId === null ? [] : [[page.anchorId, page] as const]),
    );
    for (const item of outline) {
      const page = pagesByAnchor.get(item.id);
      if (page && !seen.has(page.id)) {
        seen.add(page.id);
        ordered.push(page);
      }
    }
    for (const page of notePages) {
      if (!seen.has(page.id)) {
        seen.add(page.id);
        ordered.push(page);
      }
    }
    return ordered;
  }, [notePages, outline]);
  const currentNoteStrokes = useMemo(() => noteStrokes.filter((stroke) =>
    stroke.notePageId ? stroke.notePageId === activeNotePageId : activeNotePageId === mainNotePageId,
  ), [activeNotePageId, mainNotePageId, noteStrokes]);
  const orphanNotePageCount = useMemo(() => notePages.filter((page) =>
    page.anchorId !== null && !outlineIds.has(page.anchorId),
  ).length, [notePages, outlineIds]);
  const missingNotePageStrokeCount = useMemo(() => noteStrokes.filter((stroke) =>
    Boolean(stroke.notePageId) && !notePageIds.has(stroke.notePageId!),
  ).length, [notePageIds, noteStrokes]);
  const tocEntries = useMemo(() => outline.map((item, index) => ({
    item,
    hasChildren: hasDescendant(outline, index),
  })), [outline]);
  const visibleTocEntries = useMemo(() => {
    let hiddenAboveLevel: number | null = null;
    return tocEntries.filter((entry) => {
      if (hiddenAboveLevel !== null && entry.item.level > hiddenAboveLevel) return false;
      hiddenAboveLevel = null;
      if (entry.hasChildren && collapsedTocIds.has(entry.item.id)) hiddenAboveLevel = entry.item.level;
      return true;
    });
  }, [collapsedTocIds, tocEntries]);
  const bodyStrokeAnchorIds = useMemo(() => [...new Set(
    initialStrokes
      .filter((stroke) => stroke.surface === 'body')
      .flatMap((stroke) => stroke.points.map((point) => point.anchor))
      .filter((anchor): anchor is string => Boolean(anchor)),
  )], [initialStrokes]);

  const srcDoc = useMemo(() => {
    const build = () => buildDocumentCopy(revision.html, {
        interactive: document.trust === 'interactive',
        runtimeSource,
        nonce,
        cacheKey: `${document.id}:${revision.id}:${document.trust}`,
        bootstrap: {
          sessionId,
          nonce,
          documentId: document.id,
          revisionId: revision.id,
          parentOrigin: window.location.origin,
          interactive: document.trust === 'interactive',
          adapter: document.adapter,
          title: document.title,
          bodyStrokeAnchorIds,
          settings: {
            mode: initialSettingsRef.current.mode,
            tool: initialSettingsRef.current.tool,
            color: initialSettingsRef.current.color,
            size: initialSettingsRef.current.size,
            eraserSize: initialSettingsRef.current.eraserSize,
            touchDraw: initialSettingsRef.current.touchDraw,
            penStraightLine: Boolean(initialSettingsRef.current.penStraightLine),
            highlighterStraightLine: Boolean(initialSettingsRef.current.highlighterStraightLine),
          },
        },
      });
    return diagnostics ? diagnostics.measure('document-copy', build) : build();
  }, [bodyStrokeAnchorIds, diagnostics, document.adapter, document.id, document.title, document.trust, nonce, revision.html, revision.id, sessionId]);

  const postToRuntime = useCallback(
    (type: ProtocolType, payload?: unknown) => {
      diagnostics?.count('runtime-message-out');
      portRef.current?.postMessage({ v: PROTOCOL_VERSION, sessionId, type, payload } satisfies ProtocolMessage);
    },
    [diagnostics, sessionId],
  );

  const syncRuntimeDiagnostics = useCallback((enabled: boolean) => {
    if (runtimeDiagnosticsEnabledRef.current === enabled) return;
    runtimeDiagnosticsEnabledRef.current = enabled;
    postToRuntime('SET_DIAGNOSTICS', { enabled });
  }, [postToRuntime]);

  const requestRuntimeProgress = useCallback((required = false) => {
    if (!portRef.current) return Promise.resolve();
    return new Promise<void>((resolve, reject) => {
      progressRequestRef.current?.resolve();
      const timeout = window.setTimeout(() => {
        progressRequestRef.current = null;
        if (required) {
          setRuntimeError('无法确认最新阅读进度，已取消更新。请稍后重试。');
          setSaveStatus('error');
          reject(new Error('无法确认最新阅读进度，已取消更新。请稍后重试。'));
        } else {
          resolve();
        }
      }, 500);
      progressRequestRef.current = {
        timeout,
        resolve: () => {
          window.clearTimeout(timeout);
          progressRequestRef.current = null;
          resolve();
        },
      };
      postToRuntime('REQUEST_PROGRESS');
    });
  }, [postToRuntime]);

  const performWrite = useCallback((
    operation: () => Promise<void>,
    kind: 'stroke' | 'progress' | 'other' = 'stroke',
  ) => {
    const routineProgress = kind === 'progress';
    pendingWritesRef.current += 1;
    if (!routineProgress) {
      onUnsavedChange?.(true);
      setSaveStatus('saving');
    }
    const promise = (async () => {
      let success = false;
      let recovered = false;
      try {
        await (diagnostics
          ? diagnostics.measureAsync(`reader-write:${kind}`, operation)
          : operation());
        success = true;
        recovered = writeFailuresRef.current[kind] > 0;
        if (recovered) writeFailuresRef.current[kind] -= 1;
        if (recovered && Object.values(writeFailuresRef.current).every((count) => count === 0)) {
          writeFailedRef.current = false;
          setRuntimeError(null);
        }
      } catch (error) {
        writeFailuresRef.current[kind] += 1;
        writeFailedRef.current = true;
        setRuntimeError(error instanceof Error ? error.message : '本地保存失败，请检查浏览器存储权限。');
        if (routineProgress) setSaveStatus('error');
      } finally {
        pendingWritesRef.current -= 1;
        if (!routineProgress) {
          if (pendingWritesRef.current === 0) {
            setSaveStatus(writeFailedRef.current ? 'error' : 'saved');
          }
          onUnsavedChange?.(pendingWritesRef.current > 0 || writeFailedRef.current);
        } else if (writeFailedRef.current) {
          setSaveStatus('error');
        } else if (recovered && pendingWritesRef.current === 0) {
          setSaveStatus(writeFailedRef.current ? 'error' : 'saved');
        }
      }
      return success;
    })();
    pendingWritePromisesRef.current.add(promise);
    void promise.finally(() => pendingWritePromisesRef.current.delete(promise));
    return promise;
  }, [diagnostics, onUnsavedChange]);

  const beginStrokeMutation = useCallback((ids: string[]) => {
    const version = ++strokeMutationSequenceRef.current;
    ids.forEach((id) => latestStrokeMutationRef.current.set(id, version));
    return version;
  }, []);

  const currentStrokeIds = useCallback((ids: string[], version: number) => (
    ids.filter((id) => latestStrokeMutationRef.current.get(id) === version)
  ), []);

  const recordPersistedStrokeVersion = useCallback((id: string, version: number) => {
    if (version < (persistedStrokeVersionRef.current.get(id) || 0)) return false;
    persistedStrokeVersionRef.current.set(id, version);
    return true;
  }, []);

  const flushProgress = useCallback((refreshFromRuntime = false) => {
    const run = async () => {
      if (refreshFromRuntime) await requestRuntimeProgress();
      let lastProgress: ReadingProgress | null = null;
      let lastProgressSaved = true;
      while (true) {
        if (progressTimerRef.current) window.clearTimeout(progressTimerRef.current);
        progressTimerRef.current = null;
        const progress = pendingProgressRef.current;
        if (progress) {
          pendingProgressRef.current = null;
          lastProgress = progress;
          lastProgressSaved = await performWrite(() => onProgress(progress), 'progress');
        }
        await Promise.all([...pendingWritePromisesRef.current]);
        if (!pendingProgressRef.current && pendingWritesRef.current === 0) break;
      }
      if (lastProgress && !lastProgressSaved && !pendingProgressRef.current) {
        pendingProgressRef.current = lastProgress;
      }
      return lastProgressSaved && !writeFailedRef.current;
    };
    const queued = progressFlushQueueRef.current.then(run, run);
    progressFlushQueueRef.current = queued.then(() => undefined, () => undefined);
    return queued;
  }, [onProgress, performWrite, requestRuntimeProgress]);

  const rollbackBodyStrokes = useCallback((ids: string[], rollback?: HistoryRollback) => {
    bodyStrokesRef.current = rollbackStrokes(
      bodyStrokesRef.current,
      persistedBodyStrokesRef.current,
      ids,
    );
    postToRuntime('SYNC_STROKES', {
      strokes: bodyStrokesRef.current,
      affectedIds: ids,
      historyRollback: rollback,
    });
  }, [postToRuntime]);

  const commitBodyStrokes = useCallback((incoming: Stroke[], rollback?: HistoryRollback) => {
    const acceptedRouteId = routeReadyRef.current
      ? activeRouteIdRef.current
      : pendingRouteRef.current?.sourceRouteId;
    const valid = incoming.filter((stroke) =>
      stroke.documentId === document.id &&
      stroke.revisionId === revision.id &&
      stroke.surface === 'body' &&
      !stroke.notePageId &&
      (routingRef.current
        ? Boolean(acceptedRouteId) &&
          stroke.routeId === acceptedRouteId &&
          hasValidRoutedBodyAnchor(stroke)
        : stroke.routeId === undefined),
    );
    if (incoming.length && valid.length !== incoming.length) {
      setRuntimeError('正文笔划的路由、版本身份或稳定锚点无效，已拒绝写入。');
    }
    if (!valid.length) return;
    const ids = valid.map((stroke) => stroke.id);
    const mutation = beginStrokeMutation(ids);
    const next = mergeStrokes(bodyStrokesRef.current, valid);
    bodyStrokesRef.current = next;
    void performWrite(() => onStrokesCommit(valid)).then((saved) => {
      if (saved) {
        diagnostics?.count('hw-save-ok', valid.length);
        const persisted = valid.filter((stroke) => recordPersistedStrokeVersion(stroke.id, mutation));
        persistedBodyStrokesRef.current = mergeStrokes(persistedBodyStrokesRef.current, persisted);
        if (rollback) {
          postToRuntime('HISTORY_COMMITTED', {
            commandId: rollback.commandId,
            historyInstanceId: rollback.historyInstanceId,
          });
        }
      } else {
        diagnostics?.count('hw-save-fail', valid.length);
        const failedIds = currentStrokeIds(ids, mutation);
        if (failedIds.length) rollbackBodyStrokes(failedIds, rollback);
        else if (rollback) {
          postToRuntime('HISTORY_COMMITTED', {
            commandId: rollback.commandId,
            historyInstanceId: rollback.historyInstanceId,
          });
        }
      }
    });
  }, [beginStrokeMutation, currentStrokeIds, document.id, onStrokesCommit, performWrite, postToRuntime, recordPersistedStrokeVersion, revision.id, rollbackBodyStrokes]);

  const deleteBodyStrokes = useCallback((ids: string[], rollback?: HistoryRollback, expectedRouteId?: string) => {
    const acceptedRouteId = routeReadyRef.current
      ? activeRouteIdRef.current
      : pendingRouteRef.current?.sourceRouteId;
    const known = new Set(bodyStrokesRef.current
      .filter((stroke) => !routingRef.current || (
        Boolean(acceptedRouteId) &&
        expectedRouteId !== undefined &&
        acceptedRouteId === expectedRouteId &&
        stroke.routeId === expectedRouteId &&
        stroke.routeId === acceptedRouteId
      ))
      .map((stroke) => stroke.id));
    const valid = [...new Set(ids)].filter((id) => known.has(id));
    if (!valid.length) return Promise.resolve(false);
    const mutation = beginStrokeMutation(valid);
    const next = bodyStrokesRef.current.filter((stroke) => !valid.includes(stroke.id));
    bodyStrokesRef.current = next;
    return performWrite(() => routingRef.current
      ? onStrokesDelete(valid, document.id, revision.id, 'body', undefined, expectedRouteId)
      : onStrokesDelete(valid, document.id, revision.id, 'body'),
    ).then((saved) => {
      if (saved) {
        const persistedIds = new Set(valid.filter((id) => recordPersistedStrokeVersion(id, mutation)));
        persistedBodyStrokesRef.current = persistedBodyStrokesRef.current.filter((stroke) => !persistedIds.has(stroke.id));
        if (rollback) {
          postToRuntime('HISTORY_COMMITTED', {
            commandId: rollback.commandId,
            historyInstanceId: rollback.historyInstanceId,
          });
        }
      } else {
        const failedIds = currentStrokeIds(valid, mutation);
        if (failedIds.length) rollbackBodyStrokes(failedIds, rollback);
        else if (rollback) {
          postToRuntime('HISTORY_COMMITTED', {
            commandId: rollback.commandId,
            historyInstanceId: rollback.historyInstanceId,
          });
        }
      }
      return saved;
    });
  }, [beginStrokeMutation, currentStrokeIds, document.id, onStrokesDelete, performWrite, postToRuntime, recordPersistedStrokeVersion, revision.id, rollbackBodyStrokes]);

  const cancelRuntimeActiveInput = useCallback(() => {
    if (!readyRef.current || !portRef.current) {
      return Promise.reject(new Error('正文仍在载入或通信不可用，请稍后重试。'));
    }
    if (activeInputCancellationPromiseRef.current) {
      return activeInputCancellationPromiseRef.current;
    }
    const promise = new Promise<void>((resolve, reject) => {
      const timeout = window.setTimeout(() => {
        activeInputCancellationRef.current = null;
        reject(new Error('正文未确认活动输入已取消，请稍后重试。'));
      }, 3000);
      activeInputCancellationRef.current = { resolve, reject, timeout };
      postToRuntime('CANCEL_ACTIVE_INPUT');
    });
    activeInputCancellationPromiseRef.current = promise;
    const clear = () => {
      if (activeInputCancellationPromiseRef.current === promise) {
        activeInputCancellationPromiseRef.current = null;
      }
    };
    void promise.then(clear, clear);
    return promise;
  }, [postToRuntime]);

  const failRouteNavigation = useCallback((message: string) => {
    routeNavigationGenerationRef.current += 1;
    navStartedAtRef.current = null;
    if (routeNavigationTimerRef.current) window.clearTimeout(routeNavigationTimerRef.current);
    routeNavigationTimerRef.current = null;
    pendingRouteRef.current = null;
    routeReadyRef.current = false;
    activeRouteIdRef.current = null;
    setRouteReady(false);
    setActiveRouteId(null);
    setActiveAnchor(null);
    postToRuntime('SET_MODE', { mode: 'read' });
    setRuntimeError(message);
    setSaveStatus('error');
  }, [postToRuntime]);

  const completeRouteNavigation = useCallback((request: RouteNavigationRequest) => {
    if (pendingRouteRef.current !== request) return;
    if (routeNavigationTimerRef.current) window.clearTimeout(routeNavigationTimerRef.current);
    routeNavigationTimerRef.current = null;
    pendingRouteRef.current = null;
    const item = routingRef.current?.items.find((candidate) => candidate.routeId === request.routeId);
    if (!item) {
      failRouteNavigation('目标动态路由不在教材清单中。');
      return;
    }
    activeRouteIdRef.current = request.routeId;
    routeReadyRef.current = true;
    activeAnchorRef.current = item.id;
    setActiveRouteId(request.routeId);
    setRouteReady(true);
    setActiveAnchor(item.id);
    postToRuntime('LOAD_STROKES', {
      strokes: bodyStrokesRef.current.filter((stroke) =>
        stroke.surface === 'body' && stroke.routeId === request.routeId,
      ),
    });
    const restore = request.progress && !initialProgressRestoredRef.current
      ? request.progress
      : { scrollY: 0, ratio: 0 };
    postToRuntime('RESTORE_PROGRESS', { scrollY: restore.scrollY, ratio: restore.ratio });
    initialProgressRestoredRef.current = true;
    postToRuntime('SET_MODE', { mode: settings.mode });
    if (navStartedAtRef.current !== null) {
      diagnostics?.recordDuration('nav-total', Math.max(0, performance.now() - navStartedAtRef.current));
      navStartedAtRef.current = null;
    }
    setSaveStatus(writeFailedRef.current ? 'error' : pendingWritesRef.current > 0 ? 'saving' : 'saved');
  }, [failRouteNavigation, postToRuntime, settings.mode]);

  const requestRouteNavigation = useCallback(async (
    routeId: string,
    anchorId?: string,
    targetId?: string,
    requestId?: string,
    progress?: ReadingProgress,
    source: 'parent' | 'textbook' = 'parent',
  ) => {
    const metadata = routingRef.current;
    if (!metadata || document.trust !== 'interactive') {
      setRuntimeError('当前文档不允许动态路由导航。');
      return;
    }
    if (!readyRef.current || !portRef.current) {
      setRuntimeError('正文仍在载入或通信不可用，无法切换动态路由。');
      return;
    }
    const item = metadata.items.find((candidate) => candidate.routeId === routeId);
    if (!item) {
      failRouteNavigation('目标动态路由不在教材清单中。');
      return;
    }
    if (anchorId !== undefined && anchorId !== item.id) {
      failRouteNavigation('动态路由的学习单元标识不匹配。');
      return;
    }
    if (item.targetId !== targetId) {
      failRouteNavigation('动态路由的目标锚点不匹配。');
      return;
    }
    const shouldCancelInput = routeReadyRef.current;
    const sourceRouteId = activeRouteIdRef.current || pendingRouteRef.current?.sourceRouteId;
    const sourceEpoch = routeReadyRef.current
      ? routeEpochRef.current
      : pendingRouteRef.current?.sourceEpoch;
    const generation = ++routeNavigationGenerationRef.current;
    const epoch = ++routeEpochRef.current;
    const request: RouteNavigationRequest = {
      requestId: requestId || `parent-${epoch}`,
      epoch,
      source,
      sourceRouteId,
      sourceEpoch,
      routeId,
      anchorId: item.id,
      ...(item.targetId === undefined ? {} : { targetId: item.targetId }),
      ...(progress ? { progress } : {}),
    };
    if (routeNavigationTimerRef.current) window.clearTimeout(routeNavigationTimerRef.current);
    routeNavigationTimerRef.current = null;
    pendingRouteRef.current = request;
    routeReadyRef.current = false;
    setRouteReady(false);
    setRuntimeError(null);
    postToRuntime('SET_MODE', { mode: 'read' });
    try {
      if (shouldCancelInput) await cancelRuntimeActiveInput();
      if (generation !== routeNavigationGenerationRef.current) return;
      const flushed = await flushProgress(false);
      if (!flushed) throw new Error('旧路由保存尚未完成，已取消路由切换。');
      if (generation !== routeNavigationGenerationRef.current) return;
      postToRuntime('ROUTE_NAVIGATE', {
        requestId: request.requestId,
        epoch: request.epoch,
        source: request.source,
        routeId: request.routeId,
        anchorId: request.anchorId,
        ...(request.targetId === undefined ? {} : { targetId: request.targetId }),
      });
      routeNavigationTimerRef.current = window.setTimeout(() => {
        if (pendingRouteRef.current === request) {
          failRouteNavigation('路由未在超时时间内就绪，正文书写保持关闭。');
        }
      }, 10000);
    } catch (error) {
      if (generation === routeNavigationGenerationRef.current) {
        failRouteNavigation(error instanceof Error ? error.message : '动态路由切换失败。');
      }
    }
  }, [cancelRuntimeActiveInput, document.trust, failRouteNavigation, flushProgress, postToRuntime]);

  const handleRuntimeMessage = useCallback(
    (value: unknown) => {
      if (!isProtocolMessage(value, sessionId, inboundTypes)) return;
      diagnostics?.count('runtime-message-in');
      const payload = (value.payload || {}) as Record<string, unknown>;
      switch (value.type) {
        case 'READY': {
          const advertisedAdapter = payload.adapter ?? document.adapter;
          if (advertisedAdapter !== document.adapter) {
            setRuntimeError('教材运行环境报告的适配器与导入记录不一致，已拒绝加载批注。');
            setSaveStatus('error');
            break;
          }
          const nextRouting = advertisedAdapter === 'routed'
            ? payload.routing as RoutedPlanMetadata
            : null;
          if (advertisedAdapter === 'routed' && !nextRouting) {
            setRuntimeError('动态路由教材缺少有效路由清单，已拒绝加载批注。');
            setSaveStatus('error');
            break;
          }
          routingRef.current = nextRouting;
          setRouting(nextRouting);
          readyRef.current = true;
          diagnostics?.mark('reader-ready');
          const nextOutline = (payload.outline as OutlineItem[]) || [];
          setOutline(nextOutline);
          if (nextRouting) {
            activeAnchorRef.current = null;
            setActiveAnchor(null);
            if (document.trust === 'interactive') {
              if (routerReadyTimerRef.current) window.clearTimeout(routerReadyTimerRef.current);
              routerReadyTimerRef.current = window.setTimeout(() => {
                routerReadyTimerRef.current = null;
                if (!initialRouteStartedRef.current) {
                  failRouteNavigation('教材未在超时时间内注册动态路由器，正文书写保持关闭。');
                }
              }, 10000);
            }
          } else {
            setActiveAnchor(normalizedAnchor(initialProgress?.anchorId || nextOutline[0]?.id || null));
          }
          void onEnsureNotePages(nextOutline).then(setNotePages).catch((error: unknown) => {
            setRuntimeError(error instanceof Error ? error.message : '无法创建分页笔记。');
          });
          setReady(true);
          setSaveStatus(writeFailedRef.current ? 'error' : pendingWritesRef.current > 0 ? 'saving' : 'saved');
          postToRuntime('SET_MODE', { mode: nextRouting ? 'read' : settings.mode });
          postToRuntime('SET_TOOL', { tool: settings.tool });
          postToRuntime('SET_COLOR', { color: settings.color });
          postToRuntime('SET_SIZE', { size: settings.size });
          postToRuntime('SET_ERASER_SIZE', { size: settings.eraserSize });
          postToRuntime('SET_TOUCH_DRAW', { enabled: settings.touchDraw });
          postToRuntime('SET_STRAIGHT_LINE', { tool: 'pen', enabled: Boolean(settings.penStraightLine) });
          postToRuntime('SET_STRAIGHT_LINE', { tool: 'highlighter', enabled: Boolean(settings.highlighterStraightLine) });
          if (!nextRouting) {
            postToRuntime('LOAD_STROKES', { strokes: bodyStrokesRef.current });
            if (initialProgress) {
              postToRuntime('RESTORE_PROGRESS', {
                scrollY: initialProgress.scrollY,
                ratio: initialProgress.ratio,
              });
            }
            if (initialNavigationAnchor && initialNavigationAnchor !== 'document') {
              postToRuntime('NAVIGATE', { id: initialNavigationAnchor });
              setActiveAnchor(initialNavigationAnchor);
            }
          }
          break;
        }
        case 'ROUTER_READY': {
          const metadata = routingRef.current;
          if (!metadata || document.trust !== 'interactive' || initialRouteStartedRef.current) break;
          if (routerReadyTimerRef.current) window.clearTimeout(routerReadyTimerRef.current);
          routerReadyTimerRef.current = null;
          initialRouteStartedRef.current = true;
          const navigationItem = initialNavigationAnchor && initialNavigationAnchor !== 'document'
            ? metadata.items.find((item) => item.id === initialNavigationAnchor || item.routeId === initialNavigationAnchor)
            : undefined;
          const progressItem = initialProgress?.routeId
            ? metadata.items.find((item) => item.routeId === initialProgress.routeId)
            : undefined;
          const item = navigationItem || progressItem || metadata.items.find((candidate) =>
            candidate.routeId === metadata.initialRouteId,
          );
          if (!item?.routeId) {
            failRouteNavigation('动态路由清单缺少可用的初始路由。');
            break;
          }
          void requestRouteNavigation(
            item.routeId,
            item.id,
            item.targetId,
            `initial-${routeEpochRef.current + 1}`,
            progressItem && item.routeId === progressItem.routeId ? initialProgress : undefined,
          );
          break;
        }
        case 'ROUTE_CHANGE_REQUESTED': {
          if (!routingRef.current || document.trust !== 'interactive') break;
          void requestRouteNavigation(
            String(payload.routeId),
            payload.anchorId === undefined ? undefined : String(payload.anchorId),
            payload.targetId === undefined ? undefined : String(payload.targetId),
            String(payload.requestId),
            undefined,
            'textbook',
          );
          break;
        }
        case 'ROUTE_READY': {
          const request = pendingRouteRef.current;
          if (
            !request ||
            request.requestId !== payload.requestId ||
            request.epoch !== payload.epoch ||
            request.routeId !== payload.routeId ||
            request.anchorId !== payload.anchorId
          ) break;
          completeRouteNavigation(request);
          break;
        }
        case 'ROUTE_ERROR': {
          const request = pendingRouteRef.current;
          if (payload.requestId !== undefined) {
            if (
              !request ||
              request.requestId !== payload.requestId ||
              request.epoch !== payload.epoch
            ) break;
          }
          failRouteNavigation(String(payload.message || '动态路由导航失败。'));
          break;
        }
        case 'PROGRESS': {
          if (finalSaveInputLockedRef.current) break;
          let progressRouteId: string | null = activeRouteIdRef.current || null;
          if (routingRef.current) {
            const pendingSource = pendingRouteRef.current;
            const acceptingSourceProgress = !routeReadyRef.current &&
              pendingSource?.sourceRouteId !== undefined &&
              pendingSource.sourceEpoch !== undefined &&
              payload.routeId === pendingSource.sourceRouteId &&
              payload.epoch === pendingSource.sourceEpoch;
            const expectedRouteId = acceptingSourceProgress
              ? pendingSource.sourceRouteId
              : activeRouteIdRef.current;
            const expectedEpoch = acceptingSourceProgress
              ? pendingSource.sourceEpoch
              : routeEpochRef.current;
            progressRouteId = expectedRouteId || null;
            const item = routingRef.current.items.find((candidate) =>
              candidate.routeId === expectedRouteId,
            );
            if (
              (!routeReadyRef.current && !acceptingSourceProgress) ||
              payload.routeId !== expectedRouteId ||
              payload.epoch !== expectedEpoch ||
              !item ||
              payload.anchorId !== item.id
            ) break;
          }
          const anchorId = typeof payload.anchorId === 'string' ? payload.anchorId : null;
          const scrollY = Number(payload.scrollY) || 0;
          const ratio = Number(payload.ratio) || 0;
          progressRatioRef.current = ratio;
          if (progressFillRef.current) progressFillRef.current.style.width = `${ratio * 100}%`;
          if (progressValueRef.current) progressValueRef.current.textContent = `${Math.round(ratio * 100)}%`;
          if (activeAnchorRef.current !== anchorId) {
            activeAnchorRef.current = anchorId;
            setActiveAnchor(anchorId);
          }
          pendingProgressRef.current = {
            id: document.id,
            documentId: document.id,
            revisionId: revision.id,
            anchorId,
            ...(routingRef.current && progressRouteId
              ? { routeId: progressRouteId }
              : {}),
            scrollY,
            ratio,
            offset: 0,
            updatedAt: new Date().toISOString(),
          };
          progressRequestRef.current?.resolve();
          if (progressTimerRef.current) window.clearTimeout(progressTimerRef.current);
          progressTimerRef.current = window.setTimeout(flushProgress, 500);
          break;
        }
        case 'STROKE_COMMIT': {
          const stroke = payload.stroke as Stroke;
          commitBodyStrokes([stroke], payload.historyRollback as HistoryRollback | undefined);
          break;
        }
        case 'STROKES_COMMIT': {
          commitBodyStrokes(payload.strokes as Stroke[], payload.historyRollback as HistoryRollback | undefined);
          break;
        }
        case 'STROKE_DELETE': {
          const id = String(payload.id);
          if (routingRef.current && payload.routeId !== activeRouteIdRef.current) break;
          deleteBodyStrokes(
            [id],
            payload.historyRollback as HistoryRollback | undefined,
            payload.routeId === undefined ? undefined : String(payload.routeId),
          );
          break;
        }
        case 'STROKES_DELETE': {
          if (routingRef.current && payload.routeId !== activeRouteIdRef.current) break;
          deleteBodyStrokes(
            payload.ids as string[],
            payload.historyRollback as HistoryRollback | undefined,
            payload.routeId === undefined ? undefined : String(payload.routeId),
          );
          break;
        }
        case 'HISTORY_CHANGED':
          setBodyHistory({
            canUndo: Boolean(payload.canUndo),
            canRedo: Boolean(payload.canRedo),
          });
          break;
        case 'ERROR':
          setRuntimeError(String(payload.message || '文档运行环境发生错误。'));
          setSaveStatus('error');
          break;
        case 'DIAGNOSTICS_EVENT':
          diagnostics?.ingestRuntime(payload as unknown as RuntimeDiagnosticsPayload);
          break;
        case 'UPDATE_PREPARED': {
          const preparation = finalSavePreparationRef.current;
          if (!preparation) break;
          window.clearTimeout(preparation.timeout);
          finalSavePreparationRef.current = null;
          preparation.resolve(Boolean(payload.activeInput));
          break;
        }
        case 'ACTIVE_INPUT_CANCELLED': {
          const cancellation = activeInputCancellationRef.current;
          if (!cancellation) break;
          window.clearTimeout(cancellation.timeout);
          activeInputCancellationRef.current = null;
          cancellation.resolve();
          break;
        }
        case 'DOCUMENT_CONFIRMED': {
          const confirmation = documentConfirmationRef.current;
          if (!confirmation || payload.challenge !== confirmation.challenge) break;
          window.clearTimeout(confirmation.timeout);
          documentConfirmationRef.current = null;
          break;
        }
      }
    },
    [commitBodyStrokes, completeRouteNavigation, deleteBodyStrokes, diagnostics, document.id, document.trust, failRouteNavigation, flushProgress, initialNavigationAnchor, initialProgress, onEnsureNotePages, performWrite, postToRuntime, requestRouteNavigation, revision.id, sessionId, settings.color, settings.eraserSize, settings.highlighterStraightLine, settings.mode, settings.penStraightLine, settings.size, settings.touchDraw, settings.tool],
  );

  const handleRuntimeHello = useCallback((event: MessageEvent) => {
    const frameWindow = runtimeWindowRef.current || iframeRef.current?.contentWindow;
    if (!frameWindow || event.source !== frameWindow || event.origin !== 'null') return;
    if (handshakeClosedRef.current || communicationRevokedRef.current || portRef.current) return;
    if (!isRuntimeHello(event.data, sessionId, nonce)) return;
    runtimeWindowRef.current = frameWindow;
    if (handshakeTimerRef.current) window.clearTimeout(handshakeTimerRef.current);
    handshakeTimerRef.current = null;
    if (documentConfirmationRef.current) window.clearTimeout(documentConfirmationRef.current.timeout);
    documentConfirmationRef.current = null;
    const channel = new MessageChannel();
    portRef.current = channel.port1;
    channel.port1.onmessage = (messageEvent) => handleRuntimeMessage(messageEvent.data);
    frameWindow.postMessage(
      { type: 'STUDYHTML_INIT', sessionId, nonce },
      '*',
      [channel.port2],
    );
    syncRuntimeDiagnostics(diagnosticsRecording);
  }, [diagnosticsRecording, handleRuntimeMessage, nonce, sessionId, syncRuntimeDiagnostics]);

  const revokeRuntimeCommunication = useCallback(() => {
    if (communicationRevokedRef.current) return;
    communicationRevokedRef.current = true;
    handshakeClosedRef.current = true;
    routeNavigationGenerationRef.current += 1;
    if (routeNavigationTimerRef.current) window.clearTimeout(routeNavigationTimerRef.current);
    routeNavigationTimerRef.current = null;
    if (routerReadyTimerRef.current) window.clearTimeout(routerReadyTimerRef.current);
    routerReadyTimerRef.current = null;
    pendingRouteRef.current = null;
    routeReadyRef.current = false;
    activeRouteIdRef.current = null;
    setRouteReady(false);
    setActiveRouteId(null);
    if (handshakeTimerRef.current) window.clearTimeout(handshakeTimerRef.current);
    handshakeTimerRef.current = null;
    if (finalSavePreparationRef.current) {
      window.clearTimeout(finalSavePreparationRef.current.timeout);
      finalSavePreparationRef.current.reject(new Error('文档通信已撤销，无法完成最终保存准备。'));
      finalSavePreparationRef.current = null;
    }
    if (activeInputCancellationRef.current) {
      window.clearTimeout(activeInputCancellationRef.current.timeout);
      activeInputCancellationRef.current.reject(new Error('文档通信已撤销，无法确认活动输入已取消。'));
      activeInputCancellationRef.current = null;
    }
    activeInputCancellationPromiseRef.current = null;
    if (portRef.current) portRef.current.onmessage = null;
    portRef.current?.close();
    portRef.current = null;
    runtimeDiagnosticsEnabledRef.current = null;
    readyRef.current = false;
    setReady(false);
    setRuntimeError('文档发生了非预期导航，已撤销通信权限。请返回资料库后重新打开。');
    setSaveStatus('error');
  }, []);

  const handleRuntimeLifecycle = useCallback((event: MessageEvent) => {
    const frameWindow = runtimeWindowRef.current;
    if (event.origin !== 'null') return;
    if (!isRuntimeUnload(event.data, sessionId, nonce)) return;
    if (event.source !== null && event.source !== frameWindow) return;
    if (!portRef.current && !initialFrameLoadRef.current) return;
    revokeRuntimeCommunication();
  }, [nonce, revokeRuntimeCommunication, sessionId]);

  useLayoutEffect(() => {
    window.addEventListener('message', handleRuntimeHello);
    window.addEventListener('message', handleRuntimeLifecycle);
    setRuntimeListenerReady(true);
    return () => {
      window.removeEventListener('message', handleRuntimeHello);
      window.removeEventListener('message', handleRuntimeLifecycle);
    };
  }, [handleRuntimeHello, handleRuntimeLifecycle]);

  useEffect(() => {
    if (!ready) return;
    syncRuntimeDiagnostics(diagnosticsRecording);
  }, [diagnosticsRecording, ready, syncRuntimeDiagnostics]);

  useEffect(() => {
    if (!ready || !diagnosticsRecording) return;
    let secondFrame = 0;
    const firstFrame = requestAnimationFrame(() => {
      secondFrame = requestAnimationFrame(() => diagnostics?.mark('reader-first-frame'));
    });
    return () => {
      cancelAnimationFrame(firstFrame);
      cancelAnimationFrame(secondFrame);
    };
  }, [diagnostics, diagnosticsRecording, ready]);

  useEffect(() => {
    if (!diagnosticsRecording || !diagnostics) return;
    const capture = () => {
      const layout = collectOuterLayout();
      if (layout) diagnostics.captureOuterLayout(layout);
    };
    capture();
    const interval = window.setInterval(capture, 1000);
    window.addEventListener('resize', capture);
    window.addEventListener('orientationchange', capture);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener('resize', capture);
      window.removeEventListener('orientationchange', capture);
    };
  }, [diagnostics, diagnosticsRecording, notesOpen, settings.layout, tocOpen]);

  useEffect(() => {
    const media = window.matchMedia('(min-width: 1100px)');
    const updateLayout = () => {
      setWideLayout(media.matches);
      if (!media.matches) {
        setTocOpen(false);
        setNotesOpen(false);
      }
    };
    media.addEventListener('change', updateLayout);
    return () => media.removeEventListener('change', updateLayout);
  }, []);

  useEffect(() => {
    if (!ready) return;
    const routedWritingBlocked = Boolean(
      routingRef.current && (document.trust !== 'interactive' || !routeReadyRef.current),
    );
    postToRuntime('SET_MODE', { mode: routedWritingBlocked ? 'read' : settings.mode });
    postToRuntime('SET_TOOL', { tool: settings.tool });
    postToRuntime('SET_COLOR', { color: settings.color });
    postToRuntime('SET_SIZE', { size: settings.size });
    postToRuntime('SET_ERASER_SIZE', { size: settings.eraserSize });
    postToRuntime('SET_TOUCH_DRAW', { enabled: settings.touchDraw });
    postToRuntime('SET_STRAIGHT_LINE', { tool: 'pen', enabled: Boolean(settings.penStraightLine) });
    postToRuntime('SET_STRAIGHT_LINE', { tool: 'highlighter', enabled: Boolean(settings.highlighterStraightLine) });
  }, [document.trust, postToRuntime, ready, routeReady, settings.color, settings.eraserSize, settings.highlighterStraightLine, settings.mode, settings.penStraightLine, settings.size, settings.touchDraw, settings.tool]);

  useEffect(() => {
    if (!ready || !navigationRequest || navigationRequest.anchorId === 'document') return;
    if (handledNavigationRequestRef.current === navigationRequest.requestId) return;
    if (routingRef.current) {
      if (document.trust !== 'interactive' || !routeReadyRef.current) return;
      const item = routingRef.current.items.find((candidate) =>
        candidate.id === navigationRequest.anchorId || candidate.routeId === navigationRequest.anchorId,
      );
      if (!item?.routeId) {
        setRuntimeError('请求的目录锚点不属于当前动态路由教材。');
        return;
      }
      handledNavigationRequestRef.current = navigationRequest.requestId;
      void requestRouteNavigation(item.routeId, item.id, item.targetId);
      return;
    }
    handledNavigationRequestRef.current = navigationRequest.requestId;
    postToRuntime('NAVIGATE', { id: navigationRequest.anchorId });
    setActiveAnchor(navigationRequest.anchorId);
  }, [document.trust, navigationRequest, postToRuntime, ready, requestRouteNavigation, routeReady]);

  useEffect(() => {
    if (!outline.length) return;
    if (!anchorSyncRef.current.initialized) {
      if (initialNotePageId && notePages.some((page) => page.id === initialNotePageId)) {
        anchorSyncRef.current = { initialized: true, anchor: activeAnchor };
        return;
      }
      const initialPage = findNotePage(notePages, activeAnchor);
      if (!initialPage) return;
      anchorSyncRef.current = { initialized: true, anchor: activeAnchor };
      setActiveNotePageId(initialPage.id);
      return;
    }
    if (anchorSyncRef.current.anchor === activeAnchor) return;
    anchorSyncRef.current.anchor = activeAnchor;
    const page = findNotePage(notePages, activeAnchor);
    if (page) setActiveNotePageId(page.id);
    setNoteHistory({ canUndo: false, canRedo: false });
  }, [activeAnchor, initialNotePageId, notePages, outline.length]);

  useEffect(() => {
    if (activeNotePageId && notePages.some((page) => page.id === activeNotePageId)) return;
    const page = findNotePage(notePages, activeAnchor);
    if (page) setActiveNotePageId(page.id);
  }, [activeAnchor, activeNotePageId, notePages]);

  useEffect(
    () => () => {
      if (handshakeTimerRef.current) window.clearTimeout(handshakeTimerRef.current);
      if (documentConfirmationRef.current) window.clearTimeout(documentConfirmationRef.current.timeout);
      if (routeNavigationTimerRef.current) window.clearTimeout(routeNavigationTimerRef.current);
      routeNavigationTimerRef.current = null;
      if (routerReadyTimerRef.current) window.clearTimeout(routerReadyTimerRef.current);
      routerReadyTimerRef.current = null;
      routeNavigationGenerationRef.current += 1;
      pendingRouteRef.current = null;
      if (activeInputCancellationRef.current) {
        window.clearTimeout(activeInputCancellationRef.current.timeout);
        activeInputCancellationRef.current.reject(new Error('阅读器已关闭，无法确认活动输入已取消。'));
        activeInputCancellationRef.current = null;
      }
      activeInputCancellationPromiseRef.current = null;
      portRef.current?.close();
      portRef.current = null;
      void flushProgress();
    },
    [flushProgress],
  );

  const cancelFinalSavePreparation = useCallback(() => {
    finalSaveInputLockedRef.current = false;
    const preparation = finalSavePreparationRef.current;
    if (preparation) {
      window.clearTimeout(preparation.timeout);
      finalSavePreparationRef.current = null;
      preparation.reject(new Error('最终保存准备已取消。'));
    }
    noteCanvasRef.current?.cancelFinalSavePreparation();
    postToRuntime('CANCEL_UPDATE_PREPARATION');
  }, [postToRuntime]);

  const prepareFinalSave = useCallback(async () => {
    if (finalSavePreparationRef.current) throw new Error('最终保存准备已在进行，请稍候。');
    if (noteCanvasRef.current && !noteCanvasRef.current.prepareFinalSave()) {
      throw new Error('请先完成当前笔记笔划，再进行最终保存。');
    }
    if (!readyRef.current || !portRef.current) {
      noteCanvasRef.current?.cancelFinalSavePreparation();
      throw new Error('文档仍在载入或通信不可用，请稍后再保存。');
    }
    try {
      const activeInput = await new Promise<boolean>((resolve, reject) => {
        const timeout = window.setTimeout(() => {
          finalSavePreparationRef.current = null;
          reject(new Error('文档未确认最终保存准备状态，已取消保存。请稍后重试。'));
        }, 3000);
        finalSavePreparationRef.current = { resolve, reject, timeout };
        postToRuntime('PREPARE_UPDATE');
      });
      if (activeInput) throw new Error('请先完成正文笔划，再进行最终保存。');
      const flushed = await flushProgress(false);
      if (!flushed) throw new Error('最终保存失败，已取消保存。请解决保存错误后重试。');
      finalSaveInputLockedRef.current = true;
    } catch (error) {
      finalSaveInputLockedRef.current = false;
      noteCanvasRef.current?.cancelFinalSavePreparation();
      postToRuntime('CANCEL_UPDATE_PREPARATION');
      throw error;
    }
  }, [flushProgress, postToRuntime]);

  useImperativeHandle(ref, () => ({
    prepareFinalSave,
    cancelFinalSavePreparation,
  }), [cancelFinalSavePreparation, prepareFinalSave]);

  useEffect(() => {
    const flush = () => void flushProgress(true);
    const handleVisibility = () => {
      if (window.document.visibilityState === 'hidden') flush();
    };
    window.addEventListener('pagehide', flush);
    window.document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      window.removeEventListener('pagehide', flush);
      window.document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [flushProgress]);

  function handleFrameLoad() {
    diagnostics?.mark('iframe-load');
    if (communicationRevokedRef.current) return;
    if (initialFrameLoadRef.current) {
      if (!portRef.current || documentConfirmationRef.current) {
        revokeRuntimeCommunication();
        return;
      }
      const challenge = createSession();
      const timeout = window.setTimeout(revokeRuntimeCommunication, 750);
      documentConfirmationRef.current = { challenge, timeout };
      postToRuntime('CONFIRM_DOCUMENT', { challenge });
      return;
    }
    initialFrameLoadRef.current = true;
    runtimeWindowRef.current = iframeRef.current?.contentWindow || null;
    if (portRef.current) return;
    handshakeTimerRef.current = window.setTimeout(() => {
      handshakeTimerRef.current = null;
      handshakeClosedRef.current = true;
      setRuntimeError('文档通信握手失败，已拒绝建立读写通道。请返回资料库后重新打开。');
      setSaveStatus('error');
    }, 3000);
  }

  function markFirstReaderInput() {
    if (firstInputMarkedRef.current || !diagnostics?.isRecording()) return;
    firstInputMarkedRef.current = true;
    diagnostics.mark('reader-first-input');
  }

  async function handleNoteCommitBatch(incoming: Stroke[], rollback?: HistoryRollback) {
    const valid = incoming.every((stroke) =>
      stroke.documentId === document.id &&
      stroke.revisionId === revision.id &&
      stroke.surface === 'note' &&
      stroke.notePageId === activeNotePageId,
    );
    if (!incoming.length) return;
    if (!valid || !activeNotePageId) {
      setRuntimeError('笔记笔划与当前文档或笔记页不匹配，已拒绝写入。');
      return;
    }
    const ids = incoming.map((stroke) => stroke.id);
    const mutation = beginStrokeMutation(ids);
    const next = mergeStrokes(noteStrokesRef.current, incoming);
    noteStrokesRef.current = next;
    setNoteStrokes(next);
    const saved = await performWrite(() => onStrokesCommit(incoming));
    if (saved) {
      const persisted = incoming.filter((stroke) => recordPersistedStrokeVersion(stroke.id, mutation));
      persistedNoteStrokesRef.current = mergeStrokes(persistedNoteStrokesRef.current, persisted);
    } else {
      const affectedIds = currentStrokeIds(ids, mutation);
      if (!affectedIds.length) return;
      noteStrokesRef.current = rollbackStrokes(
        noteStrokesRef.current,
        persistedNoteStrokesRef.current,
        affectedIds,
      );
      setNoteStrokes(noteStrokesRef.current);
      if (activeNotePageIdRef.current === activeNotePageId) {
        noteCanvasRef.current?.reconcile(noteStrokesRef.current, affectedIds, rollback);
      }
    }
  }

  function handleNoteCommit(stroke: Stroke, rollback?: HistoryRollback): Promise<void> {
    return handleNoteCommitBatch([stroke], rollback);
  }

  async function handleNoteDeleteBatch(ids: string[], rollback?: HistoryRollback) {
    const pageStrokeIds = new Set(
      noteStrokesRef.current
        .filter((stroke) => stroke.notePageId === activeNotePageId)
        .map((stroke) => stroke.id),
    );
    const valid = [...new Set(ids)].filter((id) => pageStrokeIds.has(id));
    if (!valid.length) return;
    const mutation = beginStrokeMutation(valid);
    const next = noteStrokesRef.current.filter((stroke) => !valid.includes(stroke.id));
    noteStrokesRef.current = next;
    setNoteStrokes(next);
    const saved = await performWrite(() =>
      onStrokesDelete(valid, document.id, revision.id, 'note', activeNotePageId),
    );
    if (saved) {
      const persistedIds = new Set(valid.filter((id) => recordPersistedStrokeVersion(id, mutation)));
      persistedNoteStrokesRef.current = persistedNoteStrokesRef.current.filter((stroke) => !persistedIds.has(stroke.id));
    } else {
      const affectedIds = currentStrokeIds(valid, mutation);
      if (!affectedIds.length) return;
      noteStrokesRef.current = rollbackStrokes(
        noteStrokesRef.current,
        persistedNoteStrokesRef.current,
        affectedIds,
      );
      setNoteStrokes(noteStrokesRef.current);
      if (activeNotePageIdRef.current === activeNotePageId) {
        noteCanvasRef.current?.reconcile(noteStrokesRef.current, affectedIds, rollback);
      }
    }
  }

  function handleNoteDelete(id: string, rollback?: HistoryRollback): Promise<void> {
    return handleNoteDeleteBatch([id], rollback);
  }

  const handleSurfaceChange = useCallback((next: AnnotationSurface) => {
    setSurface(next);
    if (next === 'note') setNotesOpen(true);
  }, []);

  const handleUndo = useCallback(() => {
    if (surface === 'body') {
      if (routingRef.current && !routeReadyRef.current) return;
      postToRuntime('UNDO');
    }
    else noteCanvasRef.current?.undo();
  }, [postToRuntime, surface]);

  const handleRedo = useCallback(() => {
    if (surface === 'body') {
      if (routingRef.current && !routeReadyRef.current) return;
      postToRuntime('REDO');
    }
    else noteCanvasRef.current?.redo();
  }, [postToRuntime, surface]);

  function currentSurfaceStrokeIds(target: PendingClear): string[] {
    if (target.surface === 'body') {
      return bodyStrokesRef.current
        .filter((stroke) => !routingRef.current || stroke.routeId === target.routeId)
        .map((stroke) => stroke.id);
    }
    return noteStrokesRef.current
      .filter((stroke) => stroke.notePageId === target.notePageId)
      .map((stroke) => stroke.id);
  }

  function requestClear() {
    if (pendingClear || clearBusyRef.current) return;
    if (routingRef.current && surface === 'body' && (
      document.trust !== 'interactive' || !routeReadyRef.current || !activeRouteIdRef.current
    )) {
      setRuntimeError('当前动态路由尚未就绪，正文清空暂不可用。');
      return;
    }
    const notePage = surface === 'note'
      ? notePages.find((page) => page.id === activeNotePageId)
      : undefined;
    if (surface === 'note' && !notePage) return;
    const target: PendingClear = {
      documentId: document.id,
      revisionId: revision.id,
      documentTitle: document.title,
      surface,
      notePageId: surface === 'note' ? activeNotePageId : undefined,
      notePageTitle: notePage?.title,
      strokeIds: [],
      routeId: routingRef.current && surface === 'body' ? activeRouteIdRef.current || undefined : undefined,
    };
    target.strokeIds = currentSurfaceStrokeIds(target);
    if (target.surface === 'body' && target.strokeIds.length > 5000) {
      setRuntimeError('当前路由正文批注超过 5000 条，已取消整批清空以避免消息超限。请分批处理。');
      return;
    }
    setClearError(null);
    setPendingClear(target);
  }

  function validateClearTarget(target: PendingClear): string | null {
    if (target.documentId !== document.id || target.revisionId !== revision.id) {
      return '文档或版本已切换，未执行清空。';
    }
    if (target.surface !== surface) return '批注表面已切换，未执行清空。';
    if (target.surface === 'body' && routingRef.current && (
      !routeReadyRef.current || !target.routeId || target.routeId !== activeRouteIdRef.current
    )) return '正文路由已切换或尚未就绪，未执行清空。';
    if (target.surface === 'note') {
      if (!activeNotePageId || target.notePageId !== activeNotePageId) return '笔记页已切换，未执行清空。';
      if (!notePages.some((page) => page.id === target.notePageId)) return '目标笔记页已不存在，未执行清空。';
    }
    const currentIds = currentSurfaceStrokeIds(target);
    if (
      currentIds.length !== target.strokeIds.length ||
      currentIds.some((id, index) => id !== target.strokeIds[index])
    ) {
      return '批注状态已变化，请重新确认。';
    }
    return null;
  }

  async function flushBeforeClear(): Promise<boolean> {
    const failuresBefore = { ...writeFailuresRef.current };
    await flushProgress(false);
    const hasNewFailure = (Object.keys(failuresBefore) as Array<keyof typeof failuresBefore>)
      .some((kind) => writeFailuresRef.current[kind] > failuresBefore[kind]);
    return pendingWritesRef.current === 0 && !hasNewFailure;
  }

  async function confirmClear() {
    if (!pendingClear || clearBusyRef.current) return;
    const target = pendingClear;
    const validationError = validateClearTarget(target);
    if (validationError) {
      setClearError(validationError);
      return;
    }
    clearBusyRef.current = true;
    setClearBusy(true);
    setClearError(null);
    try {
      if (target.surface === 'body') {
        await cancelRuntimeActiveInput();
      } else {
        noteCanvasRef.current?.cancelActiveInput();
      }
      const flushed = await flushBeforeClear();
      if (!flushed) throw new Error('保存尚未完成，已取消清空。请解决保存错误后重试。');
      const settledValidationError = validateClearTarget(target);
      if (settledValidationError) {
        setClearError(settledValidationError);
        return;
      }
      if (target.surface === 'body') {
        const saved = target.strokeIds.length
          ? await deleteBodyStrokes(target.strokeIds, undefined, target.routeId)
          : true;
        if (!saved) throw new Error('清空正文批注失败，请重试。');
        postToRuntime('CLEAR', {
          persisted: true,
          strokeIds: target.strokeIds,
          ...(target.routeId ? { routeId: target.routeId } : {}),
        });
      } else {
        noteCanvasRef.current?.clear();
        const noteFlushed = await flushBeforeClear();
        if (!noteFlushed) throw new Error('清空笔记批注失败，请重试。');
      }
      setPendingClear(null);
    } catch (reason) {
      setClearError(reason instanceof Error ? reason.message : '清空批注失败，请重试。');
    } finally {
      clearBusyRef.current = false;
      setClearBusy(false);
    }
  }

  function navigateTo(id: string) {
    const clickAt = diagnostics?.isRecording() ? performance.now() : null;
    if (routingRef.current) {
      if (document.trust !== 'interactive') {
        setRuntimeError('安全阅读模式不执行教材脚本，动态导航不可用。');
        return;
      }
      const item = routingRef.current.items.find((candidate) => candidate.id === id);
      if (!item?.routeId) {
        setRuntimeError('目录项没有有效的动态路由归属。');
        return;
      }
      if (
        routeReadyRef.current &&
        !pendingRouteRef.current &&
        activeRouteIdRef.current === item.routeId
      ) {
        diagnostics?.count('nav-deduped');
        if (!wideLayout) setTocOpen(false);
        return;
      }
      if (clickAt !== null) {
        navStartedAtRef.current = clickAt;
        diagnostics?.recordDuration('nav-click-to-send', Math.max(0, performance.now() - clickAt));
      }
      void requestRouteNavigation(item.routeId, item.id, item.targetId);
      if (!wideLayout) setTocOpen(false);
      return;
    }
    postToRuntime('NAVIGATE', { id });
    if (clickAt !== null) {
      diagnostics?.recordDuration('nav-click-to-send', Math.max(0, performance.now() - clickAt));
    }
    if (activeAnchorRef.current !== id) {
      activeAnchorRef.current = id;
      setActiveAnchor(id);
    }
    if (!wideLayout) setTocOpen(false);
  }

  function toggleTocItem(id: string) {
    setCollapsedTocIds((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function handleBack() {
    const routedWaiting = Boolean(routingRef.current && !routeReadyRef.current);
    const flushed = await flushProgress(!routedWaiting);
    if (!flushed) return;
    onBack();
  }

  async function handleSwitchDocument(documentId: string) {
    if (documentId === document.id) return;
    const routedWaiting = Boolean(routingRef.current && !routeReadyRef.current);
    const flushed = await flushProgress(!routedWaiting);
    if (!flushed) return;
    const next = documents.find((candidate) => candidate.id === documentId);
    if (next) onSwitchDocument(next);
  }

  function startResize(event: ReactPointerEvent<HTMLDivElement>) {
    event.preventDefault();
    resizingRef.current = true;
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // Synthetic pointer events used by tests do not have an active pointer.
    }
  }

  function resizeNotes(event: ReactPointerEvent<HTMLDivElement>) {
    if (!resizingRef.current) return;
    const width = Math.max(280, Math.min(560, window.innerWidth - event.clientX));
    onSettingsChange({ notesWidth: Math.round(width) });
  }

  function stopResize(event: ReactPointerEvent<HTMLDivElement>) {
    resizingRef.current = false;
    try {
      event.currentTarget.releasePointerCapture(event.pointerId);
    } catch {
      // Capture may already be released by the browser.
    }
  }

  const readerStyle = {
    '--notes-width': `${settings.notesWidth}px`,
    '--toc-width': '248px',
  } as CSSProperties;

  const toggleSidebarWithDiagnostics = useCallback((which: 'toc' | 'notes') => {
    const startedAt = diagnostics?.isRecording() ? performance.now() : null;
    if (which === 'toc') setTocOpen((open) => !open);
    else setNotesOpen((open) => !open);
    if (startedAt !== null && diagnostics) {
      diagnostics.count(`sidebar-toggle-${which}`);
      requestAnimationFrame(() => {
        diagnostics.recordDuration('sidebar-toggle-to-layout', Math.max(0, performance.now() - startedAt));
        requestAnimationFrame(() => {
          diagnostics.recordDuration('sidebar-toggle-to-stable', Math.max(0, performance.now() - startedAt));
        });
      });
    }
  }, [diagnostics]);

  const renderedTocList = useMemo(() => (
    outline.length === 0 ? (
      <p className="panel-empty">此文档没有可识别的标题。</p>
    ) : (
      visibleTocEntries.map(({ item, hasChildren }) => {
        const collapsed = collapsedTocIds.has(item.id);
        return (
          <div key={item.id} className={`toc-entry level-${item.level}`}>
            {hasChildren ? (
              <button
                type="button"
                className={`toc-fold ${collapsed ? 'collapsed' : ''}`}
                aria-label={`${collapsed ? '展开' : '折叠'} ${item.text}`}
                aria-expanded={!collapsed}
                title={`${collapsed ? '展开' : '折叠'}子目录`}
                onClick={() => toggleTocItem(item.id)}
              >
                <ChevronRight size={14} />
              </button>
            ) : <span className="toc-fold-spacer" />}
            <button
              type="button"
              className={`toc-item ${activeAnchor === item.id ? 'active' : ''}`}
              onClick={() => navigateTo(item.id)}
              title={item.text}
              disabled={Boolean(routing && document.trust !== 'interactive')}
            >
              {item.text}
            </button>
          </div>
        );
      })
    )
  // eslint-disable-next-line react-hooks/exhaustive-deps
  ), [activeAnchor, collapsedTocIds, document.trust, outline.length, routing, visibleTocEntries]);

  return (
    <div
      className={`reader-page ${settings.layout}`}
      style={readerStyle}
      data-testid="reader-page"
      data-route-id={activeRouteId || undefined}
      onPointerDownCapture={markFirstReaderInput}
      onKeyDownCapture={markFirstReaderInput}
    >
      <header className="reader-header">
        <button type="button" className="icon-button back-button" aria-label="返回资料库" title="返回资料库" onClick={() => void handleBack()}>
          <ArrowLeft size={18} />
        </button>
        <div className="reader-title-block">
          <span
            className={`reader-trust-badge ${document.trust}`}
            title={document.trust === 'interactive' ? '交互模式' : '安全模式'}
            aria-label={document.trust === 'interactive' ? '交互模式' : '安全模式'}
          >
            {document.trust === 'interactive' ? <Zap size={12} /> : <ShieldCheck size={12} />}
          </span>
          <strong title={document.title}>{document.title}</strong>
        </div>
        <label className="reader-document-switch" title="切换文档">
          <ArrowLeftRight size={14} />
          <select
            aria-label="切换文档"
            data-testid="document-switch"
            value={document.id}
            onChange={(event) => void handleSwitchDocument(event.target.value)}
          >
            {documents.map((candidate) => (
              <option key={candidate.id} value={candidate.id}>{candidate.title}</option>
            ))}
          </select>
        </label>
        <div className={`save-status ${saveStatus}`} data-testid="reader-status" role="status">
          {saveStatus === 'saving' || saveStatus === 'loading' ? <LoaderCircle size={14} className="spin" /> : <Check size={14} />}
          {statusLabel(saveStatus)}
        </div>
        <div className="reader-header-actions">
          {onOpenDiagnostics && (
            <button
              type="button"
              className="icon-button"
              aria-label="打开真机诊断"
              title="真机诊断"
              data-testid="open-reader-diagnostics"
              onClick={onOpenDiagnostics}
            >
              <Activity size={17} />
            </button>
          )}
          <button
            type="button"
            className="secondary-button compact-button"
            aria-label="复习"
            title="复习"
            data-testid="open-review"
            onClick={() => onOpenReview(document.id)}
          >
            <ListChecks size={15} />
            <span>复习</span>
          </button>
          <button
            type="button"
            className="secondary-button compact-button"
            onClick={() => onSettingsChange({ layout: settings.layout === 'fixed' ? 'adaptive' : 'fixed' })}
            title={settings.layout === 'fixed' ? '切换为自适应阅读' : '切换为固定排版'}
          >
            {settings.layout === 'fixed' ? <Maximize2 size={15} /> : <Minimize2 size={15} />}
            <span>{settings.layout === 'fixed' ? '固定排版' : '自适应'}</span>
          </button>
          <button
            type="button"
            className={`icon-button ${tocOpen ? 'active' : ''}`}
            aria-label="章节目录"
            aria-expanded={tocOpen}
            title="章节目录"
            data-testid="toggle-toc"
            onClick={() => toggleSidebarWithDiagnostics('toc')}
          >
            <PanelLeft size={17} />
          </button>
          <button
            type="button"
            className={`icon-button ${notesOpen ? 'active' : ''}`}
            aria-label="笔记栏"
            aria-expanded={notesOpen}
            title="笔记栏"
            data-testid="toggle-notes"
            onClick={() => toggleSidebarWithDiagnostics('notes')}
          >
            <PanelRight size={17} />
          </button>
        </div>
      </header>

      <HandwritingToolbar
        settings={settings}
        surface={surface}
        canUndo={activeHistory.canUndo}
        canRedo={activeHistory.canRedo}
        onChange={onSettingsChange}
        onSurfaceChange={handleSurfaceChange}
        onUndo={handleUndo}
        onRedo={handleRedo}
        onClear={requestClear}
      />

      {pendingClear && (
        <ConfirmDialog
          title={pendingClear.surface === 'body' ? '清空正文批注' : '清空笔记批注'}
          description={`将清空“${pendingClear.documentTitle}”的${pendingClear.surface === 'body' ? '正文表面' : `笔记页“${pendingClear.notePageTitle || ''}”`}全部 ${pendingClear.strokeIds.length} 条批注。此操作可以通过撤销恢复。`}
          confirmLabel="确认清空"
          busyLabel="正在清空…"
          busy={clearBusy}
          error={clearError}
          onConfirm={confirmClear}
          onCancel={() => {
            if (clearBusyRef.current) return;
            setPendingClear(null);
            setClearError(null);
          }}
        />
      )}

      {pwaNotice}

      {(error || runtimeError || document.externalResources.length > 0 || document.trust === 'static' || document.annotationMode === 'region' || document.compatibilityNotes.length > 0 || unmatchedCount > 0 || (ready && orphanNotePageCount > 0) || missingNotePageStrokeCount > 0 || (routing && document.trust !== 'interactive')) && (
        <div className="reader-notices">
          {error && <div className="notice error" role="alert">{error}</div>}
          {runtimeError && <div className="notice error" role="alert">{runtimeError}</div>}
          {document.trust === 'static' && (
            <div className="notice warning">
              安全阅读已禁用原文脚本。交互演示、Canvas 动画和公式脚本不会运行；需要时请返回资料库并重新以交互模式导入。
            </div>
          )}
          {routing && document.trust !== 'interactive' && (
            <div className="notice warning">
              安全阅读模式不执行教材脚本，动态导航及正文书写不可用；目录与独立笔记仍可查看。
            </div>
          )}
          {document.externalResources.length > 0 && (
            <div className="notice warning">
              检测到 {document.externalResources.length} 个外部或相对路径资源，隔离环境不会加载它们：
              {' '}{document.externalResources.slice(0, 5).map((resource) => resource.url).join('、')}
              {document.externalResources.length > 5 ? '…' : ''}。此文档不能视为完全离线自包含。
            </div>
          )}
          {document.annotationMode === 'region' && (
            <div className="notice warning">
              {document.compatibilityNotes.join(' ') || '此页面使用固定布局区域批注，布局变化可能导致批注偏移；独立笔记页不受影响。'}
            </div>
          )}
          {unmatchedCount > 0 && (
            <div className="notice warning">
              已保留 {unmatchedCount} 条无法匹配当前版本锚点的历史笔迹，它们不会被静默丢弃，也不会在正文中渲染。
            </div>
          )}
          {ready && orphanNotePageCount > 0 && (
            <div className="notice warning">
              已保留 {orphanNotePageCount} 个当前目录未匹配的笔记页，可在笔记页下拉框中继续访问。
            </div>
          )}
          {missingNotePageStrokeCount > 0 && (
            <div className="notice warning">
              已保留 {missingNotePageStrokeCount} 条笔记页记录缺失的历史笔划；它们不会在正文或笔记画布中渲染，也不会被静默删除。
            </div>
          )}
        </div>
      )}

      <div
        className={`reader-workspace ${tocOpen ? '' : 'toc-is-closed'} ${notesOpen ? '' : 'notes-is-closed'}`}
      >
        {!wideLayout && (tocOpen || notesOpen) && (
          <button
            type="button"
            className="drawer-scrim"
            aria-label="关闭抽屉"
            onClick={() => {
              setTocOpen(false);
              setNotesOpen(false);
            }}
          />
        )}

        <aside className={`toc-panel ${tocOpen ? 'is-open' : ''}`} data-testid="toc-panel" aria-hidden={!tocOpen}>
          <div className="panel-heading">
            <div><BookOpen size={17} /><strong>章节目录</strong></div>
            <span>{outline.length}</span>
          </div>
          <nav className="toc-list" aria-label="章节目录">
            {renderedTocList}
          </nav>
          <div className="reading-progress">
            <div><span>阅读位置</span><strong ref={progressValueRef}>{Math.round(progressRatioRef.current * 100)}%</strong></div>
            <div className="progress-track"><span ref={progressFillRef} style={{ width: `${progressRatioRef.current * 100}%` }} /></div>
          </div>
        </aside>

        <main className="document-stage" aria-label="文档阅读区域">
          <div className="document-scroll">
            {runtimeListenerReady && (
              <iframe
                ref={iframeRef}
                className="document-frame"
                data-testid="reader-frame"
                title={document.title}
                srcDoc={srcDoc}
                sandbox="allow-scripts"
                referrerPolicy="no-referrer"
                onLoad={handleFrameLoad}
              />
            )}
          </div>
        </main>

        <aside className={`notes-panel ${notesOpen ? 'is-open' : ''}`} data-testid="notes-panel" aria-hidden={!notesOpen}>
          <div
            className="notes-resizer"
            role="separator"
            aria-label="调整笔记栏宽度"
            aria-orientation="vertical"
            onPointerDown={startResize}
            onPointerMove={resizeNotes}
            onPointerUp={stopResize}
            onPointerCancel={stopResize}
          >
            <GripVertical size={16} />
          </div>
          <div className="panel-heading">
            <div><NotebookPen size={17} /><strong>独立笔记</strong></div>
            <span>{currentNoteStrokes.length} 笔</span>
          </div>
          <label className="note-page-picker">
            <span>当前页</span>
            <select
              value={activeNotePageId}
              aria-label="笔记页"
              data-testid="note-page-select"
              onChange={(event) => {
                const notePageId = event.target.value;
                setActiveNotePageId(notePageId);
                void performWrite(() => onNotePageChange(document.id, revision.id, notePageId), 'other');
              }}
            >
              {orderedNotePages.map((page) => (
                <option key={page.id} value={page.id}>
                  {page.title}{page.anchorId !== null && !outlineIds.has(page.anchorId) ? '（未匹配）' : ''}
                </option>
              ))}
            </select>
          </label>
          <div className="notes-canvas-scroll">
            {activeNotePageId ? (
              <NoteCanvas
                key={activeNotePageId}
                ref={noteCanvasRef}
                documentId={document.id}
                revisionId={revision.id}
                notePageId={activeNotePageId}
                strokes={currentNoteStrokes}
                settings={settings}
                onCommit={handleNoteCommit}
                onCommitBatch={handleNoteCommitBatch}
                onDelete={handleNoteDelete}
                onDeleteBatch={handleNoteDeleteBatch}
                onHistoryChange={setNoteHistory}
                diagnostics={diagnostics}
              />
            ) : (
              <p className="panel-empty">正在准备笔记页…</p>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
});
