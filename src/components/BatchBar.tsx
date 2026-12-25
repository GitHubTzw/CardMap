import { useEffect, useMemo, useState } from 'react';
import { CheckCircle2, CircleDashed, Code2, FolderKanban, ListChecks, Plus, Trash2, X } from 'lucide-react';
import { useStore } from '../store/useStore';
import { colorForProject, sanitizeProjectName } from '../lib/markdown';
import { CODE_STAGE_META, CODE_STAGE_ORDER } from '../types';
import type { CodeStage } from '../types';
import { CodeStageIcon } from './CodeStageBadge';

const CS_SUB: Record<CodeStage, string> = {
  local: '本地编码', selftest: '联调 / CR', testing: '测试环境', rework: '修 Bug 中', staging: '预发布环境', ready: '待上线', released: '正式环境',
};

export default function BatchBar() {
  const selectMode = useStore((s) => s.selectMode);
  const selectedIds = useStore((s) => s.selectedIds);
  const view = useStore((s) => s.view);
  const tasks = useStore((s) => s.tasks);
  const customProjects = useStore((s) => s.settings.customProjects);
  const setSelectMode = useStore((s) => s.setSelectMode);
  const setSelectedIds = useStore((s) => s.setSelectedIds);
  const batchDeleteTasks = useStore((s) => s.batchDeleteTasks);
  const batchUpdateTasks = useStore((s) => s.batchUpdateTasks);
  const pushToast = useStore((s) => s.pushToast);

  const [confirmDel, setConfirmDel] = useState(false);
  const [projOpen, setProjOpen] = useState(false);
  const [csOpen, setCsOpen] = useState(false);
  const [projInput, setProjInput] = useState('');
  const [busy, setBusy] = useState(false);

  const openCount = selectedIds.length;

  useEffect(() => {
    setConfirmDel(false);
    if (openCount === 0) { setProjOpen(false); setCsOpen(false); }
  }, [openCount]);

  useEffect(() => {
    if (!selectMode && openCount === 0) return;
    function onKey(e: KeyboardEvent) {
      const target = e.target as HTMLElement | null;
      if (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return;
      if (document.querySelector('.modal-backdrop')) return;
      if (e.key === 'Escape') {
        if (confirmDel || projOpen || csOpen) { setConfirmDel(false); setProjOpen(false); setCsOpen(false); }
        else setSelectMode(false);
      } else if (e.key === 'Delete' && selectedIds.length > 0) {
        e.preventDefault();
        setConfirmDel(true);
      } else if (e.key === 'Enter' && confirmDel && selectedIds.length > 0) {
        e.preventDefault();
        void doDelete();
      }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectMode, openCount, confirmDel, projOpen, csOpen, selectedIds.join(',')]);

  const projects = useMemo(() => {
    const set = new Set<string>(customProjects || []);
    tasks.forEach((t) => { if (t.project) set.add(t.project); });
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'zh'));
  }, [tasks, customProjects]);

  if (view === 'canvas' || (!selectMode && openCount === 0)) return null;

  function selectAllVisible() {
    const nodes = Array.from(document.querySelectorAll<HTMLElement>('.task-card[data-task-id]'));
    const ids = Array.from(new Set(nodes.map((n) => n.dataset.taskId || '').filter(Boolean)));
    if (!selectMode) setSelectMode(true);
    setSelectedIds(ids);
  }

  async function doDelete() {
    if (!selectedIds.length || busy) return;
    setBusy(true);
    const n = selectedIds.length;
    const deleted = await batchDeleteTasks(selectedIds);
    setBusy(false);
    if (deleted > 0) {
      setConfirmDel(false);
    } else {
      pushToast(`未删除任何卡片（可能已被外部修改），本次请求 ${n} 条`, 'info');
    }
  }

  async function applyProject(raw: string) {
    const p = sanitizeProjectName(raw);
    if (!p) { pushToast('请输入有效的项目名', 'error'); return; }
    const n = selectedIds.length;
    setBusy(true);
    const ok = await batchUpdateTasks(selectedIds, { project: p });
    setBusy(false);
    if (ok) {
      setProjOpen(false);
      setProjInput('');
      pushToast(`已把 ${n} 张卡片归入「${p}」`, 'success', { actionLabel: '撤销', onAction: () => void useStore.getState().undo() });
    }
  }

  async function markDone() {
    const n = selectedIds.length;
    if (!n) return;
    const ok = await batchUpdateTasks(selectedIds, { status: 'done' });
    if (ok) pushToast(`已把 ${n} 张卡片标记为完成`, 'success', { actionLabel: '撤销', onAction: () => void useStore.getState().undo() });
  }

  async function applyCodeStage(stage: CodeStage | null) {
    if (!selectedIds.length || busy) return;
    setBusy(true);
    const n = selectedIds.length;
    const ok = await batchUpdateTasks(selectedIds, { codeStage: stage });
    setBusy(false);
    if (ok) {
      setCsOpen(false);
      pushToast(stage ? `已把 ${n} 张卡片代码状态改为「${CODE_STAGE_META[stage].label}」` : `已清除 ${n} 张卡片的代码状态`, 'success', { actionLabel: '撤销', onAction: () => void useStore.getState().undo() });
    }
  }

  return (
    <div className="batch-bar" role="region" aria-label="批量操作栏">
      <div className="batch-bar-head">
        <span className="batch-mode-icon"><ListChecks size={16} /></span>
        <strong className="batch-count">已选 {openCount} 项</strong>
        <button className="batch-text-btn" onClick={selectAllVisible}>全选可见</button>
        {openCount > 0 && <button className="batch-text-btn muted" onClick={() => setSelectedIds([])}>清空</button>}
      </div>

      <div className="batch-divider" />

      <button className="batch-btn" disabled={!openCount || busy} onClick={() => void markDone()} title="批量标记为已完成">
        <CheckCircle2 size={15} />标为完成
      </button>

      <div className="batch-pop-anchor">
        <button className={`batch-btn ${projOpen ? 'active' : ''}`} disabled={!openCount || busy} onClick={() => { setProjOpen((v) => !v); setCsOpen(false); setConfirmDel(false); }} title="批量移动到项目分组">
          <FolderKanban size={15} />移到项目
        </button>
        {projOpen && (
          <>
            <div className="batch-pop-backdrop" onClick={() => setProjOpen(false)} />
            <div className="batch-pop">
              <div className="batch-pop-title">移到项目分组</div>
              {projects.length > 0 && (
                <div className="batch-proj-list">
                  {projects.map((p) => (
                    <button key={p} className="batch-proj-item" onClick={() => void applyProject(p)}>
                      <span className="proj-dot" style={{ background: colorForProject(p) }} />{p}
                    </button>
                  ))}
                </div>
              )}
              <form className="batch-proj-form" onSubmit={(e) => { e.preventDefault(); void applyProject(projInput); }}>
                <input autoFocus value={projInput} onChange={(e) => setProjInput(e.target.value)} placeholder="新项目名，回车生效" />
                <button type="submit" className="btn btn-primary btn-xs" disabled={!sanitizeProjectName(projInput)}><Plus size={12} />确定</button>
              </form>
            </div>
          </>
        )}
      </div>

      <div className="batch-pop-anchor">
        <button className={`batch-btn ${csOpen ? 'active' : ''}`} disabled={!openCount || busy} onClick={() => { setCsOpen((v) => !v); setProjOpen(false); setConfirmDel(false); }} title="批量修改代码目前状态">
          <Code2 size={15} />代码状态
        </button>
        {csOpen && (
          <>
            <div className="batch-pop-backdrop" onClick={() => setCsOpen(false)} />
            <div className="batch-pop batch-cs-pop">
              <div className="batch-pop-title">批量设置代码目前状态</div>
              <div className="batch-cs-list">
                {CODE_STAGE_ORDER.map((cs) => (
                  <button key={cs} type="button" className={`batch-cs-item cs-${cs}`} onClick={() => void applyCodeStage(cs)}>
                    <span className="batch-cs-ico" style={{ background: CODE_STAGE_META[cs].bg, color: CODE_STAGE_META[cs].color }}><CodeStageIcon stage={cs} size={14} /></span>
                    <span className="batch-cs-name">{CODE_STAGE_META[cs].label}</span>
                    <span className="batch-cs-full">{CS_SUB[cs]}</span>
                  </button>
                ))}
              </div>
              <button type="button" className="batch-cs-clear" onClick={() => void applyCodeStage(null)}><CircleDashed size={13} />清除代码状态</button>
            </div>
          </>
        )}
      </div>

      {confirmDel ? (
        <div className="batch-confirm-group">
          <button className="batch-btn batch-btn-danger-solid" disabled={busy} onClick={() => void doDelete()}>
            <Trash2 size={15} />{busy ? '删除中…' : `确认删除 ${openCount} 条？`}
          </button>
          <button className="batch-text-btn" onClick={() => setConfirmDel(false)}>取消</button>
        </div>
      ) : (
        <button className="batch-btn batch-btn-danger" disabled={!openCount || busy} onClick={() => { setConfirmDel(true); setProjOpen(false); setCsOpen(false); }} title="批量删除（Delete 键，删除后可 Ctrl+Z 撤销）">
          <Trash2 size={15} />删除
        </button>
      )}

      <div className="batch-divider" />
      <button className="batch-close-btn" onClick={() => setSelectMode(false)} title="退出多选（Esc）"><X size={17} /></button>
    </div>
  );
}
