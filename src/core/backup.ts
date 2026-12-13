import type {
  AnchorRecord,
  DocumentRevision,
  NotePage,
  ReadingProgress,
  RevisionRuntimeMetadata,
  SettingRecord,
  StudyDocument,
  StudyState,
  Stroke,
  TextNote,
} from './types';
import { studyStateSemanticKey } from './review';
import { hasValidRoutedBodyAnchor } from './routed-validation';

export const BACKUP_FORMAT = 'studyhtml-backup';
export const BACKUP_VERSION = 2;
export const BACKUP_VERSIONS = [1, BACKUP_VERSION] as const;
export type BackupVersion = typeof BACKUP_VERSIONS[number];
export const BACKUP_MAX_BYTES = 100 * 1024 * 1024;

export interface BackupData {
  documents: StudyDocument[];
  revisions: DocumentRevision[];
  anchors: AnchorRecord[];
  strokes: Stroke[];
  notePages: NotePage[];
  textNotes: TextNote[];
  studyStates: StudyState[];
  readingProgress: ReadingProgress[];
  settings: SettingRecord[];
}

export interface StudyHtmlBackup {
  format: typeof BACKUP_FORMAT;
  version: BackupVersion;
  appVersion: string;
  databaseVersion: number;
  exportedAt: string;
  data: BackupData;
}

export interface BackupConflictSummary {
  documents: number;
  revisions: number;
  anchors: number;
  strokes: number;
  notePages: number;
  textNotes: number;
  studyStates: number;
  readingProgress: number;
  settings: number;
  total: number;
}

type JsonRecord = Record<string, unknown>;

function fail(message: string): never {
  throw new Error(`备份校验失败：${message}`);
}

function record(value: unknown, label: string): JsonRecord {
  if (!value || typeof value !== 'object' || Array.isArray(value)) fail(`${label}必须是对象。`);
  return value as JsonRecord;
}

function string(value: unknown, label: string): string {
  if (typeof value !== 'string' || !value) fail(`${label}必须是非空字符串。`);
  return value;
}

function optionalString(value: unknown, label: string): string | undefined {
  if (value === undefined) return undefined;
  return string(value, label);
}

const ROUTE_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;

function optionalRouteId(value: unknown, label: string): string | undefined {
  const result = optionalString(value, label);
  if (result !== undefined && !ROUTE_ID_PATTERN.test(result)) fail(`${label}格式无效。`);
  return result;
}

function boolean(value: unknown, label: string): boolean {
  if (typeof value !== 'boolean') fail(`${label}必须是布尔值。`);
  return value;
}

function finite(value: unknown, label: string, min = 0): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < min) {
    fail(`${label}必须是大于等于 ${min} 的有限数值。`);
  }
  return value;
}

function integer(value: unknown, label: string, min = 0): number {
  const result = finite(value, label, min);
  if (!Number.isInteger(result)) fail(`${label}必须是整数。`);
  return result;
}

function date(value: unknown, label: string): string {
  const result = string(value, label);
  if (!Number.isFinite(Date.parse(result))) fail(`${label}不是有效时间。`);
  return result;
}

function optionalDate(value: unknown, label: string): string | undefined {
  return value === undefined ? undefined : date(value, label);
}

function array(value: unknown, label: string): unknown[] {
  if (!Array.isArray(value)) fail(`${label}必须是数组。`);
  return value;
}

function unique(records: Array<{ id: string }>, label: string): void {
  const ids = new Set<string>();
  for (const item of records) {
    if (ids.has(item.id)) fail(`${label}存在重复 ID：${item.id}`);
    ids.add(item.id);
  }
}

