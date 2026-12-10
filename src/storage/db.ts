import Dexie, { type Table } from 'dexie';
import { normalizeStudyStates } from '../core/review';
import type {
  AnchorRecord,
  DocumentRevision,
  NotePage,
  ReadingProgress,
  SettingRecord,
  StudyDocument,
  StudyState,
  Stroke,
  TextNote,
} from '../core/types';

export class StudyDatabase extends Dexie {
  documents!: Table<StudyDocument, string>;
  revisions!: Table<DocumentRevision, string>;
  anchors!: Table<AnchorRecord, string>;
  strokes!: Table<Stroke, string>;
  notePages!: Table<NotePage, string>;
  textNotes!: Table<TextNote, string>;
  studyStates!: Table<StudyState, string>;
  readingProgress!: Table<ReadingProgress, string>;
  settings!: Table<SettingRecord, string>;

  constructor(name = 'studyhtml') {
    super(name);
    this.version(1).stores({
      documents: 'id, hash, updatedAt, title',
      revisions: 'id, documentId, hash, createdAt',
      anchors: 'id, [documentId+revisionId], [documentId+revisionId+key]',
      strokes: 'id, [documentId+revisionId], [documentId+revisionId+surface], updatedAt',
      notePages: 'id, [documentId+revisionId]',
      textNotes: 'id, [documentId+revisionId], [documentId+revisionId+anchorId]',
      studyStates: 'id, [documentId+revisionId], [documentId+revisionId+anchorId]',
      readingProgress: 'id, &documentId',
      settings: 'key',
    });
    this.version(2).stores({
      documents: 'id, hash, updatedAt, title',
      revisions: 'id, documentId, hash, createdAt',
      anchors: 'id, [documentId+revisionId], [documentId+revisionId+key]',
      strokes: 'id, [documentId+revisionId], [documentId+revisionId+surface], [documentId+revisionId+notePageId], updatedAt',
      notePages: 'id, [documentId+revisionId], [documentId+revisionId+anchorId]',
      textNotes: 'id, [documentId+revisionId], [documentId+revisionId+anchorId]',
      studyStates: 'id, [documentId+revisionId], [documentId+revisionId+anchorId]',
      readingProgress: 'id, &documentId',
      settings: 'key',
    });
    this.version(3).stores({
      documents: 'id, hash, updatedAt, title, course',
      revisions: 'id, documentId, hash, createdAt',
      anchors: 'id, [documentId+revisionId], [documentId+revisionId+key]',
      strokes: 'id, [documentId+revisionId], [documentId+revisionId+surface], [documentId+revisionId+notePageId], updatedAt',
      notePages: 'id, [documentId+revisionId], [documentId+revisionId+anchorId]',
      textNotes: 'id, [documentId+revisionId], [documentId+revisionId+anchorId]',
      studyStates: 'id, [documentId+revisionId], [documentId+revisionId+anchorId]',
      readingProgress: 'id, &documentId',
      settings: 'key',
    }).upgrade(async (transaction) => {
      await transaction.table('documents').toCollection().modify((document) => {
        if (!document.course) document.course = '未分类';
        if (!document.annotationMode) document.annotationMode = 'anchored';
        if (!Array.isArray(document.compatibilityNotes)) document.compatibilityNotes = [];
      });
    });
    this.version(4).stores({
      readingProgress: 'id, documentId, [documentId+revisionId]',
    }).upgrade(async (transaction) => {
      const documents = await transaction.table('documents').toArray() as StudyDocument[];
      const documentsById = new Map(documents.map((document) => [document.id, document]));
      await transaction.table('revisions').toCollection().modify((revision: DocumentRevision) => {
        const document = documentsById.get(revision.documentId);
        if (!document) return;
        if (!revision.sourceFileName) revision.sourceFileName = document.fileName;
        if (revision.size === undefined) revision.size = document.size;
        if (!revision.metadata) {
          revision.metadata = {
            adapter: document.adapter,
            annotationMode: document.annotationMode,
            compatibilityNotes: document.compatibilityNotes,
            trust: revision.id === document.currentRevisionId ? document.trust : 'static',
            externalResources: document.externalResources,
            stats: document.stats,
          };
        }
        if (revision.notePageScopedIds === undefined) revision.notePageScopedIds = false;
      });
      const studyStates = await transaction.table('studyStates').toArray() as StudyState[];
      const normalized = normalizeStudyStates(studyStates);
      if (normalized.length !== studyStates.length) {
        const normalizedIds = new Set(normalized.map((state) => state.id));
        await transaction.table('studyStates').bulkPut(normalized);
        await transaction.table('studyStates').bulkDelete(
          studyStates.filter((state) => !normalizedIds.has(state.id)).map((state) => state.id),
        );
      }
    });
  }
}

export const db = new StudyDatabase();
