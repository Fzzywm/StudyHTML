export type DiagnosticScope = 'scroll' | 'handwriting';
export type DiagnosticScene = 'layout' | 'scrolling' | 'body-handwriting' | 'note-handwriting';

export interface DiagnosticSceneMarker {
  at: number;
  scene: DiagnosticScene;
}

export interface DiagnosticEvent {
  at: number;
  name: string;
  data?: Record<string, number | boolean | null>;
}

export interface DiagnosticTiming {
  count: number;
  totalMs: number;
  maxMs: number;
  lastMs: number;
}

export interface DiagnosticFrameStats {
  sampleCount: number;
  medianMs: number;
  p95Ms: number;
  maxMs: number;
  over33Ms: number;
  over50Ms: number;
}

export interface DiagnosticPointerStats {
  count: number;
  minPressure: number;
  maxPressure: number;
  maxIntervalMs: number;
  coalescedEvents: number;
}

export interface RuntimeDiagnosticsPayload {
  at: number;
  runtimeVersion: string;
  event?: 'runtime-ready' | 'mathjax-complete' | 'layout-settled' | 'scroll-start' | 'scroll-end' | 'handwriting-start' | 'handwriting-end';
  counters?: Record<string, number>;
  timings?: Record<string, { count: number; totalMs: number; maxMs: number }>;
  layout?: {
    viewportWidth: number;
    viewportHeight: number;
    documentClientHeight: number;
    documentClientWidth: number;
    documentScrollHeight: number;
    documentScrollWidth: number;
    bodyWidth: number;
    bodyHeight: number;
    bodyScrollWidth: number;
    bodyScrollHeight: number;
    contentWidth: number;
    contentHeight: number;
    contentScrollWidth: number;
    contentScrollHeight: number;
    overlayWidth: number;
    overlayHeight: number;
    overlayScrollWidth: number;
    overlayScrollHeight: number;
    lastContentOffsetTop: number;
    lastContentBottom: number;
    lastContentOffsetBottom: number;
  };
  nodes?: { body: number; annotation: number; legacyLayers: number };
  pointers?: Record<string, DiagnosticPointerStats>;
}

export interface DiagnosticReport {
  schemaVersion: 1;
  recording: boolean;
  startedAt: string | null;
  stoppedAt: string | null;
  durationMs: number;
  environment: Record<string, unknown>;
  runtimeVersion: string | null;
  events: DiagnosticEvent[];
  counters: Record<string, number>;
  timings: Record<string, DiagnosticTiming>;
  pointers: Record<string, DiagnosticPointerStats>;
  frameStats: Record<'all' | DiagnosticScope, DiagnosticFrameStats>;
  longTasks: { count: number; maxMs: number; entries: Array<{ at: number; durationMs: number }> };
  runtimeSnapshots: RuntimeDiagnosticsPayload[];
  outerLayouts: unknown[];
  databaseStats: Record<string, unknown>;
  sceneMarkers: DiagnosticSceneMarker[];
}

export interface DiagnosticsRecorderOptions {
  environmentProvider: () => Promise<Record<string, unknown>>;
  maxEvents?: number;
  maxFrameSamples?: number;
  maxLongTasks?: number;
  maxRuntimeSnapshots?: number;
  maxOuterLayouts?: number;
  maxSceneMarkers?: number;
  scheduleFrame?: (callback: FrameRequestCallback) => () => void;
}

interface FrameSample {
  at: number;
  durationMs: number;
  scope: 'all' | DiagnosticScope;
}

function browserFrameScheduler(callback: FrameRequestCallback): () => void {
  const id = requestAnimationFrame(callback);
  return () => cancelAnimationFrame(id);
}

function nowMs(): number {
  return typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now()
    : Date.now();
}

function percentile(values: number[], ratio: number): number {
  if (!values.length) return 0;
  const sorted = [...values].sort((left, right) => left - right);
  const index = Math.max(0, Math.min(sorted.length - 1, Math.ceil(sorted.length * ratio) - 1));
  return sorted[index];
}

