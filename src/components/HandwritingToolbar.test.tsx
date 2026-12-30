import { useState } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { AnnotationSurface, ReaderSettings } from '../core/types';
import { HandwritingToolbar } from './HandwritingToolbar';

afterEach(cleanup);

function ToolbarHarness({ initial }: { initial?: Partial<ReaderSettings> }) {
  const [settings, setSettings] = useState<ReaderSettings>({
    mode: 'write',
    tool: 'pen',
    color: '#b03a2e',
    size: 3,
    eraserSize: 32,
    touchDraw: false,
    notesWidth: 360,
    showToc: false,
    showNotes: false,
    layout: 'fixed',
    penStraightLine: false,
    highlighterStraightLine: false,
    ...initial,
  });
  const [surface, setSurface] = useState<AnnotationSurface>('body');
  return (
    <HandwritingToolbar
      settings={settings}
      surface={surface}
      canUndo={false}
      canRedo={false}
      onChange={(patch) => setSettings((current) => ({ ...current, ...patch }))}
      onSurfaceChange={setSurface}
      onUndo={() => undefined}
      onRedo={() => undefined}
      onClear={() => undefined}
    />
  );
}

describe('HandwritingToolbar', () => {
  it('removes the finger-drawing toggle from the reading toolbar', () => {
    render(<ToolbarHarness />);
    expect(screen.queryByRole('button', { name: /手指书写/ })).not.toBeInTheDocument();
  });

  it('synchronizes straight-line button state immediately on toggle off without switching tools', () => {
    render(<ToolbarHarness />);
    const toggle = screen.getByTestId('toggle-straight-line');
    expect(toggle).toHaveAttribute('aria-pressed', 'false');
    expect(toggle).toHaveAttribute('data-straight-line', 'off');
    expect(toggle).not.toHaveClass('active');

    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-pressed', 'true');
    expect(toggle).toHaveAttribute('data-straight-line', 'on');
    expect(toggle).toHaveClass('active');

    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-pressed', 'false');
    expect(toggle).toHaveAttribute('data-straight-line', 'off');
    expect(toggle).not.toHaveClass('active');
  });

  it('remembers pen and highlighter straight-line preferences separately across eraser switches and rapid toggles', () => {
    render(<ToolbarHarness />);
    const toggle = screen.getByTestId('toggle-straight-line');

    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-pressed', 'true');

    fireEvent.click(screen.getByTestId('tool-highlighter'));
    expect(toggle).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(toggle);
    fireEvent.click(toggle);
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-pressed', 'true');

    fireEvent.click(screen.getByTestId('tool-eraser'));
    expect(toggle).toBeDisabled();
    expect(toggle).toHaveAttribute('aria-pressed', 'false');

    fireEvent.click(screen.getByTestId('tool-pen'));
    expect(toggle).toBeEnabled();
    expect(toggle).toHaveAttribute('aria-pressed', 'true');

    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-pressed', 'false');

    fireEvent.click(screen.getByTestId('tool-highlighter'));
    expect(toggle).toHaveAttribute('aria-pressed', 'true');
  });
});
