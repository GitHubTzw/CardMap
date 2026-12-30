import { create } from 'zustand';
import type { CardMapSettings, CodeStage, FileDoc, LineRangeOp, Scope, Task, TaskInput, TaskStatus, ToastMessage, UndoEntry, ViewMode } from '../types';
import { buildTaskBlock, findInsertionIndex, generateBlockId, parseTasksFromFiles, sanitizeProjectName, serializeTaskLine, splitContentLines, taskBlockExtraLines, todayStr, type TaskLinePatch } from '../lib/markdown';
import {
  applyMarkdownOps, getVaultSnapshot, listenVaultChanges, moveToTrash, notifySystem, openWorkspace,
  pickTextFile, saveFileDialog, saveSettings, startupInfo, writeExportFile, writeTextFile,
} from '../lib/backend';
import { buildTemplate, makeTaskNode, toJsonCanvas, type TemplateKey } from '../lib/canvas';

const DEFAULT_SETTINGS: CardMapSettings = {
  autoRestorePins: true,
  hideCompletedAfter3s: true,
  snapGuides: true,
  showMiniMap: true,
  notifications: false,
  remindersEnabled: true,
  defaultList: 'inbox.md',
  sidebarCollapsed: false,
  customProjects: [],
  canvasViewports: {},
};

interface PomodoroState {
  taskId: string | null;
  taskTitle: string;
  secondsLeft: number;
  running: boolean;
}

interface CardMapStore {
  ready: boolean;
  loading: boolean;
  root: string;
  mdFiles: FileDoc[];
  canvasFiles: FileDoc[];
  tasks: Task[];
  settings: CardMapSettings;
  view: ViewMode;
  scope: Scope;
  activeCanvas: string;
  undoStack: UndoEntry[];
  selectMode: boolean;
  selectedIds: string[];
  hiddenCompletedIds: string[];
  highlightTaskId: string | null;
  toast: ToastMessage | null;
  pendingBlockedPrompt: { taskIds: string[] } | null;
  externalVersion: number;
  pomodoro: PomodoroState;

  initialize: () => Promise<void>;
  openFolderAsWorkspace: (path: string) => Promise<void>;
  loadFromDisk: (quiet?: boolean) => Promise<void>;
  setView: (view: ViewMode) => void;
  setScope: (scope: Scope) => void;
  setActiveCanvas: (path: string) => void;
  updateSettings: (patch: Partial<CardMapSettings>) => void;
  pushToast: (text: string, kind?: ToastMessage['kind'], extra?: Partial<ToastMessage>) => void;
  clearToast: () => void;
  undo: () => Promise<void>;

  createTask: (input: TaskInput, skipUndo?: boolean) => Promise<Task | null>;
  updateTask: (id: string, patch: TaskLinePatch & { note?: string }, skipUndo?: boolean) => Promise<boolean>;
  setTaskStatus: (id: string, status: TaskStatus, skipUndo?: boolean) => Promise<boolean>;
  openBlockedReasonPrompt: (taskIds: string[]) => void;
  confirmBlockedReason: (reason: string) => Promise<boolean>;
  skipBlockedReason: () => Promise<boolean>;
  toggleTaskDone: (id: string) => Promise<boolean>;
  deleteTask: (id: string, skipUndo?: boolean) => Promise<boolean>;
  moveTaskToList: (id: string, targetFile: string, skipUndo?: boolean) => Promise<boolean>;

  setSelectMode: (value: boolean) => void;
  toggleSelected: (id: string) => void;
  setSelectedIds: (ids: string[]) => void;
  batchDeleteTasks: (ids: string[]) => Promise<number>;
  batchUpdateTasks: (ids: string[], patch: { status?: TaskStatus; project?: string | null; codeStage?: CodeStage | null }) => Promise<boolean>;
  createProject: (name: string) => void;
  renameProject: (oldName: string, nextName: string) => Promise<void>;
  removeProjectGroup: (name: string) => Promise<void>;

  createList: (name: string) => Promise<string | null>;
  deleteListFile: (path: string) => Promise<void>;
  createCanvas: (name: string, template: TemplateKey) => Promise<string | null>;
  addTaskToCanvas: (canvasPath: string, taskId: string) => Promise<boolean>;
  deleteCanvasFile: (path: string) => Promise<void>;
  saveCanvasViewport: (path: string, viewport: { x: number; y: number; zoom: number }) => void;

  exportAllMarkdown: () => Promise<void>;
  importMarkdown: () => Promise<void>;

  startPomodoro: (taskId: string, title: string) => void;
  togglePomodoro: () => void;
  resetPomodoro: () => void;
  tickPomodoro: () => void;
}

