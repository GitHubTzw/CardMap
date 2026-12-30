import { useCallback, useEffect, useRef, useState } from 'react';
import { AlertCircle, CheckCircle2, Info, Sparkles, X } from 'lucide-react';
import Sidebar from './components/Sidebar';
import Header from './components/Header';
import ListView from './components/ListView';
import BoardView from './components/BoardView';
import CanvasView from './components/CanvasView';
import DashboardView from './components/DashboardView';
import { readSavedPins } from './lib/pinState';
import BatchBar from './components/BatchBar';
import ReminderHost from './components/ReminderHost';
import BlockedReasonModal from './components/BlockedReasonModal';
import DescViewModal from './components/DescViewModal';
import { NewCanvasModal, QuickCaptureModal, SearchModal, SettingsModal, TaskModal, type TaskDefaults } from './components/Modals';
import { PinWindowApp, QuickCaptureWindowApp } from './components/StandaloneWindows';
import { useStore } from './store/useStore';
import type { Task, TaskStatus } from './types';
import { isTauriEnv, toggleQuickCaptureWindow } from './lib/backend';

function ToastHost() {
  const toast = useStore((s) => s.toast);
  const clear = useStore((s) => s.clearToast);
  if (!toast) return null;
  return (
    <div className={`toast-item toast-${toast.kind || 'info'}`} role="status">
      <span className="toast-icon">{toast.kind === 'success' ? <CheckCircle2 size={17} /> : toast.kind === 'error' ? <AlertCircle size={17} /> : <Info size={17} />}</span>
      <span className="toast-text">{toast.text}</span>
      {toast.actionLabel && <button className="toast-action" onClick={() => { toast.onAction?.(); clear(); }}>{toast.actionLabel}</button>}
      <button className="icon-btn tiny" onClick={clear}><X size={14} /></button>
    </div>
  );
}

