import { analyzeDocument } from '../core/document';
import { migrateLegacyState } from '../core/legacy';
import { parseLegacyJson, validateLegacyJsonForDocument } from '../core/json-import';
import { isReviewDue, normalizeStudyStates, studyStateSemanticKey } from '../core/review';
import { sha256Hex } from '../core/sha256';
import { hasValidRoutedBodyAnchor } from '../core/routed-validation';
import type {
  AnchorRecord,
  AnnotationSurface,
  DocumentRevisionSummary,
  DocumentRevision,
  LegacyMigration,
  LibraryDocument,
  NotePage,
  OutlineItem,
  ReadingProgress,
  ReviewAnchor,
  ReviewSnapshot,
  RevisionRuntimeMetadata,
  SettingRecord,
  StudyDocument,
  StudyState,
  Stroke,
} from '../core/types';
import { db } from './db';

export * from './db';
export {
  createBackup,
  inspectBackup,
  restoreBackup,
  type BackupConflictStrategy,
  type BackupInspection,
  type RestoreBackupSummary,
} from './backup';

function createId(prefix: string): string {
  const value = typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  return `${prefix}-${value}`;
}

const ROUTE_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;

function isValidRouteId(value: unknown): value is string {
  return typeof value === 'string' && ROUTE_ID_PATTERN.test(value);
}

export async function hashHtml(html: string): Promise<string> {
  const bytes = new TextEncoder().encode(html);
  const subtle = globalThis.crypto?.subtle;
  if (subtle && typeof subtle.digest === 'function') {
    const digest = await subtle.digest('SHA-256', bytes);
    return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
  }
  return sha256Hex(bytes);
}

export interface ImportDocumentInput {
  html: string;
  fileName: string;
  trust: 'static' | 'interactive';
}

export interface ImportedDocument {
  document: StudyDocument;
  revision: DocumentRevision;
  migration: LegacyMigration;
}

function buildNotePages(
  documentId: string,
  revisionId: string,
  outline: OutlineItem[],
  now: string,
  revisionScopedIds = false,
): NotePage[] {
  const prefix = revisionScopedIds ? `${documentId}:${revisionId}` : documentId;
  return [
    {
      id: `${prefix}:main`,
      documentId,
      revisionId,
      anchorId: null,
      title: '通用笔记',
      logicalWidth: 980,
      logicalHeight: 1400,
      createdAt: now,
      updatedAt: now,
    },
    ...outline.map((item) => ({
      id: `${prefix}:note:${item.id}`,
      documentId,
      revisionId,
      anchorId: item.id,
      title: item.text || '未命名章节',
      logicalWidth: 980,
      logicalHeight: 1400,
      createdAt: now,
      updatedAt: now,
    })),
  ];
}

function buildAnchors(
  documentId: string,
  revisionId: string,
  outline: OutlineItem[],
  revisionScopedIds = false,
): AnchorRecord[] {
  const prefix = revisionScopedIds ? `${documentId}:${revisionId}:anchor` : documentId;
  return outline.map((item) => ({
    id: `${prefix}:${item.id}`,
    documentId,
    revisionId,
    key: item.id,
    label: item.text,
    selector: `[id="${item.id.replace(/"/g, '\\"')}"]`,
  }));
}

function buildRevisionMetadata(
  analysis: ReturnType<typeof analyzeDocument>,
  trust: StudyDocument['trust'],
): RevisionRuntimeMetadata {
  return {
    adapter: analysis.adapter,
    annotationMode: analysis.adapterPlan.annotationMode,
    compatibilityNotes: analysis.adapterPlan.compatibilityNotes,
    trust,
    externalResources: analysis.externalResources,
    stats: analysis.stats,
  };
}

export async function importDocument(input: ImportDocumentInput): Promise<ImportedDocument> {
  const analysis = analyzeDocument(input.html);
  const hash = await hashHtml(input.html);
  const now = new Date().toISOString();
  const documentId = createId('doc');
  const revisionId = createId('rev');
  const migration = migrateLegacyState(
    analysis.legacyState,
    documentId,
    revisionId,
    new Set(analysis.legacyKpIds),
    now,
  );
  const document: StudyDocument = {
    id: documentId,
    currentRevisionId: revisionId,
    title: analysis.title,
    fileName: input.fileName,
    size: new TextEncoder().encode(input.html).length,
    hash,
    importedAt: now,
    updatedAt: now,
    adapter: analysis.adapter,
    annotationMode: analysis.adapterPlan.annotationMode,
    course: '未分类',
    compatibilityNotes: analysis.adapterPlan.compatibilityNotes,
    trust: input.trust,
    externalResources: analysis.externalResources,
    stats: analysis.stats,
  };
  const revision: DocumentRevision = {
    id: revisionId,
    documentId,
    hash,
    html: input.html,
    createdAt: now,
    sourceFileName: input.fileName,
    size: new TextEncoder().encode(input.html).length,
    metadata: buildRevisionMetadata(analysis, input.trust),
    notePageScopedIds: false,
  };
  const anchors = buildAnchors(documentId, revisionId, analysis.outline);

  await db.transaction(
    'rw',
    [db.documents, db.revisions, db.anchors, db.strokes, db.notePages, db.studyStates, db.readingProgress],
    async () => {
      await db.revisions.add(revision);
      await db.documents.add(document);
      if (anchors.length) await db.anchors.bulkAdd(anchors);
      await db.notePages.bulkAdd(buildNotePages(documentId, revisionId, analysis.outline, now));
      if (migration.strokes.length) await db.strokes.bulkAdd(migration.strokes);
      if (migration.studyStates.length) await db.studyStates.bulkAdd(migration.studyStates);
      if (migration.progress) await db.readingProgress.add(migration.progress);
    },
  );

  return { document, revision, migration };
}

