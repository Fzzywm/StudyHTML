import { BaseAdapter, buildOutline } from './shared';
import type { AdapterPlan } from './types';

export class LegacyNotebookAdapter extends BaseAdapter {
  readonly id = 'legacy' as const;

  detect(doc: Document): boolean {
    return Boolean(doc.querySelector('.kp[id] > .kp-b') || doc.querySelector('#notebook-enhancement-script'));
  }

  analyze(doc: Document): AdapterPlan {
    const outlineSelector = 'h1, h2.ch, .kp[id]';
    const rootSelector = doc.querySelector('main .page')
      ? 'main .page'
      : doc.querySelector('main')
        ? 'main'
        : doc.querySelector('article')
          ? 'article'
          : 'body';
    return {
      adapter: this.id,
      rootSelector,
      outlineSelector,
      anchorSelector: '.kp-b, section, article, p, li, table, .demo, figure',
      annotationMode: 'anchored',
      compatibilityNotes: [],
      outline: buildOutline(doc, outlineSelector, 'studyhtml-legacy', true),
    };
  }
}
