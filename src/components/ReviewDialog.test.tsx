import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ReviewSnapshot, StudyDocument, StudyState } from '../core/types';
import { ReviewDialog } from './ReviewDialog';

afterEach(cleanup);

const now = '2026-12-07T08:00:00.000Z';

function document(): StudyDocument {
  return {
    id: 'doc',
    currentRevisionId: 'rev',
    title: 'Review document',
    fileName: 'review.html',
    size: 100,
    hash: 'hash',
    importedAt: now,
    updatedAt: now,
    adapter: 'generic',
    annotationMode: 'anchored',
    course: '医学',
    compatibilityNotes: [],
    trust: 'static',
    externalResources: [],
    stats: { headings: 2, demos: 0, canvases: 0, svgs: 0, scripts: 0 },
  };
}

function state(anchorId: string, patch: Partial<StudyState> = {}): StudyState {
  return {
    id: `doc:rev:study:${anchorId}`,
    documentId: 'doc',
    revisionId: 'rev',
    anchorId,
    mastery: 'unknown',
    favorite: false,
    review: false,
    updatedAt: now,
    ...patch,
  };
}

function snapshot(states: StudyState[]): ReviewSnapshot {
  return {
    document: document(),
    anchors: [
      { id: 'one', label: 'Knowledge one' },
      { id: 'two', label: 'Knowledge two' },
    ],
    states,
  };
}

function renderDialog(overrides: Partial<React.ComponentProps<typeof ReviewDialog>> = {}) {
  return render(
    <ReviewDialog
      documents={[document()]}
      selectedDocumentId="doc"
      snapshot={snapshot([state('one', { mastery: 'learning', review: true })])}
      loading={false}
      error={null}
      onSelectDocument={() => undefined}
      onClose={() => undefined}
      onUpdateState={async () => undefined}
      onStartReview={() => undefined}
      {...overrides}
    />,
  );
}

describe('ReviewDialog', () => {
  it('shows progress, the due queue, and accessible filter state', () => {
    renderDialog();

    expect(screen.getByRole('dialog', { name: '复习' })).toBeInTheDocument();
    expect(screen.getByTestId('review-due-count')).toHaveTextContent('1');
    expect(screen.getByTestId('review-mastered-count')).toHaveTextContent('0');
    expect(screen.getByTestId('review-learning-count')).toHaveTextContent('1');
    expect(screen.getByRole('button', { name: '待复习' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByText('Knowledge one')).toBeInTheDocument();
    expect(screen.queryByText('Knowledge two')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '全部' }));
    expect(screen.getByText('Knowledge two')).toBeInTheDocument();
  });

  it('persists mastered and again transitions through the review scheduler', async () => {
    const update = vi.fn<React.ComponentProps<typeof ReviewDialog>['onUpdateState']>(async () => undefined);
    renderDialog({ onUpdateState: update });

    fireEvent.click(screen.getByRole('button', { name: '标记 Knowledge one 已掌握' }));
    await waitFor(() => expect(update).toHaveBeenCalledTimes(1));
    expect(update.mock.calls[0].slice(0, 3)).toEqual(['doc', 'rev', 'one']);
    expect(update.mock.calls[0][3]).toMatchObject({
      mastery: 'mastered',
      review: true,
      reviewCount: 1,
      lastReviewedAt: expect.any(String),
      dueAt: expect.any(String),
    });

    fireEvent.click(screen.getByRole('button', { name: '标记 Knowledge one 需复习' }));
    await waitFor(() => expect(update).toHaveBeenCalledTimes(2));
    expect(update.mock.calls[1][3]).toMatchObject({
      mastery: 'learning',
      review: true,
      reviewCount: 1,
    });
  });

  it('starts review at the selected knowledge point and shows empty and error states', () => {
    const start = vi.fn();
    renderDialog({ onStartReview: start });
    fireEvent.click(screen.getByRole('button', { name: '开始复习 Knowledge one' }));
    expect(start).toHaveBeenCalledWith('doc', 'rev', 'one');

    cleanup();
    renderDialog({
      snapshot: snapshot([]),
      error: '保存失败',
    });
    expect(screen.getByText('没有待复习知识点')).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent('保存失败');
    expect(within(screen.getByRole('dialog')).getByLabelText('关闭复习')).toBeInTheDocument();
  });
});
