import type { StudyState } from './types';

export type ReviewOutcome = 'again' | 'mastered';

export interface ReviewStatePatch {
  mastery: StudyState['mastery'];
  review: boolean;
  dueAt: string;
  lastReviewedAt: string;
  reviewCount: number;
}

export function studyStateSemanticKey(
  state: Pick<StudyState, 'documentId' | 'revisionId' | 'anchorId'>,
): string {
  const anchorId = state.anchorId.startsWith('legacy:')
    ? state.anchorId.slice('legacy:'.length)
    : state.anchorId;
  return JSON.stringify([state.documentId, state.revisionId, anchorId]);
}

function latestDate(values: Array<string | undefined>): string | undefined {
  return values
    .filter((value): value is string => Boolean(value))
    .sort((left, right) => Date.parse(right) - Date.parse(left))[0];
}

function earliestDate(values: Array<string | undefined>): string | undefined {
  return values
    .filter((value): value is string => Boolean(value))
    .sort((left, right) => Date.parse(left) - Date.parse(right))[0];
}

export function normalizeStudyStates(states: StudyState[]): StudyState[] {
  const groups = new Map<string, StudyState[]>();
  for (const state of states) {
    const key = studyStateSemanticKey(state);
    const group = groups.get(key);
    if (group) group.push(state);
    else groups.set(key, [state]);
  }
  return [...groups.values()].map((group) => {
    if (group.length === 1) return group[0];
    const timestamp = (state: StudyState) => Date.parse(state.updatedAt) || 0;
    const latestTimestamp = Math.max(...group.map(timestamp));
    const latestGroup = group.filter((state) => timestamp(state) === latestTimestamp);
    const latestOverride = (flag: 'favoriteOverride' | 'reviewOverride') => [...group]
      .filter((state) => state[flag] === true)
      .sort((left, right) => timestamp(right) - timestamp(left))[0];
    const favoriteOverride = latestOverride('favoriteOverride');
    const reviewOverride = latestOverride('reviewOverride');
    const mastery = latestGroup.some((state) => state.mastery === 'mastered')
      ? 'mastered'
      : latestGroup.some((state) => state.mastery === 'learning')
        ? 'learning'
        : 'unknown';
    return {
      ...group[0],
      mastery,
      favorite: favoriteOverride ? favoriteOverride.favorite : latestGroup.some((state) => state.favorite),
      review: reviewOverride ? reviewOverride.review : latestGroup.some((state) => state.review),
      favoriteOverride: favoriteOverride?.favoriteOverride,
      reviewOverride: reviewOverride?.reviewOverride,
      dueAt: earliestDate(group.map((state) => state.dueAt)),
      lastReviewedAt: latestDate(group.map((state) => state.lastReviewedAt)),
      reviewCount: Math.max(0, ...group.map((state) => state.reviewCount || 0)),
      updatedAt: latestDate(group.map((state) => state.updatedAt)) || group[0].updatedAt,
    };
  });
}

const intervalsInDays = [1, 3, 7, 14, 30, 60];

export function isReviewDue(state: StudyState | undefined, now = Date.now()): boolean {
  if (!state?.review) return false;
  if (state.mastery === 'learning') return true;
  if (!state.dueAt) return true;
  const due = Date.parse(state.dueAt);
  return Number.isFinite(due) && due <= now;
}

export function scheduleReview(
  state: StudyState | undefined,
  outcome: ReviewOutcome,
  now = new Date().toISOString(),
): ReviewStatePatch {
  const reviewCount = (state?.reviewCount || 0) + 1;
  if (outcome === 'again') {
    return {
      mastery: 'learning',
      review: true,
      dueAt: now,
      lastReviewedAt: now,
      reviewCount,
    };
  }
  const interval = intervalsInDays[Math.min(reviewCount - 1, intervalsInDays.length - 1)];
  const dueAt = new Date(Date.parse(now) + interval * 24 * 60 * 60 * 1000).toISOString();
  return {
    mastery: 'mastered',
    review: true,
    dueAt,
    lastReviewedAt: now,
    reviewCount,
  };
}
