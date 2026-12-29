import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Ban, BellRing, CalendarDays, CheckCircle2, ChevronLeft, Circle, CircleDot,
  ExternalLink, Eye, PencilLine, Star,
} from 'lucide-react';
import type { CodeStage, TaskStatus } from '../types';
import { CODE_STAGE_META, CODE_STAGE_ORDER, STATUS_META } from '../types';
import { useStore } from '../store/useStore';
import { colorForProject, formatHumanDate } from '../lib/markdown';
import MarkdownBody from './MarkdownBody';
import { filesFromClipboardData, insertImageSnippet, isImageFile, saveImageFilesLocally } from '../lib/noteImages';

interface Props {
  taskId: string;
  onClose: () => void;
  onOpenInMainWindow: (taskId: string) => void;
}

interface Draft { title: string; note: string; due: string; remindAt: string; }

const fmtLocal = (v: string) => (v ? v.slice(0, 16) : '');

export default function PinDetailView({ taskId, onClose, onOpenInMainWindow }: Props) {
  const liveTask = useStore((s) => s.tasks.find((t) => t.id === taskId));
  const updateTask = useStore((s) => s.updateTask);
  const setTaskStatus = useStore((s) => s.setTaskStatus);
  const openBlockedReasonPrompt = useStore((s) => s.openBlockedReasonPrompt);

  const [draft, setDraft] = useState<Draft>(() => ({
    title: liveTask?.title || '',
    note: liveTask?.note || '',
    due: liveTask?.due || '',
    remindAt: fmtLocal(liveTask?.remindAt || ''),
  }));
  const [tab, setTab] = useState<'preview' | 'edit'>('preview');
  const [saveState, setSaveState] = useState<'saved' | 'saving' | 'dirty'>('saved');
  const savedRef = useRef<string>('');
  const draftRef = useRef<Draft>(draft);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const mountedRef = useRef(true);
  const [loadedId, setLoadedId] = useState<string>(taskId);
  const [reasonText, setReasonText] = useState(liveTask?.blockedReason || '');
  const reasonTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const reasonEditingRef = useRef(false);

  const snapshotOf = (d: Draft) => JSON.stringify(d);
  draftRef.current = draft;
  if (savedRef.current === '') savedRef.current = snapshotOf(draft);

  const flushSave = async () => {
    if (timerRef.current) { clearTimeout(timerRef.current); timerRef.current = null; }
    const d = draftRef.current;
    if (snapshotOf(d) === savedRef.current) return;
    if (!d.title.trim()) { if (mountedRef.current) setSaveState('dirty'); return; }
    const sent = snapshotOf(d);
    setSaveState('saving');
    const ok = await updateTask(taskId, {
      title: d.title.trim(),
      note: d.note,
      due: d.due || null,
      remindAt: d.remindAt || null,
    });
    if (!mountedRef.current) return;
    if (ok) {
      savedRef.current = sent;
      setSaveState(snapshotOf(draftRef.current) === sent ? 'saved' : 'dirty');
    } else setSaveState('dirty');
  };

  useEffect(() => {
    if (loadedId !== taskId) {
      const next = { title: liveTask?.title || '', note: liveTask?.note || '', due: liveTask?.due || '', remindAt: fmtLocal(liveTask?.remindAt || '') };
      setDraft(next); draftRef.current = next; savedRef.current = snapshotOf(next); setLoadedId(taskId); setSaveState('saved');
      setReasonText(liveTask?.blockedReason || '');
    }
  }, [taskId, loadedId, liveTask]);

  // 外部磁盘修改同步（仅在本地草稿未脏时同步）
  useEffect(() => {
    if (!liveTask || snapshotOf(draftRef.current) !== savedRef.current) return;
    const next = { title: liveTask.title, note: liveTask.note, due: liveTask.due || '', remindAt: fmtLocal(liveTask.remindAt || '') };
    if (snapshotOf(next) !== snapshotOf(draftRef.current)) {
      setDraft(next); draftRef.current = next; savedRef.current = snapshotOf(next);
    }
  }, [liveTask?.rawLines.join('\n'), liveTask]); // eslint-disable-line react-hooks/exhaustive-deps

  const changeDraft = (patch: Partial<Draft>) => {
    const next = { ...draftRef.current, ...patch };
    draftRef.current = next;
    setDraft(next);
    setSaveState('dirty');
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => { void flushSave(); }, 600);
  };

  useEffect(() => () => {
    mountedRef.current = false;
    if (timerRef.current) { clearTimeout(timerRef.current); void flushSave(); }
    if (reasonTimerRef.current) clearTimeout(reasonTimerRef.current);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!reasonEditingRef.current) setReasonText(liveTask?.blockedReason || '');
  }, [liveTask?.blockedReason, taskId]);

  const pinNoteRef = useRef<HTMLTextAreaElement>(null);
  const [pinImgBusy, setPinImgBusy] = useState(false);
  const insertPinImages = async (files: File[]) => {
    const imgs = files.filter(isImageFile);
    if (!imgs.length) return;
    setPinImgBusy(true);
    try {
      const saved = await saveImageFilesLocally(imgs);
      const el = pinNoteRef.current;
      const cur = draftRef.current.note;
      const { next } = insertImageSnippet(cur, el?.selectionStart ?? cur.length, el?.selectionEnd ?? cur.length, saved);
      changeDraft({ note: next });
    } catch {
      setSaveState('dirty');
    } finally {
      setPinImgBusy(false);
    }
  };

  if (!liveTask) {
    return (
      <div className="pin-detail-view" data-testid="pin-detail-view">
        <div className="pin-detail-topbar">
          <button type="button" className="pin-detail-back" onClick={() => void (async () => { await flushSave(); onClose(); })()}><ChevronLeft size={15} />返回便签</button>
        </div>
        <div className="pin-empty">这张卡片已在其他位置删除</div>
      </div>
    );
  }

  async function back() {
    await flushSave();
    onClose();
  }

  const statusButtons: { key: TaskStatus; label: string; icon: typeof Circle }[] = [
    { key: 'todo', label: '待办', icon: Circle },
    { key: 'doing', label: '进行', icon: CircleDot },
    { key: 'blocked', label: '受阻', icon: Ban },
    { key: 'done', label: '完成', icon: CheckCircle2 },
  ];

  return (
    <div className="pin-detail-view" data-testid="pin-detail-view">
      <div className="pin-detail-topbar">
        <button type="button" className="pin-detail-back" aria-label="返回便签列表" onClick={() => void back()}><ChevronLeft size={15} />返回便签</button>
        <div className="pin-detail-top-right">
          <span className={`pin-save-state s-${saveState}`}>{saveState === 'saving' ? '保存中…' : saveState === 'dirty' ? '待保存' : '✓ 已保存'}</span>
          <button
            type="button"
            className={`pin-detail-star ${liveTask.starred ? 'on' : ''}`}
            title={liveTask.starred ? '取消星标' : '加星标'}
            aria-label={liveTask.starred ? '取消星标' : '加星标'}
            onClick={() => void updateTask(taskId, { starred: !liveTask.starred })}
          ><Star size={14} fill={liveTask.starred ? 'currentColor' : 'none'} /></button>
        </div>
      </div>

      <div className="pin-detail-body">
        <div className="pd-card">
          <textarea
            className="pin-detail-title-input"
            aria-label="便签详情标题"
            rows={2}
            value={draft.title}
            onChange={(e) => changeDraft({ title: e.target.value })}
            onBlur={() => void flushSave()}
            onKeyDown={(e) => { if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); void flushSave(); } }}
          />

          <div className="pin-detail-status-grid">
          {statusButtons.map(({ key, label, icon: Icon }) => (
            <button
              key={key}
              type="button"
              className={`pin-st-btn st-${key} ${liveTask.status === key ? 'active' : ''}`}
              onClick={() => {
                if (key === 'blocked' && liveTask.status !== 'blocked') void setTaskStatus(taskId, 'blocked');
                else if (key === 'blocked' && liveTask.status === 'blocked') openBlockedReasonPrompt([taskId]);
                else void setTaskStatus(taskId, key);
              }}
            ><Icon size={12} />{label}</button>
          ))}
        </div>

        {liveTask.status === 'blocked' && (
          <div className="pin-detail-reason-box">
            <div className="pin-detail-reason-head"><Ban size={11} />受阻原因</div>
            <input
              aria-label="便签详情受阻原因"
              className="pin-detail-reason-input"
              value={reasonText}
              placeholder="点击填写为什么受阻…"
              onChange={(e) => {
                const v = e.target.value;
                setReasonText(v);
                if (reasonTimerRef.current) clearTimeout(reasonTimerRef.current);
                reasonTimerRef.current = setTimeout(() => { void updateTask(taskId, { blockedReason: v.trim() || null }, true); }, 650);
              }}
              onFocus={() => { reasonEditingRef.current = true; }}
              onBlur={() => {
                reasonEditingRef.current = false;
                if (reasonTimerRef.current) { clearTimeout(reasonTimerRef.current); reasonTimerRef.current = null; }
                if ((reasonText.trim() || '') !== (liveTask.blockedReason || '')) void updateTask(taskId, { blockedReason: reasonText.trim() || null });
              }}
              onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); (e.target as HTMLInputElement).blur(); } }}
            />
          </div>
        )}
        </div>

        <div className="pd-card">
        <div className="pin-detail-section-head">
          <span>描述 <em>Markdown</em></span>
          <div className="pin-md-tabs">
            <button type="button" className={tab === 'preview' ? 'active' : ''} onClick={() => setTab('preview')}><Eye size={11} />预览</button>
            <button type="button" className={tab === 'edit' ? 'active' : ''} onClick={() => setTab('edit')}><PencilLine size={11} />编辑</button>
          </div>
        </div>

        {tab === 'preview' ? (
          <div onClick={(e) => { if (e.target instanceof HTMLAnchorElement || e.target instanceof HTMLImageElement) return; if (!draft.note.trim()) setTab('edit'); }}>
            {draft.note.trim() ? (
              <MarkdownBody markdown={draft.note} className="pin-md-preview" dataTestId="pin-md-preview" />
            ) : (
              <div className="pin-md-preview md-markdown-body"><div className="pin-md-empty">还没有填写描述，点「编辑」补充 Markdown 或图片内容…</div></div>
            )}
          </div>
        ) : (
          <>
            <textarea
              ref={pinNoteRef}
              className="pin-md-textarea"
              aria-label="便签详情 Markdown 编辑框"
              rows={6}
              value={draft.note}
              placeholder={'支持 **加粗**、# 小标题、- 列表、`代码`、链接、图片等 Markdown 语法；可直接 Ctrl+V 粘贴或拖入图片'}
              onChange={(e) => changeDraft({ note: e.target.value })}
              onBlur={() => void flushSave()}
              onPaste={(e) => {
                const imgs = filesFromClipboardData(e.clipboardData);
                if (imgs.length) { e.preventDefault(); void insertPinImages(imgs); }
              }}
              onDragOver={(e) => { if (Array.from(e.dataTransfer?.types || []).includes('Files')) e.preventDefault(); }}
              onDrop={(e) => {
                if (!e.dataTransfer?.files?.length) return;
                e.preventDefault();
                void insertPinImages(Array.from(e.dataTransfer.files));
              }}
            />
            <div className="pin-md-img-hint">{pinImgBusy ? '正在把图片保存到本地 assets…' : '可直接 Ctrl+V 粘贴截图或拖入图片（仅存本地）'}</div>
          </>
        )}
        </div>

        <div className="pd-card">
        <div className="pin-detail-grid-2">
          <label className="pin-field-mini">
            <span><CalendarDays size={11} />截止日</span>
            <div className="pin-date-wrap">
              <input type="date" value={draft.due} onChange={(e) => changeDraft({ due: e.target.value })} onBlur={() => void flushSave()} />
              {draft.due && <button type="button" className="pin-clear-mini" onClick={() => { changeDraft({ due: '' }); void updateTask(taskId, { due: null }); }} title="清除截止日">×</button>}
            </div>
          </label>
          <label className="pin-field-mini">
            <span>代码状态</span>
            <select className="pin-cs-select" value={liveTask.codeStage || ''} onChange={(e) => void updateTask(taskId, { codeStage: (e.target.value || null) as CodeStage | null })}>
              <option value="">未设置</option>
              {CODE_STAGE_ORDER.map((cs) => <option key={cs} value={cs}>{CODE_STAGE_META[cs].label}</option>)}
            </select>
          </label>
        </div>

        <label className="pin-field-mini pin-rem-field">
          <span><BellRing size={11} />到点提醒</span>
          <div className="pin-rem-row">
            <input type="datetime-local" aria-label="便签详情提醒时间" value={draft.remindAt} onChange={(e) => changeDraft({ remindAt: e.target.value })} onBlur={() => void flushSave()} />
            {draft.remindAt && <button type="button" className="pin-clear-rem" onClick={() => { changeDraft({ remindAt: '' }); void updateTask(taskId, { remindAt: null }); }}>清除</button>}
          </div>
        </label>
        </div>

        <div className="pin-detail-info-chips">
          <span className="pin-info-chip file">📄 {liveTask.listName}</span>
          {liveTask.project && <span className="pin-info-chip proj" style={{ '--pc': colorForProject(liveTask.project) } as React.CSSProperties}>{liveTask.project}</span>}
          {liveTask.due && <span className="pin-info-chip">📅 {formatHumanDate(liveTask.due)}</span>}
          {liveTask.tags.map((tg) => <span key={tg} className="pin-info-chip tag">#{tg}</span>)}
          <span className="pin-info-chip st-chip" style={{ color: STATUS_META[liveTask.status].color, background: STATUS_META[liveTask.status].bg }}>{STATUS_META[liveTask.status].label}</span>
        </div>
      </div>

      <div className="pin-detail-footer">
        <span>改动自动保存到本地 Markdown</span>
        <button type="button" className="pin-open-main-link" onClick={() => { void flushSave(); onOpenInMainWindow(taskId); }} title="可选：跳到主窗口打开完整弹窗"><ExternalLink size={11} />主窗口打开</button>
      </div>
    </div>
  );
}
