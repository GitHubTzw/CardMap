import { useMemo, useState } from 'react';
import type React from 'react';
import {
  CheckSquare, FileText, FolderOpen, GitBranch, HardDrive, Inbox, Keyboard, Layers, LayoutDashboard, PanelLeftClose, PanelLeftOpen,
  Pencil, Pin, Plus, Settings, Sparkles, Star, Sun, Trash2, X,
} from 'lucide-react';
import { useStore } from '../store/useStore';
import { openInExplorer, openPinWindow } from '../lib/backend';
import { colorForProject, todayStr } from '../lib/markdown';

const DOT_COLORS = ['#6366f1', '#0ea5e9', '#14b8a6', '#f59e0b', '#ec4899', '#8b5cf6', '#10b981'];
function colorFor(name: string) {
  let h = 0;
  for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) % 997;
  return DOT_COLORS[h % DOT_COLORS.length];
}

interface Props {
  onOpenSettings: () => void;
  onNewCanvas: () => void;
  onOpenHelp: () => void;
}

export default function Sidebar({ onOpenSettings, onNewCanvas, onOpenHelp }: Props) {
  const mdFiles = useStore((s) => s.mdFiles);
  const canvasFiles = useStore((s) => s.canvasFiles);
  const tasks = useStore((s) => s.tasks);
  const scope = useStore((s) => s.scope);
  const setScope = useStore((s) => s.setScope);
  const activeCanvas = useStore((s) => s.activeCanvas);
  const currentView = useStore((s) => s.view);
  const setView = useStore((s) => s.setView);
  const setActiveCanvas = useStore((s) => s.setActiveCanvas);
  const collapsed = useStore((s) => s.settings.sidebarCollapsed);
  const updateSettings = useStore((s) => s.updateSettings);
  const createList = useStore((s) => s.createList);
  const moveTaskToList = useStore((s) => s.moveTaskToList);
  const addTaskToCanvas = useStore((s) => s.addTaskToCanvas);
  const deleteListFile = useStore((s) => s.deleteListFile);
  const openFolderAsWorkspace = useStore((s) => s.openFolderAsWorkspace);
  const customProjects = useStore((s) => s.settings.customProjects);
  const createProject = useStore((s) => s.createProject);
  const renameProject = useStore((s) => s.renameProject);
  const removeProjectGroup = useStore((s) => s.removeProjectGroup);
  const batchUpdateTasks = useStore((s) => s.batchUpdateTasks);

  const [addingList, setAddingList] = useState(false);
  const [addingProj, setAddingProj] = useState(false);
  const [projInput, setProjInput] = useState('');
  const [renamingProj, setRenamingProj] = useState<string | null>(null);
  const [renameText, setRenameText] = useState('');
  const [confirmProj, setConfirmProj] = useState<string | null>(null);
  const [dropProj, setDropProj] = useState<string | null>(null);

  const projectRows = useMemo(() => {
    const map = new Map<string, number>();
    for (const t of tasks) if (t.project) map.set(t.project, (map.get(t.project) || 0) + 1);
    for (const p of customProjects || []) if (!map.has(p)) map.set(p, 0);
    return Array.from(map.entries()).map(([name, count]) => ({ name, count })).sort((a, b) => a.name.localeCompare(b.name, 'zh'));
  }, [tasks, customProjects]);
  const [listName, setListName] = useState('');
  const [railTip, setRailTip] = useState<{ text: string; top: number } | null>(null);
  const tipProps = (text: string) => ({
    'aria-label': text,
    onMouseEnter: (e: React.MouseEvent<HTMLElement>) => {
      const r = e.currentTarget.getBoundingClientRect();
      setRailTip({ text, top: r.top + r.height / 2 });
    },
    onMouseLeave: () => setRailTip(null),
    onClick: () => setRailTip(null),
  });
  const [dropPath, setDropPath] = useState<string | null>(null);
  const [dropCanvas, setDropCanvas] = useState<string | null>(null);
  const [confirmList, setConfirmList] = useState<string | null>(null);

  const counts = useMemo(() => {
    const today = todayStr();
    const map: Record<string, number> = {};
    let todayCount = 0;
    let inbox = 0;
    let starred = 0;
    for (const t of tasks) {
      if (t.status !== 'done') map[t.file] = (map[t.file] || 0) + 1;
      if (t.status !== 'done' && t.due && t.due <= today) todayCount++;
      if (t.status !== 'done' && t.file === 'inbox.md') inbox++;
      if (t.status !== 'done' && t.starred) starred++;
    }
    return { map, todayCount, inbox, starred, all: tasks.filter((t) => t.status !== 'done').length };
  }, [tasks]);

  const rootShort = useStore((s) => s.root).split(/[\\/]/).filter(Boolean).pop() || 'CardMap 工作区';

  async function chooseWorkspace() {
    const { pickFolder } = await import('../lib/backend');
    const path = await pickFolder();
    if (path) await openFolderAsWorkspace(path);
  }

  if (collapsed) {
    const otherLists = mdFiles.filter((f) => f.path !== 'inbox.md').slice(0, 4);
    return (
      <aside className="sidebar is-collapsed" data-sidebar-rail="true">
        <div className="rail-top">
          <button className="brand-mini" {...tipProps('点击 Logo 展开完整侧栏')} onClick={() => { setRailTip(null); void updateSettings({ sidebarCollapsed: false }); }}>
            <span className="brand-logo"><Sparkles size={19} /></span>
          </button>
          <button className="rail-btn rail-expand-btn" {...tipProps('展开侧栏')} onClick={() => { setRailTip(null); void updateSettings({ sidebarCollapsed: false }); }} data-rail-action="expand">
            <PanelLeftOpen size={18} />
          </button>
        </div>

        <div className="rail-scroll">
          <div className="rail-group">
            <button className={`rail-btn ${currentView === 'dashboard' ? 'active' : ''}`} {...tipProps('工作总览')} data-rail="dashboard" onClick={() => setView('dashboard')}>
              <LayoutDashboard size={19} />
            </button>

            <button className={`rail-btn ${scope.type === 'all' && currentView !== 'canvas' && currentView !== 'dashboard' ? 'active' : ''}`} {...tipProps('全部任务')} data-rail="all" onClick={() => setScope({ type: 'all' })}>
              <Layers size={19} />{counts.all > 0 && <span className="rail-count">{counts.all > 99 ? '99+' : counts.all}</span>}
            </button>
            <button className={`rail-btn ${scope.type === 'today' && currentView !== 'canvas' ? 'active' : ''}`} {...tipProps('今天到期')} data-rail="today" onClick={() => setScope({ type: 'today' })}>
              <Sun size={19} className="icon-sun" />{counts.todayCount > 0 && <span className="rail-count warm">{counts.todayCount}</span>}
            </button>
            <button className={`rail-btn ${scope.type === 'starred' && currentView !== 'canvas' ? 'active' : ''}`} {...tipProps('星标待办')} data-rail="starred" onClick={() => setScope({ type: 'starred' })}>
              <Star size={19} className="icon-star" fill={scope.type === 'starred' ? 'currentColor' : 'none'} />{counts.starred > 0 && <span className="rail-count star-count">{counts.starred}</span>}
            </button>
            <button className={`rail-btn ${scope.type === 'inbox' && currentView !== 'canvas' ? 'active' : ''}`} {...tipProps('收件箱')} data-rail="inbox" onClick={() => setScope({ type: 'inbox' })}>
              <Inbox size={19} className="icon-inbox" />{counts.inbox > 0 && <span className="rail-count">{counts.inbox}</span>}
            </button>
          </div>

          {projectRows.length > 0 && (
            <>
              <div className="rail-divider" />
              <div className="rail-group">

                {projectRows.slice(0, 6).map((p) => {
                  const pc = colorForProject(p.name);
                  const active = scope.type === 'project' && scope.name === p.name && currentView !== 'dashboard' && currentView !== 'canvas';
                  return (
                    <button
                      key={p.name}
                      className={`rail-btn rail-tile-btn ${active ? 'active' : ''}`}
                      {...tipProps(`项目分组：${p.name}（${p.count}）`)}
                      data-rail-project={p.name}
                      onClick={() => setScope({ type: 'project', name: p.name })}
                    >
                      <span className="rail-letter-tile" style={{ background: `${pc}1f`, color: pc }}>{p.name.slice(0, 1).toUpperCase()}</span>
                    </button>
                  );
                })}
              </div>
            </>
          )}

          {otherLists.length > 0 && (
            <>
              <div className="rail-divider" />
              <div className="rail-group">

                {otherLists.map((f) => {
                  const active = scope.type === 'list' && scope.path === f.path && currentView !== 'dashboard' && currentView !== 'canvas';
                  const label = f.name.replace(/\.md$/i, '');
                  return (
                    <button key={f.path} className={`rail-btn rail-tile-btn ${active ? 'active' : ''}`} {...tipProps(`清单：${label}`)} data-rail-list={f.path} onClick={() => setScope({ type: 'list', path: f.path })}>
                      <FileText size={18} style={{ color: colorFor(f.path) }} />
                      <span className="rail-list-dot" style={{ background: colorFor(f.path) }} />
                    </button>
                  );
                })}
              </div>
            </>
          )}

          <div className="rail-divider" />
          <div className="rail-group">

            <button
              className={`rail-btn ${currentView === 'canvas' ? 'active' : ''}`}
              {...tipProps(canvasFiles.length ? `思维画布：${canvasFiles[0].name.replace(/\.canvas$/i, '')}` : '新建思维画布')}
              data-rail="canvas"
              onClick={() => { if (canvasFiles.length) setActiveCanvas(canvasFiles[0].path); else onNewCanvas(); }}
            >
              <GitBranch size={19} />
            </button>
          </div>
        </div>

        <div className="rail-bottom">
          <button className="rail-btn" {...tipProps('快捷键')} onClick={() => { setRailTip(null); onOpenHelp(); }}><Keyboard size={18} /></button>
          <button className="rail-btn" {...tipProps('设置')} onClick={() => { setRailTip(null); onOpenSettings(); }}><Settings size={18} /></button>
        </div>
        {railTip && <div className="rail-floating-tip" style={{ top: railTip.top }}>{railTip.text}</div>}
      </aside>
    );
  }

  return (
    <aside className="sidebar">
      <div className="brand-row">
        <div className="brand-logo"><Sparkles size={20} strokeWidth={2.4} /></div>
        <div className="brand-text">
          <div className="brand-name">CardMap</div>
          <div className="brand-sub">本地效能工作台</div>
        </div>
        <button className="icon-btn sidebar-collapse" onClick={() => updateSettings({ sidebarCollapsed: true })} title="收起侧栏">
          <PanelLeftClose size={17} />
        </button>
      </div>

      <div className="workspace-card">
        <div className="workspace-icon"><HardDrive size={16} /></div>
        <div className="workspace-info">
          <div className="workspace-name" title={useStore.getState().root}>{rootShort}</div>
          <div className="workspace-local"><span className="local-dot" />本地文件 · 实时保存</div>
        </div>
        <button className="icon-btn tiny" onClick={() => void chooseWorkspace()} title="切换或新建工作区文件夹"><FolderOpen size={15} /></button>
      </div>

      <div className="sidebar-scroll">
        <div className="nav-section dash-nav-section">
          <div className="nav-label">工作台</div>
          <button className={`nav-item ${currentView === 'dashboard' ? 'active' : ''}`} data-nav-scope="dashboard" onClick={() => setView('dashboard')}>
            <LayoutDashboard size={17} /><span>工作总览</span>
          </button>
        </div>

        <div className="nav-section">
          <div className="nav-label">空间视图</div>
          <button className={`nav-item ${scope.type === 'all' && currentView !== 'dashboard' && currentView !== 'canvas' ? 'active' : ''}`} onClick={() => setScope({ type: 'all' })}>
            <Layers size={17} /><span>全部任务</span><span className="nav-count">{counts.all}</span>
          </button>
          <button className={`nav-item ${scope.type === 'today' && currentView !== 'dashboard' && currentView !== 'canvas' ? 'active' : ''}`} onClick={() => setScope({ type: 'today' })}>
            <Sun size={17} className="icon-sun" /><span>今天到期</span>{counts.todayCount > 0 && <span className="nav-count warm">{counts.todayCount}</span>}
          </button>
          <button className={`nav-item ${scope.type === 'starred' && currentView !== 'dashboard' && currentView !== 'canvas' ? 'active' : ''}`} onClick={() => setScope({ type: 'starred' })} data-nav-scope="starred">
            <Star size={17} className="icon-star" /><span>星标</span>{counts.starred > 0 && <span className="nav-count star-count">{counts.starred}</span>}
          </button>
          <button className={`nav-item ${scope.type === 'inbox' && currentView !== 'dashboard' && currentView !== 'canvas' ? 'active' : ''}`} onClick={() => setScope({ type: 'inbox' })}>
            <Inbox size={17} className="icon-inbox" /><span>收件箱</span>{counts.inbox > 0 && <span className="nav-count">{counts.inbox}</span>}
          </button>
        </div>

        <div className="nav-section project-nav-section">
          <div className="nav-label row-between">
            <span>项目分组</span>
            <button className="icon-btn tiny" onClick={() => setAddingProj(true)} title="新建项目分组（按 +项目名 归类）"><Plus size={15} /></button>
          </div>

          {addingProj && (
            <form className="inline-create" onSubmit={(e) => {
              e.preventDefault();
              if (!projInput.trim()) return;
              createProject(projInput);
              setProjInput('');
              setAddingProj(false);
            }}>
              <input autoFocus value={projInput} onChange={(e) => setProjInput(e.target.value)} placeholder="项目名如 ReaderAPI，回车创建" onKeyDown={(e) => { if (e.key === 'Escape') { setAddingProj(false); setProjInput(''); } }} />
              <button type="submit" className="mini-confirm" title="创建"><Plus size={14} /></button>
              <button type="button" className="icon-btn tiny" onClick={() => setAddingProj(false)}><X size={13} /></button>
            </form>
          )}

          {projectRows.map((p) => {
            const active = scope.type === 'project' && scope.name === p.name && currentView !== 'dashboard' && currentView !== 'canvas';
            const renaming = renamingProj === p.name;
            return (
              <div
                key={p.name}
                data-project-name={p.name}
                className={`list-nav-row project-nav-row ${active ? 'active' : ''} ${dropProj === p.name ? 'drop-target' : ''}`}
                onDragOver={(e) => { e.preventDefault(); setDropProj(p.name); }}
                onDragLeave={() => setDropProj((prev) => (prev === p.name ? null : prev))}
                onDrop={(e) => {
                  e.preventDefault(); setDropProj(null);
                  const id = e.dataTransfer.getData('application/x-cardmap-task') || e.dataTransfer.getData('text/plain');
                  if (id) void batchUpdateTasks([id], { project: p.name });
                }}
              >
                {renaming ? (
                  <form className="inline-create project-rename-form" onSubmit={(e) => { e.preventDefault(); void renameProject(p.name, renameText); setRenamingProj(null); }}>
                    <input autoFocus value={renameText} onChange={(e) => setRenameText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Escape') setRenamingProj(null); }} />
                    <button type="submit" className="mini-confirm" title="确认重命名"><CheckSquare size={12} /></button>
                    <button type="button" className="icon-btn tiny" onClick={() => setRenamingProj(null)}><X size={13} /></button>
                  </form>
                ) : (
                  <>
                    <button className="list-nav-main" onClick={() => setScope({ type: 'project', name: p.name })} title={`项目分组：${p.name}\n把卡片拖到这里即可归入该项目`}>
                      <span className="file-dot" style={{ background: colorForProject(p.name) }} />
                      <span className="list-nav-name">{p.name}</span>
                      <span className="nav-count">{p.count}</span>
                    </button>
                    <div className="list-row-actions">
                      <button className="icon-btn tiny" onClick={() => { setRenamingProj(p.name); setRenameText(p.name); }} title="重命名项目分组"><Pencil size={12} /></button>
                      <button className="icon-btn tiny danger-hover" onClick={() => setConfirmProj(confirmProj === p.name ? null : p.name)} title="取消项目分组（卡片保留）"><Trash2 size={13} /></button>
                    </div>
                    {confirmProj === p.name && (
                      <div className="mini-confirm-pop" onClick={(e) => e.stopPropagation()}>
                        <div>取消「{p.name}」分组？<br />卡片全部保留，只去掉项目标记</div>
                        <div className="row-actions">
                          <button className="btn btn-ghost btn-xs" onClick={() => setConfirmProj(null)}>取消</button>
                          <button className="btn btn-danger btn-xs" onClick={() => { setConfirmProj(null); void removeProjectGroup(p.name); }}>确认</button>
                        </div>
                      </div>
                    )}
                  </>
                )}
              </div>
            );
          })}
          {projectRows.length === 0 && !addingProj && (
            <button className="proj-empty-hint" onClick={() => setAddingProj(true)}>+ 新建项目分组，把不同业务的卡片分开管</button>
          )}
        </div>

        <div className="nav-section">
          <div className="nav-label row-between">
            <span>清单文件</span>
            <button className="icon-btn tiny" onClick={() => setAddingList(true)} title="新建清单（创建 .md 文件）"><Plus size={15} /></button>
          </div>

          {addingList && (
            <form className="inline-create" onSubmit={(e) => {
              e.preventDefault();
              void createList(listName).then((p) => { if (p) { setListName(''); setAddingList(false); } });
            }}>
              <input autoFocus value={listName} onChange={(e) => setListName(e.target.value)} placeholder="清单名称，回车创建" onKeyDown={(e) => { if (e.key === 'Escape') { setAddingList(false); setListName(''); } }} />
              <button type="submit" className="mini-confirm" title="创建"><Plus size={14} /></button>
              <button type="button" className="icon-btn tiny" onClick={() => setAddingList(false)}><X size={13} /></button>
            </form>
          )}

          {mdFiles.map((f, idx) => {
            const active = scope.type === 'list' && scope.path === f.path && currentView !== 'dashboard' && currentView !== 'canvas';
            const dot = colorFor(f.path);
            return (
              <div
                key={f.path}
                className={`list-nav-row ${active ? 'active' : ''} ${dropPath === f.path ? 'drop-target' : ''}`}
                onDragOver={(e) => { if (e.dataTransfer.types.includes('application/x-cardmap-task') || e.dataTransfer.types.includes('text/plain')) { e.preventDefault(); setDropPath(f.path); } }}
                onDragLeave={() => setDropPath((p) => (p === f.path ? null : p))}
                onDrop={(e) => {
                  e.preventDefault(); setDropPath(null);
                  const id = e.dataTransfer.getData('application/x-cardmap-task') || e.dataTransfer.getData('text/plain');
                  if (id) void moveTaskToList(id, f.path);
                }}
              >
                <button className="list-nav-main" onClick={() => setScope({ type: 'list', path: f.path })} title={`${f.path}\n拖拽卡片到这里可归类`}>
                  <span className="file-dot" style={{ background: dot }} />
                  <span className="list-nav-name">{f.name.replace(/\.md$/i, '')}</span>
                  {f.path !== 'inbox.md' && !f.path.startsWith('lists/') && <span className="vault-subdir">库</span>}
                  <span className="nav-count">{counts.map[f.path] || 0}</span>
                </button>
                <div className="list-row-actions">
                  <button className="icon-btn tiny" onClick={() => void openPinWindow(f.path)} title="钉成桌面置顶小窗"><Pin size={13} /></button>
                  <button className="icon-btn tiny danger-hover" onClick={() => setConfirmList(confirmList === f.path ? null : f.path)} title="移除清单文件"><Trash2 size={13} /></button>
                </div>
                {confirmList === f.path && (
                  <div className="mini-confirm-pop" onClick={(e) => e.stopPropagation()}>
                    <div>将此 .md 移入回收目录？</div>
                    <div className="row-actions">
                      <button className="btn btn-ghost btn-xs" onClick={() => setConfirmList(null)}>取消</button>
                      <button className="btn btn-danger btn-xs" onClick={() => { setConfirmList(null); void deleteListFile(f.path); }}>确认</button>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>

        <div className="nav-section canvas-section">
          <div className="nav-label row-between">
            <span>思维画布</span>
            <button className="icon-btn tiny" onClick={onNewCanvas} title="新建画布（支持模板）"><Plus size={15} /></button>
          </div>
          {canvasFiles.map((c) => {
            const active = activeCanvas === c.path && currentView === 'canvas';
            return (
              <div
                key={c.path}
                className={`canvas-nav-row ${active ? 'active' : ''} ${dropCanvas === c.path ? 'drop-target' : ''}`}
                onDragOver={(e) => { e.preventDefault(); setDropCanvas(c.path); }}
                onDragLeave={() => setDropCanvas((p) => (p === c.path ? null : p))}
                onDrop={(e) => {
                  e.preventDefault(); setDropCanvas(null);
                  const id = e.dataTransfer.getData('application/x-cardmap-task') || e.dataTransfer.getData('text/plain');
                  if (id) void addTaskToCanvas(c.path, id);
                }}
              >
                <button className="list-nav-main" onClick={() => setActiveCanvas(c.path)} title={`${c.name}\n可把左侧或看板任务拖到这里加入画布`}>
                  <GitBranch size={15} className="canvas-icon" />
                  <span className="list-nav-name">{c.name.replace(/\.canvas$/i, '')}</span>
                </button>
                {active && <span className="active-pill-dot" />}
              </div>
            );
          })}
          {canvasFiles.length === 0 && <button className="empty-canvas-link" onClick={onNewCanvas}><Sparkles size={14} />用模板创建第一块画布</button>}
        </div>
      </div>

      <div className="sidebar-footer">
        <div className="storage-card">
          <div className="storage-icon"><CheckSquare size={15} /></div>
          <div>
            <div className="storage-title">{tasks.length} 张卡片 · 全部可离线</div>
            <div className="storage-sub">纯 Markdown + JSON Canvas</div>
          </div>
        </div>
        <div className="footer-links">
          <button onClick={onOpenHelp}><Keyboard size={14} />快捷键</button>
          <button onClick={onOpenSettings}>设置</button>
          <button onClick={() => void openInExplorer(useStore.getState().root)} title="在资源管理器中打开工作区">文件夹</button>
        </div>
      </div>
      {dropPath && <div className="sr-only">松开移动到 {dropPath}</div>}
    </aside>
  );
}



