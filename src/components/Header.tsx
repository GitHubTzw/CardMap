import { useState } from 'react';
import {
  Bell, CalendarDays, CheckCircle2, Columns3, Download, FolderOpen, HelpCircle, LayoutDashboard,
  ListTodo, MoreHorizontal, Network, Pause, Play, RotateCcw, Search, Settings2, Sparkles, Timer, Upload, X, Zap,
} from 'lucide-react';
import { useStore, scopeLabel } from '../store/useStore';
import { openInExplorer } from '../lib/backend';
import { todayStr } from '../lib/markdown';
import type { TaskDefaults } from './Modals';

interface Props {
  onOpenQuick: () => void;
  onOpenSearch: () => void;
  onCreateTask: (defaults?: TaskDefaults) => void;
  onOpenSettings: () => void;
  onOpenHelp: () => void;
}

const WEEK_LABELS = ['日', '一', '二', '三', '四', '五', '六'];

export default function Header({ onOpenQuick, onOpenSearch, onCreateTask, onOpenSettings, onOpenHelp }: Props) {
  const view = useStore((s) => s.view);
  const setView = useStore((s) => s.setView);
  const scope = useStore((s) => s.scope);
  const setScope = useStore((s) => s.setScope);
  const tasks = useStore((s) => s.tasks);
  const root = useStore((s) => s.root);
  const activeCanvas = useStore((s) => s.activeCanvas);
  const canvasFiles = useStore((s) => s.canvasFiles);
  const pomodoro = useStore((s) => s.pomodoro);
  const togglePomodoro = useStore((s) => s.togglePomodoro);
  const resetPomodoro = useStore((s) => s.resetPomodoro);
  const exportAllMarkdown = useStore((s) => s.exportAllMarkdown);
  const importMarkdown = useStore((s) => s.importMarkdown);
  const [menuOpen, setMenuOpen] = useState(false);

  const mm = String(Math.floor(pomodoro.secondsLeft / 60)).padStart(2, '0');
  const ss = String(pomodoro.secondsLeft % 60).padStart(2, '0');
  const activeCanvasName = canvasFiles.find((c) => c.path === activeCanvas)?.name.replace(/\.canvas$/i, '') || '思维画布';

  const now = new Date();
  const today = todayStr();
  const dateLabel = `${now.getFullYear()}年${now.getMonth() + 1}月${now.getDate()}日 星期${WEEK_LABELS[now.getDay()]}`;
  const remindTodayCount = tasks.filter((t) => t.status !== 'done' && t.remindAt && t.remindAt.slice(0, 10) <= today).length;
  const todayDueCount = tasks.filter((t) => t.status !== 'done' && t.due && t.due <= today).length;
  const bellBadge = Math.max(remindTodayCount, todayDueCount);

  const heroTitle = view === 'canvas' ? activeCanvasName : view === 'dashboard' ? '个人效能工作台' : scopeLabel(scope);
  const heroSub = view === 'canvas'
    ? '在无限画布中梳理任务关系，连线与备注实时写回本地 JSON Canvas'
    : view === 'dashboard'
      ? '用卡片、看板与画布管理任务、项目与灵感 · 本地 Markdown 实时同步'
      : `正在查看「${scopeLabel(scope)}」 · 本地 Markdown 实时同步`;

  return (
    <header className="top-header glass-hero-header">
      <div className="header-hero-top">
        <div className="header-context">
          <span className="header-context-icon hero-sparkle-icon"><Sparkles size={22} /></span>
          <div className="header-context-text">
            <div className="header-context-title">{heroTitle}<span className="hero-title-star">✦</span></div>
            <div className="header-context-sub" title={root}>{heroSub}</div>
          </div>
        </div>

        <button type="button" className="hero-search-pill" onClick={onOpenSearch} title="全局搜索任务、项目、标签或描述内容（Ctrl+K）" data-testid="hero-search-btn">
          <Search size={15} /><span className="hero-search-text">搜索任务、项目、资料或问题…</span><kbd>Ctrl K</kbd>
        </button>

        <div className="header-right-cluster">
          <span className="hero-date"><CalendarDays size={14} />{dateLabel}</span>
          <button
            type="button"
            className="hero-icon-circle"
            title={bellBadge ? `今日到期 / 到点提醒 ${bellBadge} 项（点击查看今日清单）` : '今日提醒与到期（点击查看今日清单）'}
            onClick={() => setScope({ type: 'today' })}
            data-testid="hero-bell-btn"
          >
            <Bell size={17} />{bellBadge > 0 && <span className="hero-bell-badge">{bellBadge > 99 ? '99+' : bellBadge}</span>}
          </button>
          <button type="button" className="hero-icon-circle" title="快捷键与操作帮助" onClick={onOpenHelp}><HelpCircle size={17} /></button>
          <button type="button" className="hero-avatar" title="设置与工作区偏好" onClick={onOpenSettings}>CM</button>
        </div>
      </div>

      <div className="header-hero-sub">
        <nav className="view-tabs" aria-label="视图切换">
          <button className={view === 'dashboard' ? 'active' : ''} onClick={() => setView('dashboard')} data-view-tab="dashboard">
            <LayoutDashboard size={15} /><span>工作总览</span><kbd>0</kbd>
          </button>
          <button className={view === 'list' ? 'active' : ''} onClick={() => setView('list')} data-view-tab="list">
            <ListTodo size={15} /><span>清单</span><kbd>1</kbd>
          </button>
          <button className={view === 'board' ? 'active' : ''} onClick={() => setView('board')} data-view-tab="board">
            <Columns3 size={15} /><span>看板</span><kbd>2</kbd>
          </button>
          <button className={view === 'canvas' ? 'active' : ''} onClick={() => setView('canvas')} data-view-tab="canvas">
            <Network size={15} /><span>画布</span><kbd>3</kbd>
          </button>
        </nav>

        <div className="header-actions">
          {pomodoro.taskId && (
            <div className={`pomodoro-pill ${pomodoro.running ? 'running' : ''}`} title={`专注任务：${pomodoro.taskTitle}`}>
              <Timer size={15} />
              <span className="pomodoro-time">{mm}:{ss}</span>
              <button className="icon-btn tiny" onClick={togglePomodoro} title={pomodoro.running ? '暂停' : '继续'}>{pomodoro.running ? <Pause size={13} /> : <Play size={13} />}</button>
              <button className="icon-btn tiny" onClick={resetPomodoro} title="结束并关闭番茄钟"><X size={13} /></button>
            </div>
          )}

          <button className="capture-button" onClick={onOpenQuick} title="应用内快速捕获（Ctrl+Shift+Space）；全局悬浮捕获请按 Alt+Space">
            <Zap size={14} /><span>快速捕获</span><kbd>Ctrl⇧Space</kbd>
          </button>
          <button className="btn btn-primary btn-new-task" onClick={() => onCreateTask()}><span className="plus-sign">+</span>新建卡片</button>
          <div className="header-more-wrap">
            <button className="icon-btn header-more-btn" onClick={() => setMenuOpen((v) => !v)} title="导入导出与更多功能"><MoreHorizontal size={19} /></button>
            {menuOpen && (
              <>
                <div className="menu-backdrop" onClick={() => setMenuOpen(false)} />
                <div className="card-menu header-more-menu" onClick={() => setMenuOpen(false)}>
                  <div className="menu-head"><span>数据与文件</span><CheckCircle2 size={14} /></div>
                  <button className="menu-item" onClick={() => void exportAllMarkdown()}><Download size={15} />导出全部任务 Markdown</button>
                  <button className="menu-item" onClick={() => void importMarkdown()}><Upload size={15} />导入 Markdown 清单</button>
                  <div className="menu-divider" />
                  <button className="menu-item" onClick={() => void openInExplorer(root)}><FolderOpen size={15} />打开工作区文件夹</button>
                  <button className="menu-item" onClick={onOpenSettings}><Settings2 size={15} />偏好设置与备份</button>
                </div>
              </>
            )}
          </div>
        </div>
      </div>
    </header>
  );
}
