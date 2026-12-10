import { useEffect, useState } from 'react';
import { Activity, Download, Flag, Play, Square, X } from 'lucide-react';
import type { DiagnosticScene, DiagnosticsRecorder, DiagnosticReport } from './recorder';

interface DiagnosticsPanelProps {
  open: boolean;
  recorder: DiagnosticsRecorder;
  recording: boolean;
  onClose: () => void;
  onRecordingChange: (recording: boolean) => void;
  onExportReport?: (json: string) => Promise<void>;
}

export function DiagnosticsPanel({
  open,
  recorder,
  recording,
  onClose,
  onRecordingChange,
  onExportReport,
}: DiagnosticsPanelProps) {
  const [summary, setSummary] = useState<DiagnosticReport>(() => recorder.getSnapshot());
  const [exporting, setExporting] = useState(false);
  const [selectedScene, setSelectedScene] = useState<DiagnosticScene>('body-handwriting');

  useEffect(() => {
    if (!open) return;
    setSummary(recorder.getSnapshot());
    const interval = window.setInterval(() => setSummary(recorder.getSnapshot()), 500);
    return () => window.clearInterval(interval);
  }, [open, recorder]);

  if (!open) return null;

  async function exportReport() {
    setExporting(true);
    try {
      const json = await recorder.exportJson();
      if (onExportReport) {
        await onExportReport(json);
        return;
      }
      const blob = new Blob([json], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = `studyhtml-diagnostics-${new Date().toISOString().replace(/[:.]/g, '-')}.json`;
      document.body.append(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);
    } finally {
      setExporting(false);
    }
  }

  return (
    <section className="diagnostics-panel" role="dialog" aria-modal="false" aria-label="真机诊断">
      <header className="diagnostics-heading">
        <div><Activity size={17} /><strong>真机诊断</strong></div>
        <button type="button" className="icon-button" aria-label="关闭诊断" onClick={onClose}><X size={18} /></button>
      </header>
      <p className="diagnostics-flow">开始记录 → 重现问题 → 停止记录 → 导出报告</p>
      <p className="diagnostics-build" data-testid="diagnostics-build">
        {String(summary.environment.appVersion || '版本待采集')} · {String(summary.environment.buildId || '构建标识待采集')}
      </p>
      <div className="diagnostics-status" role="status">
        <span className={recording ? 'recording' : ''}>{recording ? '正在记录' : '未在记录'}</span>
        <span>{(summary.durationMs / 1000).toFixed(1)} s</span>
        <span>场景 {summary.sceneMarkers.length}</span>
      </div>
      <dl className="diagnostics-summary">
        <div><dt>事件</dt><dd data-testid="diagnostics-event-count">{summary.events.length}</dd></div>
        <div><dt>帧 P95</dt><dd>{summary.frameStats.all.p95Ms.toFixed(1)} ms</dd></div>
        <div><dt>长任务</dt><dd>{summary.longTasks.count}</dd></div>
        <div><dt>运行时</dt><dd>{summary.runtimeVersion || '未连接'}</dd></div>
      </dl>
      <div className="diagnostics-scene">
        <label htmlFor="diagnostics-scene">场景</label>
        <select
          id="diagnostics-scene"
          aria-label="诊断场景"
          value={selectedScene}
          disabled={!recording}
          onChange={(event) => setSelectedScene(event.target.value as DiagnosticScene)}
        >
          <option value="layout">布局与侧栏</option>
          <option value="scrolling">滚动</option>
          <option value="body-handwriting">正文手写</option>
          <option value="note-handwriting">独立笔记</option>
        </select>
        <button
          type="button"
          className="secondary-button compact-button"
          disabled={!recording}
          onClick={() => {
            recorder.markScene(selectedScene);
            setSummary(recorder.getSnapshot());
          }}
        >
          <Flag size={15} />标记场景
        </button>
      </div>
      <div className="diagnostics-actions">
        {recording ? (
          <button type="button" className="primary-button" onClick={() => {
            recorder.stop();
            onRecordingChange(false);
          }}><Square size={16} />停止记录</button>
        ) : (
          <button type="button" className="primary-button" onClick={() => {
            recorder.start();
            onRecordingChange(true);
          }}><Play size={16} />开始记录</button>
        )}
        <button type="button" className="secondary-button" disabled={recording || exporting} onClick={() => void exportReport()}>
          <Download size={16} />{exporting ? '正在导出…' : '导出 JSON'}
        </button>
      </div>
      <p className="diagnostics-privacy">报告不包含教材正文、文件名、笔迹坐标或笔记内容。</p>
    </section>
  );
}
