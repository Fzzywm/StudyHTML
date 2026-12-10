import { afterEach, describe, expect, it, vi } from 'vitest';
import { DiagnosticsRecorder } from './recorder';

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function frameHarness(maxFrameSamples = 1200) {
  const callbacks: FrameRequestCallback[] = [];
  const recorder = new DiagnosticsRecorder({
    environmentProvider: async () => ({ buildId: 'test-build', appVersion: '0.5.3-dev' }),
    maxFrameSamples,
    scheduleFrame: (callback) => {
      callbacks.push(callback);
      return () => undefined;
    },
  });
  return {
    recorder,
    frame(time: number) {
      const callback = callbacks.shift();
      expect(callback).toBeDefined();
      callback!(time);
    },
  };
}

describe('DiagnosticsRecorder', () => {
  it('does not sample or retain events until recording starts', () => {
    const { recorder } = frameHarness();

    recorder.mark('file-selected', { bytes: 10, fileName: 'private.html' });
    recorder.count('react-render');
    recorder.recordPointer({ surface: 'note', pointerType: 'pen', pressure: 0.5, intervalMs: 10, coalescedEvents: 1 });

    expect(recorder.isRecording()).toBe(false);
    expect(recorder.getSnapshot().events).toEqual([]);
    expect(recorder.getSnapshot().counters).toEqual({});
    expect(recorder.getSnapshot().pointers).toEqual({});
  });

  it('bounds events, frame samples, long tasks, and runtime snapshots', () => {
    vi.useFakeTimers();
    let observerCallback: PerformanceObserverCallback | undefined;
    vi.stubGlobal('PerformanceObserver', class {
      observe = vi.fn();
      disconnect = vi.fn();
      constructor(callback: PerformanceObserverCallback) {
        observerCallback = callback;
      }
    });
    const callbacks: FrameRequestCallback[] = [];
    const recorder = new DiagnosticsRecorder({
      environmentProvider: async () => ({}),
      maxEvents: 2,
      maxFrameSamples: 2,
      maxLongTasks: 1,
      maxRuntimeSnapshots: 1,
      scheduleFrame: (callback) => {
        callbacks.push(callback);
        return () => undefined;
      },
    });

    recorder.start();
    recorder.mark('one');
    recorder.mark('two');
    recorder.mark('three');
    for (const time of [0, 16, 32, 48]) {
      const callback = callbacks.shift()!;
      callback(time);
    }
    observerCallback?.({
      getEntries: () => [
        { duration: 80, startTime: 1 } as PerformanceEntry,
        { duration: 120, startTime: 2 } as PerformanceEntry,
      ],
    } as unknown as PerformanceObserverEntryList, {} as PerformanceObserver);
    for (let index = 0; index < 2; index += 1) {
      recorder.ingestRuntime({
        at: index,
        runtimeVersion: 'runtime-test',
        counters: { renderDraft: index },
      });
    }
    recorder.stop();

    const report = recorder.getSnapshot();
    expect(report.events.map((event) => event.name)).toEqual(['two', 'three']);
    expect(report.frameStats.all.sampleCount).toBe(2);
    expect(report.longTasks.entries).toHaveLength(1);
    expect(report.longTasks.count).toBe(2);
    expect(report.longTasks.maxMs).toBe(120);
    expect(report.runtimeSnapshots).toHaveLength(1);
  });

  it('separates handwriting and scroll frame timings', () => {
    const { recorder, frame } = frameHarness();
    recorder.start();

    recorder.beginScope('handwriting');
    frame(0);
    frame(16);
    recorder.endScope('handwriting');
    recorder.beginScope('scroll');
    frame(32);
    frame(65);
    recorder.endScope('scroll');
    recorder.stop();

    const report = recorder.getSnapshot();
    expect(report.frameStats.handwriting.medianMs).toBe(16);
    expect(report.frameStats.handwriting.p95Ms).toBe(16);
    expect(report.frameStats.scroll.medianMs).toBe(33);
    expect(report.frameStats.scroll.p95Ms).toBe(33);
  });

  it('bounds scene markers while keeping one multi-scene recording', () => {
    const recorder = new DiagnosticsRecorder({
      environmentProvider: async () => ({}),
      maxSceneMarkers: 2,
      scheduleFrame: () => () => undefined,
    });
    recorder.start();
    recorder.markScene('layout');
    recorder.markScene('body-handwriting');
    recorder.markScene('note-handwriting');
    recorder.stop();

    const report = recorder.getSnapshot();
    expect(report.sceneMarkers.map((marker) => marker.scene)).toEqual(['body-handwriting', 'note-handwriting']);
    expect(report.events.map((event) => event.name)).toEqual([
      'scene:layout',
      'scene:body-handwriting',
      'scene:note-handwriting',
    ]);
  });

  it('aggregates pointer pressure and event frequency without coordinates', () => {
    const { recorder } = frameHarness();
    recorder.start();
    recorder.recordPointer({ surface: 'note', pointerType: 'pen', pressure: 0.2, intervalMs: 10, coalescedEvents: 1 });
    recorder.recordPointer({ surface: 'note', pointerType: 'pen', pressure: 0.8, intervalMs: 20, coalescedEvents: 2 });
    recorder.recordPointer({ surface: 'body', pointerType: 'touch', pressure: 0.5, intervalMs: 30, coalescedEvents: 0 });
    recorder.stop();

    expect(recorder.getSnapshot().pointers).toEqual({
      'note:pen': { count: 2, minPressure: 0.2, maxPressure: 0.8, maxIntervalMs: 20, coalescedEvents: 3 },
      'body:touch': { count: 1, minPressure: 0.5, maxPressure: 0.5, maxIntervalMs: 30, coalescedEvents: 0 },
    });
  });

  it('records externally measured render durations only while recording', () => {
    const { recorder } = frameHarness();
    recorder.recordDuration('note-draft-render', 12);
    recorder.start();
    recorder.recordDuration('note-draft-render', 16);
    recorder.recordDuration('note-draft-render', Number.NaN);
    recorder.stop();

    expect(recorder.getSnapshot().timings['note-draft-render']).toEqual({
      count: 1,
      totalMs: 16,
      maxMs: 16,
      lastMs: 16,
    });
  });

  it('excludes sensitive strings from marks and exported JSON', async () => {
    const { recorder } = frameHarness();
    recorder.start();
    recorder.mark('file-selected', {
      bytes: 123,
      fileName: 'private-course.html',
      text: 'secret lesson',
      strokeId: 'stroke-1',
      note: 'private note',
    });
    recorder.stop();

    const json = await recorder.exportJson();
    expect(json).not.toContain('private-course.html');
    expect(json).not.toContain('secret lesson');
    expect(json).not.toContain('stroke-1');
    expect(json).not.toContain('private note');
    expect(recorder.getSnapshot().events[0].data).toEqual({ bytes: 123 });
  });

  it('refreshes environment evidence when exporting', async () => {
    const environmentProvider = vi.fn().mockResolvedValue({ buildId: 'build-42', cacheNames: ['shell-1'] });
    const recorder = new DiagnosticsRecorder({ environmentProvider });
    recorder.start();
    recorder.stop();

    const json = await recorder.exportJson();
    expect(environmentProvider).toHaveBeenCalledTimes(2);
    expect(JSON.parse(json).environment).toEqual({ buildId: 'build-42', cacheNames: ['shell-1'] });
  });
});
