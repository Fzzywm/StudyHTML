// @ts-expect-error jsdom is installed locally but does not ship TypeScript declarations.
import { JSDOM } from 'jsdom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { runtimeSource } from './runtime-source';

type RuntimeMessage = {
  v: number;
  sessionId: string;
  type: string;
  payload?: unknown;
};

const cleanups: Array<() => void> = [];

afterEach(() => {
  while (cleanups.length) cleanups.pop()!();
  vi.useRealTimers();
});

function makeStroke(id: string) {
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
    points: [{ x: 0.2, y: 20, pressure: 0.5 }],
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
}

async function waitFor(predicate: () => boolean, label: string): Promise<void> {
  const deadline = Date.now() + 2000;
  while (Date.now() < deadline) {
    if (predicate()) return;
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  throw new Error(`Timed out waiting for ${label}`);
}

function dispatchPointer(dom: InstanceType<typeof JSDOM>, type: string, selector = 'main'): void {
  const event = new dom.window.MouseEvent(type, {
    bubbles: true,
    cancelable: true,
    clientX: 40,
    clientY: 30,
  });
  Object.defineProperties(event, {
    pointerId: { value: 1 },
    pointerType: { value: 'pen' },
    pressure: { value: 0.5 },
    isPrimary: { value: true },
  });
  dom.window.document.querySelector(selector)!.dispatchEvent(event);
}

function makeRoutedStroke(id: string, routeId: string, anchorId: string) {
  return {
    id,
    documentId: 'doc',
    revisionId: 'rev',
    surface: 'body',
    routeId,
    tool: 'pen',
    color: '#112233',
    size: 3,
    opacity: 1,
    coordinateSpace: 'body-anchor-relative-v2',
    points: [{ x: 0.2, y: 20, pressure: 0.5, anchor: anchorId, anchorX: 0.2, anchorY: 20 }],
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
}

type RoutedManifest = {
  version: number;
  initialRouteId: string;
  rootSelector: string;
  items: Array<{
    id: string;
    routeId: string;
    title: string;
    level: number;
    targetId?: string;
  }>;
};

const routedManifest: RoutedManifest = {
  version: 1,
  initialRouteId: 'chapter-1',
  rootSelector: '#main-content',
  items: [
    { id: 'unit-chapter-1', routeId: 'chapter-1', title: '第一章', level: 1, targetId: 'chapter-1-content' },
    { id: 'unit-chapter-2', routeId: 'chapter-2', title: '第二章', level: 1, targetId: 'chapter-2-content' },
    { id: 'unit-chapter-3', routeId: 'chapter-3', title: '第三章', level: 1, targetId: 'chapter-3-content' },
  ],
};

class TestResizeObserver {
  static instances: TestResizeObserver[] = [];
  observed: Element[] = [];
  disconnectCalls = 0;

  constructor(_callback: ResizeObserverCallback) {
    TestResizeObserver.instances.push(this);
  }

  observe(element: Element) {
    this.observed.push(element);
  }

  unobserve() {}

  disconnect() {
    this.disconnectCalls += 1;
  }
}

async function startRuntime(options: {
  contentHtml?: string;
  bootstrap?: Record<string, unknown>;
  interactive?: boolean;
  resizeObserver?: boolean;
  beforeEval?: (dom: InstanceType<typeof JSDOM>) => void;
} = {}) {
  const dom = new JSDOM(
    '<!doctype html><title>Runtime fixture</title>' +
      (options.contentHtml || '<main><p>Body</p></main>') +
      '<script id="studyhtml-bootstrap" type="application/json"></script>',
    { runScripts: 'dangerously', pretendToBeVisual: true, url: 'https://document.test/' },
  );
  if (options.resizeObserver) {
    dom.window.ResizeObserver = TestResizeObserver as unknown as typeof ResizeObserver;
  }
  dom.window.HTMLElement.prototype.getClientRects = function () {
    return this.id ? [{} as DOMRect] : [];
  };
  dom.window.scrollTo = vi.fn();
  options.beforeEval?.(dom);
  const sessionId = 'runtime-session';
  const nonce = 'runtime-nonce-123';
  dom.window.document.getElementById('studyhtml-bootstrap')!.textContent = JSON.stringify({
    sessionId,
    nonce,
    documentId: 'doc',
    revisionId: 'rev',
    parentOrigin: 'https://app.test',
    adapter: 'generic',
    title: 'Runtime fixture',
    interactive: options.interactive || false,
    outline: [],
    bodyStrokeAnchorIds: [],
    adapterPlan: { rootSelector: 'main', annotationMode: 'fixed' },
    settings: { mode: 'write', tool: 'pen', bodyLogicalWidth: 980 },
    ...options.bootstrap,
  });

  const channel = new MessageChannel();
  const messages: RuntimeMessage[] = [];
  channel.port1.onmessage = (event) => messages.push(event.data as RuntimeMessage);
  cleanups.push(() => {
    channel.port1.close();
    channel.port2.close();
    dom.window.close();
  });

  dom.window.eval(runtimeSource);
  dom.window.dispatchEvent(new dom.window.MessageEvent('message', {
    source: dom.window,
    origin: 'https://app.test',
    data: { type: 'STUDYHTML_INIT', sessionId, nonce },
    ports: [channel.port2],
  }));
  await waitFor(() => messages.some((message) => message.type === 'READY'), 'runtime READY');

  const send = (type: string, payload?: unknown, overrides: Partial<RuntimeMessage> = {}) => {
    channel.port1.postMessage({ v: 1, sessionId, type, payload, ...overrides } as RuntimeMessage);
  };
  const state = () => (dom.window as unknown as {
    StudyHTMLRuntime: {
      getState: () => { strokes: Array<{ id: string; routeId?: string; coordinateSpace: string }> };
      requestRouteNavigation?: (routeId: string, targetId?: string) => void;
      reportRouteReady?: (routeId: string, requestId: string) => void;
    };
    StudyHTMLRouter?: {
      register: (adapter: {
        navigate: (routeId: string, options: {
          signal: AbortSignal;
          requestId: string;
          anchorId?: string;
          targetId?: string;
        }) => void | Promise<void>;
        getCurrentRouteId: () => string;
      }) => void;
    };
  }).StudyHTMLRuntime.getState();

  const runtimeWindow = dom.window as unknown as {
    StudyHTMLRuntime?: {
      requestRouteNavigation: (routeId: string, targetId?: string) => void;
      reportRouteReady: (routeId: string, requestId: string) => void;
    };
    StudyHTMLRouter?: {
      register: (adapter: {
        navigate: (routeId: string, options: {
          signal: AbortSignal;
          requestId: string;
          anchorId?: string;
          targetId?: string;
        }) => void | Promise<void>;
        getCurrentRouteId: () => string;
      }) => void;
    };
  };

  return { dom, messages, send, state, runtimeWindow };
}

function routedRuntimeOptions(manifest: RoutedManifest = routedManifest) {
  return {
    interactive: true,
    resizeObserver: true,
    contentHtml: '<main id="main-content"><nav><button id="internal-route" type="button">第二章</button></nav><div id="route-root"><section id="chapter-1-content"><p id="chapter-1-paragraph">第一章正文</p></section></div></main>',
    bootstrap: {
      adapter: 'routed',
      outline: manifest.items.map((item) => ({
        id: item.id,
        text: item.title,
        level: item.level,
        routeId: item.routeId,
        targetId: item.targetId,
      })),
      adapterPlan: {
        rootSelector: '#main-content',
        annotationMode: 'anchored',
        routing: {
          version: manifest.version,
          initialRouteId: manifest.initialRouteId,
          rootSelector: manifest.rootSelector,
          items: manifest.items.map((item) => ({
            id: item.id,
            text: item.title,
            level: item.level,
            routeId: item.routeId,
            targetId: item.targetId,
          })),
        },
      },
    },
  };
}

describe('reader runtime message handling', () => {
  it('accepts active-input cancellation without a payload and rejects malformed cancellation', async () => {
    const runtime = await startRuntime();
    runtime.send('SET_MODE', { mode: 'write' });

    dispatchPointer(runtime.dom, 'pointerdown');
    runtime.send('CANCEL_ACTIVE_INPUT');
    await waitFor(
      () => runtime.messages.some((message) => message.type === 'ACTIVE_INPUT_CANCELLED'),
      'cancel receipt',
    );
    dispatchPointer(runtime.dom, 'pointerup');
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(runtime.state().strokes).toEqual([]);
    expect(runtime.messages.filter((message) => message.type === 'STROKE_COMMIT')).toHaveLength(0);

    const receiptsBeforeMalformedCancel = runtime.messages
      .filter((message) => message.type === 'ACTIVE_INPUT_CANCELLED').length;
    dispatchPointer(runtime.dom, 'pointerdown');
    runtime.send('CANCEL_ACTIVE_INPUT', {});
    runtime.send('REQUEST_PROGRESS');
    await waitFor(() => runtime.messages.some((message) => message.type === 'PROGRESS'), 'malformed cancel barrier');
    expect(runtime.messages.filter((message) => message.type === 'ACTIVE_INPUT_CANCELLED')).toHaveLength(
      receiptsBeforeMalformedCancel,
    );
    dispatchPointer(runtime.dom, 'pointerup');
    await waitFor(() => runtime.state().strokes.length === 1, 'stroke after malformed cancellation');
    await waitFor(
      () => runtime.messages.filter((message) => message.type === 'STROKE_COMMIT').length === 1,
      'commit after malformed cancellation',
    );
    expect(runtime.messages.filter((message) => message.type === 'STROKE_COMMIT')).toHaveLength(1);
  });

  it('clears only persisted target ids, preserves concurrent strokes, and supports undo and redo', async () => {
    const runtime = await startRuntime();
    runtime.send('LOAD_STROKES', { strokes: [makeStroke('one'), makeStroke('two')] });
    await waitFor(() => runtime.state().strokes.length === 2, 'loaded strokes');

    dispatchPointer(runtime.dom, 'pointerdown');
    const clearStart = runtime.messages.length;

    runtime.send('CLEAR', { persisted: true, strokeIds: ['one'] });
    await waitFor(() => runtime.state().strokes.map((stroke) => stroke.id).join(',') === 'two', 'targeted clear');
    dispatchPointer(runtime.dom, 'pointerup');
    await waitFor(() => runtime.messages.some((message) => message.type === 'STROKE_COMMIT'), 'concurrent stroke');
    const concurrentId = runtime.state().strokes.find((stroke) => !['one', 'two'].includes(stroke.id))!.id;
    await waitFor(
      () => runtime.state().strokes.map((stroke) => stroke.id).join(',') === `two,${concurrentId}`,
      'targeted clear',
    );
    expect(runtime.messages.slice(clearStart).some((message) => message.type === 'STROKES_DELETE')).toBe(false);

    runtime.send('UNDO');
    await waitFor(() => runtime.state().strokes.map((stroke) => stroke.id).join(',') === 'two', 'concurrent stroke undo');
    runtime.send('UNDO');
    await waitFor(() => runtime.state().strokes.some((stroke) => stroke.id === 'one'), 'clear undo');
    expect(runtime.state().strokes.map((stroke) => stroke.id)).toEqual(
      expect.arrayContaining(['one', 'two']),
    );
    expect(runtime.state().strokes.some((stroke) => stroke.id === concurrentId)).toBe(false);

    runtime.send('REDO');
    await waitFor(() => runtime.state().strokes.map((stroke) => stroke.id).join(',') === 'two', 'clear redo');
    runtime.send('REDO');
    await waitFor(
      () => runtime.state().strokes.map((stroke) => stroke.id).join(',') === `two,${concurrentId}`,
      'concurrent stroke redo',
    );
  });

  it('rejects malformed clear payloads without changing runtime history', async () => {
    const runtime = await startRuntime();
    runtime.send('LOAD_STROKES', { strokes: [makeStroke('one'), makeStroke('two')] });
    await waitFor(() => runtime.state().strokes.length === 2, 'loaded strokes');

    runtime.send('CLEAR', { persisted: true, strokeIds: ['one'], extra: true });
    runtime.send('REQUEST_PROGRESS');
    await waitFor(() => runtime.messages.some((message) => message.type === 'PROGRESS'), 'progress barrier');
    expect(runtime.state().strokes.map((stroke) => stroke.id)).toEqual(['one', 'two']);

    runtime.send('CLEAR', { persisted: true, strokeIds: [''] });
    runtime.send('REQUEST_PROGRESS');
    await waitFor(
      () => runtime.messages.filter((message) => message.type === 'PROGRESS').length >= 2,
      'second progress barrier',
    );
    expect(runtime.state().strokes.map((stroke) => stroke.id)).toEqual(['one', 'two']);
  });
});

describe('reader runtime routed navigation', () => {
  it('publishes routing metadata and waits for the parent before navigating', async () => {
    const runtime = await startRuntime(routedRuntimeOptions());
    const ready = runtime.messages.find((message) => message.type === 'READY');
    expect(ready?.payload).toMatchObject({
      adapter: 'routed',
      routing: {
        version: 1,
        initialRouteId: 'chapter-1',
        rootSelector: '#main-content',
        items: routedManifest.items.map((item) => ({
          id: item.id,
          routeId: item.routeId,
          targetId: item.targetId,
          text: item.title,
          level: item.level,
        })),
      },
    });

    let currentRouteId = 'chapter-1';
    const navigate = vi.fn((routeId: string, options: {
      signal: AbortSignal;
      requestId: string;
      anchorId?: string;
      targetId?: string;
    }) => {
      currentRouteId = routeId;
      runtime.dom.window.document.getElementById('route-root')!.innerHTML =
        '<section id="chapter-2-content"><p id="chapter-2-paragraph">第二章正文</p></section>';
      runtime.runtimeWindow.StudyHTMLRuntime!.reportRouteReady(routeId, options.requestId);
    });
    runtime.runtimeWindow.StudyHTMLRouter!.register({
      navigate,
      getCurrentRouteId: () => currentRouteId,
    });

    await waitFor(() => runtime.messages.some((message) => message.type === 'ROUTER_READY'), 'router ready');
    expect(runtime.messages.find((message) => message.type === 'ROUTER_READY')?.payload).toEqual({ version: 1 });
    expect(navigate).not.toHaveBeenCalled();

    runtime.send('ROUTE_NAVIGATE', {
      requestId: 'route-1',
      epoch: 1,
      source: 'parent',
      routeId: 'chapter-2',
      anchorId: 'unit-chapter-2',
      targetId: 'chapter-2-content',
    });
    await waitFor(() => runtime.messages.some((message) => message.type === 'ROUTE_READY'), 'route ready');
    expect(navigate).toHaveBeenCalledTimes(1);
    const navigation = navigate.mock.calls[0];
    expect(navigation[0]).toBe('chapter-2');
    expect(navigation[1]).toMatchObject({
      requestId: 'route-1',
      anchorId: 'unit-chapter-2',
      targetId: 'chapter-2-content',
    });
    expect(navigation[1].signal.aborted).toBe(false);
    expect(typeof navigation[1].signal.addEventListener).toBe('function');
    expect(runtime.messages.find((message) => message.type === 'ROUTE_READY')?.payload).toEqual({
      requestId: 'route-1',
      epoch: 1,
      routeId: 'chapter-2',
      anchorId: 'unit-chapter-2',
    });
  });

  it('aborts the previous navigation and ignores late ready receipts', async () => {
    const runtime = await startRuntime(routedRuntimeOptions());
    let currentRouteId = 'chapter-1';
    const signals: AbortSignal[] = [];
    const navigate = vi.fn((_routeId: string, options: { signal: AbortSignal }) => {
      signals.push(options.signal);
      return new Promise<void>(() => undefined);
    });
    runtime.runtimeWindow.StudyHTMLRouter!.register({
      navigate,
      getCurrentRouteId: () => currentRouteId,
    });

    runtime.send('ROUTE_NAVIGATE', {
      requestId: 'route-1',
      epoch: 1,
      source: 'parent',
      routeId: 'chapter-1',
      anchorId: 'unit-chapter-1',
      targetId: 'chapter-1-content',
    });
    await waitFor(() => navigate.mock.calls.length === 1, 'first navigation');
    runtime.send('ROUTE_NAVIGATE', {
      requestId: 'route-2',
      epoch: 2,
      source: 'parent',
      routeId: 'chapter-2',
      anchorId: 'unit-chapter-2',
      targetId: 'chapter-2-content',
    });
    await waitFor(() => navigate.mock.calls.length === 2, 'second navigation');
    expect(signals[0].aborted).toBe(true);
    expect(signals[1].aborted).toBe(false);

    runtime.runtimeWindow.StudyHTMLRuntime!.reportRouteReady('chapter-1', 'route-1');
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(runtime.messages.some((message) => message.type === 'ROUTE_READY')).toBe(false);

    currentRouteId = 'chapter-2';
    runtime.dom.window.document.getElementById('route-root')!.innerHTML =
      '<section id="chapter-2-content"><p id="chapter-2-paragraph">第二章正文</p></section>';
    runtime.runtimeWindow.StudyHTMLRuntime!.reportRouteReady('chapter-2', 'route-2');
    await waitFor(() => runtime.messages.some((message) => message.type === 'ROUTE_READY'), 'latest route ready');
    expect(runtime.messages.filter((message) => message.type === 'ROUTE_READY')).toHaveLength(1);
  });

  it('times out a navigation after ten seconds and fails closed', async () => {
    const runtime = await startRuntime(routedRuntimeOptions());
    const navigate = vi.fn(() => new Promise<void>(() => undefined));
    runtime.runtimeWindow.StudyHTMLRouter!.register({
      navigate,
      getCurrentRouteId: () => 'chapter-1',
    });
    const timeoutSpy = vi.spyOn(runtime.dom.window, 'setTimeout');
    runtime.send('ROUTE_NAVIGATE', {
      requestId: 'route-timeout',
      epoch: 1,
      source: 'parent',
      routeId: 'chapter-2',
      anchorId: 'unit-chapter-2',
      targetId: 'chapter-2-content',
    });
    await waitFor(() => navigate.mock.calls.length === 1, 'timed navigation');
    const timeoutCall = timeoutSpy.mock.calls.find(([, delay]: unknown[]) => delay === 10000);
    expect(timeoutCall).toBeTruthy();
    (timeoutCall![0] as () => void)();

    await waitFor(() => runtime.messages.some((message) => message.type === 'ROUTE_ERROR'), 'route timeout');
    expect(runtime.messages.find((message) => message.type === 'ROUTE_ERROR')?.payload).toMatchObject({
      requestId: 'route-timeout',
      epoch: 1,
      routeId: 'chapter-2',
    });
    expect(runtime.messages.some((message) => message.type === 'ROUTE_READY')).toBe(false);
  });

  it('rejects a ready receipt when the declared target anchor is missing', async () => {
    const runtime = await startRuntime(routedRuntimeOptions());
    let currentRouteId = 'chapter-1';
    runtime.runtimeWindow.StudyHTMLRouter!.register({
      navigate: (routeId, options) => {
        currentRouteId = routeId;
        runtime.dom.window.document.getElementById('route-root')!.innerHTML =
          '<section id="wrong-target"><p>缺少稳定锚点</p></section>';
        runtime.runtimeWindow.StudyHTMLRuntime!.reportRouteReady(routeId, options.requestId);
      },
      getCurrentRouteId: () => currentRouteId,
    });
    runtime.send('ROUTE_NAVIGATE', {
      requestId: 'route-invalid-target',
      epoch: 1,
      source: 'parent',
      routeId: 'chapter-2',
      anchorId: 'unit-chapter-2',
      targetId: 'chapter-2-content',
    });

    await waitFor(() => runtime.messages.some((message) => message.type === 'ROUTE_ERROR'), 'invalid target error');
    expect(runtime.messages.some((message) => message.type === 'ROUTE_READY')).toBe(false);
  });

  it('accepts stable target ids containing css selector punctuation', async () => {
    const options = routedRuntimeOptions();
    const targetId = 'chapter.2:content';
    options.contentHtml = `<main id="main-content"><div id="route-root"><section id="${targetId}"><p id="chapter-1-paragraph">第一章正文</p></section></div></main>`;
    options.bootstrap.outline = options.bootstrap.outline.map((item) =>
      item.routeId === 'chapter-1' ? { ...item, targetId } : item,
    );
    options.bootstrap.adapterPlan.routing = {
      ...options.bootstrap.adapterPlan.routing,
      items: options.bootstrap.adapterPlan.routing.items.map((item) =>
        item.routeId === 'chapter-1' ? { ...item, targetId } : item,
      ),
    };
    const runtime = await startRuntime(options);
    runtime.runtimeWindow.StudyHTMLRouter!.register({
      navigate: (routeId, navigation) => {
        runtime.runtimeWindow.StudyHTMLRuntime!.reportRouteReady(routeId, navigation.requestId);
      },
      getCurrentRouteId: () => 'chapter-1',
    });

    runtime.send('ROUTE_NAVIGATE', {
      requestId: 'route-punctuation',
      epoch: 1,
      source: 'parent',
      routeId: 'chapter-1',
      anchorId: 'unit-chapter-1',
      targetId,
    });
    await waitFor(() => runtime.messages.some((message) =>
      message.type === 'ROUTE_READY' || message.type === 'ROUTE_ERROR',
    ), 'punctuation route result');
    expect(runtime.messages.find((message) => message.type === 'ROUTE_READY')?.payload).toMatchObject({
      requestId: 'route-punctuation',
      routeId: 'chapter-1',
    });
  });

  it('does not expose textbook exception text in route errors', async () => {
    const runtime = await startRuntime(routedRuntimeOptions());
    const privateDetail = '私人教材正文不应进入诊断消息';
    runtime.runtimeWindow.StudyHTMLRouter!.register({
      navigate: () => Promise.reject(new Error(privateDetail)),
      getCurrentRouteId: () => 'chapter-1',
    });

    runtime.send('ROUTE_NAVIGATE', {
      requestId: 'route-private-error',
      epoch: 1,
      source: 'parent',
      routeId: 'chapter-2',
      anchorId: 'unit-chapter-2',
      targetId: 'chapter-2-content',
    });
    await waitFor(() => runtime.messages.some((message) => message.type === 'ROUTE_ERROR'), 'private route error');
    const error = runtime.messages.find((message) => message.type === 'ROUTE_ERROR');
    expect(error?.payload).toMatchObject({ message: '动态路由导航失败。' });
    expect(JSON.stringify(error)).not.toContain(privateDetail);
  });

  it('reattaches the annotation overlay and rebinds layout observation after route DOM replacement', async () => {
    TestResizeObserver.instances = [];
    const runtime = await startRuntime(routedRuntimeOptions());
    let currentRouteId = 'chapter-1';
    const runtimeWindow = runtime.runtimeWindow;
    runtime.runtimeWindow.StudyHTMLRouter!.register({
      navigate: (routeId, options) => {
        currentRouteId = routeId;
        if (routeId === 'chapter-2') {
          runtime.dom.window.document.getElementById('main-content')!.innerHTML =
            '<section id="chapter-2-content"><p id="chapter-2-paragraph">第二章正文</p></section>';
        }
        runtimeWindow.StudyHTMLRuntime!.reportRouteReady(routeId, options.requestId);
      },
      getCurrentRouteId: () => currentRouteId,
    });
    runtime.send('ROUTE_NAVIGATE', {
      requestId: 'route-1',
      epoch: 1,
      source: 'parent',
      routeId: 'chapter-1',
      anchorId: 'unit-chapter-1',
      targetId: 'chapter-1-content',
    });
    await waitFor(() => runtime.messages.some((message) => message.type === 'ROUTE_READY'), 'first route ready');
    runtime.send('RESTORE_PROGRESS', { scrollY: 0, ratio: 0 });
    await waitFor(() => Boolean(runtime.dom.window.document.querySelector('.studyhtml-stroke-layer')), 'overlay created');
    const previousObserver = TestResizeObserver.instances[TestResizeObserver.instances.length - 1];

    runtime.send('ROUTE_NAVIGATE', {
      requestId: 'route-2',
      epoch: 2,
      source: 'parent',
      routeId: 'chapter-2',
      anchorId: 'unit-chapter-2',
      targetId: 'chapter-2-content',
    });
    await waitFor(() => runtime.messages.some((message) =>
      message.type === 'ROUTE_READY' && (message.payload as { requestId?: string }).requestId === 'route-2',
    ), 'second route ready');

    expect(runtime.dom.window.document.querySelector('#main-content > .studyhtml-stroke-layer')).not.toBeNull();
    const observer = TestResizeObserver.instances[TestResizeObserver.instances.length - 1];
    expect(observer.observed.includes(runtime.dom.window.document.getElementById('main-content')!)).toBe(true);
    expect(previousObserver.disconnectCalls).toBeGreaterThan(0);
  });

  it('filters loaded strokes by route and stamps new strokes with the active route', async () => {
    const runtime = await startRuntime(routedRuntimeOptions());
    let currentRouteId = 'chapter-1';
    runtime.runtimeWindow.StudyHTMLRouter!.register({
      navigate: (routeId, options) => {
        currentRouteId = routeId;
        runtime.runtimeWindow.StudyHTMLRuntime!.reportRouteReady(routeId, options.requestId);
      },
      getCurrentRouteId: () => currentRouteId,
    });
    runtime.send('ROUTE_NAVIGATE', {
      requestId: 'route-1',
      epoch: 1,
      source: 'parent',
      routeId: 'chapter-1',
      anchorId: 'unit-chapter-1',
      targetId: 'chapter-1-content',
    });
    await waitFor(() => runtime.messages.some((message) => message.type === 'ROUTE_READY'), 'route ready');
    runtime.send('RESTORE_PROGRESS', { scrollY: 0, ratio: 0 });
    runtime.send('LOAD_STROKES', {
      strokes: [
        makeRoutedStroke('route-one', 'chapter-1', 'chapter-1-paragraph'),
        makeRoutedStroke('route-two', 'chapter-2', 'chapter-2-paragraph'),
        makeStroke('unscoped'),
        makeRoutedStroke('missing-anchor', 'chapter-1', ''),
      ],
    });
    await waitFor(() => runtime.state().strokes.length === 1, 'route filtered strokes');
    expect(runtime.state().strokes.map((stroke) => stroke.id)).toEqual(['route-one']);

    dispatchPointer(runtime.dom, 'pointerdown', '#chapter-1-paragraph');
    dispatchPointer(runtime.dom, 'pointerup', '#chapter-1-paragraph');
    await waitFor(() => runtime.messages.some((message) => message.type === 'STROKE_COMMIT'), 'routed stroke commit');
    const commit = runtime.messages.find((message) => message.type === 'STROKE_COMMIT');
    expect(commit?.payload).toMatchObject({
      stroke: {
        routeId: 'chapter-1',
        coordinateSpace: 'body-anchor-relative-v2',
        points: [expect.objectContaining({ anchor: 'chapter-1-paragraph' })],
      },
    });
  });

  it('accepts route-scoped clear messages and ignores a clear for another route', async () => {
    const runtime = await startRuntime(routedRuntimeOptions());
    runtime.runtimeWindow.StudyHTMLRouter!.register({
      navigate: (routeId, navigation) => {
        runtime.runtimeWindow.StudyHTMLRuntime!.reportRouteReady(routeId, navigation.requestId);
      },
      getCurrentRouteId: () => 'chapter-1',
    });
    runtime.send('ROUTE_NAVIGATE', {
      requestId: 'route-clear',
      epoch: 1,
      source: 'parent',
      routeId: 'chapter-1',
      anchorId: 'unit-chapter-1',
      targetId: 'chapter-1-content',
    });
    await waitFor(() => runtime.messages.some((message) => message.type === 'ROUTE_READY'), 'route ready');
    runtime.send('RESTORE_PROGRESS', { scrollY: 0, ratio: 0 });
    runtime.send('LOAD_STROKES', {
      strokes: [makeRoutedStroke('clear-target', 'chapter-1', 'chapter-1-paragraph')],
    });
    await waitFor(() => runtime.state().strokes.length === 1, 'clear stroke loaded');

    runtime.send('CLEAR', {
      persisted: true,
      strokeIds: ['clear-target'],
      routeId: 'chapter-2',
    });
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(runtime.state().strokes.map((stroke) => stroke.id)).toEqual(['clear-target']);

    runtime.send('CLEAR', {
      persisted: true,
      strokeIds: ['clear-target'],
      routeId: 'chapter-1',
    });
    await waitFor(() => runtime.state().strokes.length === 0, 'route-scoped clear');
  });

  it('does not infer generated runtime anchors for routed strokes', async () => {
    const runtime = await startRuntime({
      ...routedRuntimeOptions(),
      contentHtml: '<main id="main-content"><div id="route-root"><p>没有稳定 ID 的正文</p><section id="chapter-1-content"><p id="chapter-1-paragraph">第一章正文</p></section></div></main>',
      bootstrap: {
        ...routedRuntimeOptions().bootstrap,
        bodyStrokeAnchorIds: ['studyhtml-runtime-p-1'],
      },
    });
    runtime.runtimeWindow.StudyHTMLRouter!.register({
      navigate: (routeId, navigation) => {
        runtime.runtimeWindow.StudyHTMLRuntime!.reportRouteReady(routeId, navigation.requestId);
      },
      getCurrentRouteId: () => 'chapter-1',
    });
    runtime.send('ROUTE_NAVIGATE', {
      requestId: 'route-generated-anchor',
      epoch: 1,
      source: 'parent',
      routeId: 'chapter-1',
      anchorId: 'unit-chapter-1',
      targetId: 'chapter-1-content',
    });
    await waitFor(() => runtime.messages.some((message) => message.type === 'ROUTE_READY'), 'route ready');

    runtime.send('LOAD_STROKES', {
      strokes: [makeRoutedStroke('generated-anchor', 'chapter-1', 'studyhtml-runtime-p-1')],
    });
    runtime.send('REQUEST_PROGRESS');
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(runtime.state().strokes).toEqual([]);
    expect(runtime.dom.window.document.getElementById('studyhtml-runtime-p-1')).toBeNull();
  });

  it('rejects routed strokes anchored outside the stable content root', async () => {
    const runtime = await startRuntime({
      ...routedRuntimeOptions(),
      contentHtml: '<aside id="outside-anchor">容器外正文</aside><main id="main-content"><div id="route-root"><section id="chapter-1-content"><p id="chapter-1-paragraph">第一章正文</p></section></div></main>',
    });
    runtime.runtimeWindow.StudyHTMLRouter!.register({
      navigate: (routeId, navigation) => {
        runtime.runtimeWindow.StudyHTMLRuntime!.reportRouteReady(routeId, navigation.requestId);
      },
      getCurrentRouteId: () => 'chapter-1',
    });
    runtime.send('ROUTE_NAVIGATE', {
      requestId: 'route-outside-anchor',
      epoch: 1,
      source: 'parent',
      routeId: 'chapter-1',
      anchorId: 'unit-chapter-1',
      targetId: 'chapter-1-content',
    });
    await waitFor(() => runtime.messages.some((message) => message.type === 'ROUTE_READY'), 'route ready');

    runtime.send('LOAD_STROKES', {
      strokes: [makeRoutedStroke('outside-anchor', 'chapter-1', 'outside-anchor')],
    });
    runtime.send('REQUEST_PROGRESS');
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(runtime.state().strokes).toEqual([]);
  });

  it('keeps routed strokes anchored in collapsed content in history', async () => {
    const hiddenStroke = makeRoutedStroke('hidden-stroke', 'chapter-1', 'hidden-paragraph');
    const runtime = await startRuntime({
      ...routedRuntimeOptions(),
      contentHtml: '<main id="main-content"><div id="route-root"><section id="chapter-1-content"><details><summary>折叠内容</summary><p id="hidden-paragraph">隐藏正文</p></details></section></div></main>',
      beforeEval: (dom) => {
        const details = dom.window.document.querySelector('details') as HTMLDetailsElement;
        const paragraph = dom.window.document.getElementById('hidden-paragraph')!;
        paragraph.getClientRects = () => details.open ? [{} as DOMRect] : [];
      },
    });
    runtime.runtimeWindow.StudyHTMLRouter!.register({
      navigate: (routeId, navigation) => {
        runtime.runtimeWindow.StudyHTMLRuntime!.reportRouteReady(routeId, navigation.requestId);
      },
      getCurrentRouteId: () => 'chapter-1',
    });
    runtime.send('ROUTE_NAVIGATE', {
      requestId: 'route-hidden-anchor',
      epoch: 1,
      source: 'parent',
      routeId: 'chapter-1',
      anchorId: 'unit-chapter-1',
      targetId: 'chapter-1-content',
    });
    await waitFor(() => runtime.messages.some((message) => message.type === 'ROUTE_READY'), 'route ready');

    runtime.send('LOAD_STROKES', { strokes: [hiddenStroke] });
    await waitFor(() => runtime.state().strokes.length === 1, 'hidden routed stroke retained');
    expect(runtime.dom.window.document.querySelector('[data-stroke-id="hidden-stroke"]')).toBeNull();

    (runtime.dom.window.document.querySelector('details') as HTMLDetailsElement).open = true;
    runtime.send('SYNC_STROKES', { strokes: [hiddenStroke] });
    await waitFor(() => Boolean(
      runtime.dom.window.document.querySelector('[data-stroke-id="hidden-stroke"]'),
    ), 'expanded routed stroke rendered');
  });

  it('does not create a routed stroke when the pointer has no stable body anchor', async () => {
    const runtime = await startRuntime(routedRuntimeOptions());
    let currentRouteId = 'chapter-1';
    runtime.runtimeWindow.StudyHTMLRouter!.register({
      navigate: (routeId, options) => {
        currentRouteId = routeId;
        runtime.runtimeWindow.StudyHTMLRuntime!.reportRouteReady(routeId, options.requestId);
      },
      getCurrentRouteId: () => currentRouteId,
    });
    runtime.send('ROUTE_NAVIGATE', {
      requestId: 'route-1',
      epoch: 1,
      source: 'parent',
      routeId: 'chapter-1',
      anchorId: 'unit-chapter-1',
      targetId: 'chapter-1-content',
    });
    await waitFor(() => runtime.messages.some((message) => message.type === 'ROUTE_READY'), 'route ready');
    runtime.send('RESTORE_PROGRESS', { scrollY: 0, ratio: 0 });

    dispatchPointer(runtime.dom, 'pointerdown', '#internal-route');
    dispatchPointer(runtime.dom, 'pointerup', '#internal-route');
    await new Promise((resolve) => setTimeout(resolve, 120));
    expect(runtime.messages.some((message) => message.type === 'STROKE_COMMIT')).toBe(false);
    expect(runtime.state().strokes).toEqual([]);
  });

  it('includes the active route when undo deletes a routed stroke', async () => {
    const runtime = await startRuntime(routedRuntimeOptions());
    let currentRouteId = 'chapter-1';
    runtime.runtimeWindow.StudyHTMLRouter!.register({
      navigate: (routeId, options) => {
        currentRouteId = routeId;
        runtime.runtimeWindow.StudyHTMLRuntime!.reportRouteReady(routeId, options.requestId);
      },
      getCurrentRouteId: () => currentRouteId,
    });
    runtime.send('ROUTE_NAVIGATE', {
      requestId: 'route-1',
      epoch: 1,
      source: 'parent',
      routeId: 'chapter-1',
      anchorId: 'unit-chapter-1',
      targetId: 'chapter-1-content',
    });
    await waitFor(() => runtime.messages.some((message) => message.type === 'ROUTE_READY'), 'route ready');
    runtime.send('RESTORE_PROGRESS', { scrollY: 0, ratio: 0 });
    await waitFor(() => runtime.messages.some((message) => message.type === 'PROGRESS'), 'restored progress');
    dispatchPointer(runtime.dom, 'pointerdown', '#chapter-1-paragraph');
    dispatchPointer(runtime.dom, 'pointerup', '#chapter-1-paragraph');
    await waitFor(() => runtime.messages.some((message) => message.type === 'STROKE_COMMIT'), 'routed stroke commit');

    runtime.send('UNDO');
    await waitFor(() => runtime.messages.some((message) => message.type === 'STROKES_DELETE'), 'routed undo delete');
    expect(runtime.messages.find((message) => message.type === 'STROKES_DELETE')?.payload).toMatchObject({
      routeId: 'chapter-1',
      ids: [expect.any(String)],
    });
  });

  it('includes the active route when the eraser deletes a routed stroke', async () => {
    const runtime = await startRuntime(routedRuntimeOptions());
    runtime.runtimeWindow.StudyHTMLRouter!.register({
      navigate: (routeId, navigation) => {
        runtime.runtimeWindow.StudyHTMLRuntime!.reportRouteReady(routeId, navigation.requestId);
      },
      getCurrentRouteId: () => 'chapter-1',
    });
    runtime.send('ROUTE_NAVIGATE', {
      requestId: 'route-eraser',
      epoch: 1,
      source: 'parent',
      routeId: 'chapter-1',
      anchorId: 'unit-chapter-1',
      targetId: 'chapter-1-content',
    });
    await waitFor(() => runtime.messages.some((message) => message.type === 'ROUTE_READY'), 'route ready');
    runtime.send('RESTORE_PROGRESS', { scrollY: 0, ratio: 0 });
    runtime.send('SET_TOOL', { tool: 'eraser' });
    runtime.send('LOAD_STROKES', {
      strokes: [makeRoutedStroke('eraser-target', 'chapter-1', 'chapter-1-paragraph')],
    });
    await waitFor(() => runtime.state().strokes.length === 1, 'eraser stroke loaded');

    const pointer = new runtime.dom.window.MouseEvent('pointerdown', {
      bubbles: true,
      cancelable: true,
      clientX: 196,
      clientY: 20,
    });
    Object.defineProperties(pointer, {
      pointerId: { value: 1 },
      pointerType: { value: 'pen' },
      pressure: { value: 0.5 },
      isPrimary: { value: true },
    });
    runtime.dom.window.document.getElementById('chapter-1-paragraph')!.dispatchEvent(pointer);

    await waitFor(() => runtime.messages.some((message) => message.type === 'STROKES_DELETE'), 'eraser delete');
    expect(runtime.messages.find((message) => message.type === 'STROKES_DELETE')?.payload).toMatchObject({
      routeId: 'chapter-1',
      ids: ['eraser-target'],
    });
  });

  it('suppresses progress until the route position is restored, then includes route and epoch', async () => {
    const runtime = await startRuntime(routedRuntimeOptions());
    let currentRouteId = 'chapter-1';
    runtime.runtimeWindow.StudyHTMLRouter!.register({
      navigate: (routeId, options) => {
        currentRouteId = routeId;
        runtime.runtimeWindow.StudyHTMLRuntime!.reportRouteReady(routeId, options.requestId);
      },
      getCurrentRouteId: () => currentRouteId,
    });
    runtime.send('ROUTE_NAVIGATE', {
      requestId: 'route-1',
      epoch: 1,
      source: 'parent',
      routeId: 'chapter-1',
      anchorId: 'unit-chapter-1',
      targetId: 'chapter-1-content',
    });
    await waitFor(() => runtime.messages.some((message) => message.type === 'ROUTE_READY'), 'route ready');
    runtime.send('REQUEST_PROGRESS');
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(runtime.messages.some((message) => message.type === 'PROGRESS')).toBe(false);

    runtime.send('RESTORE_PROGRESS', { scrollY: 0, ratio: 0 });
    await waitFor(() => runtime.messages.some((message) => message.type === 'PROGRESS'), 'restored progress');
    expect(runtime.messages.find((message) => message.type === 'PROGRESS')?.payload).toMatchObject({
      anchorId: 'unit-chapter-1',
      routeId: 'chapter-1',
      epoch: 1,
      scrollY: 0,
      ratio: 0,
    });
  });

  it('uses the latest internal route request and rejects a stale parent acknowledgement', async () => {
    const runtime = await startRuntime(routedRuntimeOptions());
    const navigate = vi.fn(() => new Promise<void>(() => undefined));
    runtime.runtimeWindow.StudyHTMLRouter!.register({
      navigate,
      getCurrentRouteId: () => 'chapter-1',
    });
    runtime.runtimeWindow.StudyHTMLRuntime!.requestRouteNavigation('chapter-2');
    runtime.runtimeWindow.StudyHTMLRuntime!.requestRouteNavigation('chapter-3');
    await waitFor(() => runtime.messages.filter((message) => message.type === 'ROUTE_CHANGE_REQUESTED').length === 2, 'internal requests');
    const requests = runtime.messages.filter((message) => message.type === 'ROUTE_CHANGE_REQUESTED');
    const first = requests[0].payload as { requestId: string; routeId: string; anchorId: string; targetId: string };
    const second = requests[1].payload as { requestId: string; routeId: string; anchorId: string; targetId: string };
    expect(first).toMatchObject({ routeId: 'chapter-2', anchorId: 'unit-chapter-2', targetId: 'chapter-2-content' });
    expect(second).toMatchObject({ routeId: 'chapter-3', anchorId: 'unit-chapter-3', targetId: 'chapter-3-content' });

    runtime.send('ROUTE_NAVIGATE', { ...first, epoch: 1, source: 'textbook' });
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(navigate).not.toHaveBeenCalled();
    runtime.send('ROUTE_NAVIGATE', { ...second, epoch: 2, source: 'textbook' });
    await waitFor(() => navigate.mock.calls.length === 1, 'latest internal navigation');
    expect(navigate).toHaveBeenCalledWith('chapter-3', expect.objectContaining({ requestId: second.requestId }));
  });

  it('lets a newer parent navigation supersede a pending textbook request', async () => {
    const runtime = await startRuntime(routedRuntimeOptions());
    const navigate = vi.fn(() => new Promise<void>(() => undefined));
    runtime.runtimeWindow.StudyHTMLRouter!.register({
      navigate,
      getCurrentRouteId: () => 'chapter-1',
    });
    runtime.runtimeWindow.StudyHTMLRuntime!.requestRouteNavigation('chapter-2');
    await waitFor(() => runtime.messages.some((message) => message.type === 'ROUTE_CHANGE_REQUESTED'), 'internal request');
    const internal = runtime.messages.find((message) => message.type === 'ROUTE_CHANGE_REQUESTED')!.payload as {
      requestId: string;
      routeId: string;
      anchorId: string;
      targetId: string;
    };

    runtime.send('ROUTE_NAVIGATE', {
      requestId: 'parent-3',
      epoch: 2,
      routeId: 'chapter-3',
      anchorId: 'unit-chapter-3',
      targetId: 'chapter-3-content',
      source: 'parent',
    });
    await waitFor(() => navigate.mock.calls.length === 1, 'parent navigation supersedes internal request');
    expect(navigate).toHaveBeenCalledWith('chapter-3', expect.objectContaining({ requestId: 'parent-3' }));

    runtime.send('ROUTE_NAVIGATE', { ...internal, epoch: 1, source: 'textbook' });
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(navigate).toHaveBeenCalledTimes(1);
  });

  it('announces runtime readiness once and keeps safe mode free of route writing APIs', async () => {
    let readinessEvents = 0;
    const runtime = await startRuntime({
      ...routedRuntimeOptions(),
      interactive: false,
      beforeEval: (dom) => dom.window.addEventListener('studyhtml:runtime-ready', () => {
        readinessEvents += 1;
      }),
    });
    expect(readinessEvents).toBe(1);
    expect(runtime.runtimeWindow.StudyHTMLRouter).toBeUndefined();
    expect(runtime.runtimeWindow.StudyHTMLRuntime?.requestRouteNavigation).toBeUndefined();

    dispatchPointer(runtime.dom, 'pointerdown', '#chapter-1-paragraph');
    dispatchPointer(runtime.dom, 'pointerup', '#chapter-1-paragraph');
    await new Promise((resolve) => setTimeout(resolve, 120));
    expect(runtime.messages.some((message) => message.type === 'STROKE_COMMIT')).toBe(false);
  });

  it('disables routed writing when the route has no declared target anchor', async () => {
    const manifest = {
      ...routedManifest,
      items: routedManifest.items.map(({ targetId: _targetId, ...item }) => item),
    };
    const runtime = await startRuntime(routedRuntimeOptions(manifest));
    runtime.runtimeWindow.StudyHTMLRouter!.register({
      navigate: (routeId, options) => runtime.runtimeWindow.StudyHTMLRuntime!.reportRouteReady(routeId, options.requestId),
      getCurrentRouteId: () => 'chapter-1',
    });
    runtime.send('ROUTE_NAVIGATE', {
      requestId: 'route-no-target',
      epoch: 1,
      source: 'parent',
      routeId: 'chapter-1',
      anchorId: 'unit-chapter-1',
    });
    await waitFor(() => runtime.messages.some((message) => message.type === 'ROUTE_READY'), 'route ready');
    runtime.send('RESTORE_PROGRESS', { scrollY: 0, ratio: 0 });
    await new Promise((resolve) => setTimeout(resolve, 20));
    dispatchPointer(runtime.dom, 'pointerdown', '#chapter-1-paragraph');
    dispatchPointer(runtime.dom, 'pointerup', '#chapter-1-paragraph');
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(runtime.messages.some((message) => message.type === 'STROKE_COMMIT')).toBe(false);
  });

  it('rejects interactive elements as routed annotation anchors', async () => {
    const runtime = await startRuntime(routedRuntimeOptions());
    runtime.runtimeWindow.StudyHTMLRouter!.register({
      navigate: (routeId, options) => runtime.runtimeWindow.StudyHTMLRuntime!.reportRouteReady(routeId, options.requestId),
      getCurrentRouteId: () => 'chapter-1',
    });
    runtime.send('ROUTE_NAVIGATE', {
      requestId: 'route-interactive-anchor',
      epoch: 1,
      source: 'parent',
      routeId: 'chapter-1',
      anchorId: 'unit-chapter-1',
      targetId: 'chapter-1-content',
    });
    await waitFor(() => runtime.messages.some((message) => message.type === 'ROUTE_READY'), 'route ready');
    runtime.dom.window.document.getElementById('route-root')!.innerHTML =
      '<section id="chapter-1-content"><p id="body-paragraph">正文<button id="tool-button">工具</button></p></section>';
    runtime.send('RESTORE_PROGRESS', { scrollY: 0, ratio: 0 });
    runtime.send('LOAD_STROKES', {
      strokes: [makeRoutedStroke('tool-stroke', 'chapter-1', 'tool-button')],
    });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(runtime.state().strokes.map((stroke) => stroke.id)).toEqual([]);
    dispatchPointer(runtime.dom, 'pointerdown', '#tool-button');
    dispatchPointer(runtime.dom, 'pointerup', '#tool-button');
    await new Promise((resolve) => setTimeout(resolve, 120));
    expect(runtime.messages.some((message) => message.type === 'STROKE_COMMIT')).toBe(false);
  });

  it('walks up from a non-ASCII inner id in routed mode to the nearest valid target anchor', async () => {
    const runtime = await startRuntime(routedRuntimeOptions());
    runtime.runtimeWindow.StudyHTMLRouter!.register({
      navigate: (routeId, options) => runtime.runtimeWindow.StudyHTMLRuntime!.reportRouteReady(routeId, options.requestId),
      getCurrentRouteId: () => 'chapter-1',
    });
    runtime.send('ROUTE_NAVIGATE', {
      requestId: 'route-nonascii-id',
      epoch: 1,
      source: 'parent',
      routeId: 'chapter-1',
      anchorId: 'unit-chapter-1',
      targetId: 'chapter-1-content',
    });
    await waitFor(() => runtime.messages.some((message) => message.type === 'ROUTE_READY'), 'route ready');
    runtime.dom.window.document.getElementById('route-root')!.innerHTML =
      '<section id="chapter-1-content"><div id="我的公式"><p id="公式文本">E=mc²</p></div></section>';
    const section = runtime.dom.window.document.getElementById('chapter-1-content')!;
    const rect = { left: 10, top: 20, right: 310, bottom: 220, width: 300, height: 200, x: 10, y: 20, toJSON: () => ({}) };
    section.getBoundingClientRect = () => rect as DOMRect;
    section.getClientRects = () => [rect] as unknown as DOMRectList;
    const p = runtime.dom.window.document.getElementById('公式文本')!;
    p.getBoundingClientRect = () => rect as DOMRect;
    p.getClientRects = () => [rect] as unknown as DOMRectList;

    runtime.send('RESTORE_PROGRESS', { scrollY: 0, ratio: 0 });
    await new Promise((resolve) => setTimeout(resolve, 20));
    dispatchPointer(runtime.dom, 'pointerdown', '#公式文本');
    dispatchPointer(runtime.dom, 'pointerup', '#公式文本');
    await waitFor(() => runtime.messages.some((message) => message.type === 'STROKE_COMMIT'), 'stroke commit');
    const commit = runtime.messages.find((message) => message.type === 'STROKE_COMMIT')!.payload as {
      stroke: { routeId: string; points: Array<{ anchor: string }> };
    };
    expect(commit.stroke.routeId).toBe('chapter-1');
    expect(commit.stroke.points[0].anchor).toBe('chapter-1-content');
  });

  it('rejects data-studyhtml-no-annotation in continuous mode without leaking handwriting-start', async () => {
    const runtime = await startRuntime({
      contentHtml: '<main><p id="ok">OK</p><div id="blocked" data-studyhtml-no-annotation><p id="blocked-inner">No</p></div></main>',
    });
    runtime.send('SET_DIAGNOSTICS', { enabled: true });
    await new Promise((resolve) => setTimeout(resolve, 20));
    const inner = runtime.dom.window.document.getElementById('blocked-inner')!;
    const rect = { left: 10, top: 20, right: 200, bottom: 60, width: 190, height: 40, x: 10, y: 20, toJSON: () => ({}) };
    inner.getBoundingClientRect = () => rect as DOMRect;
    inner.getClientRects = () => [rect] as unknown as DOMRectList;

    dispatchPointer(runtime.dom, 'pointerdown', '#blocked-inner');
    dispatchPointer(runtime.dom, 'pointerup', '#blocked-inner');
    await new Promise((resolve) => setTimeout(resolve, 40));
    expect(runtime.messages.some((message) => message.type === 'STROKE_COMMIT')).toBe(false);
    const diagEvents = runtime.messages
      .filter((message) => message.type === 'DIAGNOSTICS_EVENT')
      .map((message) => message.payload as { event?: string; counters?: Record<string, number> });
    expect(diagEvents.some((event) => event.event === 'handwriting-start')).toBe(false);
    // Turning diagnostics off flushes a final snapshot before disabling counters.
    runtime.send('SET_DIAGNOSTICS', { enabled: false });
    await waitFor(() => runtime.messages.some((message) => {
      if (message.type !== 'DIAGNOSTICS_EVENT') return false;
      const counters = (message.payload as { counters?: Record<string, number> }).counters;
      return (counters?.['hw-reject-no-annotation'] || 0) >= 1;
    }), 'hw-reject-no-annotation diagnostic counter');
    const latest = [...runtime.messages]
      .reverse()
      .filter((message) => message.type === 'DIAGNOSTICS_EVENT')
      .map((message) => message.payload as { counters?: Record<string, number> })
      .find((event) => (event.counters?.['hw-reject-no-annotation'] || 0) >= 1);
    expect(latest?.counters?.['hw-reject-no-annotation']).toBeGreaterThanOrEqual(1);
    expect(latest?.counters?.['hw-rejected']).toBeGreaterThanOrEqual(1);
  });

  it('commits a 2-point straight line on body runtime when enabled for the active tool', async () => {
    const runtime = await startRuntime({
      contentHtml: '<main><p id="p1">Text</p></main>',
    });
    const p1 = runtime.dom.window.document.getElementById('p1')!;
    const rect = { left: 10, top: 20, right: 310, bottom: 120, width: 300, height: 100, x: 10, y: 20, toJSON: () => ({}) };
    p1.getBoundingClientRect = () => rect as DOMRect;
    p1.getClientRects = () => [rect] as unknown as DOMRectList;

    runtime.send('SET_TOOL', { tool: 'highlighter' });
    runtime.send('SET_STRAIGHT_LINE', { tool: 'highlighter', enabled: true });
    await new Promise((resolve) => setTimeout(resolve, 20));

    const sendAt = (type: string, x: number, y: number, pressure: number) => {
      const ev = new runtime.dom.window.MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y });
      Object.defineProperties(ev, { pointerId: { value: 7 }, pointerType: { value: 'pen' }, pressure: { value: pressure }, isPrimary: { value: true } });
      p1.dispatchEvent(ev);
    };
    sendAt('pointerdown', 20, 40, 0.3);
    sendAt('pointermove', 80, 90, 0.8);
    sendAt('pointermove', 160, 10, 0.9);
    sendAt('pointerup', 220, 50, 0.6);

    await waitFor(() => runtime.messages.some((message) => message.type === 'STROKE_COMMIT'), 'straight commit');
    const commit = runtime.messages.find((message) => message.type === 'STROKE_COMMIT')!.payload as {
      stroke: { tool: string; points: Array<{ pressure: number }> };
    };
    expect(commit.stroke.tool).toBe('highlighter');
    expect(commit.stroke.points).toHaveLength(2);
    expect(commit.stroke.points[0].pressure).toBe(0.3);
    expect(commit.stroke.points[1].pressure).toBe(0.3);
  });

  it('uses auto scroll for far jumps and smooth scroll for short jumps in NAVIGATE', async () => {
    const runtime = await startRuntime({
      contentHtml: '<main><h2 id="near">Near</h2><h2 id="far">Far</h2></main>',
    });
    const near = runtime.dom.window.document.getElementById('near')!;
    const far = runtime.dom.window.document.getElementById('far')!;
    const nearScroll = vi.fn();
    const farScroll = vi.fn();
    near.scrollIntoView = nearScroll;
    far.scrollIntoView = farScroll;
    near.getBoundingClientRect = () => ({ top: 400, bottom: 440, left: 0, right: 100, width: 100, height: 40, x: 0, y: 400, toJSON: () => ({}) } as DOMRect);
    far.getBoundingClientRect = () => ({ top: 5000, bottom: 5040, left: 0, right: 100, width: 100, height: 40, x: 0, y: 5000, toJSON: () => ({}) } as DOMRect);

    runtime.send('NAVIGATE', { id: 'near' });
    runtime.send('NAVIGATE', { id: 'far' });
    await waitFor(() => farScroll.mock.calls.length === 1, 'navigate calls');
    expect(nearScroll).toHaveBeenCalledWith({ behavior: 'smooth', block: 'start' });
    expect(farScroll).toHaveBeenCalledWith({ behavior: 'auto', block: 'start' });
  });

  it('decomposes overlapping, nested, adjacent, and clipped opaque occluders into disjoint clipPath holes', async () => {
    const runtime = await startRuntime({
      contentHtml: `
        <style>
          .occ { position: fixed; left: 0; top: 0; background: #1a4d8f; }
          main { width: 400px; height: 600px; }
        </style>
        <div id="occ-a" class="occ" data-studyhtml-occluder="opaque"></div>
        <div id="occ-b" class="occ" data-studyhtml-occluder="opaque"></div>
        <div id="occ-c" class="occ" data-studyhtml-occluder="opaque"></div>
        <div id="occ-d" class="occ" data-studyhtml-occluder="opaque"></div>
        <main><p id="p1">Text</p></main>
      `,
    });
    const doc = runtime.dom.window.document;
    const main = doc.querySelector('main')!;
    const setRect = (el: Element, left: number, top: number, right: number, bottom: number) => {
      const rect = { left, top, right, bottom, width: right - left, height: bottom - top, x: left, y: top, toJSON: () => ({}) };
      el.getBoundingClientRect = () => rect as DOMRect;
    };
    setRect(main, 0, 0, 400, 600);
    Object.defineProperty(main, 'clientWidth', { value: 400, configurable: true });
    Object.defineProperty(main, 'scrollHeight', { value: 600, configurable: true });
    // Partially overlapping (A & B), nested inside A (C), adjacent to B (D), and A partially outside overlay left/top.
    setRect(doc.getElementById('occ-a')!, -20, -10, 200, 80);
    setRect(doc.getElementById('occ-b')!, 120, 40, 300, 120);
    setRect(doc.getElementById('occ-c')!, 20, 10, 80, 50);
    setRect(doc.getElementById('occ-d')!, 300, 40, 450, 120);

    runtime.send('SET_MODE', { mode: 'write' });
    runtime.dom.window.dispatchEvent(new runtime.dom.window.Event('resize'));
    await new Promise((resolve) => setTimeout(resolve, 40));

    const pathD = doc.querySelector('#studyhtml-occluder-clip path')?.getAttribute('d') || '';
    const subpaths = [...pathD.matchAll(/M(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)H(-?\d+(?:\.\d+)?)V(-?\d+(?:\.\d+)?)H-?\d+(?:\.\d+)?Z/g)]
      .map((match) => ({
        left: Number(match[1]),
        top: Number(match[2]),
        right: Number(match[3]),
        bottom: Number(match[4]),
      }));
    // First subpath is outer frame; remaining are hole rectangles.
    expect(subpaths.length).toBeGreaterThanOrEqual(2);
    const holes = subpaths.slice(1);
    // Holes must be pairwise disjoint (strictly non-overlapping area).
    for (let i = 0; i < holes.length; i += 1) {
      for (let j = i + 1; j < holes.length; j += 1) {
        const overlapX = Math.min(holes[i].right, holes[j].right) - Math.max(holes[i].left, holes[j].left);
        const overlapY = Math.min(holes[i].bottom, holes[j].bottom) - Math.max(holes[i].top, holes[j].top);
        expect(overlapX > 0.01 && overlapY > 0.01, `holes ${i} and ${j} overlap`).toBe(false);
      }
    }
    // Check sample points inside every occluded union region are covered by exactly 1 hole.
    const countCovering = (x: number, y: number) =>
      holes.filter((h) => x > h.left && x < h.right && y > h.top && y < h.bottom).length;
    expect(countCovering(50, 30)).toBe(1);   // inside A and nested C
    expect(countCovering(150, 60)).toBe(1);  // overlap of A and B
    expect(countCovering(250, 100)).toBe(1); // inside B only
    expect(countCovering(350, 100)).toBe(1); // inside D (clipped to 400)
    expect(countCovering(350, 200)).toBe(0); // visible content outside all occluders
  });

  it('uses order-independent black fill-opacity mask rects when opaque and semi-transparent occluders mix', async () => {
    const runtime = await startRuntime({
      contentHtml: `
        <style>
          .occ { position: fixed; left: 0; top: 0; }
          main { width: 400px; height: 600px; }
        </style>
        <div id="occ-opaque" class="occ" style="background: #1a4d8f;" data-studyhtml-occluder="opaque"></div>
        <div id="occ-semi" class="occ" style="background: rgba(26, 77, 143, 0.5);" data-studyhtml-occluder="0.5"></div>
        <main><p id="p1">Text</p></main>
      `,
    });
    const doc = runtime.dom.window.document;
    const main = doc.querySelector('main')!;
    const setRect = (el: Element, left: number, top: number, right: number, bottom: number) => {
      const rect = { left, top, right, bottom, width: right - left, height: bottom - top, x: left, y: top, toJSON: () => ({}) };
      el.getBoundingClientRect = () => rect as DOMRect;
    };
    setRect(main, 0, 0, 400, 600);
    Object.defineProperty(main, 'clientWidth', { value: 400, configurable: true });
    Object.defineProperty(main, 'scrollHeight', { value: 600, configurable: true });
    setRect(doc.getElementById('occ-opaque')!, 0, 0, 300, 60);
    setRect(doc.getElementById('occ-semi')!, 0, 30, 300, 110);

    runtime.send('SET_MODE', { mode: 'write' });
    runtime.dom.window.dispatchEvent(new runtime.dom.window.Event('resize'));
    await new Promise((resolve) => setTimeout(resolve, 40));

    const mask = doc.querySelector('#studyhtml-occluder-mask')!;
    expect(doc.querySelector('.studyhtml-stroke-content')?.getAttribute('mask')).toBe('url(#studyhtml-occluder-mask)');
    expect(mask.getAttribute('color-interpolation')).toBe('sRGB');
    const rects = [...mask.querySelectorAll('rect')];
    expect(rects.length).toBe(3); // base white + opaque black + semi black
    // Base is pure white.
    expect(rects[0].getAttribute('fill')).toBe('#ffffff');
    // Both occluders MUST use pure black with fill-opacity so later semi-transparent never overwrites opaque.
    expect(rects[1].getAttribute('fill')).toBe('#000000');
    expect(Number(rects[1].getAttribute('fill-opacity'))).toBeCloseTo(1, 2);
    expect(rects[2].getAttribute('fill')).toBe('#000000');
    expect(Number(rects[2].getAttribute('fill-opacity'))).toBeCloseTo(0.5, 2);
  });

  it('places stroke overlay z-index strictly below higher fixed/sticky headers for compositor-synced occlusion', async () => {
    const runtime = await startRuntime({
      contentHtml: `
        <style>
          #fixed-hdr { position: fixed; top: 0; left: 0; right: 0; height: 56px; z-index: 100; background: #1a4d8f; }
          #sticky-hdr { position: sticky; top: 56px; height: 40px; z-index: 80; background: #ffffff; }
          .card { position: relative; z-index: 2; }
          main { width: 400px; height: 600px; }
        </style>
        <header id="fixed-hdr">Header</header>
        <main>
          <div id="sticky-hdr">Sticky</div>
          <div class="card"><p id="p1">Text</p></div>
        </main>
      `,
    });
    const doc = runtime.dom.window.document;
    const main = doc.querySelector('main')!;
    const setRect = (el: Element, left: number, top: number, right: number, bottom: number) => {
      const rect = { left, top, right, bottom, width: right - left, height: bottom - top, x: left, y: top, toJSON: () => ({}) };
      el.getBoundingClientRect = () => rect as DOMRect;
    };
    setRect(main, 0, 0, 400, 600);
    Object.defineProperty(main, 'clientWidth', { value: 400, configurable: true });
    Object.defineProperty(main, 'scrollHeight', { value: 600, configurable: true });
    setRect(doc.getElementById('fixed-hdr')!, 0, 0, 400, 56);
    setRect(doc.getElementById('sticky-hdr')!, 0, 56, 400, 96);

    runtime.send('SET_MODE', { mode: 'write' });
    await new Promise((resolve) => setTimeout(resolve, 40));

    const overlay = doc.querySelector('.studyhtml-stroke-layer') as HTMLElement;
    expect(overlay).toBeTruthy();
    const overlayZ = Number(overlay.style.zIndex);
    // Must be strictly above .card (z-index: 2) and strictly below #sticky-hdr (80) and #fixed-hdr (100).
    expect(overlayZ).toBeGreaterThanOrEqual(2);
    expect(overlayZ).toBeLessThan(80);
    // Because compositor stacks both headers strictly above overlay, no redundant SVG clip-path or mask is needed.
    const contentGroup = doc.querySelector('.studyhtml-stroke-content')!;
    expect(contentGroup.getAttribute('clip-path')).toBeNull();
    expect(contentGroup.getAttribute('mask')).toBeNull();
  });

  it('falls back to SVG clip-path when writable content has z-index higher than an occluder', async () => {
    const runtime = await startRuntime({
      contentHtml: `
        <style>
          #fixed-hdr { position: fixed; top: 0; left: 0; right: 0; height: 56px; z-index: 10; background: #1a4d8f; }
          .card { position: relative; z-index: 50; }
          main { width: 400px; height: 600px; }
        </style>
        <header id="fixed-hdr">Header</header>
        <main>
          <div class="card"><p id="p1">Text</p></div>
        </main>
      `,
    });
    const doc = runtime.dom.window.document;
    const main = doc.querySelector('main')!;
    const setRect = (el: Element, left: number, top: number, right: number, bottom: number) => {
      const rect = { left, top, right, bottom, width: right - left, height: bottom - top, x: left, y: top, toJSON: () => ({}) };
      el.getBoundingClientRect = () => rect as DOMRect;
    };
    setRect(main, 0, 0, 400, 600);
    Object.defineProperty(main, 'clientWidth', { value: 400, configurable: true });
    Object.defineProperty(main, 'scrollHeight', { value: 600, configurable: true });
    setRect(doc.getElementById('fixed-hdr')!, 0, 0, 400, 56);

    runtime.send('SET_MODE', { mode: 'write' });
    await new Promise((resolve) => setTimeout(resolve, 40));

    const overlay = doc.querySelector('.studyhtml-stroke-layer') as HTMLElement;
    expect(Number(overlay.style.zIndex)).toBe(2147483647);
    expect(doc.querySelector('.studyhtml-stroke-content')?.getAttribute('clip-path')).toBe('url(#studyhtml-occluder-clip)');
  });
});
