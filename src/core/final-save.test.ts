import { describe, expect, it, vi } from 'vitest';
import { FinalSaveCoordinator } from './final-save';

function deferred<T = void>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe('FinalSaveCoordinator', () => {
  it('orders preparation, freezing, draining, and saved phases', async () => {
    const coordinator = new FinalSaveCoordinator();
    const phases: string[] = [];

    await coordinator.prepare({
      beforeFreeze: async () => {
        phases.push(coordinator.phase);
        await coordinator.runWrite(async () => undefined, { allowDuringSave: true });
      },
      freezeInputs: async () => {
        phases.push(coordinator.phase);
        await coordinator.runWrite(async () => undefined, { allowDuringSave: true });
      },
      verifyDry: () => {
        phases.push(coordinator.phase);
      },
    });

    phases.push(coordinator.phase);
    expect(phases).toEqual(['preparing', 'freezing', 'draining', 'saved']);
    expect(coordinator.isLocked).toBe(true);
  });

  it('drains writes that started before preparation', async () => {
    const coordinator = new FinalSaveCoordinator();
    const write = deferred();
    const pending = coordinator.runWrite(() => write.promise);
    const preparation = coordinator.prepare();

    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    expect(coordinator.phase).toBe('draining');
    write.resolve();
    await pending;
    await preparation;

    expect(coordinator.pendingWrites).toBe(0);
    expect(coordinator.phase).toBe('saved');
  });

  it('rejects late writes while draining and while PWA activation remains locked', async () => {
    const coordinator = new FinalSaveCoordinator();
    const write = deferred();
    const pending = coordinator.runWrite(() => write.promise);
    const preparation = coordinator.prepare({ lockAfter: true });
    await new Promise<void>((resolve) => setTimeout(resolve, 0));

    await expect(coordinator.runWrite(async () => undefined, { allowDuringSave: true }))
      .rejects.toThrow('最终保存正在排空写入');
    write.resolve();
    await pending;
    await preparation;
    await expect(coordinator.runWrite(async () => undefined)).rejects.toThrow('最终保存已完成');
  });

  it('unlocks after failure and allows a later retry', async () => {
    const coordinator = new FinalSaveCoordinator();

    await expect(coordinator.prepare({
      freezeInputs: async () => {
        throw new Error('disk full');
      },
    })).rejects.toThrow('disk full');

    expect(coordinator.phase).toBe('failed');
    expect(coordinator.isLocked).toBe(false);
    await expect(coordinator.runWrite(async () => 'ok')).resolves.toBe('ok');
    expect(coordinator.phase).toBe('idle');
  });

  it('supports repeated Android lifecycle saves without retaining the lock', async () => {
    const coordinator = new FinalSaveCoordinator();

    await coordinator.prepare({ lockAfter: false });
    expect(coordinator.phase).toBe('saved');
    expect(coordinator.isBusy).toBe(false);
    await coordinator.runWrite(async () => undefined);
    await coordinator.prepare({ lockAfter: false });

    expect(coordinator.phase).toBe('saved');
    expect(coordinator.isLocked).toBe(false);
  });

  it('rejects concurrent preparation and honors cancellation', async () => {
    const coordinator = new FinalSaveCoordinator();
    const freeze = deferred();
    const preparation = coordinator.prepare({ freezeInputs: () => freeze.promise });
    await Promise.resolve();

    await expect(coordinator.prepare()).rejects.toThrow('已有最终保存正在进行');
    coordinator.cancel();
    freeze.resolve();
    await expect(preparation).rejects.toThrow('最终保存已取消');
    expect(coordinator.phase).toBe('idle');
  });

  it('does not report a failed dry check as saved', async () => {
    const coordinator = new FinalSaveCoordinator();
    const verifyDry = vi.fn(() => {
      throw new Error('settings dirty');
    });

    await expect(coordinator.prepare({ verifyDry })).rejects.toThrow('settings dirty');

    expect(verifyDry).toHaveBeenCalledTimes(1);
    expect(coordinator.phase).toBe('failed');
    expect(coordinator.isLocked).toBe(false);
  });
});
