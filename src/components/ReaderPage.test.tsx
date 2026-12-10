import { createRef, Profiler, type Ref } from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AnnotationSurface, DocumentRevision, NotePage, ReadingProgress, ReaderSettings, Stroke, StudyDocument } from '../core/types';
import { DiagnosticsRecorder } from '../diagnostics/recorder';
import { ReaderPage, type ReaderPageHandle } from './ReaderPage';

afterEach(() => {
  cleanup();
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
    ) => Promise<void>;
    onProgress?: (progress: ReadingProgress) => Promise<void>;
    onUnsavedChange?: (unsaved: boolean) => void;
    onBack?: () => void;
    onOpenReview?: (documentId: string) => void;
    onOpenDiagnostics?: () => void;
    onRender?: () => void;
    initialStrokes?: Stroke[];
    initialNotePages?: NotePage[];
    settings?: Partial<ReaderSettings>;
    diagnostics?: DiagnosticsRecorder;
    diagnosticsRecording?: boolean;
    readerRef?: Ref<ReaderPageHandle>;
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
    adapter: 'generic',
    annotationMode: 'anchored',
    course: '未分类',
    compatibilityNotes: [],
    trust: 'static',
    externalResources: [],
    stats: { headings: 1, demos: 0, canvases: 0, svgs: 0, scripts: 0 },
  };
  const revision: DocumentRevision = {
    id: 'rev',
    documentId: 'doc',
    hash: 'hash',
    html: '<main><h1>Reader fixture</h1></main>',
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
      onEnsureNotePages={async () => notePages}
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
