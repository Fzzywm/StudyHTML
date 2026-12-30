import {
  BookOpen,
  Eraser,
  Hand,
  Highlighter,
  PenLine,
  Redo2,
  Slash,
  Sparkles,
  Trash2,
  Undo2,
} from 'lucide-react';
import type { CSSProperties } from 'react';
import type { AnnotationSurface, ReaderSettings, Tool } from '../core/types';

interface HandwritingToolbarProps {
  settings: ReaderSettings;
  surface: AnnotationSurface;
  canUndo: boolean;
  canRedo: boolean;
  onChange: (patch: Partial<ReaderSettings>) => void;
  onSurfaceChange: (surface: AnnotationSurface) => void;
  onUndo: () => void;
  onRedo: () => void;
  onClear: () => void;
}

const colors = ['#b03a2e', '#1a4d8f', '#1e6b4f', '#a86b00', '#6b21a8', '#1f2933'];

export function HandwritingToolbar({
  settings,
  surface,
  canUndo,
  canRedo,
  onChange,
  onSurfaceChange,
  onUndo,
  onRedo,
  onClear,
}: HandwritingToolbarProps) {
  const tools: Array<{ value: Tool; label: string; icon: typeof PenLine }> = [
    { value: 'pen', label: '普通笔', icon: PenLine },
    { value: 'highlighter', label: '荧光笔', icon: Highlighter },
    { value: 'eraser', label: '橡皮擦', icon: Eraser },
  ];
  const modes: Array<{ value: ReaderSettings['mode']; label: string; icon: typeof BookOpen }> = [
    { value: 'read', label: '阅读', icon: BookOpen },
    { value: 'write', label: '书写', icon: PenLine },
    { value: 'smart', label: '智能', icon: Sparkles },
  ];
  const isDrawingTool = settings.tool === 'pen' || settings.tool === 'highlighter';
  const straightLineActive = settings.tool === 'pen'
    ? Boolean(settings.penStraightLine)
    : settings.tool === 'highlighter'
      ? Boolean(settings.highlighterStraightLine)
      : false;
  const activeToolLabel = settings.tool === 'highlighter' ? '荧光笔' : '普通笔';
  const straightLineLabel = `${activeToolLabel}直线模式`;

  function toggleStraightLine() {
    if (!isDrawingTool) return;
    if (settings.tool === 'pen') {
      onChange({ penStraightLine: !settings.penStraightLine });
    } else if (settings.tool === 'highlighter') {
      onChange({ highlighterStraightLine: !settings.highlighterStraightLine });
    }
  }

  return (
    <div className="handwriting-toolbar" aria-label="手写工具栏">
      <div className="segmented mode-segment" aria-label="阅读模式">
        {modes.map(({ value, label, icon: Icon }) => (
          <button
            key={value}
            type="button"
            className={settings.mode === value ? 'active' : ''}
            aria-pressed={settings.mode === value}
            title={`${label}模式`}
            data-testid={`mode-${value}`}
            onClick={() => onChange({ mode: value })}
          >
            <Icon size={16} />
            <span>{label}</span>
          </button>
        ))}
      </div>

      <div className="toolbar-divider" />

      <div className="segmented surface-segment" aria-label="批注位置">
        <button
          type="button"
          className={surface === 'body' ? 'active' : ''}
          aria-pressed={surface === 'body'}
          onClick={() => onSurfaceChange('body')}
        >
          正文
        </button>
        <button
          type="button"
          className={surface === 'note' ? 'active' : ''}
          aria-pressed={surface === 'note'}
          data-testid="surface-note"
          onClick={() => onSurfaceChange('note')}
        >
          笔记页
        </button>
      </div>

      <div className="toolbar-divider" />

      <div className="tool-group">
        {tools.map(({ value, label, icon: Icon }) => (
          <button
            key={value}
            type="button"
            className={`icon-button ${settings.tool === value ? 'active' : ''}`}
            aria-label={label}
            aria-pressed={settings.tool === value}
            title={label}
            data-testid={`tool-${value}`}
            onClick={() => onChange({ tool: value })}
          >
            <Icon size={18} />
          </button>
        ))}
        <button
          type="button"
          className={`icon-button straight-line-toggle ${straightLineActive ? 'active' : ''}`}
          aria-label={straightLineLabel}
          aria-pressed={straightLineActive}
          title={isDrawingTool ? `${straightLineLabel}：${straightLineActive ? '开启' : '关闭'}` : '仅普通笔和荧光笔支持直线模式'}
          data-testid="toggle-straight-line"
          disabled={!isDrawingTool}
          onClick={toggleStraightLine}
        >
          <Slash size={17} />
        </button>
      </div>

      <div className="color-swatches" aria-label="笔色">
        {colors.map((color) => (
          <button
            key={color}
            type="button"
            className={`color-swatch ${settings.color === color ? 'active' : ''}`}
            style={{ '--swatch': color } as CSSProperties}
            aria-label={`笔色 ${color}`}
            aria-pressed={settings.color === color}
            title={color}
            onClick={() => onChange({ color })}
          />
        ))}
        <input
          className="native-color"
          type="color"
          value={settings.color}
          aria-label="自定义笔色"
          title="自定义笔色"
          onChange={(event) => onChange({ color: event.target.value })}
        />
      </div>

      <label className="width-control" title="笔宽">
        <span>笔宽</span>
        <input
          type="range"
          min="1"
          max="12"
          step="1"
          value={settings.size}
          onChange={(event) => onChange({ size: Number(event.target.value) })}
        />
        <output>{settings.size}</output>
      </label>

      {settings.tool === 'eraser' && (
        <label className="width-control eraser-width-control" title="橡皮擦直径">
          <span>橡皮大小</span>
          <input
            type="range"
            min="8"
            max="80"
            step="4"
            value={settings.eraserSize}
            aria-label="橡皮大小"
            onChange={(event) => onChange({ eraserSize: Number(event.target.value) })}
          />
          <output>{settings.eraserSize}</output>
        </label>
      )}

      <div className="toolbar-divider" />

      <div className="tool-group">
        <button type="button" className="icon-button" aria-label="撤销" title="撤销" disabled={!canUndo} onClick={onUndo}>
          <Undo2 size={18} />
        </button>
        <button type="button" className="icon-button" aria-label="重做" title="重做" disabled={!canRedo} onClick={onRedo}>
          <Redo2 size={18} />
        </button>
        <button type="button" className="icon-button" aria-label="清空当前批注" title="清空当前批注" onClick={onClear}>
          <Trash2 size={18} />
        </button>
      </div>

      <button
        type="button"
        className={`touch-toggle ${settings.touchDraw ? 'active' : ''}`}
        aria-pressed={settings.touchDraw}
        title="允许手指在书写模式中批注"
        onClick={() => onChange({ touchDraw: !settings.touchDraw })}
      >
        <Hand size={17} />
        <span>手指书写</span>
      </button>
    </div>
  );
}