function frameStats(samples: FrameSample[]): DiagnosticFrameStats {
  const durations = samples.map((sample) => sample.durationMs);
  return {
    sampleCount: samples.length,
    medianMs: percentile(durations, 0.5),
    p95Ms: percentile(durations, 0.95),
    maxMs: durations.length ? Math.max(...durations) : 0,
    over33Ms: durations.filter((duration) => duration > 33).length,
    over50Ms: durations.filter((duration) => duration > 50).length,
  };
}

function emptyFrameStats(): DiagnosticFrameStats {
  return { sampleCount: 0, medianMs: 0, p95Ms: 0, maxMs: 0, over33Ms: 0, over50Ms: 0 };
}

function boundedPush<T>(items: T[], value: T, limit: number): void {
  items.push(value);
  if (items.length > limit) items.splice(0, items.length - limit);
}

export class DiagnosticsRecorder {
  private readonly environmentProvider: () => Promise<Record<string, unknown>>;
  private readonly maxEvents: number;
  private readonly maxFrameSamples: number;
  private readonly maxLongTasks: number;
  private readonly maxRuntimeSnapshots: number;
  private readonly maxOuterLayouts: number;
  private readonly maxSceneMarkers: number;
  private readonly scheduleFrame: (callback: FrameRequestCallback) => () => void;
  private recording = false;
  private startedAt: string | null = null;
  private stoppedAt: string | null = null;
  private startedClock = 0;
  private stopClock = 0;
  private cancelFrame: (() => void) | null = null;
  private observer: PerformanceObserver | null = null;
  private lastFrameAt: number | null = null;
  private readonly activeScopes = new Set<DiagnosticScope>();
  private environment: Record<string, unknown> = {};
  private runtimeVersion: string | null = null;
  private events: DiagnosticEvent[] = [];
  private counters: Record<string, number> = {};
  private timings: Record<string, DiagnosticTiming> = {};
  private pointers: Record<string, DiagnosticPointerStats> = {};
  private frames: FrameSample[] = [];
  private longTaskCount = 0;
  private longTaskMax = 0;
  private longTaskEntries: Array<{ at: number; durationMs: number }> = [];
  private runtimeSnapshots: RuntimeDiagnosticsPayload[] = [];
  private outerLayouts: unknown[] = [];
  private databaseStats: Record<string, unknown> = {};
  private sceneMarkers: DiagnosticSceneMarker[] = [];

  constructor(options: DiagnosticsRecorderOptions) {
    this.environmentProvider = options.environmentProvider;
    this.maxEvents = options.maxEvents ?? 300;
    this.maxFrameSamples = options.maxFrameSamples ?? 1200;
    this.maxLongTasks = options.maxLongTasks ?? 100;
    this.maxRuntimeSnapshots = options.maxRuntimeSnapshots ?? 120;
    this.maxOuterLayouts = options.maxOuterLayouts ?? 120;
    this.maxSceneMarkers = options.maxSceneMarkers ?? 100;
    this.scheduleFrame = options.scheduleFrame ?? browserFrameScheduler;
  }

  start(): void {
    if (this.recording) return;
    this.recording = true;
    this.startedAt = new Date().toISOString();
    this.stoppedAt = null;
    this.startedClock = nowMs();
    this.stopClock = 0;
    this.events = [];
    this.counters = {};
    this.timings = {};
    this.pointers = {};
    this.frames = [];
    this.longTaskCount = 0;
    this.longTaskMax = 0;
    this.longTaskEntries = [];
    this.runtimeSnapshots = [];
    this.outerLayouts = [];
    this.databaseStats = {};
    this.sceneMarkers = [];
    this.runtimeVersion = null;
    this.lastFrameAt = null;
    this.activeScopes.clear();
    this.scheduleNextFrame();
    this.observeLongTasks();
    void this.refreshEnvironment();
  }

