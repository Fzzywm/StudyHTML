import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DiagnosticsPanel } from './DiagnosticsPanel';
import { DiagnosticsRecorder } from './recorder';

const originalCreateObjectURL = URL.createObjectURL;
const originalRevokeObjectURL = URL.revokeObjectURL;

afterEach(() => {
  cleanup();
  URL.createObjectURL = originalCreateObjectURL;
  URL.revokeObjectURL = originalRevokeObjectURL;
  vi.useRealTimers();
  vi.restoreAllMocks();
});

function recorder() {
  return new DiagnosticsRecorder({
    environmentProvider: async () => ({ buildId: 'test-build' }),
    scheduleFrame: () => () => undefined,
  });
}

describe('DiagnosticsPanel', () => {
  it('stays hidden until explicitly opened', () => {
    render(<DiagnosticsPanel open={false} recorder={recorder()} recording={false} onClose={vi.fn()} onRecordingChange={vi.fn()} />);
    expect(screen.queryByRole('dialog', { name: '真机诊断' })).not.toBeInTheDocument();
  });

  it('starts and stops recording through the requested workflow', () => {
    const diagnostics = recorder();
    const onRecordingChange = vi.fn();
    const { rerender } = render(<DiagnosticsPanel open recorder={diagnostics} recording={false} onClose={vi.fn()} onRecordingChange={onRecordingChange} />);

    expect(screen.getByText('开始记录 → 重现问题 → 停止记录 → 导出报告')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '开始记录' }));
    expect(diagnostics.isRecording()).toBe(true);
    expect(onRecordingChange).toHaveBeenLastCalledWith(true);

    rerender(<DiagnosticsPanel open recorder={diagnostics} recording onClose={vi.fn()} onRecordingChange={onRecordingChange} />);
    fireEvent.click(screen.getByRole('button', { name: '停止记录' }));
    expect(diagnostics.isRecording()).toBe(false);
    expect(onRecordingChange).toHaveBeenLastCalledWith(false);
  });

  it('updates the summary at a low frequency rather than on every event', () => {
    vi.useFakeTimers();
    const diagnostics = recorder();
    diagnostics.start();
    render(<DiagnosticsPanel open recorder={diagnostics} recording onClose={vi.fn()} onRecordingChange={vi.fn()} />);
    expect(screen.getByTestId('diagnostics-event-count')).toHaveTextContent('0');

    act(() => diagnostics.mark('one'));
    expect(screen.getByTestId('diagnostics-event-count')).toHaveTextContent('0');
    act(() => vi.advanceTimersByTime(500));
    expect(screen.getByTestId('diagnostics-event-count')).toHaveTextContent('1');
  });

  it('marks the selected scene in the current recording', () => {
    const diagnostics = recorder();
    diagnostics.start();
    render(<DiagnosticsPanel open recorder={diagnostics} recording onClose={vi.fn()} onRecordingChange={vi.fn()} />);

    fireEvent.change(screen.getByRole('combobox', { name: '诊断场景' }), { target: { value: 'note-handwriting' } });
    fireEvent.click(screen.getByRole('button', { name: '标记场景' }));

    expect(diagnostics.getSnapshot().sceneMarkers).toEqual([
      { at: expect.any(Number), scene: 'note-handwriting' },
    ]);
  });

  it('exports a sanitized JSON report as a download', async () => {
    const diagnostics = recorder();
    diagnostics.start();
    diagnostics.mark('phase', { bytes: 100, fileName: 'private.html' });
    diagnostics.stop();
    URL.createObjectURL = vi.fn(() => 'blob:diagnostics');
    URL.revokeObjectURL = vi.fn();
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
    render(<DiagnosticsPanel open recorder={diagnostics} recording={false} onClose={vi.fn()} onRecordingChange={vi.fn()} />);

    fireEvent.click(screen.getByRole('button', { name: '导出 JSON' }));

    await waitFor(() => expect(click).toHaveBeenCalledTimes(1));
    expect(URL.createObjectURL).toHaveBeenCalledTimes(1);
    const blob = (URL.createObjectURL as ReturnType<typeof vi.fn>).mock.calls[0][0] as Blob;
    const text = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(reader.error);
      reader.readAsText(blob);
    });
    expect(text).toContain('test-build');
    expect(text).not.toContain('private.html');
  });

  it('delegates Android report export to the platform adapter', async () => {
    const diagnostics = recorder();
    const exportReport = vi.fn(async (_json: string) => undefined);
    render(
      <DiagnosticsPanel
        open
        recorder={diagnostics}
        recording={false}
        onClose={vi.fn()}
        onRecordingChange={vi.fn()}
        onExportReport={exportReport}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: '导出 JSON' }));

    await waitFor(() => expect(exportReport).toHaveBeenCalledTimes(1));
    expect(exportReport.mock.calls[0][0]).toContain('test-build');
  });
});
