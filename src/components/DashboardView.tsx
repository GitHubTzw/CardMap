import { useMemo, useState, type ReactNode } from 'react';
import {
  CalendarClock, CalendarDays, CheckCircle2, ChevronLeft, ChevronRight, CircleDot, Columns3,
  FileText, Flame, FolderKanban, Inbox, LayoutDashboard, Plus, Rocket, Sparkles, Star, Target, Trophy,
} from 'lucide-react';
import { useStore } from '../store/useStore';
import { CODE_STAGE_META, CODE_STAGE_ORDER, type CodeStage, type Task, type TaskStatus } from '../types';
import { addDays, plainNotePreview, todayStr } from '../lib/markdown';
import type { TaskDefaults } from './Modals';

interface Props {
  onOpenTask: (id: string) => void;
  onCreateTask: (defaults?: TaskDefaults) => void;
  onOpenQuick: () => void;
}

const WEEK_HEAD = ['一', '二', '三', '四', '五', '六', '日'];

const STAGE_PROGRESS: Record<CodeStage, number> = {
  local: 18, selftest: 32, testing: 52, rework: 36, staging: 72, ready: 88, released: 100,
};

function taskProgress(t: Task): number {
  if (t.status === 'done') return 100;
  if (t.codeStage) return STAGE_PROGRESS[t.codeStage] ?? 45;
  if (t.status === 'doing') return 55;
  if (t.status === 'blocked') return 25;
  return 15;
}

const STATUS_PILL: Record<TaskStatus, { label: string; cls: string }> = {
  doing: { label: '进行中', cls: 'is-green' },
  todo: { label: '待处理', cls: 'is-peach' },
  blocked: { label: '受阻', cls: 'is-rose' },
  done: { label: '已完成', cls: 'is-slate' },
};

function WaveSpark({ variant = 0, tone = 'indigo' }: { variant?: number; tone?: 'indigo' | 'mint' | 'peach' | 'pink' }) {
  const paths = [
    'M0,18 C12,6 22,26 34,16 C46,6 56,22 68,14 C80,6 92,20 104,11 C110,7 115,9 120,8',
    'M0,14 C14,24 24,6 38,14 C52,22 62,4 76,12 C90,20 100,4 112,10 L120,12',
    'M0,20 C10,12 20,10 32,16 C44,22 54,8 66,10 C78,12 88,24 100,14 C108,8 114,10 120,6',
  ];
  const d = paths[variant % paths.length];
  const colors: Record<string, string> = { indigo: '#6d8ef2', mint: '#54c6b0', peach: '#f3a277', pink: '#eb8db2' };
  const c = colors[tone];
  return (
    <svg className="dash-spark" viewBox="0 0 120 28" preserveAspectRatio="none" aria-hidden="true">
      <path d={`${d} L120,28 L0,28 Z`} fill={c} opacity={0.12} />
      <path d={d} fill="none" stroke={c} strokeWidth={1.6} strokeLinecap="round" opacity={0.55} />
    </svg>
  );
}

function MiniRing({ percent, size = 54, stroke = 5, color = '#64748b', track = '#e6eaf4', label }: { percent: number; size?: number; stroke?: number; color?: string; track?: string; label?: string }) {
  const r = (size - stroke) / 2;
  const circ = 2 * Math.PI * r;
  const offset = circ - (Math.max(0, Math.min(100, percent)) / 100) * circ;
  return (
    <div className="dash-mini-ring" style={{ width: size, height: size }} title={label}>
      <svg width={size} height={size}>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={track} strokeWidth={stroke} />
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={color} strokeWidth={stroke} strokeLinecap="round" strokeDasharray={circ} strokeDashoffset={offset} transform={`rotate(-90 ${size / 2} ${size / 2})`} />
      </svg>
      {label && <span className="dash-mini-ring-label">{label}</span>}
    </div>
  );
}

