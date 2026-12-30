import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUpDown, Check, ChevronDown, ChevronUp, GripHorizontal, Maximize2, Minimize2,
  Plus, Sparkles, Star, StickyNote, Sun, X, Zap,
} from 'lucide-react';
import { useStore } from '../store/useStore';
import { formatHumanDate, parseQuickCapture, plainNotePreview, todayStr } from '../lib/markdown';
import { isTauriEnv } from '../lib/backend';
import { readSavedPins, upsertPinState } from '../lib/pinState';
import { CODE_STAGE_META } from '../types';
import BlockedReasonModal from './BlockedReasonModal';
import PinDetailView from './PinDetailView';

const PIN_PAPERS = [
  { key: 'yellow', name: '奶油黄', rgb: '255, 246, 199', dot: '#f7df72' },
  { key: 'pink', name: '蜜桃粉', rgb: '255, 226, 232', dot: '#f7a6b8' },
  { key: 'mint', name: '薄荷绿', rgb: '218, 247, 233', dot: '#83d8b3' },
  { key: 'blue', name: '天空蓝', rgb: '222, 238, 255', dot: '#8bbcf7' },
  { key: 'lavender', name: '薰衣紫', rgb: '235, 229, 255', dot: '#b9a7f7' },
] as const;

async function currentWindow() {
  if (!isTauriEnv) return null;
  const mod = await import('@tauri-apps/api/window');
  return mod.getCurrentWindow();
}

