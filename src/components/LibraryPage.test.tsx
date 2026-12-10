import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { DocumentRevisionSummary, LibraryDocument } from '../core/types';
import { LibraryPage } from './LibraryPage';

afterEach(cleanup);

function document(id: string, title: string, course: string, flags: Partial<LibraryDocument> = {}): LibraryDocument {
  const now = new Date().toISOString();
  return {
    id,
    currentRevisionId: `${id}-rev`,
    title,
    fileName: `${id}.html`,
    size: 1024,
    hash: `${id}-hash`,
    importedAt: now,
    updatedAt: now,
    adapter: 'generic',
    annotationMode: 'anchored',
    course,
    compatibilityNotes: [],
    trust: 'static',
    externalResources: [],
    stats: { headings: 1, demos: 0, canvases: 0, svgs: 0, scripts: 0 },
    favorite: false,
    review: false,
    dueReviewCount: 0,
    masteredCount: 0,
    learningCount: 0,
    totalKnowledgePoints: 1,
    ...flags,
  };
}

function renderLibrary(
  documents: LibraryDocument[],
  overrides: Partial<React.ComponentProps<typeof LibraryPage>> = {},
) {
  return render(
    <LibraryPage
      documents={documents}
      importing={false}
      error={null}
      onChooseFile={() => undefined}
      onOpen={() => undefined}
      onImportJsonFile={() => undefined}
      onToggleFlag={() => undefined}
      onUpdateMetadata={async () => undefined}
      onDeleteDocument={async () => undefined}
      onCreateBackup={async () => undefined}
      onRestoreBackupFile={() => undefined}
      onOpenReview={() => undefined}
      revisions={[]}
      revisionsLoading={false}
      onLoadRevisions={async () => undefined}
      onImportRevisionFile={() => undefined}
      onSwitchRevision={async () => undefined}
      onDeleteRevision={async () => undefined}
      {...overrides}
    />,
  );
}

