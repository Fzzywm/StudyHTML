import type {
  DocumentAnalysis,
  ExternalResource,
  LegacyState,
  OutlineItem,
  StudyDocument,
} from './types';
import { prepareDocument, selectAdapter, type AdapterPlan } from './adapters';

const RUNTIME_UI_SELECTOR = [
  '.nb-topbar',
  '.nb-notes',
  '.nb-scrim',
  '.nb-modal',
  '.nb-resume',
  '.nb-touch-hint',
  '.nb-filter-banner',
  '.nb-study-tools',
  '.annotation-layer',
  '.nb-note-layer',
  '[data-nb-restore-input]',
  '#embedded-notebook-state',
].join(',');

function parse(html: string): Document {
  return new DOMParser().parseFromString(html, 'text/html');
}

function isLocalUrl(value: string): boolean {
  const url = value.trim();
  return (
    !url ||
    url.startsWith('#') ||
    url.startsWith('data:') ||
    url.startsWith('blob:') ||
    url.startsWith('http://www.w3.org/') ||
    url.startsWith('https://www.w3.org/')
  );
}

function resourceKind(element: Element): ExternalResource['kind'] {
  const tag = element.tagName.toLowerCase();
  if (tag === 'script') return 'script';
  if (tag === 'link') return 'style';
  if (tag === 'img' || tag === 'image') return 'image';
  if (tag === 'video' || tag === 'audio' || tag === 'source') return 'media';
  if (tag === 'iframe' || tag === 'frame') return 'frame';
  return 'other';
}

function collectExternalResources(doc: Document): ExternalResource[] {
  const found = new Map<string, ExternalResource>();
  doc.querySelectorAll('[src],[href],[poster],[data]').forEach((element) => {
    for (const attribute of ['src', 'href', 'poster', 'data']) {
      const value = element.getAttribute(attribute);
      if (!value || isLocalUrl(value)) continue;
      const key = `${resourceKind(element)}:${value}`;
      found.set(key, { url: value, kind: resourceKind(element) });
    }
  });
  const stylesheets = [
    ...Array.from(doc.querySelectorAll('style'), (element) => element.textContent || ''),
    ...Array.from(doc.querySelectorAll('[style]'), (element) => element.getAttribute('style') || ''),
  ];
  for (const stylesheet of stylesheets) {
    const cssUrls = stylesheet.matchAll(/(?:url\(\s*["']?([^"')]+)["']?\s*\)|@import\s+["']([^"']+)["'])/gi);
    for (const match of cssUrls) {
      const value = (match[1] || match[2] || '').trim();
      if (!value || isLocalUrl(value)) continue;
      found.set(`style:${value}`, { url: value, kind: 'style' });
    }
  }
  return [...found.values()];
}

function readLegacyState(doc: Document): LegacyState | null {
  const node = doc.querySelector('#embedded-notebook-state');
  if (!node?.textContent) return null;
  try {
    const value = JSON.parse(node.textContent) as LegacyState;
    return value && value.version === 1 ? value : null;
  } catch {
    return null;
  }
}

export function analyzeDocument(html: string): DocumentAnalysis {
  if (!html.trim()) throw new Error('HTML 文件为空');
  const doc = parse(html);
  const adapter = selectAdapter(doc);
  const adapterPlan = adapter.analyze(doc);
  const title =
    doc.querySelector('title')?.textContent?.trim() ||
    doc.querySelector('h1')?.textContent?.trim() ||
    '未命名资料';
  return {
    title,
    adapter: adapterPlan.adapter,
    adapterPlan,
    outline: adapterPlan.outline,
    legacyKpIds: [...doc.querySelectorAll('.kp[id]')].map((element) => element.id),
    demos: [...doc.querySelectorAll('[data-demo]')].map((element) => element.getAttribute('data-demo') || ''),
    externalResources: collectExternalResources(doc),
    stats: {
      headings: doc.querySelectorAll('h1,h2,h3,h4,h5,h6').length,
      demos: doc.querySelectorAll('[data-demo]').length,
      canvases: doc.querySelectorAll('canvas').length,
      svgs: doc.querySelectorAll('svg').length,
      scripts: doc.querySelectorAll('script').length,
    },
    legacyState: readLegacyState(doc),
  };
}

function removeLegacyRuntime(doc: Document): void {
  doc.querySelectorAll('#notebook-enhancement-script, #notebook-enhancement-style').forEach((node) => node.remove());
  doc.querySelectorAll(RUNTIME_UI_SELECTOR).forEach((node) => node.remove());
  doc.querySelectorAll('[data-ann-anchor]').forEach((node) => node.removeAttribute('data-ann-anchor'));
  doc.querySelectorAll('body').forEach((body) => {
    [...body.classList]
      .filter((name) => name.startsWith('nb-'))
      .forEach((name) => body.classList.remove(name));
    body.removeAttribute('data-mode');
  });
  const html = doc.documentElement;
  if (html.getAttribute('style')?.includes('--nb-')) html.removeAttribute('style');
}

