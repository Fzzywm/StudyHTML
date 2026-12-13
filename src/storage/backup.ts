import type { Table } from 'dexie';
import { APP_VERSION } from '../version';
import {
  BACKUP_VERSION,
  parseBackup,
  validateBackupData,
  type BackupConflictSummary,
  type BackupData,
  type StudyHtmlBackup,
} from '../core/backup';
import { normalizeStudyStates, studyStateSemanticKey } from '../core/review';
import { db } from './db';

export type BackupConflictStrategy = 'keep-local' | 'keep-backup';

export interface BackupInspection {
  backup: StudyHtmlBackup;
  conflicts: BackupConflictSummary;
  recordCount: number;
}

export interface RestoreBackupSummary {
  added: number;
  updated: number;
  skipped: number;
  unchanged: number;
  conflicts: BackupConflictSummary;
}

type Identified = { id: string };

const backupTables = [
  db.documents,
  db.revisions,
  db.anchors,
  db.strokes,
  db.notePages,
  db.textNotes,
  db.studyStates,
  db.readingProgress,
  db.settings,
];

function stableStringify(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, entry]) => entry !== undefined)
    .sort(([left], [right]) => left.localeCompare(right));
  return `{${entries.map(([key, entry]) => `${JSON.stringify(key)}:${stableStringify(entry)}`).join(',')}}`;
}

function emptyConflicts(): BackupConflictSummary {
  return {
    documents: 0,
    revisions: 0,
    anchors: 0,
    strokes: 0,
    notePages: 0,
    textNotes: 0,
    studyStates: 0,
    readingProgress: 0,
    settings: 0,
    total: 0,
  };
}

async function readLocalData(): Promise<BackupData> {
  const [documents, revisions, anchors, strokes, notePages, textNotes, studyStates, readingProgress, settings] =
    await Promise.all([
      db.documents.toArray(),
      db.revisions.toArray(),
      db.anchors.toArray(),
      db.strokes.toArray(),
      db.notePages.toArray(),
      db.textNotes.toArray(),
      db.studyStates.toArray(),
      db.readingProgress.toArray(),
      db.settings.toArray(),
    ]);
  return { documents, revisions, anchors, strokes, notePages, textNotes, studyStates, readingProgress, settings };
}

async function readLocalSnapshot(): Promise<BackupData> {
  return db.transaction('r', backupTables, async () => readLocalData());
}

function progressKey(progress: BackupData['readingProgress'][number]): string {
  return `${progress.documentId}:${progress.revisionId}`;
}

function resolveProgressIdCollisions(
  incoming: BackupData['readingProgress'],
  local: BackupData['readingProgress'],
): { rows: BackupData['readingProgress']; collisions: number } {
  const localById = new Map(local.map((item) => [item.id, item]));
  const reservedIds = new Set([...local.map((item) => item.id), ...incoming.map((item) => item.id)]);
  let collisions = 0;
  const rows = incoming.map((item) => {
    const owner = localById.get(item.id);
    if (!owner || progressKey(owner) === progressKey(item)) return item;
    collisions += 1;
    const base = `${item.documentId}:${item.revisionId}`;
    let id = base;
    let suffix = 2;
    while (reservedIds.has(id)) {
      id = `${base}:restored${suffix === 2 ? '' : `-${suffix}`}`;
      suffix += 1;
    }
    reservedIds.add(id);
    return { ...item, id };
  });
  return { rows, collisions };
}

function resolveStudyStateIdCollisions(
  incoming: BackupData['studyStates'],
  local: BackupData['studyStates'],
): { rows: BackupData['studyStates']; collisions: number } {
  const localById = new Map(local.map((item) => [item.id, item]));
  const reservedIds = new Set([...local.map((item) => item.id), ...incoming.map((item) => item.id)]);
  let collisions = 0;
  const rows = incoming.map((item) => {
    const owner = localById.get(item.id);
    if (!owner || studyStateSemanticKey(owner) === studyStateSemanticKey(item)) return item;
    collisions += 1;
    const base = `${item.documentId}:${item.revisionId}:study:${item.anchorId}`;
    let id = base;
    let suffix = 2;
    while (reservedIds.has(id)) {
      id = `${base}:restored${suffix === 2 ? '' : `-${suffix}`}`;
      suffix += 1;
    }
    reservedIds.add(id);
    return { ...item, id };
  });
  return { rows, collisions };
}