export async function listDocuments(): Promise<StudyDocument[]> {
  return db.documents.orderBy('updatedAt').reverse().toArray();
}

export async function listLibraryDocuments(): Promise<LibraryDocument[]> {
  const [documents, studyStates, progress, anchors] = await Promise.all([
    db.documents.toArray(),
    db.studyStates.toArray(),
    db.readingProgress.toArray(),
    db.anchors.toArray(),
  ]);
  const normalizedStudyStates = normalizeStudyStates(studyStates);
  const progressByRevision = new Map(
    progress.map((item) => [`${item.documentId}:${item.revisionId}`, item]),
  );
  const anchorCountByRevision = new Map<string, number>();
  for (const anchor of anchors) {
    if (anchor.key === 'document') continue;
    const key = `${anchor.documentId}:${anchor.revisionId}`;
    anchorCountByRevision.set(key, (anchorCountByRevision.get(key) || 0) + 1);
  }
  return documents
    .map((document) => {
      const revisionKey = `${document.id}:${document.currentRevisionId}`;
      const states = normalizedStudyStates.filter(
        (item) => `${item.documentId}:${item.revisionId}` === revisionKey,
      );
      const documentState = states.find((item) => item.anchorId === 'document');
      const knowledgeStates = states.filter((item) => item.anchorId !== 'document');
      return {
        ...document,
        favorite: documentState?.favoriteOverride
          ? documentState.favorite
          : states.some((item) => item.favorite),
        review: documentState?.reviewOverride
          ? documentState.review
          : states.some((item) => item.review),
        lastReadAt: progressByRevision.get(revisionKey)?.updatedAt,
        dueReviewCount: knowledgeStates.filter((item) => isReviewDue(item)).length,
        masteredCount: knowledgeStates.filter((item) => item.mastery === 'mastered').length,
        learningCount: knowledgeStates.filter((item) => item.mastery === 'learning').length,
        totalKnowledgePoints: anchorCountByRevision.get(revisionKey) || 0,
      };
    })
    .sort((left, right) => {
      const leftTime = Date.parse(left.lastReadAt || left.updatedAt);
      const rightTime = Date.parse(right.lastReadAt || right.updatedAt);
      return rightTime - leftTime;
    });
}

export async function setDocumentStudyFlag(
  documentId: string,
  flag: 'favorite' | 'review',
  enabled: boolean,
): Promise<void> {
  const document = await db.documents.get(documentId);
  if (!document) throw new Error('找不到要更新的资料。');
  await updateStudyState(documentId, document.currentRevisionId, 'document', {
    [flag]: enabled,
    ...(flag === 'favorite' ? { favoriteOverride: true } : { reviewOverride: true }),
  });
}

export interface UpdateStudyStateInput {
  mastery?: StudyState['mastery'];
  favorite?: boolean;
  review?: boolean;
  favoriteOverride?: boolean;
  reviewOverride?: boolean;
  dueAt?: string | null;
  lastReviewedAt?: string | null;
  reviewCount?: number;
}

export async function listStudyStates(
  documentId: string,
  revisionId: string,
): Promise<StudyState[]> {
  const states = await db.studyStates.where('[documentId+revisionId]').equals([documentId, revisionId]).toArray();
  return normalizeStudyStates(states);
}

