import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Ban, CheckCircle2, ChevronLeft, ChevronRight, Circle, CircleDashed, CircleDot, Code2, ListChecks, ListFilter, Plus, Search, Sparkles, X } from 'lucide-react';
import { useStore } from '../store/useStore';
import { todayStr } from '../lib/markdown';
import type { CodeStage, Priority, TaskStatus } from '../types';
import { CODE_STAGE_META, CODE_STAGE_ORDER } from '../types';
import TaskCard from './TaskCard';
import { scopeLabel } from '../store/useStore';
import { CODE_STAGE_ICONS } from './CodeStageBadge';

interface Props {
  onOpenTask: (id: string) => void;
  onCreateTask: (defaults?: import('./Modals').TaskDefaults) => void;
}

interface BoardCol {
  key: string;
  label: string;
  hint: string;
  icon: React.ComponentType<{ size?: number }>;
  status?: TaskStatus;
  codeStage?: CodeStage | null;
  color?: string;
  bg?: string;
}

const STATUS_COLUMNS: BoardCol[] = [
  { status: 'todo', key: 'todo', label: '待办', hint: '准备开始', icon: Circle },
  { status: 'doing', key: 'doing', label: '进行中', hint: '正在推进', icon: CircleDot },
  { status: 'blocked', key: 'blocked', label: '受阻', hint: '等待外部条件', icon: Ban },
  { status: 'done', key: 'done', label: '完成', hint: '已交付', icon: CheckCircle2 },
];

const CS_COLUMN_HINT: Record<CodeStage, string> = {
  local: '本地编码', selftest: '接口联调 / CR', testing: 'QA 测试环境', rework: '修 Bug 中', staging: '预发布核对', ready: '排队上线', released: '正式环境可用',
};

const CODE_COLUMNS: BoardCol[] = [
  { key: '__none__', label: '未设置', hint: '还没标阶段', icon: CircleDashed, codeStage: null, color: '#64748b', bg: '#f1f5f9' },
  ...CODE_STAGE_ORDER.map((cs): BoardCol => ({
    key: cs, label: CODE_STAGE_META[cs].label, hint: CS_COLUMN_HINT[cs], icon: CODE_STAGE_ICONS[cs], codeStage: cs, color: CODE_STAGE_META[cs].color, bg: CODE_STAGE_META[cs].bg,
  })),
];

