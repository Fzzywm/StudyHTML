import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import {
  Activity,
  ArrowLeftRight,
  BookOpen,
  Clock3,
  Download,
  FileCode2,
  FileJson,
  FileText,
  FolderOpen,
  History,
  ListChecks,
  LoaderCircle,
  Pencil,
  RotateCcw,
  Search,
  Settings,
  ShieldCheck,
  Star,
  Trash2,
  Upload,
  X,
  Zap,
} from 'lucide-react';
import type { DocumentRevisionSummary, LibraryDocument, ReaderSettings } from '../core/types';
import { APP_VERSION } from '../version';
import { ConfirmDialog } from './ConfirmDialog';

interface LibraryPageProps {
  documents: LibraryDocument[];
  importing: boolean;
  jsonImporting?: boolean;
  backupBusy?: boolean;
  restoreBusy?: boolean;
  error: string | null;
  message?: string | null;
  onChooseFile: (file: File) => void;
  onRequestHtmlFile?: () => void;
  onImportJsonFile: (file: File) => void;
  onRequestLegacyFile?: () => void;
  onCreateBackup: () => Promise<void>;
  onRestoreBackupFile: (file: File) => void;
  onRequestBackupFile?: () => void;
  onOpenReview: (documentId?: string) => void;
  onOpen: (document: LibraryDocument) => void;
  onToggleFlag: (document: LibraryDocument, flag: 'favorite' | 'review') => void;
  onUpdateMetadata: (documentId: string, input: { title: string; course: string }) => Promise<void>;
  onDeleteDocument: (document: LibraryDocument) => Promise<void>;
  revisions: DocumentRevisionSummary[];
  revisionsLoading: boolean;
  onLoadRevisions: (documentId: string) => Promise<void>;
  onImportRevisionFile: (documentId: string, file: File) => void;
  onRequestRevisionFile?: (documentId: string) => void;
  onSwitchRevision: (documentId: string, revisionId: string) => Promise<void>;
  onDeleteRevision: (documentId: string, revisionId: string) => Promise<void>;
  pwaNotice?: ReactNode;
  onOpenDiagnostics?: () => void;
  settings?: ReaderSettings;
  onSettingsChange?: (patch: Partial<ReaderSettings>) => void;
}

type LibraryFilter = 'all' | 'recent' | 'favorite' | 'review';

type PendingDelete =
  | { kind: 'document'; document: LibraryDocument }
  | { kind: 'revision'; documentId: string; revision: DocumentRevisionSummary };

