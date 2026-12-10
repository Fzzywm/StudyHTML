import { describe, expect, it } from 'vitest';
import { parseLegacyJson, validateLegacyJsonForDocument } from './json-import';
import type { LegacyState, StudyDocument } from './types';

const document: StudyDocument = {
  id: 'doc',
  currentRevisionId: 'rev',
  title: 'Legacy',
  fileName: 'legacy.html',
  size: 100,
  hash: 'hash',
  importedAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
  adapter: 'legacy',
  annotationMode: 'anchored',
  course: '未分类',
  compatibilityNotes: [],
  trust: 'static',
  externalResources: [],
  stats: { headings: 1, demos: 0, canvases: 0, svgs: 0, scripts: 0 },
};

function validState(): LegacyState {
  return {
    version: 1,
    activeKpId: 'k1',
    progress: { kpId: 'k1', scrollY: 120, ratio: 0.2, offset: 0 },
    learning: { k1: { mastery: 'learning', favorite: true, review: true } },
    strokes: [
      {
        id: 'old-stroke',
        kpId: 'k1',
        target: 'body',
        tool: 'pen',
        color: '#112233',
        size: 3,
        opacity: 1,
        points: [{ x: 0.2, y: 0.3, pressure: 0.5, anchor: 'a0' }],
      },
    ],
  };
}

describe('legacy JSON validation', () => {
  it('parses a valid v1 state and validates it against the selected legacy document', () => {
    const state = parseLegacyJson(JSON.stringify(validState()));
    expect(validateLegacyJsonForDocument(state, document, new Set(['k1']))).toEqual({
      valid: true,
      identityKpIds: ['k1'],
    });
  });

  it('rejects unknown knowledge points instead of allowing cross-document writes', () => {
    const state = validState();
    state.strokes![0].kpId = 'k2';
    expect(validateLegacyJsonForDocument(state, document, new Set(['k1']))).toMatchObject({
      valid: false,
      error: expect.stringContaining('k2'),
    });
  });

  it('rejects states with no identity-bearing knowledge point', () => {
    expect(validateLegacyJsonForDocument({ version: 1, strokes: [] }, document, new Set(['k1']))).toMatchObject({
      valid: false,
      error: expect.stringContaining('身份'),
    });
  });

  it('rejects non-legacy selected documents and malformed stroke payloads', () => {
    expect(validateLegacyJsonForDocument(validState(), { ...document, adapter: 'generic' }, new Set(['k1']))).toMatchObject({
      valid: false,
      error: expect.stringContaining('legacy'),
    });
    const malformed = validState();
    malformed.strokes![0].points = [{ x: Number.NaN, y: 0.3, pressure: 0.5, anchor: 'a0' }];
    expect(() => parseLegacyJson(JSON.stringify(malformed))).toThrow();
  });
});
