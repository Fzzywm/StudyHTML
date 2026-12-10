import { useMemo, useState } from 'react';
import { BookOpen, Check, ListChecks, LoaderCircle, RotateCcw, X } from 'lucide-react';
import { isReviewDue, scheduleReview, type ReviewOutcome } from '../core/review';
import type { ReviewSnapshot, StudyDocument, StudyState } from '../core/types';

interface ReviewDialogProps {
  documents: StudyDocument[];
  selectedDocumentId: string;
  snapshot?: ReviewSnapshot;
  loading: boolean;
  error: string | null;
  onSelectDocument: (documentId: string) => void;
  onClose: () => void;
  onUpdateState: (
    documentId: string,
    revisionId: string,
    anchorId: string,
    patch: ReturnType<typeof scheduleReview>,
  ) => Promise<void>;
  onStartReview: (documentId: string, revisionId: string, anchorId: string) => void;
}

type ReviewFilter = 'due' | 'all' | 'learning' | 'mastered';

interface ReviewItem {
  anchorId: string;
  title: string;
  state?: StudyState;
}

const filters: Array<{ value: ReviewFilter; label: string }> = [
  { value: 'due', label: '待复习' },
  { value: 'all', label: '全部' },
  { value: 'learning', label: '学习中' },
  { value: 'mastered', label: '已掌握' },
];

function formatDue(value?: string): string {
  if (!value) return '待安排';
  const parsed = Date.parse(value);
  if (!Number.isFinite(parsed)) return '待安排';
  return new Intl.DateTimeFormat('zh-CN', {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(parsed));
}

export function ReviewDialog({
  documents,
  selectedDocumentId,
  snapshot,
  loading,
  error,
  onSelectDocument,
  onClose,
  onUpdateState,
  onStartReview,
}: ReviewDialogProps) {
  const [filter, setFilter] = useState<ReviewFilter>('due');
  const [busyAnchor, setBusyAnchor] = useState<string | null>(null);
  const statesByAnchor = useMemo(
    () => new Map(snapshot?.states.map((state) => [state.anchorId, state]) || []),
    [snapshot],
  );
  const items = useMemo<ReviewItem[]>(() => {
    if (!snapshot) return [];
    return [
      { anchorId: 'document', title: '整份资料', state: statesByAnchor.get('document') },
      ...snapshot.anchors.map((anchor) => ({
        anchorId: anchor.id,
        title: anchor.label,
        state: statesByAnchor.get(anchor.id) || statesByAnchor.get(`legacy:${anchor.id}`),
      })),
    ];
  }, [snapshot, statesByAnchor]);
  const knowledgeItems = items.filter((item) => item.anchorId !== 'document');
  const dueCount = knowledgeItems.filter((item) => isReviewDue(item.state)).length;
  const masteredCount = knowledgeItems.filter((item) => item.state?.mastery === 'mastered').length;
  const learningCount = knowledgeItems.filter((item) => item.state?.mastery === 'learning').length;
  const visibleItems = items.filter((item) => {
    if (filter === 'all') return true;
    if (filter === 'due') return isReviewDue(item.state);
    if (filter === 'learning') return item.state?.mastery === 'learning';
    return item.state?.mastery === 'mastered';
  });

  async function update(item: ReviewItem, outcome: ReviewOutcome) {
    if (!snapshot || busyAnchor) return;
    setBusyAnchor(item.anchorId);
    try {
      await onUpdateState(
        snapshot.document.id,
        snapshot.document.currentRevisionId,
        item.anchorId,
        scheduleReview(item.state, outcome),
      );
    } catch {
      // The parent exposes the persistence error and keeps the current state.
    } finally {
      setBusyAnchor(null);
    }
  }

  return (
    <div className="modal-backdrop" role="presentation">
      <section className="trust-dialog review-dialog" role="dialog" aria-modal="true" aria-labelledby="review-title">
        <button type="button" className="icon-button dialog-close" aria-label="关闭复习" onClick={onClose}>
          <X size={19} />
        </button>
        <div className="dialog-icon"><ListChecks size={24} /></div>
        <h2 id="review-title">复习</h2>
        <p className="dialog-file-name">按知识点安排复习，所有状态只保存在当前浏览器。</p>
        {error && <div className="notice error" role="alert">{error}</div>}
        <label className="form-field">
          <span>复习资料</span>
          <select
            aria-label="复习资料"
            value={selectedDocumentId}
            onChange={(event) => onSelectDocument(event.target.value)}
            disabled={loading}
          >
            {documents.map((document) => <option key={document.id} value={document.id}>{document.title}</option>)}
          </select>
        </label>
        <div className="review-stats" aria-label="复习统计">
          <div><span>待复习</span><strong data-testid="review-due-count">{dueCount}</strong></div>
          <div><span>学习中</span><strong data-testid="review-learning-count">{learningCount}</strong></div>
          <div><span>已掌握</span><strong data-testid="review-mastered-count">{masteredCount}</strong></div>
          <div><span>知识点</span><strong>{knowledgeItems.length}</strong></div>
        </div>
        <div className="filter-chips review-filters" aria-label="复习筛选">
          {filters.map((item) => (
            <button
              key={item.value}
              type="button"
              className={filter === item.value ? 'active' : ''}
              aria-pressed={filter === item.value}
              onClick={() => setFilter(item.value)}
            >
              {item.label}
            </button>
          ))}
        </div>
        {loading ? (
          <div className="review-loading" role="status"><LoaderCircle size={18} className="spin" />正在读取复习状态…</div>
        ) : visibleItems.length === 0 ? (
          <div className="empty-state review-empty">
            <Check size={30} />
            <strong>{filter === 'due' ? '没有待复习知识点' : '没有匹配的学习状态'}</strong>
            <span>{filter === 'due' ? '可以在全部列表中选择知识点开始复习。' : '切换筛选条件查看其他知识点。'}</span>
          </div>
        ) : (
          <ul className="review-list">
            {visibleItems.map((item) => (
              <li key={item.anchorId} className="review-item">
                <div className="review-item-main">
                  <strong>{item.title}</strong>
                  <span>
                    {item.state?.mastery === 'mastered'
                      ? '已掌握'
                      : item.state?.mastery === 'learning'
                        ? '学习中'
                        : '未学习'}
                    {' · '}{isReviewDue(item.state) ? '现在待复习' : `下次 ${formatDue(item.state?.dueAt)}`}
                  </span>
                </div>
                <div className="review-item-actions">
                  <button
                    type="button"
                    className="secondary-button compact-button"
                    aria-label={`开始复习 ${item.title}`}
                    onClick={() => onStartReview(snapshot!.document.id, snapshot!.document.currentRevisionId, item.anchorId)}
                  >
                    <BookOpen size={15} />
                    开始复习
                  </button>
                  <button
                    type="button"
                    className="icon-button"
                    aria-label={`标记 ${item.title} 已掌握`}
                    title="标记已掌握并安排下次复习"
                    disabled={busyAnchor !== null}
                    onClick={() => void update(item, 'mastered')}
                  >
                    {busyAnchor === item.anchorId ? <LoaderCircle size={17} className="spin" /> : <Check size={17} />}
                  </button>
                  <button
                    type="button"
                    className="icon-button"
                    aria-label={`标记 ${item.title} 需复习`}
                    title="标记需要复习"
                    disabled={busyAnchor !== null}
                    onClick={() => void update(item, 'again')}
                  >
                    <RotateCcw size={17} />
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