export async function updateStudyState(
  documentId: string,
  revisionId: string,
  anchorId: string,
  input: UpdateStudyStateInput,
): Promise<StudyState> {
  if (!anchorId) throw new Error('知识点身份不能为空。');
  return db.transaction(
    'rw',
    [db.documents, db.revisions, db.anchors, db.studyStates],
    async () => {
      await requireCurrentRevision(documentId, revisionId);
      if (anchorId !== 'document') {
        const anchors = await db.anchors
          .where('[documentId+revisionId]')
          .equals([documentId, revisionId])
          .toArray();
        const matched = anchors.some((anchor) =>
          anchor.key === anchorId || `legacy:${anchor.key}` === anchorId,
        );
        if (!matched) throw new Error('找不到当前版本的知识点。');
      }
      const targetKey = studyStateSemanticKey({ documentId, revisionId, anchorId });
      const existingStates = await db.studyStates
        .where('[documentId+revisionId]')
        .equals([documentId, revisionId])
        .toArray();
      const matches = existingStates.filter((state) => studyStateSemanticKey(state) === targetKey);
      const normalizedMatches = normalizeStudyStates(matches);
      if (matches.length > 1) {
        const canonical = normalizedMatches[0];
        await db.studyStates.bulkPut(normalizedMatches);
        await db.studyStates.bulkDelete(
          matches.filter((state) => state.id !== canonical.id).map((state) => state.id),
        );
      }
      const matchingExisting = normalizedMatches[0];
      const now = new Date().toISOString();
      const state: StudyState = {
        id: matchingExisting?.id || `${documentId}:${revisionId}:study:${anchorId}`,
        documentId,
        revisionId,
        anchorId: matchingExisting?.anchorId || anchorId,
        mastery: input.mastery ?? matchingExisting?.mastery ?? 'unknown',
        favorite: input.favorite ?? matchingExisting?.favorite ?? false,
        review: input.review ?? matchingExisting?.review ?? false,
        favoriteOverride: input.favoriteOverride ?? matchingExisting?.favoriteOverride,
        reviewOverride: input.reviewOverride ?? matchingExisting?.reviewOverride,
        dueAt: input.dueAt === null ? undefined : input.dueAt ?? matchingExisting?.dueAt,
        lastReviewedAt: input.lastReviewedAt === null
          ? undefined
          : input.lastReviewedAt ?? matchingExisting?.lastReviewedAt,
        reviewCount: input.reviewCount ?? matchingExisting?.reviewCount,
        updatedAt: now,
      };
      await db.studyStates.put(state);
      return state;
    },
  );
}

export async function loadReviewSnapshot(
  documentId: string,
  revisionId?: string,
): Promise<ReviewSnapshot> {
  const document = await db.documents.get(documentId);
  if (!document) throw new Error('找不到要复习的资料。');
  const activeRevisionId = revisionId || document.currentRevisionId;
  await requireCurrentRevision(documentId, activeRevisionId);
  const [anchors, states] = await Promise.all([
    db.anchors.where('[documentId+revisionId]').equals([documentId, activeRevisionId]).toArray(),
    listStudyStates(documentId, activeRevisionId),
  ]);
  const reviewAnchors: ReviewAnchor[] = anchors
    .filter((anchor) => anchor.key !== 'document')
    .map((anchor) => ({ id: anchor.key, label: anchor.label || anchor.key }));
  return { document, anchors: reviewAnchors, states };
}

export interface UpdateDocumentMetadataInput {
  title?: string;
  course?: string;
}

export async function updateDocumentMetadata(
  documentId: string,
  input: UpdateDocumentMetadataInput,
): Promise<void> {
  const title = input.title?.trim();
  const course = input.course?.trim();
  if (title !== undefined && !title) throw new Error('资料标题不能为空。');
  if (course !== undefined && !course) throw new Error('课程分类不能为空。');
  const patch: Partial<StudyDocument> = { updatedAt: new Date().toISOString() };
  if (title !== undefined) patch.title = title;
  if (course !== undefined) patch.course = course;
  await db.documents.update(documentId, patch);
}

export async function deleteDocument(documentId: string): Promise<void> {
  await db.transaction(
    'rw',
    [
      db.documents,
      db.revisions,
      db.anchors,
      db.strokes,
      db.notePages,
      db.textNotes,
      db.studyStates,
      db.readingProgress,
      db.settings,
    ],
    async () => {
      await db.documents.delete(documentId);
      await db.revisions.where('documentId').equals(documentId).delete();
      await db.anchors.where('documentId').equals(documentId).delete();
      await db.strokes.where('documentId').equals(documentId).delete();
      await db.notePages.where('documentId').equals(documentId).delete();
      await db.textNotes.where('documentId').equals(documentId).delete();
      await db.studyStates.where('documentId').equals(documentId).delete();
      await db.readingProgress.where('documentId').equals(documentId).delete();
      const settings = await db.settings.toArray();
      const keys = settings.flatMap((record) => {
        if (record.key === `note-page:${documentId}` || record.key.startsWith(`note-page:${documentId}:`)) {
          return [record.key];
        }
        if (record.key.startsWith(`legacy-json:${documentId}:`)) return [record.key];
        return [];
      });
      if (keys.length) await db.settings.bulkDelete(keys);
    },
  );
}