function sanitizeStatic(doc: Document): void {
  doc
    .querySelectorAll('script, iframe, frame, object, embed, base, link[rel="stylesheet"], meta[http-equiv]')
    .forEach((node) => node.remove());
  doc.querySelectorAll('*').forEach((element) => {
    for (const attribute of [...element.attributes]) {
      const name = attribute.name.toLowerCase();
      const value = attribute.value.trim();
      if (name.startsWith('on') || name === 'srcdoc') {
        element.removeAttribute(attribute.name);
      } else if (
        (name === 'href' || name === 'src' || name === 'xlink:href' || name === 'action' || name === 'formaction') &&
        /^\s*javascript:/i.test(value)
      ) {
        element.removeAttribute(attribute.name);
      }
    }
  });
  doc.querySelectorAll('a[href], area[href]').forEach((element) => {
    const href = element.getAttribute('href')?.trim() || '';
    if (!href.startsWith('#')) element.removeAttribute('href');
  });
}

function deferLargeInlineMathJax(doc: Document): void {
  doc.querySelectorAll('script').forEach((script) => {
    const source = script.textContent || '';
    const type = (script.getAttribute('type') || '').toLowerCase();
    if (
      source.length < 100 * 1024 ||
      !/MathJax/i.test(source) ||
      (type && !['text/javascript', 'application/javascript'].includes(type))
    ) return;
    script.setAttribute('data-studyhtml-deferred-script', '');
    script.setAttribute('data-studyhtml-original-type', type);
    script.type = 'text/plain';
  });
}

function cspFor(interactive: boolean, nonce: string): string {
  const scriptSource = interactive ? "script-src 'unsafe-inline'" : `script-src 'nonce-${nonce}'`;
  return [
    "default-src 'none'",
    scriptSource,
    "style-src 'unsafe-inline'",
    "img-src data: blob:",
    "font-src data:",
    "media-src data: blob:",
    "connect-src 'none'",
    "object-src 'none'",
    "frame-src 'none'",
    "worker-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
  ].join('; ');
}

export interface BuildDocumentCopyOptions {
  interactive: boolean;
  runtimeSource: string;
  bootstrap: Record<string, unknown>;
  nonce: string;
  adapterPlan?: AdapterPlan;
  cacheKey?: string;
}

interface PreparedTemplate {
  source: string;
  document: Document;
  adapterPlan: AdapterPlan;
}

const preparedTemplates = new Map<string, PreparedTemplate>();
const PREPARED_TEMPLATE_LIMIT = 4;

function prepareTemplate(html: string, options: BuildDocumentCopyOptions): PreparedTemplate {
  const cached = options.cacheKey ? preparedTemplates.get(options.cacheKey) : undefined;
  if (cached?.source === html) {
    preparedTemplates.delete(options.cacheKey!);
    preparedTemplates.set(options.cacheKey!, cached);
    return cached;
  }

  const doc = parse(html);
  removeLegacyRuntime(doc);
  const adapterPlan = options.adapterPlan || selectAdapter(doc).analyze(doc);
  prepareDocument(doc, adapterPlan);
  doc.querySelectorAll('meta[http-equiv="Content-Security-Policy"]').forEach((node) => node.remove());
  if (!options.interactive) sanitizeStatic(doc);
  else deferLargeInlineMathJax(doc);
  const prepared = { source: html, document: doc, adapterPlan };
  if (options.cacheKey) {
    preparedTemplates.delete(options.cacheKey);
    preparedTemplates.set(options.cacheKey, prepared);
    while (preparedTemplates.size > PREPARED_TEMPLATE_LIMIT) {
      const oldestKey = preparedTemplates.keys().next().value;
      if (oldestKey === undefined) break;
      preparedTemplates.delete(oldestKey);
    }
  }
  return prepared;
}

export function buildDocumentCopy(html: string, options: BuildDocumentCopyOptions): string {
  const prepared = prepareTemplate(html, options);
  const doc = prepared.document.cloneNode(true) as Document;
  const adapterPlan = prepared.adapterPlan;

  const csp = doc.createElement('meta');
  csp.setAttribute('http-equiv', 'Content-Security-Policy');
  csp.setAttribute('content', cspFor(options.interactive, options.nonce));
  doc.head.prepend(csp);

  const bootstrapScript = doc.createElement('script');
  bootstrapScript.type = 'application/json';
  bootstrapScript.id = 'studyhtml-bootstrap';
  const bootstrap = {
    ...options.bootstrap,
    adapterPlan,
    outline: adapterPlan.outline,
  };
  bootstrapScript.textContent = JSON.stringify(bootstrap).replace(/</g, '\\u003c');
  doc.body.appendChild(bootstrapScript);

  // Chromium intentionally omits nonce attributes from outerHTML. Insert the
  // trusted runtime after serialization so static-mode CSP can authorize it.
  const runtimeToken = `__STUDYHTML_RUNTIME_${options.nonce}__`;
  doc.body.appendChild(doc.createTextNode(runtimeToken));
  const serialized = `<!DOCTYPE html>\n${doc.documentElement.outerHTML}`;
  return serialized.replace(
    runtimeToken,
    () => `<script nonce="${options.nonce}">${options.runtimeSource}</script>`,
  );
}
