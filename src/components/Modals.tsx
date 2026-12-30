import { useEffect, useMemo, useRef, useState } from 'react';
import Fuse from 'fuse.js';
import {
  ArrowRight, Ban, BellRing, CalendarDays, Check, CheckCircle2, Circle, CircleDashed, CircleDot, Clock, Download,
  ExternalLink, FileText, FolderOpen, GitBranch, HardDrive, Info, Keyboard, LayoutTemplate,
  Palette, Play, Plus, Search, ShieldCheck, Sparkles, Star, Tag, Trash2, Upload, X, Zap,
} from 'lucide-react';
import type { CodeStage, Priority, Task, TaskInput, TaskStatus } from '../types';
import { CODE_STAGE_META, CODE_STAGE_ORDER, STATUS_META } from '../types';
import { useStore } from '../store/useStore';
import { addDays, colorForProject, formatHumanDate, parseQuickCapture, sanitizeProjectName, todayStr } from '../lib/markdown';
import { notifySystem, openInExplorer, pickFolder, getAutostart, setAutostart } from '../lib/backend';
import { toLocalDateStr } from '../lib/markdown';
import type { TemplateKey } from '../lib/canvas';
import MarkdownDescEditor from './MarkdownDescEditor';
import { CodeStageIcon, CodeStageVars } from './CodeStageBadge';
import { buildRemindPresets, formatRemindLabel } from '../lib/reminder';
import { BLOCK_REASON_SUGGESTIONS } from './BlockedReasonModal';

export interface TaskDefaults extends Partial<TaskInput> { due?: string; }

