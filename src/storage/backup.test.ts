import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createBackup,
  inspectBackup,
  restoreBackup,
} from './index';
import { StudyDatabase, db } from './db';
import {
  importDocument,
  importDocumentRevision,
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

async function markRevisionRouted(
  imported: Awaited<ReturnType<typeof importDocument>>,
  revisionId = imported.revision.id,
): Promise<void> {
  const revision = await db.revisions.get(revisionId);
  await db.revisions.update(revisionId, {
    metadata: { ...revision!.metadata!, adapter: 'routed' },
  });
  const document = await db.documents.get(imported.document.id);
  if (document?.currentRevisionId === revisionId) {
    await db.documents.update(imported.document.id, { adapter: 'routed' });
  }
}

function routedStroke(documentId: string, revisionId: string, id: string, routeId = 'chapter-1'): Stroke {
  return {
    ...stroke(documentId, revisionId, id),
    routeId,
    coordinateSpace: 'body-anchor-relative-v2',
    points: [{ x: 0.2, y: 20, pressure: 0.6, anchor: 'section-1' }],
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

  it('round-trips routed strokes and progress with backup v2 and Dexie v4', async () => {
    const imported = await importDocument({
      html: '<h1 id="unit-chapter-1">Routed backup</h1>',
      fileName: 'routed-backup.html',
      trust: 'interactive',
    });
    await markRevisionRouted(imported);
    await saveStroke(routedStroke(imported.document.id, imported.revision.id, 'routed-backup-stroke'));
    await saveProgress({
      id: imported.document.id,
      documentId: imported.document.id,
      revisionId: imported.revision.id,
      anchorId: 'unit-chapter-1',
      routeId: 'chapter-1',
      scrollY: 80,
      ratio: 0.2,
      offset: 0,
      updatedAt: new Date().toISOString(),
    });

    const backup = await createBackup();
    expect(backup.version).toBe(2);
    expect(backup.databaseVersion).toBe(4);
    expect(backup.data.documents[0].adapter).toBe('routed');
    expect(backup.data.revisions[0].metadata?.adapter).toBe('routed');
    expect(backup.data.strokes[0].routeId).toBe('chapter-1');
    expect(backup.data.readingProgress[0].routeId).toBe('chapter-1');

    await db.delete();
    await db.open();
    await restoreBackup(JSON.stringify(backup), 'keep-local');
    expect(await loadStrokes(imported.document.id, imported.revision.id)).toEqual([
      expect.objectContaining({ routeId: 'chapter-1' }),
    ]);
    expect(await db.readingProgress.where('[documentId+revisionId]')
      .equals([imported.document.id, imported.revision.id]).first()).toMatchObject({ routeId: 'chapter-1' });
  });

  it('continues to read legacy v1 backups without routed fields', async () => {
    const imported = await importDocument({
      html: '<h1 id="one">Legacy v1</h1>',
      fileName: 'legacy-v1.html',
      trust: 'static',
    });
    await saveStroke(stroke(imported.document.id, imported.revision.id, 'legacy-v1-stroke'));
    const backup = await createBackup();
    backup.version = 1;
    const text = JSON.stringify(backup);

    await expect(inspectBackup(text)).resolves.toMatchObject({ recordCount: expect.any(Number) });
    await db.delete();
    await db.open();
    await restoreBackup(text, 'keep-local');
    expect(await db.strokes.get('legacy-v1-stroke')).toBeDefined();
  });

  it('rejects unsupported backup versions before writing any data', async () => {
    const imported = await importDocument({
      html: '<h1 id="one">Unsupported backup</h1>',
      fileName: 'unsupported-backup.html',
      trust: 'static',
    });
    const backup = await createBackup();
    const text = JSON.stringify({ ...backup, version: 3 });

    await expect(inspectBackup(text)).rejects.toThrow('备份版本不受支持');
    await expect(restoreBackup(text, 'keep-local')).rejects.toThrow('备份版本不受支持');
    expect(await db.documents.get(imported.document.id)).toBeDefined();
  });

  it('rejects routed data in legacy v1 backups instead of silently dropping scope', async () => {
    const imported = await importDocument({
      html: '<h1 id="one">Routed v1 rejection</h1>',
      fileName: 'routed-v1-rejection.html',
      trust: 'interactive',
    });
    await markRevisionRouted(imported);
    await saveStroke(routedStroke(imported.document.id, imported.revision.id, 'routed-v1-stroke'));
    const backup = await createBackup();
    backup.version = 1;
    const text = JSON.stringify(backup);

    await expect(inspectBackup(text)).rejects.toThrow(/版本|路由|route/i);
    await expect(restoreBackup(text, 'keep-local')).rejects.toThrow(/版本|路由|route/i);
    expect(await db.strokes.get('routed-v1-stroke')).toBeDefined();
  });

  it('validates routed metadata and records on non-current revisions', async () => {
    const imported = await importDocument({
      html: '<h1 id="old-route">Old routed revision</h1>',
      fileName: 'old-routed.html',
      trust: 'interactive',
    });
    await markRevisionRouted(imported);
    await importDocumentRevision(imported.document.id, {
      html: '<h1 id="current-static">Current static revision</h1>',
      fileName: 'current-static.html',
      trust: 'static',
    });
    await db.strokes.add(routedStroke(imported.document.id, imported.revision.id, 'old-routed-stroke'));
    await db.readingProgress.add({
      id: `${imported.document.id}:${imported.revision.id}`,
      documentId: imported.document.id,
      revisionId: imported.revision.id,
      anchorId: 'old-route',
      routeId: 'chapter-1',
      scrollY: 40,
      ratio: 0.1,
      offset: 0,
      updatedAt: new Date().toISOString(),
    });

    const backup = await createBackup();
    expect(backup.data.documents[0].adapter).toBe('generic');
    expect(backup.data.revisions.find((revision) => revision.id === imported.revision.id)?.metadata?.adapter)
      .toBe('routed');
    await expect(inspectBackup(JSON.stringify(backup))).resolves.toMatchObject({ recordCount: expect.any(Number) });

    await db.delete();
    await db.open();
    await restoreBackup(JSON.stringify(backup), 'keep-local');
    expect(await db.strokes.get('old-routed-stroke')).toMatchObject({ routeId: 'chapter-1' });
  });

  it('rejects routeId on non-routed backup records', async () => {
    const imported = await importDocument({
      html: '<h1 id="one">Static backup</h1>',
      fileName: 'static-route-rejection.html',
      trust: 'static',
    });
    await saveStroke(stroke(imported.document.id, imported.revision.id, 'static-stroke'));
    await saveProgress({
      id: imported.document.id,
      documentId: imported.document.id,
      revisionId: imported.revision.id,
      anchorId: 'one',
      scrollY: 10,
      ratio: 0.1,
      offset: 0,
      updatedAt: new Date().toISOString(),
    });
    const backup = await createBackup();
    backup.data.strokes[0].routeId = 'chapter-1';
    await expect(inspectBackup(JSON.stringify(backup))).rejects.toThrow(/路由|route/i);
    backup.data.strokes[0].routeId = undefined;
    backup.data.readingProgress[0].routeId = 'chapter-1';
    await expect(inspectBackup(JSON.stringify(backup))).rejects.toThrow(/路由|route/i);
  });

  it('preserves legacy body strokes without route scope in routed backups', async () => {
    const imported = await importDocument({
      html: '<h1 id="one">Routed with legacy strokes</h1>',
      fileName: 'routed-legacy-strokes.html',
      trust: 'interactive',
    });
    await markRevisionRouted(imported);
    const legacyStroke = stroke(imported.document.id, imported.revision.id, 'legacy-unscoped-stroke');
    await db.strokes.add(legacyStroke);
    await db.strokes.add(routedStroke(imported.document.id, imported.revision.id, 'routed-scoped-stroke'));

    const backup = await createBackup();
    await expect(inspectBackup(JSON.stringify(backup))).resolves.toMatchObject({ recordCount: expect.any(Number) });
    await db.delete();
    await db.open();
    await restoreBackup(JSON.stringify(backup), 'keep-local');

    expect(await db.strokes.get('legacy-unscoped-stroke')).toEqual(legacyStroke);
    expect(await db.strokes.get('routed-scoped-stroke')).toMatchObject({ routeId: 'chapter-1' });
  });

  it('rejects malformed routed stroke and progress scope in backups', async () => {
    const imported = await importDocument({
      html: '<h1 id="one">Routed validation</h1>',
      fileName: 'routed-validation.html',
      trust: 'interactive',
    });
    await markRevisionRouted(imported);
    const page = (await db.notePages.where('[documentId+revisionId]')
      .equals([imported.document.id, imported.revision.id]).toArray())[0];
    await db.strokes.clear();
    await db.strokes.add(routedStroke(imported.document.id, imported.revision.id, 'bad-route', 'bad route'));
    await expect(inspectBackup(JSON.stringify(await createBackup()))).rejects.toThrow(/路由|route/i);

    await db.strokes.clear();
    await db.strokes.add({
      ...routedStroke(imported.document.id, imported.revision.id, 'bad-coordinates'),
      coordinateSpace: 'body-fixed-width-v1',
    });
    await expect(inspectBackup(JSON.stringify(await createBackup()))).rejects.toThrow(/坐标|anchor/i);

    await db.strokes.clear();
    await db.strokes.add({
      ...routedStroke(imported.document.id, imported.revision.id, 'empty-anchor'),
      points: [{ x: 0.2, y: 20, pressure: 0.6, anchor: '' }],
    });
    await expect(inspectBackup(JSON.stringify(await createBackup()))).rejects.toThrow(/锚点|anchor/i);

    await db.strokes.clear();
    await db.strokes.add({
      ...routedStroke(imported.document.id, imported.revision.id, 'invalid-anchor'),
      points: [{ x: 0.2, y: 20, pressure: 0.6, anchor: 'bad anchor' }],
    });
    await expect(inspectBackup(JSON.stringify(await createBackup()))).rejects.toThrow(/锚点|anchor/i);

    await db.strokes.clear();
    await db.strokes.add({
      ...routedStroke(imported.document.id, imported.revision.id, 'mixed-anchors'),
      points: [
        { x: 0.2, y: 20, pressure: 0.6, anchor: 'section-1' },
        { x: 0.3, y: 21, pressure: 0.6, anchor: 'section-2' },
      ],
    });
    await expect(inspectBackup(JSON.stringify(await createBackup()))).rejects.toThrow(/锚点|anchor/i);

    await db.strokes.clear();
    await db.strokes.add({
      ...routedStroke(imported.document.id, imported.revision.id, 'note-with-route'),
      surface: 'note',
      coordinateSpace: 'note-fixed-canvas-v1',
      notePageId: page.id,
    });
    await expect(inspectBackup(JSON.stringify(await createBackup()))).rejects.toThrow(/路由|route/i);

    await db.strokes.clear();
    await db.readingProgress.add({
      id: `${imported.document.id}:${imported.revision.id}`,
      documentId: imported.document.id,
      revisionId: imported.revision.id,
      anchorId: 'one',
      scrollY: 10,
      ratio: 0.1,
      offset: 0,
      updatedAt: new Date().toISOString(),
    });
    await expect(inspectBackup(JSON.stringify(await createBackup()))).rejects.toThrow(/路由|route/i);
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
