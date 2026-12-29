import type { CodeStage, LineRangeOp, Priority, Task, TaskInput, TaskStatus } from '../types';
import { CODE_STAGE_META } from '../types';

export function splitContentLines(content: string): string[] {
  if (!content) return [];
  const lines = content.split(/\r\n|\n|\r/);
  if (/(\r\n|\n|\r)$/.test(content)) lines.pop();
  return lines;
}

export function toLocalDateStr(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function parseLocalDate(s: string): Date {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1, 12, 0, 0, 0);
}

export function addDays(base: Date, days: number): string {
  const d = new Date(base.getFullYear(), base.getMonth(), base.getDate(), 12);
  d.setDate(d.getDate() + days);
  return toLocalDateStr(d);
}

export function todayStr(): string {
  return toLocalDateStr(new Date());
}

export function formatHumanDate(s?: string): string {
  if (!s) return '';
  const today = todayStr();
  const tomorrow = addDays(new Date(), 1);
  const yesterday = addDays(new Date(), -1);
  if (s === today) return '今天';
  if (s === tomorrow) return '明天';
  if (s === yesterday) return '昨天';
  const d = parseLocalDate(s);
  const week = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'][d.getDay()];
  return `${d.getMonth() + 1}月${d.getDate()}日 ${week}`;
}

const STATUS_MARK: Record<TaskStatus, string> = { todo: ' ', doing: '/', blocked: '-', done: 'x' };
export function statusFromMark(mark: string): TaskStatus {
  if (mark === 'x' || mark === 'X') return 'done';
  if (mark === '/') return 'doing';
  if (mark === '-') return 'blocked';
  return 'todo';
}

const KNOWN_STARTS = ['📅', '✅', '⏫', '🔼', '🔽', '🔺', '⏬', '#', '^', '+', '⏳', '🛫', '代码:', '代码：', '⏰'];
function isKnownFieldToken(token: string): boolean {
  if (!token) return false;
  if (token === '⏫' || token === '🔼' || token === '🔽' || token === '🔺' || token === '⏬' || token === '⭐' || token === '🌟') return true;
  return KNOWN_STARTS.some((prefix) => token.startsWith(prefix) && token.length > prefix.length);
}

/** 把 YYYY-MM-DDTHH:mm / YYYY-MM-DD HH:mm / YYYY-MM-DD_HH:mm（含单数字小时）规范化为 YYYY-MM-DDTHH:mm。 */
export function normalizeRemindToken(raw?: string | null): string | undefined {
  if (!raw) return undefined;
  const m = raw.trim().replace('：', ':').match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})[T_\s](\d{1,2}):(\d{2})$/);
  if (!m) return undefined;
  const mo = Number(m[2]);
  const day = Number(m[3]);
  const hh = Number(m[4]);
  const mm = Number(m[5]);
  if (mo < 1 || mo > 12 || day < 1 || day > 31 || hh < 0 || hh > 23 || mm < 0 || mm > 59) return undefined;
  return `${m[1]}-${String(mo).padStart(2, '0')}-${String(day).padStart(2, '0')}T${String(hh).padStart(2, '0')}:${m[5]}`;
}

const CODE_STAGE_ALIASES: Record<string, CodeStage> = {
  local: 'local', dev: 'local', '本地开发': 'local', '开发中': 'local', '本地': 'local', '编码中': 'local',
  selftest: 'selftest', '联调自测': 'selftest', '联调': 'selftest', '自测': 'selftest', '自测联调': 'selftest',
  testing: 'testing', test: 'testing', '测试中': 'testing', '测试环境测试': 'testing', '测试环境测试中': 'testing', '提测': 'testing', '已提测': 'testing', '提测中': 'testing',
  rework: 'rework', '打回修复': 'rework', '打回': 'rework', '修复中': 'rework', 'bug修复': 'rework', '修改bug': 'rework',
  staging: 'staging', '预发验证': 'staging', '预发': 'staging', '预发布': 'staging', '预发布验证': 'staging',
  ready: 'ready', '待发布': 'ready', '测试通过': 'ready', '待上线': 'ready',
  released: 'released', prod: 'released', '已上线': 'released', '正式上线': 'released', '正式环境发布': 'released', '已发布': 'released', '上线完成': 'released',
};

