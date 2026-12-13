import { createRef, Profiler, type Ref } from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AnnotationSurface, DocumentRevision, NotePage, OutlineItem, ReadingProgress, ReaderSettings, Stroke, StudyDocument } from '../core/types';
import { DiagnosticsRecorder } from '../diagnostics/recorder';
import { ReaderPage, type ReaderPageHandle } from './ReaderPage';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function renderReader(
  error: string | null,
  callbacks: {
    onStrokesCommit?: (strokes: Stroke[]) => Promise<void>;
    onStrokesDelete?: (
      ids: string[],
      documentId: string,
      revisionId: string,
      surface: AnnotationSurface,
      notePageId?: string,
      routeId?: string,
    ) => Promise<void>;
    onProgress?: (progress: ReadingProgress) => Promise<void>;
    onUnsavedChange?: (unsaved: boolean) => void;
    onBack?: () => void;
    onOpenReview?: (documentId: string) => void;
    onOpenDiagnostics?: () => void;
    onRender?: () => void;
    initialStrokes?: Stroke[];
    initialNotePages?: NotePage[];
    initialNotePageId?: string;
    settings?: Partial<ReaderSettings>;
    diagnostics?: DiagnosticsRecorder;
    diagnosticsRecording?: boolean;
    readerRef?: Ref<ReaderPageHandle>;
    adapter?: StudyDocument['adapter'];
    trust?: StudyDocument['trust'];
    revisionHtml?: string;
    initialProgress?: ReadingProgress;
    initialNavigationAnchor?: string | null;
    navigationRequest?: { anchorId: string; requestId: number } | null;
    onEnsureNotePages?: (outline: OutlineItem[]) => Promise<NotePage[]>;
  } = {},
) {
  vi.stubGlobal('matchMedia', vi.fn().mockImplementation((query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: vi.fn(),
    removeListener: vi.fn(),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    dispatchEvent: vi.fn(),
  })));
  const now = new Date().toISOString();
  const document: StudyDocument = {
    id: 'doc',
    currentRevisionId: 'rev',
    title: 'Reader fixture',
    fileName: 'reader.html',
    size: 100,
    hash: 'hash',
    importedAt: now,
    updatedAt: now,
    adapter: callbacks.adapter || 'generic',
    annotationMode: 'anchored',
    course: '未分类',
    compatibilityNotes: [],
    trust: callbacks.trust || 'static',
    externalResources: [],
    stats: { headings: 1, demos: 0, canvases: 0, svgs: 0, scripts: 0 },
  };
  const revision: DocumentRevision = {
    id: 'rev',
    documentId: 'doc',
    hash: 'hash',
    html: callbacks.revisionHtml || '<main><h1>Reader fixture</h1></main>',
    createdAt: now,
  };
  const notePages: NotePage[] = callbacks.initialNotePages || [{
    id: 'doc:main',
    documentId: 'doc',
    revisionId: 'rev',
    anchorId: null,
    title: '通用笔记',
    logicalWidth: 980,
    logicalHeight: 1400,
    createdAt: now,
    updatedAt: now,
  }];
  const settings: ReaderSettings = {
    mode: 'read',
    tool: 'pen',
    color: '#b03a2e',
    size: 3,
    eraserSize: 32,
    touchDraw: false,
    notesWidth: 360,
    showToc: true,
    showNotes: true,
    layout: 'fixed',
    ...callbacks.settings,
  };

  render(
    <Profiler id="reader" onRender={callbacks.onRender || (() => undefined)}>
      <ReaderPage
        ref={callbacks.readerRef}
      document={document}
      documents={[document]}
      revision={revision}
      initialStrokes={callbacks.initialStrokes || []}
      initialNotePages={notePages}
      initialNotePageId={callbacks.initialNotePageId}
      initialProgress={callbacks.initialProgress}
      initialNavigationAnchor={callbacks.initialNavigationAnchor}
      navigationRequest={callbacks.navigationRequest}
      settings={settings}
      error={error}
      onSettingsChange={() => undefined}
      onBack={callbacks.onBack || (() => undefined)}
      onOpenReview={callbacks.onOpenReview || (() => undefined)}
      onOpenDiagnostics={callbacks.onOpenDiagnostics}
      onSwitchDocument={() => undefined}
      onStrokesCommit={callbacks.onStrokesCommit || (async () => undefined)}
      onStrokesDelete={callbacks.onStrokesDelete || (async () => undefined)}
      onProgress={callbacks.onProgress || (async () => undefined)}
      onUnsavedChange={callbacks.onUnsavedChange}
      diagnostics={callbacks.diagnostics}
      diagnosticsRecording={callbacks.diagnosticsRecording}
        onEnsureNotePages={callbacks.onEnsureNotePages || (async () => notePages)}
        onNotePageChange={async () => undefined}
      />
    </Profiler>,
  );

  return { document, revision };
}

function installRuntimePort() {
  const runtimePort = {
    onmessage: null as ((event: MessageEvent) => void) | null,
    postMessage: vi.fn(),
    close: vi.fn(),
  };
  const createChannel = vi.fn();
  vi.stubGlobal('MessageChannel', class {
    constructor() {
      createChannel();
    }
    port1 = runtimePort;
    port2 = {};
  });
  return Object.assign(runtimePort, { createChannel });
}

function runtimeBootstrap(iframe: HTMLIFrameElement) {
  const parsed = new DOMParser().parseFromString(iframe.getAttribute('srcdoc') || '', 'text/html');
  return JSON.parse(parsed.getElementById('studyhtml-bootstrap')?.textContent || '{}') as {
    sessionId: string;
    nonce: string;
  };
}

const routedOutline: OutlineItem[] = [
  { id: 'unit-1', routeId: 'chapter-1', targetId: 'section-1', text: '第一章', level: 1 },
  { id: 'unit-2', routeId: 'chapter-2', targetId: 'section-2', text: '第二章', level: 1 },
  { id: 'unit-3', routeId: 'chapter-3', targetId: 'section-3', text: '第三章', level: 1 },
];

const routedMetadata = {
  version: 1 as const,
  initialRouteId: 'chapter-1',
  rootSelector: '#main-content',
  items: routedOutline,
};

function routedReadyPayload() {
  return {
    title: 'Reader fixture',
    adapter: 'routed',
    outline: routedOutline,
    demos: [],
    mathCount: 0,
    canvasCount: 0,
    routing: routedMetadata,
  };
}

function routedStroke(id: string, routeId: string): Stroke {
  const now = new Date().toISOString();
  return {
    id,
    documentId: 'doc',
    revisionId: 'rev',
    surface: 'body',
    tool: 'pen',
    color: '#112233',
    size: 3,
    opacity: 1,
    coordinateSpace: 'body-anchor-relative-v2',
    routeId,
    points: [{ x: 0.2, y: 10, pressure: 0.5, anchor: `${routeId}-paragraph` }],
    createdAt: now,
    updatedAt: now,
  };
}

function sendRuntimeHello(iframe: HTMLIFrameElement) {
  const bootstrap = runtimeBootstrap(iframe);
  fireEvent(window, new MessageEvent('message', {
    source: iframe.contentWindow,
    origin: 'null',
    data: { v: 1, type: 'STUDYHTML_HELLO', sessionId: bootstrap.sessionId, nonce: bootstrap.nonce },
  }));
}

function loadRuntime() {
  const iframe = screen.getByTestId('reader-frame') as HTMLIFrameElement;
  const bootstrap = runtimeBootstrap(iframe);
  const postMessage = vi.spyOn(iframe.contentWindow!, 'postMessage').mockImplementation(() => undefined);
  fireEvent.load(iframe);
  sendRuntimeHello(iframe);
  expect(postMessage).toHaveBeenCalledWith(
    expect.objectContaining({ type: 'STUDYHTML_INIT', sessionId: bootstrap.sessionId, nonce: bootstrap.nonce }),
    '*',
    [expect.anything()],
  );
  return bootstrap.sessionId;
}

function unloadRuntime(iframe: HTMLIFrameElement) {
  const bootstrap = runtimeBootstrap(iframe);
  fireEvent(window, new MessageEvent('message', {
    source: null,
    origin: 'null',
    data: { v: 1, type: 'DOCUMENT_UNLOAD', sessionId: bootstrap.sessionId, nonce: bootstrap.nonce },
  }));
}

function sendRuntimeMessage(
  runtimePort: ReturnType<typeof installRuntimePort>,
  sessionId: string,
  type: string,
  payload: unknown,
) {
  runtimePort.onmessage?.({
    data: { v: 1, sessionId, type, payload },
  } as MessageEvent);
}

function sentRuntimeMessages(runtimePort: ReturnType<typeof installRuntimePort>, type: string) {
  return runtimePort.postMessage.mock.calls
    .map(([message]) => message as { type?: string; payload?: unknown })
    .filter((message) => message.type === type);
}

function notePointerEvent(type: string, clientX = 265, clientY = 390): Event {
  const event = new MouseEvent(type, {
    bubbles: true,
    cancelable: true,
    clientX,
    clientY,
  });
  Object.defineProperties(event, {
    pointerId: { value: 1 },
    pointerType: { value: 'pen' },
    pressure: { value: 0.6 },
    getCoalescedEvents: { value: () => [] },
  });
  return event;
}