function validateDocument(value: unknown): StudyDocument {
  const item = record(value, 'documents 记录');
  const stats = record(item.stats, '文档统计');
  const externalResources = array(item.externalResources, '外部资源').map((resource) => {
    const entry = record(resource, '外部资源');
    const kind = string(entry.kind, '资源类型');
    if (!['script', 'style', 'image', 'media', 'frame', 'other'].includes(kind)) {
      fail('外部资源类型无效。');
    }
    return { url: string(entry.url, '资源地址'), kind: kind as StudyDocument['externalResources'][number]['kind'] };
  });
  const adapter = string(item.adapter, '适配器');
  const annotationMode = string(item.annotationMode, '批注模式');
  const trust = string(item.trust, '信任模式');
  if (!['standard', 'generic', 'legacy', 'routed'].includes(adapter)) fail('适配器无效。');
  if (!['anchored', 'region'].includes(annotationMode)) fail('批注模式无效。');
  if (!['static', 'interactive'].includes(trust)) fail('信任模式无效。');
  return {
    id: string(item.id, '文档 ID'),
    currentRevisionId: string(item.currentRevisionId, '当前版本 ID'),
    title: string(item.title, '文档标题'),
    fileName: string(item.fileName, '文件名'),
    size: finite(item.size, '文档大小'),
    hash: string(item.hash, '文档哈希'),
    importedAt: date(item.importedAt, '导入时间'),
    updatedAt: date(item.updatedAt, '更新时间'),
    adapter: adapter as StudyDocument['adapter'],
    annotationMode: annotationMode as StudyDocument['annotationMode'],
    course: string(item.course, '课程'),
    compatibilityNotes: array(item.compatibilityNotes, '兼容性说明').map((note) => string(note, '兼容性说明')),
    trust: trust as StudyDocument['trust'],
    externalResources,
    stats: {
      headings: integer(stats.headings, '标题数'),
      demos: integer(stats.demos, '演示数'),
      canvases: integer(stats.canvases, 'Canvas 数'),
      svgs: integer(stats.svgs, 'SVG 数'),
      scripts: integer(stats.scripts, '脚本数'),
    },
  };
}

function validateRevision(value: unknown): DocumentRevision {
  const item = record(value, 'revisions 记录');
  const metadata = item.metadata === undefined ? undefined : validateRevisionMetadata(item.metadata);
  return {
    id: string(item.id, '版本 ID'),
    documentId: string(item.documentId, '版本文档 ID'),
    hash: string(item.hash, '版本哈希'),
    html: string(item.html, '版本 HTML'),
    createdAt: date(item.createdAt, '版本时间'),
    sourceFileName: optionalString(item.sourceFileName, '版本文件名'),
    size: item.size === undefined ? undefined : finite(item.size, '版本大小'),
    metadata,
    notePageScopedIds: item.notePageScopedIds === undefined
      ? undefined
      : boolean(item.notePageScopedIds, '版本笔记页命名空间标记'),
  };
}

function validateRevisionMetadata(value: unknown): RevisionRuntimeMetadata {
  const item = record(value, '版本元数据');
  const adapter = string(item.adapter, '版本适配器');
  const annotationMode = string(item.annotationMode, '版本批注模式');
  const trust = string(item.trust, '版本信任模式');
  if (!['standard', 'generic', 'legacy', 'routed'].includes(adapter)) fail('版本适配器无效。');
  if (!['anchored', 'region'].includes(annotationMode)) fail('版本批注模式无效。');
  if (!['static', 'interactive'].includes(trust)) fail('版本信任模式无效。');
  const stats = record(item.stats, '版本统计');
  const externalResources = array(item.externalResources, '版本外部资源').map((resource) => {
    const entry = record(resource, '版本外部资源');
    const kind = string(entry.kind, '版本资源类型');
    if (!['script', 'style', 'image', 'media', 'frame', 'other'].includes(kind)) {
      fail('版本外部资源类型无效。');
    }
    return {
      url: string(entry.url, '版本资源地址'),
      kind: kind as RevisionRuntimeMetadata['externalResources'][number]['kind'],
    };
  });
  return {
    adapter: adapter as RevisionRuntimeMetadata['adapter'],
    annotationMode: annotationMode as RevisionRuntimeMetadata['annotationMode'],
    compatibilityNotes: array(item.compatibilityNotes, '版本兼容性说明')
      .map((note) => string(note, '版本兼容性说明')),
    trust: trust as RevisionRuntimeMetadata['trust'],
    externalResources,
    stats: {
      headings: integer(stats.headings, '版本标题数'),
      demos: integer(stats.demos, '版本演示数'),
      canvases: integer(stats.canvases, '版本 Canvas 数'),
      svgs: integer(stats.svgs, '版本 SVG 数'),
      scripts: integer(stats.scripts, '版本脚本数'),
    },
  };
}

function validateAnchor(value: unknown): AnchorRecord {
  const item = record(value, 'anchors 记录');
  return {
    id: string(item.id, '锚点 ID'),
    documentId: string(item.documentId, '锚点文档 ID'),
    revisionId: string(item.revisionId, '锚点版本 ID'),
    key: string(item.key, '锚点键'),
    label: string(item.label, '锚点标签'),
    selector: string(item.selector, '锚点选择器'),
  };
}

