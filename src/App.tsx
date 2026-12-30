import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { AlertTriangle, FileCode2, ShieldCheck, X, Zap } from 'lucide-react';
import { LibraryPage } from './components/LibraryPage';
import { ReaderPage, type ReaderPageHandle } from './components/ReaderPage';
import { ReviewDialog } from './components/ReviewDialog';
import { PwaNotice } from './components/PwaNotice';
import { BACKUP_MAX_BYTES } from './core/backup';
import { analyzeDocument } from './core/document';
import { FinalSaveCoordinator } from './core/final-save';
import { parseLegacyJson } from './core/json-import';
import type {
  DocumentAnalysis,
  DocumentRevision,
  DocumentRevisionSummary,
  LibraryDocument,
  NotePage,
  ReadingProgress,
  ReaderSettings,
  ReviewSnapshot,
  Stroke,
  StudyDocument,
} from './core/types';
import {
  createBackup,
  deleteDocument,
  deleteDocumentRevision,
  getSetting,
  getActiveNotePage,
  importDocument,
  importDocumentRevision,
  importLegacyJson,
  inspectBackup,
  ensureNotePages,
  listDocumentRevisions,
  listLibraryDocuments,
  loadDocument,
  loadNotePages,
  loadProgress,
  loadReviewSnapshot,
  loadRevision,
  loadStrokes,
  restoreBackup,
  saveProgress,
  saveStrokes,
  deleteStrokes,
  setDocumentStudyFlag,
  setSetting,
  setActiveNotePage,
  switchDocumentRevision,
  updateDocumentMetadata,
  updateStudyState,
  type BackupConflictStrategy,
  type BackupInspection,
} from './storage';
import { createStrokeCommitBatcher, type StrokeCommitBatcher } from './storage/stroke-commit-batcher';
import { hasPendingPwaWrites, usePwaStatus } from './pwa';
import { DiagnosticsPanel } from './diagnostics/DiagnosticsPanel';
import { collectDiagnosticEnvironment } from './diagnostics/environment';
import { DiagnosticsRecorder } from './diagnostics/recorder';
import { detectPlatform } from './platform/detect';
import {
  acknowledgeNativeEvent,
  exportNativeFile,
  pickNativeFile,
  subscribeNativeEvents,
} from './platform/native-bridge';
import { utf8ByteLength } from './platform/encoding';

const HTML_MAX_BYTES = 50 * 1024 * 1024;
const LEGACY_JSON_MAX_BYTES = 10 * 1024 * 1024;

const defaultSettings: ReaderSettings = {
  mode: 'read',
  tool: 'pen',
  color: '#b03a2e',
  size: 3,
  eraserSize: 32,
  touchDraw: false,
  notesWidth: 360,
  showToc: true,
  showNotes: true,
  layout: 'fixed',
  penStraightLine: false,
  highlighterStraightLine: false,
  defaultShowToc: false,
  defaultShowNotes: false,
};

interface PendingImport {
  fileName: string;
  html: string;
  analysis: DocumentAnalysis;
  targetDocumentId?: string;
}

interface PendingJsonImport {
  fileName: string;
  text: string;
  documentId: string;
}

interface PendingRestore {
  fileName: string;
  text: string;
  inspection: BackupInspection;
}

interface OpenReader {
  document: StudyDocument;
  revision: NonNullable<Awaited<ReturnType<typeof loadRevision>>>;
  strokes: Stroke[];
  notePages: NotePage[];
  notePageId?: string;
  progress?: ReadingProgress;
  navigationAnchor?: string | null;
}

interface TransferBusyState {
  importing: boolean;
  jsonImporting: boolean;
  backupBusy: boolean;
  restoreBusy: boolean;
  nativeTransfer: boolean;
}

interface LifecycleSaveBatch {
  pendingAckIds: string[];
}

function hasActiveTransfer(state: TransferBusyState): boolean {
  return state.importing || state.jsonImporting || state.backupBusy || state.restoreBusy || state.nativeTransfer;
}