describe('ReaderPage', () => {
  it('waits for routed readiness before loading strokes or restoring the saved route', async () => {
    const runtimePort = installRuntimePort();
    const initialProgress: ReadingProgress = {
      id: 'doc',
      documentId: 'doc',
      revisionId: 'rev',
      anchorId: 'unit-2',
      routeId: 'chapter-2',
      scrollY: 240,
      ratio: 0.2,
      offset: 0,
      updatedAt: new Date().toISOString(),
    };
    renderReader(null, {
      adapter: 'routed',
      trust: 'interactive',
      initialStrokes: [routedStroke('one', 'chapter-1'), routedStroke('two', 'chapter-2')],
      initialProgress,
    });
    const sessionId = loadRuntime();

    act(() => sendRuntimeMessage(runtimePort, sessionId, 'READY', routedReadyPayload()));
    expect(sentRuntimeMessages(runtimePort, 'LOAD_STROKES')).toHaveLength(0);
    expect(sentRuntimeMessages(runtimePort, 'RESTORE_PROGRESS')).toHaveLength(0);

    act(() => sendRuntimeMessage(runtimePort, sessionId, 'ROUTER_READY', { version: 1 }));
    await waitFor(() => expect(sentRuntimeMessages(runtimePort, 'ROUTE_NAVIGATE')).toHaveLength(1));
    const navigation = sentRuntimeMessages(runtimePort, 'ROUTE_NAVIGATE')[0].payload as {
      requestId: string;
      epoch: number;
      routeId: string;
    };
    expect(navigation).toMatchObject({ epoch: 1, routeId: 'chapter-2', anchorId: 'unit-2', source: 'parent' });

    act(() => sendRuntimeMessage(runtimePort, sessionId, 'ROUTE_READY', {
      requestId: navigation.requestId,
      epoch: navigation.epoch,
      routeId: 'chapter-2',
      anchorId: 'unit-2',
    }));
    await waitFor(() => expect(sentRuntimeMessages(runtimePort, 'LOAD_STROKES')).toHaveLength(1));
    expect((sentRuntimeMessages(runtimePort, 'LOAD_STROKES')[0].payload as { strokes: Stroke[] }).strokes)
      .toEqual([expect.objectContaining({ id: 'two', routeId: 'chapter-2' })]);
    expect(sentRuntimeMessages(runtimePort, 'RESTORE_PROGRESS')[0].payload)
      .toEqual({ scrollY: 240, ratio: 0.2 });
    expect(within(screen.getByTestId('toc-panel')).getByText('第二章')).toHaveClass('active');
    expect(screen.getByTestId('reader-status')).toHaveTextContent('已保存');
  });

  it('maps native directory navigation to routes and ignores late readiness receipts', async () => {
    const runtimePort = installRuntimePort();
    renderReader(null, { adapter: 'routed', trust: 'interactive' });
    const sessionId = loadRuntime();
    act(() => sendRuntimeMessage(runtimePort, sessionId, 'READY', routedReadyPayload()));
    act(() => sendRuntimeMessage(runtimePort, sessionId, 'ROUTER_READY', { version: 1 }));
    await waitFor(() => expect(sentRuntimeMessages(runtimePort, 'ROUTE_NAVIGATE')).toHaveLength(1));
    const initial = sentRuntimeMessages(runtimePort, 'ROUTE_NAVIGATE')[0].payload as {
      requestId: string;
      epoch: number;
    };
    act(() => sendRuntimeMessage(runtimePort, sessionId, 'ROUTE_READY', {
      requestId: initial.requestId,
      epoch: initial.epoch,
      routeId: 'chapter-1',
      anchorId: 'unit-1',
    }));
    await waitFor(() => expect(screen.getByTestId('reader-status')).toHaveTextContent('已保存'));
    runtimePort.postMessage.mockClear();

    fireEvent.click(within(screen.getByTestId('toc-panel')).getByText('第二章'));
    expect(sentRuntimeMessages(runtimePort, 'CANCEL_ACTIVE_INPUT')).toHaveLength(1);
    act(() => sendRuntimeMessage(runtimePort, sessionId, 'ACTIVE_INPUT_CANCELLED', undefined));
    await waitFor(() => expect(sentRuntimeMessages(runtimePort, 'ROUTE_NAVIGATE')).toHaveLength(1));
    const second = sentRuntimeMessages(runtimePort, 'ROUTE_NAVIGATE')[0].payload as {
      requestId: string;
      epoch: number;
      routeId: string;
    };
    expect(second).toMatchObject({ routeId: 'chapter-2', anchorId: 'unit-2', targetId: 'section-2', source: 'parent' });

    fireEvent.click(within(screen.getByTestId('toc-panel')).getByText('第三章'));
    await waitFor(() => expect(sentRuntimeMessages(runtimePort, 'ROUTE_NAVIGATE')).toHaveLength(2));
    const third = sentRuntimeMessages(runtimePort, 'ROUTE_NAVIGATE')[1].payload as {
      requestId: string;
      epoch: number;
      routeId: string;
    };
    expect(third.epoch).toBeGreaterThan(second.epoch);

    act(() => sendRuntimeMessage(runtimePort, sessionId, 'ROUTE_READY', {
      requestId: second.requestId,
      epoch: second.epoch,
      routeId: 'chapter-2',
      anchorId: 'unit-2',
    }));
    expect(sentRuntimeMessages(runtimePort, 'LOAD_STROKES')).toHaveLength(0);
    expect(within(screen.getByTestId('toc-panel')).getByText('第二章')).not.toHaveClass('active');

    act(() => sendRuntimeMessage(runtimePort, sessionId, 'ROUTE_READY', {
      requestId: third.requestId,
      epoch: third.epoch,
      routeId: 'chapter-3',
      anchorId: 'unit-3',
    }));
    await waitFor(() => expect(sentRuntimeMessages(runtimePort, 'LOAD_STROKES')).toHaveLength(1));
    expect(within(screen.getByTestId('toc-panel')).getByText('第三章')).toHaveClass('active');
  });

  it('routes textbook-initiated navigation through the same cancellation and save barrier', async () => {
    const runtimePort = installRuntimePort();
    renderReader(null, { adapter: 'routed', trust: 'interactive' });
    const sessionId = loadRuntime();
    act(() => sendRuntimeMessage(runtimePort, sessionId, 'READY', routedReadyPayload()));
    act(() => sendRuntimeMessage(runtimePort, sessionId, 'ROUTER_READY', { version: 1 }));
    await waitFor(() => expect(sentRuntimeMessages(runtimePort, 'ROUTE_NAVIGATE')).toHaveLength(1));
    const initial = sentRuntimeMessages(runtimePort, 'ROUTE_NAVIGATE')[0].payload as {
      requestId: string;
      epoch: number;
    };
    act(() => sendRuntimeMessage(runtimePort, sessionId, 'ROUTE_READY', {
      requestId: initial.requestId,
      epoch: initial.epoch,
      routeId: 'chapter-1',
      anchorId: 'unit-1',
    }));
    await waitFor(() => expect(screen.getByTestId('reader-status')).toHaveTextContent('已保存'));
    runtimePort.postMessage.mockClear();

    act(() => sendRuntimeMessage(runtimePort, sessionId, 'ROUTE_CHANGE_REQUESTED', {
      requestId: 'internal-9',
      routeId: 'chapter-2',
      anchorId: 'unit-2',
      targetId: 'section-2',
    }));
    expect(sentRuntimeMessages(runtimePort, 'CANCEL_ACTIVE_INPUT')).toHaveLength(1);
    expect(sentRuntimeMessages(runtimePort, 'ROUTE_NAVIGATE')).toHaveLength(0);
    act(() => sendRuntimeMessage(runtimePort, sessionId, 'ACTIVE_INPUT_CANCELLED', undefined));
    await waitFor(() => expect(sentRuntimeMessages(runtimePort, 'ROUTE_NAVIGATE')).toHaveLength(1));
    expect(sentRuntimeMessages(runtimePort, 'ROUTE_NAVIGATE')[0].payload).toMatchObject({
      requestId: 'internal-9',
      routeId: 'chapter-2',
      anchorId: 'unit-2',
      targetId: 'section-2',
      source: 'textbook',
    });
  });

  it('ignores progress from another route or epoch and persists the active route identity', async () => {
    vi.useFakeTimers();
    const onProgress = vi.fn().mockResolvedValue(undefined);
    const runtimePort = installRuntimePort();
    renderReader(null, { adapter: 'routed', trust: 'interactive', onProgress });
    const sessionId = loadRuntime();
    act(() => sendRuntimeMessage(runtimePort, sessionId, 'READY', routedReadyPayload()));
    act(() => sendRuntimeMessage(runtimePort, sessionId, 'ROUTER_READY', { version: 1 }));
    await act(async () => { await Promise.resolve(); });
    const navigation = sentRuntimeMessages(runtimePort, 'ROUTE_NAVIGATE')[0].payload as {
      requestId: string;
      epoch: number;
    };
    act(() => sendRuntimeMessage(runtimePort, sessionId, 'ROUTE_READY', {
      requestId: navigation.requestId,
      epoch: navigation.epoch,
      routeId: 'chapter-1',
      anchorId: 'unit-1',
    }));

    act(() => {
      sendRuntimeMessage(runtimePort, sessionId, 'PROGRESS', {
        anchorId: 'unit-2', routeId: 'chapter-2', epoch: navigation.epoch, scrollY: 999, ratio: 0.9,
      });
      sendRuntimeMessage(runtimePort, sessionId, 'PROGRESS', {
        anchorId: 'unit-1', routeId: 'chapter-1', epoch: navigation.epoch + 1, scrollY: 888, ratio: 0.8,
      });
      sendRuntimeMessage(runtimePort, sessionId, 'PROGRESS', {
        anchorId: 'unit-1', routeId: 'chapter-1', epoch: navigation.epoch, scrollY: 120, ratio: 0.1,
      });
      vi.advanceTimersByTime(500);
    });
    await act(async () => { await Promise.resolve(); });
    expect(onProgress).toHaveBeenCalledTimes(1);
    expect(onProgress).toHaveBeenCalledWith(expect.objectContaining({
      routeId: 'chapter-1', anchorId: 'unit-1', scrollY: 120, ratio: 0.1,
    }));
  });

  it('scopes routed body clearing to the active route and forwards its route identity', async () => {
    const remove = vi.fn().mockResolvedValue(undefined);
    const runtimePort = installRuntimePort();
    renderReader(null, {
      adapter: 'routed',
      trust: 'interactive',
      initialStrokes: [routedStroke('one', 'chapter-1'), routedStroke('two', 'chapter-2')],
      onStrokesDelete: remove,
    });
    const sessionId = loadRuntime();
    act(() => sendRuntimeMessage(runtimePort, sessionId, 'READY', routedReadyPayload()));
    act(() => sendRuntimeMessage(runtimePort, sessionId, 'ROUTER_READY', { version: 1 }));
    await waitFor(() => expect(sentRuntimeMessages(runtimePort, 'ROUTE_NAVIGATE')).toHaveLength(1));
    const navigation = sentRuntimeMessages(runtimePort, 'ROUTE_NAVIGATE')[0].payload as {
      requestId: string;
      epoch: number;
    };
    act(() => sendRuntimeMessage(runtimePort, sessionId, 'ROUTE_READY', {
      requestId: navigation.requestId,
      epoch: navigation.epoch,
      routeId: 'chapter-1',
      anchorId: 'unit-1',
    }));
    await waitFor(() => expect(screen.getByTestId('reader-status')).toHaveTextContent('已保存'));

    fireEvent.click(screen.getByRole('button', { name: '清空当前批注' }));
    fireEvent.click(within(screen.getByRole('dialog', { name: '清空正文批注' })).getByRole('button', { name: '确认清空' }));
    act(() => sendRuntimeMessage(runtimePort, sessionId, 'ACTIVE_INPUT_CANCELLED', undefined));
    await waitFor(() => expect(remove).toHaveBeenCalledWith(['one'], 'doc', 'rev', 'body', undefined, 'chapter-1'));
    await waitFor(() => expect(sentRuntimeMessages(runtimePort, 'CLEAR')[0].payload).toEqual({
      persisted: true,
      strokeIds: ['one'],
      routeId: 'chapter-1',
    }));
  });

  it('fails closed on a routed navigation error and ignores its late readiness receipt', async () => {
    const runtimePort = installRuntimePort();
    renderReader(null, { adapter: 'routed', trust: 'interactive' });
    const sessionId = loadRuntime();
    act(() => sendRuntimeMessage(runtimePort, sessionId, 'READY', routedReadyPayload()));
    act(() => sendRuntimeMessage(runtimePort, sessionId, 'ROUTER_READY', { version: 1 }));
    await waitFor(() => expect(sentRuntimeMessages(runtimePort, 'ROUTE_NAVIGATE')).toHaveLength(1));
    const initial = sentRuntimeMessages(runtimePort, 'ROUTE_NAVIGATE')[0].payload as {
      requestId: string;
      epoch: number;
    };
    act(() => sendRuntimeMessage(runtimePort, sessionId, 'ROUTE_READY', {
      requestId: initial.requestId,
      epoch: initial.epoch,
      routeId: 'chapter-1',
      anchorId: 'unit-1',
    }));
    await waitFor(() => expect(screen.getByTestId('reader-status')).toHaveTextContent('已保存'));
    runtimePort.postMessage.mockClear();

    fireEvent.click(within(screen.getByTestId('toc-panel')).getByText('第二章'));
    act(() => sendRuntimeMessage(runtimePort, sessionId, 'ACTIVE_INPUT_CANCELLED', undefined));
    await waitFor(() => expect(sentRuntimeMessages(runtimePort, 'ROUTE_NAVIGATE')).toHaveLength(1));
    const failed = sentRuntimeMessages(runtimePort, 'ROUTE_NAVIGATE')[0].payload as {
      requestId: string;
      epoch: number;
    };
    act(() => sendRuntimeMessage(runtimePort, sessionId, 'ROUTE_ERROR', {
      requestId: failed.requestId,
      epoch: failed.epoch,
      routeId: 'chapter-2',
      message: '合成导航失败',
    }));
    expect(screen.getByRole('alert')).toHaveTextContent('合成导航失败');
    expect(screen.getByTestId('reader-status')).toHaveTextContent('保存失败');
    expect(screen.getByTestId('reader-page')).not.toHaveAttribute('data-route-id');

    act(() => sendRuntimeMessage(runtimePort, sessionId, 'ROUTE_READY', {
      requestId: failed.requestId,
      epoch: failed.epoch,
      routeId: 'chapter-2',
      anchorId: 'unit-2',
    }));
    expect(sentRuntimeMessages(runtimePort, 'LOAD_STROKES')).toHaveLength(0);
    expect(screen.getByTestId('reader-page')).not.toHaveAttribute('data-route-id');
  });

  it('drains an asynchronous stroke save before switching and keeps its original route', async () => {
    let resolveCommit!: () => void;
    const commit = vi.fn(() => new Promise<void>((resolve) => {
      resolveCommit = resolve;
    }));
    const runtimePort = installRuntimePort();
    renderReader(null, { adapter: 'routed', trust: 'interactive', onStrokesCommit: commit });
    const sessionId = loadRuntime();
    act(() => sendRuntimeMessage(runtimePort, sessionId, 'READY', routedReadyPayload()));
    act(() => sendRuntimeMessage(runtimePort, sessionId, 'ROUTER_READY', { version: 1 }));
    await waitFor(() => expect(sentRuntimeMessages(runtimePort, 'ROUTE_NAVIGATE')).toHaveLength(1));
    const initial = sentRuntimeMessages(runtimePort, 'ROUTE_NAVIGATE')[0].payload as {
      requestId: string;
      epoch: number;
    };
    act(() => sendRuntimeMessage(runtimePort, sessionId, 'ROUTE_READY', {
      requestId: initial.requestId,
      epoch: initial.epoch,
      routeId: 'chapter-1',
      anchorId: 'unit-1',
    }));
    await waitFor(() => expect(screen.getByTestId('reader-status')).toHaveTextContent('已保存'));
    runtimePort.postMessage.mockClear();

    const stroke = routedStroke('async-stroke', 'chapter-1');
    act(() => sendRuntimeMessage(runtimePort, sessionId, 'STROKE_COMMIT', { stroke }));
    expect(commit).toHaveBeenCalledWith([expect.objectContaining({ id: 'async-stroke', routeId: 'chapter-1' })]);
    fireEvent.click(within(screen.getByTestId('toc-panel')).getByText('第二章'));
    act(() => sendRuntimeMessage(runtimePort, sessionId, 'ACTIVE_INPUT_CANCELLED', undefined));
    expect(sentRuntimeMessages(runtimePort, 'ROUTE_NAVIGATE')).toHaveLength(0);

    await act(async () => resolveCommit());
    await waitFor(() => expect(sentRuntimeMessages(runtimePort, 'ROUTE_NAVIGATE')).toHaveLength(1));
    expect(sentRuntimeMessages(runtimePort, 'ROUTE_NAVIGATE')[0].payload).toMatchObject({
      routeId: 'chapter-2',
      anchorId: 'unit-2',
    });
    expect(commit).toHaveBeenCalledTimes(1);
  });

  it('accepts an old-route stroke commit that arrives during the navigation barrier', async () => {
    const commit = vi.fn().mockResolvedValue(undefined);
    const runtimePort = installRuntimePort();
    renderReader(null, { adapter: 'routed', trust: 'interactive', onStrokesCommit: commit });
    const sessionId = loadRuntime();
    act(() => sendRuntimeMessage(runtimePort, sessionId, 'READY', routedReadyPayload()));
    act(() => sendRuntimeMessage(runtimePort, sessionId, 'ROUTER_READY', { version: 1 }));
    await waitFor(() => expect(sentRuntimeMessages(runtimePort, 'ROUTE_NAVIGATE')).toHaveLength(1));
    const initial = sentRuntimeMessages(runtimePort, 'ROUTE_NAVIGATE')[0].payload as {
      requestId: string;
      epoch: number;
    };
    act(() => sendRuntimeMessage(runtimePort, sessionId, 'ROUTE_READY', {
      requestId: initial.requestId,
      epoch: initial.epoch,
      routeId: 'chapter-1',
      anchorId: 'unit-1',
    }));
    await waitFor(() => expect(screen.getByTestId('reader-status')).toHaveTextContent('已保存'));
    runtimePort.postMessage.mockClear();

    fireEvent.click(within(screen.getByTestId('toc-panel')).getByText('第二章'));
    act(() => sendRuntimeMessage(runtimePort, sessionId, 'STROKE_COMMIT', {
      stroke: routedStroke('barrier-commit', 'chapter-1'),
    }));
    expect(commit).toHaveBeenCalledWith([
      expect.objectContaining({ id: 'barrier-commit', routeId: 'chapter-1' }),
    ]);

    act(() => sendRuntimeMessage(runtimePort, sessionId, 'ACTIVE_INPUT_CANCELLED', undefined));
    await waitFor(() => expect(sentRuntimeMessages(runtimePort, 'ROUTE_NAVIGATE')).toHaveLength(1));
    expect(sentRuntimeMessages(runtimePort, 'ROUTE_NAVIGATE')[0].payload).toMatchObject({
      routeId: 'chapter-2',
      anchorId: 'unit-2',
    });
  });

  it('accepts an old-route deletion that arrives during the navigation barrier', async () => {
    const remove = vi.fn().mockResolvedValue(undefined);
    const runtimePort = installRuntimePort();
    renderReader(null, {
      adapter: 'routed',
      trust: 'interactive',
      initialStrokes: [routedStroke('barrier-delete', 'chapter-1')],
      onStrokesDelete: remove,
    });
    const sessionId = loadRuntime();
    act(() => sendRuntimeMessage(runtimePort, sessionId, 'READY', routedReadyPayload()));
    act(() => sendRuntimeMessage(runtimePort, sessionId, 'ROUTER_READY', { version: 1 }));
    await waitFor(() => expect(sentRuntimeMessages(runtimePort, 'ROUTE_NAVIGATE')).toHaveLength(1));
    const initial = sentRuntimeMessages(runtimePort, 'ROUTE_NAVIGATE')[0].payload as {
      requestId: string;
      epoch: number;
    };
    act(() => sendRuntimeMessage(runtimePort, sessionId, 'ROUTE_READY', {
      requestId: initial.requestId,
      epoch: initial.epoch,
      routeId: 'chapter-1',
      anchorId: 'unit-1',
    }));
    await waitFor(() => expect(screen.getByTestId('reader-status')).toHaveTextContent('已保存'));
    runtimePort.postMessage.mockClear();

    fireEvent.click(within(screen.getByTestId('toc-panel')).getByText('第二章'));
    act(() => sendRuntimeMessage(runtimePort, sessionId, 'STROKES_DELETE', {
      ids: ['barrier-delete'],
      routeId: 'chapter-1',
    }));
    expect(remove).toHaveBeenCalledWith(['barrier-delete'], 'doc', 'rev', 'body', undefined, 'chapter-1');

    act(() => sendRuntimeMessage(runtimePort, sessionId, 'ACTIVE_INPUT_CANCELLED', undefined));
    await waitFor(() => expect(sentRuntimeMessages(runtimePort, 'ROUTE_NAVIGATE')).toHaveLength(1));
  });

  it('flushes the old route progress that arrives during the navigation barrier', async () => {
    const progress = vi.fn().mockResolvedValue(undefined);
    const runtimePort = installRuntimePort();
    renderReader(null, { adapter: 'routed', trust: 'interactive', onProgress: progress });
    const sessionId = loadRuntime();
    act(() => sendRuntimeMessage(runtimePort, sessionId, 'READY', routedReadyPayload()));
    act(() => sendRuntimeMessage(runtimePort, sessionId, 'ROUTER_READY', { version: 1 }));
    await waitFor(() => expect(sentRuntimeMessages(runtimePort, 'ROUTE_NAVIGATE')).toHaveLength(1));
    const initial = sentRuntimeMessages(runtimePort, 'ROUTE_NAVIGATE')[0].payload as {
      requestId: string;
      epoch: number;
    };
    act(() => sendRuntimeMessage(runtimePort, sessionId, 'ROUTE_READY', {
      requestId: initial.requestId,
      epoch: initial.epoch,
      routeId: 'chapter-1',
      anchorId: 'unit-1',
    }));
    await waitFor(() => expect(screen.getByTestId('reader-status')).toHaveTextContent('已保存'));

    fireEvent.click(within(screen.getByTestId('toc-panel')).getByText('第二章'));
    act(() => sendRuntimeMessage(runtimePort, sessionId, 'PROGRESS', {
      anchorId: 'unit-1',
      routeId: 'chapter-1',
      epoch: initial.epoch,
      scrollY: 123,
      ratio: 0.12,
    }));
    act(() => sendRuntimeMessage(runtimePort, sessionId, 'ACTIVE_INPUT_CANCELLED', undefined));

    await waitFor(() => expect(sentRuntimeMessages(runtimePort, 'ROUTE_NAVIGATE')).toHaveLength(1));
    expect(progress).toHaveBeenCalledWith(expect.objectContaining({
      routeId: 'chapter-1',
      anchorId: 'unit-1',
      scrollY: 123,
      ratio: 0.12,
    }));
  });

  it('keeps routed safe mode readable without enabling navigation or body strokes', () => {
    const runtimePort = installRuntimePort();
    renderReader(null, { adapter: 'routed', trust: 'static' });
    const sessionId = loadRuntime();
    act(() => sendRuntimeMessage(runtimePort, sessionId, 'READY', routedReadyPayload()));
    act(() => sendRuntimeMessage(runtimePort, sessionId, 'ROUTER_READY', { version: 1 }));

    expect(screen.getByText(/动态导航.*正文书写|正文书写.*动态导航/)).toBeInTheDocument();
    expect(sentRuntimeMessages(runtimePort, 'ROUTE_NAVIGATE')).toHaveLength(0);
    expect(sentRuntimeMessages(runtimePort, 'LOAD_STROKES')).toHaveLength(0);
    expect(within(screen.getByTestId('toc-panel')).getByText('第二章')).toBeDisabled();
  });

  it('updates scroll progress without rerendering the reader in the same anchor', async () => {
    const onRender = vi.fn();
    const runtimePort = installRuntimePort();
    renderReader(null, { onRender });
    const sessionId = loadRuntime();

    await act(async () => {
      sendRuntimeMessage(runtimePort, sessionId, 'READY', {
        title: 'Reader fixture',
        outline: [],
        demos: [],
        mathCount: 0,
        canvasCount: 0,
      });
      await Promise.resolve();
    });
    await act(async () => {});
    onRender.mockClear();

    act(() => sendRuntimeMessage(runtimePort, sessionId, 'PROGRESS', {
      anchorId: null,
      scrollY: 100,
      ratio: 0.1,
    }));

    expect(screen.getByText('10%')).toBeInTheDocument();
    expect(onRender).not.toHaveBeenCalled();
  });

  it('keeps saved status and unsaved state idle during routine progress persistence', async () => {
    vi.useFakeTimers();
    let resolveProgress!: () => void;
    const onProgress = vi.fn(() => new Promise<void>((resolve) => {
      resolveProgress = resolve;
    }));
    const onUnsavedChange = vi.fn();
    const runtimePort = installRuntimePort();
    renderReader(null, { onProgress, onUnsavedChange });
    const sessionId = loadRuntime();

    act(() => sendRuntimeMessage(runtimePort, sessionId, 'READY', {
      title: 'Reader fixture',
      outline: [],
      demos: [],
      mathCount: 0,
      canvasCount: 0,
    }));
    expect(screen.getByTestId('reader-status')).toHaveTextContent('已保存');

    act(() => sendRuntimeMessage(runtimePort, sessionId, 'PROGRESS', {
      anchorId: null,
      scrollY: 100,
      ratio: 0.1,
    }));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(500);
    });

    expect(onProgress).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('reader-status')).toHaveTextContent('已保存');
    expect(onUnsavedChange).not.toHaveBeenCalled();

    await act(async () => {
      resolveProgress();
      await Promise.resolve();
    });
    expect(screen.getByTestId('reader-status')).toHaveTextContent('已保存');
    expect(onUnsavedChange).not.toHaveBeenCalled();
  });

  it('enables runtime diagnostics after readiness and ingests validated evidence', () => {
    const diagnostics = new DiagnosticsRecorder({
      environmentProvider: async () => ({}),
      scheduleFrame: () => () => undefined,
    });
    diagnostics.start();
    const runtimePort = installRuntimePort();
    renderReader(null, { diagnostics, diagnosticsRecording: true });
    const sessionId = loadRuntime();

    act(() => sendRuntimeMessage(runtimePort, sessionId, 'READY', {
      title: 'Reader fixture',
      outline: [],
      demos: [],
      mathCount: 0,
      canvasCount: 0,
      runtimeVersion: 'runtime-test',
    }));
    expect(runtimePort.postMessage).toHaveBeenCalledWith(expect.objectContaining({
      type: 'SET_DIAGNOSTICS',
      payload: { enabled: true },
    }));

    act(() => sendRuntimeMessage(runtimePort, sessionId, 'DIAGNOSTICS_EVENT', {
      at: 123,
      runtimeVersion: 'runtime-test',
      counters: { renderDraft: 3 },
    }));
    expect(diagnostics.getSnapshot().runtimeSnapshots.at(-1)?.counters?.renderDraft).toBe(3);
    diagnostics.stop();
  });

  it('reports pending and failed writes so PWA updates cannot interrupt them', async () => {
    let resolveWrite!: () => void;
    const write = new Promise<void>((resolve) => {
      resolveWrite = resolve;
    });
    const onUnsavedChange = vi.fn();
    const runtimePort = installRuntimePort();
    const { document, revision } = renderReader(null, {
      onStrokesCommit: () => write,
      onUnsavedChange,
    });
    const sessionId = loadRuntime();
    const now = new Date().toISOString();
    const stroke: Stroke = {
      id: 'pending-pwa-write',
      documentId: document.id,
      revisionId: revision.id,
      surface: 'body',
      tool: 'pen',
      color: '#112233',
      size: 3,
      opacity: 1,
      coordinateSpace: 'body-anchor-relative-v2',
      points: [{ x: 0.2, y: 10, pressure: 0.5, anchor: 'h1', anchorX: 0.2, anchorOffsetY: 0.1 }],
      createdAt: now,
      updatedAt: now,
    };

    act(() => sendRuntimeMessage(runtimePort, sessionId, 'STROKES_COMMIT', { strokes: [stroke] }));
    expect(onUnsavedChange).toHaveBeenLastCalledWith(true);

    await act(async () => {
      resolveWrite();
      await write;
    });
    expect(onUnsavedChange).toHaveBeenLastCalledWith(false);
  });

  it('shows document switching and loading failures in the reader notices', () => {
    renderReader('无法打开所选资料。');

    expect(screen.getByRole('alert')).toHaveTextContent('无法打开所选资料。');
  });

  it('opens the review workflow for the active document', () => {
    const openReview = vi.fn();
    renderReader(null, { onOpenReview: openReview });

    fireEvent.click(screen.getByRole('button', { name: '复习' }));
    expect(openReview).toHaveBeenCalledWith('doc');
  });

  it('opens diagnostics from the reader header', () => {
    const openDiagnostics = vi.fn();
    renderReader(null, { onOpenDiagnostics: openDiagnostics });

    fireEvent.click(screen.getByRole('button', { name: '打开真机诊断' }));
    expect(openDiagnostics).toHaveBeenCalledTimes(1);
  });

  it('confirms body annotation clearing and cancels through UI or Android back', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(false);
    const runtimePort = installRuntimePort();
    renderReader(null);
    const sessionId = loadRuntime();
    act(() => sendRuntimeMessage(runtimePort, sessionId, 'READY', {
      title: 'Reader fixture',
      outline: [],
      demos: [],
      mathCount: 0,
      canvasCount: 0,
    }));

    fireEvent.click(screen.getByRole('button', { name: '清空当前批注' }));
    let confirmation = screen.getByRole('dialog', { name: '清空正文批注' });
    expect(confirmation).toHaveTextContent('Reader fixture');
    expect(confirmation).toHaveTextContent('正文表面');
    expect(confirmation).toHaveTextContent('撤销');
    fireEvent.click(within(confirmation).getByRole('button', { name: '取消' }));
    expect(runtimePort.postMessage).not.toHaveBeenCalledWith(expect.objectContaining({ type: 'CLEAR' }));

    fireEvent.click(screen.getByRole('button', { name: '清空当前批注' }));
    const backEvent = new CustomEvent('studyhtml:back', { cancelable: true });
    act(() => window.dispatchEvent(backEvent));
    expect(backEvent.defaultPrevented).toBe(true);
    expect(screen.queryByRole('dialog', { name: '清空正文批注' })).not.toBeInTheDocument();
    expect(runtimePort.postMessage).not.toHaveBeenCalledWith(expect.objectContaining({ type: 'CLEAR' }));

    fireEvent.click(screen.getByRole('button', { name: '清空当前批注' }));
    confirmation = screen.getByRole('dialog', { name: '清空正文批注' });
    fireEvent.click(within(confirmation).getByRole('button', { name: '确认清空' }));
    act(() => sendRuntimeMessage(runtimePort, sessionId, 'ACTIVE_INPUT_CANCELLED', undefined));
    await waitFor(() => {
      expect(runtimePort.postMessage).toHaveBeenCalledWith({
        v: 1,
        sessionId,
        type: 'CLEAR',
        payload: { persisted: true, strokeIds: [] },
      });
      expect(screen.queryByRole('dialog', { name: '清空正文批注' })).not.toBeInTheDocument();
    });
  });

  it('waits for pending body writes before clearing and preserves strokes committed during deletion', async () => {
    const now = new Date().toISOString();
    const makeStroke = (id: string): Stroke => ({
      id,
      documentId: 'doc',
      revisionId: 'rev',
      surface: 'body',
      tool: 'pen',
      color: '#112233',
      size: 3,
      opacity: 1,
      coordinateSpace: 'body-anchor-relative-v2',
      points: [{ x: 0.2, y: 10, pressure: 0.5, anchor: 'h1', anchorX: 0.2, anchorOffsetY: 0.1 }],
      createdAt: now,
      updatedAt: now,
    });
    let resolveInitialWrite!: () => void;
    let resolveDelete!: () => void;
    let resolveConcurrentWrite!: () => void;
    const initialWrite = new Promise<void>((resolve) => { resolveInitialWrite = resolve; });
    const concurrentWrite = new Promise<void>((resolve) => { resolveConcurrentWrite = resolve; });
    const deletion = new Promise<void>((resolve) => { resolveDelete = resolve; });
    const commit = vi.fn()
      .mockImplementationOnce(() => initialWrite)
      .mockImplementationOnce(() => concurrentWrite);
    const remove = vi.fn(() => deletion);
    const runtimePort = installRuntimePort();
    renderReader(null, { onStrokesCommit: commit, onStrokesDelete: remove });
    const sessionId = loadRuntime();
    act(() => sendRuntimeMessage(runtimePort, sessionId, 'READY', {
      title: 'Reader fixture',
      outline: [],
      demos: [],
      mathCount: 0,
      canvasCount: 0,
    }));

    act(() => sendRuntimeMessage(runtimePort, sessionId, 'STROKES_COMMIT', {
      strokes: [makeStroke('pending-body-stroke')],
    }));
    fireEvent.click(screen.getByRole('button', { name: '清空当前批注' }));
    const confirmation = screen.getByRole('dialog', { name: '清空正文批注' });
    fireEvent.click(within(confirmation).getByRole('button', { name: '确认清空' }));
    act(() => sendRuntimeMessage(runtimePort, sessionId, 'ACTIVE_INPUT_CANCELLED', undefined));

    await waitFor(() => expect(runtimePort.postMessage).toHaveBeenCalledWith({
      v: 1,
      sessionId,
      type: 'CANCEL_ACTIVE_INPUT',
      payload: undefined,
    }));
    expect(remove).not.toHaveBeenCalled();
    await act(async () => {
      resolveInitialWrite();
      await initialWrite;
    });
    await waitFor(() => expect(remove).toHaveBeenCalledWith(['pending-body-stroke'], 'doc', 'rev', 'body'));

    act(() => sendRuntimeMessage(runtimePort, sessionId, 'STROKES_COMMIT', {
      strokes: [makeStroke('concurrent-body-stroke')],
    }));
    expect(commit).toHaveBeenCalledTimes(2);
    await act(async () => {
      resolveDelete();
      await deletion;
    });
    await waitFor(() => expect(runtimePort.postMessage).toHaveBeenCalledWith({
      v: 1,
      sessionId,
      type: 'CLEAR',
      payload: { persisted: true, strokeIds: ['pending-body-stroke'] },
    }));

    await act(async () => {
      resolveConcurrentWrite();
      await concurrentWrite;
    });
    expect(runtimePort.postMessage).not.toHaveBeenCalledWith(expect.objectContaining({
      type: 'SYNC_STROKES',
      payload: expect.objectContaining({ affectedIds: ['concurrent-body-stroke'] }),
    }));
  });

  it('confirms note-page clearing and preserves the existing undo path', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(false);
    const now = new Date().toISOString();
    const stroke: Stroke = {
      id: 'note-stroke',
      documentId: 'doc',
      revisionId: 'rev',
      surface: 'note',
      notePageId: 'doc:main',
      tool: 'pen',
      color: '#112233',
      size: 3,
      opacity: 1,
      coordinateSpace: 'note-fixed-canvas-v1',
      points: [{ x: 100, y: 100, pressure: 0.5 }],
      createdAt: now,
      updatedAt: now,
    };
    const remove = vi.fn().mockResolvedValue(undefined);
    installRuntimePort();
    renderReader(null, {
      initialStrokes: [stroke],
      onStrokesDelete: remove,
      settings: { mode: 'write' },
    });
    fireEvent.click(screen.getByTestId('surface-note'));
    fireEvent.click(screen.getByRole('button', { name: '清空当前批注' }));

    let confirmation = screen.getByRole('dialog', { name: '清空笔记批注' });
    expect(confirmation).toHaveTextContent('通用笔记');
    expect(confirmation).toHaveTextContent('撤销');
    fireEvent.click(within(confirmation).getByRole('button', { name: '取消' }));
    expect(remove).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: '清空当前批注' }));
    confirmation = screen.getByRole('dialog', { name: '清空笔记批注' });
    fireEvent.click(within(confirmation).getByRole('button', { name: '确认清空' }));
    await waitFor(() => {
      expect(remove).toHaveBeenCalledWith(['note-stroke'], 'doc', 'rev', 'note', 'doc:main');
    });
    await waitFor(() => expect(screen.getByRole('button', { name: '撤销' })).toBeEnabled());
  });

  it('keeps note clearing busy until persistence settles and ignores duplicate confirmation', async () => {
    const now = new Date().toISOString();
    const stroke: Stroke = {
      id: 'note-stroke',
      documentId: 'doc',
      revisionId: 'rev',
      surface: 'note',
      notePageId: 'doc:main',
      tool: 'pen',
      color: '#112233',
      size: 3,
      opacity: 1,
      coordinateSpace: 'note-fixed-canvas-v1',
      points: [{ x: 100, y: 100, pressure: 0.5 }],
      createdAt: now,
      updatedAt: now,
    };
    let resolveDelete!: () => void;
    const deletion = new Promise<void>((resolve) => { resolveDelete = resolve; });
    const remove = vi.fn(() => deletion);
    installRuntimePort();
    renderReader(null, {
      initialStrokes: [stroke],
      onStrokesDelete: remove,
      settings: { mode: 'write' },
    });
    fireEvent.click(screen.getByTestId('surface-note'));
    fireEvent.click(screen.getByRole('button', { name: '清空当前批注' }));
    const confirmation = screen.getByRole('dialog', { name: '清空笔记批注' });
    const confirmButton = within(confirmation).getByRole('button', { name: '确认清空' });
    fireEvent.click(confirmButton);
    fireEvent.click(confirmButton);

    await waitFor(() => expect(remove).toHaveBeenCalledTimes(1));
    expect(confirmButton).toBeDisabled();
    expect(confirmation).toHaveTextContent('正在清空');
    expect(within(confirmation).getByRole('button', { name: '取消' })).toBeDisabled();
    const backEvent = new CustomEvent('studyhtml:back', { cancelable: true });
    act(() => window.dispatchEvent(backEvent));
    expect(backEvent.defaultPrevented).toBe(true);
    expect(confirmation).toBeInTheDocument();

    resolveDelete();
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: '清空笔记批注' })).not.toBeInTheDocument();
    });
  });

  it('cancels an active note draft when clearing so a later pointer-up cannot recreate it', async () => {
    const now = new Date().toISOString();
    const stroke: Stroke = {
      id: 'saved-note-stroke',
      documentId: 'doc',
      revisionId: 'rev',
      surface: 'note',
      notePageId: 'doc:main',
      tool: 'pen',
      color: '#112233',
      size: 3,
      opacity: 1,
      coordinateSpace: 'note-fixed-canvas-v1',
      points: [{ x: 100, y: 100, pressure: 0.5 }],
      createdAt: now,
      updatedAt: now,
    };
    const commit = vi.fn().mockResolvedValue(undefined);
    const remove = vi.fn().mockResolvedValue(undefined);
    installRuntimePort();
    renderReader(null, {
      initialStrokes: [stroke],
      onStrokesCommit: commit,
      onStrokesDelete: remove,
      settings: { mode: 'write' },
    });
    fireEvent.click(screen.getByTestId('surface-note'));
    const svg = document.querySelector('.note-canvas') as SVGSVGElement;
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
    fireEvent(svg, notePointerEvent('pointerdown'));
    fireEvent.click(screen.getByRole('button', { name: '清空当前批注' }));
    fireEvent.click(within(screen.getByRole('dialog', { name: '清空笔记批注' })).getByRole('button', { name: '确认清空' }));
    fireEvent(svg, notePointerEvent('pointerup'));

    await waitFor(() => {
      expect(remove).toHaveBeenCalledWith(['saved-note-stroke'], 'doc', 'rev', 'note', 'doc:main');
    });
    expect(commit).not.toHaveBeenCalled();
    expect(document.querySelectorAll('.note-canvas [data-stroke-id]')).toHaveLength(0);
  });

  it('shows body clearing failures without clearing runtime history and allows retry', async () => {
    const now = new Date().toISOString();
    const stroke: Stroke = {
      id: 'body-stroke',
      documentId: 'doc',
      revisionId: 'rev',
      surface: 'body',
      tool: 'pen',
      color: '#112233',
      size: 3,
      opacity: 1,
      coordinateSpace: 'body-anchor-relative-v2',
      points: [{ x: 0.2, y: 10, pressure: 0.5, anchor: 'h1', anchorX: 0.2, anchorOffsetY: 0.1 }],
      createdAt: now,
      updatedAt: now,
    };
    const remove = vi.fn()
      .mockRejectedValueOnce(new Error('正文清空事务失败，请重试。'))
      .mockResolvedValueOnce(undefined);
    const runtimePort = installRuntimePort();
    renderReader(null, { initialStrokes: [stroke], onStrokesDelete: remove });
    const sessionId = loadRuntime();
    act(() => sendRuntimeMessage(runtimePort, sessionId, 'READY', {
      title: 'Reader fixture',
      outline: [],
      demos: [],
      mathCount: 0,
      canvasCount: 0,
    }));
    fireEvent.click(screen.getByRole('button', { name: '清空当前批注' }));
    let confirmation = screen.getByRole('dialog', { name: '清空正文批注' });
    fireEvent.click(within(confirmation).getByRole('button', { name: '确认清空' }));
    act(() => sendRuntimeMessage(runtimePort, sessionId, 'ACTIVE_INPUT_CANCELLED', undefined));

    expect(await within(confirmation).findByRole('alert')).toHaveTextContent('清空正文批注失败，请重试。');
    expect(runtimePort.postMessage).not.toHaveBeenCalledWith(expect.objectContaining({ type: 'CLEAR' }));
    await waitFor(() => expect(within(confirmation).getByRole('button', { name: '确认清空' })).toBeEnabled());
    fireEvent.click(within(confirmation).getByRole('button', { name: '确认清空' }));
    act(() => sendRuntimeMessage(runtimePort, sessionId, 'ACTIVE_INPUT_CANCELLED', undefined));
    await waitFor(() => expect(remove).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(runtimePort.postMessage).toHaveBeenCalledWith({
      v: 1,
      sessionId,
      type: 'CLEAR',
      payload: { persisted: true, strokeIds: ['body-stroke'] },
    }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: '清空正文批注' })).not.toBeInTheDocument();
    });
    expect(remove).toHaveBeenCalledTimes(2);
    expect(runtimePort.postMessage).toHaveBeenCalledWith({
      v: 1,
      sessionId,
      type: 'CLEAR',
      payload: { persisted: true, strokeIds: ['body-stroke'] },
    });
  });

  it('revalidates the note page before clearing a confirmed snapshot', () => {
    vi.spyOn(window, 'confirm').mockReturnValue(false);
    const now = new Date().toISOString();
    const pages: NotePage[] = [
      {
        id: 'doc:main',
        documentId: 'doc',
        revisionId: 'rev',
        anchorId: null,
        title: '通用笔记',
        logicalWidth: 980,
        logicalHeight: 1400,
        createdAt: now,
        updatedAt: now,
      },
      {
        id: 'doc:note:two',
        documentId: 'doc',
        revisionId: 'rev',
        anchorId: 'two',
        title: '第二章',
        logicalWidth: 980,
        logicalHeight: 1400,
        createdAt: now,
        updatedAt: now,
      },
    ];
    const makeStroke = (id: string, notePageId: string): Stroke => ({
      id,
      documentId: 'doc',
      revisionId: 'rev',
      surface: 'note',
      notePageId,
      tool: 'pen',
      color: '#112233',
      size: 3,
      opacity: 1,
      coordinateSpace: 'note-fixed-canvas-v1',
      points: [{ x: 100, y: 100, pressure: 0.5 }],
      createdAt: now,
      updatedAt: now,
    });
    const remove = vi.fn().mockResolvedValue(undefined);
    installRuntimePort();
    renderReader(null, {
      initialNotePages: pages,
      initialNotePageId: 'doc:main',
      initialStrokes: [makeStroke('main-stroke', 'doc:main'), makeStroke('other-stroke', 'doc:note:two')],
      onStrokesDelete: remove,
      settings: { mode: 'write' },
    });
    fireEvent.click(screen.getByTestId('surface-note'));
    fireEvent.click(screen.getByRole('button', { name: '清空当前批注' }));
    const confirmation = screen.getByRole('dialog', { name: '清空笔记批注' });
    fireEvent.change(screen.getByTestId('note-page-select'), { target: { value: 'doc:note:two' } });
    fireEvent.click(within(confirmation).getByRole('button', { name: '确认清空' }));

    expect(within(confirmation).getByRole('alert')).toHaveTextContent('笔记页已切换');
    expect(remove).not.toHaveBeenCalled();
  });

  it('shows note clearing failures in the reader and allows another clear attempt', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(false);
    const now = new Date().toISOString();
    const stroke: Stroke = {
      id: 'note-stroke',
      documentId: 'doc',
      revisionId: 'rev',
      surface: 'note',
      notePageId: 'doc:main',
      tool: 'pen',
      color: '#112233',
      size: 3,
      opacity: 1,
      coordinateSpace: 'note-fixed-canvas-v1',
      points: [{ x: 100, y: 100, pressure: 0.5 }],
      createdAt: now,
      updatedAt: now,
    };
    const remove = vi.fn().mockRejectedValue(new Error('清空事务失败，请重试。'));
    installRuntimePort();
    renderReader(null, {
      initialStrokes: [stroke],
      onStrokesDelete: remove,
      settings: { mode: 'write' },
    });
    fireEvent.click(screen.getByTestId('surface-note'));
    fireEvent.click(screen.getByRole('button', { name: '清空当前批注' }));
    fireEvent.click(within(screen.getByRole('dialog', { name: '清空笔记批注' })).getByRole('button', { name: '确认清空' }));

    expect(await within(screen.getByRole('dialog', { name: '清空笔记批注' })).findByRole('alert'))
      .toHaveTextContent('清空笔记批注失败，请重试。');
    expect(screen.getByTestId('reader-status')).toHaveTextContent('保存失败');
    fireEvent.click(screen.getByRole('button', { name: '清空当前批注' }));
    expect(screen.getByRole('dialog', { name: '清空笔记批注' })).toBeInTheDocument();
  });

  it('keeps later in-flight body strokes when an earlier write fails', async () => {
    let rejectFirst!: (reason: Error) => void;
    let resolveSecond!: () => void;
    const firstWrite = new Promise<void>((_resolve, reject) => {
      rejectFirst = reject;
    });
    const secondWrite = new Promise<void>((resolve) => {
      resolveSecond = resolve;
    });
    const onStrokesCommit = vi.fn()
      .mockImplementationOnce(() => firstWrite)
      .mockImplementationOnce(() => secondWrite);
    const runtimePort = installRuntimePort();
    const { document, revision } = renderReader(null, { onStrokesCommit });
    const sessionId = loadRuntime();

    const now = new Date().toISOString();
    const makeStroke = (id: string): Stroke => ({
      id,
      documentId: document.id,
      revisionId: revision.id,
      surface: 'body',
      tool: 'pen',
      color: '#112233',
      size: 3,
      opacity: 1,
      coordinateSpace: 'body-anchor-relative-v2',
      points: [{ x: 0.2, y: 10, pressure: 0.5, anchor: 'h1', anchorX: 0.2, anchorOffsetY: 0.1 }],
      createdAt: now,
      updatedAt: now,
    });
    const sendCommit = (stroke: Stroke) => runtimePort.onmessage?.({
      data: {
        v: 1,
        sessionId,
        type: 'STROKES_COMMIT',
        payload: { strokes: [stroke] },
      },
    } as MessageEvent);

    act(() => {
      sendCommit(makeStroke('first'));
      sendCommit(makeStroke('second'));
    });
    await act(async () => {
      rejectFirst(new Error('first write failed'));
      await firstWrite.catch(() => undefined);
    });

    await waitFor(() => {
      const loadMessages = runtimePort.postMessage.mock.calls
        .map(([message]) => message as {
          type?: string;
          payload?: { strokes?: Stroke[]; affectedIds?: string[] };
        })
        .filter((message) => message.type === 'SYNC_STROKES');
      expect(loadMessages.at(-1)?.payload?.strokes?.map((stroke) => stroke.id)).toEqual(['second']);
      expect(loadMessages.at(-1)?.payload?.affectedIds).toEqual(['first']);
    });
    await act(async () => {
      resolveSecond();
      await secondWrite;
    });
  });

  it('ignores a stale body commit failure after a newer redo succeeds', async () => {
    let rejectFirst!: (reason: Error) => void;
    let resolveRedo!: () => void;
    const firstWrite = new Promise<void>((_resolve, reject) => {
      rejectFirst = reject;
    });
    const redoWrite = new Promise<void>((resolve) => {
      resolveRedo = resolve;
    });
    const onStrokesCommit = vi.fn()
      .mockImplementationOnce(() => firstWrite)
      .mockImplementationOnce(() => redoWrite);
    const runtimePort = installRuntimePort();
    const { document, revision } = renderReader(null, {
      onStrokesCommit,
      onStrokesDelete: async () => undefined,
    });
    const sessionId = loadRuntime();
    const now = new Date().toISOString();
    const stroke: Stroke = {
      id: 'stroke',
      documentId: document.id,
      revisionId: revision.id,
      surface: 'body',
      tool: 'pen',
      color: '#112233',
      size: 3,
      opacity: 1,
      coordinateSpace: 'body-anchor-relative-v2',
      points: [{ x: 0.2, y: 10, pressure: 0.5, anchor: 'h1', anchorX: 0.2, anchorOffsetY: 0.1 }],
      createdAt: now,
      updatedAt: now,
    };

    act(() => {
      sendRuntimeMessage(runtimePort, sessionId, 'STROKES_COMMIT', { strokes: [stroke] });
      sendRuntimeMessage(runtimePort, sessionId, 'STROKES_DELETE', { ids: [stroke.id] });
      sendRuntimeMessage(runtimePort, sessionId, 'STROKES_COMMIT', { strokes: [stroke] });
    });
    await act(async () => {
      rejectFirst(new Error('stale commit failed'));
      await firstWrite.catch(() => undefined);
      resolveRedo();
      await redoWrite;
    });

    const syncMessages = runtimePort.postMessage.mock.calls
      .map(([message]) => message as { type?: string })
      .filter((message) => message.type === 'SYNC_STROKES');
    expect(syncMessages).toHaveLength(0);
  });

  it('revokes communication after runtime destruction without reissuing credentials', () => {
    const runtimePort = installRuntimePort();
    renderReader(null);
    loadRuntime();
    const iframe = screen.getByTestId('reader-frame') as HTMLIFrameElement;
    const postMessage = vi.mocked(iframe.contentWindow!.postMessage);
    postMessage.mockClear();

    unloadRuntime(iframe);
    fireEvent.load(iframe);

    expect(runtimePort.close).toHaveBeenCalledTimes(1);
    expect(runtimePort.createChannel).toHaveBeenCalledTimes(1);
    expect(postMessage).not.toHaveBeenCalled();
    expect(screen.getByRole('alert')).toHaveTextContent('非预期导航');
  });

  it('rejects a runtime hello after the handshake timeout', () => {
    vi.useFakeTimers();
    const runtimePort = installRuntimePort();
    renderReader(null);
    const iframe = screen.getByTestId('reader-frame') as HTMLIFrameElement;
    const postMessage = vi.spyOn(iframe.contentWindow!, 'postMessage').mockImplementation(() => undefined);

    fireEvent.load(iframe);
    act(() => vi.advanceTimersByTime(3000));
    expect(screen.getByRole('alert')).toHaveTextContent('握手失败');
    sendRuntimeHello(iframe);

    expect(runtimePort.createChannel).not.toHaveBeenCalled();
    expect(postMessage).not.toHaveBeenCalled();
  });

  it('keeps a confirmed duplicate load on the existing channel without reissuing credentials', () => {
    const runtimePort = installRuntimePort();
    renderReader(null);
    loadRuntime();
    const iframe = screen.getByTestId('reader-frame') as HTMLIFrameElement;
    const postMessage = vi.mocked(iframe.contentWindow!.postMessage);
    postMessage.mockClear();

    fireEvent.load(iframe);
    sendRuntimeHello(iframe);
    const challenge = runtimePort.postMessage.mock.calls.find(([message]) =>
      (message as { type?: string }).type === 'CONFIRM_DOCUMENT',
    )?.[0] as { payload?: { challenge?: string } } | undefined;
    expect(challenge?.payload?.challenge).toMatch(/^[a-z0-9-]{12,}$/i);
    act(() => sendRuntimeMessage(runtimePort, runtimeBootstrap(iframe).sessionId, 'DOCUMENT_CONFIRMED', {
      challenge: challenge!.payload!.challenge,
    }));

    expect(runtimePort.close).not.toHaveBeenCalled();
    expect(runtimePort.createChannel).toHaveBeenCalledTimes(1);
    expect(postMessage).not.toHaveBeenCalled();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('revokes the existing channel when a later load cannot confirm the old document', () => {
    vi.useFakeTimers();
    const runtimePort = installRuntimePort();
    renderReader(null);
    loadRuntime();
    const iframe = screen.getByTestId('reader-frame') as HTMLIFrameElement;
    const postMessage = vi.mocked(iframe.contentWindow!.postMessage);
    postMessage.mockClear();

    fireEvent.load(iframe);
    expect(runtimePort.postMessage).toHaveBeenCalledWith(expect.objectContaining({ type: 'CONFIRM_DOCUMENT' }));
    act(() => vi.advanceTimersByTime(1000));

    expect(runtimePort.close).toHaveBeenCalledTimes(1);
    sendRuntimeHello(iframe);
    expect(runtimePort.createChannel).toHaveBeenCalledTimes(1);
    expect(postMessage).not.toHaveBeenCalled();
    expect(screen.getByRole('alert')).toHaveTextContent('非预期导航');
  });

  it('closes the handshake if a second load happens before the runtime hello', () => {
    const runtimePort = installRuntimePort();
    renderReader(null);
    const iframe = screen.getByTestId('reader-frame') as HTMLIFrameElement;
    const postMessage = vi.spyOn(iframe.contentWindow!, 'postMessage').mockImplementation(() => undefined);

    fireEvent.load(iframe);
    fireEvent.load(iframe);
    sendRuntimeHello(iframe);

    expect(runtimePort.createChannel).not.toHaveBeenCalled();
    expect(postMessage).not.toHaveBeenCalled();
    expect(screen.getByRole('alert')).toHaveTextContent('非预期导航');
  });

  it('cancels final-save preparation while a note draft is still active', async () => {
    const ref = createRef<ReaderPageHandle>();
    const onStrokesCommit = vi.fn().mockResolvedValue(undefined);
    installRuntimePort();
    renderReader(null, {
      readerRef: ref,
      settings: { mode: 'write' },
      onStrokesCommit,
    });
    fireEvent.click(screen.getByTestId('surface-note'));
    const svg = document.querySelector('.note-canvas') as SVGSVGElement;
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
    fireEvent(svg, notePointerEvent('pointerdown'));

    await expect(ref.current!.prepareFinalSave()).rejects.toThrow('请先完成当前笔记笔划');
    expect(onStrokesCommit).not.toHaveBeenCalled();
  });

  it('reports an active body draft without committing or locking it during final-save preparation', async () => {
    const runtimePort = installRuntimePort();
    const ref = createRef<ReaderPageHandle>();
    renderReader(null, { readerRef: ref });
    const sessionId = loadRuntime();
    act(() => sendRuntimeMessage(runtimePort, sessionId, 'READY', {
      title: 'Reader fixture',
      outline: [],
      demos: [],
      mathCount: 0,
      canvasCount: 0,
    }));

    const preparation = ref.current!.prepareFinalSave();
    const rejection = expect(preparation).rejects.toThrow('请先完成正文笔划');
    expect(runtimePort.postMessage).toHaveBeenCalledWith({
      v: 1,
      sessionId,
      type: 'PREPARE_UPDATE',
      payload: undefined,
    });
    act(() => sendRuntimeMessage(runtimePort, sessionId, 'UPDATE_PREPARED', { activeInput: true }));
    await rejection;
  });

  it('drains the latest progress before completing final-save preparation', async () => {
    const runtimePort = installRuntimePort();
    const ref = createRef<ReaderPageHandle>();
    const onProgress = vi.fn().mockResolvedValue(undefined);
    renderReader(null, { readerRef: ref, onProgress });
    const sessionId = loadRuntime();
    act(() => sendRuntimeMessage(runtimePort, sessionId, 'READY', {
      title: 'Reader fixture',
      outline: [],
      demos: [],
      mathCount: 0,
      canvasCount: 0,
    }));

    const preparation = ref.current!.prepareFinalSave();
    act(() => {
      sendRuntimeMessage(runtimePort, sessionId, 'PROGRESS', {
        anchorId: null,
        scrollY: 720,
        ratio: 0.4,
      });
      sendRuntimeMessage(runtimePort, sessionId, 'UPDATE_PREPARED', { activeInput: false });
    });
    await preparation;

    expect(onProgress).toHaveBeenCalledWith(expect.objectContaining({
      documentId: 'doc',
      revisionId: 'rev',
      scrollY: 720,
      ratio: 0.4,
    }));
    onProgress.mockClear();
    act(() => sendRuntimeMessage(runtimePort, sessionId, 'PROGRESS', {
      anchorId: null,
      scrollY: 900,
      ratio: 0.5,
    }));
    await new Promise((resolve) => setTimeout(resolve, 550));
    expect(onProgress).not.toHaveBeenCalled();
    act(() => ref.current!.cancelFinalSavePreparation());
    expect(runtimePort.postMessage).toHaveBeenCalledWith({
      v: 1,
      sessionId,
      type: 'CANCEL_UPDATE_PREPARATION',
      payload: undefined,
    });
  });

  it('ignores a stale note commit failure after a newer redo succeeds', async () => {
    let rejectFirst!: (reason: Error) => void;
    let resolveRedo!: () => void;
    const firstWrite = new Promise<void>((_resolve, reject) => {
      rejectFirst = reject;
    });
    const redoWrite = new Promise<void>((resolve) => {
      resolveRedo = resolve;
    });
    const onStrokesCommit = vi.fn()
      .mockImplementationOnce(() => firstWrite)
      .mockImplementationOnce(() => redoWrite);
    installRuntimePort();
    renderReader(null, {
      settings: { mode: 'write' },
      onStrokesCommit,
      onStrokesDelete: async () => undefined,
    });
    fireEvent.click(screen.getByTestId('surface-note'));
    const svg = document.querySelector('.note-canvas') as SVGSVGElement;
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
    fireEvent(svg, notePointerEvent('pointerdown'));
    fireEvent(svg, notePointerEvent('pointerup'));
    fireEvent.click(screen.getByRole('button', { name: '撤销' }));
    fireEvent.click(screen.getByRole('button', { name: '重做' }));

    await act(async () => {
      rejectFirst(new Error('stale note commit failed'));
      await firstWrite.catch(() => undefined);
      resolveRedo();
      await redoWrite;
    });

    expect(document.querySelectorAll('.note-canvas [data-stroke-id]')).toHaveLength(1);
  });

  it('does not requeue stale progress after a newer position saves', async () => {
    vi.useFakeTimers();
    let rejectFirst!: (reason: Error) => void;
    let resolveSecond!: () => void;
    const firstWrite = new Promise<void>((_resolve, reject) => {
      rejectFirst = reject;
    });
    const secondWrite = new Promise<void>((resolve) => {
      resolveSecond = resolve;
    });
    const onProgress = vi.fn()
      .mockImplementationOnce(() => firstWrite)
      .mockImplementationOnce(() => secondWrite);
    const onBack = vi.fn();
    const runtimePort = installRuntimePort();
    renderReader(null, { onProgress, onBack });
    const sessionId = loadRuntime();

    act(() => sendRuntimeMessage(runtimePort, sessionId, 'PROGRESS', {
      anchorId: null,
      scrollY: 100,
      ratio: 0.1,
    }));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(500);
    });
    expect(onProgress).toHaveBeenCalledTimes(1);

    act(() => sendRuntimeMessage(runtimePort, sessionId, 'PROGRESS', {
      anchorId: null,
      scrollY: 200,
      ratio: 0.2,
    }));
    await act(async () => {
      rejectFirst(new Error('first progress failed'));
      await firstWrite.catch(() => undefined);
    });
    expect(onProgress).toHaveBeenCalledTimes(2);
    await act(async () => {
      resolveSecond();
      await secondWrite;
    });

    fireEvent.click(screen.getByRole('button', { name: '返回资料库' }));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(500);
    });

    expect(onProgress).toHaveBeenCalledTimes(2);
    expect(onProgress.mock.calls[1][0]).toMatchObject({ scrollY: 200, ratio: 0.2 });
    expect(onBack).toHaveBeenCalledTimes(1);
  });

  it('serializes concurrent progress flushes so an older failure cannot requeue stale progress', async () => {
    vi.useFakeTimers();
    let rejectFirst!: (reason: Error) => void;
    let resolveSecond!: () => void;
    const firstWrite = new Promise<void>((_resolve, reject) => {
      rejectFirst = reject;
    });
    const secondWrite = new Promise<void>((resolve) => {
      resolveSecond = resolve;
    });
    const onProgress = vi.fn()
      .mockImplementationOnce(() => firstWrite)
      .mockImplementationOnce(() => secondWrite);
    const onBack = vi.fn();
    const runtimePort = installRuntimePort();
    renderReader(null, { onProgress, onBack });
    const sessionId = loadRuntime();

    act(() => sendRuntimeMessage(runtimePort, sessionId, 'PROGRESS', {
      anchorId: null,
      scrollY: 100,
      ratio: 0.1,
    }));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(500);
    });
    expect(onProgress).toHaveBeenCalledTimes(1);

    act(() => sendRuntimeMessage(runtimePort, sessionId, 'PROGRESS', {
      anchorId: null,
      scrollY: 200,
      ratio: 0.2,
    }));
    fireEvent(window, new Event('pagehide'));
    act(() => sendRuntimeMessage(runtimePort, sessionId, 'PROGRESS', {
      anchorId: null,
      scrollY: 300,
      ratio: 0.3,
    }));
    await act(async () => {
      resolveSecond();
      await secondWrite;
      rejectFirst(new Error('older progress failed'));
      await firstWrite.catch(() => undefined);
    });

    fireEvent.click(screen.getByRole('button', { name: '返回资料库' }));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000);
    });

    expect(onProgress).toHaveBeenCalledTimes(2);
    expect(onProgress.mock.calls[1][0]).toMatchObject({ scrollY: 300, ratio: 0.3 });
    expect(onBack).toHaveBeenCalledTimes(1);
  });

  it('keeps a note write failure visible when the iframe becomes ready', async () => {
    const onStrokesCommit = vi.fn().mockRejectedValue(new Error('note write failed'));
    const runtimePort = installRuntimePort();
    renderReader(null, { onStrokesCommit, settings: { mode: 'write' } });
    const sessionId = loadRuntime();
    const svg = document.querySelector('.note-canvas') as SVGSVGElement;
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
    await act(async () => {
      fireEvent(svg, notePointerEvent('pointerdown'));
      fireEvent(svg, notePointerEvent('pointerup'));
      await Promise.resolve();
    });
    expect(screen.getByTestId('reader-status')).toHaveTextContent('保存失败');

    act(() => sendRuntimeMessage(runtimePort, sessionId, 'READY', {
      title: 'Reader fixture',
      outline: [],
      demos: [],
      mathCount: 0,
      canvasCount: 0,
    }));

    expect(screen.getByTestId('reader-status')).toHaveTextContent('保存失败');
  });

  it('waits for runtime readiness before showing orphan note-page warnings', () => {
    const now = new Date().toISOString();
    const runtimePort = installRuntimePort();
    renderReader(null, {
      initialNotePages: [{
        id: 'doc:note:missing',
        documentId: 'doc',
        revisionId: 'rev',
        anchorId: 'missing',
        title: 'Missing chapter',
        logicalWidth: 980,
        logicalHeight: 1400,
        createdAt: now,
        updatedAt: now,
      }],
    });

    expect(screen.queryByText(/当前目录未匹配的笔记页/)).not.toBeInTheDocument();
    const sessionId = loadRuntime();
    act(() => sendRuntimeMessage(runtimePort, sessionId, 'READY', {
      title: 'Reader fixture',
      outline: [],
      demos: [],
      mathCount: 0,
      canvasCount: 0,
    }));
    expect(screen.getByText(/当前目录未匹配的笔记页/)).toBeInTheDocument();
  });
});
