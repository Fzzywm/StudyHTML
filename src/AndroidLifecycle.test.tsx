import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from './App';
import { db, importDocument } from './storage';

const readerHandle = vi.hoisted(() => ({
  prepareFinalSave: vi.fn(),
  cancelFinalSavePreparation: vi.fn(),
}));

vi.mock('./components/ReaderPage', async () => {
  const React = await import('react');
  const MockReaderPage = React.forwardRef(function MockReaderPage(_props: unknown, ref: React.ForwardedRef<unknown>) {
    React.useImperativeHandle(ref, () => readerHandle);
    return <div data-testid="mock-reader" />;
  });
  return { ReaderPage: MockReaderPage, default: MockReaderPage };
});

function installResponsiveNativeBridge() {
  const listeners = new Set<(event: MessageEvent) => void>();
  Object.defineProperty(window, 'StudyHTMLNative', {
    configurable: true,
    value: {
      postMessage: vi.fn(async (raw: string) => {
        const request = JSON.parse(raw) as { id: string };
        const response = { v: 1, id: request.id, ok: true, result: {} };
        for (const listener of [...listeners]) {
          listener(new MessageEvent('message', { data: JSON.stringify(response) }));
        }
        return response;
      }),
      addEventListener: (_type: string, listener: (event: MessageEvent) => void) => listeners.add(listener),
      removeEventListener: (_type: string, listener: (event: MessageEvent) => void) => listeners.delete(listener),
    },
  });
}

beforeEach(async () => {
  await db.delete();
  await db.open();
  readerHandle.prepareFinalSave.mockReset().mockResolvedValue(undefined);
  readerHandle.cancelFinalSavePreparation.mockReset();
  vi.stubGlobal('__STUDYHTML_PLATFORM__', 'android');
  installResponsiveNativeBridge();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  Reflect.deleteProperty(window, 'StudyHTMLNative');
});

describe('Android lifecycle final save', () => {
  it('releases reader input after a successful lifecycle save', async () => {
    await importDocument({
      html: '<h1 id="one">Android lifecycle document</h1><p>Body</p>',
      fileName: 'android-lifecycle.html',
      trust: 'static',
    });
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: 'Android lifecycle document' }));
    await screen.findByTestId('mock-reader');

    act(() => {
      window.dispatchEvent(new CustomEvent('studyhtml-native-event', {
        detail: { type: 'final-save', reason: 'stop', requestId: 'a'.repeat(32) },
      }));
    });

    await waitFor(() => expect(readerHandle.prepareFinalSave).toHaveBeenCalledTimes(1));
    expect(readerHandle.cancelFinalSavePreparation).toHaveBeenCalledTimes(1);
  });
});
