import { describe, expect, it } from 'vitest';
import { isReviewDue, normalizeStudyStates, scheduleReview, studyStateSemanticKey } from './review';
import type { StudyState } from './types';

function state(patch: Partial<StudyState> = {}): StudyState {
  return {
    id: 'doc:rev:study:one',
    documentId: 'doc',
    revisionId: 'rev',
    anchorId: 'one',
    mastery: 'unknown',
    favorite: false,
    review: false,
    updatedAt: '2026-12-07T00:00:00.000Z',
    ...patch,
  };
}

describe('review scheduling', () => {
  it('marks an again review due immediately and increments the review count', () => {
    const now = '2026-12-07T08:00:00.000Z';
    const next = scheduleReview(state({ reviewCount: 2 }), 'again', now);

    expect(next).toMatchObject({
      mastery: 'learning',
      review: true,
      reviewCount: 3,
      lastReviewedAt: now,
      dueAt: now,
    });
    expect(isReviewDue({ ...state(), ...next }, Date.parse(now))).toBe(true);
  });

  it('schedules a mastered review into the future with a growing interval', () => {
    const now = '2026-12-07T08:00:00.000Z';
    const next = scheduleReview(state({ mastery: 'learning', reviewCount: 1 }), 'mastered', now);

    expect(next.mastery).toBe('mastered');
    expect(next.review).toBe(true);
    expect(next.reviewCount).toBe(2);
    expect(next.lastReviewedAt).toBe(now);
    expect(Date.parse(next.dueAt!)).toBeGreaterThan(Date.parse(now));
    expect(isReviewDue({ ...state(), ...next }, Date.parse(now))).toBe(false);
  });

  it('treats missing due dates and learning states as due when review is enabled', () => {
    expect(isReviewDue(state({ review: true }), Date.parse('2026-12-07T08:00:00.000Z'))).toBe(true);
    expect(isReviewDue(state({ mastery: 'learning', review: true }), Date.parse('2026-12-07T08:00:00.000Z'))).toBe(true);
    expect(isReviewDue(state({ mastery: 'mastered', review: false }), Date.parse('2026-12-07T08:00:00.000Z'))).toBe(false);
  });
});

describe('study state normalization', () => {
  it('merges duplicate semantic states without losing review history or explicit overrides', () => {
    const first = state({
      id: 'first',
      anchorId: 'legacy:one',
      mastery: 'learning',
      favorite: true,
      review: true,
      reviewCount: 2,
      dueAt: '2026-12-08T00:00:00.000Z',
      lastReviewedAt: '2026-12-07T00:00:00.000Z',
      updatedAt: '2026-12-07T00:00:00.000Z',
    });
    const second = state({
      id: 'second',
      anchorId: 'one',
      mastery: 'mastered',
      favorite: false,
      favoriteOverride: true,
      review: true,
      reviewCount: 4,
      dueAt: '2026-12-10T00:00:00.000Z',
      lastReviewedAt: '2026-12-07T08:00:00.000Z',
      updatedAt: '2026-12-07T08:00:00.000Z',
    });

    expect(studyStateSemanticKey(first)).toBe(studyStateSemanticKey(second));
    expect(normalizeStudyStates([first, second])).toEqual([
      expect.objectContaining({
        id: 'first',
        anchorId: 'legacy:one',
        mastery: 'mastered',
        favorite: false,
        favoriteOverride: true,
        review: true,
        reviewCount: 4,
        dueAt: '2026-12-08T00:00:00.000Z',
        lastReviewedAt: '2026-12-07T08:00:00.000Z',
        updatedAt: '2026-12-07T08:00:00.000Z',
      }),
    ]);
  });

  it('keeps the newest review action when an older mastered state conflicts with again', () => {
    const oldMastered = state({
      id: 'old-mastered',
      mastery: 'mastered',
      review: true,
      dueAt: '2026-12-10T00:00:00.000Z',
      lastReviewedAt: '2026-12-07T00:00:00.000Z',
      reviewCount: 3,
      updatedAt: '2026-12-07T00:00:00.000Z',
    });
    const newestLearning = state({
      id: 'newest-learning',
      mastery: 'learning',
      review: true,
      dueAt: '2026-12-07T08:00:00.000Z',
      lastReviewedAt: '2026-12-07T08:00:00.000Z',
      reviewCount: 4,
      updatedAt: '2026-12-07T08:00:00.000Z',
    });

    expect(normalizeStudyStates([oldMastered, newestLearning])).toEqual([
      expect.objectContaining({
        id: 'old-mastered',
        mastery: 'learning',
        dueAt: '2026-12-07T08:00:00.000Z',
        lastReviewedAt: '2026-12-07T08:00:00.000Z',
        reviewCount: 4,
      }),
    ]);
  });
});