export interface LegacyJsonImportResult {
  strokeCount: number;
  studyStateCount: number;
  progressImported: boolean;
  unmatchedStrokeIds: string[];
}

export async function importLegacyJson(documentId: string, text: string): Promise<LegacyJsonImportResult> {
  const state = parseLegacyJson(text);
  const document = await db.documents.get(documentId);
  if (!document) throw new Error('找不到所选资料。');
  const revision = await db.revisions.get(document.currentRevisionId);
  if (!revision) throw new Error('找不到所选资料的原始版本。');
  const analysis = analyzeDocument(revision.html);
  const validation = validateLegacyJsonForDocument(state, document, new Set(analysis.legacyKpIds));
  if (!validation.valid) throw new Error(validation.error);

  const jsonHash = await hashHtml(text);
  const prefix = `json-${jsonHash}:${documentId}`;
  const markerKey = `legacy-json:${documentId}:${jsonHash}`;
  const migration = migrateLegacyState(
    state,
    documentId,
    revision.id,
    new Set(analysis.legacyKpIds),
  );
  const strokes = migration.strokes.map((stroke) => ({
    ...stroke,
    id: `${prefix}:${stroke.id}`,
  }));
  const studyStates = migration.studyStates.map((item) => ({
    ...item,
    id: `${prefix}:${item.id}`,
  }));
  return db.transaction(
    'rw',
    [db.documents, db.revisions, db.strokes, db.studyStates, db.readingProgress, db.notePages, db.settings],
    async () => {
      await requireCurrentRevision(documentId, revision.id);
      if (await db.settings.get(markerKey)) {
        throw new Error('这份 JSON 笔记已导入到所选文档。');
      }
      const existing = (
        await Promise.all([
          ...strokes.map((stroke) => db.strokes.get(stroke.id)),
          ...studyStates.map((item) => db.studyStates.get(item.id)),
        ])
      ).filter(Boolean);
      if (existing.length) throw new Error('这份 JSON 笔记已导入到所选文档。');

      const existingStates = await db.studyStates
        .where('[documentId+revisionId]')
        .equals([documentId, revision.id])
        .toArray();
      const normalizedExisting = normalizeStudyStates(existingStates);
      if (normalizedExisting.length !== existingStates.length) {
        const normalizedIds = new Set(normalizedExisting.map((item) => item.id));
        await db.studyStates.bulkPut(normalizedExisting);
        await db.studyStates.bulkDelete(
          existingStates.filter((item) => !normalizedIds.has(item.id)).map((item) => item.id),
        );
      }
      const statesByKey = new Map(
        normalizedExisting.map((item) => [studyStateSemanticKey(item), item]),
      );
      const mergedStudyStates = studyStates.map((item) => {
        const key = studyStateSemanticKey(item);
        const current = statesByKey.get(key);
        const merged = current
          ? {
              ...current,
              ...item,
              id: current.id,
              anchorId: current.anchorId,
              updatedAt: new Date().toISOString(),
            }
          : item;
        statesByKey.set(key, merged);
        return merged;
      });

      await syncNotePages(documentId, revision.id, analysis.outline);
      const previousProgress = await loadProgress(documentId, revision.id);
      const progressImported = !previousProgress && Boolean(migration.progress);
      if (progressImported && migration.progress) {
        const progress = await db.readingProgress.get(migration.progress.id)
          ? { ...migration.progress, id: `${documentId}:${revision.id}` }
          : migration.progress;
        await db.readingProgress.add(progress);
      }
      if (strokes.length) await db.strokes.bulkAdd(strokes);
      if (mergedStudyStates.length) await db.studyStates.bulkPut(mergedStudyStates);
      await db.settings.add({
        key: markerKey,
        value: {
          importedAt: new Date().toISOString(),
          strokeCount: strokes.length,
          studyStateCount: studyStates.length,
        },
      });
      return {
        strokeCount: strokes.length,
        studyStateCount: studyStates.length,
        progressImported,
        unmatchedStrokeIds: strokes.filter((stroke) => stroke.unmatched).map((stroke) => stroke.id),
      };
    },
  );
}

export async function loadDocument(documentId: string): Promise<StudyDocument | undefined> {
  return db.documents.get(documentId);
}

export async function loadRevision(revisionId: string): Promise<DocumentRevision | undefined> {
  return db.revisions.get(revisionId);
}