export function parseCodeStageValue(raw: string): CodeStage | undefined {
  const clean = raw.trim().replace(/[，,。.;；]+$/, '');
  if (Object.prototype.hasOwnProperty.call(CODE_STAGE_META, clean)) return clean as CodeStage;
  return CODE_STAGE_ALIASES[clean.toLowerCase()] || CODE_STAGE_ALIASES[clean];
}

export function codeStageFromToken(token: string): CodeStage | undefined {
  const m = token.match(/^代码[:：](.+)$/);
  return m ? parseCodeStageValue(m[1]) : undefined;
}

export function codeStageToken(stage?: CodeStage | null): string {
  return stage && CODE_STAGE_META[stage] ? `代码:${CODE_STAGE_META[stage].label}` : '';
}

export function parseTaskLine(line: string, lineIndex: number, file: string, nextLines: string[] = []): Omit<Task, 'id'> & { id?: string; hasBlockId: boolean } {
  const match = line.match(/^(\s*-\s*\[)(.)(\]\s+)(.*)$/);
  if (!match) return null as unknown as Omit<Task, 'id'> & { id?: string; hasBlockId: boolean };
  const indent = match[1].match(/^\s*/)?.[0] || '';
  const status = statusFromMark(match[2]);
  const body = match[4];
  const tokens = body.split(/\s+/).filter(Boolean);
  const titleTokens: string[] = [];
  const extraTokens: string[] = [];
  const tags: string[] = [];
  let due: string | undefined;
  let completionDate: string | undefined;
  let priority: Priority = 'none';
  let project: string | undefined;
  let codeStage: CodeStage | undefined;
  let starred = false;
  let remindAt: string | undefined;
  let id = '';
  let hasBlockId = false;

  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i];
    if (/^\^[A-Za-z0-9-]+$/.test(token)) {
      id = token.slice(1);
      hasBlockId = true;
    } else if (token.startsWith('📅')) {
      const m = token.match(/📅(\d{4}-\d{2}-\d{2})/);
      if (m) due = m[1]; else extraTokens.push(token);
    } else if (token.startsWith('✅')) {
      const m = token.match(/✅(\d{4}-\d{2}-\d{2})/);
      if (m) completionDate = m[1]; else extraTokens.push(token);
    } else if (token === '⏫' || token === '🔺') {
      priority = 'high';
    } else if (token === '🔼') {
      if (priority === 'none') priority = 'medium';
    } else if (token === '🔽' || token === '⏬') {
      if (priority === 'none') priority = 'low';
    } else if (token === '⭐' || token === '🌟') {
      starred = true;
    } else if (token.startsWith('⏰')) {
      const raw = token.slice(1);
      let iso = normalizeRemindToken(raw);
      if (!iso && /^\d{4}-\d{2}-\d{2}$/.test(raw) && tokens[i + 1] && /^\d{1,2}:\d{2}/.test(tokens[i + 1])) {
        const combined = normalizeRemindToken(`${raw}T${tokens[i + 1]}`);
        if (combined) { iso = combined; i++; }
      }
      if (iso) remindAt = iso; else extraTokens.push(token);
    } else if (token.startsWith('代码:') || token.startsWith('代码：')) {
      const cs = codeStageFromToken(token);
      if (cs) codeStage = cs;
      else titleTokens.push(token);
    } else if (/^\+[^\s+#]+$/.test(token)) {
      const p = token.slice(1).replace(/[，,。.;；:：]+$/, '');
      if (p) project = p;
    } else if (/^#[^\s#]+$/.test(token)) {
      const tag = token.slice(1).replace(/[，,。.;；:：]+$/, '');
      if (tag && !tags.includes(tag)) tags.push(tag);
    } else if (token.startsWith('⏳') || token.startsWith('🛫')) {
      extraTokens.push(token);
    } else if (token.startsWith('🔁')) {
      extraTokens.push(token);
      while (i + 1 < tokens.length && !isKnownFieldToken(tokens[i + 1]) && extraTokens.length < 5) {
        extraTokens.push(tokens[++i]);
      }
    } else {
      titleTokens.push(token);
    }
  }

  // 文档约定：未勾选但带 ⏳ 且非日期时按进行中处理（标准 [ / ] 仍优先）
  let finalStatus = status;
  if (status === 'todo' && /⏳(?!20\d\d-)/.test(body)) finalStatus = 'doing';

  const allNoteRawLines: string[] = [];
  const noteRawLines: string[] = [];
  const reasonParts: string[] = [];
  for (let i = lineIndex + 1; i < lineIndex + 1 + nextLines.length; i++) {
    const candidate = nextLines[i - (lineIndex + 1)];
    if (/^(?: {2}|\t)(?:>\s?|↳\s?)/.test(candidate)) {
      allNoteRawLines.push(candidate);
      const stripped = candidate.replace(/^(?: {2}|\t)(?:>\s?|↳\s?)/, '');
      const rm = stripped.match(BLOCK_REASON_LINE_RE);
      if (rm) { const r = rm[1].trim(); if (r) reasonParts.push(r); }
      else noteRawLines.push(candidate);
    } else break;
  }
  const blockedReasonText = reasonParts.join(' / ');
  const note = noteRawLines.map((l) => l.replace(/^(?: {2}|\t)(?:>\s?|↳\s?)/, '')).join('\n');
  const fileName = file.split('/').pop() || file;

  return {
    id: id || undefined,
    file,
    line: lineIndex,
    endLine: lineIndex + 1 + allNoteRawLines.length,
    rawLine: line,
    rawLines: [line, ...allNoteRawLines],
    title: titleTokens.join(' ').trim() || '未命名任务',
    status: finalStatus,
    due,
    completionDate,
    priority,
    ...(project ? { project } : {}),
    ...(codeStage ? { codeStage } : {}),
    ...(starred ? { starred: true } : {}),
    ...(remindAt ? { remindAt } : {}),
    ...(finalStatus === 'blocked' && blockedReasonText ? { blockedReason: blockedReasonText } : {}),
    tags,
    note,
    noteRawLines,
    extraTokens,
    indent,
    listName: fileName.replace(/\.md$/i, ''),
    hasBlockId,
  };
}