function MainApp() {
  const ready = useStore((s) => s.ready);
  const loading = useStore((s) => s.loading);
  const view = useStore((s) => s.view);
  const tasks = useStore((s) => s.tasks);
  const root = useStore((s) => s.root);
  const autoRestorePins = useStore((s) => s.settings.autoRestorePins);
  const autoRestoredRootRef = useRef<string | null>(null);

  // 开机自启（--autostart 静默托盘）或正常启动时，自动恢复该工作区上次未关闭的桌面便签
  useEffect(() => {
    if (!isTauriEnv || !ready || !root || autoRestorePins === false) return;
    if (autoRestoredRootRef.current === root) return;
    const timer = setTimeout(() => {
      autoRestoredRootRef.current = root;
      const pins = readSavedPins(root).filter((p) => p.open !== false);
      if (!pins.length) return;
      void import('@tauri-apps/api/core').then(({ invoke }) => {
        for (const p of pins) void invoke('open_pin_window', { pinKey: p.pinKey }).catch(() => {});
      });
    }, 350);
    return () => clearTimeout(timer);
  }, [ready, root, autoRestorePins]);

  // 托盘菜单「显示全部桌面便签」：找回并重新展开所有已记忆便签（空列表时兜底打开一张全部待办）
  useEffect(() => {
    if (!isTauriEnv) return;
    let disposed = false;
    let unlisten: (() => void) | null = null;
    void import('@tauri-apps/api/event').then(({ listen }) =>
      listen('cardmap-tray-show-pins', () => {
        const r = useStore.getState().root;
        const pins = r ? readSavedPins(r) : [];
        void import('@tauri-apps/api/core').then(({ invoke }) => {
          if (!pins.length) { void invoke('open_pin_window', { pinKey: 'all' }); return; }
          for (const p of pins) void invoke('open_pin_window', { pinKey: p.pinKey }).catch(() => {});
        });
      })
    ).then((u) => { if (disposed) u(); else unlisten = u; });
    return () => { disposed = true; unlisten?.(); };
  }, []);
  const [editingTask, setEditingTask] = useState<Task | null>(null);
  const [viewingDescTaskId, setViewingDescTaskId] = useState<string | null>(null);
  const [createDefaults, setCreateDefaults] = useState<TaskDefaults | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [quickOpen, setQuickOpen] = useState(false);
  const [canvasModalOpen, setCanvasModalOpen] = useState(false);
  const [settingsTab, setSettingsTab] = useState<null | 'general' | 'shortcuts' | 'data'>(null);
  const hotkeyOkRef = useRef(false);

  const openTaskDetail = useCallback((id: string) => {
    const t = useStore.getState().tasks.find((x) => x.id === id);
    if (t) { setCreateDefaults(null); setEditingTask(t); }
  }, []);

  const openCreate = useCallback((defaults?: { title?: string; due?: string; file?: string; status?: TaskStatus }) => {
    setEditingTask(null);
    setCreateDefaults(defaults || {});
  }, []);

  const pendingBlockedPrompt = useStore((s) => s.pendingBlockedPrompt);
  const viewingDescTask = viewingDescTaskId ? tasks.find((t) => t.id === viewingDescTaskId) || null : null;
  const anyModalOpen = Boolean(editingTask || createDefaults || viewingDescTaskId || searchOpen || quickOpen || canvasModalOpen || settingsTab !== null || pendingBlockedPrompt);

  useEffect(() => {
    const onViewDesc = (e: Event) => {
      const id = (e as CustomEvent<string>).detail;
      if (id) setViewingDescTaskId(id);
    };
    window.addEventListener('cardmap-view-desc', onViewDesc);
    return () => window.removeEventListener('cardmap-view-desc', onViewDesc);
  }, []);

  useEffect(() => { void useStore.getState().initialize(); }, []);

  // 注册全局 Alt+Space 与捕获成功事件
  useEffect(() => {
    let disposed = false;
    const cleanups: (() => void)[] = [];
    if (isTauriEnv) {
      let usedPluginHotkey = false;
      void (async () => {
        try {
          const { invoke } = await import('@tauri-apps/api/core');
          const nativeHook = await invoke<boolean>('alt_space_hook_active');
          if (nativeHook) {
            hotkeyOkRef.current = true;
            return;
          }
          const mod = await import('@tauri-apps/plugin-global-shortcut');
          try { await mod.unregister('Alt+Space'); } catch { /* 未注册 */ }
          if (disposed) return;
          await mod.register('Alt+Space', (event) => {
            if (event.state === 'Pressed') void toggleQuickCaptureWindow();
          });
          if (disposed) { try { await mod.unregister('Alt+Space'); } catch { /* 忽略 */ } return; }
          usedPluginHotkey = true;
          hotkeyOkRef.current = true;
        } catch {
          hotkeyOkRef.current = false;
          useStore.getState().pushToast('Alt+Space 被系统或其他软件占用，已启用应用内 Ctrl+Shift+Space；可在捕获按钮手动打开', 'info');
        }
      })();
      void import('@tauri-apps/api/event').then(({ listen }) => {
        return listen<string>('cardmap-quick-saved', (e) => {
          void useStore.getState().loadFromDisk(true);
          useStore.getState().pushToast(`已捕获到收件箱：${e.payload}`, 'success', {
            actionLabel: '查看',
            onAction: () => { useStore.getState().setScope({ type: 'inbox' }); useStore.getState().setView('list'); },
          });
        });
      }).then((unlisten) => { if (disposed) unlisten(); else cleanups.push(unlisten); });
      void import('@tauri-apps/api/event').then(({ listen }) => {
        return listen<string>('cardmap-open-task-detail', (e) => openTaskDetail(e.payload));
      }).then((unlisten) => { if (disposed) unlisten(); else cleanups.push(unlisten); });
      const onLocalOpenDetail = (e: Event) => { const id = (e as CustomEvent<string>).detail; if (id) openTaskDetail(id); };
      window.addEventListener('cardmap-open-task-detail', onLocalOpenDetail);
      cleanups.push(() => window.removeEventListener('cardmap-open-task-detail', onLocalOpenDetail));
    } else {
      const onBrowserQuick = () => setQuickOpen(true);
      window.addEventListener('cardmap-open-quick-capture', onBrowserQuick);
      cleanups.push(() => window.removeEventListener('cardmap-open-quick-capture', onBrowserQuick));
    }
    return () => {
      disposed = true;
      cleanups.forEach((fn) => fn());
      if (isTauriEnv && hotkeyOkRef.current) {
        hotkeyOkRef.current = false;
        void import('@tauri-apps/plugin-global-shortcut').then((m) => m.unregister('Alt+Space')).catch(() => {});
      }
    };
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (useStore.getState().pendingBlockedPrompt) {
        if (e.key === 'Escape') { e.preventDefault(); void useStore.getState().skipBlockedReason(); }
        return;
      }
      const target = e.target as HTMLElement | null;
      const typing = Boolean(target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT' || target.isContentEditable));
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setSearchOpen((v) => !v); return; }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'n') { e.preventDefault(); openCreate(); return; }
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.code === 'Space') { e.preventDefault(); setQuickOpen(true); return; }
      if (e.altKey && e.code === 'Space') {
        e.preventDefault();
        if (!isTauriEnv || !hotkeyOkRef.current) void toggleQuickCaptureWindow();
        return;
      }
      if (e.key === 'Escape' && anyModalOpen) {
        setEditingTask(null); setCreateDefaults(null); setViewingDescTaskId(null); setSearchOpen(false); setQuickOpen(false); setCanvasModalOpen(false); setSettingsTab(null);
        return;
      }
      if (typing || anyModalOpen || e.ctrlKey || e.altKey || e.metaKey) return;
      if (e.key === '0') useStore.getState().setView('dashboard');
      else if (e.key === '1') useStore.getState().setView('list');
      else if (e.key === '2') useStore.getState().setView('board');
      else if (e.key === '3') useStore.getState().setView('canvas');
    };
    const onKeyZ = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (typingInElement(target)) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && useStore.getState().view !== 'canvas' && !anyModalOpen) {
        e.preventDefault(); useStore.getState().undo();
      }
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('keydown', onKeyZ);
    return () => { window.removeEventListener('keydown', onKey); window.removeEventListener('keydown', onKeyZ); };
  }, [anyModalOpen, openCreate, view]);

  useEffect(() => {
    const timer = setInterval(() => useStore.getState().tickPomodoro(), 1000);
    return () => clearInterval(timer);
  }, []);

  if (!ready) {
    return (
      <div className="splash-screen">
        <div className="splash-logo"><Sparkles size={30} /></div>
        <h2>CardMap</h2>
        <p>正在打开本地 Markdown 工作区…</p>
        <div className="splash-bar"><span /></div>
      </div>
    );
  }

  return (
    <div className="app-shell">
      <Sidebar
        onOpenSettings={() => setSettingsTab('general')}
        onNewCanvas={() => setCanvasModalOpen(true)}
        onOpenHelp={() => setSettingsTab('shortcuts')}
      />
      <div className="app-main">
        <Header
          onOpenQuick={() => setQuickOpen(true)}
          onOpenSearch={() => setSearchOpen(true)}
          onCreateTask={(d) => openCreate(d)}
          onOpenSettings={() => setSettingsTab('general')}
          onOpenHelp={() => setSettingsTab('shortcuts')}
        />
        <main className="main-view-container">
          {view === 'dashboard' && <DashboardView onOpenTask={openTaskDetail} onCreateTask={(d) => openCreate(d)} onOpenQuick={() => setQuickOpen(true)} />}
          {view === 'list' && <ListView onOpenTask={openTaskDetail} onCreateTask={(d) => openCreate(d)} />}
          {view === 'board' && <BoardView onOpenTask={openTaskDetail} onCreateTask={(d) => openCreate(d)} />}
          {view === 'canvas' && <CanvasView onOpenTask={openTaskDetail} onNewCanvas={() => setCanvasModalOpen(true)} />}
        </main>
      </div>

      {loading && ready && <div className="soft-loading-bar" />}
      <BatchBar />
      <ReminderHost onOpenTask={openTaskDetail} />
      <BlockedReasonModal />

      {viewingDescTask && (
        <DescViewModal
          task={viewingDescTask}
          onClose={() => setViewingDescTaskId(null)}
          onEdit={(id) => { setViewingDescTaskId(null); openTaskDetail(id); }}
        />
      )}
      {(editingTask || createDefaults !== null) && (
        <TaskModal
          key={editingTask ? editingTask.id : `new-${JSON.stringify(createDefaults)}`}
          task={editingTask}
          defaults={createDefaults || undefined}
          onClose={() => { setEditingTask(null); setCreateDefaults(null); }}
        />
      )}
      {searchOpen && <SearchModal onClose={() => setSearchOpen(false)} onOpenTask={openTaskDetail} />}
      {quickOpen && <QuickCaptureModal onClose={() => setQuickOpen(false)} />}
      {canvasModalOpen && <NewCanvasModal onClose={() => setCanvasModalOpen(false)} />}
      {settingsTab !== null && <SettingsModal defaultTab={settingsTab} onClose={() => setSettingsTab(null)} />}
      <ToastHost />
      {tasks.length < 0 && null}
    </div>
  );
}

function typingInElement(el: HTMLElement | null): boolean {
  return Boolean(el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable));
}

export default function App() {
  const params = new URLSearchParams(location.search);
  if (params.has('pin')) return <PinWindowApp />;
  if (params.get('quick') === '1') return <QuickCaptureWindowApp />;
  return <MainApp />;
}
