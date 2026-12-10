import type { OutlineItem } from '../types';
import type { AdapterKind, AdapterPlan, DocumentAdapter } from './types';

export function normalizedText(value: string | null | undefined): string {
  return (value || '').replace(/\s+/g, ' ').trim();
}

function usedIds(doc: Document): Set<string> {
  return new Set([...doc.querySelectorAll('[id]')].map((element) => element.id));
}

function deduplicateIds(doc: Document): void {
  const reserved = usedIds(doc);
  const seen = new Set<string>();
  [...doc.querySelectorAll('[id]')].forEach((element) => {
    const current = element.id;
    if (!current) return;
    if (!seen.has(current)) {
      seen.add(current);
      return;
    }
    let suffix = 2;
    let candidate = `${current}-${suffix}`;
    while (reserved.has(candidate)) {
      suffix += 1;
      candidate = `${current}-${suffix}`;
    }
    element.id = candidate;
    reserved.add(candidate);
    seen.add(candidate);
  });
}

export function ensureStableId(
  element: Element,
  index: number,
  prefix: string,
  used: Set<string>,
): string {
  const existing = element.id || element.getAttribute('data-study-anchor') || '';
  if (existing) {
    element.id = existing;
    used.add(existing);
    return existing;
  }
  let candidate = `${prefix}-${index + 1}`;
  let suffix = 2;
  while (used.has(candidate) || element.ownerDocument.getElementById(candidate)) {
    candidate = `${prefix}-${index + 1}-${suffix}`;
    suffix += 1;
  }
  element.id = candidate;
  used.add(candidate);
  return candidate;
}

export function buildOutline(
  doc: Document,
  selector: string,
  prefix: string,
  legacy = false,
): OutlineItem[] {
  if (!selector) return [];
  deduplicateIds(doc);
  const used = usedIds(doc);
  return [...doc.querySelectorAll(selector)].slice(0, 500).map((element, index) => {
    const knowledgePoint = legacy && element.matches('.kp[id]');
    const textSource = knowledgePoint
      ? element.querySelector('.kpt') || element.querySelector('.kp-h') || element
      : element;
    const declaredLevel = Number(element.getAttribute('data-study-level'));
    const level = knowledgePoint
      ? 3
      : Number.isFinite(declaredLevel) && declaredLevel > 0
        ? declaredLevel
        : Number(element.tagName.slice(1)) || 2;
    return {
      id: ensureStableId(element, index, prefix, used),
      text: normalizedText(textSource.textContent),
      level,
    };
  });
}

export function prepareAdapterPlan(doc: Document, plan: AdapterPlan): void {
  deduplicateIds(doc);
  if (plan.outlineSelector) {
    const elements = [...doc.querySelectorAll(plan.outlineSelector)].slice(0, 500);
    elements.forEach((element, index) => {
      const item = plan.outline[index];
      if (item && element.id !== item.id) element.id = item.id;
    });
  }
  if (plan.annotationMode === 'region' || !plan.anchorSelector) return;
  const used = usedIds(doc);
  [...doc.querySelectorAll(plan.anchorSelector)].slice(0, 5000).forEach((element, index) => {
    ensureStableId(element, index, `studyhtml-${plan.adapter}-anchor`, used);
  });
}

export abstract class BaseAdapter implements DocumentAdapter {
  abstract readonly id: AdapterKind;
  abstract detect(doc: Document): boolean;
  abstract analyze(doc: Document): AdapterPlan;

  prepare(doc: Document, plan: AdapterPlan): void {
    prepareAdapterPlan(doc, plan);
  }
}