let toastSeq = 1;
let initStarted = false;
let listenerCleanup: (() => void) | null = null;
let watcherTimer: ReturnType<typeof setTimeout> | null = null;
let pendingWrites = 0;
let refreshQueued = false;
let settingsTimer: ReturnType<typeof setTimeout> | null = null;
let lastSettingsToSave: CardMapSettings | null = null;
const hiddenTimers = new Map<string, ReturnType<typeof setTimeout>>();

function cleanSettings(raw: Record<string, unknown> | undefined): CardMapSettings {
  return {
    ...DEFAULT_SETTINGS,
    ...(raw || {}),
    canvasViewports: { ...DEFAULT_SETTINGS.canvasViewports, ...((raw?.canvasViewports as CardMapSettings['canvasViewports']) || {}) },
    hideCompletedAfter3s: raw?.hideCompletedAfter3s !== undefined ? Boolean(raw.hideCompletedAfter3s) : DEFAULT_SETTINGS.hideCompletedAfter3s,
    customProjects: Array.isArray(raw?.customProjects) ? (raw.customProjects as unknown[]).map(String).filter(Boolean) : [],
    remindersEnabled: raw?.remindersEnabled !== undefined ? Boolean(raw.remindersEnabled) : true,
  };
}

function scheduleHiddenCleanup(ids: string[]) {
  setTimeout(() => {
    const s = useStore.getState();
    const remaining = s.hiddenCompletedIds.filter((x) => !ids.includes(x));
    if (remaining.length !== s.hiddenCompletedIds.length) useStore.setState({ hiddenCompletedIds: remaining });
  }, 12000);
}

async function freshTasks(): Promise<{ tasks: Task[]; files: FileDoc[] }> {
  const snap = await getVaultSnapshot();
  return { tasks: parseTasksFromFiles(snap.markdownFiles).tasks, files: snap.markdownFiles };
}

async function findFreshTask(id: string): Promise<Task | undefined> {
  const { tasks } = await freshTasks();
  return tasks.find((t) => t.id === id);
}

async function updateCanvasRefs(oldFile: string, newFile: string, taskId: string) {
  const snap = await getVaultSnapshot();
  for (const c of snap.canvasFiles) {
    try {
      const parsed = JSON.parse(c.content);
      let changed = false;
      if (Array.isArray(parsed.nodes)) {
        for (const n of parsed.nodes) {
          if (n.file === oldFile && typeof n.subpath === 'string' && n.subpath.includes(`^${taskId}`)) {
            n.file = newFile;
            changed = true;
          }
        }
      }
      if (changed) await writeTextFile(c.path, JSON.stringify(parsed, null, 2), false, true);
    } catch { /* 忽略非标准 JSON 的画布 */ }
  }
}