async function mergeTable<T extends Identified>(
  table: Table<T, string>,
  incoming: T[],
  local: T[],
  strategy: BackupConflictStrategy,
  conflicts: BackupConflictSummary,
  key: keyof BackupConflictSummary,
  summary: RestoreBackupSummary,
): Promise<T[]> {
  const localById = new Map(local.map((item) => [item.id, item]));
  const writes: T[] = [];
  for (const item of incoming) {
    const existing = localById.get(item.id);
    if (!existing) {
      writes.push(item);
      summary.added += 1;
      continue;
    }
    if (stableStringify(existing) === stableStringify(item)) {
      summary.unchanged += 1;
      continue;
    }
    conflicts[key] += 1;
    conflicts.total += 1;
    if (strategy === 'keep-backup') {
      writes.push(item);
      summary.updated += 1;
    } else {
      summary.skipped += 1;
    }
  }
  if (writes.length) await table.bulkPut(writes);
  return writes;
}

async function mergeProgress(
  incoming: BackupData['readingProgress'],
  local: BackupData['readingProgress'],
  strategy: BackupConflictStrategy,
  conflicts: BackupConflictSummary,
  summary: RestoreBackupSummary,
): Promise<void> {
  const localByKey = new Map(local.map((item) => [progressKey(item), item]));
  const writes: BackupData['readingProgress'] = [];
  const deletes: string[] = [];
  for (const item of incoming) {
    const existing = localByKey.get(progressKey(item));
    if (!existing) {
      writes.push(item);
      summary.added += 1;
      continue;
    }
    if (stableStringify(existing) === stableStringify(item)) {
      summary.unchanged += 1;
      continue;
    }
    conflicts.readingProgress += 1;
    conflicts.total += 1;
    if (strategy === 'keep-backup') {
      if (existing.id !== item.id) deletes.push(existing.id);
      writes.push(item);
      summary.updated += 1;
    } else {
      summary.skipped += 1;
    }
  }
  if (deletes.length) await db.readingProgress.bulkDelete(deletes);
  if (writes.length) await db.readingProgress.bulkPut(writes);
}

async function mergeStudyStates(
  incoming: BackupData['studyStates'],
  local: BackupData['studyStates'],
  strategy: BackupConflictStrategy,
  conflicts: BackupConflictSummary,
  summary: RestoreBackupSummary,
): Promise<void> {
  const localByKey = new Map(local.map((item) => [studyStateSemanticKey(item), item]));
  const writes: BackupData['studyStates'] = [];
  const deletes: string[] = [];
  for (const item of incoming) {
    const existing = localByKey.get(studyStateSemanticKey(item));
    if (!existing) {
      writes.push(item);
      summary.added += 1;
      continue;
    }
    if (stableStringify(existing) === stableStringify(item)) {
      summary.unchanged += 1;
      continue;
    }
    conflicts.studyStates += 1;
    conflicts.total += 1;
    if (strategy === 'keep-backup') {
      if (existing.id !== item.id) deletes.push(existing.id);
      writes.push(item);
      summary.updated += 1;
    } else {
      summary.skipped += 1;
    }
  }
  if (deletes.length) await db.studyStates.bulkDelete(deletes);
  if (writes.length) await db.studyStates.bulkPut(writes);
}

async function mergeSettings(
  incoming: BackupData['settings'],
  local: BackupData['settings'],
  strategy: BackupConflictStrategy,
  conflicts: BackupConflictSummary,
  summary: RestoreBackupSummary,
): Promise<BackupData['settings']> {
  const localByKey = new Map(local.map((item) => [item.key, item]));
  const writes: BackupData['settings'] = [];
  for (const item of incoming) {
    const existing = localByKey.get(item.key);
    if (!existing) {
      writes.push(item);
      summary.added += 1;
      continue;
    }
    if (stableStringify(existing) === stableStringify(item)) {
      summary.unchanged += 1;
      continue;
    }
    conflicts.settings += 1;
    conflicts.total += 1;
    if (strategy === 'keep-backup') {
      writes.push(item);
      summary.updated += 1;
    } else {
      summary.skipped += 1;
    }
  }
  if (writes.length) await db.settings.bulkPut(writes);
  return writes;
}