export default function DashboardView({ onOpenTask, onCreateTask, onOpenQuick }: Props) {
  const tasks = useStore((s) => s.tasks);
  const customProjects = useStore((s) => s.settings.customProjects);
  const setView = useStore((s) => s.setView);
  const setScope = useStore((s) => s.setScope);
  const setTaskStatus = useStore((s) => s.setTaskStatus);
  const startPomodoro = useStore((s) => s.startPomodoro);

  const now = new Date();
  const today = todayStr();
  const yesterday = addDays(now, -1);
  const weekAgo = addDays(now, -6);

  const [monthCursor, setMonthCursor] = useState(() => ({ y: now.getFullYear(), m: now.getMonth() }));
  const [selectedDay, setSelectedDay] = useState<string | null>(null);

  const stats = useMemo(() => {
    const open = tasks.filter((t) => t.status !== 'done');
    const done = tasks.filter((t) => t.status === 'done');
    const doneToday = done.filter((t) => t.completionDate === today).length;
    const doneWeek = done.filter((t) => t.completionDate && t.completionDate >= weekAgo).length;
    const todayDueOpen = open.filter((t) => t.due === today);
    const overdueOpen = open.filter((t) => t.due && t.due < today);
    const yesterdayDue = tasks.filter((t) => t.due === yesterday).length;
    const deltaYesterday = todayDueOpen.length - yesterdayDue;
    const doing = tasks.filter((t) => t.status === 'doing');
    const csActive = open.filter((t) => t.codeStage && ['local', 'selftest', 'testing', 'staging'].includes(t.codeStage)).length;
    const starredOpen = open.filter((t) => t.starred);
    const starredDoneToday = done.filter((t) => t.starred && t.completionDate === today).length;
    const blocked = open.filter((t) => t.status === 'blocked');
    const overallRate = tasks.length ? Math.round((done.length / tasks.length) * 100) : 0;
    const todayTotal = todayDueOpen.length + doneToday;
    const todayRate = todayTotal ? Math.round((doneToday / todayTotal) * 100) : 0;
    return { open, done, doneToday, doneWeek, todayDueOpen, overdueOpen, deltaYesterday, doing, csActive, starredOpen, starredDoneToday, blocked, overallRate, todayRate, todayTotal };
  }, [tasks, today, yesterday, weekAgo]);

  const focusTasks = useMemo(() => {
    const prioRank: Record<string, number> = { high: 0, medium: 1, low: 2 };
    return [...stats.open].sort((a, b) => {
      const sa = (a.starred ? -10 : 0) + (a.status === 'blocked' ? 3 : 0) + (prioRank[a.priority] ?? 1);
      const sb = (b.starred ? -10 : 0) + (b.status === 'blocked' ? 3 : 0) + (prioRank[b.priority] ?? 1);
      if (sa !== sb) return sa - sb;
      return (a.due || '9999').localeCompare(b.due || '9999');
    }).slice(0, 3);
  }, [stats.open]);

  const scheduleToday = useMemo(() => {
    const list = stats.open.concat(stats.done.filter((t) => t.due === today)).filter((t) => t.due === today || (t.remindAt && t.remindAt.slice(0, 10) === today));
    const seen = new Set<string>();
    return list.filter((t) => (seen.has(t.id) ? false : (seen.add(t.id), true))).sort((a, b) => {
      const ta = a.remindAt ? a.remindAt.slice(11, 16) : '99:99';
      const tb = b.remindAt ? b.remindAt.slice(11, 16) : '99:99';
      return ta.localeCompare(tb);
    });
  }, [stats.open, stats.done, today]);

  const projects = useMemo(() => {
    const map = new Map<string, { name: string; count: number; doneCount: number; latestDue?: string }>();
    for (const name of customProjects || []) map.set(name, { name, count: 0, doneCount: 0 });
    for (const t of tasks) {
      if (!t.project) continue;
      const cur = map.get(t.project) || { name: t.project, count: 0, doneCount: 0 };
      cur.count += 1;
      if (t.status === 'done') cur.doneCount += 1;
      if (t.due && (!cur.latestDue || t.due > cur.latestDue)) cur.latestDue = t.due;
      map.set(t.project, cur);
    }
    return Array.from(map.values()).sort((a, b) => b.count - a.count);
  }, [tasks, customProjects]);

  const inboxTasks = useMemo(
    () => tasks.filter((t) => /(^|[/\\])inbox\.md$/i.test(t.file)).slice(0, 4),
    [tasks],
  );
  const projectCodesActive = useMemo(() => stats.open.filter((t) => t.codeStage && t.codeStage !== 'local').length, [stats.open]);
  const activeProjectCount = useMemo(() => new Set(stats.open.filter((t) => t.project).map((t) => t.project)).size, [stats.open]);

  // 日历网格
  const { y: calY, m: calM } = monthCursor;
  const firstWeekdayMon = (new Date(calY, calM, 1).getDay() + 6) % 7; // 周一=0
  const daysInMonth = new Date(calY, calM + 1, 0).getDate();
  const dueCountByDay = useMemo(() => {
    const map: Record<string, number> = {};
    for (const t of tasks) if (t.due && t.status !== 'done') map[t.due] = (map[t.due] || 0) + 1;
    return map;
  }, [tasks]);
  const selectedDayTasks = useMemo(() => {
    if (!selectedDay) return [];
    return tasks.filter((t) => t.due === selectedDay || (t.remindAt && t.remindAt.slice(0, 10) === selectedDay)).slice(0, 3);
  }, [selectedDay, tasks]);

  const shiftMonth = (delta: number) => {
    const d = new Date(calY, calM + delta, 1);
    setMonthCursor({ y: d.getFullYear(), m: d.getMonth() });
  };

  const deltaText = stats.deltaYesterday === 0 ? '与昨日持平' : `较昨日 ${stats.deltaYesterday > 0 ? '↑' : '↓'} ${Math.abs(stats.deltaYesterday)}`;

  const renderCardShell = (title: string, icon: ReactNode, iconTone: string, right: ReactNode, children: ReactNode, extraClass = '') => (
    <section className={`dash-card dash-glass ${extraClass}`}>
      <div className="dash-card-head">
        <div className="dash-card-title-wrap">
          <span className={`dash-head-icon ${iconTone}`}>{icon}</span>
          <h3>{title}</h3>
        </div>
        {right}
      </div>
      {children}
    </section>
  );

  const moreLink = (text: string, onClick: () => void, testId?: string) => (
    <button type="button" className="dash-more-btn" onClick={onClick} data-testid={testId}>{text}<ChevronRight size={13} /></button>
  );

  return (
    <div className="view-scroll dashboard-view" data-testid="dashboard-view">
      {/* 第一排：4 张 KPI 卡 + 1 张完成率圆环卡 */}
      <div className="dash-kpi-row">
        <button type="button" className="dash-glass dash-kpi-card" onClick={() => setScope({ type: 'today' })} data-testid="kpi-today">
          <div className="dash-kpi-top">
            <span className="dash-kpi-icon kpi-indigo"><CalendarClock size={19} /></span>
            <span className="dash-kpi-label">今日待办</span>
          </div>
          <div className="dash-kpi-num-row">
            <strong>{String(stats.todayDueOpen.length).padStart(2, '0')}</strong><span className="dash-kpi-unit">项</span>
          </div>
          <div className="dash-kpi-sub">{deltaText}{stats.overdueOpen.length > 0 ? ` · 逾期 ${stats.overdueOpen.length}` : ''}</div>
          <WaveSpark variant={0} tone="indigo" />
        </button>

        <button type="button" className="dash-glass dash-kpi-card" onClick={() => { setScope({ type: 'all' }); setView('list'); }} data-testid="kpi-done">
          <div className="dash-kpi-top">
            <span className="dash-kpi-icon kpi-mint"><CheckCircle2 size={19} /></span>
            <span className="dash-kpi-label">已完成事项</span>
          </div>
          <div className="dash-kpi-num-row">
            <strong>{String(stats.done.length).padStart(2, '0')}</strong><span className="dash-kpi-unit">项</span>
          </div>
          <div className="dash-kpi-sub">近 7 天完成 +{stats.doneWeek}</div>
          <WaveSpark variant={1} tone="mint" />
        </button>

        <button type="button" className="dash-glass dash-kpi-card" onClick={() => { setScope({ type: 'all' }); setView('board'); }} data-testid="kpi-doing">
          <div className="dash-kpi-top">
            <span className="dash-kpi-icon kpi-peach"><Rocket size={19} /></span>
            <span className="dash-kpi-label">进行中任务</span>
          </div>
          <div className="dash-kpi-num-row">
            <strong>{String(stats.doing.length).padStart(2, '0')}</strong><span className="dash-kpi-unit">个</span>
          </div>
          <div className="dash-kpi-sub">代码推进中 {stats.csActive} 项</div>
          <WaveSpark variant={2} tone="peach" />
        </button>

        <button type="button" className="dash-glass dash-kpi-card" onClick={() => setScope({ type: 'starred' })} data-testid="kpi-starred">
          <div className="dash-kpi-top">
            <span className="dash-kpi-icon kpi-pink"><Star size={19} /></span>
            <span className="dash-kpi-label">星标关注</span>
          </div>
          <div className="dash-kpi-num-row">
            <strong>{String(stats.starredOpen.length).padStart(2, '0')}</strong><span className="dash-kpi-unit">项</span>
          </div>
          <div className="dash-kpi-sub">{stats.blocked.length > 0 ? `受阻待解 ${stats.blocked.length} 项` : '全部顺畅推进中'}</div>
          <WaveSpark variant={0} tone="pink" />
        </button>

        <button type="button" className="dash-glass dash-kpi-ring-card" onClick={() => { setScope({ type: 'all' }); setView('list'); }} data-testid="kpi-ring">
          <div className="dash-ring-side">
            <div className="dash-kpi-label">整体完成率</div>
            <div className="dash-ring-frac">{stats.done.length}<span>/{tasks.length} 张</span></div>
            <div className="dash-kpi-sub">点击查看清单</div>
          </div>
          <div className="dash-ring-box">
            <svg viewBox="0 0 120 120" className="dash-big-ring">
              <circle cx="60" cy="60" r="46" fill="none" stroke="#dde4f4" strokeWidth="10" />
              <circle cx="60" cy="60" r="46" fill="none" stroke="#f19bb7" strokeWidth="9" strokeLinecap="round" strokeDasharray={2 * Math.PI * 46} strokeDashoffset={2 * Math.PI * 46 * (1 - stats.overallRate / 100)} transform="rotate(-90 60 60)" />
            </svg>
            <div className="dash-ring-center"><strong>{stats.overallRate}%</strong><span>完成率</span></div>
          </div>
        </button>
      </div>

      {/* 第二排：重点推进 + 今日日程 + 月历 */}
      <div className="dash-mid-grid">
        {renderCardShell(
          '重点推进',
          <Target size={17} />,
          'tone-coral',
          moreLink('查看全部', () => { setScope({ type: 'all' }); setView('list'); }, 'dash-focus-more'),
          <div className="dash-focus-list">
            {focusTasks.length === 0 && (
              <div className="dash-empty">
                <Sparkles size={22} /><span>当前没有待推进卡片，节奏很好</span>
                <button type="button" className="dash-soft-btn" onClick={() => onCreateTask()}><Plus size={13} />新建一张卡片</button>
              </div>
            )}
            {focusTasks.map((t, i) => {
              const pct = taskProgress(t);
              const sp = STATUS_PILL[t.status];
              return (
                <button key={t.id} type="button" className="dash-focus-row" onClick={() => onOpenTask(t.id)} data-testid={`dash-focus-item`}>
                  <span className={`dash-focus-no no-${i + 1}`}>{String(i + 1).padStart(2, '0')}</span>
                  <div className="dash-focus-body">
                    <div className="dash-focus-title" title={t.title}>{t.title}</div>
                    <div className="dash-focus-bar-row">
                      <div className="dash-focus-track"><div className={`dash-focus-fill fill-${i + 1}`} style={{ width: `${pct}%` }} /></div>
                      <span className="dash-focus-pct">{pct}%</span>
                    </div>
                  </div>
                  <span className={`dash-status-pill ${sp.cls}`}>{sp.label}</span>
                </button>
              );
            })}
          </div>,
        )}

        {renderCardShell(
          '今日日程',
          <CalendarClock size={17} />,
          'tone-lavender',
          moreLink('查看日程', () => setScope({ type: 'today' }), 'dash-schedule-more'),
          <div className="dash-schedule-list">
            {scheduleToday.length === 0 && (
              <div className="dash-empty">
                <CalendarDays size={22} /><span>今天暂无到期或定时提醒事项</span>
                <button type="button" className="dash-soft-btn" onClick={() => onCreateTask({ due: today })}><Plus size={13} />安排今日任务</button>
              </div>
            )}
            {scheduleToday.slice(0, 4).map((t, i) => {
              const timeLabel = t.remindAt && t.remindAt.slice(0, 10) === today ? t.remindAt.slice(11, 16) : '全天';
              const sp = STATUS_PILL[t.status];
              return (
                <div key={t.id} className="dash-tl-item" role="button" tabIndex={0} onClick={() => onOpenTask(t.id)} onKeyDown={(e) => { if (e.key === 'Enter') onOpenTask(t.id); }}>
                  <span className={`dash-tl-dot dot-${i % 4}`} />
                  <span className="dash-tl-time">{timeLabel}</span>
                  <span className={`dash-tl-title ${t.status === 'done' ? 'is-done' : ''}`} title={t.title}>{t.title}</span>
                  <span className={`dash-status-pill ${sp.cls}`}>{sp.label}</span>
                </div>
              );
            })}
            {scheduleToday.length > 4 && <div className="dash-more-hint">另有 {scheduleToday.length - 4} 项今日事项，点击「查看日程」查看</div>}
          </div>,
        )}

        {renderCardShell(
          '月历',
          <CalendarDays size={17} />,
          'tone-peach',
          <button type="button" className="dash-cal-today-btn" onClick={() => { setMonthCursor({ y: now.getFullYear(), m: now.getMonth() }); setSelectedDay(today); }}>回到今天</button>,
          <div className="dash-cal-wrap" data-testid="dash-calendar">
            <div className="dash-cal-month-bar">
              <button type="button" className="dash-cal-nav" onClick={() => shiftMonth(-1)} title="上个月"><ChevronLeft size={15} /></button>
              <span className="dash-cal-month-label">{calY}年{calM + 1}月</span>
              <button type="button" className="dash-cal-nav" onClick={() => shiftMonth(1)} title="下个月"><ChevronRight size={15} /></button>
            </div>
            <div className="dash-cal-grid">
              {WEEK_HEAD.map((w) => <span key={w} className="dash-cal-week">{w}</span>)}
              {Array.from({ length: firstWeekdayMon }).map((_, i) => <span key={`pad-${i}`} className="dash-cal-empty" />)}
              {Array.from({ length: daysInMonth }).map((_, idx) => {
                const d = idx + 1;
                const ds = `${calY}-${String(calM + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
                const isToday = ds === today;
                const isSel = ds === selectedDay;
                return (
                  <button key={ds} type="button" className={`dash-cal-day ${isToday ? 'is-today' : ''} ${isSel ? 'is-selected' : ''}`} onClick={() => setSelectedDay(isSel ? null : ds)} title={isToday ? '今天' : ds}>
                    <span>{d}</span>
                    {dueCountByDay[ds] && !isToday ? <i className="dash-cal-dot" /> : <i className="dash-cal-dot-slot" />}
                  </button>
                );
              })}
            </div>
            <div className="dash-cal-detail">
              {selectedDay ? (
                selectedDayTasks.length > 0 ? (
                  selectedDayTasks.map((t) => (
                    <button key={t.id} type="button" className="dash-cal-task" onClick={() => onOpenTask(t.id)} title={t.title}>
                      <CircleDot size={11} /><span>{t.title}</span>
                    </button>
                  ))
                ) : <span className="dash-cal-hint">{selectedDay.slice(5)} 没有到期卡片</span>
              ) : (
                <span className="dash-cal-hint">点击日期查看当天到期卡片</span>
              )}
            </div>
          </div>,
        )}
      </div>

      {/* 第三排：项目看板 + 灵感收集 */}
      <div className="dash-bottom-grid">
        {renderCardShell(
          '项目看板',
          <FolderKanban size={17} />,
          'tone-indigo',
          moreLink('查看全部', () => { setScope({ type: 'all' }); setView('board'); }, 'dash-project-more'),
          projects.length === 0 ? (
            <div className="dash-empty dash-empty-inline">
              <LayoutDashboard size={20} /><span>给卡片设置「项目分组」后，这里会显示各项目进度</span>
              <button type="button" className="dash-soft-btn" onClick={() => onCreateTask()}><Plus size={13} />新建项目卡片</button>
            </div>
          ) : (
            <div className="dash-proj-mini-grid" data-testid="dash-projects" style={{ gridTemplateColumns: `repeat(${Math.min(3, projects.length)}, minmax(0, 1fr))` }}>
              {projects.slice(0, 3).map((p, i) => {
                const pct = p.count ? Math.round((p.doneCount / p.count) * 100) : 0;
                return (
                  <button key={p.name} type="button" className="dash-proj-mini" onClick={() => { setScope({ type: 'project', name: p.name }); setView('list'); }} data-testid={`dash-project-card`}>
                    <div className="dash-proj-head">
                      <span className={`dash-proj-icon p-tone-${i}`}><FolderKanban size={15} /></span>
                      <span className="dash-proj-name" title={p.name}>{p.name}</span>
                    </div>
                    <div className="dash-proj-state-row">
                      <span className={`dash-proj-state ${p.doneCount === p.count && p.count > 0 ? 'st-done' : ''}`}><i />{p.count > 0 && p.doneCount === p.count ? '已完成' : '进行中'}</span>
                    </div>
                    <div className="dash-proj-num-row">
                      <strong>{pct}%</strong>
                      <svg viewBox="0 0 90 28" className="dash-proj-wave" preserveAspectRatio="none" aria-hidden="true">
                        <path d={i % 2 === 0 ? 'M0,18 C12,6 24,26 36,14 C48,4 60,22 72,12 C80,6 85,10 90,8' : 'M0,10 C14,22 26,4 40,14 C54,24 66,6 78,14 L90,10'} fill="none" stroke={i === 1 ? '#ef8aa6' : '#6d8ef2'} strokeWidth={2} strokeLinecap="round" />
                      </svg>
                    </div>
                    <div className="dash-proj-meta-row"><span>进度</span><span>{p.doneCount}/{p.count} 项</span></div>
                    <div className="dash-proj-track"><div className={`dash-proj-fill fill-${i}`} style={{ width: `${pct}%` }} /></div>
                    <div className="dash-proj-due">截止：{p.latestDue ? p.latestDue.slice(5).replace('-', '.') : '长期推进'}</div>
                  </button>
                );
              })}
            </div>
          ),
        )}

        {renderCardShell(
          '灵感收集',
          <Sparkles size={17} />,
          'tone-pink',
          <div className="dash-head-right-btns">
            <button type="button" className="dash-soft-btn small" onClick={onOpenQuick}><Plus size={12} />记灵感</button>
            {moreLink('查看全部', () => setScope({ type: 'inbox' }), 'dash-inbox-more')}
          </div>,
          inboxTasks.length === 0 ? (
            <div className="dash-empty dash-empty-inline">
              <Inbox size={20} /><span>收件箱空空如也，按 Alt+Space 随时收集灵感</span>
            </div>
          ) : (
            <div className="dash-inbox-list" data-testid="dash-inbox">
              {inboxTasks.map((t) => {
                const actionLabel = t.status === 'todo' ? '开始推进' : t.status === 'doing' ? '标记完成' : t.status === 'blocked' ? '解除受阻' : '查看详情';
                const nextStatus: TaskStatus = t.status === 'todo' ? 'doing' : t.status === 'doing' ? 'done' : t.status === 'blocked' ? 'todo' : t.status;
                const timeLabel = t.due ? formatShortDate(t.due, today) : t.remindAt ? formatShortDate(t.remindAt.slice(0, 10), today) : t.codeStage ? CODE_STAGE_META[t.codeStage].label : '收集';
                return (
                  <div key={t.id} className="dash-inbox-row" onClick={() => onOpenTask(t.id)} role="button" tabIndex={0} onKeyDown={(e) => { if (e.key === 'Enter') onOpenTask(t.id); }}>
                    <span className="dash-file-icon"><FileText size={16} /></span>
                    <div className="dash-file-body">
                      <div className="dash-file-title">{t.title}</div>
                      {t.note && <div className="dash-file-desc">{plainNotePreview(t.note).slice(0, 38)}</div>}
                    </div>
                    <span className="dash-file-time">{timeLabel}</span>
                    <button type="button" className="dash-action-pill" onClick={(e) => {
                      e.stopPropagation();
                      if (t.status === 'done') onOpenTask(t.id);
                      else void setTaskStatus(t.id, nextStatus);
                    }}>{actionLabel}</button>
                  </div>
                );
              })}
            </div>
          ),
        )}
      </div>

      {/* 底部今日成果横条 */}
      <div className="dash-bottom-strip dash-glass">
        <div className="dash-strip-left">
          <span className="dash-head-icon tone-coral lg"><Trophy size={19} /></span>
          <div><div className="dash-strip-title">今日成果</div><div className="dash-strip-sub">每一步推进都算数 · 自动本地保存</div></div>
        </div>
        <div className="dash-strip-tiles">
          <div className="dash-strip-tile"><CheckCircle2 size={16} className="ic-mint" /><div><strong>{stats.doneToday} 张</strong><span>今日完成卡片</span></div></div>
          <div className="dash-strip-tile"><FolderKanban size={16} className="ic-indigo" /><div><strong>{activeProjectCount} 个</strong><span>推进项目</span></div></div>
          <div className="dash-strip-tile"><Flame size={16} className="ic-coral" /><div><strong>{projectCodesActive} 项</strong><span>代码流程推进</span></div></div>
          <div className="dash-strip-tile"><Star size={16} className="ic-amber" /><div><strong>{stats.starredDoneToday} 张</strong><span>星标完成</span></div></div>
          <div className="dash-strip-tile dash-strip-focus-btn" role="button" tabIndex={0} title="为第一张进行中卡片开启番茄钟专注" onClick={() => {
            const target = stats.doing[0] || stats.open[0];
            if (target) startPomodoro(target.id, target.title);
            else onCreateTask();
          }}>
            <Sparkles size={16} className="ic-lav" /><div><strong>{stats.todayTotal > 0 ? `${stats.todayRate}%` : '专注'}</strong><span>番茄专注</span></div><MiniRing percent={stats.todayTotal > 0 ? stats.todayRate : 65} size={36} stroke={4} color="#8f7cf6" track="#ebe9fc" />
          </div>
        </div>
      </div>
    </div>
  );
}

function formatShortDate(ds: string, today: string): string {
  if (ds === today) return '今天';
  if (ds === addDays(new Date(), 1)) return '明天';
  if (ds === addDays(new Date(), -1)) return '昨天';
  return ds.slice(5).replace('-', '-');
}