function validateStroke(value: unknown): Stroke {
  const item = record(value, 'strokes 记录');
  const surface = string(item.surface, '笔划表面');
  const coordinateSpace = string(item.coordinateSpace, '坐标空间');
  const tool = string(item.tool, '笔工具');
  const routeId = optionalRouteId(item.routeId, '笔划路由 ID');
  if (!['body', 'note'].includes(surface)) fail('笔划表面无效。');
  if (!['pen', 'highlighter'].includes(tool)) fail('笔工具无效。');
  if (surface === 'note' && routeId !== undefined) fail('笔记笔划不能单独绑定路由。');
  const bodySpaces = ['body-fixed-width-v1', 'body-anchor-relative-v2', 'body-region-fixed-v1', 'legacy-anchor-normalized-v1'];
  if (surface === 'body' && !bodySpaces.includes(coordinateSpace)) fail('正文笔划坐标空间无效。');
  if (surface === 'note' && coordinateSpace !== 'note-fixed-canvas-v1') fail('笔记笔划坐标空间无效。');
  if (surface === 'body' && item.notePageId !== undefined) fail('正文笔划不能绑定笔记页。');
  if (surface === 'note') string(item.notePageId, '笔记页 ID');
  const color = string(item.color, '笔划颜色');
  if (!/^#[0-9a-f]{6}$/i.test(color)) fail('笔划颜色无效。');
  const opacity = finite(item.opacity, '笔划透明度');
  if (opacity > 1) fail('笔划透明度不能超过 1。');
  const size = finite(item.size, '笔宽');
  if (size <= 0 || size > 24) fail('笔宽必须在 0 到 24 之间。');
  const points = array(item.points, '笔划采样点').map((point) => {
    const entry = record(point, '采样点');
    const pressure = finite(entry.pressure, '压感');
    if (pressure > 1) fail('压感不能超过 1。');
    return {
      x: finite(entry.x, '采样点 X'),
      y: finite(entry.y, '采样点 Y'),
      pressure,
      anchor: entry.anchor === undefined
        ? undefined
        : typeof entry.anchor === 'string'
          ? entry.anchor
          : fail('采样点锚点必须是字符串。'),
      anchorY: entry.anchorY === undefined ? undefined : finite(entry.anchorY, '锚点 Y'),
      anchorX: entry.anchorX === undefined ? undefined : finite(entry.anchorX, '锚点 X'),
      anchorOffsetY: entry.anchorOffsetY === undefined ? undefined : finite(entry.anchorOffsetY, '锚点纵向偏移'),
    };
  });
  if (!points.length) fail('笔划至少需要一个采样点。');
  return {
    id: string(item.id, '笔划 ID'),
    documentId: string(item.documentId, '笔划文档 ID'),
    revisionId: string(item.revisionId, '笔划版本 ID'),
    routeId,
    surface: surface as Stroke['surface'],
    tool: tool as Stroke['tool'],
    color,
    size,
    opacity,
    coordinateSpace: coordinateSpace as Stroke['coordinateSpace'],
    logicalWidth: item.logicalWidth === undefined ? undefined : finite(item.logicalWidth, '逻辑宽度'),
    logicalHeight: item.logicalHeight === undefined ? undefined : finite(item.logicalHeight, '逻辑高度'),
    notePageId: optionalString(item.notePageId, '笔记页 ID'),
    legacyKpId: optionalString(item.legacyKpId, '旧知识点 ID'),
    unmatched: item.unmatched === undefined ? undefined : boolean(item.unmatched, '未匹配标记'),
    points,
    createdAt: date(item.createdAt, '笔划创建时间'),
    updatedAt: date(item.updatedAt, '笔划更新时间'),
  };
}

function validateNotePage(value: unknown): NotePage {
  const item = record(value, 'notePages 记录');
  return {
    id: string(item.id, '笔记页 ID'),
    documentId: string(item.documentId, '笔记页文档 ID'),
    revisionId: string(item.revisionId, '笔记页版本 ID'),
    anchorId: item.anchorId === null ? null : string(item.anchorId, '笔记页锚点'),
    title: string(item.title, '笔记页标题'),
    logicalWidth: finite(item.logicalWidth, '笔记页逻辑宽度'),
    logicalHeight: finite(item.logicalHeight, '笔记页逻辑高度'),
    createdAt: date(item.createdAt, '笔记页创建时间'),
    updatedAt: date(item.updatedAt, '笔记页更新时间'),
  };
}

function validateTextNote(value: unknown): TextNote {
  const item = record(value, 'textNotes 记录');
  return {
    id: string(item.id, '文本笔记 ID'),
    documentId: string(item.documentId, '文本笔记文档 ID'),
    revisionId: string(item.revisionId, '文本笔记版本 ID'),
    anchorId: item.anchorId === null ? null : string(item.anchorId, '文本笔记锚点'),
    text: typeof item.text === 'string' ? item.text : fail('文本笔记内容必须是字符串。'),
    createdAt: date(item.createdAt, '文本笔记创建时间'),
    updatedAt: date(item.updatedAt, '文本笔记更新时间'),
  };
}

function validateStudyState(value: unknown): StudyState {
  const item = record(value, 'studyStates 记录');
  const mastery = string(item.mastery, '掌握度');
  if (!['unknown', 'learning', 'mastered'].includes(mastery)) fail('掌握度无效。');
  return {
    id: string(item.id, '学习状态 ID'),
    documentId: string(item.documentId, '学习状态文档 ID'),
    revisionId: string(item.revisionId, '学习状态版本 ID'),
    anchorId: string(item.anchorId, '学习状态锚点'),
    mastery: mastery as StudyState['mastery'],
    favorite: boolean(item.favorite, '收藏状态'),
    review: boolean(item.review, '复习状态'),
    favoriteOverride: item.favoriteOverride === undefined ? undefined : boolean(item.favoriteOverride, '收藏覆盖标记'),
    reviewOverride: item.reviewOverride === undefined ? undefined : boolean(item.reviewOverride, '复习覆盖标记'),
    dueAt: optionalDate(item.dueAt, '下次复习时间'),
    lastReviewedAt: optionalDate(item.lastReviewedAt, '上次复习时间'),
    reviewCount: item.reviewCount === undefined ? undefined : integer(item.reviewCount, '复习次数'),
    updatedAt: date(item.updatedAt, '学习状态更新时间'),
  };
}

function validateProgress(value: unknown): ReadingProgress {
  const item = record(value, 'readingProgress 记录');
  const ratio = finite(item.ratio, '阅读比例');
  if (ratio > 1) fail('阅读比例不能超过 1。');
  return {
    id: string(item.id, '进度 ID'),
    documentId: string(item.documentId, '进度文档 ID'),
    revisionId: string(item.revisionId, '进度版本 ID'),
    routeId: optionalRouteId(item.routeId, '阅读进度路由 ID'),
    anchorId: item.anchorId === null ? null : string(item.anchorId, '进度锚点'),
    scrollY: finite(item.scrollY, '滚动位置'),
    ratio,
    offset: finite(item.offset, '锚点偏移'),
    updatedAt: date(item.updatedAt, '进度更新时间'),
  };
}

function validateSetting(value: unknown): SettingRecord {
  const item = record(value, 'settings 记录');
  if (!('value' in item)) fail('设置记录缺少 value。');
  return { key: string(item.key, '设置键'), value: item.value };
}

export function validateBackupData(value: unknown, version: BackupVersion = BACKUP_VERSION): BackupData {
  const item = record(value, 'data');
  const data: BackupData = {
    documents: array(item.documents, 'documents').map(validateDocument),
    revisions: array(item.revisions, 'revisions').map(validateRevision),
    anchors: array(item.anchors, 'anchors').map(validateAnchor),
    strokes: array(item.strokes, 'strokes').map(validateStroke),
    notePages: array(item.notePages, 'notePages').map(validateNotePage),
    textNotes: array(item.textNotes, 'textNotes').map(validateTextNote),
    studyStates: array(item.studyStates, 'studyStates').map(validateStudyState),
    readingProgress: array(item.readingProgress, 'readingProgress').map(validateProgress),
    settings: array(item.settings, 'settings').map(validateSetting),
  };
  unique(data.documents, 'documents');
  unique(data.revisions, 'revisions');
  unique(data.anchors, 'anchors');
  unique(data.strokes, 'strokes');
  unique(data.notePages, 'notePages');
  unique(data.textNotes, 'textNotes');
  unique(data.studyStates, 'studyStates');
  unique(data.readingProgress, 'readingProgress');
  unique(data.settings.map((setting) => ({ id: setting.key })), 'settings');

  if (version === 1) {
    if (
      data.documents.some((document) => document.adapter === 'routed') ||
      data.revisions.some((revision) => revision.metadata?.adapter === 'routed')
    ) {
      fail('备份版本 1 不支持动态路由元数据。');
    }
    if (
      data.strokes.some((stroke) => stroke.routeId !== undefined) ||
      data.readingProgress.some((progress) => progress.routeId !== undefined)
    ) {
      fail('备份版本 1 不支持路由作用域。');
    }
  }

  const studyStateKeys = new Set<string>();
  for (const state of data.studyStates) {
    const key = studyStateSemanticKey(state);
    if (studyStateKeys.has(key)) fail(`studyStates 存在重复知识点状态：${state.anchorId}`);
    studyStateKeys.add(key);
  }

  const documents = new Map(data.documents.map((entry) => [entry.id, entry]));
  const revisions = new Map(data.revisions.map((entry) => [entry.id, entry]));
  const notePages = new Map(data.notePages.map((entry) => [entry.id, entry]));
  for (const document of data.documents) {
    const revision = revisions.get(document.currentRevisionId);
    if (!revision || revision.documentId !== document.id) fail('文档当前版本不存在或不属于该文档。');
  }
  for (const revision of data.revisions) {
    if (!documents.has(revision.documentId)) fail('版本引用了不存在的文档。');
  }
  const revisionAdapters = new Map<string, StudyDocument['adapter'] | undefined>();
  for (const revision of data.revisions) {
    const document = documents.get(revision.documentId);
    revisionAdapters.set(
      revision.id,
      revision.metadata?.adapter ?? (document && document.currentRevisionId === revision.id ? document.adapter : undefined),
    );
  }
  for (const entry of [...data.anchors, ...data.strokes, ...data.notePages, ...data.textNotes, ...data.studyStates, ...data.readingProgress]) {
    if (!documents.has(entry.documentId)) fail('数据引用了不存在的文档。');
    const revision = revisions.get(entry.revisionId);
    if (!revision || revision.documentId !== entry.documentId) fail('数据引用了不存在或跨文档的版本。');
  }
  for (const stroke of data.strokes) {
    const adapter = revisionAdapters.get(stroke.revisionId);
    if (stroke.routeId !== undefined) {
      if (adapter !== 'routed' || stroke.surface !== 'body') {
        fail('非动态路由正文笔划或笔记笔划不能绑定路由。');
      }
      if (!hasValidRoutedBodyAnchor(stroke)) {
        fail('动态路由正文笔划必须使用锚点相对坐标和稳定一致的锚点。');
      }
    }
    if (stroke.surface !== 'note' || !stroke.notePageId) continue;
    const page = notePages.get(stroke.notePageId);
    if (page && (page.documentId !== stroke.documentId || page.revisionId !== stroke.revisionId)) {
      fail('笔记笔划引用了跨文档或跨版本的笔记页。');
    }
  }
  const progressKeys = new Set<string>();
  for (const progress of data.readingProgress) {
    const adapter = revisionAdapters.get(progress.revisionId);
    if (adapter === 'routed' && !progress.routeId) fail('动态路由阅读进度缺少路由 ID。');
    if (adapter !== 'routed' && progress.routeId !== undefined) fail('非动态路由阅读进度不能绑定路由。');
    const key = `${progress.documentId}:${progress.revisionId}`;
    if (progressKeys.has(key)) fail('同一文档和版本存在多条阅读进度。');
    progressKeys.add(key);
  }
  return data;
}

export function parseBackup(
  text: string,
  maxDatabaseVersion = Number.POSITIVE_INFINITY,
): StudyHtmlBackup {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    fail('文件不是有效 JSON。');
  }
  const item = record(parsed, '备份文件');
  if (item.format !== BACKUP_FORMAT) fail('不是 StudyHTML 备份文件。');
  const version = item.version;
  if (version !== 1 && version !== BACKUP_VERSION) fail('备份版本不受支持。');
  const appVersion = string(item.appVersion, '应用版本');
  const databaseVersion = integer(item.databaseVersion, '数据库版本', 1);
  if (databaseVersion > maxDatabaseVersion) {
    fail(`数据库版本 ${databaseVersion} 高于当前支持的版本 ${maxDatabaseVersion}。`);
  }
  const exportedAt = date(item.exportedAt, '导出时间');
  const data = validateBackupData(item.data, version);
  return {
    format: BACKUP_FORMAT,
    version,
    appVersion,
    databaseVersion,
    exportedAt,
    data,
  };
}