export default function BoardView({ onOpenTask, onCreateTask }: Props) {
  const tasks = useStore((s) => s.tasks);
  const scope = useStore((s) => s.scope);
  const setTaskStatus = useStore((s) => s.setTaskStatus);
  const updateTask = useStore((s) => s.updateTask);
  const pushToast = useStore((s) => s.pushToast);
  const createTask = useStore((s) => s.createTask);
  const selectMode = useStore((s) => s.selectMode);
  const setSelectMode = useStore((s) => s.setSelectMode);
  const [boardMode, setBoardMode] = useState<'status' | 'code'>('status');
  const [query, setQuery] = useState('');
  const [priority, setPriority] = useState<'all' | Priority>('all');
  const [tag, setTag] = useState('all');
  const [codeFilter, setCodeFilter] = useState<'all' | 'none' | CodeStage>('all');
  const [dragOver, setDragOver] = useState<string | null>(null);
  const [composerCol, setComposerCol] = useState<string | null>(null);
  const [composerText, setComposerText] = useState('');
  const boardRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = boardRef.current;
    if (!el || boardMode !== 'code') return;
    const onWheel = (e: WheelEvent) => {
      if (el.scrollWidth <= el.clientWidth) return;
      if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
        e.preventDefault();
        el.scrollLeft += e.deltaY;
      }
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [boardMode]);

  const columns = boardMode === 'code' ? CODE_COLUMNS : STATUS_COLUMNS;

  const scoped = useMemo(() => {
    const today = todayStr();
    return tasks.filter((t) => {
      if (scope.type === 'today' && !(t.due && t.due <= today)) return false;
      if (scope.type === 'inbox' && t.file !== 'inbox.md') return false;
      if (scope.type === 'list' && t.file !== scope.path) return false;
      if (scope.type === 'project' && t.project !== scope.name) return false;
      if (scope.type === 'starred' && !t.starred) return false;
      const q = query.trim().toLowerCase();
      if (q && !`${t.title} ${t.tags.join(' ')} ${t.note} ${t.codeStage ? CODE_STAGE_META[t.codeStage].label : ''}`.toLowerCase().includes(q)) return false;
      if (priority !== 'all' && t.priority !== priority) return false;
      if (tag !== 'all' && !t.tags.includes(tag)) return false;
      if (boardMode === 'status') {
        if (codeFilter === 'none' && t.codeStage) return false;
        if (codeFilter !== 'all' && codeFilter !== 'none' && t.codeStage !== codeFilter) return false;
      }
      return true;
    });
  }, [tasks, scope, query, priority, tag, codeFilter, boardMode]);

  const tags = useMemo(() => Array.from(new Set(tasks.filter((t) => !query || t.title.includes(query)).flatMap((t) => t.tags))).slice(0, 8), [tasks, query]);

  async function quickAdd(e: React.FormEvent, col: BoardCol) {
    e.preventDefault();
    const text = composerText.trim();
    if (!text) return;
    const target = scope.type === 'list' ? scope.path : undefined;
    const due = scope.type === 'today' ? todayStr() : undefined;
    const res = await createTask({
      title: text,
      status: boardMode === 'code' ? 'todo' : (col.status || 'todo'),
      file: target,
      due,
      codeStage: boardMode === 'code' ? (col.codeStage || undefined) : (codeFilter !== 'all' && codeFilter !== 'none' ? codeFilter : undefined),
      starred: scope.type === 'starred' ? true : undefined,
    });
    if (res) setComposerText('');
  }

  async function onDropCard(e: React.DragEvent, col: BoardCol) {
    e.preventDefault();
    setDragOver(null);
    const id = e.dataTransfer.getData('application/x-cardmap-task') || e.dataTransfer.getData('text/plain');
    if (!id) return;
    if (boardMode === 'code') {
      const cur = useStore.getState().tasks.find((t) => t.id === id);
      if (!cur || (cur.codeStage || null) === (col.codeStage || null)) return;
      const ok = await updateTask(id, { codeStage: col.codeStage || null });
      if (ok) pushToast(`已把卡片代码状态移到「${col.label}」`, 'success', { actionLabel: '撤销', onAction: () => void useStore.getState().undo() });
    } else if (col.status) {
      await setTaskStatus(id, col.status);
    }
  }

  return (
    <div className="board-view">
      <div className="board-topbar">
        <div className="board-title-block">
          <h1>{scopeLabel(scope)} <span className="soft-badge">{boardMode === 'code' ? '代码阶段看板' : '四列看板'}</span></h1>
          <p>{boardMode === 'code' ? '拖动卡片直接改「代码目前状态」，写回对应行的 代码:xxx 标记，同样支持 Ctrl+Z 撤销' : '拖动卡片改状态，写回对应行的 - [ ] · - [/] · - [-] · - [x]'}</p>
        </div>
        <div className="board-filters">
          <div className="filter-search board-search"><Search size={15} /><input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="搜索看板卡片" />{query && <button className="icon-btn tiny" onClick={() => setQuery('')}><X size={13} /></button>}</div>
          <div className="priority-filter">
            {(['all', 'high', 'medium', 'low'] as const).map((p) => (
              <button key={p} className={`filter-chip ${priority === p ? 'active' : ''}`} onClick={() => setPriority(p)}>
                {p !== 'all' && <span className={`p-dot p-${p}`} />}{p === 'all' ? '全部' : p === 'high' ? '高' : p === 'medium' ? '中' : '低'}
              </button>
            ))}
          </div>
          {boardMode === 'status' && (
            <label className="select-chip board-cs-filter" title="按代码目前状态筛选（独立于看板列状态）">
              <Code2 size={13} />
              <select value={codeFilter} onChange={(e) => setCodeFilter(e.target.value as typeof codeFilter)}>
                <option value="all">全部代码状态</option>
                <option value="none">未设置代码状态</option>
                {CODE_STAGE_ORDER.map((cs) => <option key={cs} value={cs}>{CODE_STAGE_META[cs].label}</option>)}
              </select>
            </label>
          )}
          <button className={`btn btn-soft btn-sm ${selectMode ? 'active-select-btn' : ''}`} onClick={() => setSelectMode(!selectMode)} title="进入/退出多选批量操作"><ListChecks size={15} />{selectMode ? '退出多选' : '多选'}</button>
          <button className="btn btn-primary btn-sm" onClick={() => onCreateTask({ file: scope.type === 'list' ? scope.path : undefined, due: scope.type === 'today' ? todayStr() : undefined, project: scope.type === 'project' ? scope.name : undefined, starred: scope.type === 'starred' ? true : undefined })}><Plus size={16} />新建</button>
        </div>
      </div>

      <div className="board-mode-bar">
        <div className="mini-segmented board-mode-seg">
          <button className={boardMode === 'status' ? 'active' : ''} onClick={() => { setBoardMode('status'); setComposerCol(null); }}>按任务状态</button>
          <button className={boardMode === 'code' ? 'active' : ''} onClick={() => { setBoardMode('code'); setComposerCol(null); }} data-board-mode="code">按代码状态</button>
        </div>
        {tags.length > 0 && (
          <div className="board-tag-inline">
            <ListFilter size={13} />
            <button className={`tag-filter-chip ${tag === 'all' ? 'active' : ''}`} onClick={() => setTag('all')}>全部标签</button>
            {tags.map((t) => <button key={t} className={`tag-filter-chip ${tag === t ? 'active' : ''}`} onClick={() => setTag(tag === t ? 'all' : t)}>#{t}</button>)}
          </div>
        )}
        {boardMode === 'code' && (
          <div className="board-hscroll-btns">
            <button title="向左滚动阶段列" onClick={() => boardRef.current?.scrollBy({ left: -300, behavior: 'smooth' })}><ChevronLeft size={15} /></button>
            <button title="向右滚动查看更多阶段" className="hscroll-next-btn" onClick={() => boardRef.current?.scrollBy({ left: 300, behavior: 'smooth' })}><ChevronRight size={15} /></button>
          </div>
        )}
      </div>

      <div ref={boardRef} className={`kanban-board ${boardMode === 'code' ? 'kanban-board-cs' : ''}`} data-board-kind={boardMode}>
        {columns.map((col) => {
          const Icon = col.icon;
          const items = boardMode === 'code'
            ? scoped.filter((t) => (col.key === '__none__' ? !t.codeStage : t.codeStage === col.key))
            : scoped.filter((t) => t.status === col.status);
          return (
            <section
              key={col.key}
              data-col-key={col.key}
              className={`kanban-col ${boardMode === 'status' ? `col-${col.status}` : 'kanban-cs-col'} ${dragOver === col.key ? 'is-drop-over' : ''}`}
              style={boardMode === 'code' ? { '--col-cs-color': col.color, '--col-cs-bg': col.bg } as React.CSSProperties : undefined}
              onDragEnter={(e) => { e.preventDefault(); }}
              onDragOver={(e) => {
                e.preventDefault();
                e.dataTransfer.dropEffect = 'move';
                if (dragOver !== col.key) setDragOver(col.key);
              }}
              onDragLeave={(e) => {
                if (!e.currentTarget.contains(e.relatedTarget as Node)) setDragOver((s) => (s === col.key ? null : s));
              }}
              onDrop={(e) => void onDropCard(e, col)}
            >
              <header className="kanban-col-header">
                <div className="kanban-col-title">
                  {boardMode === 'code'
                    ? <span className="col-cs-icon"><Icon size={15} /></span>
                    : <span className={`col-status-icon st-${col.status}`}><Icon size={16} /></span>}
                  <h2>{col.label}</h2>
                  <span className="col-count">{items.length}</span>
                </div>
                <div className="kanban-col-actions">
                  <span className="col-hint">{col.hint}</span>
                  <button className="icon-btn small" title={`新建${col.label}卡片`} onClick={() => { setComposerCol(col.key); setComposerText(''); }}><Plus size={17} /></button>
                </div>
              </header>

              {composerCol === col.key && (
                <form className="kanban-composer" onSubmit={(e) => void quickAdd(e, col)}>
                  <textarea
                    autoFocus rows={2}
                    value={composerText}
                    onChange={(e) => setComposerText(e.target.value)}
                    placeholder={`输入${col.label}卡片标题，Enter 保存`}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void quickAdd(e, col); }
                      if (e.key === 'Escape') { setComposerCol(null); setComposerText(''); }
                    }}
                  />
                  <div className="composer-actions">
                    <span>连续输入可回车新建</span>
                    <div>
                      <button type="button" className="btn btn-ghost btn-xs" onClick={() => { setComposerCol(null); setComposerText(''); }}>收起</button>
                      <button type="button" className="btn btn-primary btn-xs" disabled={!composerText.trim()} onClick={(e) => void quickAdd(e as unknown as React.FormEvent, col)}>添加</button>
                    </div>
                  </div>
                </form>
              )}

              <div className="kanban-cards">
                {items.map((t) => <TaskCard key={t.id} task={t} onOpen={onOpenTask} compact />)}
                {items.length === 0 && composerCol !== col.key && (
                  <div className="kanban-empty">
                    <Sparkles size={19} />
                    <span>{boardMode === 'status' && col.status === 'done' ? '完成的卡片会落到这里' : '拖动卡片到这里'}</span>
                    <button onClick={() => setComposerCol(col.key)}>快速新建</button>
                  </div>
                )}
              </div>

              <button className="kanban-bottom-add" onClick={() => { setComposerCol(col.key); setComposerText(''); }}><Plus size={15} />添加{col.label}卡片</button>
            </section>
          );
        })}
      </div>
    </div>
  );
}
