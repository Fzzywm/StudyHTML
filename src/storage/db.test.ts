import Dexie from 'dexie';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { analyzeDocument } from '../core/document';
import { migrateLegacyState } from '../core/legacy';
import type { Stroke } from '../core/types';
import {
  StudyDatabase,
  db,
  deleteDocument,
  deleteDocumentRevision,
  hashHtml,
  importDocument,
  importDocumentRevision,
  listLibraryDocuments,
  listDocuments,
  listDocumentRevisions,
  listStudyStates,
  loadDocument,
  loadProgress,
  loadNotePages,
  ensureNotePages,
  getActiveNotePage,
  setActiveNotePage,
  importLegacyJson,
  loadStrokes,
  saveStrokes,
  deleteStroke,
  deleteStrokes,
  saveProgress,
  setDocumentStudyFlag,
  switchDocumentRevision,
  updateStudyState,
  saveStroke,
  updateDocumentMetadata,
} from './index';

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
    points: [{ x: 0.2, y: 100, pressure: 0.6 }],
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
}

async function markCurrentRevisionRouted(imported: Awaited<ReturnType<typeof importDocument>>): Promise<void> {
  await db.documents.update(imported.document.id, { adapter: 'routed' });
  await db.revisions.update(imported.revision.id, {
    metadata: { ...imported.revision.metadata!, adapter: 'routed' },
  });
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

describe('StudyHTML database', () => {
  it('hashes HTML when Web Crypto subtle is unavailable on LAN HTTP', async () => {
    vi.stubGlobal('crypto', {});
    try {
      expect(await hashHtml('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
      expect(await hashHtml('')).toBe('e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
      expect(await hashHtml('abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq')).toBe(
        '248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1',
      );
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('isolates strokes by document and revision', async () => {
    const first = await importDocument({
      html: '<h1>First</h1><p>One</p>',
      fileName: 'first.html',
      trust: 'static',
    });
    const second = await importDocument({
      html: '<h1>Second</h1><p>Two</p>',
      fileName: 'second.html',
      trust: 'static',
    });

    await saveStroke(stroke(first.document.id, first.revision.id, 'stroke-1'));
    await saveStroke(stroke(second.document.id, second.revision.id, 'stroke-2'));

    expect(await loadStrokes(first.document.id, first.revision.id)).toHaveLength(1);
    expect(await loadStrokes(second.document.id, second.revision.id)).toHaveLength(1);
    expect((await loadStrokes(first.document.id, first.revision.id))[0].id).toBe('stroke-1');
    expect(await listDocuments()).toHaveLength(2);
  });

  it('persists imported revisions, migrated state, and progress', async () => {
    const html = `
      <section class="kp" id="k1"><div class="kp-b"><p>Legacy</p></div></section>
      <script id="embedded-notebook-state" type="application/json">${JSON.stringify({
        version: 1,
        strokes: [
          {
            id: 'old',
            kpId: 'k1',
            target: 'body',
            tool: 'pen',
            points: [{ x: 0.2, y: 0.3, pressure: 0.5 }],
          },
        ],
      })}</script>
    `;
    const imported = await importDocument({ html, fileName: 'legacy.html', trust: 'static' });
    expect(await loadStrokes(imported.document.id, imported.revision.id)).toHaveLength(1);

    await saveProgress({
      id: imported.document.id,
      documentId: imported.document.id,
      revisionId: imported.revision.id,
      anchorId: 'legacy:k1',
      scrollY: 200,
      ratio: 0.4,
      offset: 20,
      updatedAt: new Date().toISOString(),
    });
    expect(await loadProgress(imported.document.id)).toMatchObject({ scrollY: 200, ratio: 0.4 });
  });

  it('records source file metadata for the initial revision', async () => {
    const html = '<h1 id="one">One</h1><p>Initial revision</p>';
    const imported = await importDocument({
      html,
      fileName: 'initial-v1.html',
      trust: 'static',
    });

    expect(imported.revision).toMatchObject({
      sourceFileName: 'initial-v1.html',
      size: new TextEncoder().encode(html).length,
    });
    expect(await listDocumentRevisions(imported.document.id)).toEqual([
      expect.objectContaining({
        id: imported.revision.id,
        sourceFileName: 'initial-v1.html',
        size: new TextEncoder().encode(html).length,
      }),
    ]);
  });

  it('creates one persistent note page for each outline entry plus a fallback page', async () => {
    const imported = await importDocument({
      html: '<h1 id="one">One</h1><p>First</p><h2 id="two">Two</h2><p>Second</p>',
      fileName: 'sections.html',
      trust: 'static',
    });
    const pages = await db.notePages
      .where('[documentId+revisionId]')
      .equals([imported.document.id, imported.revision.id])
      .toArray();

    expect(pages).toHaveLength(3);
    expect(pages).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: `${imported.document.id}:main`, anchorId: null }),
        expect.objectContaining({ id: `${imported.document.id}:note:one`, anchorId: 'one', title: 'One' }),
        expect.objectContaining({ id: `${imported.document.id}:note:two`, anchorId: 'two', title: 'Two' }),
      ]),
    );
  });

  it('rejects duplicate stroke inserts instead of overwriting them', async () => {
    const imported = await importDocument({
      html: '<h1>Duplicate</h1>',
      fileName: 'duplicate.html',
      trust: 'static',
    });
    const value = stroke(imported.document.id, imported.revision.id, 'same-id');
    await saveStroke(value);
    await expect(saveStroke(value)).rejects.toThrow();
    expect(await loadStrokes(imported.document.id, imported.revision.id)).toHaveLength(1);
  });

  it('rejects strokes whose document or revision identity is invalid', async () => {
    const imported = await importDocument({
      html: '<h1>Ownership</h1>',
      fileName: 'ownership.html',
      trust: 'static',
    });

    await expect(saveStroke({
      ...stroke('other-doc', imported.revision.id, 'wrong-document'),
    })).rejects.toThrow(/document|文档/);
    await expect(saveStroke({
      ...stroke(imported.document.id, 'other-revision', 'wrong-revision'),
    })).rejects.toThrow(/revision|版本/);
    expect(await db.strokes.get('wrong-document')).toBeUndefined();
    expect(await db.strokes.get('wrong-revision')).toBeUndefined();
  });

  it('rejects note strokes without a page owned by the same document and revision', async () => {
    const first = await importDocument({
      html: '<h1>First</h1>',
      fileName: 'first.html',
      trust: 'static',
    });
    const second = await importDocument({
      html: '<h1>Second</h1>',
      fileName: 'second.html',
      trust: 'static',
    });
    const foreignPage = (await loadNotePages(second.document.id, second.revision.id))[0];

    await expect(saveStroke({
      ...stroke(first.document.id, first.revision.id, 'missing-page'),
      surface: 'note',
      coordinateSpace: 'note-fixed-canvas-v1',
      notePageId: 'missing-page',
    })).rejects.toThrow(/note page|笔记页/);
    await expect(saveStroke({
      ...stroke(first.document.id, first.revision.id, 'foreign-page'),
      surface: 'note',
      coordinateSpace: 'note-fixed-canvas-v1',
      notePageId: foreignPage.id,
    })).rejects.toThrow(/note page|笔记页/);
    await expect(saveStroke({
      ...stroke(first.document.id, first.revision.id, 'body-with-page'),
      notePageId: foreignPage.id,
    })).rejects.toThrow(/surface|正文/);
  });

  it('scopes stroke deletion to the owning document and revision', async () => {
    const first = await importDocument({
      html: '<h1>First</h1>',
      fileName: 'first.html',
      trust: 'static',
    });
    const second = await importDocument({
      html: '<h1>Second</h1>',
      fileName: 'second.html',
      trust: 'static',
    });
    await saveStroke(stroke(first.document.id, first.revision.id, 'owned-stroke'));

    await expect(deleteStroke('owned-stroke', second.document.id, second.revision.id)).rejects.toThrow(/document|文档/);
    expect(await db.strokes.get('owned-stroke')).toBeDefined();

    await deleteStroke('owned-stroke', first.document.id, first.revision.id);
    expect(await db.strokes.get('owned-stroke')).toBeUndefined();
  });

  it('scopes note stroke deletion to the owning note page', async () => {
    const imported = await importDocument({
      html: '<h1 id="one">One</h1><h1 id="two">Two</h1>',
      fileName: 'note-pages.html',
      trust: 'static',
    });
    const pages = await loadNotePages(imported.document.id, imported.revision.id);
    const firstPage = pages.find((page) => page.anchorId === 'one')!;
    const secondPage = pages.find((page) => page.anchorId === 'two')!;
    await saveStroke({
      ...stroke(imported.document.id, imported.revision.id, 'page-stroke'),
      surface: 'note',
      coordinateSpace: 'note-fixed-canvas-v1',
      notePageId: firstPage.id,
    });

    await expect(deleteStrokes(
      ['page-stroke'],
      imported.document.id,
      imported.revision.id,
      'note',
      secondPage.id,
    )).rejects.toThrow(/笔记页|note page/);
    expect(await db.strokes.get('page-stroke')).toBeDefined();

    await deleteStrokes(
      ['page-stroke'],
      imported.document.id,
      imported.revision.id,
      'note',
      firstPage.id,
    );
    expect(await db.strokes.get('page-stroke')).toBeUndefined();
  });

  it('rejects strokes whose coordinate space does not match their surface', async () => {
    const imported = await importDocument({
      html: '<h1 id="one">One</h1>',
      fileName: 'coordinates.html',
      trust: 'static',
    });
    const page = (await loadNotePages(imported.document.id, imported.revision.id))
      .find((item) => item.anchorId === 'one')!;

    await expect(saveStroke({
      ...stroke(imported.document.id, imported.revision.id, 'wrong-body-space'),
      coordinateSpace: 'note-fixed-canvas-v1',
    })).rejects.toThrow(/坐标|surface|表面/);
    await expect(saveStroke({
      ...stroke(imported.document.id, imported.revision.id, 'wrong-note-space'),
      surface: 'note',
      notePageId: page.id,
    })).rejects.toThrow(/坐标|surface|表面/);
  });

  it('enforces routed body stroke scope, coordinates, and anchors', async () => {
    const imported = await importDocument({
      html: '<h1 id="one">Routed</h1><p>Body</p>',
      fileName: 'routed-strokes.html',
      trust: 'interactive',
    });
    await markCurrentRevisionRouted(imported);
    const page = (await loadNotePages(imported.document.id, imported.revision.id))[0];

    await saveStroke(routedStroke(imported.document.id, imported.revision.id, 'routed-valid'));
    await expect(saveStroke({
      ...routedStroke(imported.document.id, imported.revision.id, 'routed-missing-route'),
      routeId: undefined,
    })).rejects.toThrow(/路由|route/i);
    await expect(saveStroke(
      routedStroke(imported.document.id, imported.revision.id, 'routed-invalid-route', 'bad route'),
    )).rejects.toThrow(/路由|route/i);
    await expect(saveStroke({
      ...routedStroke(imported.document.id, imported.revision.id, 'routed-fixed-coordinates'),
      coordinateSpace: 'body-fixed-width-v1',
    })).rejects.toThrow(/坐标|anchor/i);
    await expect(saveStroke({
      ...routedStroke(imported.document.id, imported.revision.id, 'routed-empty-anchor'),
      points: [{ x: 0.2, y: 20, pressure: 0.6, anchor: '' }],
    })).rejects.toThrow(/锚点|anchor/i);
    await expect(saveStroke({
      ...routedStroke(imported.document.id, imported.revision.id, 'routed-invalid-anchor'),
      points: [{ x: 0.2, y: 20, pressure: 0.6, anchor: 'bad anchor' }],
    })).rejects.toThrow(/锚点|anchor/i);
    await expect(saveStroke({
      ...routedStroke(imported.document.id, imported.revision.id, 'routed-mixed-anchors'),
      points: [
        { x: 0.2, y: 20, pressure: 0.6, anchor: 'section-1' },
        { x: 0.3, y: 21, pressure: 0.6, anchor: 'section-2' },
      ],
    })).rejects.toThrow(/锚点|anchor/i);
    await expect(saveStroke({
      ...routedStroke(imported.document.id, imported.revision.id, 'routed-note-route'),
      surface: 'note',
      coordinateSpace: 'note-fixed-canvas-v1',
      notePageId: page.id,
    })).rejects.toThrow(/路由|route/i);

    const staticImport = await importDocument({
      html: '<h1>Static</h1>',
      fileName: 'static-stroke.html',
      trust: 'static',
    });
    await expect(saveStroke(
      routedStroke(staticImport.document.id, staticImport.revision.id, 'static-with-route'),
    )).rejects.toThrow(/路由|route/i);
    expect(await loadStrokes(imported.document.id, imported.revision.id)).toHaveLength(1);
  });

  it('rejects routed stroke deletion when the expected route does not match', async () => {
    const imported = await importDocument({
      html: '<h1>Routed delete</h1>',
      fileName: 'routed-delete.html',
      trust: 'interactive',
    });
    await markCurrentRevisionRouted(imported);
    await saveStrokes([
      routedStroke(imported.document.id, imported.revision.id, 'route-one-stroke', 'chapter-1'),
      routedStroke(imported.document.id, imported.revision.id, 'route-two-stroke', 'chapter-2'),
    ]);
    await db.strokes.add(stroke(imported.document.id, imported.revision.id, 'legacy-unscoped-stroke'));

    await expect(deleteStroke(
      'route-one-stroke',
      imported.document.id,
      imported.revision.id,
      'chapter-2',
    )).rejects.toThrow(/路由|route/i);
    await expect(deleteStrokes(
      ['route-one-stroke', 'route-two-stroke'],
      imported.document.id,
      imported.revision.id,
      'body',
      undefined,
      'chapter-1',
    )).rejects.toThrow(/路由|route/i);
    await expect(deleteStrokes(
      ['route-one-stroke', 'legacy-unscoped-stroke'],
      imported.document.id,
      imported.revision.id,
      'body',
      undefined,
      'chapter-1',
    )).rejects.toThrow(/路由|route/i);
    expect(await loadStrokes(imported.document.id, imported.revision.id)).toHaveLength(3);

    await deleteStroke('route-one-stroke', imported.document.id, imported.revision.id, 'chapter-1');
    expect(await db.strokes.get('route-one-stroke')).toBeUndefined();
    expect(await db.strokes.get('route-two-stroke')).toBeDefined();
    expect(await db.strokes.get('legacy-unscoped-stroke')).toBeDefined();
  });

  it('caches ownership lookups without loading full revision HTML', async () => {
    const imported = await importDocument({
      html: '<h1 id="one">One</h1>',
      fileName: 'batch-lookups.html',
      trust: 'static',
    });
    const page = (await loadNotePages(imported.document.id, imported.revision.id))
      .find((item) => item.anchorId === 'one')!;
    const documentGet = vi.spyOn(db.documents, 'get');
    const revisionGet = vi.spyOn(db.revisions, 'get').mockRejectedValue(new Error('full revision read is forbidden'));
    const notePageGet = vi.spyOn(db.notePages, 'get');
    const makeNoteStroke = (id: string): Stroke => ({
      ...stroke(imported.document.id, imported.revision.id, id),
      surface: 'note',
      coordinateSpace: 'note-fixed-canvas-v1',
      notePageId: page.id,
    });

    await saveStrokes([makeNoteStroke('batch-one'), makeNoteStroke('batch-two')]);

    expect(documentGet).toHaveBeenCalledTimes(1);
    expect(revisionGet).not.toHaveBeenCalled();
    expect(notePageGet).toHaveBeenCalledTimes(1);

    await saveProgress({
      id: imported.document.id,
      documentId: imported.document.id,
      revisionId: imported.revision.id,
      anchorId: 'one',
      scrollY: 120,
      ratio: 0.2,
      offset: 0,
      updatedAt: new Date().toISOString(),
    });
    expect(revisionGet).not.toHaveBeenCalled();
  });

  it('rejects note-page synchronization for missing or stale document revisions', async () => {
    await expect(ensureNotePages('missing-document', 'missing-revision', [
      { id: 'one', text: 'One', level: 1 },
    ])).rejects.toThrow(/文档|版本|document|revision/);
    expect(await db.notePages.count()).toBe(0);

    const imported = await importDocument({
      html: '<h1 id="one">One</h1>',
      fileName: 'stale-pages.html',
      trust: 'static',
    });
    await expect(ensureNotePages(imported.document.id, 'stale-revision', [
      { id: 'two', text: 'Two', level: 1 },
    ])).rejects.toThrow(/版本|revision/);
    expect(await loadNotePages(imported.document.id, imported.revision.id)).toHaveLength(2);
  });

  it('rolls back an entire stroke batch when one insert fails', async () => {
    const imported = await importDocument({
      html: '<h1>Batch</h1>',
      fileName: 'batch.html',
      trust: 'static',
    });
    vi.spyOn(db.strokes, 'bulkAdd').mockRejectedValueOnce(new Error('batch insert failed'));

    await expect(saveStrokes([
      stroke(imported.document.id, imported.revision.id, 'batch-one'),
      stroke(imported.document.id, imported.revision.id, 'batch-two'),
    ])).rejects.toThrow('batch insert failed');
    expect(await loadStrokes(imported.document.id, imported.revision.id)).toHaveLength(0);
  });

  it('rolls back an entire stroke deletion batch when one delete fails', async () => {
    const imported = await importDocument({
      html: '<h1>Batch delete</h1>',
      fileName: 'batch-delete.html',
      trust: 'static',
    });
    await saveStrokes([
      stroke(imported.document.id, imported.revision.id, 'delete-one'),
      stroke(imported.document.id, imported.revision.id, 'delete-two'),
    ]);
    vi.spyOn(db.strokes, 'bulkDelete').mockRejectedValueOnce(new Error('batch delete failed'));

    await expect(deleteStrokes(
      ['delete-one', 'delete-two'],
      imported.document.id,
      imported.revision.id,
    )).rejects.toThrow('batch delete failed');
    expect(await loadStrokes(imported.document.id, imported.revision.id)).toHaveLength(2);
  });

  it('rejects progress writes for a stale or foreign revision', async () => {
    const imported = await importDocument({
      html: '<h1>Progress</h1>',
      fileName: 'progress.html',
      trust: 'static',
    });
    const progress = {
      id: imported.document.id,
      documentId: imported.document.id,
      revisionId: imported.revision.id,
      anchorId: null,
      scrollY: 10,
      ratio: 0.1,
      offset: 0,
      updatedAt: new Date().toISOString(),
    };

    await expect(saveProgress({ ...progress, revisionId: 'stale-revision' })).rejects.toThrow(/revision|版本/);
    await expect(saveProgress({ ...progress, documentId: 'other-doc', id: 'other-doc' })).rejects.toThrow(/document|文档/);
    expect(await loadProgress(imported.document.id)).toBeUndefined();
  });

  it('requires routeId for routed progress and forbids it for static progress', async () => {
    const imported = await importDocument({
      html: '<h1>Routed progress</h1>',
      fileName: 'routed-progress.html',
      trust: 'interactive',
    });
    const progress = {
      id: imported.document.id,
      documentId: imported.document.id,
      revisionId: imported.revision.id,
      anchorId: 'unit-chapter-1',
      scrollY: 120,
      ratio: 0.2,
      offset: 0,
      updatedAt: new Date().toISOString(),
    };

    await expect(saveProgress({ ...progress, routeId: 'chapter-1' })).rejects.toThrow(/路由|route/i);
    await markCurrentRevisionRouted(imported);
    await expect(saveProgress(progress)).rejects.toThrow(/路由|route/i);
    await expect(saveProgress({ ...progress, routeId: 'bad route' })).rejects.toThrow(/路由|route/i);
    await saveProgress({ ...progress, routeId: 'chapter-1' });
    expect(await loadProgress(imported.document.id)).toMatchObject({
      routeId: 'chapter-1',
      scrollY: 120,
    });
  });

  it('restores only the active note page owned by the same document and revision', async () => {
    const first = await importDocument({
      html: '<h1>First</h1>',
      fileName: 'first.html',
      trust: 'static',
    });
    const second = await importDocument({
      html: '<h1>Second</h1>',
      fileName: 'second.html',
      trust: 'static',
    });
    const firstPage = (await loadNotePages(first.document.id, first.revision.id))[0];
    const secondPage = (await loadNotePages(second.document.id, second.revision.id))[0];

    await setActiveNotePage(first.document.id, first.revision.id, firstPage.id);
    expect(await getActiveNotePage(first.document.id, first.revision.id)).toBe(firstPage.id);
    expect(await getActiveNotePage(second.document.id, second.revision.id)).toBeUndefined();
    await expect(setActiveNotePage(first.document.id, 'stale-revision', firstPage.id)).rejects.toThrow(/revision|版本/);
    await expect(setActiveNotePage(first.document.id, first.revision.id, secondPage.id)).rejects.toThrow(/笔记页/);
  });

  it('preserves orphan note pages and their strokes when the outline changes', async () => {
    const imported = await importDocument({
      html: '<h1 id="old">Old</h1><p>Body</p>',
      fileName: 'orphan.html',
      trust: 'static',
    });
    const oldPage = (await loadNotePages(imported.document.id, imported.revision.id))
      .find((page) => page.anchorId === 'old')!;
    await saveStroke({
      ...stroke(imported.document.id, imported.revision.id, 'orphan-stroke'),
      surface: 'note',
      coordinateSpace: 'note-fixed-canvas-v1',
      notePageId: oldPage.id,
    });

    await ensureNotePages(imported.document.id, imported.revision.id, [
      { id: 'new', text: 'New', level: 1 },
    ]);

    expect(await db.notePages.get(oldPage.id)).toBeDefined();
    expect(await db.strokes.get('orphan-stroke')).toBeDefined();
    expect(await getActiveNotePage(imported.document.id, imported.revision.id)).toBeUndefined();
  });

  it('keeps the supplied source analysis and migration helpers deterministic', () => {
    const analysis = analyzeDocument('<section class="kp" id="k1"><div class="kp-b"></div></section>');
    const migration = migrateLegacyState({ version: 1 }, 'doc', 'rev', new Set(analysis.legacyKpIds));
    expect(migration.strokes).toEqual([]);
  });

  it('upgrades version 2 data to version 3 without losing documents, strokes, notes, or progress', async () => {
    const name = 'studyhtml-phase2-migration-test';
    const legacyDb = new Dexie(name);
    legacyDb.version(2).stores({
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
    await legacyDb.open();
    const now = new Date().toISOString();
    await legacyDb.table('documents').add({
      id: 'old-doc',
      currentRevisionId: 'old-rev',
      title: 'Old document',
      fileName: 'old.html',
      size: 42,
      hash: 'old-hash',
      importedAt: now,
      updatedAt: now,
      adapter: 'generic',
      trust: 'static',
      externalResources: [],
      stats: { headings: 1, demos: 0, canvases: 0, svgs: 0, scripts: 0 },
    });
    await legacyDb.table('revisions').add({
      id: 'old-rev',
      documentId: 'old-doc',
      hash: 'old-hash',
      html: '<h1>Old document</h1>',
      createdAt: now,
    });
    await legacyDb.table('strokes').add(stroke('old-doc', 'old-rev', 'old-stroke'));
    await legacyDb.table('notePages').add({
      id: 'old-doc:main',
      documentId: 'old-doc',
      revisionId: 'old-rev',
      anchorId: null,
      title: '通用笔记',
      logicalWidth: 980,
      logicalHeight: 1400,
      createdAt: now,
      updatedAt: now,
    });
    await legacyDb.table('readingProgress').add({
      id: 'old-doc',
      documentId: 'old-doc',
      revisionId: 'old-rev',
      anchorId: null,
      scrollY: 120,
      ratio: 0.2,
      offset: 0,
      updatedAt: now,
    });
    legacyDb.close();

    const upgraded = new StudyDatabase(name);
    await upgraded.open();
    expect(upgraded.verno).toBe(4);
    expect(await upgraded.documents.get('old-doc')).toMatchObject({
      title: 'Old document',
      course: '未分类',
      annotationMode: 'anchored',
      compatibilityNotes: [],
    });
    expect(await upgraded.strokes.get('old-stroke')).toMatchObject({ documentId: 'old-doc' });
    expect(await upgraded.notePages.get('old-doc:main')).toMatchObject({ documentId: 'old-doc' });
    expect(await upgraded.readingProgress.get('old-doc')).toMatchObject({ scrollY: 120, ratio: 0.2 });
    upgraded.close();
    await Dexie.delete(name);
  });

  it('upgrades version 3 to version 4 without dropping unmatched rows and allows per-revision progress', async () => {
    const name = 'studyhtml-phase4-migration-test';
    const legacyDb = new Dexie(name);
    legacyDb.version(3).stores({
      documents: 'id, hash, updatedAt, title, course',
      revisions: 'id, documentId, hash, createdAt',
      anchors: 'id, [documentId+revisionId], [documentId+revisionId+key]',
      strokes: 'id, [documentId+revisionId], [documentId+revisionId+surface], [documentId+revisionId+notePageId], updatedAt',
      notePages: 'id, [documentId+revisionId], [documentId+revisionId+anchorId]',
      textNotes: 'id, [documentId+revisionId], [documentId+revisionId+anchorId]',
      studyStates: 'id, [documentId+revisionId], [documentId+revisionId+anchorId]',
      readingProgress: 'id, &documentId',
      settings: 'key',
    });
    await legacyDb.open();
    const now = new Date().toISOString();
    await legacyDb.table('documents').add({
      id: 'v3-doc',
      currentRevisionId: 'v3-rev',
      title: 'Version 3 document',
      fileName: 'v3.html',
      size: 10,
      hash: 'v3-hash',
      importedAt: now,
      updatedAt: now,
      adapter: 'generic',
      annotationMode: 'anchored',
      course: '未分类',
      compatibilityNotes: [],
      trust: 'static',
      externalResources: [],
      stats: { headings: 1, demos: 0, canvases: 0, svgs: 0, scripts: 0 },
    });
    await legacyDb.table('revisions').add({
      id: 'v3-rev',
      documentId: 'v3-doc',
      hash: 'v3-hash',
      html: '<h1>Version 3</h1>',
      createdAt: now,
    });
    await legacyDb.table('strokes').add({
      ...stroke('v3-doc', 'v3-rev', 'unmatched-stroke'),
      notePageId: 'missing-page',
      surface: 'note',
      coordinateSpace: 'note-fixed-canvas-v1',
    });
    await legacyDb.table('notePages').add({
      id: 'unmatched-page',
      documentId: 'v3-doc',
      revisionId: 'v3-rev',
      anchorId: 'removed-anchor',
      title: 'Unmatched page',
      logicalWidth: 980,
      logicalHeight: 1400,
      createdAt: now,
      updatedAt: now,
    });
    await legacyDb.table('textNotes').add({
      id: 'text-note',
      documentId: 'v3-doc',
      revisionId: 'v3-rev',
      anchorId: null,
      text: 'Keep this text note',
      createdAt: now,
      updatedAt: now,
    });
    await legacyDb.table('studyStates').add({
      id: 'study-state',
      documentId: 'v3-doc',
      revisionId: 'v3-rev',
      anchorId: 'document',
      mastery: 'learning',
      favorite: true,
      review: true,
      updatedAt: now,
    });
    await legacyDb.table('studyStates').add({
      id: 'study-state-duplicate',
      documentId: 'v3-doc',
      revisionId: 'v3-rev',
      anchorId: 'document',
      mastery: 'mastered',
      favorite: false,
      review: true,
      updatedAt: now,
    });
    await legacyDb.table('readingProgress').add({
      id: 'v3-doc',
      documentId: 'v3-doc',
      revisionId: 'v3-rev',
      anchorId: null,
      scrollY: 88,
      ratio: 0.2,
      offset: 0,
      updatedAt: now,
    });
    await legacyDb.table('settings').add({ key: 'unmatched-setting', value: { keep: true } });
    legacyDb.close();

    const upgraded = new StudyDatabase(name);
    await upgraded.open();
    expect(upgraded.verno).toBe(4);
    expect(await upgraded.revisions.get('v3-rev')).toMatchObject({
      sourceFileName: 'v3.html',
      size: 10,
      metadata: expect.objectContaining({ trust: 'static' }),
      notePageScopedIds: false,
    });
    expect(await upgraded.strokes.get('unmatched-stroke')).toMatchObject({ notePageId: 'missing-page' });
    expect(await upgraded.notePages.get('unmatched-page')).toMatchObject({ anchorId: 'removed-anchor' });
    expect(await upgraded.textNotes.get('text-note')).toMatchObject({ text: 'Keep this text note' });
    const migratedStates = await upgraded.studyStates
      .where('[documentId+revisionId]')
      .equals(['v3-doc', 'v3-rev'])
      .toArray();
    expect(migratedStates).toHaveLength(1);
    expect(migratedStates[0]).toMatchObject({ mastery: 'mastered', favorite: true, review: true });
    expect(await upgraded.readingProgress.get('v3-doc')).toMatchObject({ scrollY: 88 });
    expect(await upgraded.settings.get('unmatched-setting')).toMatchObject({ value: { keep: true } });
    upgraded.close();
    await Dexie.delete(name);
  });

  it('keeps revisions, annotations, study states, note pages and progress isolated when switching versions', async () => {
    const first = await importDocument({
      html: '<h1 id="one">One</h1><p>First version</p>',
      fileName: 'v1.html',
      trust: 'static',
    });
    const firstPage = (await loadNotePages(first.document.id, first.revision.id))[0];
    await saveStroke({
      ...stroke(first.document.id, first.revision.id, 'v1-stroke'),
      surface: 'note',
      coordinateSpace: 'note-fixed-canvas-v1',
      notePageId: firstPage.id,
    });
    await setActiveNotePage(first.document.id, first.revision.id, firstPage.id);
    await updateStudyState(first.document.id, first.revision.id, 'document', {
      mastery: 'learning',
      review: true,
      favorite: true,
    });
    await saveProgress({
      id: first.document.id,
      documentId: first.document.id,
      revisionId: first.revision.id,
      anchorId: 'one',
      scrollY: 111,
      ratio: 0.3,
      offset: 0,
      updatedAt: new Date().toISOString(),
    });

    const second = await importDocumentRevision(first.document.id, {
      html: '<h1 id="one">One</h1><p>Second version</p><h2 id="two">Two</h2>',
      fileName: 'v2.html',
      trust: 'static',
    });
    expect(second.document.currentRevisionId).toBe(second.revision.id);
    expect(await loadStrokes(first.document.id, first.revision.id)).toHaveLength(1);
    expect(await loadStrokes(first.document.id, second.revision.id)).toHaveLength(0);
    expect(await loadNotePages(first.document.id, second.revision.id)).toHaveLength(3);
    expect(await listStudyStates(first.document.id, second.revision.id)).toHaveLength(0);
    expect(await loadProgress(first.document.id, second.revision.id)).toBeUndefined();
    expect(await loadProgress(first.document.id, first.revision.id)).toMatchObject({ scrollY: 111 });

    const secondPage = (await loadNotePages(first.document.id, second.revision.id))[0];
    await saveStroke({
      ...stroke(first.document.id, second.revision.id, 'v2-stroke'),
      surface: 'note',
      coordinateSpace: 'note-fixed-canvas-v1',
      notePageId: secondPage.id,
    });
    await saveProgress({
      id: `${first.document.id}:${second.revision.id}`,
      documentId: first.document.id,
      revisionId: second.revision.id,
      anchorId: 'two',
      scrollY: 222,
      ratio: 0.6,
      offset: 0,
      updatedAt: new Date().toISOString(),
    });
    await updateStudyState(first.document.id, second.revision.id, 'document', {
      mastery: 'mastered',
      review: false,
      favorite: false,
    });

    await expect(saveStroke(stroke(first.document.id, first.revision.id, 'stale-write'))).rejects.toThrow(/版本|revision/);
    expect(await db.strokes.get('stale-write')).toBeUndefined();

    await switchDocumentRevision(first.document.id, first.revision.id);
    expect(await loadProgress(first.document.id, first.revision.id)).toMatchObject({ scrollY: 111 });
    expect(await loadProgress(first.document.id, second.revision.id)).toMatchObject({ scrollY: 222 });
    expect(await listStudyStates(first.document.id, first.revision.id)).toEqual([
      expect.objectContaining({ mastery: 'learning', favorite: true, review: true }),
    ]);
    expect(await listStudyStates(first.document.id, second.revision.id)).toEqual([
      expect.objectContaining({ mastery: 'mastered', favorite: false, review: false }),
    ]);
    expect(await getActiveNotePage(first.document.id, first.revision.id)).toBe(firstPage.id);

    const summaries = await listDocumentRevisions(first.document.id);
    expect(summaries).toHaveLength(2);
    expect(summaries.find((item) => item.id === first.revision.id)).toMatchObject({ strokeCount: 1 });
    expect(summaries.find((item) => item.id === second.revision.id)).toMatchObject({ strokeCount: 1 });

    await switchDocumentRevision(first.document.id, second.revision.id);
    await expect(deleteDocumentRevision(first.document.id, second.revision.id)).rejects.toThrow(/当前版本/);
    await switchDocumentRevision(first.document.id, first.revision.id);
    await deleteDocumentRevision(first.document.id, second.revision.id);
    expect(await db.revisions.get(second.revision.id)).toBeUndefined();
    expect(await db.strokes.get('v2-stroke')).toBeUndefined();
    expect(await db.strokes.get('v1-stroke')).toBeDefined();
    expect(await loadProgress(first.document.id, first.revision.id)).toMatchObject({ scrollY: 111 });
  });

  it('restores revision-specific trust and runtime metadata when switching versions', async () => {
    const first = await importDocument({
      html: '<main><h1 id="one">Safe version</h1><p>Body</p></main>',
      fileName: 'safe.html',
      trust: 'static',
    });
    const second = await importDocumentRevision(first.document.id, {
      html: '<h1 id="one">Interactive version</h1><p><script>window.phase4 = true;</script></p>',
      fileName: 'interactive.html',
      trust: 'interactive',
    });

    expect(second.document).toMatchObject({
      fileName: 'interactive.html',
      hash: second.revision.hash,
      trust: 'interactive',
      stats: expect.objectContaining({ scripts: 1 }),
    });

    await switchDocumentRevision(first.document.id, first.revision.id);
    expect(await loadDocument(first.document.id)).toMatchObject({
      currentRevisionId: first.revision.id,
      fileName: 'safe.html',
      size: first.revision.size,
      hash: first.revision.hash,
      adapter: first.document.adapter,
      annotationMode: first.document.annotationMode,
      trust: 'static',
      externalResources: first.document.externalResources,
      stats: first.document.stats,
    });
    expect(await db.revisions.get(first.revision.id)).toMatchObject({
      metadata: expect.objectContaining({ trust: 'static' }),
    });

    await switchDocumentRevision(first.document.id, second.revision.id);
    expect(await loadDocument(first.document.id)).toMatchObject({
      currentRevisionId: second.revision.id,
      fileName: 'interactive.html',
      trust: 'interactive',
      stats: expect.objectContaining({ scripts: 1 }),
    });
  });

  it('recreates missing note pages for a non-initial revision without colliding with initial pages', async () => {
    const first = await importDocument({
      html: '<h1 id="one">One</h1><p>First</p>',
      fileName: 'first.html',
      trust: 'static',
    });
    const second = await importDocumentRevision(first.document.id, {
      html: '<h1 id="one">One</h1><h2 id="two">Two</h2><p>Second</p>',
      fileName: 'second.html',
      trust: 'static',
    });
    const initialPages = await loadNotePages(first.document.id, first.revision.id);
    await db.notePages.where('[documentId+revisionId]')
      .equals([first.document.id, second.revision.id])
      .delete();
    await switchDocumentRevision(first.document.id, second.revision.id);

    const recreated = await ensureNotePages(first.document.id, second.revision.id, [
      { id: 'one', text: 'One', level: 1 },
      { id: 'two', text: 'Two', level: 2 },
    ]);

    expect(recreated).toHaveLength(3);
    expect(recreated.every((page) => page.id.startsWith(`${first.document.id}:${second.revision.id}:`))).toBe(true);
    expect(await loadNotePages(first.document.id, first.revision.id)).toEqual(initialPages);
  });

  it('updates a migrated legacy review state instead of creating a duplicate', async () => {
    const html = `
      <section class="kp" id="k1"><div class="kp-b"><p>Legacy</p></div></section>
      <script id="embedded-notebook-state" type="application/json">${JSON.stringify({
        version: 1,
        learning: { k1: { mastery: 'learning', favorite: false, review: true } },
      })}</script>
    `;
    const imported = await importDocument({ html, fileName: 'legacy-review.html', trust: 'static' });
    const migratedId = `${imported.document.id}:legacy:k1`;
    expect(await db.studyStates.get(migratedId)).toBeDefined();

    await updateStudyState(imported.document.id, imported.revision.id, 'k1', {
      mastery: 'mastered',
      review: true,
      reviewCount: 1,
    });

    const states = await listStudyStates(imported.document.id, imported.revision.id);
    expect(states).toHaveLength(1);
    expect(states[0]).toMatchObject({
      id: migratedId,
      anchorId: 'legacy:k1',
      mastery: 'mastered',
      reviewCount: 1,
    });
  });

  it('merges standalone legacy learning state into the existing knowledge-point state', async () => {
    const html = `
      <section class="kp" id="k1"><div class="kp-b"><p>Legacy</p></div></section>
      <script id="embedded-notebook-state" type="application/json">${JSON.stringify({
        version: 1,
        learning: { k1: { mastery: 'learning', favorite: false, review: true } },
      })}</script>
    `;
    const imported = await importDocument({ html, fileName: 'legacy-merge.html', trust: 'static' });
    const json = JSON.stringify({
      version: 1,
      learning: { k1: { mastery: 'mastered', favorite: true, review: false } },
    });

    await importLegacyJson(imported.document.id, json);

    const states = await listStudyStates(imported.document.id, imported.revision.id);
    expect(states).toHaveLength(1);
    expect(states[0]).toMatchObject({
      anchorId: 'legacy:k1',
      mastery: 'mastered',
      favorite: true,
      review: false,
    });
  });

  it('persists concurrent stroke writes without losing either record', async () => {
    const imported = await importDocument({
      html: '<h1>Concurrent</h1>',
      fileName: 'concurrent.html',
      trust: 'static',
    });
    await Promise.all([
      saveStroke(stroke(imported.document.id, imported.revision.id, 'concurrent-one')),
      saveStroke(stroke(imported.document.id, imported.revision.id, 'concurrent-two')),
    ]);
    expect(await loadStrokes(imported.document.id, imported.revision.id)).toHaveLength(2);
  });

  it('aggregates library flags and recent reading from existing study states and progress', async () => {
    const first = await importDocument({
      html: '<h1>First</h1><p>One</p>',
      fileName: 'first.html',
      trust: 'static',
    });
    const second = await importDocument({
      html: '<h1>Second</h1><p>Two</p>',
      fileName: 'second.html',
      trust: 'static',
    });
    await setDocumentStudyFlag(first.document.id, 'favorite', true);
    await setDocumentStudyFlag(first.document.id, 'review', true);
    await saveProgress({
      id: first.document.id,
      documentId: first.document.id,
      revisionId: first.revision.id,
      anchorId: null,
      scrollY: 240,
      ratio: 0.4,
      offset: 0,
      updatedAt: new Date().toISOString(),
    });

    const library = await listLibraryDocuments();
    expect(library).toHaveLength(2);
    expect(library.find((item) => item.id === first.document.id)).toMatchObject({
      favorite: true,
      review: true,
      course: '未分类',
    });
    expect(library.find((item) => item.id === first.document.id)?.lastReadAt).toBeTruthy();
    expect(library.find((item) => item.id === second.document.id)).toMatchObject({ favorite: false, review: false });
  });

  it('updates metadata and deletes only the selected document with its related rows', async () => {
    const first = await importDocument({
      html: '<h1>First</h1><p>One</p>',
      fileName: 'first.html',
      trust: 'static',
    });
    const second = await importDocument({
      html: '<h1>Second</h1><p>Two</p>',
      fileName: 'second.html',
      trust: 'static',
    });
    await saveStroke(stroke(first.document.id, first.revision.id, 'first-stroke'));
    await saveStroke(stroke(second.document.id, second.revision.id, 'second-stroke'));
    await updateDocumentMetadata(first.document.id, { title: 'Renamed', course: '医学成像' });
    expect(await db.documents.get(first.document.id)).toMatchObject({ title: 'Renamed', course: '医学成像' });

    await deleteDocument(first.document.id);
    expect(await db.documents.get(first.document.id)).toBeUndefined();
    expect(await db.revisions.get(first.revision.id)).toBeUndefined();
    expect(await db.strokes.get('first-stroke')).toBeUndefined();
    expect(await db.documents.get(second.document.id)).toBeDefined();
    expect(await db.strokes.get('second-stroke')).toBeDefined();
    expect(await listDocuments()).toHaveLength(1);
  });

  it('lets an explicit document flag override an aggregate knowledge-point flag', async () => {
    const imported = await importDocument({
      html: '<section class="kp" id="k1"><div class="kp-b"><p>Legacy</p></div></section>',
      fileName: 'legacy.html',
      trust: 'static',
    });
    await db.studyStates.add({
      id: `${imported.document.id}:legacy:k1`,
      documentId: imported.document.id,
      revisionId: imported.revision.id,
      anchorId: 'legacy:k1',
      mastery: 'mastered',
      favorite: true,
      review: true,
      updatedAt: new Date().toISOString(),
    });
    expect((await listLibraryDocuments())[0]).toMatchObject({ favorite: true, review: true });

    await setDocumentStudyFlag(imported.document.id, 'favorite', false);
    expect((await listLibraryDocuments())[0]).toMatchObject({ favorite: false, review: true });

    await setDocumentStudyFlag(imported.document.id, 'review', false);
    expect((await listLibraryDocuments())[0]).toMatchObject({ favorite: false, review: false });
  });

  it('imports standalone legacy JSON only into the selected matching document', async () => {
    const html = `
      <section class="kp" id="k1"><div class="kp-b"><p>Legacy</p></div></section>
      <section class="kp" id="k2"><div class="kp-b"><p>Second</p></div></section>
    `;
    const first = await importDocument({ html, fileName: 'legacy.html', trust: 'static' });
    const second = await importDocument({ html, fileName: 'other.html', trust: 'static' });
    const json = JSON.stringify({
      version: 1,
      activeKpId: 'k1',
      learning: { k1: { mastery: 'mastered', favorite: true, review: false } },
      strokes: [
        {
          id: 'same-old-id',
          kpId: 'k1',
          target: 'body',
          tool: 'pen',
          color: '#112233',
          size: 3,
          opacity: 1,
          points: [{ x: 0.2, y: 0.3, pressure: 0.5, anchor: 'a0' }],
        },
      ],
    });

    const result = await importLegacyJson(first.document.id, json);
    expect(result).toMatchObject({ strokeCount: 1, studyStateCount: 1, unmatchedStrokeIds: [] });
    expect(await loadStrokes(first.document.id, first.revision.id)).toHaveLength(1);
    expect(await loadStrokes(second.document.id, second.revision.id)).toHaveLength(0);
    expect((await loadStrokes(first.document.id, first.revision.id))[0].id).not.toBe('same-old-id');

    await importLegacyJson(second.document.id, json);
    expect(await loadStrokes(second.document.id, second.revision.id)).toHaveLength(1);

    const mismatched = JSON.stringify({
      version: 1,
      strokes: [
        {
          id: 'wrong',
          kpId: 'missing',
          target: 'body',
          tool: 'pen',
          color: '#112233',
          size: 3,
          opacity: 1,
          points: [{ x: 0.2, y: 0.3, pressure: 0.5, anchor: 'a0' }],
        },
      ],
    });
    await expect(importLegacyJson(first.document.id, mismatched)).rejects.toThrow(/missing/);
    expect(await loadStrokes(first.document.id, first.revision.id)).toHaveLength(1);
    await expect(importLegacyJson(first.document.id, json)).rejects.toThrow(/已导入/);
  });

  it('revalidates legacy import ownership inside the write transaction', async () => {
    const html = '<section class="kp" id="k1"><div class="kp-b"><p>Legacy</p></div></section>';
    const imported = await importDocument({ html, fileName: 'legacy-race.html', trust: 'static' });
    const documentTable = db.documents as unknown as {
      get: (id: string) => Promise<typeof imported.document | undefined>;
    };
    const originalGet = documentTable.get.bind(db.documents);
    vi.spyOn(documentTable, 'get').mockImplementationOnce(async (id) => {
      const document = await originalGet(id);
      await db.documents.delete(id);
      return document;
    });
    const json = JSON.stringify({
      version: 1,
      strokes: [{
        id: 'old',
        kpId: 'k1',
        target: 'body',
        tool: 'pen',
        color: '#112233',
        size: 3,
        opacity: 1,
        points: [{ x: 0.2, y: 0.3, pressure: 0.5, anchor: 'a0' }],
      }],
    });

    await expect(importLegacyJson(imported.document.id, json)).rejects.toThrow(/文档|不存在/);
    expect(await loadStrokes(imported.document.id, imported.revision.id)).toHaveLength(0);
  });

  it('rejects repeated progress-only legacy JSON imports', async () => {
    const imported = await importDocument({
      html: '<section class="kp" id="k1"><div class="kp-b"><p>Legacy</p></div></section>',
      fileName: 'legacy.html',
      trust: 'static',
    });
    const json = JSON.stringify({
      version: 1,
      activeKpId: 'k1',
      progress: { kpId: 'k1', scrollY: 120, ratio: 0.2, offset: 0 },
    });

    await importLegacyJson(imported.document.id, json);
    await expect(importLegacyJson(imported.document.id, json)).rejects.toThrow(/已导入/);
  });

  it('rolls back note pages and migrated rows when the import marker fails', async () => {
    const imported = await importDocument({
      html: '<section class="kp" id="k1"><div class="kp-b"><p>Legacy</p></div></section>',
      fileName: 'legacy.html',
      trust: 'static',
    });
    await db.notePages.where('documentId').equals(imported.document.id).delete();
    const json = JSON.stringify({
      version: 1,
      activeKpId: 'k1',
      progress: { kpId: 'k1', scrollY: 120, ratio: 0.2, offset: 0 },
      strokes: [{
        id: 'old-stroke',
        kpId: 'k1',
        target: 'body',
        tool: 'pen',
        color: '#112233',
        size: 3,
        opacity: 1,
        points: [{ x: 0.2, y: 0.3, pressure: 0.5, anchor: 'a0' }],
      }],
    });
    vi.spyOn(db.settings, 'add').mockRejectedValueOnce(new Error('marker failed'));

    await expect(importLegacyJson(imported.document.id, json)).rejects.toThrow('marker failed');
    expect(await loadStrokes(imported.document.id, imported.revision.id)).toHaveLength(0);
    expect(await db.studyStates.where('documentId').equals(imported.document.id).toArray()).toHaveLength(0);
    expect(await loadProgress(imported.document.id)).toBeUndefined();
    expect(await db.notePages.where('documentId').equals(imported.document.id).toArray()).toHaveLength(0);
    expect(await db.settings.get(`legacy-json:${imported.document.id}:${await hashHtml(json)}`)).toBeUndefined();
  });
});