export const useStore = create<CardMapStore>((set, get) => {
  async function applySnapshot(snap: Awaited<ReturnType<typeof getVaultSnapshot>>) {
    let { tasks, missingIds } = parseTasksFromFiles(snap.markdownFiles);
    if (missingIds.size > 0) {
      for (const [path, ops] of missingIds.entries()) {
        try { await applyMarkdownOps(path, ops); } catch { /* 若外部同时修改则下次加载再试 */ }
      }
      const refreshed = await getVaultSnapshot();
      snap = refreshed;
      tasks = parseTasksFromFiles(snap.markdownFiles).tasks;
    }
    const settings = settingsTimer && lastSettingsToSave ? lastSettingsToSave : cleanSettings(snap.settings);
    const prev = get();
    const activeCanvas = prev.activeCanvas && snap.canvasFiles.some((c) => c.path === prev.activeCanvas)
      ? prev.activeCanvas
      : snap.canvasFiles[0]?.path || '';
    let scope = prev.scope;
    const scopedPath = scope.type === 'list' ? scope.path : null;
    if (scopedPath && !snap.markdownFiles.some((f) => f.path === scopedPath)) scope = { type: 'all' };
    set({ root: snap.root, mdFiles: snap.markdownFiles, canvasFiles: snap.canvasFiles, tasks, settings, activeCanvas, scope, ready: true, loading: false });
  }

  function pushUndo(entry: UndoEntry) {
    set({ undoStack: [...get().undoStack.slice(-39), entry] });
  }

  async function writeGuarded(work: () => Promise<void>): Promise<boolean> {
    pendingWrites++;
    try {
      await work();
      return true;
    } catch (err) {
      get().pushToast(err instanceof Error ? err.message : String(err), 'error');
      return false;
    } finally {
      pendingWrites--;
      await get().loadFromDisk(true);
      if (pendingWrites === 0 && refreshQueued) {
        refreshQueued = false;
        setTimeout(() => void get().loadFromDisk(true), 150);
      }
    }
  }

  async function deleteBlockInternal(id: string, skipUndo: boolean): Promise<boolean> {
    const current = await findFreshTask(id);
    if (!current) { await get().loadFromDisk(true); return false; }
    const beforeRaw = [...current.rawLines];
    const beforeFile = current.file;
    const beforeLine = current.line;
    const ok = await writeGuarded(async () => {
      await applyMarkdownOps(beforeFile, [{ start: beforeLine, end: current.endLine, expected: current.rawLines, replacement: [] }]);
    });
    if (ok && !skipUndo) {
      pushUndo({
        label: `删除「${current.title}」`,
        undo: async () => {
          const { files } = await freshTasks();
          let doc = files.find((f) => f.path === beforeFile);
          if (!doc) {
            doc = await writeTextFile(beforeFile, `# ${beforeFile.split('/').pop()?.replace(/\.md$/, '') || '清单'}\n\n`, false, true);
          }
          const lines = splitContentLines(doc.content);
          const idx = Math.min(beforeLine, lines.length);
          await applyMarkdownOps(beforeFile, [{ start: idx, end: idx, expected: [], replacement: beforeRaw }]);
          await get().loadFromDisk(true);
        },
      });
    }
    return ok;
  }

  return {
    ready: false,
    loading: true,
    root: '',
    mdFiles: [],
    canvasFiles: [],
    tasks: [],
    settings: DEFAULT_SETTINGS,
    view: 'dashboard',
    scope: { type: 'all' },
    activeCanvas: '',
    undoStack: [],
    selectMode: false,
    selectedIds: [],
    hiddenCompletedIds: [],
    highlightTaskId: null,
    toast: null,
    pendingBlockedPrompt: null,
    externalVersion: 0,
    pomodoro: { taskId: null, taskTitle: '', secondsLeft: 25 * 60, running: false },

    initialize: async () => {
      if (initStarted) return;
      initStarted = true;
      set({ loading: true });
      try {
        const info = await startupInfo();
        const preferred = info.lastWorkspace || info.defaultWorkspace;
        let snap;
        try {
          snap = await openWorkspace(preferred);
        } catch {
          snap = await openWorkspace(info.defaultWorkspace);
        }
        await applySnapshot(snap);
        listenerCleanup = listenVaultChanges(() => {
          if (watcherTimer) clearTimeout(watcherTimer);
          watcherTimer = setTimeout(() => {
            if (pendingWrites > 0) { refreshQueued = true; return; }
            void get().loadFromDisk(true);
          }, 420);
        });
        window.addEventListener('beforeunload', () => listenerCleanup?.());
      } catch (err) {
        set({ loading: false, ready: true });
        get().pushToast(err instanceof Error ? err.message : '打开工作区失败', 'error');
      }
    },

    openFolderAsWorkspace: async (path: string) => {
      set({ loading: true });
      try {
        const snap = await openWorkspace(path);
        await applySnapshot(snap);
        get().pushToast(`已打开工作区：${path}`, 'success');
      } catch (err) {
        set({ loading: false });
        get().pushToast(err instanceof Error ? err.message : '切换工作区失败', 'error');
      }
    },

    loadFromDisk: async (quiet = true) => {
      try {
        const snap = await getVaultSnapshot();
        await applySnapshot(snap);
        if (!quiet) set({ externalVersion: get().externalVersion + 1 });
      } catch {
        // 切换工作区时旧监听事件可能晚到，忽略即可
      }
    },

    setView: (view) => set({ view, selectMode: false, selectedIds: [] }),
    setScope: (scope) => set((st) => ({ scope, view: st.view === 'dashboard' ? 'list' : st.view, selectMode: false, selectedIds: [] })),
    setActiveCanvas: (path) => set({ activeCanvas: path, view: 'canvas' }),

    updateSettings: (patch) => {
      const next = { ...get().settings, ...patch };
      set({ settings: next });
      lastSettingsToSave = next;
      if (settingsTimer) clearTimeout(settingsTimer);
      settingsTimer = setTimeout(() => {
        settingsTimer = null;
        if (lastSettingsToSave) void saveSettings(lastSettingsToSave).catch(() => {});
      }, 350);
    },

    pushToast: (text, kind = 'info', extra = {}) => {
      const id = toastSeq++;
      set({ toast: { id, text, kind, ...extra } });
      setTimeout(() => {
        if (get().toast?.id === id) set({ toast: null });
      }, extra.actionLabel ? 6500 : kind === 'error' ? 6000 : 3600);
    },
    clearToast: () => set({ toast: null }),

    undo: async () => {
      const stack = get().undoStack;
      const last = stack[stack.length - 1];
      if (!last) { get().pushToast('没有可撤销的操作'); return; }
      set({ undoStack: stack.slice(0, -1) });
      try {
        await last.undo();
        get().pushToast(`已撤销：${last.label}`, 'success');
      } catch (e) {
        get().pushToast(`撤销失败：${e instanceof Error ? e.message : e}`, 'error');
        throw e;
      }
    },

    createTask: async (input, skipUndo = false) => {
      const currentScope = get().scope;
      const targetFile = input.file || (currentScope.type === 'list' ? currentScope.path : get().settings.defaultList || 'inbox.md');
      const project = input.project !== undefined ? sanitizeProjectName(input.project) : (currentScope.type === 'project' ? currentScope.name : undefined);
      const cleanTitle = input.title.trim();
      if (!cleanTitle) { get().pushToast('请先输入任务标题', 'error'); return null; }
      pendingWrites++;
      let blockId = '';
      try {
        const initialSnap = await getVaultSnapshot();
        if (!initialSnap.markdownFiles.some((f) => f.path === targetFile)) {
          await writeTextFile(targetFile, `# ${targetFile.split('/').pop()?.replace(/\.md$/, '') || '清单'}\n\n`, false, true);
        }
        const snap = await getVaultSnapshot();
        const parsed = parseTasksFromFiles(snap.markdownFiles).tasks;
        const used = new Set(parsed.map((t) => t.id));
        blockId = generateBlockId(used);
        const doc = snap.markdownFiles.find((f) => f.path === targetFile)!;
        const fileTasks = parsed.filter((t) => t.file === targetFile);
        const idx = findInsertionIndex(doc.content, fileTasks);
        const replacement = buildTaskBlock({ ...input, project, title: cleanTitle }, blockId);
        await applyMarkdownOps(targetFile, [{ start: idx, end: idx, expected: [], replacement }]);
      } catch (err) {
        get().pushToast(err instanceof Error ? err.message : '新建任务失败', 'error');
        return null;
      } finally {
        pendingWrites = Math.max(0, pendingWrites - 1);
        await get().loadFromDisk(true);
      }

      if (!skipUndo && blockId) {
        pushUndo({
          label: `新建「${cleanTitle}」`,
          undo: async () => { await deleteBlockInternal(blockId, true); },
        });
      }
      return blockId ? get().tasks.find((t) => t.id === blockId) || null : null;
    },

    updateTask: async (id, patch, skipUndo = false) => {
      const before = await findFreshTask(id);
      if (!before) { get().pushToast('这张任务卡片在外部已被删除或移动', 'error'); await get().loadFromDisk(true); return false; }
      const line = serializeTaskLine(before, patch);
      const replacement = [line, ...taskBlockExtraLines(before, patch)];
      const ok = await writeGuarded(async () => {
        await applyMarkdownOps(before.file, [{ start: before.line, end: before.endLine, expected: before.rawLines, replacement }]);
      });
      if (ok && !skipUndo) {
        pushUndo({
          label: `修改「${before.title}」`,
          undo: async () => {
            const cur = await findFreshTask(id);
            if (!cur) return;
            await applyMarkdownOps(cur.file, [{ start: cur.line, end: cur.endLine, expected: cur.rawLines, replacement: before.rawLines }]);
            await get().loadFromDisk(true);
          },
        });
      }
      return ok;
    },

    setTaskStatus: async (id, status, skipUndo = false) => {
      const before = get().tasks.find((t) => t.id === id);
      // 从非受阻进入受阻：先弹出受阻原因填写卡片，确认或选择暂不填写后再落盘
      if (status === 'blocked' && before && before.status !== 'blocked') {
        set({ pendingBlockedPrompt: { taskIds: [id] } });
        return true;
      }
      return get().updateTask(id, { status }, skipUndo).then((ok) => {
        if (ok && status === 'done' && before && before.status !== 'done') {
          get().pushToast(`已完成「${before.title}」`, 'success');
        }
        return ok;
      });
    },

    openBlockedReasonPrompt: (taskIds) => {
      const clean = Array.from(new Set(taskIds)).filter((id) => get().tasks.some((t) => t.id === id));
      if (clean.length) set({ pendingBlockedPrompt: { taskIds: clean } });
    },

    confirmBlockedReason: async (reason) => {
      const prompt = get().pendingBlockedPrompt;
      if (!prompt) return false;
      const wasBlockedOnly = prompt.taskIds.every((id) => get().tasks.find((t) => t.id === id)?.status === 'blocked');
      set({ pendingBlockedPrompt: null });
      const clean = reason.trim();
      let allOk = true;
      for (const id of prompt.taskIds) {
        const ok = await get().updateTask(id, { status: 'blocked', blockedReason: clean || null });
        allOk = allOk && ok;
      }
      if (allOk) {
        const label = wasBlockedOnly ? '已更新受阻原因' : (clean ? '已设为受阻并记录原因' : '已设为受阻');
        get().pushToast(label, 'success', { actionLabel: '撤销', onAction: () => void get().undo() });
      }
      return allOk;
    },

    skipBlockedReason: async () => {
      const prompt = get().pendingBlockedPrompt;
      if (!prompt) return false;
      set({ pendingBlockedPrompt: null });
      let allOk = true;
      let changed = false;
      for (const id of prompt.taskIds) {
        const cur = get().tasks.find((t) => t.id === id);
        if (!cur || cur.status === 'blocked') continue;
        const ok = await get().updateTask(id, { status: 'blocked', blockedReason: null });
        allOk = allOk && ok;
        changed = true;
      }
      if (allOk && changed) {
        get().pushToast('已设为受阻（未填写原因，点卡片上「补充受阻原因」可随时添加）', 'info', { actionLabel: '撤销', onAction: () => void get().undo() });
      }
      return allOk;
    },

    toggleTaskDone: async (id) => {
      const task = get().tasks.find((t) => t.id === id);
      if (!task) return false;
      const next: TaskStatus = task.status === 'done' ? 'todo' : 'done';
      const ok = await get().updateTask(id, { status: next });
      if (ok && next === 'done') {
        get().pushToast('已完成，文件已更新', 'success', { actionLabel: '撤销', onAction: () => get().undo() });
        if (get().settings.hideCompletedAfter3s) {
          const timer = hiddenTimers.get(id);
          if (timer) clearTimeout(timer);
          hiddenTimers.set(id, setTimeout(() => {
            useStore.setState((s) => ({ hiddenCompletedIds: Array.from(new Set([...s.hiddenCompletedIds, id])) }));
            hiddenTimers.delete(id);
            scheduleHiddenCleanup([id]);
          }, 3000));
        }
      } else if (ok) {
        hiddenTimers.get(id) && clearTimeout(hiddenTimers.get(id)!);
        set({ hiddenCompletedIds: get().hiddenCompletedIds.filter((x) => x !== id) });
      }
      return ok;
    },

    deleteTask: async (id, skipUndo = false) => deleteBlockInternal(id, skipUndo),

    moveTaskToList: async (id, targetFile, skipUndo = false) => {
      const before = await findFreshTask(id);
      if (!before || before.file === targetFile) return false;
      const sourceFile = before.file;
      const beforeRaw = [...before.rawLines];
      let insertedIndex = -1;
      const ok = await writeGuarded(async () => {
        let snap = await getVaultSnapshot();
        if (!snap.markdownFiles.some((f) => f.path === targetFile)) {
          await writeTextFile(targetFile, `# ${targetFile.split('/').pop()?.replace(/\.md$/, '') || '清单'}\n\n`, false, true);
          snap = await getVaultSnapshot();
        }
        const allParsed = parseTasksFromFiles(snap.markdownFiles).tasks;
        const targetDoc = snap.markdownFiles.find((f) => f.path === targetFile)!;
        const insertAt = findInsertionIndex(targetDoc.content, allParsed.filter((t) => t.file === targetFile));
        insertedIndex = insertAt;
        // 先写入目标文件，再删除源行；失败时回滚目标文件
        await applyMarkdownOps(targetFile, [{ start: insertAt, end: insertAt, expected: [], replacement: beforeRaw }]);
        try {
          await applyMarkdownOps(sourceFile, [{ start: before.line, end: before.endLine, expected: before.rawLines, replacement: [] }]);
        } catch (err) {
          const targetAfter = (await getVaultSnapshot()).markdownFiles.find((f) => f.path === targetFile);
          if (targetAfter) {
            const lines = splitContentLines(targetAfter.content);
            await applyMarkdownOps(targetFile, [{ start: insertAt, end: insertAt + beforeRaw.length, expected: lines.slice(insertAt, insertAt + beforeRaw.length), replacement: [] }]);
          }
          throw err;
        }
        await updateCanvasRefs(sourceFile, targetFile, id);
      });
      if (ok && !skipUndo) {
        pushUndo({
          label: `移动「${before.title}」`,
          undo: async () => {
            const cur = await findFreshTask(id);
            if (!cur) return;
            await applyMarkdownOps(cur.file, [{ start: cur.line, end: cur.endLine, expected: cur.rawLines, replacement: [] }]);
            const doc = (await getVaultSnapshot()).markdownFiles.find((f) => f.path === sourceFile);
            const lines = doc ? splitContentLines(doc.content) : [];
            const at = Math.min(beforeLineSafe(before), lines.length);
            await applyMarkdownOps(sourceFile, [{ start: at, end: at, expected: [], replacement: beforeRaw }]);
            await updateCanvasRefs(cur.file, sourceFile, id);
            await get().loadFromDisk(true);
            void insertedIndex;
          },
        });
      }
      return ok;
    },

    setSelectMode: (value) => set(value ? { selectMode: true } : { selectMode: false, selectedIds: [] }),

    toggleSelected: (id) => {
      const cur = get().selectedIds;
      set({ selectedIds: cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id] });
    },

    setSelectedIds: (ids) => set({ selectedIds: Array.from(new Set(ids)) }),

    batchDeleteTasks: async (ids) => {
      const unique = Array.from(new Set(ids)).filter(Boolean);
      if (!unique.length) return 0;
      const { tasks: fresh } = await freshTasks();
      const targets = fresh.filter((t) => unique.includes(t.id));
      if (!targets.length) { await get().loadFromDisk(true); return 0; }
      const byFile = new Map<string, Task[]>();
      for (const t of targets) {
        const arr = byFile.get(t.file) || [];
        arr.push(t);
        byFile.set(t.file, arr);
      }
      for (const arr of byFile.values()) arr.sort((a, b) => a.line - b.line);
      const ok = await writeGuarded(async () => {
        for (const [file, arr] of byFile.entries()) {
          const ops = [...arr].reverse().map((t) => ({ start: t.line, end: t.endLine, expected: t.rawLines, replacement: [] as string[] }));
          await applyMarkdownOps(file, ops);
        }
      });
      if (!ok) return 0;
      set({ selectedIds: [], selectMode: false });
      pushUndo({
        label: `批量删除 ${targets.length} 张卡片`,
        undo: async () => {
          for (const [file, arr] of byFile.entries()) {
            for (const item of arr) {
              const { files } = await freshTasks();
              const doc = files.find((f) => f.path === file);
              const lines = doc ? splitContentLines(doc.content) : [];
              const idx = Math.min(item.line, lines.length);
              await applyMarkdownOps(file, [{ start: idx, end: idx, expected: [], replacement: item.rawLines }]);
            }
          }
          await get().loadFromDisk(true);
        },
      });
      get().pushToast(`已删除 ${targets.length} 张卡片`, 'success', { actionLabel: '撤销', onAction: () => void get().undo() });
      return targets.length;
    },

    batchUpdateTasks: async (ids, patch) => {
      const unique = Array.from(new Set(ids)).filter(Boolean);
      if (!unique.length) return false;
      const { tasks: fresh } = await freshTasks();
      const targets = fresh.filter((t) => unique.includes(t.id));
      if (!targets.length) return false;
      const byFile = new Map<string, Task[]>();
      for (const t of targets) {
        const arr = byFile.get(t.file) || [];
        arr.push(t);
        byFile.set(t.file, arr);
      }
      const written = new Map<string, string[]>();
      for (const arr of byFile.values()) arr.sort((a, b) => b.line - a.line);
      const ok = await writeGuarded(async () => {
        for (const [file, arr] of byFile.entries()) {
          const ops = arr.map((t) => {
            const nextRaw = [serializeTaskLine(t, patch), ...taskBlockExtraLines(t, patch)];
            written.set(t.id, nextRaw);
            return { start: t.line, end: t.endLine, expected: t.rawLines, replacement: nextRaw };
          });
          await applyMarkdownOps(file, ops);
        }
      });
      if (!ok) return false;
      set({ selectedIds: [], selectMode: false });
      pushUndo({
        label: '批量修改任务',
        undo: async () => {
          for (const [file, arr] of byFile.entries()) {
            const ops = arr.map((t) => ({ start: t.line, end: t.line + (written.get(t.id)?.length || 1), expected: written.get(t.id) || [], replacement: t.rawLines }));
            await applyMarkdownOps(file, ops);
          }
          await get().loadFromDisk(true);
        },
      });
      return true;
    },

    createProject: (name) => {
      const safe = sanitizeProjectName(name);
      if (!safe) { get().pushToast('请输入项目分组名称', 'error'); return; }
      const custom = get().settings.customProjects || [];
      if (!custom.includes(safe)) get().updateSettings({ customProjects: [...custom, safe] });
      set({ scope: { type: 'project', name: safe }, selectMode: false, selectedIds: [] });
    },

    renameProject: async (oldName, nextName) => {
      const next = sanitizeProjectName(nextName);
      if (!next || next === oldName) return;
      const ids = get().tasks.filter((t) => t.project === oldName).map((t) => t.id);
      if (ids.length) await get().batchUpdateTasks(ids, { project: next });
      const custom = (get().settings.customProjects || []).filter((p) => p !== oldName);
      if (!custom.includes(next)) custom.push(next);
      get().updateSettings({ customProjects: custom });
      if (get().scope.type === 'project' && (get().scope as { name?: string }).name === oldName) {
        set({ scope: { type: 'project', name: next } });
      }
    },

    removeProjectGroup: async (name) => {
      const ids = get().tasks.filter((t) => t.project === name).map((t) => t.id);
      if (ids.length) await get().batchUpdateTasks(ids, { project: null });
      get().updateSettings({ customProjects: (get().settings.customProjects || []).filter((p) => p !== name) });
      if (get().scope.type === 'project' && (get().scope as { name?: string }).name === name) {
        set({ scope: { type: 'all' } });
      }
    },

    createList: async (name) => {
      const safe = name.trim().replace(/[\\/:*?"<>|#]/g, '-').replace(/\.md$/i, '').slice(0, 60);
      if (!safe) { get().pushToast('请输入清单名称', 'error'); return null; }
      const path = `lists/${safe}.md`;
      try {
        await writeTextFile(path, `# ${safe}\n\n`, true, false);
        await get().loadFromDisk(true);
        set({ scope: { type: 'list', path }, view: 'list' });
        get().pushToast(`已创建清单「${safe}」`, 'success');
        return path;
      } catch (err) {
        get().pushToast(err instanceof Error ? err.message : '创建清单失败', 'error');
        return null;
      }
    },

    deleteListFile: async (path) => {
      try {
        await moveToTrash(path);
        set({ scope: { type: 'all' } });
        await get().loadFromDisk(true);
        get().pushToast('清单已移入 .cardmap/trash 回收目录', 'success');
      } catch (err) { get().pushToast(err instanceof Error ? err.message : '删除失败', 'error'); }
    },

    createCanvas: async (name, template) => {
      const safe = name.trim().replace(/[\\/:*?"<>|#]/g, '-').slice(0, 60);
      if (!safe) { get().pushToast('请输入画布名称', 'error'); return null; }
      let path = `boards/${safe}.canvas`;
      let i = 2;
      while (get().canvasFiles.some((c) => c.path === path)) {
        path = `boards/${safe} ${i}.canvas`;
        i++;
      }
      try {
        const built = buildTemplate(template, get().tasks);
        const content = toJsonCanvas(built.nodes, built.edges, new Map(get().tasks.map((t) => [t.id, t])));
        await writeTextFile(path, content, true, false);
        await get().loadFromDisk(true);
        set({ activeCanvas: path, view: 'canvas' });
        get().pushToast(`画布「${path.split('/').pop()?.replace(/\.canvas$/, '')}」已创建`, 'success');
        return path;
      } catch (err) {
        get().pushToast(err instanceof Error ? err.message : '创建画布失败', 'error');
        return null;
      }
    },

    addTaskToCanvas: async (canvasPath, taskId) => {
      const doc = get().canvasFiles.find((c) => c.path === canvasPath);
      const task = get().tasks.find((t) => t.id === taskId);
      if (!doc || !task) return false;
      try {
        const parsed = JSON.parse(doc.content || '{"nodes":[],"edges":[]}');
        const nodes = Array.isArray(parsed.nodes) ? parsed.nodes : [];
        if (nodes.some((n: Record<string, unknown>) => String(n.subpath || '').includes(`^${taskId}`))) {
          set({ activeCanvas: canvasPath, view: 'canvas' });
          get().pushToast('这张卡片已经在画布上了');
          return true;
        }
        const col = nodes.filter((n: Record<string, unknown>) => n.type !== 'group').length % 3;
        const row = Math.floor(nodes.filter((n: Record<string, unknown>) => n.type !== 'group').length / 3);
        nodes.push({ id: `task-${taskId}-${Math.random().toString(36).slice(2, 6)}`, type: 'file', file: task.file, subpath: `#^${taskId}`, x: 40 + col * 320, y: 40 + row * 165, width: 280, height: 118 });
        parsed.nodes = nodes;
        if (!Array.isArray(parsed.edges)) parsed.edges = [];
        await writeTextFile(canvasPath, JSON.stringify(parsed, null, 2), false, true);
        set({ activeCanvas: canvasPath, view: 'canvas' });
        get().pushToast(`已将「${task.title}」放到画布`, 'success');
        return true;
      } catch (err) {
        get().pushToast(err instanceof Error ? err.message : '添加到画布失败', 'error');
        return false;
      }
    },

    deleteCanvasFile: async (path) => {
      try {
        await moveToTrash(path);
        await get().loadFromDisk(true);
        get().pushToast('画布文件已移入回收目录', 'success');
      } catch (err) { get().pushToast(err instanceof Error ? err.message : '删除画布失败', 'error'); }
    },

    saveCanvasViewport: (path, viewport) => {
      const current = get().settings.canvasViewports;
      set({ settings: { ...get().settings, canvasViewports: { ...current, [path]: viewport } } });
      if (settingsTimer) clearTimeout(settingsTimer);
      settingsTimer = setTimeout(() => { void saveSettings(get().settings).catch(() => {}); }, 700);
    },

    exportAllMarkdown: async () => {
      const groups = new Map<string, Task[]>();
      for (const t of get().tasks) {
        const arr = groups.get(t.file) || [];
        arr.push(t);
        groups.set(t.file, arr);
      }
      let out = `# CardMap 任务导出\n\n> 导出时间：${new Date().toLocaleString('zh-CN')}\n`;
      for (const [file, list] of groups.entries()) {
        out += `\n## ${file}\n\n`;
        for (const t of list) {
          const pseudo = t;
          out += `${serializeTaskLine(pseudo)}\n`;
          for (const n of taskBlockExtraLines(t)) out += `${n}\n`;
        }
      }
      const target = await saveFileDialog(`CardMap任务-${todayStr()}.md`, ['md']);
      if (!target) return;
      try {
        await writeExportFile(target, out);
        get().pushToast('Markdown 导出成功', 'success');
      } catch (err) { get().pushToast(err instanceof Error ? err.message : '导出失败', 'error'); }
    },

    importMarkdown: async () => {
      const picked = await pickTextFile(['md', 'markdown', 'txt']);
      if (!picked) return;
      const importScope = get().scope;
      const targetFile = importScope.type === 'list' ? importScope.path : get().settings.defaultList || 'inbox.md';
      try {
        const parsed = parseTasksFromFiles([{ path: 'import.md', content: picked.content }]).tasks;
        if (!parsed.length) { get().pushToast('所选文件里没有找到 Markdown 任务（- [ ] 格式）'); return; }
        pendingWrites++;
        try {
          const snap = await getVaultSnapshot();
          let doc = snap.markdownFiles.find((f) => f.path === targetFile);
          if (!doc) { await writeTextFile(targetFile, `# 导入清单\n\n`, false, true); doc = (await getVaultSnapshot()).markdownFiles.find((f) => f.path === targetFile)!; }
          const existingTasks = parseTasksFromFiles(snap.markdownFiles).tasks;
          const used = new Set(existingTasks.map((t) => t.id));
          const idx = findInsertionIndex(doc.content, existingTasks.filter((t) => t.file === targetFile));
          const replacement: string[] = [];
          for (const t of parsed) {
            const blockId = generateBlockId(used);
            const copy = { ...t, id: blockId };
            replacement.push(serializeTaskLine(copy), ...taskBlockExtraLines(copy));
          }
          await applyMarkdownOps(targetFile, [{ start: idx, end: idx, expected: [], replacement }]);
        } finally { pendingWrites--; }
        await get().loadFromDisk(true);
        get().pushToast(`成功导入 ${parsed.length} 条任务到 ${targetFile}`, 'success');
      } catch (err) { get().pushToast(err instanceof Error ? err.message : '导入失败', 'error'); }
    },

    startPomodoro: (taskId, title) => set({ pomodoro: { taskId, taskTitle: title, secondsLeft: 25 * 60, running: true } }),
    togglePomodoro: () => set({ pomodoro: { ...get().pomodoro, running: !get().pomodoro.running } }),
    resetPomodoro: () => set({ pomodoro: { taskId: null, taskTitle: '', secondsLeft: 25 * 60, running: false } }),
    tickPomodoro: () => {
      const p = get().pomodoro;
      if (!p.running) return;
      if (p.secondsLeft > 1) { set({ pomodoro: { ...p, secondsLeft: p.secondsLeft - 1 } }); return; }
      set({ pomodoro: { ...p, secondsLeft: 0, running: false } });
      if (p.taskId) {
        void (async () => {
          const t = get().tasks.find((x) => x.id === p.taskId);
          if (t) {
            const stamp = new Date().toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
            await get().updateTask(t.id, { note: `${t.note ? `${t.note}\n` : ''}🍅 ${stamp} 完成一次 25 分钟专注` }, true);
          }
        })();
      }
      get().pushToast('🍅 番茄钟完成！休息一下吧，专注记录已写入任务备注', 'success');
      void notifySystem('CardMap 番茄钟完成', `「${p.taskTitle}」专注结束，记得休息一下`);
    },
  };
});

function beforeLineSafe(t: Task): number { return t.line; }

export function scopeLabel(scope: Scope, rootName = ''): string {
  if (scope.type === 'all') return '全部任务';
  if (scope.type === 'today') return '今天到期';
  if (scope.type === 'inbox') return '收件箱';
  if (scope.type === 'starred') return '星标待办';
  if (scope.type === 'project') return scope.name || '项目分组';
  return scope.path.split('/').pop()?.replace(/\.md$/i, '') || rootName;
}

