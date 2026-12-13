import { normalizedText } from './shared';
import type { AdapterPlan, DocumentAdapter, RoutedPlanMetadata } from './types';
import type { OutlineItem } from '../types';

const MANIFEST_ID = 'studyhtml-route-manifest';
const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;
const MAX_ITEMS = 500;

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function validId(value: unknown): value is string {
  return typeof value === 'string' && ID_PATTERN.test(value);
}

function routeError(message: string): Error {
  return new Error(`动态路由清单无效：${message}`);
}

function readManifest(doc: Document): unknown {
  const nodes = doc.querySelectorAll(`#${MANIFEST_ID}`);
  if (!nodes.length) throw routeError('缺少路由清单。');
  if (nodes.length !== 1) throw routeError('路由清单节点必须唯一。');
  const node = nodes[0];
  if (node.tagName.toLowerCase() !== 'script') throw routeError('路由清单必须是 script 节点。');
  if ((node.getAttribute('type') || '').toLowerCase() !== 'application/json') {
    throw routeError('路由清单 type 必须为 application/json。');
  }
  const source = node.textContent || '';
  if (!source.trim()) throw routeError('路由清单 JSON 不能为空。');
  try {
    return JSON.parse(source) as unknown;
  } catch {
    throw routeError('JSON 无法解析。');
  }
}

function parseRouting(doc: Document): RoutedPlanMetadata {
  const value = readManifest(doc);
  if (!isRecord(value)) throw routeError('根节点必须是对象。');
  if (value.version !== 1) throw routeError('version 必须为 1。');

  const initialRouteId = value.initialRouteId;
  if (!validId(initialRouteId)) throw routeError('initialRouteId 格式无效。');
  const rootSelector = value.rootSelector;
  if (typeof rootSelector !== 'string' || !rootSelector.trim() || rootSelector.trim().length > 200) {
    throw routeError('rootSelector 必须为 1 到 200 个字符的 CSS 选择器。');
  }
  let roots: NodeListOf<Element>;
  try {
    roots = doc.querySelectorAll(rootSelector);
  } catch {
    throw routeError('rootSelector 不是有效的 CSS 选择器。');
  }
  if (roots.length !== 1) throw routeError('rootSelector 必须唯一匹配一个根容器。');

  if (!Array.isArray(value.items)) throw routeError('items 必须是数组。');
  if (value.items.length < 1 || value.items.length > MAX_ITEMS) {
    throw routeError(`items 必须包含 1 到 ${MAX_ITEMS} 项。`);
  }

  const ids = new Set<string>();
  const routeIds = new Set<string>();
  const outline: OutlineItem[] = value.items.map((raw, index) => {
    if (!isRecord(raw)) throw routeError(`items[${index}] 必须是对象。`);
    const id = raw.id;
    const routeId = raw.routeId;
    const title = raw.title;
    const level = raw.level;
    const targetId = raw.targetId;
    if (!validId(id)) throw routeError(`items[${index}].id 格式无效。`);
    if (!validId(routeId)) throw routeError(`items[${index}].routeId 格式无效。`);
    if (ids.has(id)) throw routeError(`学习单元 id 必须唯一：${id}。`);
    if (routeIds.has(routeId)) throw routeError(`routeId 必须唯一：${routeId}。`);
    if (typeof title !== 'string' || !normalizedText(title)) {
      throw routeError(`items[${index}].title 不能为空。`);
    }
    if (!Number.isInteger(level) || Number(level) < 1 || Number(level) > 6) {
      throw routeError(`items[${index}].level 必须是 1 到 6 的整数。`);
    }
    if (targetId !== undefined && !validId(targetId)) {
      throw routeError(`items[${index}].targetId 格式无效。`);
    }
    ids.add(id);
    routeIds.add(routeId);
    return {
      id,
      text: normalizedText(title),
      level: Number(level),
      routeId,
      ...(targetId === undefined ? {} : { targetId }),
    };
  });

  if (!routeIds.has(initialRouteId)) {
    throw routeError('initialRouteId 必须精确匹配一个 routeId。');
  }
  return {
    version: 1,
    initialRouteId,
    rootSelector: rootSelector.trim(),
    items: outline,
  };
}

export class RoutedHTMLAdapter implements DocumentAdapter {
  readonly id = 'routed' as const;

  detect(doc: Document): boolean {
    return Boolean(doc.querySelector(`#${MANIFEST_ID}`));
  }

  analyze(doc: Document): AdapterPlan {
    const routing = parseRouting(doc);
    return {
      adapter: this.id,
      rootSelector: routing.rootSelector,
      outlineSelector: '',
      anchorSelector: '[id]',
      annotationMode: 'anchored',
      compatibilityNotes: ['动态路由教材需要交互模式；安全模式仅展示目录，不执行路由导航。'],
      outline: routing.items,
      routing,
    };
  }

  prepare(doc: Document, plan: AdapterPlan): void {
    const routing = plan.routing;
    if (!routing) throw routeError('适配计划缺少 routing 元数据。');
    let roots: NodeListOf<Element>;
    try {
      roots = doc.querySelectorAll(routing.rootSelector);
    } catch {
      throw routeError('rootSelector 不是有效的 CSS 选择器。');
    }
    if (roots.length !== 1) throw routeError('rootSelector 必须唯一匹配一个根容器。');
  }
}