export async function listDocumentRevisions(
  documentId: string,
): Promise<DocumentRevisionSummary[]> {
  const [revisions, strokes, notePages, studyStates, progress] = await Promise.all([
    db.revisions.where('documentId').equals(documentId).toArray(),
    db.strokes.where('documentId').equals(documentId).toArray(),
    db.notePages.where('documentId').equals(documentId).toArray(),
    db.studyStates.where('documentId').equals(documentId).toArray(),
    db.readingProgress.where('documentId').equals(documentId).toArray(),
  ]);
  const normalizedStudyStates = normalizeStudyStates(studyStates);
  return revisions
    .map((revision) => ({
      id: revision.id,
      documentId: revision.documentId,
      hash: revision.hash,
      createdAt: revision.createdAt,
      sourceFileName: revision.sourceFileName,
      size: revision.size,
      strokeCount: strokes.filter((item) => item.revisionId === revision.id).length,
      notePageCount: notePages.filter((item) => item.revisionId === revision.id).length,
      studyStateCount: normalizedStudyStates.filter((item) => item.revisionId === revision.id).length,
      hasProgress: progress.some((item) => item.revisionId === revision.id),
    }))
    .sort((left, right) => Date.parse(right.createdAt) - Date.parse(left.createdAt));
}

export async function importDocumentRevision(
  documentId: string,
  input: ImportDocumentInput,
): Promise<ImportedDocument> {
  const analysis = analyzeDocument(input.html);
  const hash = await hashHtml(input.html);
  const now = new Date().toISOString();
  const revisionId = createId('rev');
  const size = new TextEncoder().encode(input.html).length;
  const migrated = migrateLegacyState(
    analysis.legacyState,
    documentId,
    revisionId,
    new Set(analysis.legacyKpIds),
    now,
  );
  const migration: LegacyMigration = {
    ...migrated,
    strokes: migrated.strokes.map((stroke) => ({
      ...stroke,
      id: `${documentId}:${revisionId}:migrated:${stroke.id}`,
      notePageId: stroke.notePageId === `${documentId}:main`
        ? `${documentId}:${revisionId}:main`
        : stroke.notePageId?.startsWith(`${documentId}:note:`)
          ? `${documentId}:${revisionId}:${stroke.notePageId.slice(documentId.length + 1)}`
          : stroke.notePageId,
    })),
    studyStates: migrated.studyStates.map((state) => ({
      ...state,
      id: `${documentId}:${revisionId}:migrated:${state.id}`,
    })),
    progress: migrated.progress
      ? { ...migrated.progress, id: `${documentId}:${revisionId}` }
      : null,
  };
  const revision: DocumentRevision = {
    id: revisionId,
    documentId,
    hash,
    html: input.html,
    createdAt: now,
    sourceFileName: input.fileName,
    size,
    metadata: buildRevisionMetadata(analysis, input.trust),
    notePageScopedIds: true,
  };
  const anchors = buildAnchors(documentId, revisionId, analysis.outline, true);
  const notePages = buildNotePages(documentId, revisionId, analysis.outline, now, true);

  const document = await db.transaction(
    'rw',
    [
      db.documents,
      db.revisions,
      db.anchors,
      db.strokes,
      db.notePages,
      db.studyStates,
      db.readingProgress,
    ],
    async () => {
      const current = await db.documents.get(documentId);
      if (!current) throw new Error('找不到要导入新版本的资料。');
      await db.revisions.add(revision);
      if (anchors.length) await db.anchors.bulkAdd(anchors);
      await db.notePages.bulkAdd(notePages);
      if (migration.strokes.length) await db.strokes.bulkAdd(migration.strokes);
      if (migration.studyStates.length) await db.studyStates.bulkAdd(migration.studyStates);
      if (migration.progress) await db.readingProgress.add(migration.progress);
      const updated: StudyDocument = {
        ...current,
        currentRevisionId: revisionId,
        fileName: input.fileName,
        size,
        hash,
        updatedAt: now,
        adapter: analysis.adapter,
        annotationMode: analysis.adapterPlan.annotationMode,
        compatibilityNotes: analysis.adapterPlan.compatibilityNotes,
        trust: input.trust,
        externalResources: analysis.externalResources,
        stats: analysis.stats,
      };
      await db.documents.put(updated);
      return updated;
    },
  );
  return { document, revision, migration };
}

export async function switchDocumentRevision(
  documentId: string,
  revisionId: string,
): Promise<void> {
  await db.transaction('rw', [db.documents, db.revisions], async () => {
    const document = await db.documents.get(documentId);
    if (!document) throw new Error('找不到要切换版本的资料。');
    const revision = await db.revisions.get(revisionId);
    if (!revision || revision.documentId !== documentId) {
      throw new Error('版本与资料不匹配。');
    }
    if (document.currentRevisionId === revisionId) return;
    const metadata = revision.metadata || buildRevisionMetadata(analyzeDocument(revision.html), 'static');
    if (!revision.metadata) await db.revisions.update(revisionId, { metadata });
    await db.documents.update(documentId, {
      currentRevisionId: revisionId,
      fileName: revision.sourceFileName || document.fileName,
      size: revision.size ?? new TextEncoder().encode(revision.html).length,
      hash: revision.hash,
      adapter: metadata.adapter,
      annotationMode: metadata.annotationMode,
      compatibilityNotes: metadata.compatibilityNotes,
      trust: metadata.trust,
      externalResources: metadata.externalResources,
      stats: metadata.stats,
      updatedAt: new Date().toISOString(),
    });
  });
}

