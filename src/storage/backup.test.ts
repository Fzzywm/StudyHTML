import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createBackup,
  inspectBackup,
  restoreBackup,
} from './index';
import { StudyDatabase, db } from './db';
import {
  importDocument,
  loadStrokes,
  saveProgress,
  saveStroke,
  setDocumentStudyFlag,
  setSetting,
  updateStudyState,
  updateDocumentMetadata,
} from './index';
import type { Stroke } from '../core/types';

function stroke(documentId: string, revisionId: string, id: string): Stroke {
  return {
    id,
    documentId,
    revisionId,
    surface: 'body',
    tool: 'pen',
    color: '#112233',
    size: 3,
    opacity: 1,
    coordinateSpace: 'body-fixed-width-v1',
    logicalWidth: 980,
    points: [{ x: 0.2, y: 20, pressure: 0.6 }],
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
}

beforeEach(async () => {
  await db.delete();
  await db.open();
});

describe('StudyHTML backup and restore', () => {
  it('round-trips fixed-width body strokes that use an empty anchor', async () => {
    const imported = await importDocument({
      html: '<h1>Fixed width</h1><p>Backup body</p>',
      fileName: 'fixed-width.html',
      trust: 'static',
    });
    await saveStroke({
      ...stroke(imported.document.id, imported.revision.id, 'empty-anchor-stroke'),
      points: [{ x: 0.2, y: 20, pressure: 0.6, anchor: '' }],
    });

    const backup = await createBackup();
    const text = JSON.stringify(backup);

    await expect(inspectBackup(text)).resolves.toMatchObject({
      recordCount: expect.any(Number),
    });
    await db.delete();
    await db.open();
    await restoreBackup(text, 'keep-local');
    expect(await loadStrokes(imported.document.id, imported.revision.id)).toEqual([
      expect.objectContaining({
        id: 'empty-anchor-stroke',
        points: [{ x: 0.2, y: 20, pressure: 0.6, anchor: '' }],
      }),
    ]);
  });

  it('round-trips every persisted table and preserves unmatched local rows', async () => {
    const imported = await importDocument({
      html: '<h1 id="one">One</h1><p>Backup body</p>',
      fileName: 'backup.html',
      trust: 'static',
    });
    await saveStroke(stroke(imported.document.id, imported.revision.id, 'backup-stroke'));
    await setDocumentStudyFlag(imported.document.id, 'favorite', true);
    await saveProgress({
      id: imported.document.id,
      documentId: imported.document.id,
      revisionId: imported.revision.id,
      anchorId: 'one',
      scrollY: 42,
      ratio: 0.1,
      offset: 0,
      updatedAt: new Date().toISOString(),
    });
    await setSetting('custom-setting', { nested: ['keep', 1, true] });
    await db.textNotes.add({
      id: 'backup-text-note',
      documentId: imported.document.id,
      revisionId: imported.revision.id,
      anchorId: 'one',
      text: 'Text note',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });

    const backup = await createBackup();
    expect(backup.data.documents).toHaveLength(1);
    expect(backup.data.revisions).toHaveLength(1);
    expect(backup.data.anchors.length).toBeGreaterThan(0);
    expect(backup.data.strokes).toHaveLength(1);
    expect(backup.data.notePages.length).toBeGreaterThan(0);
    expect(backup.data.textNotes).toHaveLength(1);
    expect(backup.data.studyStates).toHaveLength(1);
    expect(backup.data.readingProgress).toHaveLength(1);
    expect(backup.data.settings).toHaveLength(1);

    await db.delete();
    await db.open();
    const result = await restoreBackup(JSON.stringify(backup), 'keep-local');
    expect(result.added).toBeGreaterThan(0);
    expect(await loadStrokes(imported.document.id, imported.revision.id)).toHaveLength(1);
    expect(await db.textNotes.get('backup-text-note')).toMatchObject({ text: 'Text note' });
    expect(await db.settings.get('custom-setting')).toMatchObject({ value: { nested: ['keep', 1, true] } });

    await db.strokes.add({
      ...stroke(imported.document.id, imported.revision.id, 'local-unmatched'),
      notePageId: 'missing-page',
      surface: 'note',
      coordinateSpace: 'note-fixed-canvas-v1',
    });
    await restoreBackup(JSON.stringify(backup), 'keep-local');
    expect(await db.strokes.get('local-unmatched')).toBeDefined();
  });

  it('rejects invalid backups before writing and rolls back a failed transaction', async () => {
    const imported = await importDocument({
      html: '<h1>Invalid backup</h1>',
      fileName: 'invalid.html',
      trust: 'static',
    });
    await setSetting('restore-setting', { value: 1 });
    const backup = await createBackup();
    const validText = JSON.stringify(backup);
    backup.data.strokes.push(stroke('missing-document', imported.revision.id, 'broken-stroke'));

    await expect(restoreBackup(JSON.stringify(backup), 'keep-local')).rejects.toThrow(/文档|document/);
    expect(await db.documents.count()).toBe(1);
    expect(await db.strokes.count()).toBe(0);

    await db.delete();
    await db.open();
    vi.spyOn(db.settings, 'bulkPut').mockRejectedValueOnce(new Error('restore settings failed'));
    await expect(restoreBackup(validText, 'keep-local')).rejects.toThrow('restore settings failed');
    expect(await db.documents.count()).toBe(0);
    expect(await db.revisions.count()).toBe(0);
    expect(await db.settings.count()).toBe(0);
  });

  it('reports conflicts and applies the selected local or backup strategy without deleting other rows', async () => {
    const imported = await importDocument({
      html: '<h1>Conflict</h1>',
      fileName: 'conflict.html',
      trust: 'static',
    });
    await setSetting('backup-setting', { value: 1 });
    const backup = await createBackup();
    await updateDocumentMetadata(imported.document.id, { title: 'Local title' });

    const inspection = await inspectBackup(JSON.stringify(backup));
    expect(inspection.conflicts.documents).toBe(1);

    await restoreBackup(JSON.stringify(backup), 'keep-local');
    expect(await db.documents.get(imported.document.id)).toMatchObject({ title: 'Local title' });

    await restoreBackup(JSON.stringify(backup), 'keep-backup');
    expect(await db.documents.get(imported.document.id)).toMatchObject({ title: 'Conflict' });
    expect(await db.settings.get('backup-setting')).toMatchObject({ value: { value: 1 } });
  });

  it('creates backups from a consistent read transaction while concurrent writes wait', async () => {
    const imported = await importDocument({
      html: '<h1>Snapshot</h1><p>Body</p>',
      fileName: 'snapshot.html',
      trust: 'static',
    });
    const writer = new StudyDatabase();
    await writer.open();
    let releaseRead: (() => void) | undefined;
    let markReadStarted: (() => void) | undefined;
    const readStarted = new Promise<void>((resolve) => { markReadStarted = resolve; });
    const readGate = new Promise<void>((resolve) => { releaseRead = resolve; });
    const originalToArray = db.strokes.toArray.bind(db.strokes);
    vi.spyOn(db.strokes, 'toArray').mockImplementation((async () => {
      markReadStarted!();
      await readGate;
      return originalToArray();
    }) as typeof db.strokes.toArray);

    const backupPromise = createBackup();
    await readStarted;
    const writePromise = writer.strokes.add(stroke(imported.document.id, imported.revision.id, 'concurrent-stroke'));
    releaseRead!();
    const backup = await backupPromise;
    await writePromise;

    expect(backup.data.strokes).toHaveLength(0);
    expect(await db.strokes.get('concurrent-stroke')).toBeDefined();
    writer.close();
  });

  it('rejects backups created by a newer database version before inspection or restore', async () => {
    await importDocument({
      html: '<h1>Forward version</h1>',
      fileName: 'forward.html',
      trust: 'static',
    });
    const backup = await createBackup();
    backup.databaseVersion = db.verno + 1;
    const text = JSON.stringify(backup);

    await expect(inspectBackup(text)).rejects.toThrow(/数据库版本|database version/i);
    await expect(restoreBackup(text, 'keep-local')).rejects.toThrow(/数据库版本|database version/i);
    expect(await db.documents.count()).toBe(1);
  });

  it('detects and resolves reading-progress conflicts by document and revision instead of record ID', async () => {
    const imported = await importDocument({
      html: '<h1>Progress conflict</h1>',
      fileName: 'progress-conflict.html',
      trust: 'static',
    });
    await saveProgress({
      id: imported.document.id,
      documentId: imported.document.id,
      revisionId: imported.revision.id,
      anchorId: null,
      scrollY: 10,
      ratio: 0.1,
      offset: 0,
      updatedAt: new Date().toISOString(),
    });
    const backup = await createBackup();
    const backupProgress = backup.data.readingProgress[0];
    await db.readingProgress.clear();
    await db.readingProgress.add({
      ...backupProgress,
      id: 'local-progress-id',
      scrollY: 99,
      ratio: 0.5,
    });

    const inspection = await inspectBackup(JSON.stringify(backup));
    expect(inspection.conflicts.readingProgress).toBe(1);
    expect(inspection.conflicts.total).toBe(1);

    await restoreBackup(JSON.stringify(backup), 'keep-local');
    expect(await db.readingProgress.toArray()).toEqual([
      expect.objectContaining({ id: 'local-progress-id', scrollY: 99 }),
    ]);

    await restoreBackup(JSON.stringify(backup), 'keep-backup');
    expect(await db.readingProgress.toArray()).toEqual([
      expect.objectContaining({ id: backupProgress.id, scrollY: backupProgress.scrollY }),
    ]);
  });

  it('remaps incoming progress IDs that collide with unrelated local rows', async () => {
    const first = await importDocument({
      html: '<h1>First progress</h1>',
      fileName: 'first-progress.html',
      trust: 'static',
    });
    await db.readingProgress.add({
      id: 'shared-progress-id',
      documentId: first.document.id,
      revisionId: first.revision.id,
      anchorId: null,
      scrollY: 10,
      ratio: 0.1,
      offset: 0,
      updatedAt: new Date().toISOString(),
    });
    const backup = await createBackup();
    await db.readingProgress.clear();

    const second = await importDocument({
      html: '<h1>Second progress</h1>',
      fileName: 'second-progress.html',
      trust: 'static',
    });
    await db.readingProgress.add({
      id: 'shared-progress-id',
      documentId: second.document.id,
      revisionId: second.revision.id,
      anchorId: null,
      scrollY: 99,
      ratio: 0.5,
      offset: 0,
      updatedAt: new Date().toISOString(),
    });

    const inspection = await inspectBackup(JSON.stringify(backup));
    expect(inspection.conflicts.readingProgress).toBe(1);

    await restoreBackup(JSON.stringify(backup), 'keep-local');
    expect(await db.readingProgress.get('shared-progress-id')).toMatchObject({
      documentId: second.document.id,
      scrollY: 99,
    });
    const rows = await db.readingProgress.toArray();
    expect(rows).toHaveLength(2);
    const restoredFirst = rows.find((row) => row.documentId === first.document.id);
    expect(restoredFirst).toMatchObject({ revisionId: first.revision.id, scrollY: 10 });
    expect(restoredFirst?.id).not.toBe('shared-progress-id');
  });

  it('rejects backups with duplicate semantic study states', async () => {
    const imported = await importDocument({
      html: '<h1 id="one">Study state</h1>',
      fileName: 'study-state.html',
      trust: 'static',
    });
    const now = new Date().toISOString();
    await db.studyStates.bulkAdd([
      {
        id: 'study-one',
        documentId: imported.document.id,
        revisionId: imported.revision.id,
        anchorId: 'one',
        mastery: 'learning',
        favorite: false,
        review: true,
        updatedAt: now,
      },
      {
        id: 'study-two',
        documentId: imported.document.id,
        revisionId: imported.revision.id,
        anchorId: 'one',
        mastery: 'mastered',
        favorite: true,
        review: true,
        updatedAt: now,
      },
    ]);
    const backup = await createBackup();

    await expect(inspectBackup(JSON.stringify(backup))).rejects.toThrow(/重复|duplicate/i);
    await expect(restoreBackup(JSON.stringify(backup), 'keep-local')).rejects.toThrow(/重复|duplicate/i);
  });

  it('reconciles local duplicate study states while restoring by knowledge point', async () => {
    const imported = await importDocument({
      html: '<h1 id="one">Restore study state</h1>',
      fileName: 'restore-study-state.html',
      trust: 'static',
    });
    await updateStudyState(imported.document.id, imported.revision.id, 'one', {
      mastery: 'learning',
      favorite: false,
      review: true,
      reviewCount: 1,
    });
    const backup = await createBackup();
    const existing = (await db.studyStates
      .where('[documentId+revisionId]')
      .equals([imported.document.id, imported.revision.id])
      .toArray())[0];
    await db.studyStates.add({
      ...existing,
      id: 'local-duplicate-study-state',
      mastery: 'mastered',
      favorite: true,
      reviewCount: 2,
      updatedAt: new Date().toISOString(),
    });

    const inspection = await inspectBackup(JSON.stringify(backup));
    expect(inspection.conflicts.studyStates).toBe(1);
    await restoreBackup(JSON.stringify(backup), 'keep-local');

    const states = await db.studyStates
      .where('[documentId+revisionId]')
      .equals([imported.document.id, imported.revision.id])
      .toArray();
    expect(states).toHaveLength(1);
    expect(states[0]).toMatchObject({
      mastery: 'mastered',
      favorite: true,
      review: true,
      reviewCount: 2,
    });
  });
});