function formatSize(size: number): string {
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`;
  return `${(size / 1024 / 1024).toFixed(1)} MB`;
}

function formatDate(value: string): string {
  return new Intl.DateTimeFormat('zh-CN', {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(value));
}

const filters: Array<{ value: LibraryFilter; label: string }> = [
  { value: 'all', label: '全部' },
  { value: 'recent', label: '最近阅读' },
  { value: 'favorite', label: '收藏' },
  { value: 'review', label: '待复习' },
];

export function LibraryPage({
  documents,
  importing,
  jsonImporting = false,
  backupBusy = false,
  restoreBusy = false,
  error,
  message,
  onChooseFile,
  onRequestHtmlFile,
  onImportJsonFile,
  onRequestLegacyFile,
  onCreateBackup,
  onRestoreBackupFile,
  onRequestBackupFile,
  onOpenReview,
  onOpen,
  onToggleFlag,
  onUpdateMetadata,
  onDeleteDocument,
  revisions,
  revisionsLoading,
  onLoadRevisions,
  onImportRevisionFile,
  onRequestRevisionFile,
  onSwitchRevision,
  onDeleteRevision,
  pwaNotice,
  onOpenDiagnostics,
  settings,
  onSettingsChange,
}: LibraryPageProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const jsonInputRef = useRef<HTMLInputElement>(null);
  const backupInputRef = useRef<HTMLInputElement>(null);
  const revisionInputRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState('');
  const deferredQuery = useDeferredValue(query);
  const [course, setCourse] = useState('');
  const [filter, setFilter] = useState<LibraryFilter>('all');
  const [dragging, setDragging] = useState(false);
  const [managingId, setManagingId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editCourse, setEditCourse] = useState('');
  const [managingBusy, setManagingBusy] = useState(false);
  const [pendingDelete, setPendingDelete] = useState<PendingDelete | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const deleteBusyRef = useRef(false);

  useEffect(() => {
    if (!settingsOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setSettingsOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [settingsOpen]);
  const transferBusy = backupBusy || restoreBusy;
  const managing = useMemo(
    () => documents.find((document) => document.id === managingId) || null,
    [documents, managingId],
  );

  const courses = useMemo(
    () => [...new Set(documents.map((document) => document.course).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'zh-CN')),
    [documents],
  );
  const filtered = useMemo(() => {
    const terms = deferredQuery.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return documents.filter((document) => {
      if (course && document.course !== course) return false;
      if (filter === 'recent' && !document.lastReadAt) return false;
      if (filter === 'favorite' && !document.favorite) return false;
      if (filter === 'review' && !document.review) return false;
      const searchable = [document.title, document.fileName, document.course, document.adapter]
        .join(' ')
        .toLowerCase();
      return terms.every((term) => searchable.includes(term));
    });
  }, [course, deferredQuery, documents, filter]);

  function openManager(document: LibraryDocument) {
    setPendingDelete(null);
    setDeleteError(null);
    setManagingId(document.id);
    setEditTitle(document.title);
    setEditCourse(document.course);
    void onLoadRevisions(document.id);
  }

  async function saveMetadata() {
    if (!managing || managingBusy) return;
    setManagingBusy(true);
    try {
      await onUpdateMetadata(managing.id, { title: editTitle, course: editCourse });
      setManagingId(null);
    } catch {
      // The parent exposes the persistence error; keep the dialog open for retry.
    } finally {
      setManagingBusy(false);
    }
  }

  function requestDeleteDocument() {
    if (!managing || managingBusy || deleteBusyRef.current) return;
    setDeleteError(null);
    setPendingDelete({ kind: 'document', document: managing });
  }

  async function confirmDelete() {
    if (!pendingDelete || deleteBusyRef.current) return;
    const target = pendingDelete;
    if (target.kind === 'document') {
      const current = documents.find((document) => document.id === target.document.id);
      if (!current) {
        setDeleteError('目标资料或版本已不存在，未执行删除。');
        return;
      }
      if (managingId !== current.id) {
        setDeleteError('当前管理对象已切换，未执行删除。');
        return;
      }
      deleteBusyRef.current = true;
      setDeleteBusy(true);
      setDeleteError(null);
      try {
        await onDeleteDocument(current);
        setPendingDelete(null);
        setManagingId(null);
      } catch (reason) {
        setDeleteError(reason instanceof Error ? reason.message : '删除资料失败，请重试。');
      } finally {
        deleteBusyRef.current = false;
        setDeleteBusy(false);
      }
      return;
    }

    const currentDocument = documents.find((document) => document.id === target.documentId);
    const currentRevision = revisions.find((revision) => revision.id === target.revision.id);
    if (!currentDocument || !currentRevision) {
      setDeleteError('目标资料或版本已不存在，未执行删除。');
      return;
    }
    if (managingId !== currentDocument.id) {
      setDeleteError('当前管理对象已切换，未执行删除。');
      return;
    }
    if (currentRevision.id === currentDocument.currentRevisionId) {
      setDeleteError('该版本已成为当前版本，不能删除。');
      return;
    }
    deleteBusyRef.current = true;
    setDeleteBusy(true);
    setDeleteError(null);
    try {
      await onDeleteRevision(currentDocument.id, currentRevision.id);
      setPendingDelete(null);
    } catch (reason) {
      setDeleteError(reason instanceof Error ? reason.message : '删除版本失败，请重试。');
    } finally {
      deleteBusyRef.current = false;
      setDeleteBusy(false);
    }
  }

  async function switchRevision(revision: DocumentRevisionSummary) {
    if (!managing || managingBusy || revision.id === managing.currentRevisionId) return;
    setManagingBusy(true);
    try {
      await onSwitchRevision(managing.id, revision.id);
    } catch {
      // The parent exposes the persistence error; keep the dialog open for retry.
    } finally {
      setManagingBusy(false);
    }
  }

  function requestDeleteRevision(revision: DocumentRevisionSummary) {
    if (!managing || managingBusy || deleteBusyRef.current || revision.id === managing.currentRevisionId) return;
    setDeleteError(null);
    setPendingDelete({ kind: 'revision', documentId: managing.id, revision });
  }

  return (
    <div className="library-page">
      <header className="library-header">
        <div className="brand-mark" aria-hidden="true"><BookOpen size={22} /></div>
        <div>
          <div className="brand-name">StudyHTML</div>
          <div className="brand-subtitle">
            <span>本地优先的交互式 HTML 笔记阅读器</span>
            <span className="app-version" data-testid="app-version">版本 {APP_VERSION}</span>
          </div>
        </div>
      </header>

      {pwaNotice}

      <main className="library-main">
        <section className="library-intro">
          <div>
            <h1>资料库</h1>
            <p>导入 HTML 学习资料，在隔离环境中阅读、批注和保存。文件不会上传到服务器。</p>
          </div>
          <div className="library-actions">
            {onOpenDiagnostics && (
              <button
                type="button"
                className="secondary-button"
                data-testid="open-diagnostics"
                onClick={onOpenDiagnostics}
              >
                <Activity size={18} />
                诊断
              </button>
            )}
            {onSettingsChange && (
              <button
                type="button"
                className="secondary-button"
                data-testid="open-settings"
                onClick={() => setSettingsOpen(true)}
              >
                <Settings size={18} />
                设置
              </button>
            )}
            <button
              type="button"
              className="secondary-button"
              data-testid="open-review"
              disabled={documents.length === 0 || transferBusy}
              onClick={() => onOpenReview()}
            >
              <ListChecks size={18} />
              复习
            </button>
            <button
              type="button"
              className="secondary-button"
              data-testid="backup-json"
              disabled={transferBusy}
              onClick={() => void onCreateBackup()}
            >
              <Download size={18} />
              {backupBusy ? '正在备份…' : '备份 JSON'}
            </button>
            <button
              type="button"
              className="secondary-button"
              data-testid="restore-backup"
              disabled={transferBusy}
              onClick={() => onRequestBackupFile ? onRequestBackupFile() : backupInputRef.current?.click()}
            >
              <Upload size={18} />
              {restoreBusy ? '正在恢复…' : '恢复备份'}
            </button>
            <button
              type="button"
              className="secondary-button"
              data-testid="import-json"
              disabled={jsonImporting || documents.length === 0 || transferBusy}
              onClick={() => onRequestLegacyFile ? onRequestLegacyFile() : jsonInputRef.current?.click()}
            >
              <FileJson size={18} />
              {jsonImporting ? '正在导入…' : '导入旧 JSON 笔记'}
            </button>
            <button
              type="button"
              className="primary-button"
              data-testid="import-html"
              disabled={importing || transferBusy}
              onClick={() => onRequestHtmlFile ? onRequestHtmlFile() : inputRef.current?.click()}
            >
              <Upload size={18} />
              {importing ? '正在导入…' : '导入 HTML'}
            </button>
          </div>
          <input
            ref={inputRef}
            type="file"
            accept=".html,.htm,text/html"
            hidden
            data-testid="file-input"
            disabled={transferBusy}
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (file) onChooseFile(file);
              event.target.value = '';
            }}
          />
          <input
            ref={backupInputRef}
            type="file"
            accept=".json,application/json"
            hidden
            data-testid="backup-file-input"
            disabled={transferBusy}
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (file) onRestoreBackupFile(file);
              event.target.value = '';
            }}
          />
          <input
            ref={jsonInputRef}
            type="file"
            accept=".json,application/json"
            hidden
            data-testid="json-file-input"
            disabled={transferBusy}
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (file) onImportJsonFile(file);
              event.target.value = '';
            }}
          />
        </section>

        {error && <div className="notice error" role="alert">{error}</div>}
        {message && <div className="notice success" role="status">{message}</div>}

        <section
          className={`drop-zone ${dragging ? 'dragging' : ''}`}
          onDragOver={(event) => {
            event.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(event) => {
            event.preventDefault();
            setDragging(false);
            const file = event.dataTransfer.files[0];
            if (file) onChooseFile(file);
          }}
        >
          <FileCode2 size={28} />
          <div>
            <strong>把 HTML 文件拖到这里</strong>
            <span>首次导入默认安全阅读，交互脚本需要你明确启用。</span>
          </div>
        </section>

        <section className="library-list-section">
          <div className="list-heading">
            <div>
              <h2>最近阅读</h2>
              <span data-testid="library-result-count" role="status" aria-live="polite">
                {filtered.length} / {documents.length} 份本地资料
              </span>
            </div>
            <label className="search-field">
              <Search size={17} />
              <input
                type="search"
                placeholder="搜索标题、文件名或课程"
                aria-label="搜索资料"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
              />
            </label>
          </div>

          <div className="library-filters">
            <div className="filter-chips" aria-label="资料筛选">
              {filters.map((item) => (
                <button
                  key={item.value}
                  type="button"
                  className={filter === item.value ? 'active' : ''}
                  aria-pressed={filter === item.value}
                  data-testid={`filter-${item.value}`}
                  onClick={() => setFilter(item.value)}
                >
                  {item.label}
                </button>
              ))}
            </div>
            <label className="course-filter">
              <FolderOpen size={16} />
              <span>课程</span>
              <select aria-label="课程分类" value={course} onChange={(event) => setCourse(event.target.value)}>
                <option value="">全部课程</option>
                {courses.map((item) => <option key={item} value={item}>{item}</option>)}
              </select>
            </label>
          </div>

          {filtered.length === 0 ? (
            <div className="empty-state">
              <FileText size={34} />
              <strong>{query || course || filter !== 'all' ? '没有匹配的资料' : '资料库还是空的'}</strong>
              <span>{query || course || filter !== 'all' ? '调整搜索或筛选条件试试。' : '导入第一份 HTML 资料后，它会出现在这里。'}</span>
            </div>
          ) : (
            <div className="document-list" data-testid="document-list">
              {filtered.map((document) => (
                <article key={document.id} className="document-row">
                  <div className="document-icon"><FileText size={21} /></div>
                  <div className="document-main">
                    <button type="button" className="document-title" onClick={() => onOpen(document)}>
                      {document.title}
                    </button>
                    <div className="document-meta">
                      <span>{document.fileName}</span>
                      <span>{formatSize(document.size)}</span>
                      <span>{document.stats.demos} 个交互</span>
                      <span>{document.stats.headings} 个标题</span>
                    </div>
                  </div>
                  <div className="document-badges">
                    <span className={`badge ${document.trust}`}>
                      {document.trust === 'interactive' ? <Zap size={13} /> : <ShieldCheck size={13} />}
                      {document.trust === 'interactive' ? '交互模式' : '安全模式'}
                    </span>
                    <span className="badge neutral">{document.adapter}</span>
                    <span className="badge neutral">{document.course}</span>
                  </div>
                  <div className="document-date">
                    <Clock3 size={14} />
                    {document.lastReadAt ? formatDate(document.lastReadAt) : '未阅读'}
                  </div>
                  <div className="document-actions">
                    <button
                      type="button"
                      className={`icon-button ${document.favorite ? 'active' : ''}`}
                      aria-label={`收藏 ${document.title}`}
                      aria-pressed={document.favorite}
                      title={document.favorite ? '取消收藏' : '收藏'}
                      onClick={() => onToggleFlag(document, 'favorite')}
                    >
                      <Star size={17} fill={document.favorite ? 'currentColor' : 'none'} />
                    </button>
                    <button
                      type="button"
                      className={`icon-button ${document.review ? 'active' : ''}`}
                      aria-label={`待复习 ${document.title}`}
                      aria-pressed={document.review}
                      title={document.review ? '取消待复习' : '标记待复习'}
                      onClick={() => onToggleFlag(document, 'review')}
                    >
                      <RotateCcw size={17} />
                    </button>
                    <button
                      type="button"
                      className="icon-button"
                      aria-label={`管理 ${document.title}`}
                      title="管理资料"
                      onClick={() => openManager(document)}
                    >
                      <Pencil size={17} />
                    </button>
                    <button type="button" className="secondary-button open-button" onClick={() => onOpen(document)}>
                      打开
                    </button>
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>
      </main>

      {managing && (
        <div className="modal-backdrop" role="presentation">
          <section className="trust-dialog manage-dialog" role="dialog" aria-modal="true" aria-labelledby="manage-title">
            <button
              type="button"
              className="icon-button dialog-close"
              aria-label="关闭"
              disabled={managingBusy || deleteBusy}
              onClick={() => setManagingId(null)}
            >
              <X size={19} />
            </button>
            <div className="dialog-icon"><Pencil size={24} /></div>
            <h2 id="manage-title">管理资料</h2>
            <p className="dialog-file-name">{managing.fileName}</p>
            {error && <div className="notice error" role="alert">{error}</div>}
            <form
              onSubmit={(event) => {
                event.preventDefault();
                void saveMetadata();
              }}
            >
              <label className="form-field">
                <span>资料标题</span>
                <input
                  aria-label="资料标题"
                  value={editTitle}
                  maxLength={160}
                  onChange={(event) => setEditTitle(event.target.value)}
                />
              </label>
              <label className="form-field">
                <span>所属课程</span>
                <input
                  aria-label="所属课程"
                  value={editCourse}
                  maxLength={80}
                  list="course-options"
                  onChange={(event) => setEditCourse(event.target.value)}
                />
                <datalist id="course-options">
                  {courses.map((item) => <option key={item} value={item} />)}
                </datalist>
              </label>
              <div className="manage-actions">
                <button
                  type="button"
                  className="danger-button"
                  disabled={managingBusy || deleteBusy}
                  onClick={requestDeleteDocument}
                >
                  <Trash2 size={16} />
                  删除资料
                </button>
                <button type="submit" className="primary-button" disabled={managingBusy || deleteBusy || !editTitle.trim() || !editCourse.trim()}>
                  保存
                </button>
              </div>
            </form>
            <section className="revision-manager" aria-labelledby="revision-title">
              <div className="revision-heading">
                <div><History size={17} /><h3 id="revision-title">版本管理</h3></div>
                <button
                  type="button"
                  className="secondary-button compact-button"
                  disabled={managingBusy || deleteBusy}
                  onClick={() => onRequestRevisionFile
                    ? onRequestRevisionFile(managing.id)
                    : revisionInputRef.current?.click()}
                >
                  <Upload size={15} />
                  导入新版本
                </button>
                <input
                  ref={revisionInputRef}
                  type="file"
                  accept=".html,.htm,text/html"
                  hidden
                  data-testid="revision-file-input"
                  onChange={(event) => {
                    const file = event.target.files?.[0];
                    if (file) onImportRevisionFile(managing.id, file);
                    event.target.value = '';
                  }}
                />
              </div>
              <p className="revision-help">
                新版本使用独立的笔迹、笔记页、学习状态和阅读进度；旧版本数据会保留，可随时切换回来。
              </p>
              {revisionsLoading ? (
                <div className="revision-loading" role="status"><LoaderCircle size={16} className="spin" />正在读取版本…</div>
              ) : (
                <div className="revision-list">
                  {revisions.map((revision) => {
                    const current = revision.id === managing.currentRevisionId;
                    const label = revision.sourceFileName || revision.id;
                    return (
                      <div key={revision.id} className={`revision-row ${current ? 'current' : ''}`} data-testid={`revision-${revision.id}`}>
                        <div className="revision-info">
                          <strong>{label}{current && <span className="badge neutral">当前</span>}</strong>
                          <span>
                            {formatDate(revision.createdAt)} · {revision.hash.slice(0, 12)} · {revision.strokeCount} 笔 · {revision.notePageCount} 页
                            {revision.hasProgress ? ' · 有进度' : ''}
                          </span>
                        </div>
                        <div className="revision-actions">
                          <button
                            type="button"
                            className="secondary-button compact-button"
                            aria-label={`切换版本 ${label}`}
                            disabled={managingBusy || deleteBusy || current}
                            onClick={() => void switchRevision(revision)}
                          >
                            <ArrowLeftRight size={15} />
                            切换
                          </button>
                          <button
                            type="button"
                            className="icon-button"
                            aria-label={`删除版本 ${label}`}
                            title="删除版本"
                            disabled={managingBusy || deleteBusy || current}
                            onClick={() => requestDeleteRevision(revision)}
                          >
                            <Trash2 size={16} />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          </section>
        </div>
      )}

      {settingsOpen && onSettingsChange && (
        <div
          className="modal-backdrop"
          role="presentation"
          onClick={(event) => {
            if (event.target === event.currentTarget) setSettingsOpen(false);
          }}
        >
          <section
            className="trust-dialog settings-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="settings-title"
          >
            <button
              type="button"
              className="icon-button dialog-close"
              aria-label="关闭设置"
              onClick={() => setSettingsOpen(false)}
            >
              <X size={19} />
            </button>
            <div className="dialog-icon"><Settings size={24} /></div>
            <h2 id="settings-title">阅读器设置</h2>
            <p className="dialog-file-name">以下设置会自动保存并同步至本地阅读器。侧栏默认设置仅影响新进入教材时的初始状态，不会覆盖阅读会话内的手动展开或收起。</p>
            <div className="settings-list">
              <label className="settings-toggle-row">
                <span className="settings-toggle-text">
                  <strong>允许手指书写</strong>
                  <small>开启后，可使用手指进行手写批注；关闭后，手指主要用于页面滚动及触控操作。</small>
                </span>
                <input
                  type="checkbox"
                  role="switch"
                  data-testid="setting-touch-draw"
                  checked={Boolean(settings?.touchDraw)}
                  onChange={(event) => onSettingsChange({ touchDraw: event.target.checked })}
                />
              </label>
              <label className="settings-toggle-row">
                <span className="settings-toggle-text">
                  <strong>打开教材时默认展开左侧章节目录</strong>
                  <small>适用于连续文档及动态路由教材；窄屏或竖屏下仍以抽屉按需打开。</small>
                </span>
                <input
                  type="checkbox"
                  role="switch"
                  data-testid="setting-default-show-toc"
                  checked={Boolean(settings?.defaultShowToc)}
                  onChange={(event) => onSettingsChange({ defaultShowToc: event.target.checked })}
                />
              </label>
              <label className="settings-toggle-row">
                <span className="settings-toggle-text">
                  <strong>打开教材时默认展开右侧独立笔记</strong>
                  <small>默认关闭以提供更大的正文阅读空间，随时可通过右上角按钮展开。</small>
                </span>
                <input
                  type="checkbox"
                  role="switch"
                  data-testid="setting-default-show-notes"
                  checked={Boolean(settings?.defaultShowNotes)}
                  onChange={(event) => onSettingsChange({ defaultShowNotes: event.target.checked })}
                />
              </label>
            </div>
            <div className="confirm-actions">
              <button type="button" className="primary-button" onClick={() => setSettingsOpen(false)}>完成</button>
            </div>
          </section>
        </div>
      )}

      {pendingDelete && (
        <ConfirmDialog
          title={pendingDelete.kind === 'document' ? '删除资料确认' : '删除版本确认'}
          description={pendingDelete.kind === 'document'
            ? `将删除“${pendingDelete.document.title}”及其全部本地笔迹、笔记和进度（含学习状态）。此操作不可撤销。`
            : `将删除版本“${pendingDelete.revision.sourceFileName || pendingDelete.revision.id}”及其 ${pendingDelete.revision.strokeCount} 条笔迹、${pendingDelete.revision.notePageCount} 个笔记页、学习状态和阅读进度。此操作不可撤销。`}
          busy={deleteBusy}
          error={deleteError}
          onConfirm={confirmDelete}
          onCancel={() => {
            if (deleteBusyRef.current) return;
            setPendingDelete(null);
            setDeleteError(null);
          }}
        />
      )}
    </div>
  );
}
