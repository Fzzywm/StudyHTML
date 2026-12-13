import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { analyzeDocument, buildDocumentCopy } from './document';
import { GenericHTMLAdapter, LegacyNotebookAdapter, RoutedHTMLAdapter, StandardAdapter, selectAdapter } from './adapters';

describe('document analysis', () => {
  it('detects standard, generic, and legacy adapters', () => {
    expect(analyzeDocument('<main data-study-root><h2>Standard</h2></main>').adapter).toBe('standard');
    expect(analyzeDocument('<article><h1>Generic</h1><p>Text</p></article>').adapter).toBe('generic');
    expect(
      analyzeDocument('<section class="kp" id="k1"><div class="kp-b"><p>Legacy</p></div></section>').adapter,
    ).toBe('legacy');
  });

  it('detects a declared routed textbook and reads its complete lazy outline without executing scripts', () => {
    const result = analyzeDocument(`
      <main id="main-content"><div id="route-root">Loading</div></main>
      <script id="studyhtml-route-manifest" type="application/json">
      {
        "version": 1,
        "initialRouteId": "chapter-1",
        "rootSelector": "#main-content",
        "items": [
          { "id": "unit-1", "routeId": "chapter-1", "title": "第一章", "level": 1, "targetId": "section-1" },
          { "id": "unit-2", "routeId": "chapter-2", "title": "第二节", "level": 2, "targetId": "section-2" }
        ]
      }
      </script>
      <script>window.__routeScriptExecuted = true;</script>
    `);

    expect(result.adapter).toBe('routed');
    expect(result.outline).toEqual([
      { id: 'unit-1', routeId: 'chapter-1', targetId: 'section-1', text: '第一章', level: 1 },
      { id: 'unit-2', routeId: 'chapter-2', targetId: 'section-2', text: '第二节', level: 2 },
    ]);
    expect(result.adapterPlan.routing).toEqual({
      version: 1,
      initialRouteId: 'chapter-1',
      rootSelector: '#main-content',
      items: result.outline,
    });
    const doc = new DOMParser().parseFromString(
      '<main id="main-content"></main><script id="studyhtml-route-manifest" type="application/json">{"version":1,"initialRouteId":"chapter-1","rootSelector":"#main-content","items":[{"id":"unit-1","routeId":"chapter-1","title":"第一章","level":1}]}</script>',
      'text/html',
    );
    expect(selectAdapter(doc)).toBeInstanceOf(RoutedHTMLAdapter);
  });

  it('rejects invalid declared route manifests instead of silently falling back', () => {
    const manifest = (value: unknown) => `
      <main id="main-content"></main>
      <script id="studyhtml-route-manifest" type="application/json">${JSON.stringify(value)}</script>
    `;
    const valid = {
      version: 1,
      initialRouteId: 'chapter-1',
      rootSelector: '#main-content',
      items: [{ id: 'unit-1', routeId: 'chapter-1', title: '第一章', level: 1 }],
    };
    const invalid = [
      { ...valid, version: 2 },
      { ...valid, initialRouteId: 'missing' },
      { ...valid, rootSelector: '#missing' },
      { ...valid, items: [] },
      { ...valid, items: [valid.items[0], valid.items[0]] },
      {
        ...valid,
        items: [
          valid.items[0],
          { id: 'unit-2', routeId: 'chapter-1', title: '重复路由', level: 1 },
        ],
      },
      { ...valid, items: [{ ...valid.items[0], id: 'bad/id' }] },
      { ...valid, items: [{ ...valid.items[0], level: 0 }] },
    ];

    for (const value of invalid) {
      expect(() => analyzeDocument(manifest(value))).toThrow(/路由|route/i);
    }
    expect(() => analyzeDocument(
      '<main id="main-content"></main><script id="studyhtml-route-manifest" type="application/json">{bad json</script>',
    )).toThrow(/路由|route|JSON/i);
  });

  it('keeps undeclared dynamic-looking HTML on the existing generic adapter', () => {
    const result = analyzeDocument('<main id="main-content"><h1>Ordinary</h1></main><script>renderLater();</script>');
    expect(result.adapter).toBe('generic');
    expect(result.adapterPlan.routing).toBeUndefined();
  });

  it('uses legacy knowledge-point cards as concise outline entries', () => {
    const result = analyzeDocument(`
      <h2 class="ch" id="ch1">第一章</h2>
      <section class="kp" id="k1">
        <div class="kp-h"><span class="kid">1.1</span><h3 class="kpt">成像系统</h3></div>
        <div class="kp-b"><p>很长的正文，不应该被放进目录。</p></div>
      </section>
    `);
    expect(result.outline).toEqual([
      { id: 'ch1', text: '第一章', level: 2 },
      { id: 'k1', text: '成像系统', level: 3 },
    ]);
  });

  it('reports demos, canvas, svg, and external resources', () => {
    const result = analyzeDocument(`
      <html><head><link rel="stylesheet" href="https://example.com/a.css"></head><body>
        <h1>Fixture</h1><div data-demo="demo"></div><canvas></canvas>
        <svg viewBox="0 0 10 10"></svg><img src="/local.png">
      </body></html>
    `);
    expect(result.demos).toEqual(['demo']);
    expect(result.stats).toMatchObject({ canvases: 1, svgs: 1, demos: 1 });
    expect(result.externalResources).toEqual(
      expect.arrayContaining([
        { url: 'https://example.com/a.css', kind: 'style' },
        { url: '/local.png', kind: 'image' },
      ]),
    );
  });

  it('does not mistake JavaScript url() text for a stylesheet resource', () => {
    const result = analyzeDocument(
      '<script>var source = "url(https://example.example/not-a-style.css)";</script><p>Text</p>',
    );
    expect(result.externalResources).toEqual([]);
  });

  it('extracts embedded legacy state without executing it', () => {
    const result = analyzeDocument(`
      <script id="embedded-notebook-state" type="application/json">{"version":1,"strokes":[]}</script>
      <h1>Legacy export</h1>
    `);
    expect(result.legacyState).toMatchObject({ version: 1, strokes: [] });
  });

  it('builds a deterministic standard adapter plan and prepares marked anchors', () => {
    const doc = new DOMParser().parseFromString(
      '<main data-study-root><section data-study-chapter>Chapter</section><div data-study-block>Block</div></main>',
      'text/html',
    );
    const adapter = selectAdapter(doc);
    expect(adapter).toBeInstanceOf(StandardAdapter);
    const plan = adapter.analyze(doc);
    expect(plan).toMatchObject({
      adapter: 'standard',
      rootSelector: '[data-study-root]',
      annotationMode: 'anchored',
    });
    expect(plan.outline.map((item) => item.text)).toEqual(['Chapter', 'Block']);
    expect(plan.outline.every((item) => item.id.startsWith('studyhtml-standard-'))).toBe(true);

    const copy = new DOMParser().parseFromString(doc.documentElement.outerHTML, 'text/html');
    adapter.prepare(copy, plan);
    expect([...copy.querySelectorAll('[data-study-chapter], [data-study-block]')].map((item) => item.id)).toEqual(
      plan.outline.map((item) => item.id),
    );
  });

  it('uses marked standard headings instead of whole chapter body text', () => {
    const result = analyzeDocument(`
      <main data-study-root>
        <section data-study-chapter="one" data-study-level="1">
          <h2>Concise Chapter</h2>
          <div data-study-block="body"><p>Long body text must stay out of the outline.</p></div>
        </section>
      </main>
    `);
    expect(result.outline).toEqual([
      { id: 'studyhtml-standard-1', text: 'Concise Chapter', level: 1 },
      { id: 'studyhtml-standard-2', text: 'Long body text must stay out of the outline.', level: 2 },
    ]);
  });

  it('reassigns duplicate source ids before building outline and anchors', () => {
    const result = analyzeDocument(`
      <main data-study-root>
        <h2 id="duplicate">First</h2>
        <h2 id="duplicate">Second</h2>
        <p id="duplicate">Body</p>
      </main>
    `);
    const ids = result.outline.map((item) => item.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids[0]).toBe('duplicate');
    expect(ids[1]).not.toBe('duplicate');
  });

  it('selects generic and legacy roots by explicit priority', () => {
    const generic = analyzeDocument('<article><h1>Article first</h1></article><main><h1>Main second</h1></main>');
    expect(generic.adapterPlan.rootSelector).toBe('main');

    const legacy = analyzeDocument(`
      <article><h1>Article first</h1></article>
      <main><div class="page"><section class="kp" id="k1"><div class="kp-b"><p>Legacy</p></div></section></div></main>
    `);
    expect(legacy.adapterPlan.rootSelector).toBe('main .page');
  });

  it('recognizes generic headings and uses fixed-region fallback for complex unstructured HTML', () => {
    const generic = new DOMParser().parseFromString('<article><h2>Section</h2><p>Text</p></article>', 'text/html');
    expect(selectAdapter(generic)).toBeInstanceOf(GenericHTMLAdapter);
    expect(selectAdapter(generic).analyze(generic)).toMatchObject({
      adapter: 'generic',
      annotationMode: 'anchored',
      outline: [{ text: 'Section', level: 2 }],
    });

    const complex = new DOMParser().parseFromString(
      `<body>${Array.from({ length: 12 }, (_, index) => `<div class="tile" style="position:absolute;left:${index}px">Tile ${index}</div>`).join('')}</body>`,
      'text/html',
    );
    expect(selectAdapter(complex).analyze(complex)).toMatchObject({
      adapter: 'generic',
      annotationMode: 'region',
      outline: [],
    });
    expect(selectAdapter(complex).analyze(complex).compatibilityNotes.length).toBeGreaterThan(0);
  });

  it('keeps legacy detection and concise knowledge-point text in its adapter plan', () => {
    const doc = new DOMParser().parseFromString(
      '<section class="kp" id="k1"><div class="kp-h"><h3 class="kpt">Knowledge point</h3></div><div class="kp-b"><p>Body</p></div></section>',
      'text/html',
    );
    expect(selectAdapter(doc)).toBeInstanceOf(LegacyNotebookAdapter);
    expect(selectAdapter(doc).analyze(doc).outline).toEqual([{ id: 'k1', text: 'Knowledge point', level: 3 }]);
  });
});