export function parseTasksFromFiles(files: { path: string; content: string }[]): { tasks: Task[]; missingIds: Map<string, LineRangeOp[]> } {
  const tasks: Task[] = [];
  const missingIds = new Map<string, LineRangeOp[]>();
  const seen = new Set<string>();

  for (const file of files) {
    const lines = splitContentLines(file.content);
    for (let i = 0; i < lines.length; i++) {
      if (!/^\s*-\s*\[.\]\s+/.test(lines[i])) continue;
      const parsed = parseTaskLine(lines[i], i, file.path, lines.slice(i + 1));
      if (!parsed) continue;
      if (!parsed.hasBlockId) {
        const newId = generateBlockId(seen);
        seen.add(newId);
        const trailing = lines[i].match(/\s*$/)?.[0] || '';
        const base = lines[i].slice(0, lines[i].length - trailing.length);
        const newLine = `${base} ^${newId}${trailing}`;
        const arr = missingIds.get(file.path) || [];
        arr.push({ start: i, end: i + 1, expected: [lines[i]], replacement: [newLine] });
        missingIds.set(file.path, arr);
        lines[i] = newLine;
        parsed.rawLine = newLine;
        parsed.rawLines[0] = newLine;
        parsed.id = newId;
        parsed.hasBlockId = true;
      } else if (!parsed.id || seen.has(parsed.id)) {
        // 外部手工复制产生重复块 ID 时，为当前行分配新 ID，保持引用稳定
        const newId = generateBlockId(seen);
        seen.add(newId);
        const newLine = lines[i].replace(/\s*\^[A-Za-z0-9-]+(?=\s|$)/, ` ^${newId}`);
        const arr = missingIds.get(file.path) || [];
        arr.push({ start: i, end: i + 1, expected: [lines[i]], replacement: [newLine] });
        missingIds.set(file.path, arr);
        lines[i] = newLine;
        parsed.rawLine = newLine;
        parsed.rawLines[0] = newLine;
        parsed.id = newId;
      } else {
        seen.add(parsed.id);
      }
      tasks.push({ ...parsed, id: parsed.id || '' } as Task);
    }
  }
  return { tasks, missingIds };
}