export async function deleteDocumentRevision(
  documentId: string,
  revisionId: string,
): Promise<void> {
  await db.transaction(
    'rw',
    [
      db.documents,
      db.revisions,
      db.anchors,
      db.strokes,
      db.notePages,
      db.textNotes,
      db.studyStates,
      db.readingProgress,
      db.settings,
    ],
    async () => {
      const document = await db.documents.get(documentId);
      if (!document) throw new Error('找不到要删除版本的资料。');
      if (document.currentRevisionId === revisionId) {
        throw new Error('不能删除当前版本，请先切换到其他版本。');
      }
      const revision = await db.revisions.get(revisionId);
      if (!revision || revision.documentId !== documentId) {
        throw new Error('版本与资料不匹配。');
      }
      await db.revisions.delete(revisionId);
      await db.anchors.where('[documentId+revisionId]').equals([documentId, revisionId]).delete();
      await db.strokes.where('[documentId+revisionId]').equals([documentId, revisionId]).delete();
      await db.notePages.where('[documentId+revisionId]').equals([documentId, revisionId]).delete();
      await db.textNotes.where('[documentId+revisionId]').equals([documentId, revisionId]).delete();
      await db.studyStates.where('[documentId+revisionId]').equals([documentId, revisionId]).delete();
      await db.readingProgress.where('[documentId+revisionId]').equals([documentId, revisionId]).delete();
      const settings = await db.settings.toArray();
      const keys = settings.flatMap((record) => {
        if (record.key === `note-page:${documentId}:${revisionId}`) return [record.key];
        if (
          record.key === `note-page:${documentId}` &&
          typeof record.value === 'object' &&
          record.value !== null &&
          (record.value as { revisionId?: unknown }).revisionId === revisionId
        ) return [record.key];
        return [];
      });
      if (keys.length) await db.settings.bulkDelete(keys);
    },
  );
}

export async function loadStrokes(
  documentId: string,
  revisionId: string,
  surface?: Stroke['surface'],
): Promise<Stroke[]> {
  const collection = db.strokes.where('[documentId+revisionId]').equals([documentId, revisionId]);
  return (surface ? collection.filter((stroke) => stroke.surface === surface) : collection).toArray();
}

export async function loadNotePages(documentId: string, revisionId: string): Promise<NotePage[]> {
  return db.notePages.where('[documentId+revisionId]').equals([documentId, revisionId]).toArray();
}

export async function ensureNotePages(
  documentId: string,
  revisionId: string,
  outline: OutlineItem[],
): Promise<NotePage[]> {
  await db.transaction('rw', [db.documents, db.revisions, db.notePages], async () => {
    await requireCurrentRevision(documentId, revisionId);
    await syncNotePages(documentId, revisionId, outline);
  });
  return loadNotePages(documentId, revisionId);
}

async function syncNotePages(
  documentId: string,
  revisionId: string,
  outline: OutlineItem[],
): Promise<void> {
  const revision = await db.revisions.get(revisionId);
  if (!revision || revision.documentId !== documentId) {
    throw new Error('笔记页所属版本与文档不匹配。');
  }
  const existing = await loadNotePages(documentId, revisionId);
  const existingById = new Map(existing.map((page) => [page.id, page]));
  const now = new Date().toISOString();
  const revisionScopedIds = revision.notePageScopedIds === true;
  const desired = buildNotePages(documentId, revisionId, outline, now, revisionScopedIds);
  const missing = desired.filter((page) => !existingById.has(page.id));
  const updates = desired
    .filter((page) => {
      const current = existingById.get(page.id);
      return current && (current.anchorId !== page.anchorId || current.title !== page.title);
    })
    .map((page) => ({ ...existingById.get(page.id)!, ...page, createdAt: existingById.get(page.id)!.createdAt }));

  if (missing.length) await db.notePages.bulkAdd(missing);
  if (updates.length) await db.notePages.bulkPut(updates);
}

export async function saveStroke(stroke: Stroke): Promise<void> {
  await saveStrokes([stroke]);
}

async function requireCurrentRevision(
  documentId: string,
  revisionId: string,
): Promise<StudyDocument> {
  const document = await db.documents.get(documentId);
  if (!document) throw new Error('数据所属文档不存在。');
  if (document.currentRevisionId !== revisionId) {
    throw new Error('不能写入非当前版本的数据。');
  }
  const revisionIds = await db.revisions.where('documentId').equals(documentId).primaryKeys();
  if (!revisionIds.includes(revisionId)) {
    throw new Error('数据所属版本与文档不匹配。');
  }
  return document;
}