  stop(): void {
    if (!this.recording) return;
    this.recording = false;
    this.stopClock = nowMs();
    this.stoppedAt = new Date().toISOString();
    this.cancelFrame?.();
    this.cancelFrame = null;
    this.observer?.disconnect();
    this.observer = null;
    this.activeScopes.clear();
  }

  isRecording(): boolean {
    return this.recording;
  }

  mark(name: string, data?: Record<string, unknown>): void {
    if (!this.recording) return;
    const safeData: Record<string, number | boolean | null> = {};
    for (const [key, value] of Object.entries(data || {})) {
      if (/file|text|stroke|note|content|title|course|name|id|url|path/i.test(key)) continue;
      if (typeof value === 'number' && Number.isFinite(value)) safeData[key] = value;
      else if (typeof value === 'boolean' || value === null) safeData[key] = value;
    }
    boundedPush(this.events, {
      at: Date.now(),
      name: name.slice(0, 80),
      ...(Object.keys(safeData).length ? { data: safeData } : {}),
    }, this.maxEvents);
  }

  count(name: string, amount = 1): void {
    if (!this.recording || !Number.isFinite(amount)) return;
    this.counters[name] = (this.counters[name] || 0) + amount;
  }

  measure<T>(name: string, operation: () => T): T {
    if (!this.recording) return operation();
    const start = nowMs();
    try {
      return operation();
    } finally {
      this.recordTiming(name, nowMs() - start);
    }
  }

  recordDuration(name: string, durationMs: number): void {
    if (!this.recording || !Number.isFinite(durationMs) || durationMs < 0) return;
    this.recordTiming(name, durationMs);
  }

  async measureAsync<T>(name: string, operation: () => Promise<T>): Promise<T> {
    if (!this.recording) return operation();
    const start = nowMs();
    try {
      return await operation();
    } finally {
      this.recordTiming(name, nowMs() - start);
    }
  }

  recordPointer(input: {
    surface: 'body' | 'note';
    pointerType: string;
    pressure: number;
    intervalMs?: number;
    coalescedEvents?: number;
  }): void {
    if (!this.recording || !['pen', 'touch', 'mouse'].includes(input.pointerType)) return;
    const key = `${input.surface}:${input.pointerType}`;
    const current = this.pointers[key] || {
      count: 0,
      minPressure: Number.POSITIVE_INFINITY,
      maxPressure: Number.NEGATIVE_INFINITY,
      maxIntervalMs: 0,
      coalescedEvents: 0,
    };
    const pressure = Number.isFinite(input.pressure) ? input.pressure : 0;
    this.pointers[key] = {
      count: current.count + 1,
      minPressure: Math.min(current.minPressure, pressure),
      maxPressure: Math.max(current.maxPressure, pressure),
      maxIntervalMs: Math.max(current.maxIntervalMs, input.intervalMs || 0),
      coalescedEvents: current.coalescedEvents + (input.coalescedEvents || 0),
    };
  }

  beginScope(scope: DiagnosticScope): void {
    if (!this.recording) return;
    if (!this.activeScopes.size) this.lastFrameAt = null;
    this.activeScopes.add(scope);
  }

  endScope(scope: DiagnosticScope): void {
    if (!this.recording) return;
    this.activeScopes.delete(scope);
    this.lastFrameAt = null;
  }

  captureOuterLayout(layout: unknown): void {
    if (!this.recording || !layout) return;
    boundedPush(this.outerLayouts, layout, this.maxOuterLayouts);
  }

  markScene(scene: DiagnosticScene): void {
    if (!this.recording || !['layout', 'scrolling', 'body-handwriting', 'note-handwriting'].includes(scene)) return;
    boundedPush(this.sceneMarkers, { at: Date.now(), scene }, this.maxSceneMarkers);
    this.mark(`scene:${scene}`);
  }

