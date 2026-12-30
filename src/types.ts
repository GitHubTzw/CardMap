export type TaskStatus = 'todo' | 'doing' | 'blocked' | 'done';
export type Priority = 'none' | 'high' | 'medium' | 'low';
export type CodeStage = 'local' | 'selftest' | 'testing' | 'rework' | 'staging' | 'ready' | 'released';
export type ViewMode = 'dashboard' | 'list' | 'board' | 'canvas';

export interface FileDoc {
  path: string;
  name: string;
  content: string;
  modified_ms: number;
}

export interface LineRangeOp {
  start: number;
  end: number;
  expected: string[];
  replacement: string[];
}

export interface VaultSnapshot {
  root: string;
  markdownFiles: FileDoc[];
  canvasFiles: FileDoc[];
  settings: Record<string, unknown>;
}

export interface Task {
  id: string; // block id 不含 ^
  file: string;
  line: number;
  endLine: number;
  rawLine: string;
  rawLines: string[];
  title: string; // 去除行内属性后的标题
  status: TaskStatus;
  due?: string;
  completionDate?: string;
  priority: Priority;
  project?: string;
  codeStage?: CodeStage;
  starred?: boolean;
  remindAt?: string;
  blockedReason?: string;
  tags: string[];
  note: string;
  noteRawLines: string[];
  extraTokens: string[];
  indent: string;
  listName: string;
}

export interface TaskInput {
  title: string;
  file?: string;
  status?: TaskStatus;
  due?: string | null;
  priority?: Priority;
  project?: string;
  codeStage?: CodeStage | null;
  starred?: boolean;
  remindAt?: string | null;
  blockedReason?: string | null;
  tags?: string[];
  note?: string;
}

export type Scope =
  | { type: 'all' }
  | { type: 'today' }
  | { type: 'inbox' }
  | { type: 'starred' }
  | { type: 'list'; path: string }
  | { type: 'project'; name: string };

export interface CardMapSettings {
  hideCompletedAfter3s: boolean;
  snapGuides: boolean;
  showMiniMap: boolean;
  notifications: boolean;
  remindersEnabled: boolean;
  defaultList: string;
  sidebarCollapsed: boolean;
  autoRestorePins?: boolean;
  customProjects: string[];
  canvasViewports: Record<string, { x: number; y: number; zoom: number }>;
}

export interface UndoEntry {
  label: string;
  undo: () => Promise<void>;
  redo?: () => Promise<void>;
}

export interface ToastMessage {
  id: number;
  text: string;
  kind?: 'info' | 'success' | 'error';
  actionLabel?: string;
  onAction?: () => void;
}

export const STATUS_META: Record<TaskStatus, { label: string; short: string; color: string; bg: string }> = {
  todo: { label: '待办', short: '待办', color: '#5b64d8', bg: '#eef0ff' },
  doing: { label: '进行中', short: '进行', color: '#0f8a72', bg: '#e7f7f2' },
  blocked: { label: '受阻', short: '受阻', color: '#d97706', bg: '#fff4df' },
  done: { label: '完成', short: '完成', color: '#64748b', bg: '#eef1f5' },
};

export const PRIORITY_LABEL: Record<Priority, string> = {
  high: '高优先级',
  medium: '中优先级',
  low: '低优先级',
  none: '无优先级',
};

/** 研发代码状态：按真实交付流水线顺序排列（独立于任务待办/进行/受阻/完成状态）。 */
export const CODE_STAGE_ORDER: CodeStage[] = ['local', 'selftest', 'testing', 'rework', 'staging', 'ready', 'released'];

export const CODE_STAGE_META: Record<CodeStage, { label: string; short: string; full: string; color: string; bg: string; border: string }> = {
  local: { label: '本地开发', short: '本地', full: '本地编码 / 开发中', color: '#2563eb', bg: '#eef4ff', border: '#c7d8fe' },
  selftest: { label: '联调自测', short: '联调', full: '接口联调 / 自测 / Code Review', color: '#0d9488', bg: '#ecfdf9', border: '#b3ede3' },
  testing: { label: '测试中', short: '测试', full: '测试环境测试中（QA 测试 / 回归）', color: '#d97706', bg: '#fff7e8', border: '#f9dcad' },
  rework: { label: '打回修复', short: '修复', full: '测试或验收未通过 · 打回修复 Bug', color: '#e11d48', bg: '#fff1f4', border: '#f9c5d1' },
  staging: { label: '预发验证', short: '预发', full: '预发布（Staging）/ UAT 环境上线前验证', color: '#7c3aed', bg: '#f4f0ff', border: '#dacafc' },
  ready: { label: '待发布', short: '待发', full: '测试验证通过 · 等待正式发布上线', color: '#4f46e5', bg: '#eef0ff', border: '#c9cefc' },
  released: { label: '已上线', short: '上线', full: '正式环境发布完成 · 已上线可用', color: '#059669', bg: '#ecfdf5', border: '#aee8cf' },
};

