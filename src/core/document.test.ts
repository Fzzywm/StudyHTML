import { describe, expect, it, vi } from 'vitest';
import { analyzeDocument, buildDocumentCopy } from './document';
import { GenericHTMLAdapter, LegacyNotebookAdapter, StandardAdapter, selectAdapter } from './adapters';

describe('document analysis', () => {
  it('detects standard, generic, and legacy adapters', () => {
    expect(analyzeDocument('<main data-study-root><h2>Standard</h2></main>').adapter).toBe('standard');
    expect(analyzeDocument('<article><h1>Generic</h1><p>Text</p></article>').adapter).toBe('generic');
    expect(
      analyzeDocument('<section class="kp" id="k1"><div class="kp-b"><p>Legacy</p></div></section>').adapter,
    ).toBe('legacy');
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
