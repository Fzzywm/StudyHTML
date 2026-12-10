import { BaseAdapter, buildOutline, normalizedText } from './shared';
import type { AdapterPlan } from './types';

export class StandardAdapter extends BaseAdapter {
  readonly id = 'standard' as const;

  detect(doc: Document): boolean {
    return Boolean(doc.querySelector('[data-study-root]'));
  }

  analyze(doc: Document): AdapterPlan {
    const marked = Boolean(doc.querySelector('[data-study-chapter], [data-study-block]'));
    const outlineSelector = marked
      ? '[data-study-chapter], [data-study-block]'
      : 'h1, h2, h3, h4, h5, h6';
    const outline = buildOutline(doc, outlineSelector, 'studyhtml-standard').map((item, index) => {
      const element = doc.querySelectorAll(outlineSelector)[index];
      const label = element?.getAttribute('data-study-label')
        || element?.querySelector('h1, h2, h3, h4, h5, h6')?.textContent
        || element?.textContent;
      return { ...item, text: normalizedText(label) };
    });
    return {
      adapter: this.id,
      rootSelector: '[data-study-root]',
      outlineSelector,
      anchorSelector: '[data-study-block], [data-study-chapter], section, article, p, li, table, .demo, figure',
      annotationMode: 'anchored',
      compatibilityNotes: [],
      outline,
    };
  }
}