describe('routed document analysis', () => {
  const fixture = readFileSync(resolve('tests/fixtures/routed.html'), 'utf8');
  const expectedOutline = [
    {
      id: 'unit-chapter-1',
      text: '第一章：动态渲染',
      level: 1,
      routeId: 'chapter-1',
      targetId: 'chapter-1-content',
    },
    {
      id: 'unit-chapter-2',
      text: '第二章：稳定锚点',
      level: 1,
      routeId: 'chapter-2',
      targetId: 'chapter-2-content',
    },
    {
      id: 'unit-chapter-3',
      text: '第三章：局部交互',
      level: 1,
      routeId: 'chapter-3',
      targetId: 'chapter-3-content',
    },
  ];

  function manifest(overrides: Record<string, unknown> = {}): Record<string, unknown> {
    return {
      version: 1,
      initialRouteId: 'chapter-1',
      rootSelector: '#main-content',
      items: [
        { id: 'unit-chapter-1', routeId: 'chapter-1', title: '第一章', level: 1, targetId: 'chapter-1-content' },
      ],
      ...overrides,
    };
  }

  function routedHtml(value: unknown, root = '<main id="main-content"><p>初始正文</p></main>'): string {
    return `<!doctype html><html><body>${root}<script id="studyhtml-route-manifest" type="application/json">${JSON.stringify(value)}</script></body></html>`;
  }

  it('prefers an explicit route manifest and reads routes whose chapter DOM is absent', () => {
    const doc = new DOMParser().parseFromString(fixture, 'text/html');
    expect(doc.getElementById('chapter-1-content')).toBeNull();

    const adapter = selectAdapter(doc);
    expect(adapter.id).toBe('routed');
    const plan = adapter.analyze(doc);
    expect(plan).toMatchObject({
      adapter: 'routed',
      rootSelector: '#main-content',
      annotationMode: 'anchored',
      routing: { version: 1, initialRouteId: 'chapter-1' },
    });
    expect(plan.outline).toEqual(expectedOutline);
    expect(analyzeDocument(fixture).outline).toEqual(expectedOutline);
  });

  it('takes priority over standard and legacy markers when a route manifest is declared', () => {
    const root = '<main id="main-content" data-study-root><section class="kp" id="k1"><div class="kp-b"><p>Legacy</p></div></section></main>';
    const result = analyzeDocument(routedHtml(manifest(), root));
    expect(result.adapter).toBe('routed');
  });

  it('rejects malformed declared JSON instead of falling back to generic analysis', () => {
    const html = '<main id="main-content" data-study-root><h2>Fallback</h2></main><script id="studyhtml-route-manifest" type="application/json">{</script>';
    expect(() => analyzeDocument(html)).toThrow(/JSON/);
  });

  it('rejects a manifest node with the wrong element type or MIME type', () => {
    expect(() => analyzeDocument('<div id="studyhtml-route-manifest">{}</div>')).toThrow(/script/);
    expect(() => analyzeDocument('<script id="studyhtml-route-manifest" type="text/plain">{}</script>')).toThrow(/application\/json/);
  });

  it('rejects unsupported versions and unknown initial routes', () => {
    expect(() => analyzeDocument(routedHtml(manifest({ version: 2 })))).toThrow(/version/);
    expect(() => analyzeDocument(routedHtml(manifest({ initialRouteId: 'missing' })))).toThrow(/initialRouteId/);
  });

  it('rejects invalid, duplicate, and overlong route identifiers', () => {
    const invalidId = manifest({ items: [{ id: '-bad', routeId: 'chapter-1', title: '第一章', level: 1 }] });
    expect(() => analyzeDocument(routedHtml(invalidId))).toThrow(/id/);

    const duplicateId = manifest({
      items: [
        { id: 'unit-1', routeId: 'chapter-1', title: '第一章', level: 1 },
        { id: 'unit-1', routeId: 'chapter-2', title: '第二章', level: 1 },
      ],
    });
    expect(() => analyzeDocument(routedHtml(duplicateId))).toThrow(/唯一/);

    const duplicateRoute = manifest({
      items: [
        { id: 'unit-1', routeId: 'chapter-1', title: '第一章', level: 1 },
        { id: 'unit-2', routeId: 'chapter-1', title: '第二章', level: 1 },
      ],
    });
    expect(() => analyzeDocument(routedHtml(duplicateRoute))).toThrow(/唯一/);
    expect(() => analyzeDocument(routedHtml(manifest({ initialRouteId: `a${'b'.repeat(128)}` })))).toThrow(/initialRouteId/);
  });

  it('rejects invalid titles, levels, targets, and item counts', () => {
    expect(() => analyzeDocument(routedHtml(manifest({
      items: [{ id: 'unit-1', routeId: 'chapter-1', title: '  ', level: 1 }],
    })))).toThrow(/title/);
    expect(() => analyzeDocument(routedHtml(manifest({
      items: [{ id: 'unit-1', routeId: 'chapter-1', title: '第一章', level: 7 }],
    })))).toThrow(/level/);
    expect(() => analyzeDocument(routedHtml(manifest({
      items: [{ id: 'unit-1', routeId: 'chapter-1', title: '第一章', level: 1, targetId: 'bad target' }],
    })))).toThrow(/targetId/);
    expect(() => analyzeDocument(routedHtml(manifest({ items: [] })))).toThrow(/items/);
    expect(() => analyzeDocument(routedHtml(manifest({
      items: Array.from({ length: 501 }, (_, index) => ({
        id: `unit-${index}`,
        routeId: `chapter-${index}`,
        title: `第 ${index} 章`,
        level: 1,
      })),
    })))).toThrow(/500/);
  });

  it('requires one valid root container at import time', () => {
    expect(() => analyzeDocument(routedHtml(manifest({ rootSelector: '' })))).toThrow(/rootSelector/);
    expect(() => analyzeDocument(routedHtml(manifest({ rootSelector: '[' })))).toThrow(/选择器/);
    expect(() => analyzeDocument(routedHtml(manifest(), '<main id="other"></main>'))).toThrow(/根容器/);
    expect(() => analyzeDocument(routedHtml(manifest(), '<main id="main-content"></main><main id="main-content"></main>'))).toThrow(/唯一/);
  });

  it('enforces the same trimmed root selector length as the runtime protocol', () => {
    const selectorForLength = (length: number) => {
      const prefix = '#main-content[data-pad="';
      const suffix = '"]';
      return `${prefix}${'a'.repeat(length - prefix.length - suffix.length)}${suffix}`;
    };
    const rootForSelector = (selector: string) => {
      const padding = /data-pad="([^"]*)"/.exec(selector)?.[1] || '';
      return `<main id="main-content" data-pad="${padding}"></main>`;
    };
    const valid = selectorForLength(200);
    expect(() => analyzeDocument(routedHtml(manifest({ rootSelector: valid }), rootForSelector(valid)))).not.toThrow();
    const invalid = selectorForLength(201);
    expect(() => analyzeDocument(routedHtml(manifest({ rootSelector: invalid }), rootForSelector(invalid)))).toThrow(/rootSelector/);
  });

  it('prepares a routed document without requiring dynamically rendered target anchors', () => {
    const doc = new DOMParser().parseFromString(fixture, 'text/html');
    const adapter = selectAdapter(doc);
    const plan = adapter.analyze(doc);
    expect(() => adapter.prepare(doc, plan)).not.toThrow();
    expect(doc.getElementById('main-content')).not.toBeNull();
    expect(doc.getElementById('chapter-1-content')).toBeNull();
  });

  it('keeps the route plan in bootstrap after safe mode removes the manifest script', () => {
    const html = buildDocumentCopy(fixture, {
      interactive: false,
      runtimeSource: 'window.__runtime = true;',
      bootstrap: { sessionId: 's', documentId: 'd', revisionId: 'r' },
      nonce: 'test-nonce',
    });
    const copy = new DOMParser().parseFromString(html, 'text/html');
    const bootstrap = JSON.parse(copy.getElementById('studyhtml-bootstrap')?.textContent || '{}');
    expect(copy.getElementById('studyhtml-route-manifest')).toBeNull();
    expect(bootstrap.adapterPlan).toMatchObject({
      adapter: 'routed',
      routing: { version: 1, initialRouteId: 'chapter-1' },
    });
    expect(bootstrap.outline).toEqual(expectedOutline);
  });
});

