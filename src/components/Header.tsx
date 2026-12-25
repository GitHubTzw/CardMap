import { useState } from 'react';
import {
  CheckCircle2, Columns3, Download, FolderOpen, ListTodo, MoreHorizontal, Network,
  Pause, Play, RotateCcw, Search, Settings2, Sparkles, Timer, Upload, X, Zap,
} from 'lucide-react';
import { useStore, scopeLabel } from '../store/useStore';
import { openInExplorer } from '../lib/backend';
import type { TaskDefaults } from './Modals';

interface Props {
  onOpenQuick: () => void;
  onOpenSearch: () => void;
  onCreateTask: (defaults?: TaskDefaults) => void;
  onOpenSettings: () => void;
}

export default function Header({ onOpenQuick, onOpenSearch, onCreateTask, onOpenSettings }: Props) {
  const view = useStore((s) => s.view);
  const setView = useStore((s) => s.setView);
  const scope = useStore((s) => s.scope);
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

  return (
    <header className="top-header">
      <div className="header-context">
        <span className="header-context-icon"><Sparkles size={16} /></span>
        <div className="header-context-text">
          <div className="header-context-title">{view === 'canvas' ? activeCanvasName : scopeLabel(scope)}</div>
          <div className="header-context-sub" title={root}>{root.replace(/\\/g, '/').split('/').slice(-2).join('/') || '本地工作区'}</div>
        </div>
      </div>

      <nav className="view-tabs" aria-label="视图切换">
        <button className={view === 'list' ? 'active' : ''} onClick={() => setView('list')}>
          <ListTodo size={16} /><span>清单</span><kbd>1</kbd>
        </button>
        <button className={view === 'board' ? 'active' : ''} onClick={() => setView('board')}>
          <Columns3 size={16} /><span>看板</span><kbd>2</kbd>
        </button>
        <button className={view === 'canvas' ? 'active' : ''} onClick={() => setView('canvas')}>
          <Network size={16} /><span>画布</span><kbd>3</kbd>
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
          <Zap size={15} /><span>捕获</span><kbd>Ctrl⇧Space</kbd>
        </button>
        <button className="search-trigger" onClick={onOpenSearch} title="全局搜索（Ctrl+K）">
          <Search size={15} /><span className="search-trigger-text">搜索</span><kbd>Ctrl K</kbd>
        </button>
        <button className="btn btn-primary btn-new-task" onClick={() => onCreateTask()}><PlusIcon />新建卡片</button>
        <button className="icon-btn header-settings-btn" onClick={onOpenSettings} title="设置"><Settings2 size={18} /></button>
        <div className="header-more-wrap">
          <button className="icon-btn" onClick={() => setMenuOpen((v) => !v)} title="更多功能"><MoreHorizontal size={19} /></button>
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
    </header>
  );
}

function PlusIcon() { return <span style={{ fontSize: 19, lineHeight: 1, fontWeight: 400 }}>+</span>; }