export function PinWindowApp() {
  const params = new URLSearchParams(location.search);
  const initialPin = params.get('pin') || 'all';
  const mdFiles = useStore((s) => s.mdFiles);
  const tasks = useStore((s) => s.tasks);
  const ready = useStore((s) => s.ready);
  const toggleTaskDone = useStore((s) => s.toggleTaskDone);
  const setTaskStatus = useStore((s) => s.setTaskStatus);
  const createTask = useStore((s) => s.createTask);

  const [selected, setSelected] = useState(initialPin === 'inbox' ? 'inbox.md' : initialPin);
  const alpha = 1; // 经典扁平纸面：100% 实色纸面，不透出背后文字
  const [paperIdx, setPaperIdx] = useState(0);
  const [alwaysTop, setAlwaysTop] = useState(true);
  const [slimManual, setSlimManual] = useState(false);
  const [autoSlim, setAutoSlim] = useState(false);
  const [autoHide, setAutoHide] = useState(false);
  const [quickText, setQuickText] = useState('');
  const [menuTask, setMenuTask] = useState<string | null>(null);
  const [detailId, setDetailId] = useState<string | null>(null);
  const leaveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastFullSizeRef = useRef<{ w: number; h: number }>({ w: 368, h: 520 });
  const root = useStore((s) => s.root);
  const rootRef = useRef(root);
  rootRef.current = root;
  const isSlim = slimManual || autoSlim;
  const isSlimRef = useRef(isSlim);
  isSlimRef.current = isSlim;
  const prevSlimRef = useRef(false);
  const [hydrated, setHydrated] = useState(false);

  // 1) 首次拿到工作区后，恢复这张便签上次保存的下拉清单、纸色、置顶、收缩状态与窗口位置/尺寸
  useEffect(() => {
    if (hydrated || !ready || !root) return;
    const rec = readSavedPins(root).find((p) => p.pinKey === initialPin);
    if (rec) {
      if (rec.selected) setSelected(rec.selected);
      if (typeof rec.paperIdx === 'number' && rec.paperIdx >= 0 && rec.paperIdx < PIN_PAPERS.length) setPaperIdx(rec.paperIdx);
      if (typeof rec.alwaysTop === 'boolean') setAlwaysTop(rec.alwaysTop);
      if (typeof rec.autoHide === 'boolean') setAutoHide(rec.autoHide);
      if (typeof rec.slim === 'boolean') setSlimManual(rec.slim);
      if (rec.w && rec.h) lastFullSizeRef.current = { w: Math.max(320, rec.w), h: Math.max(300, rec.h) };
      void (async () => {
        const win = await currentWindow();
        if (!win) return;
        const mod = await import('@tauri-apps/api/window');
        if (rec.w && rec.h && !rec.slim) {
          try { await win.setSize(new mod.LogicalSize(Math.max(320, rec.w), Math.max(300, rec.h))); } catch { /* 忽略尺寸恢复异常 */ }
        }
        if (typeof rec.x === 'number' && typeof rec.y === 'number' && rec.x > -4000 && rec.x < 20000) {
          try { await win.setPosition(new mod.LogicalPosition(rec.x, rec.y)); } catch { /* 忽略位置恢复异常 */ }
        }
        try { await win.setAlwaysOnTop(rec.alwaysTop !== false); } catch { /* 忽略置顶同步异常 */ }
      })();
      upsertPinState(root, initialPin, { open: true });
    } else {
      upsertPinState(root, initialPin, { selected, paperIdx: 0, alwaysTop: true, autoHide: false, slim: false, open: true });
    }
    setHydrated(true);
  }, [hydrated, ready, root, selected]);

  // 2) 记忆便签状态变化（便于重启/开机自启恢复）
  useEffect(() => {
    if (!hydrated || !root) return;
    upsertPinState(root, initialPin, { paperIdx, alwaysTop, autoHide, selected, slim: slimManual });
  }, [hydrated, root, paperIdx, alwaysTop, autoHide, selected, slimManual, initialPin]);

  // 3) 原生置顶状态始终与开关一致（默认置顶常驻桌面）
  useEffect(() => {
    if (!hydrated) return;
    void currentWindow().then((w) => w?.setAlwaysOnTop(alwaysTop));
  }, [hydrated, alwaysTop]);

  // 4) 轻量轮询同步真实窗口位置/大小（拖动、缩放、系统贴靠都可靠落盘）；点关闭记为 open:false（保留记忆但下次开机不自动弹出）
  useEffect(() => {
    if (!isTauriEnv) return;
    let disposed = false;
    let lastGeo = '';
    let unlistenClose: (() => void) | null = null;
    const poll = async () => {
      const r = rootRef.current;
      if (!r || disposed) return;
      const win = await currentWindow();
      if (!win || disposed) return;
      try {
        const pos = await win.outerPosition();
        const sf = await win.scaleFactor();
        const x = Math.round(pos.x / sf);
        const y = Math.round(pos.y / sf);
        let patch: { x: number; y: number; w?: number; h?: number } = { x, y };
        if (!isSlimRef.current) {
          const sz = await win.innerSize();
          const w = Math.round(sz.width / sf);
          const h = Math.round(sz.height / sf);
          patch = { x, y, w, h };
          lastFullSizeRef.current = { w, h };
        }
        const sig = JSON.stringify(patch);
        if (sig !== lastGeo) {
          lastGeo = sig;
          upsertPinState(r, initialPin, patch);
        }
      } catch { /* 窗口销毁瞬间忽略 */ }
    };
    void (async () => {
      const win = await currentWindow();
      if (!win || disposed) return;
      unlistenClose = await win.onCloseRequested(() => {
        const r = rootRef.current;
        if (r) upsertPinState(r, initialPin, { open: false });
      });
      if (disposed && unlistenClose) unlistenClose();
    })();
    const iv = setInterval(() => { void poll(); }, 1200);
    return () => {
      disposed = true;
      clearInterval(iv);
      unlistenClose?.();
    };
  }, [initialPin]);

  useEffect(() => { void useStore.getState().initialize(); }, []);
  useEffect(() => { if (!isTauriEnv && !hydrated) setHydrated(true); }, [hydrated]);
  // 在原生 Tauri 窗口中把窗口透明度交给系统亚克力合成器，确保背后文字被真模糊而不漏字
  useEffect(() => {
    if (!isTauriEnv) return;
    void (async () => {
      try {
        const win = await currentWindow();
        if (!win) return;
        const { invoke } = await import('@tauri-apps/api/core');
        await invoke('set_pin_window_alpha', { label: win.label, alpha });
      } catch { /* 回退 CSS 半透明 */ }
    })();
  }, [alpha]);
  useEffect(() => {
    if (selected !== 'all' && selected !== 'today' && selected !== 'starred' && mdFiles.length && !mdFiles.some((f) => f.path === selected)) setSelected('all');
  }, [mdFiles, selected]);
  useEffect(() => { setDetailId(null); }, [selected]);

  const visible = useMemo(() => {
    const today = todayStr();
    const list = tasks.filter((t) => {
      if (selected === 'today') return Boolean(t.due && t.due <= today);
      if (selected === 'starred') return Boolean(t.starred);
      if (selected !== 'all') return t.file === selected;
      return true;
    });
    return [...list].sort((a, b) => Number(a.status === 'done') - Number(b.status === 'done') || Number(b.starred) - Number(a.starred)).slice(0, 40);
  }, [tasks, selected]);

  const title = selected === 'all' ? '全部待办' : selected === 'today' ? '今天到期' : selected === 'starred' ? '星标待办' : selected.split('/').pop()?.replace(/\.md$/i, '') || '桌面便签';

  const visibleCount = visible.length;

  async function applyWindowHeight(targetH: number) {
    const win = await currentWindow();
    if (win) {
      const mod = await import('@tauri-apps/api/window');
      const sf = await win.scaleFactor();
      const sz = await win.innerSize();
      const w = Math.max(320, sz.width / sf);
      await win.setSize(new mod.LogicalSize(w, targetH));
    }
  }

  // 鼠标移出收缩（或手动收起）→ 紧凑「标题速览」列表：高度贴合每条任务的标题行数，绝不隐藏全部标题
  useEffect(() => {
    if (isTauriEnv && !hydrated) return;
    const wasSlim = prevSlimRef.current;
    prevSlimRef.current = isSlim;
    // 非收缩初始态不主动改写尺寸（避免覆盖 Rust 默认或持久化恢复的位置/大小）
    if (isTauriEnv && !isSlim && !wasSlim) return;
    let cancelled = false;
    void (async () => {
      const win = await currentWindow();
      if (!win) return;
      const sf = await win.scaleFactor();
      const sz = await win.innerSize();
      if (isSlim) {
        if (cancelled) return;
        const avail = (window.screen && window.screen.availHeight) || 800;
        const maxH = Math.max(260, Math.min(720, avail - 120));
        const ideal = visibleCount === 0 ? 136 : 54 + visibleCount * 32;
        await applyWindowHeight(Math.min(maxH, ideal));
      } else if (!cancelled) {
        const target = lastFullSizeRef.current;
        const mod = await import('@tauri-apps/api/window');
        const sz = await win.innerSize();
        const curW = Math.max(320, sz.width / sf);
        await win.setSize(new mod.LogicalSize(Math.max(320, target.w || curW), Math.max(300, target.h || 520)));
      }
    })();
  }, [hydrated, isSlim, isSlim ? visibleCount : 0]); // eslint-disable-line react-hooks/exhaustive-deps

  async function toggleTop() {
    const next = !alwaysTop;
    setAlwaysTop(next);
    const win = await currentWindow();
    if (win) await win.setAlwaysOnTop(next);
  }

  async function openMainWindow() {
    if (!isTauriEnv) return;
    const { invoke } = await import('@tauri-apps/api/core');
    await invoke('open_main_window');
  }

  function openTaskDetailFromPin(taskId: string) {
    setMenuTask(null);
    setDetailId(taskId);
  }

  async function openTaskInMainWindow(taskId: string) {
    if (!isTauriEnv) {
      window.dispatchEvent(new CustomEvent('cardmap-open-task-detail', { detail: taskId }));
      return;
    }
    await openMainWindow();
    await new Promise((r) => setTimeout(r, 650));
    const { emit } = await import('@tauri-apps/api/event');
    await emit('cardmap-open-task-detail', taskId);
  }

  async function submitQuick(e: React.FormEvent) {
    e.preventDefault();
    if (!quickText.trim()) return;
    const p = parseQuickCapture(quickText);
    const target = selected.endsWith('.md') ? selected : 'inbox.md';
    const res = await createTask({ title: p.title, due: p.due, priority: p.priority, tags: p.tags, project: p.project, file: target });
    if (res) setQuickText('');
  }

  return (
    <>
    <div className="pin-window-shell">
      <div
        className={`pin-card pin-flat-note ${isSlim ? 'is-slim' : ''}`}
        data-slim={isSlim ? 'true' : 'false'}
        data-paper={PIN_PAPERS[paperIdx].key}
        style={{ '--paper-alpha': alpha, '--paper-rgb': PIN_PAPERS[paperIdx].rgb } as React.CSSProperties}
        onMouseEnter={() => {
          if (leaveTimer.current) clearTimeout(leaveTimer.current);
          if (autoHide && autoSlim) setAutoSlim(false);
        }}
        onMouseLeave={() => {
          if (autoHide && !isSlim) {
            leaveTimer.current = setTimeout(() => setAutoSlim(true), 1100);
          }
        }}
      >
        <header className="pin-header" data-tauri-drag-region>
          <div className="pin-title-group" data-tauri-drag-region>
            <span className="pin-brand-icon"><StickyNote size={15} /></span>
            <select className="pin-select" value={selected} onChange={(e) => setSelected(e.target.value)} title="选择要钉住的清单">
              <option value="all">全部待办</option>
              <option value="today">今天到期</option>
              <option value="starred">星标待办</option>
              {mdFiles.map((f) => <option key={f.path} value={f.path}>{f.name.replace(/\.md$/, '')}</option>)}
            </select>
          </div>
          <div className="pin-header-actions">
            <button className={`pin-icon-btn ${autoHide ? 'on' : ''}`} onClick={() => setAutoHide((v) => { if (v) setAutoSlim(false); return !v; })} title="自动收缩：鼠标移开后收成「标题速览」（只留每条标题，不隐藏全部）"><Sun size={13} /></button>
            <button className={`pin-icon-btn ${alwaysTop ? 'on' : ''}`} onClick={() => void toggleTop()} title={alwaysTop ? '已置顶（点击取消）' : '点击置顶'}><ArrowUpDown size={13} /></button>
            <button type="button" className="pin-icon-btn pin-paper-dot-btn" onClick={() => setPaperIdx((i) => (i + 1) % PIN_PAPERS.length)} title={`便签纸颜色：${PIN_PAPERS[paperIdx].name}（点击切换颜色）`}><span className="pin-paper-dot" /></button>
            <button className="pin-icon-btn" onClick={() => { setSlimManual(!isSlim); setAutoSlim(false); }} title={isSlim ? '展开完整便签' : '收起为标题列表'}>{isSlim ? <ChevronDown size={14} /> : <ChevronUp size={14} />}</button>
            <button className="pin-icon-btn close" onClick={() => { if (rootRef.current) upsertPinState(rootRef.current, initialPin, { open: false }); void currentWindow().then((w) => w?.close()); }} title="关闭这张便签（不影响主窗口；下次开机不再自动弹出，托盘可随时找回）"><X size={14} /></button>
          </div>
        </header>

        {isSlim ? (
          <div className="pin-list pin-slim-list" data-testid="pin-slim-list">
            {!ready ? <div className="pin-empty">正在读取工作区…</div> : visible.length === 0 ? (
              <div className="pin-slim-empty">当前清单没有待办</div>
            ) : visible.map((t) => (
              <div key={t.id} className={`pin-task-row pin-slim-row ${t.status === 'done' ? 'done' : ''}`} onContextMenu={(e) => { e.preventDefault(); setMenuTask(menuTask === t.id ? null : t.id); }}>
                <button className={`pin-check ${t.status === 'done' ? 'checked' : ''}`} onClick={() => void toggleTaskDone(t.id)}>{t.status === 'done' && <Check size={11} strokeWidth={3} />}</button>
                <div className="pin-task-text pin-slim-text" onClick={() => { setAutoSlim(false); setSlimManual(false); openTaskDetailFromPin(t.id); }} title={t.title}>
                  <div className="pin-task-title">{t.starred && <Star size={11} className="pin-star-icon" fill="currentColor" />}{t.title}</div>
                </div>
                {menuTask === t.id && (
                  <div className="pin-task-menu">
                    <button className="pin-menu-detail-item" onClick={() => { setAutoSlim(false); setSlimManual(false); openTaskDetailFromPin(t.id); }}>查看详情</button>
                    <button onClick={() => { void setTaskStatus(t.id, 'todo'); setMenuTask(null); }}>待办</button>
                    <button onClick={() => { void setTaskStatus(t.id, 'doing'); setMenuTask(null); }}>进行中</button>
                    <button onClick={() => { if (t.status === 'blocked') void useStore.getState().openBlockedReasonPrompt([t.id]); else void setTaskStatus(t.id, 'blocked'); setMenuTask(null); }}>{t.status === 'blocked' ? '受阻原因' : '受阻'}</button>
                    <button onClick={() => { void setTaskStatus(t.id, 'done'); setMenuTask(null); }}>完成</button>
                  </div>
                )}
              </div>
            ))}
          </div>
        ) : detailId ? (
            <PinDetailView taskId={detailId} onClose={() => setDetailId(null)} onOpenInMainWindow={openTaskInMainWindow} />
          ) : (
          <>
            <div className="pin-list">
              {!ready ? <div className="pin-empty">正在读取工作区…</div> : visible.length === 0 ? (
                <div className="pin-empty"><Sparkles size={24} /><span>这张清单清清爽爽</span><small>在下方输入一条新任务吧</small></div>
              ) : visible.map((t) => (
                <div key={t.id} className={`pin-task-row ${t.status === 'done' ? 'done' : ''} ${t.status === 'blocked' ? 'is-blocked' : ''} ${t.starred ? 'is-starred' : ''} ${t.priority === 'high' ? 'p-high' : t.priority === 'medium' ? 'p-medium' : ''}`} onContextMenu={(e) => { e.preventDefault(); setMenuTask(menuTask === t.id ? null : t.id); }}>
                  <button className={`pin-check ${t.status === 'done' ? 'checked' : ''}`} onClick={() => void toggleTaskDone(t.id)}>{t.status === 'done' && <Check size={11} strokeWidth={3} />}</button>
                  <div className="pin-task-text" onClick={() => openTaskDetailFromPin(t.id)} onDoubleClick={() => openTaskDetailFromPin(t.id)} title="在当前便签内查看完整描述与详情">
                    <div className="pin-task-title">{t.starred && <Star size={11} className="pin-star-icon" fill="currentColor" />}{t.title}</div>
                    {t.note && plainNotePreview(t.note) && <div className="pin-task-desc">{plainNotePreview(t.note)}</div>}
                    {t.status === 'blocked' && t.blockedReason && <div className="pin-blocked-reason" title={t.blockedReason}>🚫 {t.blockedReason}</div>}
                    <div className="pin-task-meta">
                      {t.codeStage && <span className="pin-cs-tag" style={{ '--cs-color': CODE_STAGE_META[t.codeStage].color, '--cs-bg': CODE_STAGE_META[t.codeStage].bg } as React.CSSProperties}>{CODE_STAGE_META[t.codeStage].short}</span>}
                      {t.due && <span className={t.due <= todayStr() ? 'today' : ''}>{formatHumanDate(t.due)}</span>}
                      {t.priority === 'high' && <i className="pin-prio high" />}
                      {t.priority === 'medium' && <i className="pin-prio medium" />}
                      {t.tags.slice(0, 1).map((x) => <span key={x} className="pin-tag">#{x}</span>)}
                    </div>
                  </div>
                  {menuTask === t.id && (
                    <div className="pin-task-menu">
                      <button className="pin-menu-detail-item" onClick={() => { openTaskDetailFromPin(t.id); }}>查看详情</button>
                      <button onClick={() => { void setTaskStatus(t.id, 'todo'); setMenuTask(null); }}>待办</button>
                      <button onClick={() => { void setTaskStatus(t.id, 'doing'); setMenuTask(null); }}>进行中</button>
                      <button onClick={() => { if (t.status === 'blocked') void useStore.getState().openBlockedReasonPrompt([t.id]); else void setTaskStatus(t.id, 'blocked'); setMenuTask(null); }}>{t.status === 'blocked' ? '受阻原因' : '受阻'}</button>
                      <button onClick={() => { void setTaskStatus(t.id, 'done'); setMenuTask(null); }}>完成</button>
                    </div>
                  )}
                </div>
              ))}
            </div>
            <form className="pin-quick-form" onSubmit={(e) => void submitQuick(e)}>
              <Plus size={14} />
              <input value={quickText} onChange={(e) => setQuickText(e.target.value)} placeholder="添加任务，回车保存…" />
            </form>
            <div className="pin-footer">
              <span>点文字看详情 · 右键改状态</span>
              <button onClick={() => void openMainWindow()} title="打开主窗口（不影响已打开的桌面便签）"><Maximize2 size={12} />主窗口</button>
            </div>
          </>
          )
        }
      </div>
    </div>
    <BlockedReasonModal />
    </>
  );
}

export function QuickCaptureWindowApp() {
  const ready = useStore((s) => s.ready);
  const createTask = useStore((s) => s.createTask);
  const [value, setValue] = useState('');
  const [saving, setSaving] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const parsed = useMemo(() => parseQuickCapture(value), [value]);

  useEffect(() => {
    void useStore.getState().initialize().then(() => setTimeout(() => inputRef.current?.focus(), 60));
    let unlisten: (() => void) | undefined;
    if (isTauriEnv) {
      void import('@tauri-apps/api/event').then(({ listen }) => listen('quick-capture-focus', () => {
        setTimeout(() => { inputRef.current?.focus(); inputRef.current?.select(); }, 30);
      }).then((fn) => { unlisten = fn; }));
    }
    return () => unlisten?.();
  }, []);

  async function hideWindow() {
    const win = await currentWindow();
    if (win) await win.hide(); else window.close();
  }

  async function submit() {
    if (!value.trim() || saving) return;
    setSaving(true);
    const task = await createTask({ title: parsed.title, due: parsed.due, priority: parsed.priority, tags: parsed.tags, project: parsed.project, file: 'inbox.md' });
    setSaving(false);
    if (task) {
      if (isTauriEnv) {
        const { emit } = await import('@tauri-apps/api/event');
        await emit('cardmap-quick-saved', task.title);
      }
      setValue('');
      await hideWindow();
    }
  }

  return (
    <div className="quick-window-shell">
      <form className="quick-float-card" onSubmit={(e) => { e.preventDefault(); void submit(); }}>
        <div className="quick-float-main">
          <div className="quick-float-icon"><Zap size={20} /></div>
          <input
            ref={inputRef}
            autoFocus
            value={value}
            onChange={(e) => setValue(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Escape') { e.preventDefault(); void hideWindow(); } }}
            placeholder={ready ? '输入任务，如「周五前给王工回邮件」' : '正在连接本地工作区…'}
          />
          <button type="submit" className="btn btn-primary quick-submit-btn" disabled={!value.trim() || saving}>{saving ? '…' : '收进收件箱'}</button>
          <button type="button" className="icon-btn quick-close-btn" onClick={() => void hideWindow()} title="关闭（Esc）"><X size={15} /></button>
        </div>
        <div className="quick-float-footer">
          <div className="quick-float-chips">
            {value.trim() ? (
              <>
                <span className="q-chip-main">将创建：{parsed.title}</span>
                {parsed.due && <span className="q-chip-due">📅 {parsed.due}</span>}
                {parsed.priority !== 'none' && <span className="q-chip-prio">{parsed.priority === 'high' ? '⏫ 高优' : parsed.priority === 'medium' ? '🔼 中优' : '🔽 低优'}</span>}
                {parsed.tags.map((t) => <span key={t} className="q-chip-tag">#{t}</span>)}
              </>
            ) : <span className="q-hint">自然语言自动识别日期、#标签和优先级</span>}
          </div>
          <span className="q-keys"><kbd>Enter</kbd> 保存 · <kbd>Esc</kbd> 关闭</span>
        </div>
      </form>
    </div>
  );
}