export function generateBlockId(existing?: Set<string>): string {
  const used = existing || new Set<string>();
  for (let attempt = 0; attempt < 100; attempt++) {
    const n = crypto.getRandomValues(new Uint32Array(1))[0] % 0xffff;
    const hex = n.toString(16).padStart(4, '0');
    const id = `t-${hex}`;
    if (!used.has(id)) {
      used.add(id);
      return id;
    }
  }
  return `t-${Math.floor(Math.random() * 0xffffff).toString(16).padStart(6, '0')}`;
}

export interface TaskLinePatch {
  title?: string;
  status?: TaskStatus;
  due?: string | null;
  priority?: Priority;
  project?: string | null;
  codeStage?: CodeStage | null;
  starred?: boolean;
  remindAt?: string | null;
  blockedReason?: string | null;
  tags?: string[];
}

export const BLOCK_REASON_LINE_RE = /^🚫\s*受阻原因[:：]\s*(.*)$/;

export function normalizeBlockedReason(raw?: string | null): string {
  return (raw || '').replace(/\s+/g, ' ').trim().slice(0, 200);
}

export function serializeBlockedReasonLines(reason?: string | null): string[] {
  const clean = normalizeBlockedReason(reason);
  return clean ? [`  > 🚫 受阻原因：${clean}`] : [];
}

/** 根据补丁计算更新后的任务附注行（含受阻原因行与纯描述行），供所有写盘路径共用。 */
export function taskBlockExtraLines(task: Task, patch: TaskLinePatch & { note?: string } = {}): string[] {
  const status = patch.status ?? task.status;
  const reason = status === 'blocked'
    ? normalizeBlockedReason(patch.blockedReason !== undefined ? patch.blockedReason : task.blockedReason)
    : '';
  const noteRaw = patch.note !== undefined ? serializeNoteLines(patch.note) : task.noteRawLines;
  return [...serializeBlockedReasonLines(reason), ...noteRaw];
}

