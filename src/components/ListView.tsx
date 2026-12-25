import { useMemo, useState } from 'react';
import {
  CalendarClock, ChevronDown, ChevronRight, Code2, Download, FolderKanban, Inbox, Layers, ListChecks, ListFilter, Pin,
  Plus, Search, Sparkles, Sun, Upload, X, Zap,
} from 'lucide-react';
import { useStore } from '../store/useStore';
import { openPinWindow } from '../lib/backend';
import { addDays, parseQuickCapture, priorityRank, todayStr } from '../lib/markdown';
import type { CodeStage, Priority, Task } from '../types';
import { CODE_STAGE_META, CODE_STAGE_ORDER } from '../types';
import TaskCard from './TaskCard';
import { CodeStageIcon } from './CodeStageBadge';
import { scopeLabel } from '../store/useStore';
import type { TaskDefaults } from './Modals';

interface Props {
  onOpenTask: (id: string) => void;
  onCreateTask: (defaults?: TaskDefaults) => void;
}

type GroupKey = 'today' | 'week' | 'later' | 'none';

export default function ListView({ onOpenTask, onCreateTask }: Props) {
  const tasks = useStore((s) => s.tasks);
  const scope = useStore((s) => s.scope);
  const mdFiles = useStore((s) => s.mdFiles);
  const hiddenIds = useStore((s) => s.hiddenCompletedIds);
  const createTask = useStore((s) => s.createTask);
  const exportAllMarkdown = useStore((s) => s.exportAllMarkdown);
  const importMarkdown = useStore((s) => s.importMarkdown);
  const selectMode = useStore((s) => s.selectMode);
  const setSelectMode = useStore((s) => s.setSelectMode);

  const [quick, setQuick] = useState('');
  const [query, setQuery] = useState('');
  const [priority, setPriority] = useState<'all' | Priority>('all');
  const [tag, setTag] = useState('all');
  const [sort, setSort] = useState<'default' | 'due' | 'priority' | 'starred'>('default');
  const [groupBy, setGroupByState] = useState<'flat' | 'date' | 'list' | 'project' | 'code'>(() => {
    try {
      const saved = localStorage.getItem('cardmap.listGroupBy');
      return saved === 'flat' || saved === 'list' || saved === 'project' || saved === 'code' || saved === 'date' ? saved : 'date';
    } catch { return 'date'; }
  });
  const setGroupBy = (g: 'flat' | 'date' | 'list' | 'project' | 'code') => {
    setGroupByState(g);
    try { localStorage.setItem('cardmap.listGroupBy', g); } catch { /* ignore */ }
  };
  const [codeStageFilter, setCodeStageFilter] = useState<'all' | 'none' | CodeStage>('all');
  const [hideDone, setHideDone] = useState(false);
  const [collapsedGroups, setCollapsedGroups] = useState<string[]>([]);
  const [addingGroup, setAddingGroup] = useState<string | null>(null);

  const quickParsed = useMemo(() => (quick.trim() ? parseQuickCapture(quick) : null), [quick]);

  const scoped = useMemo(() => {
    const today = todayStr();
    return tasks.filter((t) => {
      if (scope.type === 'today' && !(t.due && t.due <= today)) return false;
      if (scope.type === 'inbox' && t.file !== 'inbox.md') return false;
      if (scope.type === 'list' && t.file !== scope.path) return false;
      if (scope.type === 'project' && t.project !== scope.name) return false;
      if (scope.type === 'starred' && !t.starred) return false;
      return true;
    });
  }, [tasks, scope]);

  const topTags = useMemo(() => {
    const count = new Map<string, number>();
    scoped.forEach((t) => t.tags.forEach((x) => count.set(x, (count.get(x) || 0) + 1)));
    return Array.from(count.entries()).sort((a, b) => b[1] - a[1]).slice(0, 10).map(([x]) => x);
  }, [scoped]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = scoped.filter((t) => {
      if (hiddenIds.includes(t.id) || (hideDone && t.status === 'done')) return false;
      if (priority !== 'all' && t.priority !== priority) return false;
      if (tag !== 'all' && !t.tags.includes(tag)) return false;
      if (codeStageFilter === 'none' && t.codeStage) return false;
      if (codeStageFilter !== 'all' && codeStageFilter !== 'none' && t.codeStage !== codeStageFilter) return false;
      if (q && !`${t.title} ${t.tags.join(' ')} ${t.note} ${t.listName} ${t.project || ''} ${t.codeStage ? CODE_STAGE_META[t.codeStage].label + ' ' + CODE_STAGE_META[t.codeStage].full : ''}`.toLowerCase().includes(q)) return false;
      return true;
    });
    if (sort === 'priority') list.sort((a, b) => priorityRank(a.priority) - priorityRank(b.priority) || (a.due || '9999').localeCompare(b.due || '9999'));
    else if (sort === 'starred') list.sort((a, b) => Number(Boolean(b.starred)) - Number(Boolean(a.starred)) || Number(b.status !== 'done') - Number(a.status !== 'done') || (a.due || '9999').localeCompare(b.due || '9999'));
    else if (sort === 'due') list.sort((a, b) => (a.due || '9999').localeCompare(b.due || '9999') || priorityRank(a.priority) - priorityRank(b.priority));
    return list;
  }, [scoped, query, priority, tag, codeStageFilter, sort, hideDone, hiddenIds]);

  const groups = useMemo(() => {
    const map = new Map<string, { key: string; label: string; sub?: string; icon: 'today' | 'week' | 'later' | 'none' | 'list' | 'project' | 'code'; tasks: Task[] }>();
    if (groupBy === 'code') {
      for (const cs of CODE_STAGE_ORDER) {
        const list = filtered.filter((t) => t.codeStage === cs);
        if (list.length) map.set(cs, { key: cs, label: CODE_STAGE_META[cs].label, sub: CODE_STAGE_META[cs].full, icon: 'code' as const, tasks: list });
      }
      const noneList = filtered.filter((t) => !t.codeStage);
      if (noneList.length) map.set('__none__', { key: '__none__', label: '未设置代码状态', sub: '还没标记代码交付阶段', icon: 'code' as const, tasks: noneList });
      return Array.from(map.values());
    }
    if (groupBy === 'list') {
      for (const t of filtered) {
        const item = map.get(t.file) || { key: t.file, label: t.listName, sub: t.file, icon: 'list' as const, tasks: [] };
        item.tasks.push(t);
        map.set(t.file, item);
      }
      return Array.from(map.values());
    }
    if (groupBy === 'project') {
      for (const t of filtered) {
        const key = t.project || '__unassigned__';
        const label = t.project || '未分组';
        const item = map.get(key) || { key, label, sub: t.project ? `项目 · ${t.project}` : '还没归入项目分组的卡片', icon: 'project' as const, tasks: [] };
        item.tasks.push(t);
        map.set(key, item);
      }
      return Array.from(map.values()).sort((a, b) => {
        if (a.key === '__unassigned__') return 1;
        if (b.key === '__unassigned__') return -1;
        return a.label.localeCompare(b.label, 'zh');
      });
    }
    const today = todayStr();
    const weekday = new Date().getDay();
    const weekEnd = addDays(new Date(), (7 - weekday) % 7);
    const defs: { key: GroupKey; label: string; sub?: string; icon: 'today' | 'week' | 'later' | 'none' }[] = [
      { key: 'today', label: '今天', sub: '现在就能推进的事', icon: 'today' },
      { key: 'week', label: '本周', sub: '本周日结束前', icon: 'week' },
      { key: 'later', label: '以后', sub: '下周及更远的安排', icon: 'later' },
      { key: 'none', label: '无日期', sub: '随手记下，稍后安排', icon: 'none' },
    ];
    for (const d of defs) map.set(d.key, { ...d, tasks: [] });
    for (const t of filtered) {
      let key: GroupKey = 'none';
      if (t.due) {
        if (t.due <= today) key = 'today';
        else if (t.due <= weekEnd) key = 'week';
        else key = 'later';
      }
      map.get(key)!.tasks.push(t);
    }
    return Array.from(map.values()).filter((g) => g.tasks.length > 0);
  }, [filtered, groupBy]);

  async function submitQuick(e?: React.FormEvent) {
    e?.preventDefault();
    if (!quickParsed || !quickParsed.title) return;
    const due = quickParsed.due || (scope.type === 'today' ? todayStr() : undefined);
    const file = scope.type === 'list' ? scope.path : 'inbox.md';
    const project = quickParsed.project || (scope.type === 'project' ? scope.name : undefined);
    const codeStage = quickParsed.codeStage;
    const starred = scope.type === 'starred' ? true : undefined;
    const created = await createTask({ title: quickParsed.title, due, priority: quickParsed.priority, tags: quickParsed.tags, project, codeStage, starred, file });
    if (created) setQuick('');
  }

  function toggleGroup(key: string) {
    setCollapsedGroups((prev) => prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]);
  }

  const doneCount = scoped.filter((t) => t.status === 'done').length;
  const progress = scoped.length ? Math.round((doneCount / scoped.length) * 100) : 0;

  return (
    <div className="view-scroll list-view">
      <div className="view-intro">
        <div className="intro-title-wrap">
          <div className="eyebrow"><span className="eyebrow-dot" />{scope.type === 'list' ? scope.path : scope.type === 'today' ? '智能日期清单' : scope.type === 'starred' ? '重要星标 · 优先关注' : scope.type === 'project' ? `项目分组 · +${scope.name}` : 'CARDMAP 工作空间'}</div>
          <h1>{scopeLabel(scope)}</h1>
          <p>{scoped.length} 张卡片 · 已完成 {doneCount} 张 · 所有修改原位写回 Markdown</p>
        </div>
        <div className="intro-actions">
          {scoped.length > 0 && (
            <div className="progress-chip" title="完成进度">
              <div className="progress-ring" style={{ '--progress': `${progress * 3.6}deg` } as React.CSSProperties}><span>{progress}%</span></div>
            </div>
          )}
          <button className={`btn btn-soft ${selectMode ? 'active-select-btn' : ''}`} onClick={() => setSelectMode(!selectMode)} title="多选批量删除 / 完成 / 归入项目"><ListChecks size={15} />{selectMode ? '退出多选' : '多选'}</button>
          <button className="btn btn-soft" onClick={() => void openPinWindow(scope.type === 'list' ? scope.path : scope.type === 'project' ? 'all' : scope.type)} title="把当前清单钉成桌面小窗"><Pin size={15} />钉到桌面</button>
          <button className="btn btn-soft icon-only-mobile" onClick={() => void importMarkdown()} title="导入 Markdown 任务"><Upload size={15} />导入</button>
          <button className="btn btn-primary" onClick={() => onCreateTask({ due: scope.type === 'today' ? todayStr() : undefined, file: scope.type === 'list' ? scope.path : undefined, project: scope.type === 'project' ? scope.name : undefined, starred: scope.type === 'starred' ? true : undefined })}><Plus size={17} />新建卡片</button>
        </div>
      </div>

      <form className="quick-compose-card" onSubmit={(e) => void submitQuick(e)}>
        <div className="quick-compose-icon"><Zap size={18} /></div>
        <div className="quick-compose-body">
          <input
            value={quick}
            onChange={(e) => setQuick(e.target.value)}
            placeholder="随手记一条，试试：明天下午交周报 #工作 ⏫"
            aria-label="快速输入任务"
          />
          <div className="quick-compose-hint">
            {quickParsed && (quickParsed.due || quickParsed.tags.length || quickParsed.project || quickParsed.codeStage || quickParsed.priority !== 'none') ? (
              <span className="parse-preview">
                已识别：
                {quickParsed.due && <b>📅 {quickParsed.due}</b>}
                {quickParsed.priority !== 'none' && <b> · {quickParsed.priority === 'high' ? '高优先级' : quickParsed.priority === 'medium' ? '中优先级' : '低优先级'}</b>}
                {quickParsed.project && <b> · +{quickParsed.project}</b>}
                {quickParsed.codeStage && <b> · 代码:{CODE_STAGE_META[quickParsed.codeStage].label}</b>}
                {quickParsed.tags.length > 0 && <b> · {quickParsed.tags.map((t) => `#${t}`).join(' ')}</b>}
              </span>
            ) : <span>支持自然语言日期、#标签、+项目分组 与 代码:测试中（如 代码:预发验证）</span>}
          </div>
        </div>
        <button type="submit" className="btn btn-dark-soft" disabled={!quick.trim()}><Plus size={16} />收进清单</button>
      </form>

      <div className="filter-bar">
        <div className="filter-left-group">
          <div className="filter-search">
            <Search size={15} />
            <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="在当前清单筛选…" />
            {query && <button className="icon-btn tiny" onClick={() => setQuery('')}><X size={13} /></button>}
          </div>
          <div className="priority-filter">
            {(['all', 'high', 'medium', 'low'] as const).map((p) => (
              <button key={p} className={`filter-chip ${priority === p ? 'active' : ''}`} onClick={() => setPriority(p)}>
                {p !== 'all' && <span className={`p-dot p-${p}`} />}{p === 'all' ? '全部' : p === 'high' ? '高优' : p === 'medium' ? '中优' : '低优'}
              </button>
            ))}
          </div>
          <label className={`select-chip cs-filter-chip ${codeStageFilter !== 'all' ? 'cs-filter-on' : ''}`} title="按代码目前状态筛选">
            <Code2 size={14} />
            <select value={codeStageFilter} onChange={(e) => setCodeStageFilter(e.target.value as typeof codeStageFilter)}>
              <option value="all">代码状态</option>
              <option value="none">未设置代码状态</option>
              {CODE_STAGE_ORDER.map((cs) => <option key={cs} value={cs}>{CODE_STAGE_META[cs].label}</option>)}
            </select>
          </label>
        </div>
        <div className="filter-right-group">
          <label className="select-chip" title="排序方式"><ListFilter size={14} />
            <select value={sort} onChange={(e) => setSort(e.target.value as typeof sort)}>
              <option value="default">默认顺序</option>
              <option value="starred">星标优先</option>
              <option value="due">按截止日</option>
              <option value="priority">按优先级</option>
            </select>
          </label>
          <div className="mini-segmented">
            <button className={groupBy === 'date' ? 'active' : ''} onClick={() => setGroupBy('date')}>按日期</button>
            <button className={groupBy === 'list' ? 'active' : ''} onClick={() => setGroupBy('list')}>按清单</button>
            <button className={groupBy === 'project' ? 'active' : ''} onClick={() => setGroupBy('project')}>按项目</button>
            <button className={groupBy === 'code' ? 'active' : ''} onClick={() => setGroupBy('code')} title="按代码目前状态分组">按代码</button>
            <button className={groupBy === 'flat' ? 'active' : ''} onClick={() => setGroupBy('flat')} title="不分组，直接平铺展示卡片">平铺</button>
          </div>
          <label className={`hide-done-toggle ${hideDone ? 'on' : ''}`}><input type="checkbox" checked={hideDone} onChange={(e) => setHideDone(e.target.checked)} />隐藏已完成</label>
        </div>
      </div>

      {topTags.length > 0 && (
        <div className="tag-filter-strip">
          <span className="tag-strip-label">标签</span>
          <button className={`tag-filter-chip ${tag === 'all' ? 'active' : ''}`} onClick={() => setTag('all')}>全部</button>
          {topTags.map((t) => <button key={t} className={`tag-filter-chip ${tag === t ? 'active' : ''}`} onClick={() => setTag(tag === t ? 'all' : t)}>#{t}</button>)}
        </div>
      )}

      {groups.length === 0 ? (
        <div className="empty-state-card">
          <div className="empty-illustration"><Sparkles size={32} /></div>
          <h3>{scoped.length === 0 ? '这里还没有卡片' : '没有符合筛选条件的卡片'}</h3>
          <p>{scoped.length === 0 ? '从上方随手记一条开始，或切换视图看看其他空间。' : '试试清除关键词、标签或优先级筛选。'}</p>
          <div className="empty-actions">
            {scoped.length === 0 ? (
              <button className="btn btn-primary" onClick={() => onCreateTask({ file: scope.type === 'list' ? scope.path : undefined })}><Plus size={16} />创建第一张卡片</button>
            ) : (
              <button className="btn btn-soft" onClick={() => { setQuery(''); setPriority('all'); setTag('all'); setCodeStageFilter('all'); setHideDone(false); }}>清除全部筛选</button>
            )}
          </div>
        </div>
      ) : groupBy === 'flat' ? (
        <div className="task-grid flat-task-grid">
          {filtered.map((t) => <TaskCard key={t.id} task={t} onOpen={onOpenTask} showListChip={scope.type === 'all'} />)}
        </div>
      ) : (
        <div className="task-groups">
          {groups.map((group) => {
            const collapsed = collapsedGroups.includes(group.key);
            const groupFile = mdFiles.find((f) => f.path === group.key);
            return (
              <section key={group.key} className={`task-group group-${group.icon}`}>
                <div className="group-header">
                  <button className="group-title-btn" onClick={() => toggleGroup(group.key)}>
                    <span className="group-icon" style={group.icon === 'code' ? (group.key !== '__none__' ? { color: CODE_STAGE_META[group.key as CodeStage].color, background: CODE_STAGE_META[group.key as CodeStage].bg } : { color: '#64748b', background: '#f1f5f9' }) : undefined}>
                      {group.icon === 'today' ? <Sun size={16} /> : group.icon === 'week' ? <CalendarClock size={16} /> : group.icon === 'list' ? <Inbox size={16} /> : group.icon === 'project' ? <FolderKanban size={16} /> : group.icon === 'code' ? <CodeStageIcon stage={group.key !== '__none__' ? group.key as CodeStage : null} size={16} /> : group.icon === 'none' ? <Layers size={16} /> : <ChevronRight size={16} />}
                    </span>
                    <span className="group-title">{group.label}</span>
                    <span className="group-count">{group.tasks.length}</span>
                    {group.sub && <span className="group-subtitle">{group.sub}</span>}
                    {collapsed ? <ChevronRight size={15} className="collapse-chevron" /> : <ChevronDown size={15} className="collapse-chevron" />}
                  </button>
                  <div className="group-actions">
                    {groupFile && <button className="icon-btn small" title="钉到桌面" onClick={() => void openPinWindow(groupFile.path)}><Pin size={14} /></button>}
                    <button className="group-add-btn" onClick={() => {
                      if (groupBy === 'list') setAddingGroup(addingGroup === group.key ? null : group.key);
                      else onCreateTask({
                        due: groupBy === 'date' && group.key === 'today' ? todayStr() : undefined,
                        project: groupBy === 'project' && group.key !== '__unassigned__' ? group.label : undefined,
                        codeStage: groupBy === 'code' && group.key !== '__none__' ? group.key as CodeStage : undefined,
                      });
                    }}><Plus size={14} />添加</button>
                  </div>
                </div>
                {!collapsed && (
                  <>
                    {addingGroup === group.key && groupBy === 'list' && (
                      <InlineGroupAdd file={group.key} onDone={() => setAddingGroup(null)} />
                    )}
                    <div className="task-grid">
                      {group.tasks.map((t) => <TaskCard key={t.id} task={t} onOpen={onOpenTask} showListChip={groupBy === 'date' && scope.type === 'all'} />)}
                    </div>
                  </>
                )}
              </section>
            );
          })}
        </div>
      )}
      <div className="view-bottom-tip"><Download size={12} />数据位置：{scope.type === 'list' ? scope.path : '工作区根目录与各清单 .md 文件'} · 可用 Git / Obsidian / 任意编辑器打开</div>
    </div>
  );
}

function InlineGroupAdd({ file, onDone }: { file: string; onDone: () => void }) {
  const createTask = useStore((s) => s.createTask);
  const [val, setVal] = useState('');
  return (
    <form className="inline-group-add" onSubmit={(e) => { e.preventDefault(); void createTask({ title: val, file }).then((t) => { if (t) onDone(); }); }}>
      <input autoFocus value={val} onChange={(e) => setVal(e.target.value)} placeholder={`在「${file.split('/').pop()?.replace(/\.md$/, '')}」中新建，回车保存`} onKeyDown={(e) => { if (e.key === 'Escape') onDone(); }} />
      <button className="btn btn-primary btn-xs" type="submit" disabled={!val.trim()}>添加</button>
    </form>
  );
}