describe('safe document copy', () => {
  const hostile = `
    <html><head><meta http-equiv="refresh" content="0;url=https://evil.example"></head><body>
      <h1>Hostile</h1><img src="x" onerror="window.__pwned = true">
      <a href="javascript:window.__pwned = true">link</a>
      <iframe src="https://evil.example"></iframe>
      <script>window.__pwned = true;</script>
    </body></html>
  `;

  it('removes active content in static mode and allows only the runtime nonce', () => {
    const html = buildDocumentCopy(hostile, {
      interactive: false,
      runtimeSource: 'window.__runtime = true;',
      bootstrap: { sessionId: 's', documentId: 'd', revisionId: 'r' },
      nonce: 'test-nonce',
    });
    expect(html).not.toContain('window.__pwned = true');
    expect(html).not.toContain('<iframe');
    expect(html).not.toContain('http-equiv="refresh"');
    expect(html).toContain("script-src 'nonce-test-nonce'");
    expect(html).toContain('nonce="test-nonce"');
  });

  it('preserves course scripts but removes the legacy notebook runtime in interactive mode', () => {
    const html = buildDocumentCopy(
      `
        <style id="notebook-enhancement-style">.nb-topbar{display:block}</style>
        <div class="nb-topbar">old toolbar</div>
        <script>window.courseDemo = true;</script>
        <script id="notebook-enhancement-script">window.oldNotebook = true;</script>
      `,
      {
        interactive: true,
        runtimeSource: 'window.__runtime = true;',
        bootstrap: { sessionId: 's', documentId: 'd', revisionId: 'r' },
        nonce: 'test-nonce',
      },
    );
    expect(html).toContain('window.courseDemo = true');
    expect(html).not.toContain('window.oldNotebook = true');
    expect(html).not.toContain('old toolbar');
    expect(html).not.toContain('notebook-enhancement-style');
    expect(html).toContain('studyhtml-bootstrap');
  });

  it('preserves JavaScript operators when serializing the document copy', () => {
    const html = buildDocumentCopy(
      '<script>if (true && false) { window.broken = true; }</script>',
      {
        interactive: true,
        runtimeSource: 'if (true && false) { window.runtimeBroken = true; }',
        bootstrap: { sessionId: 's', documentId: 'd', revisionId: 'r' },
        nonce: 'test-nonce',
      },
    );
    expect(html).toContain('true && false');
    expect(html).not.toContain('&amp;&amp;');
  });

  it('injects the adapter plan and prepared anchor ids into the document copy', () => {
    const source = '<main data-study-root><section data-study-chapter>Chapter</section></main>';
    const analysis = analyzeDocument(source);
    const html = buildDocumentCopy(source, {
      interactive: false,
      runtimeSource: 'window.__runtime = true;',
      bootstrap: { sessionId: 's', documentId: 'd', revisionId: 'r' },
      adapterPlan: analysis.adapterPlan,
      nonce: 'test-nonce',
    });
    expect(html).toContain(analysis.adapterPlan.outline[0].id);
    expect(html).toContain('"annotationMode":"anchored"');
    expect(html).toContain('"adapter":"standard"');
  });

  it('injects routed metadata without requiring lazy chapter bodies to exist', () => {
    const source = `
      <main id="main-content"><div id="route-root"></div></main>
      <script id="studyhtml-route-manifest" type="application/json">
      {"version":1,"initialRouteId":"chapter-1","rootSelector":"#main-content","items":[{"id":"unit-1","routeId":"chapter-1","title":"第一章","level":1,"targetId":"section-1"}]}
      </script>
    `;
    const analysis = analyzeDocument(source);
    const html = buildDocumentCopy(source, {
      interactive: true,
      runtimeSource: 'window.__runtime = true;',
      bootstrap: { sessionId: 's', documentId: 'd', revisionId: 'r' },
      adapterPlan: analysis.adapterPlan,
      nonce: 'test-nonce',
    });
    const parsed = new DOMParser().parseFromString(html, 'text/html');
    const bootstrap = JSON.parse(parsed.getElementById('studyhtml-bootstrap')!.textContent!);
    expect(bootstrap.adapterPlan.routing).toMatchObject({
      initialRouteId: 'chapter-1',
      rootSelector: '#main-content',
    });
    expect(html).not.toContain('id="section-1"');
  });

  it('reuses a prepared template while materializing fresh security tokens', () => {
    const parse = vi.spyOn(DOMParser.prototype, 'parseFromString');
    const source = '<main><h1>Cached document</h1><p>Body</p></main>';
    const first = buildDocumentCopy(source, {
      interactive: false,
      runtimeSource: 'window.__runtime = true;',
      bootstrap: { sessionId: 'session-one', documentId: 'doc', revisionId: 'rev' },
      nonce: 'nonce-one',
      cacheKey: 'doc:rev:static',
    } as Parameters<typeof buildDocumentCopy>[1]);
    const second = buildDocumentCopy(source, {
      interactive: false,
      runtimeSource: 'window.__runtime = true;',
      bootstrap: { sessionId: 'session-two', documentId: 'doc', revisionId: 'rev' },
      nonce: 'nonce-two',
      cacheKey: 'doc:rev:static',
    } as Parameters<typeof buildDocumentCopy>[1]);

    expect(parse).toHaveBeenCalledTimes(1);
    expect(first).toContain('session-one');
    expect(first).toContain('nonce-one');
    expect(second).toContain('session-two');
    expect(second).toContain('nonce-two');
    expect(second).not.toContain('session-one');
    expect(second).not.toContain('nonce-one');
    parse.mockRestore();
  });
});