export function TaskModal({ task, defaults, onClose }: { task?: Task | null; defaults?: TaskDefaults; onClose: () => void }) {
  const mdFiles = useStore((s) => s.mdFiles);
  const scope = useStore((s) => s.scope);
  const createTask = useStore((s) => s.createTask);
  const updateTask = useStore((s) => s.updateTask);
  const moveTaskToList = useStore((s) => s.moveTaskToList);
  const deleteTask = useStore((s) => s.deleteTask);
  const startPomodoro = useStore((s) => s.startPomodoro);
  const liveTask = useStore((s) => (task ? s.tasks.find((t) => t.id === task.id) : undefined));
  const customProjects = useStore((s) => s.settings.customProjects);
  const allTasks = useStore((s) => s.tasks);
  const projectOptions = useMemo(() => {
    const s = new Set<string>(customProjects || []);
    allTasks.forEach((t) => { if (t.project) s.add(t.project); });
    return Array.from(s).sort((a, b) => a.localeCompare(b, 'zh'));
  }, [allTasks, customProjects]);

  const initialFile = task?.file || defaults?.file || (scope.type === 'list' ? scope.path : 'inbox.md');
  const [title, setTitle] = useState(task?.title || defaults?.title || '');
  const [status, setStatus] = useState<TaskStatus>(task?.status || defaults?.status || 'todo');
  const [due, setDue] = useState(task?.due || defaults?.due || '');
  const [priority, setPriority] = useState<Priority>(task?.priority || defaults?.priority || 'none');
  const [tags, setTags] = useState<string[]>(task?.tags || defaults?.tags || []);
  const [project, setProject] = useState(task?.project || defaults?.project || (scope.type === 'project' ? scope.name : ''));
  const [codeStage, setCodeStage] = useState<CodeStage | null>(task?.codeStage || defaults?.codeStage || null);
  const [starred, setStarred] = useState(Boolean(task?.starred || defaults?.starred));
  const [remindAt, setRemindAt] = useState(task?.remindAt || defaults?.remindAt || '');
  const [tagInput, setTagInput] = useState('');
  const [note, setNote] = useState(task?.note || defaults?.note || '');
  const [blockedReason, setBlockedReason] = useState(task?.blockedReason || defaults?.blockedReason || '');
  const reasonInputRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState(initialFile);
  const [busy, setBusy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [ignoreExternal, setIgnoreExternal] = useState(false);
  const initialRawRef = useRef(task?.rawLine || '');
  const externalChanged = Boolean(task && liveTask && liveTask.rawLine !== initialRawRef.current && !ignoreExternal);

  const quickPreview = useMemo(() => {
    if (task || !title.trim()) return null;
    const p = parseQuickCapture(title);
    return p.due || p.tags.length || p.project || p.priority !== 'none' ? p : null;
  }, [title, task]);

  function addTagToken(raw: string) {
    raw.split(/[,，\s]+/).forEach((part) => {
      const t = part.replace(/^#/, '').trim();
      if (t && !tags.includes(t)) setTags((prev) => [...prev, t]);
    });
    setTagInput('');
  }

  function loadLatestExternal() {
    if (!liveTask) return;
    setTitle(liveTask.title); setStatus(liveTask.status); setDue(liveTask.due || '');
    setPriority(liveTask.priority); setTags(liveTask.tags); setNote(liveTask.note); setBlockedReason(liveTask.blockedReason || '');
    setProject(liveTask.project || '');
    setFile(liveTask.file); initialRawRef.current = liveTask.rawLine; setIgnoreExternal(false);
  }

  async function save() {
    if (!title.trim() || busy) return;
    setBusy(true);
    let ok = false;
    if (task) {
      let moveOk = true;
      if (file !== task.file) moveOk = await moveTaskToList(task.id, file);
      if (moveOk) ok = await updateTask(task.id, { title: title.trim(), status, due: due || null, priority, tags, project: sanitizeProjectName(project) || null, codeStage: codeStage || null, starred, remindAt: remindAt || null, blockedReason: status === 'blocked' ? (blockedReason.trim() || null) : null, note });
    } else {
      ok = Boolean(await createTask({ title: title.trim(), status, due: due || undefined, priority, tags, project: sanitizeProjectName(project) || undefined, codeStage: codeStage || undefined, starred: starred || undefined, remindAt: remindAt || undefined, blockedReason: status === 'blocked' ? (blockedReason.trim() || undefined) : undefined, note, file }));
    }
    setBusy(false);
    if (ok) onClose();
  }

  const nextMonday = useMemo(() => {
    const dow = new Date().getDay();
    return addDays(new Date(), ((8 - dow) % 7) || 7);
  }, []);

  return (
    <div className="modal-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="modal-card task-modal" onKeyDown={(e) => {
        if (e.key === 'Escape') { e.stopPropagation(); onClose(); }
        if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); void save(); }
      }}>
        <div className="modal-header task-modal-header">
          <div className="task-modal-title-wrap">
            <div className="task-modal-icon"><Sparkles size={19} /></div>
            <div>
              <div className="modal-eyebrow">{task ? '编辑卡片 · 同一任务跨视图实时同步' : '新建任务卡片'}</div>
              <h2>{task ? '编辑任务详情' : '把想做的事变成一张卡片'}</h2>
            </div>
          </div>
          <button className="icon-btn task-modal-close" onClick={onClose} title="关闭（Esc）"><X size={18} /></button>
        </div>

        {externalChanged && (
          <div className="external-banner">
            <Info size={16} />
            <div><strong>外部编辑器修改了这条任务</strong><span>为避免覆盖你的外部修改，请先载入最新版本。</span></div>
            <button className="btn btn-soft btn-xs" onClick={loadLatestExternal}>载入最新</button>
          </div>
        )}

        <div className="modal-body task-modal-body">
          <div className="field-block">
            <label className="field-label fm-hero-label"><FileText size={13} />标题</label>
            <input
              autoFocus
              className="title-input-lg"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="要做什么？一句话写清楚"
              onKeyDown={(e) => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) { e.preventDefault(); void save(); } }}
            />
            {quickPreview && (
              <button type="button" className="quick-field-detect" onClick={() => {
                setTitle(quickPreview.title);
                if (quickPreview.due) setDue(quickPreview.due);
                if (quickPreview.priority !== 'none') setPriority(quickPreview.priority);
                if (quickPreview.tags.length) setTags((prev) => Array.from(new Set([...prev, ...quickPreview.tags])));
                if (quickPreview.project) setProject(quickPreview.project);
                if (quickPreview.codeStage) setCodeStage(quickPreview.codeStage);
              }}><Zap size={13} />检测到内嵌信息：{quickPreview.due || ''} {quickPreview.codeStage ? `代码:${CODE_STAGE_META[quickPreview.codeStage].label}` : ''} {quickPreview.project ? `+${quickPreview.project}` : ''} {quickPreview.tags.map((t) => `#${t}`).join(' ')} · 点击填入对应字段</button>
            )}
          </div>

          <div className="field-block">
            <label className="field-label">任务状态</label>
            <div className="segmented-four">
              {(['todo', 'doing', 'blocked', 'done'] as TaskStatus[]).map((s) => (
                <button type="button" key={s} className={`seg-item st-${s} ${status === s ? 'active' : ''}`} onClick={() => {
                  const prev = status;
                  setStatus(s);
                  if (s === 'blocked' && prev !== 'blocked') setTimeout(() => reasonInputRef.current?.focus(), 30);
                }}>
                  {s === 'todo' ? <Circle size={14} /> : s === 'doing' ? <CircleDot size={14} /> : s === 'blocked' ? <Ban size={14} /> : <CheckCircle2 size={14} />}
                  {STATUS_META[s].label}
                </button>
              ))}
            </div>
            {status === 'blocked' && (
              <div className="detail-blocked-reason-wrap">
                <div className="detail-br-label"><Ban size={12} />受阻原因</div>
                <input
                  ref={reasonInputRef}
                  aria-label="详情受阻原因输入框"
                  className="br-input detail-br-input"
                  maxLength={200}
                  value={blockedReason}
                  onChange={(e) => setBlockedReason(e.target.value)}
                  placeholder="填写为什么卡住，例如：等待后端接口联调…"
                  onKeyDown={(e) => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) { e.preventDefault(); void save(); } }}
                />
                <div className="br-chip-wrap detail-br-chips">
                  {BLOCK_REASON_SUGGESTIONS.slice(0, 4).map((chip) => (
                    <button key={chip} type="button" className={`br-chip small ${blockedReason === chip ? 'active' : ''}`} onClick={() => { setBlockedReason(chip); reasonInputRef.current?.focus(); }}>{chip}</button>
                  ))}
                </div>
                <div className="br-storage-hint">会单独显示在卡片上的受阻原因标签里；移出受阻状态后自动清除，不混入下方 Markdown 描述。</div>
              </div>
            )}
          </div>

          <div className="field-block cs-field-block">
            <div className="field-label cs-label-row">
              <span className="cs-label-title"><GitBranch size={13} />代码目前状态</span>
              <span className="cs-label-hint">选填 · 研发交付阶段标记，与上方任务状态独立</span>
            </div>
            <div className="cs-select-grid">
              <button type="button" className={`cs-select-btn cs-none ${codeStage === null ? 'active' : ''}`} onClick={() => setCodeStage(null)}>
                <CircleDashed size={15} />未设置
              </button>
              {CODE_STAGE_ORDER.map((cs) => (
                <button
                  type="button"
                  key={cs}
                  className={`cs-select-btn cs-${cs} ${codeStage === cs ? 'active' : ''}`}
                  style={CodeStageVars(cs)}
                  title={CODE_STAGE_META[cs].full}
                  onClick={() => setCodeStage(cs)}
                >
                  <CodeStageIcon stage={cs} size={15} />{CODE_STAGE_META[cs].label}
                </button>
              ))}
            </div>
            <div className="cs-flow-hint">常规流程：本地开发 → 联调自测 → 测试中 → 预发验证 → 待发布 → 已上线</div>
          </div>

          <div className="two-col-fields">
            <div className="field-block">
              <label className="field-label">优先级</label>
              <div className="priority-segmented">
                {(['none', 'low', 'medium', 'high'] as Priority[]).map((p) => (
                  <button type="button" key={p} className={`prio-seg p-${p} ${priority === p ? 'active' : ''}`} onClick={() => setPriority(p)}>
                    {p !== 'none' && <span className={`p-dot p-${p}`} />}{p === 'none' ? '无' : p === 'low' ? '低' : p === 'medium' ? '中' : '高'}
                  </button>
                ))}
              </div>
            </div>
            <div className="field-block">
              <label className="field-label">截止日</label>
              <div className="date-input-wrap"><CalendarDays size={15} /><input type="date" value={due} onChange={(e) => setDue(e.target.value)} /></div>
              <div className="quick-date-chips">
                <button type="button" onClick={() => setDue(todayStr())}>今天</button>
                <button type="button" onClick={() => setDue(addDays(new Date(), 1))}>明天</button>
                <button type="button" onClick={() => setDue(nextMonday)}>下周一</button>
                {due && <button type="button" onClick={() => setDue('')}>清除</button>}
              </div>
            </div>
          </div>

          <div className="field-block remind-field-block">
            <div className="cs-label-row">
              <label className="field-label">到点提醒 <span className="label-hint">选填 · 到点弹提醒卡片并发送系统通知</span></label>
              <button type="button" className={`star-toggle-chip ${starred ? 'on' : ''}`} onClick={() => setStarred((v) => !v)} title="加星标后可在左侧「星标」分类集中查看">
                <Star size={13} fill={starred ? 'currentColor' : 'none'} />{starred ? '已加星标' : '加星标'}
              </button>
            </div>
            <div className="rem-input-row">
              <div className="date-input-wrap rem-datetime-wrap"><BellRing size={15} /><input type="datetime-local" value={remindAt} onChange={(e) => setRemindAt(e.target.value)} aria-label="自定义提醒时间" /></div>
              {remindAt && (
                <>
                  <span className="rem-active-badge">{formatRemindLabel(remindAt)}</span>
                  <button type="button" className="btn btn-soft btn-sm" onClick={() => setRemindAt('')} title="清除提醒">清除</button>
                </>
              )}
            </div>
            <div className="rem-preset-chips">
              {buildRemindPresets(due || undefined).map((p) => (
                <button key={p.key} type="button" className={`rem-preset-chip ${remindAt === p.value ? 'active' : ''}`} onClick={() => setRemindAt(remindAt === p.value ? '' : p.value)}>{p.label}</button>
              ))}
            </div>
          </div>

          <div className="two-col-fields tag-proj-row">
            <div className="field-block">
              <label className="field-label"><Tag size={13} />标签 <span className="label-hint">回车或逗号添加</span></label>
              <div className="tag-editor">
                {tags.map((t) => <span key={t} className="editable-tag">#{t}<button type="button" onClick={() => setTags(tags.filter((x) => x !== t))}><X size={12} /></button></span>)}
                <input
                  value={tagInput}
                  onChange={(e) => { if (/[,，]/.test(e.target.value)) addTagToken(e.target.value); else setTagInput(e.target.value); }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') { e.preventDefault(); addTagToken(tagInput); }
                    if (e.key === 'Backspace' && !tagInput && tags.length) setTags(tags.slice(0, -1));
                  }}
                  onBlur={() => { if (tagInput.trim()) addTagToken(tagInput); }}
                  placeholder={tags.length ? '继续添加…' : '如：工作、设计、联调'}
                />
              </div>
            </div>

            <div className="field-block">
              <label className="field-label"><FolderOpen size={13} />项目分组 <span className="label-hint">下拉选择或输入新项目</span></label>
              <div className="project-name-wrap">
                <span className="proj-color-dot" style={{ background: project ? colorForProject(sanitizeProjectName(project)) : '#cbd2e3' }} />
                <input list="cardmap-project-options" value={project} onChange={(e) => setProject(e.target.value)} placeholder="选择已有项目或输入新项目名" />
                {project && <button type="button" className="icon-btn tiny" onClick={() => setProject('')} title="移出项目分组"><X size={14} /></button>}
              </div>
              <datalist id="cardmap-project-options">
                {projectOptions.map((p) => <option key={p} value={p} />)}
              </datalist>
              {projectOptions.length > 0 && (
                <div className="project-quick-chips">
                  {projectOptions.slice(0, 6).map((p) => (
                    <button type="button" key={p} className={`project-quick-chip ${project === p ? 'active' : ''}`} onClick={() => setProject(project === p ? '' : p)}>
                      <span className="proj-dot" style={{ background: colorForProject(p) }} />{p}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>

          <div className="field-block">
            <label className="field-label"><FileText size={13} />所属清单文件</label>
            <select className="field-select" value={file} onChange={(e) => setFile(e.target.value)}>
              {mdFiles.map((f) => <option key={f.path} value={f.path}>{f.path}</option>)}
              {!mdFiles.some((f) => f.path === file) && <option value={file}>{file}</option>}
            </select>
          </div>

          <div className="field-block">
            <label className="field-label"><FileText size={13} />描述 <span className="label-hint">选填 · 支持 Markdown 与图片，点卡片即可查看完整内容</span></label>
            <MarkdownDescEditor value={note} onChange={setNote} />
          </div>

          {task && (
            <div className="raw-line-preview">
              <span><FileText size={12} />{task.file} · 第 {task.line + 1} 行 · 块 ID ^{task.id}</span>
            </div>
          )}
        </div>

        <div className="modal-footer spread-footer">
          <div className="footer-left-group">
            {task ? (
              confirmDelete ? (
                <button className="btn btn-danger" onClick={async () => { if (await deleteTask(task.id)) onClose(); }}><Trash2 size={15} />确认删除（可撤销）</button>
              ) : (
                <button className="btn btn-ghost danger-text" onClick={() => setConfirmDelete(true)}><Trash2 size={15} />删除</button>
              )
            ) : <span />}
            {task && <button className="btn btn-soft" onClick={() => { startPomodoro(task.id, task.title); onClose(); }}><Play size={14} />番茄专注</button>}
          </div>
          <div className="footer-right-group">
            <button className="btn btn-ghost" onClick={onClose}>取消</button>
            <button className="btn btn-primary" disabled={!title.trim() || busy} onClick={() => void save()}>
              {busy ? '正在写入…' : task ? '保存修改' : '创建卡片'}<span className="btn-kbd">Ctrl+Enter</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

export function QuickCaptureModal({ onClose }: { onClose: () => void }) {
  const createTask = useStore((s) => s.createTask);
  const mdFiles = useStore((s) => s.mdFiles);
  const [value, setValue] = useState('');
  const [target, setTarget] = useState('inbox.md');
  const parsed = useMemo(() => parseQuickCapture(value), [value]);

  async function submit() {
    if (!value.trim()) return;
    const task = await createTask({ title: parsed.title, due: parsed.due, priority: parsed.priority, tags: parsed.tags, project: parsed.project, file: target });
    if (task) onClose();
  }

  return (
    <div className="modal-backdrop top-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="modal-card quick-capture-modal" onKeyDown={(e) => { if (e.key === 'Escape') onClose(); if (e.key === 'Enter' && (e.target as HTMLElement).tagName !== 'SELECT') { e.preventDefault(); void submit(); } }}>
        <div className="quick-modal-top">
          <div className="quick-zap-icon"><Zap size={22} /></div>
          <input autoFocus value={value} onChange={(e) => setValue(e.target.value)} placeholder="想到什么，直接写。例如：明天下午交周报 #工作 ⏫" />
          <button className="icon-btn" onClick={onClose}><X size={18} /></button>
        </div>
        <div className="quick-preview-bar">
          <div className="parsed-chips">
            {value.trim() ? (
              <>
                <span className="parsed-chip title-chip">{parsed.title || '…'}</span>
                {parsed.due && <span className="parsed-chip due-chip"><CalendarDays size={12} />{formatHumanDate(parsed.due)}</span>}
                {parsed.priority !== 'none' && <span className={`parsed-chip p-chip p-${parsed.priority}`}>{parsed.priority === 'high' ? '高优先级' : parsed.priority === 'medium' ? '中优先级' : '低优先级'}</span>}
                {parsed.tags.map((t) => <span key={t} className="parsed-chip tag-chip">#{t}</span>)}
                {parsed.project && <span className="parsed-chip proj-chip">+{parsed.project}</span>}
              </>
            ) : (
              <span className="quick-tip">支持「今天 / 明天 / 后天 / 周五 / 下周一 / 12月30日」和 #标签、⏫ 优先级</span>
            )}
          </div>
          <div className="quick-target">
            <span>收进</span>
            <select value={target} onChange={(e) => setTarget(e.target.value)}>
              {mdFiles.map((f) => <option key={f.path} value={f.path}>{f.name.replace(/\.md$/, '')}</option>)}
            </select>
            <button className="btn btn-primary btn-sm" onClick={() => void submit()} disabled={!value.trim()}>捕获 <ArrowRight size={14} /></button>
          </div>
        </div>
        <div className="quick-key-hints"><span><kbd>Enter</kbd> 保存</span><span><kbd>Esc</kbd> 关闭</span><span className="global-hint">桌面任意位置按 <kbd>Alt+Space</kbd> 唤起悬浮捕获窗</span></div>
      </div>
    </div>
  );
}

export function SearchModal({ onClose, onOpenTask }: { onClose: () => void; onOpenTask: (id: string) => void }) {
  const tasks = useStore((s) => s.tasks);
  const setView = useStore((s) => s.setView);
  const setScope = useStore((s) => s.setScope);
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);

  const fuse = useMemo(() => {
    const docs = tasks.map((t) => ({ ...t, codeStageText: t.codeStage ? `${CODE_STAGE_META[t.codeStage].label} ${CODE_STAGE_META[t.codeStage].full}` : '' }));
    return new Fuse(docs, {
      keys: [{ name: 'title', weight: 0.5 }, { name: 'tags', weight: 0.18 }, { name: 'note', weight: 0.12 }, { name: 'listName', weight: 0.08 }, { name: 'codeStageText', weight: 0.06 }, { name: 'project', weight: 0.06 }],
      threshold: 0.32, ignoreLocation: true, includeScore: true,
    });
  }, [tasks]);

  const results = useMemo(() => {
    if (!query.trim()) return tasks.filter((t) => t.status !== 'done').slice(0, 10);
    return fuse.search(query.trim()).map((r) => r.item).slice(0, 30);
  }, [tasks, query, fuse]);

  useEffect(() => { setActiveIndex(0); }, [query]);

  function jumpTo(task: Task, openDetail = false) {
    onClose();
    if (openDetail) { onOpenTask(task.id); return; }
    setScope({ type: 'list', path: task.file });
    setView('list');
    useStore.setState({ highlightTaskId: task.id });
    setTimeout(() => {
      const el = document.querySelector(`[data-task-id="${task.id}"]`);
      el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      setTimeout(() => { if (useStore.getState().highlightTaskId === task.id) useStore.setState({ highlightTaskId: null }); }, 2800);
    }, 120);
  }

  return (
    <div className="modal-backdrop search-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="modal-card search-modal" onKeyDown={(e) => {
        if (e.key === 'Escape') onClose();
        if (e.key === 'ArrowDown') { e.preventDefault(); setActiveIndex((i) => Math.min(results.length - 1, i + 1)); }
        if (e.key === 'ArrowUp') { e.preventDefault(); setActiveIndex((i) => Math.max(0, i - 1)); }
        if (e.key === 'Enter' && results[activeIndex]) { e.preventDefault(); jumpTo(results[activeIndex], (e as React.KeyboardEvent).ctrlKey); }
      }}>
        <div className="search-input-row">
          <div className="search-leading"><Search size={21} /></div>
          <input autoFocus value={query} onChange={(e) => setQuery(e.target.value)} placeholder="搜索标题、标签、备注、清单…" />
          <kbd>ESC</kbd>
        </div>
        <div className="search-result-meta">
          <span>{query.trim() ? `找到 ${results.length} 条相关卡片` : '待办中的卡片'}</span>
          <span>全文检索 · 5000 任务毫秒级响应</span>
        </div>
        <div className="search-results">
          {results.map((t, idx) => (
            <div key={t.id} className={`search-result-item ${idx === activeIndex ? 'active' : ''}`} onMouseEnter={() => setActiveIndex(idx)} onClick={() => jumpTo(t)}>
              <span className={`result-prio p-${t.priority}`} />
              <div className="result-main">
                <div className={`result-title ${t.status === 'done' ? 'done' : ''}`}>{t.title}</div>
                <div className="result-sub">
                  <span><FileText size={11} />{t.file}</span>
                  {t.due && <span>📅 {t.due}</span>}
                  {t.tags.slice(0, 3).map((x) => <span key={x}>#{x}</span>)}
                </div>
              </div>
              <button className="icon-btn small" title="打开详情" onClick={(e) => { e.stopPropagation(); jumpTo(t, true); }}><ArrowRight size={15} /></button>
            </div>
          ))}
          {results.length === 0 && (
            <div className="search-empty"><Search size={26} /><p>没有找到「{query}」相关的卡片</p><span>试试更短的关键词或标签名</span></div>
          )}
        </div>
        <div className="search-footer">
          <span><kbd>↑</kbd><kbd>↓</kbd> 选择</span>
          <span><kbd>Enter</kbd> 跳转定位卡片</span>
          <span><kbd>Ctrl+Enter</kbd> 打开详情</span>
          <span className="search-count">共索引 {tasks.length} 张卡片</span>
        </div>
      </div>
    </div>
  );
}

const TEMPLATE_OPTIONS: { key: TemplateKey; title: string; desc: string; accent: string }[] = [
  { key: 'project', title: '项目计划', desc: '目标、里程碑、依赖关系与现有任务卡', accent: 'purple' },
  { key: 'week', title: '周计划', desc: '上半周、下半周与复盘三栏空间布局', accent: 'blue' },
  { key: 'review', title: '复盘模板', desc: '做得好、可改进、下一步行动思维链', accent: 'green' },
  { key: 'blank', title: '空白画布', desc: '从零自由摆放卡片、便签和分组框', accent: 'cream' },
];

export function NewCanvasModal({ onClose }: { onClose: () => void }) {
  const createCanvas = useStore((s) => s.createCanvas);
  const [template, setTemplate] = useState<TemplateKey>('project');
  const [name, setName] = useState('项目启动计划');
  const [busy, setBusy] = useState(false);

  async function submit() {
    if (!name.trim() || busy) return;
    setBusy(true);
    const p = await createCanvas(name, template);
    setBusy(false);
    if (p) onClose();
  }

  return (
    <div className="modal-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="modal-card canvas-create-modal">
        <div className="modal-header">
          <div><div className="modal-eyebrow"><LayoutTemplate size={13} />JSON Canvas · Obsidian 可直接打开</div><h2>新建思维画布</h2></div>
          <button className="icon-btn" onClick={onClose}><X size={20} /></button>
        </div>
        <div className="modal-body">
          <label className="field-label">画布名称</label>
          <input autoFocus className="title-input-md" value={name} onChange={(e) => setName(e.target.value)} placeholder="如：产品 Q1 路线图" onKeyDown={(e) => { if (e.key === 'Enter') void submit(); }} />
          <label className="field-label template-label">选择一个顺手的起点</label>
          <div className="template-grid">
            {TEMPLATE_OPTIONS.map((t) => (
              <button type="button" key={t.key} className={`template-card accent-${t.accent} ${template === t.key ? 'selected' : ''}`} onClick={() => {
                setTemplate(t.key);
                if (t.key !== 'blank' || name.startsWith('项目') || name.startsWith('周') || name.startsWith('复盘') || name === '未命名画布') {
                  setName(t.key === 'project' ? '项目启动计划' : t.key === 'week' ? '本周计划' : t.key === 'review' ? '阶段复盘' : '自由思考画布');
                }
              }}>
                <div className={`template-preview tpl-${t.key}`}>
                  {t.key === 'project' && <><i className="tp-node n1" /><i className="tp-node n2" /><i className="tp-node n3" /><i className="tp-sticky" /><svg viewBox="0 0 180 90"><path d="M55 32 C80 32 82 48 100 48 M70 60 L120 70" /></svg></>}
                  {t.key === 'week' && <><i className="tp-col c1" /><i className="tp-col c2" /><i className="tp-col c3" /><i className="tp-pill p1" /><i className="tp-pill p2" /><i className="tp-pill p3" /></>}
                  {t.key === 'review' && <><i className="tp-rbox r1" /><i className="tp-rbox r2" /><i className="tp-rbox r3" /><span>→</span></>}
                  {t.key === 'blank' && <div className="tpl-plus"><Plus size={24} /></div>}
                </div>
                <div className="template-card-title">{t.title}{template === t.key && <span className="template-check"><Check size={11} strokeWidth={3} /></span>}</div>
                <div className="template-card-desc">{t.desc}</div>
              </button>
            ))}
          </div>
        </div>
        <div className="modal-footer spread-footer">
          <span className="save-format-note">保存为 <code>boards/{name || '画布'}.canvas</code></span>
          <div className="footer-right-group"><button className="btn btn-ghost" onClick={onClose}>取消</button><button className="btn btn-primary" onClick={() => void submit()} disabled={!name.trim() || busy}>{busy ? '创建中…' : '创建画布'}</button></div>
        </div>
      </div>
    </div>
  );
}

export function SettingsModal({ defaultTab = 'general', onClose }: { defaultTab?: 'general' | 'shortcuts' | 'data'; onClose: () => void }) {
  const [tab, setTab] = useState(defaultTab);
  const settings = useStore((s) => s.settings);
  const updateSettings = useStore((s) => s.updateSettings);
  const root = useStore((s) => s.root);
  const mdFiles = useStore((s) => s.mdFiles);
  const openFolderAsWorkspace = useStore((s) => s.openFolderAsWorkspace);
  const exportAllMarkdown = useStore((s) => s.exportAllMarkdown);
  const importMarkdown = useStore((s) => s.importMarkdown);
  const tasks = useStore((s) => s.tasks);
  const pushToast = useStore((s) => s.pushToast);
  const [autoStart, setAutoStart] = useState(false);
  const [autoStartBusy, setAutoStartBusy] = useState(false);

  useEffect(() => {
    if (tab === 'general') {
      void getAutostart().then(setAutoStart).catch(() => {});
    }
  }, [tab]);

  const onChangeAutoStart = async (v: boolean) => {
    if (autoStartBusy) return;
    setAutoStartBusy(true);
    try {
      const next = await setAutostart(v);
      setAutoStart(next);
      pushToast(next ? '已开启开机自启：下次登录 Windows 后静默在系统托盘运行' : '已关闭开机自启', 'success');
    } catch (err) {
      pushToast(`开机自启设置失败：${err instanceof Error ? err.message : String(err)}`, 'error');
    } finally {
      setAutoStartBusy(false);
    }
  };

  const Switch = ({ checked, onChange }: { checked: boolean; onChange: (v: boolean) => void }) => (
    <button type="button" role="switch" aria-checked={checked} className={`switch-control ${checked ? 'on' : ''}`} onClick={() => onChange(!checked)}><span /></button>
  );

  return (
    <div className="modal-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="modal-card settings-modal">
        <div className="modal-header">
          <div><div className="modal-eyebrow">偏好与数据</div><h2>{tab === 'shortcuts' ? '键盘快捷键' : 'CardMap 设置'}</h2></div>
          <button className="icon-btn" onClick={onClose}><X size={20} /></button>
        </div>
        <div className="settings-tabs">
          <button className={tab === 'general' ? 'active' : ''} onClick={() => setTab('general')}><Palette size={15} />常规</button>
          <button className={tab === 'shortcuts' ? 'active' : ''} onClick={() => setTab('shortcuts')}><Keyboard size={15} />快捷键</button>
          <button className={tab === 'data' ? 'active' : ''} onClick={() => setTab('data')}><ShieldCheck size={15} />数据与备份</button>
        </div>
        <div className="settings-body">
          {tab === 'general' && (
            <div className="settings-section">
              <div className="workspace-settings-card">
                <div className="ws-card-icon"><HardDrive size={20} /></div>
                <div className="ws-card-info"><strong>当前工作区</strong><code>{root}</code></div>
                <button className="btn btn-soft btn-sm" onClick={() => void openInExplorer(root)}><FolderOpen size={14} />打开</button>
                <button className="btn btn-soft btn-sm" onClick={async () => { const p = await pickFolder(); if (p) { await openFolderAsWorkspace(p); onClose(); } }}>切换文件夹</button>
              </div>

              <div className="setting-row">
                <div><strong>完成后 3 秒收起卡片</strong><p>勾选完成短暂反馈后从清单视图收起（看板列仍保留），可随时关闭</p></div>
                <Switch checked={settings.hideCompletedAfter3s} onChange={(v) => updateSettings({ hideCompletedAfter3s: v })} />
              </div>
              <div className="setting-row">
                <div><strong>待办到点提醒与系统通知</strong><p>到点自动弹出精美提醒卡片并发送 Windows 通知，支持「稍后提醒」；最小化到托盘时同样生效</p></div>
                <Switch checked={settings.remindersEnabled} onChange={(v) => updateSettings({ remindersEnabled: v })} />
              </div>
              <div className="setting-row" data-testid="autostart-row">
                <div><strong>开机自动启动</strong><p>登录 Windows 后静默在系统托盘后台运行，不弹出主窗口；到点提醒与 Alt+Space 照常生效</p></div>
                <Switch checked={autoStart} onChange={(v) => { void onChangeAutoStart(v); }} />
              </div>
              <div className="setting-row" data-testid="auto-restore-pins-row">
                <div><strong>启动时自动恢复桌面便签</strong><p>打开 CardMap 或开机自启时，自动在桌面还原上次未关闭的便签（含位置、大小、纸色与置顶状态）</p></div>
                <Switch checked={settings.autoRestorePins !== false} onChange={(v) => updateSettings({ autoRestorePins: v })} />
              </div>
              <div className="setting-row">
                <div><strong>画布 8px 对齐参考线</strong><p>拖动节点接近其他卡片边缘时显示参考线并自动吸附</p></div>
                <Switch checked={settings.snapGuides} onChange={(v) => { updateSettings({ snapGuides: v }); }} />
              </div>
              <div className="setting-row">
                <div><strong>显示画布小地图</strong><p>在大画布右下角快速定位和平移视口</p></div>
                <Switch checked={settings.showMiniMap} onChange={(v) => updateSettings({ showMiniMap: v })} />
              </div>
              <div className="setting-row">
                <div><strong>默认新卡片清单位置</strong><p>快速新建未指定清单时保存到哪个 .md 文件</p></div>
                <select className="field-select width-auto" value={settings.defaultList} onChange={(e) => updateSettings({ defaultList: e.target.value })}>
                  {mdFiles.map((f) => <option key={f.path} value={f.path}>{f.name}</option>)}
                </select>
              </div>
              <div className="local-principle-banner"><ShieldCheck size={17} /><div><strong>离线优先承诺</strong><span>不登录、不联网、零遥测。关闭窗口只会最小化到系统托盘，按 Alt+Space 随时捕获灵感。</span></div></div>
            </div>
          )}

          {tab === 'shortcuts' && (
            <div className="shortcut-groups">
              <div className="shortcut-group">
                <h4>全局与主界面</h4>
                {[
                  ['Alt+Space', '全局唤起快速捕获悬浮窗（应用最小化也可用）'],
                  ['Ctrl+Shift+Space', '应用内打开自然语言捕获框'],
                  ['Ctrl+K', '全工作区搜索，回车定位卡片'],
                  ['Ctrl+N', '新建任务卡片'],
                  ['0', '切换 工作总览仪表盘'],
            ['1 / 2 / 3', '切换 清单 / 看板 / 画布'],
                  ['Ctrl+Z', '撤销上一步任务或画布操作'],
                ].map(([k, desc]) => <div key={k} className="shortcut-row"><span>{desc}</span><kbd>{k}</kbd></div>)}
              </div>
              <div className="shortcut-group">
                <h4>画布手势</h4>
                {[
                  ['鼠标滚轮', '以鼠标指针为中心缩放画布'],
                  ['空格 + 拖动 / 右键拖动', '平移画布'],
                  ['空白处左键拖动', '框选多个节点，拖动任一选中节点整体移动'],
                  ['双击空白处', '在点击位置新建任务卡片'],
                  ['右键空白 / 节点 / 连线', '打开对应上下文菜单'],
                  ['Ctrl + G', '把选中的多个节点打包进分组框'],
                  ['Delete / Backspace', '从画布移除选中节点（不会删除 .md 原任务）'],
                  ['V / H / F', '选择工具 / 抓手工具 / 适应全部节点'],
                ].map(([k, desc]) => <div key={k} className="shortcut-row"><span>{desc}</span><kbd>{k}</kbd></div>)}
              </div>
            </div>
          )}

          {tab === 'data' && (
            <div className="data-tab">
              <div className="data-action-grid">
                <div className="data-action-card">
                  <div className="data-icon purple"><Download size={20} /></div>
                  <strong>导出全部任务</strong>
                  <p>把当前 {tasks.length} 条任务导出为标准 Markdown，方便备份或分享。</p>
                  <button className="btn btn-soft btn-sm" onClick={() => void exportAllMarkdown()}>导出 .md 文件</button>
                </div>
                <div className="data-action-card">
                  <div className="data-icon green"><Upload size={20} /></div>
                  <strong>导入 Markdown 清单</strong>
                  <p>识别文件中的 - [ ] 任务行，保留属性并导入当前清单。</p>
                  <button className="btn btn-soft btn-sm" onClick={() => void importMarkdown()}>选择 .md 导入</button>
                </div>
              </div>
              <div className="compat-card">
                <div className="compat-head"><GitBranch size={16} /><strong>与 Obsidian / Git 无缝共存</strong></div>
                <pre>{root ? root.replace(/\\/g, '/') : 'workspace'}/\n├── inbox.md\n├── lists/工作.md      （Obsidian Tasks 行内字段）\n├── boards/画布.canvas  （JSON Canvas 开放规范）\n├── assets/             （便签插图）\n└── .cardmap/trash/     （删除文件的安全回收目录）</pre>
                <p>每次写回前自动保留最近 5 份 <code>.bak1 ~ .bak5</code> 备份，并只替换受影响任务的行范围。</p>
              </div>
            </div>
          )}
        </div>
        <div className="modal-footer spread-footer">
          <span className="settings-foot-tip">CardMap v0.1 · 中文桌面版</span>
          <button className="btn btn-primary" onClick={onClose}>完成</button>
        </div>
      </div>
    </div>
  );
}