function validateStrokeShape(stroke: Stroke, routed: boolean): void {
  if (!stroke.id || !stroke.documentId || !stroke.revisionId) {
    throw new Error('笔划缺少文档或版本身份。');
  }
  if (stroke.routeId !== undefined && !isValidRouteId(stroke.routeId)) {
    throw new Error('笔划路由 ID 无效。');
  }
  if (!routed && stroke.routeId !== undefined) {
    throw new Error('非动态路由版本不能保存路由笔划。');
  }
  if (stroke.surface === 'note' && stroke.routeId !== undefined) {
    throw new Error('笔记笔划不能单独绑定路由。');
  }
  if (stroke.surface !== 'body' && stroke.surface !== 'note') {
    throw new Error('笔划的正文或笔记页身份无效。');
  }
  if (
    !['pen', 'highlighter'].includes(stroke.tool) ||
    !/^#[0-9a-f]{6}$/i.test(stroke.color) ||
    !Number.isFinite(stroke.size) ||
    stroke.size <= 0 ||
    stroke.size > 24 ||
    !Number.isFinite(stroke.opacity) ||
    stroke.opacity <= 0 ||
    stroke.opacity > 1 ||
    !Array.isArray(stroke.points) ||
    stroke.points.length === 0 ||
    !stroke.points.every((point) =>
      Number.isFinite(point.x) &&
      Number.isFinite(point.y) &&
      Number.isFinite(point.pressure) &&
      point.pressure >= 0 &&
      point.pressure <= 1,
    )
  ) {
    throw new Error('笔划数据格式无效。');
  }
  const validCoordinateSpace = stroke.surface === 'body'
    ? ['body-fixed-width-v1', 'body-anchor-relative-v2', 'body-region-fixed-v1', 'legacy-anchor-normalized-v1']
    : ['note-fixed-canvas-v1'];
  if (!validCoordinateSpace.includes(stroke.coordinateSpace)) {
    throw new Error('笔划坐标空间与正文或笔记页表面不匹配。');
  }
  if (routed && stroke.surface === 'body') {
    if (!stroke.routeId) throw new Error('动态路由正文笔划缺少路由 ID。');
    if (!hasValidRoutedBodyAnchor(stroke)) {
      throw new Error('动态路由正文笔划必须使用锚点相对坐标和稳定一致的锚点。');
    }
  }
}

export async function saveStrokes(strokes: Stroke[]): Promise<void> {
  if (!strokes.length) return;
  await db.transaction(
    'rw',
    [db.documents, db.revisions, db.notePages, db.strokes],
    async () => {
      const revisions = new Map<string, Promise<StudyDocument>>();
      const notePages = new Map<string, Promise<NotePage | undefined>>();
      for (const stroke of strokes) {
        const revisionKey = JSON.stringify([stroke.documentId, stroke.revisionId]);
        let ownership = revisions.get(revisionKey);
        if (!ownership) {
          ownership = requireCurrentRevision(stroke.documentId, stroke.revisionId);
          revisions.set(revisionKey, ownership);
        }
        const document = await ownership;
        validateStrokeShape(stroke, document.adapter === 'routed');
        if (stroke.surface === 'body') {
          if (stroke.notePageId !== undefined) throw new Error('正文笔划不能绑定笔记页。');
          continue;
        }
        if (!stroke.notePageId) throw new Error('笔记笔划缺少笔记页。');
        let notePage = notePages.get(stroke.notePageId);
        if (!notePage) {
          notePage = db.notePages.get(stroke.notePageId);
          notePages.set(stroke.notePageId, notePage);
        }
        const page = await notePage;
        if (
          !page ||
          page.documentId !== stroke.documentId ||
          page.revisionId !== stroke.revisionId
        ) {
          throw new Error('笔记页与笔划的文档或版本不匹配。');
        }
      }
      await db.strokes.bulkAdd(strokes);
    },
  );
}

export async function deleteStroke(
  id: string,
  documentId: string,
  revisionId: string,
  expectedRouteId?: string,
): Promise<void> {
  await deleteStrokes([id], documentId, revisionId, undefined, undefined, expectedRouteId);
}

