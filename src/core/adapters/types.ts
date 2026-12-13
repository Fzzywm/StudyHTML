import type { OutlineItem, StudyDocument } from '../types';

export type AdapterKind = StudyDocument['adapter'];
export type AnnotationMode = 'anchored' | 'region';

export interface RoutedPlanMetadata {
  version: 1;
  initialRouteId: string;
  rootSelector: string;
  items: OutlineItem[];
}

export interface AdapterPlan {
  adapter: AdapterKind;
  rootSelector: string;
  outlineSelector: string;
  anchorSelector: string;
  annotationMode: AnnotationMode;
  compatibilityNotes: string[];
  outline: OutlineItem[];
  routing?: RoutedPlanMetadata;
}

export interface DocumentAdapter {
  readonly id: AdapterKind;
  detect(doc: Document): boolean;
  analyze(doc: Document): AdapterPlan;
  prepare(doc: Document, plan: AdapterPlan): void;
}
