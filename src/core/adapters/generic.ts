import { BaseAdapter, buildOutline } from './shared';
import type { AdapterPlan } from './types';

export class GenericHTMLAdapter extends BaseAdapter {
  readonly id = 'generic' as const;

  detect(): boolean {
    return true;
  }

  analyze(doc: Document): AdapterPlan {
    const rootSelector = doc.querySelector('main')
      ? 'main'
      : doc.querySelector('article')
        ? 'article'
        : doc.querySelector('.page')
          ? '.page'
          : 'body';
    const semanticRoot = rootSelector !== 'body';
    const headingCount = doc.querySelectorAll('h1, h2, h3, h4, h5, h6').length;
    const bodyChildren = doc.body ? [...doc.body.children].length : 0;
    const region = !semanticRoot && (headingCount === 0 || bodyChildren > 10);
    const outlineSelector = headingCount > 0 ? 'h1, h2, h3, h4, h5, h6' : '';
    return {
      adapter: this.id,
      rootSelector,
      outlineSelector,
      anchorSelector: 'section, article, p, li, table, .demo, figure, h1, h2, h3, h4, h5, h6',
      annotationMode: region ? 'region' : 'anchored',
      compatibilityNotes: region
        ? ['此页面缺少可靠的语义结构，正文批注使用固定布局区域；字体、宽度或内容变化可能让批注偏移。独立笔记页不受影响。']
        : [],
      outline: buildOutline(doc, outlineSelector, 'studyhtml-generic'),
    };
  }
}
