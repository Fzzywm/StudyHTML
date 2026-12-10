export type FinalSavePhase = 'idle' | 'preparing' | 'freezing' | 'draining' | 'saved' | 'failed';

export interface FinalSaveOptions {
  lockAfter?: boolean;
  beforeFreeze?: () => void | Promise<void>;
  freezeInputs?: () => void | Promise<void>;
  verifyDry?: () => void | Promise<void>;
}

export interface FinalSaveWriteOptions {
  allowDuringSave?: boolean;
}

export class FinalSaveCoordinator {
  private currentPhase: FinalSavePhase = 'idle';
  private locked = false;
  private pending = 0;
  private generation = 0;
  private readonly drainWaiters = new Set<() => void>();

  get phase(): FinalSavePhase {
    return this.currentPhase;
  }

  get pendingWrites(): number {
    return this.pending;
  }

  get isLocked(): boolean {
    return this.locked;
  }

  get isBusy(): boolean {
    return this.locked ||
      this.currentPhase === 'preparing' ||
      this.currentPhase === 'freezing' ||
      this.currentPhase === 'draining';
  }

  async runWrite<T>(operation: () => Promise<T>, options: FinalSaveWriteOptions = {}): Promise<T> {
    if (this.locked || this.currentPhase === 'draining') {
      throw new Error(this.locked
        ? '最终保存已完成，本地写入已锁定。'
        : '最终保存正在排空写入，请稍候。');
    }
    if (this.isBusy && !options.allowDuringSave) {
      throw new Error('最终保存正在进行，请稍候。');
    }
    if (this.currentPhase === 'saved' || this.currentPhase === 'failed') this.currentPhase = 'idle';
    this.pending += 1;
    try {
      return await operation();
    } finally {
      this.pending -= 1;
      if (this.pending === 0) {
        const waiters = [...this.drainWaiters];
        this.drainWaiters.clear();
        waiters.forEach((resolve) => resolve());
      }
    }
  }

  async prepare(options: FinalSaveOptions = {}): Promise<void> {
    if (this.isBusy) throw new Error('已有最终保存正在进行，请稍候。');
    if (this.currentPhase === 'saved' || this.currentPhase === 'failed') this.currentPhase = 'idle';
    const generation = ++this.generation;
    this.locked = false;
    this.currentPhase = 'preparing';
    try {
      await options.beforeFreeze?.();
      this.ensureActive(generation);
      this.currentPhase = 'freezing';
      await options.freezeInputs?.();
      this.ensureActive(generation);
      this.currentPhase = 'draining';
      await this.drain();
      this.ensureActive(generation);
      await options.verifyDry?.();
      this.ensureActive(generation);
      this.currentPhase = 'saved';
      this.locked = options.lockAfter ?? true;
    } catch (error) {
      if (generation === this.generation) {
        this.currentPhase = 'failed';
        this.locked = false;
      }
      throw error;
    }
  }

  cancel(): void {
    this.generation += 1;
    this.locked = false;
    this.currentPhase = 'idle';
    const waiters = [...this.drainWaiters];
    this.drainWaiters.clear();
    waiters.forEach((resolve) => resolve());
  }

  release(): void {
    if (this.isBusy) return;
    this.generation += 1;
    this.locked = false;
    this.currentPhase = 'idle';
  }

  private ensureActive(generation: number): void {
    if (generation !== this.generation) throw new Error('最终保存已取消。');
  }

  private async drain(): Promise<void> {
    while (this.pending > 0) {
      await new Promise<void>((resolve) => this.drainWaiters.add(resolve));
    }
  }
}
