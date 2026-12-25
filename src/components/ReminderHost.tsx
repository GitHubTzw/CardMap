import { useCallback, useEffect, useRef, useState } from 'react';
import { BellRing, CalendarClock, Check, ExternalLink, X } from 'lucide-react';
import { useStore } from '../store/useStore';
import { plainNotePreview } from '../lib/markdown';
import { CODE_STAGE_META } from '../types';
import { addMinutesLocal, atTimeOnDay, dueReminders, formatRemindLabel, reminderKey } from '../lib/reminder';
import { isTauriEnv, notifySystem } from '../lib/backend';

const FIRED_STORAGE_KEY = 'cardmap.firedReminders';

function loadFired(): Set<string> {
  try {
    const raw = JSON.parse(localStorage.getItem(FIRED_STORAGE_KEY) || '[]');
    if (Array.isArray(raw)) return new Set(raw.map(String).slice(-120));
  } catch { /* ignore */ }
  return new Set();
}

function persistFired(set: Set<string>) {
  try {
    localStorage.setItem(FIRED_STORAGE_KEY, JSON.stringify(Array.from(set).slice(-120)));
  } catch { /* ignore */ }
}

export default function ReminderHost({ onOpenTask }: { onOpenTask: (id: string) => void }) {
  const tasks = useStore((s) => s.tasks);
  const enabled = useStore((s) => s.settings.remindersEnabled);
  const ready = useStore((s) => s.ready);
  const toggleTaskDone = useStore((s) => s.toggleTaskDone);
  const updateTask = useStore((s) => s.updateTask);
  const pushToast = useStore((s) => s.pushToast);
  const firedRef = useRef<Set<string>>(loadFired());
  const [queueIds, setQueueIds] = useState<string[]>([]);

  useEffect(() => {
    if (!ready || !enabled) return;
    function check() {
      const due = dueReminders(useStore.getState().tasks, firedRef.current, new Date(), true);
      if (!due.length) return;
      for (const t of due) firedRef.current.add(reminderKey(t));
      persistFired(firedRef.current);
      setQueueIds((prev) => {
        const next = [...prev];
        for (const t of due) if (!next.includes(t.id)) next.push(t.id);
        return next;
      });
      const first = due[0];
      void notifySystem('CardMap 到点提醒', due.length > 1 ? `「${first.title}」等 ${due.length} 条待办到时间了` : first.title);
      if (isTauriEnv) {
        void (async () => {
          try {
            const mod = await import('@tauri-apps/api/window');
            const win = mod.getCurrentWindow();
            if (win.label === 'main') {
              await win.show();
              await win.unminimize();
              await win.setFocus();
            }
          } catch { /* 主窗唤起居中降级 */ }
        })();
      }
    }
    const initial = setTimeout(check, 600);
    const timer = setInterval(check, 10000);
    const onFocus = () => check();
    window.addEventListener('focus', onFocus);
    return () => { clearTimeout(initial); clearInterval(timer); window.removeEventListener('focus', onFocus); };
  }, [ready, enabled]);

  const activeId = queueIds.find((id) => {
    const t = tasks.find((x) => x.id === id);
    return Boolean(t && t.status !== 'done');
  });
  const current = activeId ? tasks.find((t) => t.id === activeId) : undefined;
  const remainingCount = queueIds.filter((id) => {
    const t = tasks.find((x) => x.id === id);
    return Boolean(t && t.status !== 'done');
  }).length;

  const dismiss = useCallback((id?: string) => {
    if (!id) return;
    setQueueIds((prev) => prev.filter((x) => x !== id));
  }, []);

  useEffect(() => {
    if (!current) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        dismiss(current!.id);
      }
    }
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [current, dismiss]);

  if (!current) return null;

  async function markDone() {
    if (!current) return;
    const id = current.id;
    dismiss(id);
    await toggleTaskDone(id);
  }

  async function snooze(value: string) {
    if (!current) return;
    const id = current.id;
    const label = formatRemindLabel(value);
    dismiss(id);
    const ok = await updateTask(id, { remindAt: value });
    if (ok) pushToast(`已设置稍后提醒：${label} 再提醒你`, 'success');
  }

  return (
    <div className="modal-backdrop reminder-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) dismiss(current.id); }}>
      <div className="modal-card reminder-modal" data-remind-id={current.id} role="alertdialog" aria-label="到点提醒">
        <div className="reminder-top-glow" />
        <div className="reminder-head">
          <div className="reminder-bell-wrap">
            <span className="reminder-bell-ring r1" /><span className="reminder-bell-ring r2" />
            <span className="reminder-bell-core"><BellRing size={24} /></span>
          </div>
          <div className="reminder-head-text">
            <div className="reminder-eyebrow">CARDMAP 待办提醒</div>
            <h2>到点提醒啦</h2>
          </div>
          {remainingCount > 1 && <span className="reminder-queue-badge">还有 {remainingCount - 1} 条</span>}
          <button type="button" className="icon-btn reminder-close" onClick={() => dismiss(current.id)} title="知道了，关闭这条提醒"><X size={18} /></button>
        </div>

        <div className="reminder-body">
          <div className="reminder-time-line"><CalendarClock size={14} />原定提醒时间：<strong>{formatRemindLabel(current.remindAt!)}</strong><span className="reminder-time-raw">{current.remindAt!.replace('T', ' ')}</span></div>
          <div className="reminder-task-card">
            <div className="reminder-task-title" title={current.title}>{current.title}</div>
            <div className="reminder-task-meta">
              {current.project && <span className="rem-meta-chip proj">项目 · {current.project}</span>}
              {current.codeStage && <span className="rem-meta-chip" style={{ background: CODE_STAGE_META[current.codeStage].bg, color: CODE_STAGE_META[current.codeStage].color }}>代码 · {CODE_STAGE_META[current.codeStage].label}</span>}
              {current.due && <span className="rem-meta-chip">截止 {current.due}</span>}
              <span className="rem-meta-chip muted">{current.listName}</span>
            </div>
            {current.note && plainNotePreview(current.note) && <div className="reminder-task-note">{plainNotePreview(current.note)}</div>}
          </div>

          <div className="reminder-primary-row">
            <button type="button" className="btn reminder-done-btn" onClick={() => void markDone()}><Check size={17} strokeWidth={2.6} />完成了</button>
          </div>

          <div className="reminder-snooze-block">
            <div className="reminder-snooze-label">稍后提醒我（Snooze）</div>
            <div className="reminder-snooze-row">
              <button type="button" className="reminder-snooze-btn" data-snooze="10m" onClick={() => void snooze(addMinutesLocal(10))}>10分钟后</button>
              <button type="button" className="reminder-snooze-btn" data-snooze="1h" onClick={() => void snooze(addMinutesLocal(60))}>1小时后</button>
              <button type="button" className="reminder-snooze-btn" data-snooze="tm" onClick={() => void snooze(atTimeOnDay(1, 9, 0))}>明早 09:00</button>
            </div>
          </div>
        </div>

        <div className="reminder-footer">
          <button type="button" className="reminder-link-btn" onClick={() => { const id = current.id; dismiss(id); onOpenTask(id); }}><ExternalLink size={13} />打开任务详情</button>
          <button type="button" className="btn btn-ghost btn-sm reminder-dismiss-btn" onClick={() => dismiss(current.id)}>知道了</button>
        </div>
      </div>
    </div>
  );
}