  ingestRuntime(payload: RuntimeDiagnosticsPayload): void {
    if (!this.recording) return;
    this.runtimeVersion = payload.runtimeVersion || this.runtimeVersion;
    if (payload.event) {
      this.mark(`runtime:${payload.event}`);
      if (payload.event === 'scroll-start') this.beginScope('scroll');
      if (payload.event === 'scroll-end') this.endScope('scroll');
      if (payload.event === 'handwriting-start') this.beginScope('handwriting');
      if (payload.event === 'handwriting-end') this.endScope('handwriting');
    }
    boundedPush(this.runtimeSnapshots, payload, this.maxRuntimeSnapshots);
  }

  setDatabaseStats(stats: Record<string, unknown>): void {
    if (!this.recording) return;
    this.databaseStats = stats;
  }

  getSnapshot(): DiagnosticReport {
    const durationMs = this.recording
      ? nowMs() - this.startedClock
      : this.stopClock - this.startedClock;
    return {
      schemaVersion: 1,
      recording: this.recording,
      startedAt: this.startedAt,
      stoppedAt: this.stoppedAt,
      durationMs: this.startedAt ? Math.max(0, durationMs) : 0,
      environment: { ...this.environment },
      runtimeVersion: this.runtimeVersion,
      events: this.events.map((event) => ({ ...event, ...(event.data ? { data: { ...event.data } } : {}) })),
      counters: { ...this.counters },
      timings: Object.fromEntries(Object.entries(this.timings).map(([key, value]) => [key, { ...value }])),
      pointers: Object.fromEntries(Object.entries(this.pointers).map(([key, value]) => [key, { ...value }])),
      frameStats: {
        all: frameStats(this.frames),
        scroll: frameStats(this.frames.filter((sample) => sample.scope === 'scroll')),
        handwriting: frameStats(this.frames.filter((sample) => sample.scope === 'handwriting')),
      },
      longTasks: {
        count: this.longTaskCount,
        maxMs: this.longTaskMax,
        entries: this.longTaskEntries.map((entry) => ({ ...entry })),
      },
      runtimeSnapshots: this.runtimeSnapshots.map((snapshot) => ({ ...snapshot })),
      outerLayouts: [...this.outerLayouts],
      databaseStats: { ...this.databaseStats },
      sceneMarkers: this.sceneMarkers.map((marker) => ({ ...marker })),
    };
  }

  async exportJson(): Promise<string> {
    await this.refreshEnvironment();
    return JSON.stringify(this.getSnapshot(), null, 2);
  }

  private async refreshEnvironment(): Promise<void> {
    try {
      this.environment = await this.environmentProvider();
    } catch {
      this.environment = { unavailable: ['environment'] };
    }
  }

  private recordTiming(name: string, durationMs: number): void {
    const current = this.timings[name] || { count: 0, totalMs: 0, maxMs: 0, lastMs: 0 };
    this.timings[name] = {
      count: current.count + 1,
      totalMs: current.totalMs + durationMs,
      maxMs: Math.max(current.maxMs, durationMs),
      lastMs: durationMs,
    };
  }

  private scheduleNextFrame(): void {
    this.cancelFrame = this.scheduleFrame((time) => {
      if (!this.recording) return;
      if (this.lastFrameAt !== null) {
        const durationMs = Math.max(0, time - this.lastFrameAt);
        if (durationMs > 0 && durationMs < 10_000) {
          const scope = this.activeScopes.has('handwriting')
            ? 'handwriting'
            : this.activeScopes.has('scroll')
              ? 'scroll'
              : 'all';
          boundedPush(this.frames, { at: time, durationMs, scope }, this.maxFrameSamples);
        }
      }
      this.lastFrameAt = time;
      this.scheduleNextFrame();
    });
  }

  private observeLongTasks(): void {
    if (typeof PerformanceObserver === 'undefined') return;
    try {
      this.observer = new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) {
          this.longTaskCount += 1;
          this.longTaskMax = Math.max(this.longTaskMax, entry.duration);
          boundedPush(this.longTaskEntries, { at: entry.startTime, durationMs: entry.duration }, this.maxLongTasks);
        }
      });
      this.observer.observe({ entryTypes: ['longtask'] });
    } catch {
      this.observer = null;
    }
  }
}
