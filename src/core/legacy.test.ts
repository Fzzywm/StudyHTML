import { describe, expect, it } from 'vitest';
import { migrateLegacyState } from './legacy';
import type { LegacyState } from './types';

describe('legacy migration', () => {
  it('migrates strokes, learning, progress, and settings', () => {
    const state: LegacyState = {
      version: 1,
      activeKpId: 'k1',
      progress: { kpId: 'k1', scrollY: 120, ratio: 0.2, offset: 30 },
      settings: { mode: 'write', tool: 'highlighter', color: '#112233', size: 5, touchDraw: true },
      learning: { k1: { mastery: 'mastered', favorite: true, review: false } },
      strokes: [
        {
          id: 's1',
          kpId: 'k1',
          target: 'body',
          tool: 'pen',
          color: '#b03a2e',
          size: 3,
          opacity: 1,
          points: [{ x: 0.2, y: 0.3, pressure: 0.7, anchor: 'a1' }],
        },
      ],
    };

    const result = migrateLegacyState(state, 'doc', 'rev', new Set(['k1']));
    expect(result.strokes[0]).toMatchObject({
      id: 'doc:legacy:s1',
      documentId: 'doc',
      revisionId: 'rev',
      surface: 'body',
      coordinateSpace: 'legacy-anchor-normalized-v1',
      legacyKpId: 'k1',
      unmatched: false,
    });
    expect(result.studyStates[0]).toMatchObject({
      anchorId: 'legacy:k1',
      mastery: 'mastered',
      favorite: true,
    });
    expect(result.progress).toMatchObject({ scrollY: 120, ratio: 0.2, offset: 30 });
    expect(result.settings).toMatchObject({ mode: 'write', tool: 'highlighter', size: 5 });
  });

  it('preserves strokes whose legacy anchor is missing', () => {
    const state: LegacyState = {
      version: 1,
      strokes: [
        {
          id: 'orphan',
          kpId: 'removed-card',
          target: 'body',
          tool: 'pen',
          points: [{ x: 0.5, y: 0.5, pressure: 0.5 }],
        },
      ],
    };
    const result = migrateLegacyState(state, 'doc', 'rev', new Set(['k1']));
    expect(result.strokes).toHaveLength(1);
    expect(result.strokes[0].unmatched).toBe(true);
    expect(result.unmatchedStrokeIds).toEqual(['doc:legacy:orphan']);
  });

  it('converts normalized note strokes to the fixed logical note canvas', () => {
    const state: LegacyState = {
      version: 1,
      strokes: [
        {
          id: 'note',
          kpId: 'k1',
          target: 'note',
          tool: 'pen',
          points: [{ x: 0.25, y: 0.5, pressure: 0.5 }],
        },
      ],
    };
    const result = migrateLegacyState(state, 'doc', 'rev', new Set(['k1']));
    expect(result.strokes[0]).toMatchObject({
      id: 'doc:legacy:note',
      surface: 'note',
      coordinateSpace: 'note-fixed-canvas-v1',
      logicalWidth: 980,
      logicalHeight: 1400,
      notePageId: 'doc:note:k1',
    });
    expect(result.strokes[0].points[0]).toMatchObject({ x: 245, y: 700 });
  });

  it('scopes identical legacy stroke ids to their target document', () => {
    const state: LegacyState = {
      version: 1,
      strokes: [{
        id: 'shared',
        kpId: 'k1',
        target: 'body',
        tool: 'pen',
        points: [{ x: 0.5, y: 0.5, pressure: 0.5, anchor: 'a0' }],
      }],
    };

    expect(migrateLegacyState(state, 'doc-a', 'rev-a', new Set(['k1'])).strokes[0].id)
      .toBe('doc-a:legacy:shared');
    expect(migrateLegacyState(state, 'doc-b', 'rev-b', new Set(['k1'])).strokes[0].id)
      .toBe('doc-b:legacy:shared');
  });
});