function formatSize(size: number): string {
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`;
  return `${(size / 1024 / 1024).toFixed(1)} MB`;
}

export default function App() {
  const android = detectPlatform() === 'android';
  const diagnosticsRef = useRef<DiagnosticsRecorder | null>(null);
  if (!diagnosticsRef.current) {
    diagnosticsRef.current = new DiagnosticsRecorder({ environmentProvider: collectDiagnosticEnvironment });
  }
  const diagnostics = diagnosticsRef.current;
  const [diagnosticsOpen, setDiagnosticsOpen] = useState(false);
  const [diagnosticsRecording, setDiagnosticsRecording] = useState(false);
  const [documents, setDocuments] = useState<LibraryDocument[]>([]);
  const [settings, setSettings] = useState<ReaderSettings>(defaultSettings);
  const [reader, setReader] = useState<OpenReader | null>(null);
  const [pendingImport, setPendingImport] = useState<PendingImport | null>(null);
  const [importing, setImporting] = useState(false);
  const [jsonImporting, setJsonImporting] = useState(false);
  const [pendingJson, setPendingJson] = useState<PendingJsonImport | null>(null);
  const [backupBusy, setBackupBusy] = useState(false);
  const [restoreBusy, setRestoreBusy] = useState(false);
  const [pendingRestore, setPendingRestore] = useState<PendingRestore | null>(null);
  const [reviewOpen, setReviewOpen] = useState(false);
  const [reviewDocumentId, setReviewDocumentId] = useState('');
  const [reviewSnapshot, setReviewSnapshot] = useState<ReviewSnapshot | undefined>();
  const [reviewLoading, setReviewLoading] = useState(false);
  const [revisions, setRevisions] = useState<DocumentRevisionSummary[]>([]);
  const [revisionsLoading, setRevisionsLoading] = useState(false);
  const [navigationRequest, setNavigationRequest] = useState<{ anchorId: string; requestId: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [libraryMessage, setLibraryMessage] = useState<string | null>(null);
  const [readerUnsaved, setReaderUnsaved] = useState(false);
  const [settingsDirty, setSettingsDirty] = useState(false);
  const pendingDatabaseWritesRef = useRef(0);
  const finalSaveRef = useRef<FinalSaveCoordinator | null>(null);
  if (!finalSaveRef.current) finalSaveRef.current = new FinalSaveCoordinator();
  const finalSave = finalSaveRef.current;
  const readerPageRef = useRef<ReaderPageHandle>(null);
  const settingsRef = useRef(settings);
  const settingsDirtyRef = useRef(false);
  const pendingSettingsWriteRef = useRef<Promise<void> | null>(null);
  const settingsTimerRef = useRef<number | null>(null);
  const revisionRequestRef = useRef(0);
  const reviewRequestRef = useRef(0);
  const navigationRequestIdRef = useRef(0);
  const settingsWriteSequenceRef = useRef(0);
  const lifecycleBatchRef = useRef<LifecycleSaveBatch | null>(null);
  const transferIdleWaitersRef = useRef<Set<() => void>>(new Set());
  const transferBusyRef = useRef<TransferBusyState>({
    importing: false,
    jsonImporting: false,
    backupBusy: false,
    restoreBusy: false,
    nativeTransfer: false,
  });
  const markTransferBusy = useCallback((key: keyof TransferBusyState, busy: boolean) => {
    transferBusyRef.current[key] = busy;
    if (!hasActiveTransfer(transferBusyRef.current)) {
      const waiters = [...transferIdleWaitersRef.current];
      transferIdleWaitersRef.current.clear();
      waiters.forEach((resolve) => resolve());
    }
  }, []);
  const runAndroidTransfer = useCallback(async <T,>(operation: () => Promise<T>): Promise<T> => {
    if (transferBusyRef.current.nativeTransfer) {
      throw new Error('已有文件操作正在进行，请稍后再试。');
    }
    markTransferBusy('nativeTransfer', true);
    try {
      return await operation();
    } finally {
      markTransferBusy('nativeTransfer', false);
    }
  }, [markTransferBusy]);
  const hasPendingDatabaseWrites = useCallback(() => finalSave.pendingWrites > 0, [finalSave]);
  const hasUnsavedChanges = hasPendingPwaWrites({
    readerUnsaved,
    settingsDirty,
    importing,
    jsonImporting,
    backupBusy,
    restoreBusy,
    pendingDatabaseWrites: 0,
  });
  settingsRef.current = settings;
  diagnostics.count('app-react-render');

  const runDatabaseWrite = useCallback(async <T,>(
    operation: () => Promise<T>,
    allowDuringSave = false,
  ): Promise<T> => {
    pendingDatabaseWritesRef.current += 1;
    try {
      return await finalSave.runWrite(
        () => diagnostics.measureAsync('database-write', operation),
        { allowDuringSave },
      );
    } finally {
      pendingDatabaseWritesRef.current -= 1;
    }
  }, [diagnostics, finalSave]);
  const strokeCommitBatcherRef = useRef<StrokeCommitBatcher | null>(null);
  if (!strokeCommitBatcherRef.current) {
    strokeCommitBatcherRef.current = createStrokeCommitBatcher((strokes) =>
      runDatabaseWrite(() => diagnostics.measureAsync('stroke-save', () => saveStrokes(strokes)), true),
    );
  }
  const strokeCommitBatcher = strokeCommitBatcherRef.current;

  useEffect(() => {
    if (!diagnosticsRecording) return;
    const update = () => diagnostics.setDatabaseStats({
      pendingWrites: pendingDatabaseWritesRef.current,
      strokeQueue: strokeCommitBatcher.getStats(),
    });
    update();
    const interval = window.setInterval(update, 500);
    return () => window.clearInterval(interval);
  }, [diagnostics, diagnosticsRecording, strokeCommitBatcher]);

  useEffect(() => {
    const flush = () => void strokeCommitBatcher.flush();
    const handleVisibility = () => {
      if (window.document.visibilityState === 'hidden') flush();
    };
    window.addEventListener('pagehide', flush);
    window.document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      window.removeEventListener('pagehide', flush);
      window.document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [strokeCommitBatcher]);

  const refreshDocuments = useCallback(async () => {
    setDocuments(await listLibraryDocuments());
  }, []);

  useEffect(() => {
    void Promise.all([refreshDocuments(), getSetting<ReaderSettings>('reader-settings')])
      .then(([, saved]) => {
        if (saved) setSettings({ ...defaultSettings, ...saved });
      })
      .catch((reason: unknown) => {
        setError(reason instanceof Error ? reason.message : '无法打开本地数据库。');
      });
    return () => {
      if (settingsTimerRef.current) window.clearTimeout(settingsTimerRef.current);
    };
  }, [refreshDocuments]);

  const openReader = useCallback(async (
    document: StudyDocument,
    revision: DocumentRevision,
    navigationAnchor: string | null = null,
  ) => {
    if (finalSave.isBusy) throw new Error('最终保存进行中，暂时不能切换资料。');
    setReaderUnsaved(false);
    diagnostics.mark('reader-data-load-start');
    const [strokes, progress, notePageId, notePages] = await diagnostics.measureAsync('reader-data-load', () => Promise.all([
      loadStrokes(document.id, revision.id),
      loadProgress(document.id, revision.id),
      getActiveNotePage(document.id, revision.id),
      loadNotePages(document.id, revision.id),
    ]));
    setNavigationRequest(null);
    setReader({ document, revision, strokes, notePages, notePageId, progress, navigationAnchor });
    diagnostics.mark('reader-data-load-complete');
  }, [diagnostics, finalSave]);

  const refreshReviewSnapshot = useCallback(async (documentId: string) => {
    const requestId = ++reviewRequestRef.current;
    setReviewLoading(true);
    try {
      const snapshot = await loadReviewSnapshot(documentId);
      if (requestId === reviewRequestRef.current) setReviewSnapshot(snapshot);
    } catch (reason) {
      if (requestId === reviewRequestRef.current) {
        setError(reason instanceof Error ? reason.message : '无法读取复习状态。');
      }
    } finally {
      if (requestId === reviewRequestRef.current) setReviewLoading(false);
    }
  }, []);

  const handleOpenReview = useCallback((documentId?: string) => {
    if (!documents.length) return;
    const selected = documentId && documents.some((document) => document.id === documentId)
      ? documentId
      : documents[0].id;
    setError(null);
    setReviewDocumentId(selected);
    setReviewSnapshot(undefined);
    setReviewOpen(true);
    void refreshReviewSnapshot(selected);
  }, [documents, refreshReviewSnapshot]);

  const handleSelectReviewDocument = useCallback((documentId: string) => {
    setReviewDocumentId(documentId);
    setReviewSnapshot(undefined);
    void refreshReviewSnapshot(documentId);
  }, [refreshReviewSnapshot]);

  const handleUpdateReviewState = useCallback(async (
    documentId: string,
    revisionId: string,
    anchorId: string,
    patch: Parameters<typeof updateStudyState>[3],
  ) => {
    setError(null);
    try {
      await runDatabaseWrite(() => updateStudyState(documentId, revisionId, anchorId, patch));
      await Promise.all([refreshDocuments(), refreshReviewSnapshot(documentId)]);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : '保存复习状态失败。');
      throw reason;
    }
  }, [refreshDocuments, refreshReviewSnapshot, runDatabaseWrite]);

  const handleStartReview = useCallback(async (
    documentId: string,
    revisionId: string,
    anchorId: string,
  ) => {
    setReviewOpen(false);
    setError(null);
    if (reader?.document.id === documentId && reader.revision.id === revisionId) {
      setNavigationRequest({ anchorId, requestId: ++navigationRequestIdRef.current });
      return;
    }
    try {
      const document = await loadDocument(documentId);
      const revision = await loadRevision(revisionId);
      if (!document) throw new Error('找不到要复习的资料。');
      if (!revision || revision.documentId !== documentId) throw new Error('找不到要复习的版本。');
      if (document.currentRevisionId !== revisionId) throw new Error('只能复习当前版本。');
      await openReader(document, revision, anchorId);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : '无法打开复习知识点。');
    }
  }, [openReader, reader]);

  const handleLoadRevisions = useCallback(async (documentId: string) => {
    const requestId = ++revisionRequestRef.current;
    setRevisionsLoading(true);
    try {
      const items = await listDocumentRevisions(documentId);
      if (requestId === revisionRequestRef.current) setRevisions(items);
    } catch (reason) {
      if (requestId === revisionRequestRef.current) {
        setError(reason instanceof Error ? reason.message : '无法读取资料版本。');
      }
    } finally {
      if (requestId === revisionRequestRef.current) setRevisionsLoading(false);
    }
  }, []);

  const handleImportRevisionFile = useCallback(async (documentId: string, file: File) => {
    setError(null);
    setLibraryMessage(null);
    if (!/\.html?$/i.test(file.name)) {
      setError('请选择 .html 或 .htm 版本文件。');
      return;
    }
    if (file.size > 50 * 1024 * 1024) {
      setError('版本文件超过 50 MB，本阶段暂不导入。');
      return;
    }
    try {
      diagnostics.mark('file-selected', { bytes: file.size });
      const html = await diagnostics.measureAsync('file-read', () => file.text());
      const analysis = diagnostics.measure('document-analysis', () => analyzeDocument(html));
      diagnostics.mark('analysis-complete');
      setPendingImport({ fileName: file.name, html, analysis, targetDocumentId: documentId });
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : '无法解析这个版本文件。');
    }
  }, [diagnostics]);

  const handleSwitchRevision = useCallback(async (documentId: string, revisionId: string) => {
    setError(null);
    try {
      await runDatabaseWrite(() => switchDocumentRevision(documentId, revisionId));
      await Promise.all([refreshDocuments(), handleLoadRevisions(documentId)]);
      setLibraryMessage('已切换当前版本，旧版本笔迹和进度仍保留。');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : '切换版本失败。');
      throw reason;
    }
  }, [handleLoadRevisions, refreshDocuments, runDatabaseWrite]);

  const handleDeleteRevision = useCallback(async (documentId: string, revisionId: string) => {
    setError(null);
    try {
      await runDatabaseWrite(() => deleteDocumentRevision(documentId, revisionId));
      await Promise.all([refreshDocuments(), handleLoadRevisions(documentId)]);
      setLibraryMessage('已删除所选版本，当前版本未受影响。');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : '删除版本失败。');
      throw reason;
    }
  }, [handleLoadRevisions, refreshDocuments, runDatabaseWrite]);

  const handleCreateBackup = useCallback(async () => {
    markTransferBusy('backupBusy', true);
    setBackupBusy(true);
    setError(null);
    setLibraryMessage(null);
    try {
      const backup = await createBackup();
      const json = JSON.stringify(backup, null, 2);
      const date = new Date().toISOString().slice(0, 10);
      const fileName = `studyhtml-backup-${date}.json`;
      if (android) {
        if (utf8ByteLength(json) > BACKUP_MAX_BYTES) {
          throw new Error('备份文件超过 100 MB，无法生成可恢复的备份。请先删除不需要的资料或版本。');
        }
        await exportNativeFile('backup', fileName, json, BACKUP_MAX_BYTES);
      } else {
        const blob = new Blob([json], { type: 'application/json' });
        if (blob.size > BACKUP_MAX_BYTES) {
          throw new Error('备份文件超过 100 MB，无法生成可恢复的备份。请先删除不需要的资料或版本。');
        }
        const url = URL.createObjectURL(blob);
        const anchor = document.createElement('a');
        anchor.href = url;
        anchor.download = fileName;
        document.body.append(anchor);
        anchor.click();
        anchor.remove();
        URL.revokeObjectURL(url);
      }
      setLibraryMessage('已生成本地 JSON 备份。');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : '备份失败，本地数据未改变。');
    } finally {
      markTransferBusy('backupBusy', false);
      setBackupBusy(false);
    }
  }, [android, markTransferBusy]);

  const handleRestoreBackupFile = useCallback(async (file: File) => {
    setError(null);
    setLibraryMessage(null);
    if (!/\.json$/i.test(file.name)) {
      setError('请选择 StudyHTML JSON 备份文件。');
      return;
    }
    if (file.size > BACKUP_MAX_BYTES) {
      setError('备份文件超过 100 MB，本阶段暂不恢复。');
      return;
    }
    try {
      const text = await file.text();
      const inspection = await inspectBackup(text);
      setPendingRestore({ fileName: file.name, text, inspection });
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : '无法校验备份文件。');
    }
  }, []);

  const handleRestoreBackup = useCallback(async (strategy: BackupConflictStrategy) => {
    if (!pendingRestore) return;
    markTransferBusy('restoreBusy', true);
    setRestoreBusy(true);
    setError(null);
    try {
      const result = await runDatabaseWrite(() => restoreBackup(pendingRestore.text, strategy));
      await refreshDocuments();
      const savedSettings = await getSetting<ReaderSettings>('reader-settings');
      if (savedSettings) setSettings({ ...defaultSettings, ...savedSettings });
      setLibraryMessage(
        `恢复完成：新增 ${result.added} 项，更新 ${result.updated} 项，保留本地冲突 ${result.skipped} 项。`,
      );
      setPendingRestore(null);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : '恢复失败，事务已回滚。');
    } finally {
      markTransferBusy('restoreBusy', false);
      setRestoreBusy(false);
    }
  }, [markTransferBusy, pendingRestore, refreshDocuments, runDatabaseWrite]);

  const handleChooseFile = useCallback(async (file: File) => {
    setError(null);
    setLibraryMessage(null);
    if (!/\.html?$/i.test(file.name)) {
      setError('请选择 .html 或 .htm 文件。');
      return;
    }
    if (file.size > 50 * 1024 * 1024) {
      setError('文件超过 50 MB，本阶段暂不导入这么大的文档。');
      return;
    }
    try {
      diagnostics.mark('file-selected', { bytes: file.size });
      const html = await diagnostics.measureAsync('file-read', () => file.text());
      const analysis = diagnostics.measure('document-analysis', () => analyzeDocument(html));
      diagnostics.mark('analysis-complete');
      setPendingImport({ fileName: file.name, html, analysis });
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : '无法解析这个 HTML 文件。');
    }
  }, [diagnostics]);

  const handleImport = useCallback(
    async (trust: 'static' | 'interactive') => {
      if (!pendingImport) return;
      diagnostics.mark('trust-confirmed');
      markTransferBusy('importing', true);
      setImporting(true);
      setError(null);
      try {
        if (pendingImport.targetDocumentId) {
          const imported = await runDatabaseWrite(() => diagnostics.measureAsync('database-import-revision', () => importDocumentRevision(pendingImport.targetDocumentId!, {
            html: pendingImport.html,
            fileName: pendingImport.fileName,
            trust,
          })));
          await Promise.all([
            refreshDocuments(),
            handleLoadRevisions(pendingImport.targetDocumentId),
          ]);
          setLibraryMessage('已导入新版本并设为当前版本，旧版本数据仍保留。');
          setPendingImport(null);
          return;
        }
        const imported = await runDatabaseWrite(() => diagnostics.measureAsync('database-import', () => importDocument({
          html: pendingImport.html,
          fileName: pendingImport.fileName,
          trust,
        })));
        await openReader(imported.document, imported.revision);
        diagnostics.mark('reader-opened');
        setPendingImport(null);
        await refreshDocuments();
      } catch (reason) {
        setError(reason instanceof Error ? reason.message : '导入失败，本地数据可能未写入。');
      } finally {
        markTransferBusy('importing', false);
        setImporting(false);
      }
    },
    [diagnostics, handleLoadRevisions, markTransferBusy, openReader, pendingImport, refreshDocuments, runDatabaseWrite],
  );

  const handleImportJsonFile = useCallback(async (file: File) => {
    setError(null);
    setLibraryMessage(null);
    if (!/\.json$/i.test(file.name)) {
      setError('请选择旧版笔记 JSON 文件。');
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      setError('JSON 文件超过 10 MB，暂不导入。');
      return;
    }
    try {
      const text = await file.text();
      parseLegacyJson(text);
      setPendingJson({ fileName: file.name, text, documentId: '' });
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : '无法解析旧版笔记 JSON。');
    }
  }, []);

  const requestHtmlFile = useCallback(async () => {
    if (!android) return;
    if (finalSave.isBusy) {
      setError('最终保存进行中，请稍后再选择文件。');
      return;
    }
    setError(null);
    try {
      await runAndroidTransfer(async () => {
        await handleChooseFile(await pickNativeFile('html', HTML_MAX_BYTES));
      });
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : '无法打开 HTML 文件。');
    }
  }, [android, finalSave, handleChooseFile, runAndroidTransfer]);

  const requestBackupFile = useCallback(async () => {
    if (!android) return;
    if (finalSave.isBusy) {
      setError('最终保存进行中，请稍后再选择文件。');
      return;
    }
    setError(null);
    try {
      await runAndroidTransfer(async () => {
        await handleRestoreBackupFile(await pickNativeFile('backup', BACKUP_MAX_BYTES));
      });
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : '无法打开备份文件。');
    }
  }, [android, finalSave, handleRestoreBackupFile, runAndroidTransfer]);

  const requestLegacyFile = useCallback(async () => {
    if (!android) return;
    if (finalSave.isBusy) {
      setError('最终保存进行中，请稍后再选择文件。');
      return;
    }
    setError(null);
    try {
      await runAndroidTransfer(async () => {
        await handleImportJsonFile(await pickNativeFile('legacy', LEGACY_JSON_MAX_BYTES));
      });
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : '无法打开旧版 JSON 文件。');
    }
  }, [android, finalSave, handleImportJsonFile, runAndroidTransfer]);

  const requestRevisionFile = useCallback(async (documentId: string) => {
    if (!android) return;
    if (finalSave.isBusy) {
      setError('最终保存进行中，请稍后再选择文件。');
      return;
    }
    setError(null);
    try {
      await runAndroidTransfer(async () => {
        await handleImportRevisionFile(documentId, await pickNativeFile('revision', HTML_MAX_BYTES));
      });
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : '无法打开版本文件。');
    }
  }, [android, finalSave, handleImportRevisionFile, runAndroidTransfer]);

  const handleImportJson = useCallback(async () => {
    if (!pendingJson?.documentId) return;
    markTransferBusy('jsonImporting', true);
    setJsonImporting(true);
    setError(null);
    try {
      const result = await runDatabaseWrite(() => importLegacyJson(pendingJson.documentId, pendingJson.text));
      await refreshDocuments();
      setLibraryMessage(`已导入 ${result.strokeCount} 条笔迹和 ${result.studyStateCount} 个学习状态。`);
      setPendingJson(null);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : '旧版 JSON 导入失败，未写入数据。');
    } finally {
      markTransferBusy('jsonImporting', false);
      setJsonImporting(false);
    }
  }, [markTransferBusy, pendingJson, refreshDocuments, runDatabaseWrite]);

  const handleToggleFlag = useCallback(async (document: LibraryDocument, flag: 'favorite' | 'review') => {
    setError(null);
    try {
      await runDatabaseWrite(() => setDocumentStudyFlag(document.id, flag, !document[flag]));
      await refreshDocuments();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : '更新资料状态失败。');
    }
  }, [refreshDocuments, runDatabaseWrite]);

  const handleUpdateMetadata = useCallback(async (documentId: string, input: { title: string; course: string }) => {
    setError(null);
    try {
      await runDatabaseWrite(() => updateDocumentMetadata(documentId, input));
      await refreshDocuments();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : '更新资料信息失败。');
      throw reason;
    }
  }, [refreshDocuments, runDatabaseWrite]);

  const handleDeleteDocument = useCallback(async (document: LibraryDocument) => {
    setError(null);
    try {
      await runDatabaseWrite(() => deleteDocument(document.id));
      await refreshDocuments();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : '删除资料失败。');
      throw reason;
    }
  }, [refreshDocuments, runDatabaseWrite]);

  const handleOpen = useCallback(async (document: StudyDocument, navigationAnchor: string | null = null) => {
    setError(null);
    diagnostics.mark('document-open-start');
    try {
      const revision = await loadRevision(document.currentRevisionId);
      if (!revision) throw new Error('找不到这份资料的原始版本。');
      await openReader(document, revision, navigationAnchor);
      diagnostics.mark('document-open-complete');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : '打开资料失败。');
    }
  }, [diagnostics, openReader]);

  const saveSettings = useCallback((next: ReaderSettings, sequence: number, allowDuringSave = false) => {
    const write = runDatabaseWrite(() => setSetting('reader-settings', next), allowDuringSave);
    pendingSettingsWriteRef.current = write;
    return write
      .then(() => {
        if (sequence === settingsWriteSequenceRef.current) {
          settingsDirtyRef.current = false;
          setSettingsDirty(false);
        }
      })
      .catch((reason: unknown) => {
        if (sequence === settingsWriteSequenceRef.current) {
          settingsDirtyRef.current = true;
          setSettingsDirty(true);
          setError(reason instanceof Error ? reason.message : '保存阅读设置失败。');
        }
        throw reason;
      })
      .finally(() => {
        if (pendingSettingsWriteRef.current === write) pendingSettingsWriteRef.current = null;
      });
  }, [runDatabaseWrite]);

  const handleSettingsChange = useCallback((patch: Partial<ReaderSettings>) => {
    if (finalSave.isBusy) return;
    const sequence = ++settingsWriteSequenceRef.current;
    const next = { ...settingsRef.current, ...patch };
    settingsRef.current = next;
    settingsDirtyRef.current = true;
    setSettings(next);
    setSettingsDirty(true);
    if (settingsTimerRef.current) window.clearTimeout(settingsTimerRef.current);
    settingsTimerRef.current = window.setTimeout(() => {
      void saveSettings(next, sequence).catch(() => undefined);
    }, 250);
  }, [finalSave, saveSettings]);

  const flushSettingsForUpdate = useCallback(async () => {
    while (pendingSettingsWriteRef.current) await pendingSettingsWriteRef.current;
    if (!settingsDirtyRef.current) return;
    if (settingsTimerRef.current) window.clearTimeout(settingsTimerRef.current);
    settingsTimerRef.current = null;
    await saveSettings(settingsRef.current, ++settingsWriteSequenceRef.current, true);
  }, [saveSettings]);

  const handleStrokesCommit = useCallback(
    (strokes: Stroke[]) => strokeCommitBatcher.enqueue(strokes),
    [strokeCommitBatcher],
  );

  const handleStrokesDelete = useCallback(async (
    ids: string[],
    documentId: string,
    revisionId: string,
    surface: 'body' | 'note',
    notePageId?: string,
    routeId?: string,
  ) => {
    await strokeCommitBatcher.flush();
    await runDatabaseWrite(() => deleteStrokes(ids, documentId, revisionId, surface, notePageId, routeId));
  }, [runDatabaseWrite, strokeCommitBatcher]);

  const handleNotePageChange = useCallback(async (
    documentId: string,
    revisionId: string,
    notePageId: string,
  ) => {
    await runDatabaseWrite(() => setActiveNotePage(documentId, revisionId, notePageId));
  }, [runDatabaseWrite]);

  const handleProgress = useCallback(async (progress: ReadingProgress) => {
    await runDatabaseWrite(() => saveProgress(progress), true);
  }, [runDatabaseWrite]);

  const cancelFinalSave = useCallback(() => {
    finalSave.cancel();
    readerPageRef.current?.cancelFinalSavePreparation();
  }, [finalSave]);

  const waitForAndroidTransfers = useCallback(async () => {
    if (!hasActiveTransfer(transferBusyRef.current)) return;
    await new Promise<void>((resolve) => {
      transferIdleWaitersRef.current.add(resolve);
    });
  }, []);

  const prepareFinalSave = useCallback(async (lockAfter: boolean, androidLifecycle = false) => {
    try {
      await finalSave.prepare({
        lockAfter,
        beforeFreeze: async () => {
          const transferBusy = androidLifecycle
            ? hasActiveTransfer(transferBusyRef.current)
            : importing || jsonImporting || backupBusy || restoreBusy;
          if (transferBusy) {
            throw new Error('导入、备份或恢复仍在进行，请完成后再保存。');
          }
          await flushSettingsForUpdate();
        },
        freezeInputs: async () => {
          await readerPageRef.current?.prepareFinalSave();
          await strokeCommitBatcher.flush();
        },
        verifyDry: async () => {
          if (androidLifecycle && hasActiveTransfer(transferBusyRef.current)) {
            throw new Error('导入、备份或恢复在最终保存期间开始，已取消本次保存。');
          }
          if (settingsDirtyRef.current || finalSave.pendingWrites > 0 || strokeCommitBatcher.getStats().pendingBatches > 0) {
            throw new Error('仍有未保存的本地写入，已取消最终保存。请稍后重试。');
          }
        },
      });
    } catch (error) {
      finalSave.cancel();
      readerPageRef.current?.cancelFinalSavePreparation();
      throw error;
    }
  }, [
    backupBusy,
    finalSave,
    flushSettingsForUpdate,
    importing,
    jsonImporting,
    restoreBusy,
    strokeCommitBatcher,
  ]);

  const preparePwaUpdate = useCallback(() => prepareFinalSave(true), [prepareFinalSave]);
  const prepareAndroidFinalSave = useCallback(() => prepareFinalSave(false, true), [prepareFinalSave]);

  useEffect(() => {
    if (!android) return;
    return subscribeNativeEvents((event) => {
      const activeBatch = lifecycleBatchRef.current;
      if (activeBatch) {
        activeBatch.pendingAckIds.push(event.requestId);
        return;
      }
      const batch: LifecycleSaveBatch = {
        pendingAckIds: [event.requestId],
      };
      lifecycleBatchRef.current = batch;
      void (async () => {
        try {
          await waitForAndroidTransfers();
          await prepareAndroidFinalSave();
          readerPageRef.current?.cancelFinalSavePreparation();
          setLibraryMessage('Android 生命周期最终保存已完成。');
        } catch (reason) {
          setError(reason instanceof Error ? reason.message : 'Android 最终保存失败，已解除写入锁定。');
        } finally {
          await waitForAndroidTransfers();
          let acknowledgedCount = 0;
          while (acknowledgedCount < batch.pendingAckIds.length) {
            const pendingIds = batch.pendingAckIds.slice(acknowledgedCount);
            await Promise.all(pendingIds.map((requestId) => (
              acknowledgeNativeEvent(requestId).catch(() => undefined)
            )));
            acknowledgedCount += pendingIds.length;
          }
          if (lifecycleBatchRef.current === batch) lifecycleBatchRef.current = null;
        }
      })();
    });
  }, [android, prepareAndroidFinalSave, waitForAndroidTransfers]);

  const pwa = usePwaStatus(
    hasUnsavedChanges,
    hasPendingDatabaseWrites,
    preparePwaUpdate,
    cancelFinalSave,
  );
  const pwaNotice: ReactNode = detectPlatform() === 'web' ? (
    <PwaNotice
      availability={pwa.availability}
      offline={pwa.offline}
      updateAvailable={pwa.updateAvailable}
      canUpdate={pwa.canUpdate}
      updating={pwa.updating}
      storagePressure={pwa.storagePressure}
      error={pwa.error}
      onUpdate={pwa.applyUpdate}
    />
  ) : null;

  const pendingImportTarget = pendingImport?.targetDocumentId
    ? documents.find((document) => document.id === pendingImport.targetDocumentId)
    : undefined;
  const diagnosticsPanel = (
    <DiagnosticsPanel
      open={diagnosticsOpen}
      recorder={diagnostics}
      recording={diagnosticsRecording}
      onClose={() => setDiagnosticsOpen(false)}
      onRecordingChange={setDiagnosticsRecording}
      onExportReport={android ? async (json) => {
        const fileName = `studyhtml-diagnostics-${new Date().toISOString().replace(/[:.]/g, '-')}.json`;
        await runAndroidTransfer(() => exportNativeFile('diagnostics', fileName, json, BACKUP_MAX_BYTES));
      } : undefined}
    />
  );

  const reviewDialog = reviewOpen && documents.length > 0 ? (
    <ReviewDialog
      documents={documents}
      selectedDocumentId={reviewDocumentId}
      snapshot={reviewSnapshot}
      loading={reviewLoading}
      error={error}
      onSelectDocument={handleSelectReviewDocument}
      onClose={() => {
        setReviewOpen(false);
        setReviewSnapshot(undefined);
      }}
      onUpdateState={handleUpdateReviewState}
      onStartReview={(documentId, revisionId, anchorId) => {
        void handleStartReview(documentId, revisionId, anchorId);
      }}
    />
  ) : null;

  if (reader) {
    return (
      <>
        <ReaderPage
          ref={readerPageRef}
          key={`${reader.document.id}:${reader.revision.id}`}
          document={reader.document}
          revision={reader.revision}
          initialStrokes={reader.strokes}
          initialNotePages={reader.notePages}
          initialNotePageId={reader.notePageId}
          initialProgress={reader.progress}
          settings={settings}
          error={error}
          documents={documents}
          onSettingsChange={handleSettingsChange}
          onBack={() => {
            if (finalSave.isBusy) {
              setError('最终保存进行中，暂时不能返回资料库。');
              return;
            }
            setReaderUnsaved(false);
            setReader(null);
            setNavigationRequest(null);
            void refreshDocuments();
          }}
          onStrokesCommit={handleStrokesCommit}
          onStrokesDelete={handleStrokesDelete}
          onProgress={handleProgress}
          onSwitchDocument={(document) => void handleOpen(document)}
          onEnsureNotePages={(outline) => runDatabaseWrite(() => ensureNotePages(reader.document.id, reader.revision.id, outline))}
          onNotePageChange={handleNotePageChange}
          onOpenReview={(documentId) => handleOpenReview(documentId)}
          initialNavigationAnchor={reader.navigationAnchor}
          navigationRequest={navigationRequest}
          pwaNotice={pwaNotice}
          onUnsavedChange={setReaderUnsaved}
          diagnostics={diagnostics}
          diagnosticsRecording={diagnosticsRecording}
          onOpenDiagnostics={() => setDiagnosticsOpen(true)}
        />
        {reviewDialog}
        {diagnosticsPanel}
      </>
    );
  }

  return (
    <>
      <LibraryPage
        documents={documents}
        importing={importing}
        jsonImporting={jsonImporting}
        backupBusy={backupBusy}
        restoreBusy={restoreBusy}
        error={error}
        message={libraryMessage}
        onChooseFile={(file) => void handleChooseFile(file)}
        onRequestHtmlFile={() => void requestHtmlFile()}
        onImportJsonFile={(file) => void handleImportJsonFile(file)}
        onRequestLegacyFile={() => void requestLegacyFile()}
        onCreateBackup={handleCreateBackup}
        onRestoreBackupFile={(file) => void handleRestoreBackupFile(file)}
        onRequestBackupFile={() => void requestBackupFile()}
        onOpenReview={handleOpenReview}
        onOpen={(document) => void handleOpen(document)}
        onToggleFlag={(document, flag) => void handleToggleFlag(document, flag)}
        onUpdateMetadata={handleUpdateMetadata}
        onDeleteDocument={handleDeleteDocument}
        revisions={revisions}
        revisionsLoading={revisionsLoading}
        onLoadRevisions={handleLoadRevisions}
        onImportRevisionFile={handleImportRevisionFile}
        onRequestRevisionFile={(documentId) => void requestRevisionFile(documentId)}
        onSwitchRevision={handleSwitchRevision}
        onDeleteRevision={handleDeleteRevision}
        pwaNotice={pwaNotice}
        onOpenDiagnostics={() => setDiagnosticsOpen(true)}
        settings={settings}
        onSettingsChange={handleSettingsChange}
      />
      {reviewDialog}
      {diagnosticsPanel}

      {pendingImport && (
        <div className="modal-backdrop" role="presentation">
          <section className="trust-dialog" role="dialog" aria-modal="true" aria-labelledby="trust-title">
            <button
              type="button"
              className="icon-button dialog-close"
              aria-label="关闭"
              onClick={() => setPendingImport(null)}
              disabled={importing}
            >
              <X size={19} />
            </button>
            <div className="dialog-icon"><FileCode2 size={25} /></div>
            <h2 id="trust-title">{pendingImport.targetDocumentId ? '导入新版本' : '选择阅读方式'}</h2>
            <p className="dialog-file-name">
              {pendingImportTarget
                ? `${pendingImportTarget.title} · ${pendingImport.fileName}`
                : pendingImport.fileName}
            </p>
            <div className="import-summary">
              <div><span>标题</span><strong>{pendingImport.analysis.title}</strong></div>
              <div><span>大小</span><strong>{formatSize(new TextEncoder().encode(pendingImport.html).length)}</strong></div>
              <div><span>内容</span><strong>{pendingImport.analysis.stats.demos} 个交互 · {pendingImport.analysis.stats.canvases} 个 Canvas · {pendingImport.analysis.stats.svgs} 个 SVG</strong></div>
              {pendingImport.analysis.legacyState && (
                <div><span>旧笔记</span><strong>检测到内嵌状态，将迁移到新版本</strong></div>
              )}
            </div>

            {pendingImport.targetDocumentId && (
              <div className="notice warning">
                新版本会成为当前版本。旧版本的笔迹、笔记页、学习状态和阅读进度会完整保留，不会复制或覆盖。
              </div>
            )}

            {pendingImport.analysis.externalResources.length > 0 && (
              <div className="notice warning">
                <AlertTriangle size={17} />
                检测到 {pendingImport.analysis.externalResources.length} 个外部或相对路径资源。隔离环境会阻止加载，因此这份资料不能视为完全离线自包含。
              </div>
            )}

            <button
              type="button"
              className="trust-option"
              data-testid="trust-safe"
              disabled={importing}
              onClick={() => void handleImport('static')}
            >
              <ShieldCheck size={22} />
              <span><strong>安全阅读</strong><small>禁用原文脚本、事件和导航，适合陌生文件。</small></span>
            </button>
            <button
              type="button"
              className="trust-option interactive"
              data-testid="trust-interactive"
              disabled={importing}
              onClick={() => void handleImport('interactive')}
            >
              <Zap size={22} />
              <span><strong>信任并启用交互</strong><small>保留课程脚本、Canvas、SVG 和公式渲染；仍运行在隔离 iframe 中。</small></span>
            </button>
            {importing && <p className="importing-note">正在写入本地数据库，请稍候…</p>}
          </section>
        </div>
      )}

      {pendingRestore && (
        <div className="modal-backdrop" role="presentation">
          <section className="trust-dialog restore-dialog" role="dialog" aria-modal="true" aria-labelledby="restore-backup-title">
            <button
              type="button"
              className="icon-button dialog-close"
              aria-label="关闭"
              disabled={restoreBusy}
              onClick={() => setPendingRestore(null)}
            >
              <X size={19} />
            </button>
            <div className="dialog-icon"><FileCode2 size={25} /></div>
            <h2 id="restore-backup-title">恢复备份</h2>
            <p className="dialog-file-name">{pendingRestore.fileName}</p>
            <div className="import-summary">
              <div><span>数据记录</span><strong>{pendingRestore.inspection.recordCount} 项</strong></div>
              <div><span>冲突</span><strong>{pendingRestore.inspection.conflicts.total} 项冲突</strong></div>
              <div><span>备份时间</span><strong>{pendingRestore.inspection.backup.exportedAt}</strong></div>
            </div>
            {pendingRestore.inspection.conflicts.total > 0 ? (
              <div className="notice warning">
                <AlertTriangle size={17} />
                检测到 {pendingRestore.inspection.conflicts.total} 项与本地数据不同。请选择保留本地数据，或用备份覆盖冲突项；未匹配的数据不会被删除。
              </div>
            ) : (
              <div className="notice success">备份校验通过，没有发现冲突记录。</div>
            )}
            {error && <div className="notice error" role="alert">{error}</div>}
            <div className="restore-options">
              <p><strong>保留本地数据</strong><span>只新增缺失记录，跳过冲突项。</span></p>
              <p><strong>使用备份数据</strong><span>覆盖同 ID 的冲突记录，仍保留未匹配的本地记录。</span></p>
            </div>
            <div className="manage-actions restore-actions">
              <button
                type="button"
                className="secondary-button"
                disabled={restoreBusy}
                onClick={() => setPendingRestore(null)}
              >
                取消
              </button>
              <button
                type="button"
                className="primary-button"
                data-testid="restore-keep-local"
                disabled={restoreBusy}
                onClick={() => void handleRestoreBackup('keep-local')}
              >
                保留本地数据并恢复
              </button>
              <button
                type="button"
                className="secondary-button"
                data-testid="restore-keep-backup"
                disabled={restoreBusy || pendingRestore.inspection.conflicts.total === 0}
                onClick={() => void handleRestoreBackup('keep-backup')}
              >
                使用备份数据覆盖冲突项
              </button>
            </div>
          </section>
        </div>
      )}

      {pendingJson && (
        <div className="modal-backdrop" role="presentation">
          <section className="trust-dialog" role="dialog" aria-modal="true" aria-labelledby="json-import-title">
            <button
              type="button"
              className="icon-button dialog-close"
              aria-label="关闭"
              disabled={jsonImporting}
              onClick={() => setPendingJson(null)}
            >
              <X size={19} />
            </button>
            <div className="dialog-icon"><FileCode2 size={25} /></div>
            <h2 id="json-import-title">选择对应文档</h2>
            <p className="dialog-file-name">{pendingJson.fileName}</p>
            <div className="notice warning">
              旧版 JSON 不包含文档 ID。请选择与这份笔记对应的 legacy 文档；所有知识点身份必须匹配，否则不会写入任何数据。
            </div>
            {error && <div className="notice error" role="alert">{error}</div>}
            {documents.some((document) => document.adapter === 'legacy') ? (
              <label className="form-field">
                <span>对应文档</span>
                <select
                  aria-label="对应文档"
                  data-testid="json-target-document"
                  value={pendingJson.documentId}
                  disabled={jsonImporting}
                  onChange={(event) => setPendingJson({ ...pendingJson, documentId: event.target.value })}
                >
                  <option value="">请选择文档</option>
                  {documents.filter((document) => document.adapter === 'legacy').map((document) => (
                    <option key={document.id} value={document.id}>{document.title}</option>
                  ))}
                </select>
              </label>
            ) : (
              <div className="notice warning">资料库中还没有 legacy 文档，请先导入对应的旧版 HTML。</div>
            )}
            <button
              type="button"
              className="primary-button json-import-confirm"
              data-testid="confirm-json-import"
              disabled={jsonImporting || !pendingJson.documentId}
              onClick={() => void handleImportJson()}
            >
              {jsonImporting ? '正在校验并导入…' : '校验并导入'}
            </button>
          </section>
        </div>
      )}
    </>
  );
}