/** 项目分组名统一去掉空白与保留符号，对应 Todo.txt 的 +项目 标记（例如 +ReaderAPI）。 */
export function sanitizeProjectName(raw?: string | null): string {
  return (raw || '').replace(/\s+/g, '').replace(/[，,。.;；:：#+]/g, '').slice(0, 40);
}

const PROJECT_COLORS = ['#6366f1', '#0ea5e9', '#0d9488', '#f59e0b', '#ec4899', '#8b5cf6', '#10b981', '#f43f5e'];
export function colorForProject(name: string): string {
  let h = 0;
  for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) % 997;
  return PROJECT_COLORS[h % PROJECT_COLORS.length];
}

export function serializeTaskLine(task: Task, patch: TaskLinePatch = {}): string {
  const status = patch.status ?? task.status;
  const title = (patch.title ?? task.title).trim().replace(/\s*\n\s*/g, ' ') || '未命名任务';
  const due = patch.due !== undefined ? patch.due : task.due;
  const priority = patch.priority ?? task.priority;
  const project = sanitizeProjectName(patch.project !== undefined ? patch.project : task.project);
  const codeStage = patch.codeStage !== undefined ? patch.codeStage : task.codeStage;
  const starred = patch.starred !== undefined ? patch.starred : Boolean(task.starred);
  const rawRemind = patch.remindAt !== undefined ? patch.remindAt : task.remindAt;
  const remindAt = rawRemind ? normalizeRemindToken(rawRemind) || rawRemind : '';
  const tags = (patch.tags ?? task.tags).map((t) => t.replace(/^#/, '').replace(/\s+/g, '')).filter(Boolean);
  const extra = task.extraTokens.filter((t) => {
    if (patch.priority !== undefined && (t === '⏫' || t === '🔼' || t === '🔽')) return false;
    if ((t.startsWith('代码:') || t.startsWith('代码：')) && codeStageFromToken(t)) return false;
    return true;
  });
  const prioToken = priority === 'high' ? '⏫' : priority === 'medium' ? '🔼' : priority === 'low' ? '🔽' : '';
  const doneToken = status === 'done' ? `✅${todayStr()}` : '';
  const pieces = [
    `${task.indent}- [${STATUS_MARK[status]}]`,
    title,
    ...extra,
    due ? `📅${due}` : '',
    remindAt ? `⏰${remindAt}` : '',
    prioToken,
    starred ? '⭐' : '',
    codeStageToken(codeStage),
    project ? `+${project}` : '',
    ...tags.map((t) => `#${t}`),
    doneToken,
    `^${task.id}`,
  ].filter(Boolean);
  return pieces.join(' ');
}

export function buildTaskBlock(input: Required<Pick<TaskInput, 'title'>> & Omit<TaskInput, 'title'>, id: string): string[] {
  const status = input.status || 'todo';
  const prio = input.priority === 'high' ? '⏫' : input.priority === 'medium' ? '🔼' : input.priority === 'low' ? '🔽' : '';
  const done = status === 'done' ? `✅${todayStr()}` : '';
  const tags = (input.tags || []).map((t) => t.replace(/^#/, '').trim().replace(/\s+/g, '')).filter(Boolean);
  const project = sanitizeProjectName(input.project);
  const csToken = codeStageToken(input.codeStage);
  const remind = normalizeRemindToken(input.remindAt || '') || input.remindAt || '';
  const line = [
    `- [${STATUS_MARK[status]}]`,
    input.title.trim(),
    input.due ? `📅${input.due}` : '',
    remind ? `⏰${remind}` : '',
    prio,
    input.starred ? '⭐' : '',
    csToken,
    project ? `+${project}` : '',
    ...tags.map((t) => `#${t}`),
    done,
    `^${id}`,
  ].filter(Boolean).join(' ');
  const reasonLines = status === 'blocked' ? serializeBlockedReasonLines(input.blockedReason) : [];
  const notes = serializeNoteLines(input.note);
  return [line, ...reasonLines, ...notes];
}

/**
 * 将 Markdown 描述转为任务下方的缩进引用行 `  > ...`。
 * 只去掉首尾空行和行尾空格，完整保留段落空行与内部缩进（代码块、嵌套列表不塌缩）。
 */
export function serializeNoteLines(note?: string): string[] {
  if (!note) return [];
  const raw = note.replace(/\r\n?/g, '\n').split('\n');
  while (raw.length && !raw[0].trim()) raw.shift();
  while (raw.length && !raw[raw.length - 1].trim()) raw.pop();
  return raw.map((s) => {
    const clean = s.replace(/[ \t]+$/, '');
    return clean ? `  > ${clean}` : '  >';
  });
}

/** 把 Markdown 描述转成适合卡片上截断展示的纯文本摘要（去掉标记符号）。 */
export function plainNotePreview(note?: string): string {
  if (!note) return '';
  return note
    .replace(/```[^\n`]*\n?([\s\S]*?)```/g, '$1')
    .replace(/!\[([^\]]*)\]\([^)]+\)/g, (_m, alt: string) => (alt && alt !== '图片' ? ` [图片：${alt}] ` : ' [图片] '))
    .replace(/^\s*#{1,6}\s+/gm, '')
    .replace(/^\s*(?:[-*+]|\d+\.)\s+(?:\[[ xX]\]\s+)?/gm, '')
    .replace(/^\s*>\s?/gm, '')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/\*([^*]+)\*/g, '$1')
    .replace(/~~([^~]+)~~/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

export function applyLineOpsPure(content: string, ops: LineRangeOp[]): string {
  const hasBom = content.charCodeAt(0) === 0xfeff;
  const text = hasBom ? content.slice(1) : content;
  const entries: { text: string; ending: string }[] = [];
  const re = /([^\r\n]*)(\r\n|\n|\r)/g;
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    entries.push({ text: m[1], ending: m[2] });
    last = re.lastIndex;
  }
  if (last < text.length) entries.push({ text: text.slice(last), ending: '' });
  const defaultEnding = entries.find((e) => e.ending)?.ending || '\r\n';
  const sorted = [...ops].sort((a, b) => b.start - a.start || b.end - a.end);
  for (let i = 0; i < sorted.length - 1; i++) {
    if (sorted[i + 1].end > sorted[i].start) throw new Error('存在重叠的行修改请求');
  }
  for (const op of sorted) {
    if (op.start > op.end || op.end > entries.length || op.expected.length !== op.end - op.start) {
      throw new Error(`行号范围无效（${op.start}..${op.end}），文件可能已变化`);
    }
    op.expected.forEach((line, idx) => {
      if (entries[op.start + idx].text !== line) throw new Error(`第 ${op.start + idx + 1} 行已被外部修改，已停止覆盖`);
    });
    const endHadNoEol = op.end === entries.length && (entries.length === 0 || entries[entries.length - 1].ending === '');
    const pref = entries[op.start]?.ending || entries[op.start - 1]?.ending || defaultEnding;
    const preferred = pref || defaultEnding;
    if (op.start === entries.length && op.start > 0 && !entries[op.start - 1].ending) {
      entries[op.start - 1].ending = defaultEnding;
    }
    const replacement = op.replacement.map((line, idx) => ({
      text: line,
      ending: endHadNoEol && idx === op.replacement.length - 1 ? '' : preferred,
    }));
    entries.splice(op.start, op.end - op.start, ...replacement);
  }
  return (hasBom ? '\uFEFF' : '') + entries.map((e) => e.text + e.ending).join('');
}

export function findInsertionIndex(content: string, fileTasks: Task[]): number {
  const lines = splitContentLines(content);
  if (fileTasks.length) return Math.max(...fileTasks.map((t) => t.endLine));
  const remarkIdx = lines.findIndex((l) => l.trim() === '## 备注');
  if (remarkIdx > 0) return remarkIdx;
  const h1 = lines.findIndex((l) => /^#\s+/.test(l));
  return h1 >= 0 ? h1 + 1 : lines.length;
}

const WEEKDAY_MAP: Record<string, number> = { 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 日: 0, 天: 0 };

export function parseQuickCapture(rawInput: string, base: Date = new Date()): { title: string; due?: string; priority: Priority; tags: string[]; project?: string; codeStage?: CodeStage } {
  let text = rawInput.trim();
  let project: string | undefined;
  let codeStage: CodeStage | undefined;
  text = text.replace(/(?:^|\s)(代码[:：][^\s#+]+)/g, (whole, tok: string) => {
    const cs = codeStageFromToken(String(tok));
    if (!cs) return whole;
    if (!codeStage) codeStage = cs;
    return ' ';
  });
  text = text.replace(/(?:^|\s)\+([^\s+#]+)/g, (_m, p) => {
    const clean = sanitizeProjectName(String(p));
    if (clean && !project) project = clean;
    return ' ';
  });
  const tags: string[] = [];
  text = text.replace(/(?:^|\s)#([^\s#]+)/g, (_m, tag) => {
    const clean = String(tag).replace(/[，,。.;；]+$/, '');
    if (clean) tags.push(clean);
    return ' ';
  });

  let priority: Priority = 'none';
  if (text.includes('⏫') || text.includes('🔺') || /高优先级|高优/.test(text)) {
    priority = 'high';
    text = text.replace(/⏫|🔺|高优先级|高优/g, ' ');
  } else if (text.includes('🔼') || /中优先级/.test(text)) {
    priority = 'medium';
    text = text.replace(/🔼|中优先级/g, ' ');
  } else if (text.includes('🔽') || /低优先级/.test(text)) {
    priority = 'low';
    text = text.replace(/🔽|低优先级/g, ' ');
  }
  text = text.replace(/⏫|🔼|🔽/g, ' ');

  let due: string | undefined;
  const weekday = base.getDay();
  const isoMatch = text.match(/(\d{4})[-/年](\d{1,2})[-/月](\d{1,2})日?/);
  const mdMatch = text.match(/(\d{1,2})月(\d{1,2})[日号]/);

  if (isoMatch) {
    due = `${isoMatch[1]}-${isoMatch[2].padStart(2, '0')}-${isoMatch[3].padStart(2, '0')}`;
    text = text.replace(isoMatch[0], ' ');
  } else if (mdMatch) {
    let year = base.getFullYear();
    const candidate = new Date(year, Number(mdMatch[1]) - 1, Number(mdMatch[2]), 12);
    if (toLocalDateStr(candidate) < toLocalDateStr(base)) year += 1;
    due = `${year}-${mdMatch[1].padStart(2, '0')}-${mdMatch[2].padStart(2, '0')}`;
    text = text.replace(mdMatch[0], ' ');
  } else {
    const patterns: [RegExp, (m: RegExpMatchArray) => number][] = [
      [/大后天/, () => 3],
      [/后天/, () => 2],
      [/明天|明日|明晚/, () => 1],
      [/今天|今日|今晚/, () => 0],
      [/下周([一二三四五六日天])/, (_m) => 0],
      [/下星期([一二三四五六日天])/, (_m) => 0],
      [/下周|下星期/, () => 0],
      [/本周([一二三四五六日天])|这周([一二三四五六日天])/, () => 0],
      [/(?:周|星期)([一二三四五六日天])/, () => 0],
    ];
    for (const [regex, offsetFn] of patterns) {
      const m = text.match(regex);
      if (!m) continue;
      let delta = offsetFn(m);
      if (regex.source.includes('下周') || regex.source.includes('下星期')) {
        const thisMondayOffset = weekday === 0 ? -6 : 1 - weekday;
        const target = m[1] ? WEEKDAY_MAP[m[1]] : 1;
        const targetFromMonday = target === 0 ? 6 : target - 1;
        due = addDays(base, thisMondayOffset + 7 + targetFromMonday);
      } else if (regex.source.includes('本周') || regex.source.includes('这周')) {
        const target = WEEKDAY_MAP[m[1] || m[2]];
        const currentMonFirst = weekday === 0 ? 7 : weekday;
        const targetMonFirst = target === 0 ? 7 : target;
        delta = targetMonFirst - currentMonFirst;
        due = addDays(base, delta);
      } else if (m[1] && WEEKDAY_MAP[m[1]] !== undefined) {
        const target = WEEKDAY_MAP[m[1]];
        delta = (target - weekday + 7) % 7;
        due = addDays(base, delta);
      } else {
        due = addDays(base, delta);
      }
      text = text.replace(m[0], ' ');
      break;
    }
  }

  text = text.replace(/^(?:之前|前|以前)/, ' ');
  text = text.replace(/(之前|前)\s*给/, '给');
  text = text.replace(/(^|\s)(?:下午|上午|晚上|中午|早上|早晨)(?=\s|给|交|去|和|把|要|$)/g, '$1');
  text = text.replace(/^\s*(?:下午|上午|晚上|中午|早上|早晨)/, '');
  text = text.replace(/[，,；;]\s*$/g, '').replace(/^\s*[，,；;]\s*/, '').replace(/\s{2,}/g, ' ').trim();

  return { title: text || rawInput.trim(), due, priority, tags, ...(project ? { project } : {}), ...(codeStage ? { codeStage } : {}) };
}

export function priorityRank(p: Priority): number {
  return p === 'high' ? 0 : p === 'medium' ? 1 : p === 'low' ? 2 : 3;
}
