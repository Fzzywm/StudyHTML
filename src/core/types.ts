export type ReaderMode = 'read' | 'write' | 'smart';
export type PenTool = 'pen' | 'highlighter';
export type Tool = PenTool | 'eraser';
export type AnnotationSurface = 'body' | 'note';
export type CoordinateSpace =
  | 'body-fixed-width-v1'
  | 'body-anchor-relative-v2'
  | 'body-region-fixed-v1'
  | 'note-fixed-canvas-v1'
  | 'legacy-anchor-normalized-v1';

export interface StrokePoint {
  x: number;
  y: number;
  pressure: number;
  anchor?: string;
  anchorY?: number;
  anchorX?: number;
  anchorOffsetY?: number;
}

export interface Stroke {
  id: string;
  documentId: string;
  revisionId: string;
  routeId?: string;
  surface: AnnotationSurface;
  tool: PenTool;
  color: string;
  size: number;
  opacity: number;
  coordinateSpace: CoordinateSpace;
  logicalWidth?: number;
  logicalHeight?: number;
  notePageId?: string;
  legacyKpId?: string;
  unmatched?: boolean;
  points: StrokePoint[];
  createdAt: string;
  updatedAt: string;
}

export interface OutlineItem {
  id: string;
  text: string;
  level: number;
  routeId?: string;
  targetId?: string;
}

export interface ExternalResource {
  url: string;
  kind: 'script' | 'style' | 'image' | 'media' | 'frame' | 'other';
}

export interface LegacyState {
  version: 1;
  updatedAt?: string;
  activeKpId?: string | null;
  progress?: {
    kpId?: string | null;
    scrollY?: number;
    ratio?: number;
    offset?: number;
  };
  settings?: {
    mode?: 'read' | 'write';
    notesWidth?: number;
    showToc?: boolean;
    showNotes?: boolean;
    touchDraw?: boolean;
    tool?: Tool;
    color?: string;
    size?: number;
    eraserSize?: number;
  };
  learning?: Record<string, { mastery?: string; favorite?: boolean; review?: boolean }>;
  strokes?: Array<{
    id?: string;
    kpId?: string;
    target?: string;
    tool?: string;
    color?: string;
    size?: number;
    opacity?: number;
    points?: Array<{ x?: number; y?: number; pressure?: number; anchor?: string }>;
  }>;
  filter?: string;
}

export interface LegacyMigration {
  state: LegacyState | null;
  strokes: Stroke[];
  studyStates: StudyState[];
  progress: ReadingProgress | null;
  settings: Partial<ReaderSettings>;
  unmatchedStrokeIds: string[];
}

export interface ReaderSettings {
  mode: ReaderMode;
  tool: Tool;
  color: string;
  size: number;
  eraserSize: number;
  touchDraw: boolean;
  notesWidth: number;
  showToc: boolean;
  showNotes: boolean;
  layout: 'fixed' | 'adaptive';
  penStraightLine?: boolean;
  highlighterStraightLine?: boolean;
  defaultShowToc?: boolean;
  defaultShowNotes?: boolean;
}

export interface StudyDocument {
  id: string;
  currentRevisionId: string;
  title: string;
  fileName: string;
  size: number;
  hash: string;
  importedAt: string;
  updatedAt: string;
  adapter: 'standard' | 'generic' | 'legacy' | 'routed';
  annotationMode: 'anchored' | 'region';
  course: string;
  compatibilityNotes: string[];
  trust: 'static' | 'interactive';
  externalResources: ExternalResource[];
  stats: {
    headings: number;
    demos: number;
    canvases: number;
    svgs: number;
    scripts: number;
  };
}

export interface RevisionRuntimeMetadata {
  adapter: StudyDocument['adapter'];
  annotationMode: StudyDocument['annotationMode'];
  compatibilityNotes: string[];
  trust: StudyDocument['trust'];
  externalResources: ExternalResource[];
  stats: StudyDocument['stats'];
}

export interface LibraryDocument extends StudyDocument {
  favorite: boolean;
  review: boolean;
  lastReadAt?: string;
  dueReviewCount: number;
  masteredCount: number;
  learningCount: number;
  totalKnowledgePoints: number;
}

export interface DocumentRevision {
  id: string;
  documentId: string;
  hash: string;
  html: string;
  createdAt: string;
  sourceFileName?: string;
  size?: number;
  metadata?: RevisionRuntimeMetadata;
  notePageScopedIds?: boolean;
}

export interface DocumentRevisionSummary {
  id: string;
  documentId: string;
  hash: string;
  createdAt: string;
  sourceFileName?: string;
  size?: number;
  strokeCount: number;
  notePageCount: number;
  studyStateCount: number;
  hasProgress: boolean;
}

export interface ReviewAnchor {
  id: string;
  label: string;
}

export interface ReviewSnapshot {
  document: StudyDocument;
  anchors: ReviewAnchor[];
  states: StudyState[];
}

export interface AnchorRecord {
  id: string;
  documentId: string;
  revisionId: string;
  key: string;
  label: string;
  selector: string;
}

export interface NotePage {
  id: string;
  documentId: string;
  revisionId: string;
  anchorId: string | null;
  title: string;
  logicalWidth: number;
  logicalHeight: number;
  createdAt: string;
  updatedAt: string;
}

export interface TextNote {
  id: string;
  documentId: string;
  revisionId: string;
  anchorId: string | null;
  text: string;
  createdAt: string;
  updatedAt: string;
}

export interface StudyState {
  id: string;
  documentId: string;
  revisionId: string;
  anchorId: string;
  mastery: 'unknown' | 'learning' | 'mastered';
  favorite: boolean;
  review: boolean;
  favoriteOverride?: boolean;
  reviewOverride?: boolean;
  dueAt?: string;
  lastReviewedAt?: string;
  reviewCount?: number;
  updatedAt: string;
}

export interface ReadingProgress {
  id: string;
  documentId: string;
  revisionId: string;
  routeId?: string;
  anchorId: string | null;
  scrollY: number;
  ratio: number;
  offset: number;
  updatedAt: string;
}

export interface SettingRecord {
  key: string;
  value: unknown;
}

export interface DocumentAnalysis {
  title: string;
  adapter: StudyDocument['adapter'];
  adapterPlan: import('./adapters/types').AdapterPlan;
  outline: OutlineItem[];
  legacyKpIds: string[];
  demos: string[];
  externalResources: ExternalResource[];
  stats: StudyDocument['stats'];
  legacyState: LegacyState | null;
}