function mergedData(local: BackupData, backup: BackupData, strategy: BackupConflictStrategy): BackupData {
  const merge = <T extends Identified>(left: T[], right: T[]): T[] => {
    const map = new Map(left.map((item) => [item.id, item]));
    for (const item of right) {
      const existing = map.get(item.id);
      if (!existing || strategy === 'keep-backup') map.set(item.id, item);
    }
    return [...map.values()];
  };
  const settings = new Map(local.settings.map((item) => [item.key, item]));
  for (const item of backup.settings) {
    const existing = settings.get(item.key);
    if (!existing || strategy === 'keep-backup') settings.set(item.key, item);
  }
  const progress = new Map(local.readingProgress.map((item) => [item.id, item]));
  const progressByRevision = new Map(local.readingProgress.map((item) => [progressKey(item), item]));
  for (const item of backup.readingProgress) {
    const existing = progressByRevision.get(progressKey(item));
    if (!existing) {
      progress.set(item.id, item);
      progressByRevision.set(progressKey(item), item);
    } else if (strategy === 'keep-backup') {
      progress.delete(existing.id);
      progress.set(item.id, item);
      progressByRevision.set(progressKey(item), item);
    }
  }
  const studyStates = new Map(
    normalizeStudyStates(local.studyStates).map((item) => [studyStateSemanticKey(item), item]),
  );
  for (const item of backup.studyStates) {
    const key = studyStateSemanticKey(item);
    if (!studyStates.has(key) || strategy === 'keep-backup') studyStates.set(key, item);
  }
  return {
    documents: merge(local.documents, backup.documents),
    revisions: merge(local.revisions, backup.revisions),
    anchors: merge(local.anchors, backup.anchors),
    strokes: merge(local.strokes, backup.strokes),
    notePages: merge(local.notePages, backup.notePages),
    textNotes: merge(local.textNotes, backup.textNotes),
    studyStates: [...studyStates.values()],
    readingProgress: [...progress.values()],
    settings: [...settings.values()],
  };
}

export async function createBackup(): Promise<StudyHtmlBackup> {
  const data = await readLocalSnapshot();
  return {
    format: 'studyhtml-backup',
    version: BACKUP_VERSION,
    appVersion: APP_VERSION,
    databaseVersion: db.verno,
    exportedAt: new Date().toISOString(),
    data,
  };
}

export async function inspectBackup(text: string): Promise<BackupInspection> {
  const backup = parseBackup(text, db.verno);
  const local = await readLocalSnapshot();
  const conflicts = emptyConflicts();
  const progressResolution = resolveProgressIdCollisions(backup.data.readingProgress, local.readingProgress);
  conflicts.readingProgress += progressResolution.collisions;
  conflicts.total += progressResolution.collisions;
  const studyStateResolution = resolveStudyStateIdCollisions(backup.data.studyStates, local.studyStates);
  conflicts.studyStates += studyStateResolution.collisions;
  conflicts.total += studyStateResolution.collisions;
  const tables: Array<[
    keyof Pick<BackupConflictSummary, 'documents' | 'revisions' | 'anchors' | 'strokes' | 'notePages' | 'textNotes'>,
    Identified[],
    Identified[],
  ]> = [
    ['documents', backup.data.documents, local.documents],
    ['revisions', backup.data.revisions, local.revisions],
    ['anchors', backup.data.anchors, local.anchors],
    ['strokes', backup.data.strokes, local.strokes],
    ['notePages', backup.data.notePages, local.notePages],
    ['textNotes', backup.data.textNotes, local.textNotes],
  ];
  for (const [key, incoming, existing] of tables) {
    const byId = new Map(existing.map((item) => [item.id, item]));
    for (const item of incoming) {
      const current = byId.get(item.id);
      if (current && stableStringify(current) !== stableStringify(item)) {
        conflicts[key] += 1;
        conflicts.total += 1;
      }
    }
  }
  const localStudyStates = new Map(
    normalizeStudyStates(local.studyStates).map((item) => [studyStateSemanticKey(item), item]),
  );
  for (const item of studyStateResolution.rows) {
    const current = localStudyStates.get(studyStateSemanticKey(item));
    if (current && stableStringify(current) !== stableStringify(item)) {
      conflicts.studyStates += 1;
      conflicts.total += 1;
    }
  }
  const localProgress = new Map(local.readingProgress.map((item) => [progressKey(item), item]));
  for (const item of progressResolution.rows) {
    const current = localProgress.get(progressKey(item));
    if (current && stableStringify(current) !== stableStringify(item)) {
      conflicts.readingProgress += 1;
      conflicts.total += 1;
    }
  }
  const localSettings = new Map(local.settings.map((item) => [item.key, item]));
  for (const item of backup.data.settings) {
    const current = localSettings.get(item.key);
    if (current && stableStringify(current) !== stableStringify(item)) {
      conflicts.settings += 1;
      conflicts.total += 1;
    }
  }
  return {
    backup,
    conflicts,
    recordCount: Object.values(backup.data).reduce((total, entries) => total + entries.length, 0),
  };
}

