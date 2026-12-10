import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PwaNotice } from './PwaNotice';

afterEach(cleanup);

describe('PwaNotice', () => {
  it('stays out of the way when no status needs attention', () => {
    render(
      <PwaNotice
        availability="ready"
        offline={false}
        updateAvailable={false}
        canUpdate
        storagePressure="ok"
        error={null}
        onUpdate={() => undefined}
      />,
    );

    expect(screen.queryByTestId('pwa-notice')).not.toBeInTheDocument();
  });

  it('allows the update action to flush pending writes before reloading', () => {
    const onUpdate = vi.fn();
    const { rerender } = render(
      <PwaNotice
        availability="ready"
        offline={false}
        updateAvailable
        canUpdate={false}
        updating={false}
        storagePressure="ok"
        error={null}
        onUpdate={onUpdate}
      />,
    );

    const button = screen.getByRole('button', { name: '保存并更新' });
    expect(button).toBeEnabled();
    fireEvent.click(button);
    expect(onUpdate).toHaveBeenCalledTimes(1);

    rerender(
      <PwaNotice
        availability="ready"
        offline={false}
        updateAvailable
        canUpdate
        updating={false}
        storagePressure="ok"
        error={null}
        onUpdate={onUpdate}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: '更新并重新载入' }));
    expect(onUpdate).toHaveBeenCalledTimes(2);
  });

  it('disables the update action while the final save barrier is running', () => {
    const onUpdate = vi.fn();
    render(
      <PwaNotice
        availability="ready"
        offline={false}
        updateAvailable
        canUpdate
        updating
        storagePressure="ok"
        error={null}
        onUpdate={onUpdate}
      />,
    );

    const button = screen.getByRole('button', { name: '正在保存并更新…' });
    expect(button).toBeDisabled();
    fireEvent.click(button);
    expect(onUpdate).not.toHaveBeenCalled();
  });

  it('explains insecure HTTP, offline use and storage pressure without a modal', () => {
    render(
      <PwaNotice
        availability="insecure"
        offline
        updateAvailable={false}
        canUpdate={false}
        updating={false}
        storagePressure="critical"
        error={null}
        onUpdate={() => undefined}
      />,
    );

    const notice = screen.getByTestId('pwa-notice');
    expect(notice).toHaveTextContent('离线缓存不可用');
    expect(notice).toHaveTextContent('当前离线');
    expect(notice).toHaveTextContent('存储空间紧张');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});
