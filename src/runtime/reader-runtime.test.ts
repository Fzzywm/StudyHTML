// @ts-expect-error jsdom is installed locally but does not ship TypeScript declarations.
import { JSDOM } from 'jsdom';
import { afterEach, describe, expect, it } from 'vitest';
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

function dispatchPointer(dom: InstanceType<typeof JSDOM>, type: string): void {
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
  dom.window.document.querySelector('main')!.dispatchEvent(event);
}

async function startRuntime() {
  const dom = new JSDOM(
    '<!doctype html><title>Runtime fixture</title><main><p>Body</p></main><script id="studyhtml-bootstrap" type="application/json"></script>',
    { runScripts: 'dangerously', pretendToBeVisual: true, url: 'https://document.test/' },
  );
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
    interactive: false,
    outline: [],
    bodyStrokeAnchorIds: [],
    adapterPlan: { rootSelector: 'main', annotationMode: 'fixed' },
    settings: { mode: 'write', tool: 'pen', bodyLogicalWidth: 980 },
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
    StudyHTMLRuntime: { getState: () => { strokes: Array<{ id: string }> } };
  }).StudyHTMLRuntime.getState();

  return { dom, messages, send, state };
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
