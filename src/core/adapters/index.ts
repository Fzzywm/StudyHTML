import { GenericHTMLAdapter } from './generic';
import { LegacyNotebookAdapter } from './legacy';
import { RoutedHTMLAdapter } from './routed';
import { StandardAdapter } from './standard';
import type { AdapterPlan, DocumentAdapter } from './types';

export * from './types';
export { GenericHTMLAdapter, LegacyNotebookAdapter, RoutedHTMLAdapter, StandardAdapter };

const adapters: DocumentAdapter[] = [
  new RoutedHTMLAdapter(),
  new StandardAdapter(),
  new LegacyNotebookAdapter(),
  new GenericHTMLAdapter(),
];

export function selectAdapter(doc: Document): DocumentAdapter {
  return adapters.find((adapter) => adapter.detect(doc)) || new GenericHTMLAdapter();
}

export function prepareDocument(doc: Document, plan: AdapterPlan): void {
  const adapter = adapters.find((candidate) => candidate.id === plan.adapter) || new GenericHTMLAdapter();
  adapter.prepare(doc, plan);
}
