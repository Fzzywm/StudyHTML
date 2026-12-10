import type {
  LegacyMigration,
  LegacyState,
  ReaderSettings,
  ReadingProgress,
  Stroke,
  StudyState,
} from './types';

const NOTE_WIDTH = 980;
const NOTE_HEIGHT = 1400;

function finiteOr(value: unknown, fallback: number): number {
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function validColor(value: unknown, fallback: string): string {
  return typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value) ? value : fallback;
}

export function migrateLegacyState(
  state: LegacyState | null,
  documentId: string,
  revisionId: string,
  knownKpIds: ReadonlySet<string>,
  now = new Date().toISOString(),
): LegacyMigration {
  const empty: LegacyMigration = {
    state: null,
    strokes: [],
    studyStates: [],
    progress: null,
    settings: {},
    unmatchedStrokeIds: [],
  };
  if (!state || state.version !== 1) return empty;

  const strokes: Stroke[] = [];
  const unmatchedStrokeIds: string[] = [];
  for (const [index, legacy] of (state.strokes || []).entries()) {
    if (!legacy || typeof legacy !== 'object') continue;
    const target = legacy.target === 'note' ? 'note' : 'body';
    const kpId = typeof legacy.kpId === 'string' ? legacy.kpId : '';
    const unmatched = !kpId || !knownKpIds.has(kpId);
    const points = (legacy.points || [])
      .filter((point) => point && Number.isFinite(Number(point.x)) && Number.isFinite(Number(point.y)))
      .map((point) => {
        const x = clamp(Number(point.x), 0, 1);
        const y = clamp(Number(point.y), 0, 1);
        if (target === 'note') {
          return {
            x: x * NOTE_WIDTH,
            y: y * NOTE_HEIGHT,
            pressure: clamp(finiteOr(point.pressure, 0.5), 0, 1),
          };
        }
        return {
          x,
          y,
          pressure: clamp(finiteOr(point.pressure, 0.5), 0, 1),
          anchor: typeof point.anchor === 'string' ? point.anchor : '',
        };
      });
    if (!points.length) continue;
    const legacyId = typeof legacy.id === 'string' && legacy.id
      ? legacy.id
      : `legacy-stroke-${index}-${documentId}`;
    const id = `${documentId}:legacy:${legacyId}`;
    strokes.push({
      id,
      documentId,
      revisionId,
      surface: target,
      tool: legacy.tool === 'highlighter' ? 'highlighter' : 'pen',
      color: validColor(legacy.color, '#b03a2e'),
      size: clamp(finiteOr(legacy.size, 3), 1, 24),
      opacity: clamp(finiteOr(legacy.opacity, legacy.tool === 'highlighter' ? 0.35 : 1), 0.05, 1),
      coordinateSpace: target === 'note' ? 'note-fixed-canvas-v1' : 'legacy-anchor-normalized-v1',
      logicalWidth: target === 'note' ? NOTE_WIDTH : undefined,
      logicalHeight: target === 'note' ? NOTE_HEIGHT : undefined,
      notePageId: target === 'note'
        ? kpId && knownKpIds.has(kpId)
          ? `${documentId}:note:${kpId}`
          : `${documentId}:main`
        : undefined,
      legacyKpId: kpId || undefined,
      unmatched,
      points,
      createdAt: now,
      updatedAt: now,
    });
    if (unmatched) unmatchedStrokeIds.push(id);
  }

  const studyStates: StudyState[] = [];
  for (const [kpId, item] of Object.entries(state.learning || {})) {
    if (!item || typeof item !== 'object') continue;
    const mastery = ['unknown', 'learning', 'mastered'].includes(String(item.mastery))
      ? (item.mastery as StudyState['mastery'])
      : 'unknown';
    studyStates.push({
      id: `${documentId}:legacy:${kpId}`,
      documentId,
      revisionId,
      anchorId: `legacy:${kpId}`,
      mastery,
      favorite: item.favorite === true,
      review: item.review === true,
      updatedAt: now,
    });
  }

  let progress: ReadingProgress | null = null;
  if (state.progress && typeof state.progress === 'object') {
    progress = {
      id: documentId,
      documentId,
      revisionId,
      anchorId: state.progress.kpId ? `legacy:${state.progress.kpId}` : null,
      scrollY: Math.max(0, finiteOr(state.progress.scrollY, 0)),
      ratio: clamp(finiteOr(state.progress.ratio, 0), 0, 1),
      offset: Math.max(0, finiteOr(state.progress.offset, 0)),
      updatedAt: now,
    };
  }

  const settings: Partial<ReaderSettings> = {};
  if (state.settings && typeof state.settings === 'object') {
    if (state.settings.mode === 'read' || state.settings.mode === 'write') settings.mode = state.settings.mode;
    if (state.settings.tool === 'pen' || state.settings.tool === 'highlighter' || state.settings.tool === 'eraser') {
      settings.tool = state.settings.tool;
    }
    if (state.settings.color) settings.color = validColor(state.settings.color, '#b03a2e');
    if (state.settings.size !== undefined) settings.size = clamp(finiteOr(state.settings.size, 3), 1, 24);
    if (state.settings.eraserSize !== undefined) {
      settings.eraserSize = clamp(finiteOr(state.settings.eraserSize, 32), 8, 80);
    }
    if (typeof state.settings.touchDraw === 'boolean') settings.touchDraw = state.settings.touchDraw;
    if (state.settings.notesWidth !== undefined) {
      settings.notesWidth = clamp(finiteOr(state.settings.notesWidth, 320), 240, 520);
    }
    if (typeof state.settings.showToc === 'boolean') settings.showToc = state.settings.showToc;
    if (typeof state.settings.showNotes === 'boolean') settings.showNotes = state.settings.showNotes;
  }

  return { state, strokes, studyStates, progress, settings, unmatchedStrokeIds };
}
