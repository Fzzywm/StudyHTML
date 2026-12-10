import type { LegacyState, StudyDocument } from './types';

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function finiteInRange(value: unknown, min: number, max: number): boolean {
  return typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max;
}

function invalid(message: string): never {
  throw new Error(message);
}

export function parseLegacyJson(text: string): LegacyState {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return invalid('JSON 格式无效。');
  }
  if (!isRecord(value) || value.version !== 1) return invalid('只支持版本 1 的旧版笔记 JSON。');
  if (value.updatedAt !== undefined && (typeof value.updatedAt !== 'string' || Number.isNaN(Date.parse(value.updatedAt)))) {
    return invalid('旧版笔记的 updatedAt 时间无效。');
  }
  if (value.activeKpId !== undefined && value.activeKpId !== null && typeof value.activeKpId !== 'string') {
    return invalid('旧版笔记的 activeKpId 无效。');
  }
  if (value.settings !== undefined && !isRecord(value.settings)) return invalid('旧版笔记的 settings 无效。');
  if (value.learning !== undefined && !isRecord(value.learning)) return invalid('旧版笔记的 learning 无效。');
  if (value.strokes !== undefined && !Array.isArray(value.strokes)) return invalid('旧版笔记的 strokes 无效。');
  if (value.filter !== undefined && !['all', 'unmastered', 'favorite', 'review'].includes(String(value.filter))) {
    return invalid('旧版笔记的 filter 无效。');
  }

  if (value.progress !== undefined) {
    if (!isRecord(value.progress)) return invalid('旧版笔记的 progress 无效。');
    if (value.progress.kpId !== undefined && value.progress.kpId !== null && typeof value.progress.kpId !== 'string') {
      return invalid('旧版笔记的 progress.kpId 无效。');
    }
    if (!finiteInRange(value.progress.scrollY, 0, Number.MAX_SAFE_INTEGER)) {
      return invalid('旧版笔记的 progress.scrollY 无效。');
    }
    if (!finiteInRange(value.progress.ratio, 0, 1)) return invalid('旧版笔记的 progress.ratio 无效。');
    if (value.progress.offset !== undefined && !finiteInRange(value.progress.offset, 0, Number.MAX_SAFE_INTEGER)) {
      return invalid('旧版笔记的 progress.offset 无效。');
    }
  }

  const strokeIds = new Set<string>();
  for (const [index, stroke] of (value.strokes || []).entries()) {
    if (!isRecord(stroke)) return invalid(`第 ${index + 1} 条旧笔迹格式无效。`);
    if (typeof stroke.id !== 'string' || !stroke.id || strokeIds.has(stroke.id)) {
      return invalid(`第 ${index + 1} 条旧笔迹 id 缺失或重复。`);
    }
    strokeIds.add(stroke.id);
    if (typeof stroke.kpId !== 'string' || !stroke.kpId) return invalid(`第 ${index + 1} 条旧笔迹缺少 kpId。`);
    if (stroke.target !== 'body' && stroke.target !== 'note') return invalid(`第 ${index + 1} 条旧笔迹 target 无效。`);
    if (stroke.tool !== 'pen' && stroke.tool !== 'highlighter') return invalid(`第 ${index + 1} 条旧笔迹 tool 无效。`);
    if (typeof stroke.color !== 'string' || !/^#[0-9a-f]{6}$/i.test(stroke.color)) {
      return invalid(`第 ${index + 1} 条旧笔迹颜色无效。`);
    }
    if (!finiteInRange(stroke.size, 1, 24)) return invalid(`第 ${index + 1} 条旧笔迹笔宽无效。`);
    if (!finiteInRange(stroke.opacity, 0.05, 1)) return invalid(`第 ${index + 1} 条旧笔迹透明度无效。`);
    if (!Array.isArray(stroke.points) || stroke.points.length === 0) return invalid(`第 ${index + 1} 条旧笔迹没有采样点。`);
    for (const point of stroke.points) {
      if (
        !isRecord(point) ||
        !finiteInRange(point.x, 0, 1) ||
        !finiteInRange(point.y, 0, 1) ||
        !finiteInRange(point.pressure, 0, 1) ||
        typeof point.anchor !== 'string'
      ) {
        return invalid(`第 ${index + 1} 条旧笔迹包含无效采样点。`);
      }
    }
  }

  for (const [kpId, state] of Object.entries(value.learning || {})) {
    if (!kpId || !isRecord(state)) return invalid('旧版笔记的 learning 条目无效。');
    if (!['unknown', 'learning', 'mastered'].includes(String(state.mastery))) {
      return invalid(`知识点 ${kpId} 的掌握度无效。`);
    }
    if (state.favorite !== undefined && typeof state.favorite !== 'boolean') {
      return invalid(`知识点 ${kpId} 的收藏状态无效。`);
    }
    if (state.review !== undefined && typeof state.review !== 'boolean') {
      return invalid(`知识点 ${kpId} 的复习状态无效。`);
    }
  }

  return value as unknown as LegacyState;
}

export type LegacyJsonValidation =
  | { valid: true; identityKpIds: string[] }
  | { valid: false; error: string };

export function validateLegacyJsonForDocument(
  state: LegacyState,
  document: StudyDocument,
  knownKpIds: ReadonlySet<string>,
): LegacyJsonValidation {
  if (document.adapter !== 'legacy') {
    return { valid: false, error: '旧版 JSON 只能导入到 legacy 笔记本文档。' };
  }
  const references = new Set<string>();
  for (const stroke of state.strokes || []) {
    if (stroke.kpId) references.add(stroke.kpId);
  }
  for (const kpId of Object.keys(state.learning || {})) references.add(kpId);
  if (state.progress?.kpId) references.add(state.progress.kpId);
  if (state.activeKpId) references.add(state.activeKpId);
  if (references.size === 0) {
    return { valid: false, error: 'JSON 中没有可用于验证文档身份的知识点。' };
  }
  const missing = [...references].filter((kpId) => !knownKpIds.has(kpId));
  if (missing.length) {
    return { valid: false, error: `JSON 与所选文档不匹配，找不到知识点：${missing.join('、')}。` };
  }
  return { valid: true, identityKpIds: [...references] };
}