export async function restoreBackup(
  text: string,
  strategy: BackupConflictStrategy,
): Promise<RestoreBackupSummary> {
  if (strategy !== 'keep-local' && strategy !== 'keep-backup') {
    throw new Error('备份冲突处理方式无效。');
  }
  const backup = parseBackup(text, db.verno);
  return db.transaction(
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
      const local = await readLocalData();
      const progressResolution = resolveProgressIdCollisions(backup.data.readingProgress, local.readingProgress);
      const studyStateResolution = resolveStudyStateIdCollisions(backup.data.studyStates, local.studyStates);
      const backupData = {
        ...backup.data,
        readingProgress: progressResolution.rows,
        studyStates: studyStateResolution.rows,
      };
      const normalizedLocalStudyStates = normalizeStudyStates(local.studyStates);
      validateBackupData(mergedData(local, backupData, strategy), BACKUP_VERSION);
      const summary: RestoreBackupSummary = {
        added: 0,
        updated: 0,
        skipped: 0,
        unchanged: 0,
        conflicts: emptyConflicts(),
      };
      summary.conflicts.readingProgress += progressResolution.collisions;
      summary.conflicts.total += progressResolution.collisions;
      summary.conflicts.studyStates += studyStateResolution.collisions;
      summary.conflicts.total += studyStateResolution.collisions;
      await mergeTable(db.documents, backup.data.documents, local.documents, strategy, summary.conflicts, 'documents', summary);
      await mergeTable(db.revisions, backup.data.revisions, local.revisions, strategy, summary.conflicts, 'revisions', summary);
      await mergeTable(db.anchors, backup.data.anchors, local.anchors, strategy, summary.conflicts, 'anchors', summary);
      await mergeTable(db.strokes, backup.data.strokes, local.strokes, strategy, summary.conflicts, 'strokes', summary);
      await mergeTable(db.notePages, backup.data.notePages, local.notePages, strategy, summary.conflicts, 'notePages', summary);
      await mergeTable(db.textNotes, backup.data.textNotes, local.textNotes, strategy, summary.conflicts, 'textNotes', summary);
      if (normalizedLocalStudyStates.length !== local.studyStates.length) {
        const normalizedIds = new Set(normalizedLocalStudyStates.map((item) => item.id));
        await db.studyStates.bulkPut(normalizedLocalStudyStates);
        await db.studyStates.bulkDelete(
          local.studyStates.filter((item) => !normalizedIds.has(item.id)).map((item) => item.id),
        );
        summary.updated += local.studyStates.length - normalizedLocalStudyStates.length;
      }
      await mergeStudyStates(
        backupData.studyStates,
        normalizedLocalStudyStates,
        strategy,
        summary.conflicts,
        summary,
      );
      await mergeProgress(backupData.readingProgress, local.readingProgress, strategy, summary.conflicts, summary);
      await mergeSettings(backup.data.settings, local.settings, strategy, summary.conflicts, summary);
      return summary;
    },
  );
}