export async function deleteStrokes(
  ids: string[],
  documentId: string,
  revisionId: string,
  surface?: AnnotationSurface,
  notePageId?: string,
  expectedRouteId?: string,
): Promise<void> {
  if (!ids.length) return;
  if (expectedRouteId !== undefined && !isValidRouteId(expectedRouteId)) {
    throw new Error('预期路由 ID 无效。');
  }
  await db.transaction('rw', [db.documents, db.revisions, db.strokes], async () => {
    const document = await requireCurrentRevision(documentId, revisionId);
    if (expectedRouteId !== undefined && document.adapter !== 'routed') {
      throw new Error('非动态路由版本不能按路由删除笔划。');
    }
    const existing = (await Promise.all(ids.map((id) => db.strokes.get(id)))).filter(
      (stroke): stroke is Stroke => Boolean(stroke),
    );
    for (const stroke of existing) {
      if (
        stroke.documentId !== documentId ||
        stroke.revisionId !== revisionId ||
        (surface && stroke.surface !== surface) ||
        (surface === 'note' && notePageId && stroke.notePageId !== notePageId) ||
        (expectedRouteId !== undefined && stroke.routeId !== expectedRouteId)
      ) {
        throw new Error('不能删除其他文档、版本、表面、笔记页或路由的笔划。');
      }
    }
    if (existing.length) await db.strokes.bulkDelete(existing.map((stroke) => stroke.id));
  });
}

export async function saveProgress(progress: ReadingProgress): Promise<void> {
  await db.transaction('rw', [db.documents, db.revisions, db.readingProgress], async () => {
    if (progress.routeId !== undefined && !isValidRouteId(progress.routeId)) {
      throw new Error('阅读进度路由 ID 无效。');
    }
    if (
      !progress.id ||
      !progress.documentId ||
      !progress.revisionId ||
      !Number.isFinite(progress.scrollY) ||
      progress.scrollY < 0 ||
      !Number.isFinite(progress.ratio) ||
      progress.ratio < 0 ||
      progress.ratio > 1 ||
      !Number.isFinite(progress.offset) ||
      progress.offset < 0 ||
      !(progress.anchorId === null || typeof progress.anchorId === 'string')
    ) {
      throw new Error('阅读进度数据格式无效。');
    }
    const document = await requireCurrentRevision(progress.documentId, progress.revisionId);
    if (document.adapter === 'routed' && !progress.routeId) {
      throw new Error('动态路由阅读进度缺少路由 ID。');
    }
    if (document.adapter !== 'routed' && progress.routeId !== undefined) {
      throw new Error('非动态路由版本不能保存路由阅读进度。');
    }
    const existing = await db.readingProgress
      .where('[documentId+revisionId]')
      .equals([progress.documentId, progress.revisionId])
      .first();
    await db.readingProgress.put({
      ...progress,
      id: existing?.id || `${progress.documentId}:${progress.revisionId}`,
    });
  });
}

export async function loadProgress(
  documentId: string,
  revisionId?: string,
): Promise<ReadingProgress | undefined> {
  const targetRevisionId = revisionId || (await db.documents.get(documentId))?.currentRevisionId;
  if (!targetRevisionId) return undefined;
  return db.readingProgress
    .where('[documentId+revisionId]')
    .equals([documentId, targetRevisionId])
    .first();
}

export async function getSetting<T>(key: string): Promise<T | undefined> {
  return (await db.settings.get(key))?.value as T | undefined;
}

export async function setSetting<T>(key: string, value: T): Promise<void> {
  const record: SettingRecord = { key, value };
  await db.settings.put(record);
}

export interface ActiveNotePageRecord {
  documentId: string;
  revisionId: string;
  notePageId: string;
  updatedAt: string;
}

export async function getActiveNotePage(
  documentId: string,
  revisionId: string,
): Promise<string | undefined> {
  const scoped = await getSetting<ActiveNotePageRecord>(`note-page:${documentId}:${revisionId}`);
  const record = scoped || await getSetting<ActiveNotePageRecord>(`note-page:${documentId}`);
  if (
    !record ||
    record.documentId !== documentId ||
    record.revisionId !== revisionId ||
    typeof record.notePageId !== 'string'
  ) return undefined;
  const page = await db.notePages.get(record.notePageId);
  return page && page.documentId === documentId && page.revisionId === revisionId
    ? record.notePageId
    : undefined;
}

export async function setActiveNotePage(
  documentId: string,
  revisionId: string,
  notePageId: string,
): Promise<void> {
  await db.transaction(
    'rw',
    [db.documents, db.revisions, db.notePages, db.settings],
    async () => {
      await requireCurrentRevision(documentId, revisionId);
      const page = await db.notePages.get(notePageId);
      if (!page || page.documentId !== documentId || page.revisionId !== revisionId) {
        throw new Error('笔记页与文档或版本不匹配。');
      }
      await db.settings.put({
        key: `note-page:${documentId}:${revisionId}`,
        value: {
          documentId,
          revisionId,
          notePageId,
          updatedAt: new Date().toISOString(),
        } satisfies ActiveNotePageRecord,
      });
      await db.settings.put({
        key: `note-page:${documentId}`,
        value: {
          documentId,
          revisionId,
          notePageId,
          updatedAt: new Date().toISOString(),
        } satisfies ActiveNotePageRecord,
      });
    },
  );
}