describe('LibraryPage', () => {
  it('shows the release version on the initial page', () => {
    renderLibrary([]);

    expect(screen.getByTestId('app-version')).toHaveTextContent('版本 0.6.0-alpha');
  });

  it('opens diagnostics only through the explicit entry', () => {
    const openDiagnostics = vi.fn();
    renderLibrary([], { onOpenDiagnostics: openDiagnostics });

    expect(screen.queryByRole('dialog', { name: '真机诊断' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByTestId('open-diagnostics'));
    expect(openDiagnostics).toHaveBeenCalledTimes(1);
  });

  it('uses platform file requests instead of hidden Web inputs when provided', () => {
    const requestHtml = vi.fn();
    const requestBackup = vi.fn();
    const requestLegacy = vi.fn();
    renderLibrary([document('a', 'Alpha', '医学成像')], {
      onRequestHtmlFile: requestHtml,
      onRequestBackupFile: requestBackup,
      onRequestLegacyFile: requestLegacy,
    });

    fireEvent.click(screen.getByTestId('import-html'));
    fireEvent.click(screen.getByTestId('restore-backup'));
    fireEvent.click(screen.getByTestId('import-json'));

    expect(requestHtml).toHaveBeenCalledTimes(1);
    expect(requestBackup).toHaveBeenCalledTimes(1);
    expect(requestLegacy).toHaveBeenCalledTimes(1);
  });

  it('normalizes multi-term search and announces the combined result count', () => {
    renderLibrary([
      document('a', 'Alpha Math Notes', '数学', { favorite: true }),
      document('b', 'Beta Medical Notes', '医学成像', { review: true }),
    ]);

    fireEvent.change(screen.getByLabelText('搜索资料'), { target: { value: '  ALPHA   math  ' } });
    expect(screen.getByRole('button', { name: 'Alpha Math Notes' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Beta Medical Notes' })).not.toBeInTheDocument();
    expect(screen.getByTestId('library-result-count')).toHaveTextContent('1 / 2 份本地资料');

    fireEvent.change(screen.getByLabelText('搜索资料'), { target: { value: 'no-match' } });
    expect(screen.getByText('没有匹配的资料')).toBeInTheDocument();
    expect(screen.getByTestId('library-result-count')).toHaveTextContent('0 / 2 份本地资料');
  });

  it('combines search, course, and favorite/review filters', () => {
    renderLibrary([
      document('a', 'Alpha Math', '数学', { favorite: true, lastReadAt: new Date().toISOString() }),
      document('b', 'Beta Medical', '医学成像', { review: true }),
      document('c', 'Gamma Math', '数学'),
    ]);

    fireEvent.change(screen.getByLabelText('搜索资料'), { target: { value: 'alpha' } });
    expect(screen.getByRole('button', { name: 'Alpha Math' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Beta Medical' })).not.toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('搜索资料'), { target: { value: '' } });
    fireEvent.change(screen.getByLabelText('课程分类'), { target: { value: '数学' } });
    expect(screen.getByRole('button', { name: 'Alpha Math' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Gamma Math' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Beta Medical' })).not.toBeInTheDocument();

    fireEvent.click(screen.getByTestId('filter-favorite'));
    expect(screen.getByRole('button', { name: 'Alpha Math' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Gamma Math' })).not.toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('课程分类'), { target: { value: '' } });
    fireEvent.click(screen.getByTestId('filter-review'));
    expect(screen.getByRole('button', { name: 'Beta Medical' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Alpha Math' })).not.toBeInTheDocument();
  });

  it('exposes JSON import and document management controls', () => {
    renderLibrary([document('a', 'Alpha', '数学')]);
    expect(screen.getByRole('button', { name: '备份 JSON' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '恢复备份' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '复习' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '导入旧 JSON 笔记' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '收藏 Alpha' })).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByRole('button', { name: '待复习 Alpha' })).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(screen.getByRole('button', { name: '管理 Alpha' }));
    expect(screen.getByRole('dialog', { name: '管理资料' })).toBeInTheDocument();
    expect(screen.getByLabelText('资料标题')).toHaveValue('Alpha');
    expect(screen.getByLabelText('所属课程')).toHaveValue('数学');
  });

  it('prevents backup and restore from running at the same time', () => {
    renderLibrary([], { backupBusy: true });
    expect(screen.getByTestId('backup-json')).toBeDisabled();
    expect(screen.getByTestId('restore-backup')).toBeDisabled();

    cleanup();
    renderLibrary([], { restoreBusy: true });
    expect(screen.getByTestId('backup-json')).toBeDisabled();
    expect(screen.getByTestId('restore-backup')).toBeDisabled();
  });

  it('loads and displays revision management with current-version protection', async () => {
    const now = new Date().toISOString();
    const revisions: DocumentRevisionSummary[] = [
      {
        id: 'a-rev-2',
        documentId: 'a',
        hash: 'b'.repeat(64),
        createdAt: now,
        sourceFileName: 'v2.html',
        size: 2048,
        strokeCount: 0,
        notePageCount: 2,
        studyStateCount: 0,
        hasProgress: false,
      },
      {
        id: 'a-rev-1',
        documentId: 'a',
        hash: 'a'.repeat(64),
        createdAt: now,
        sourceFileName: 'v1.html',
        size: 1024,
        strokeCount: 3,
        notePageCount: 2,
        studyStateCount: 1,
        hasProgress: true,
      },
    ];
    const load = vi.fn(async () => undefined);
    renderLibrary([document('a', 'Alpha', '数学', { currentRevisionId: 'a-rev-2' })], {
      revisions,
      onLoadRevisions: load,
    });

    fireEvent.click(screen.getByRole('button', { name: '管理 Alpha' }));
    expect(load).toHaveBeenCalledWith('a');
    const dialog = screen.getByRole('dialog', { name: '管理资料' });
    expect(within(dialog).getByText('版本管理')).toBeInTheDocument();
    expect(within(dialog).getByText('v2.html')).toBeInTheDocument();
    expect(within(dialog).getByText('v1.html')).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: '删除版本 v2.html' })).toBeDisabled();
    expect(within(dialog).getByRole('button', { name: '删除版本 v1.html' })).toBeEnabled();
  });

  it('keeps the management dialog open until metadata persistence completes', async () => {
    let resolveSave: (() => void) | undefined;
    const save = new Promise<void>((resolve) => { resolveSave = resolve; });
    renderLibrary([document('a', 'Alpha', '数学')], { onUpdateMetadata: () => save });

    fireEvent.click(screen.getByRole('button', { name: '管理 Alpha' }));
    fireEvent.click(screen.getByRole('button', { name: '保存' }));
    expect(screen.getByRole('dialog', { name: '管理资料' })).toBeInTheDocument();

    resolveSave!();
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: '管理资料' })).not.toBeInTheDocument();
    });
  });

  it('keeps the management dialog open and shows persistence errors', async () => {
    renderLibrary([document('a', 'Alpha', '数学')], {
      error: '保存失败，请重试。',
      onUpdateMetadata: async () => {
        throw new Error('save failed');
      },
    });

    fireEvent.click(screen.getByRole('button', { name: '管理 Alpha' }));
    fireEvent.click(screen.getByRole('button', { name: '保存' }));

    const dialog = screen.getByRole('dialog', { name: '管理资料' });
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('保存失败，请重试。');
    expect(dialog).toBeInTheDocument();
  });
});
