import { useState } from 'react';
import {
  AlertCircle, Ban, BellRing, CalendarDays, Check, Circle, CircleDot, Clock, FileText, FolderInput,
  BookOpen, FolderKanban, GitBranch, GripVertical, Maximize2, MoreHorizontal, Pin, Play, Star, Trash2, X,
} from 'lucide-react';
import type { CodeStage, Task, TaskStatus } from '../types';
import { CODE_STAGE_META, CODE_STAGE_ORDER } from '../types';
import { addDays, colorForProject, formatHumanDate, plainNotePreview, todayStr } from '../lib/markdown';
import { buildRemindPresets, formatRemindLabel } from '../lib/reminder';
import { useStore } from '../store/useStore';
import { CodeStageBadge, CodeStageIcon } from './CodeStageBadge';

interface Props {
  task: Task;
  onOpen: (id: string) => void;
  compact?: boolean;
  showListChip?: boolean;
}

const priorityColor = { high: '#ef5b67', medium: '#e5a320', low: '#a3adbd', none: 'transparent' };

const openDescView = (id: string) => {
  window.dispatchEvent(new CustomEvent('cardmap-view-desc', { detail: id }));
};

export default function TaskCard({ task, onOpen, compact = false, showListChip = false }: Props) {
  const toggleTaskDone = useStore((s) => s.toggleTaskDone);
  const setTaskStatus = useStore((s) => s.setTaskStatus);
  const openBlockedReasonPrompt = useStore((s) => s.openBlockedReasonPrompt);
  const updateTask = useStore((s) => s.updateTask);
  const pushToast = useStore((s) => s.pushToast);
  const moveTaskToList = useStore((s) => s.moveTaskToList);
  const addTaskToCanvas = useStore((s) => s.addTaskToCanvas);
  const deleteTask = useStore((s) => s.deleteTask);
  const mdFiles = useStore((s) => s.mdFiles);
  const canvasFiles = useStore((s) => s.canvasFiles);
  const activeCanvas = useStore((s) => s.activeCanvas);
  const highlighted = useStore((s) => s.highlightTaskId === task.id);
  const startPomodoro = useStore((s) => s.startPomodoro);
  const selectMode = useStore((s) => s.selectMode);
  const isSelected = useStore((s) => s.selectedIds.includes(task.id));
  const toggleSelected = useStore((s) => s.toggleSelected);
  const setSelectMode = useStore((s) => s.setSelectMode);
  const [menuOpen, setMenuOpen] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const today = todayStr();
  const overdue = task.due && task.due < today && task.status !== 'done';
  const dueToday = task.due === today && task.status !== 'done';

  return (
    <article
      className={`task-card priority-${task.priority} status-${task.status} ${task.status === 'done' ? 'is-done' : ''} ${compact ? 'is-compact' : ''} ${highlighted ? 'is-highlighted' : ''} ${dragging ? 'is-dragging' : ''} ${selectMode ? 'select-mode' : ''} ${isSelected ? 'is-selected' : ''} ${task.starred ? 'is-starred-card' : ''}`}
      data-task-id={task.id}
      draggable={!selectMode}
      onDragStart={(e) => {
        e.dataTransfer.setData('application/x-cardmap-task', task.id);
        e.dataTransfer.setData('text/plain', task.id);
        e.dataTransfer.effectAllowed = 'move';
        setDragging(true);
      }}
      onDragEnd={() => setDragging(false)}
      onContextMenu={(e) => { e.preventDefault(); if (!selectMode) setMenuOpen(true); }}
      onClick={(e) => {
        const target = e.target as HTMLElement;
        if (target.closest('.card-menu, .menu-backdrop')) return;
        if (selectMode || e.ctrlKey || e.metaKey || e.shiftKey) {
          e.preventDefault();
          e.stopPropagation();
          if (!selectMode) setSelectMode(true);
          toggleSelected(task.id);
          return;
        }
        if (target.closest('button, a, input, textarea, .task-hover-actions')) return;
        onOpen(task.id);
      }}
      title={selectMode ? '点击选择/取消选择这张卡片' : '点击查看详情与描述（Ctrl/Shift+点击可多选）'}
    >
      {(selectMode || isSelected) && (
        <span className={`task-select-badge ${isSelected ? 'on' : ''}`} aria-hidden="true">
          {isSelected && <Check size={12} strokeWidth={3} />}
        </span>
      )}
      <span className="priority-strip" style={{ background: priorityColor[task.priority] }} aria-hidden="true" />
      <div className="task-card-inner">
        <div className="task-card-top">
          <button
            type="button"
            className={`task-check ${task.status === 'done' ? 'checked' : ''} status-mark-${task.status}`}
            onClick={(e) => { e.stopPropagation(); if (selectMode) toggleSelected(task.id); else void toggleTaskDone(task.id); }}
            aria-label={task.status === 'done' ? `取消完成：${task.title}` : `完成任务：${task.title}`}
            title={selectMode ? '选择这张卡片' : task.status === 'done' ? '取消完成' : '标记为完成'}
          >
            {task.status === 'done' ? <Check size={14} strokeWidth={3} /> : task.status === 'doing' ? <span className="half-dot" /> : task.status === 'blocked' ? <AlertCircle size={14} /> : null}
          </button>

          <button type="button" className="task-title-btn" onClick={() => { if (selectMode) toggleSelected(task.id); else onOpen(task.id); }} title="点击查看完整描述与详情">
            <span className="task-title">{task.title}</span>
          </button>

          <button
            type="button"
            className={`card-star-btn ${task.starred ? 'is-starred' : ''}`}
            onClick={(e) => { e.stopPropagation(); if (!selectMode) void updateTask(task.id, { starred: !task.starred }); }}
            title={task.starred ? '取消星标' : '加星标（标记重要事项）'}
            aria-label={task.starred ? '取消星标' : '加星标'}
            aria-pressed={Boolean(task.starred)}
          >
            <Star size={15} fill={task.starred ? 'currentColor' : 'none'} />
          </button>

          <div className="task-hover-actions">
            <span className="drag-grip" title="拖动卡片"><GripVertical size={15} /></span>
            <button type="button" className="icon-btn tiny" onClick={() => onOpen(task.id)} title="展开详情"><Maximize2 size={14} /></button>
            <button type="button" className="icon-btn tiny" onClick={(e) => { e.stopPropagation(); setMenuOpen((v) => !v); setConfirmDelete(false); }} title="更多操作"><MoreHorizontal size={16} /></button>
          </div>
        </div>

        {task.note && plainNotePreview(task.note) && (
          <div className={`task-note-box ${compact ? 'compact-note' : ''}`}>
            <div className="task-note-preview" title={plainNotePreview(task.note)}>
              {plainNotePreview(task.note)}
            </div>
          </div>
        )}

        {task.status === 'blocked' && (
          task.blockedReason ? (
            <button type="button" className="blocked-reason-banner" data-testid="blocked-reason-banner" onClick={(e) => { e.stopPropagation(); openBlockedReasonPrompt([task.id]); }} title={`受阻原因：${task.blockedReason}\n点击修改受阻原因`}>
              <Ban size={12} />
              <span className="br-banner-label">受阻原因</span>
              <span className="br-banner-text">{task.blockedReason}</span>
            </button>
          ) : (
            <button type="button" className="blocked-reason-add-btn" onClick={(e) => { e.stopPropagation(); openBlockedReasonPrompt([task.id]); }} title="点击填写这张卡片为什么受阻">
              <Ban size={11} />补充受阻原因
            </button>
          )
        )}

        <div className="task-meta-row">
          {task.project && (
            <span className="meta-pill project-pill" style={{ '--proj-color': colorForProject(task.project) } as React.CSSProperties} title={`项目分组：${task.project}`}>
              <FolderKanban size={11} />{task.project}
            </span>
          )}
          {task.codeStage && (
            <span onClick={(e) => e.stopPropagation()}>
              <CodeStageBadge stage={task.codeStage} onClick={(e) => { e.stopPropagation(); if (!selectMode) setMenuOpen((v) => !v); }} />
            </span>
          )}
          {task.due ? (
            <span className={`meta-pill due-pill ${overdue ? 'overdue' : dueToday ? 'today' : ''}`}>
              {overdue ? <AlertCircle size={12} /> : <CalendarDays size={12} />}
              {overdue ? '逾期 · ' : ''}{formatHumanDate(task.due)}
            </span>
          ) : null}
          {task.remindAt && (
            <span className={`meta-pill remind-pill ${new Date(task.remindAt).getTime() <= Date.now() && task.status !== 'done' ? 'remind-due' : ''}`} title={`提醒时间：${task.remindAt.replace('T', ' ')}`}>
              <BellRing size={11} />{formatRemindLabel(task.remindAt)}
            </span>
          )}
          {task.status === 'doing' && <span className="meta-pill status-pill doing"><CircleDot size={11} />进行中</span>}
          {task.status === 'blocked' && <span className="meta-pill status-pill blocked"><Ban size={11} />受阻</span>}
          {task.tags.slice(0, compact ? 1 : 3).map((tag) => <span key={tag} className="meta-pill tag-pill">#{tag}</span>)}
          {showListChip && !compact && <span className="meta-pill file-pill"><FileText size={11} />{task.listName}</span>}
          <button
            type="button"
            className="task-view-desc-btn"
            data-testid="view-desc-btn"
            onClick={(e) => { e.stopPropagation(); if (selectMode) toggleSelected(task.id); else openDescView(task.id); }}
            title="查看详情：弹出 Markdown 渲染后的完整描述"
          >
            <BookOpen size={12} />查看详情
          </button>
        </div>
      </div>

      {menuOpen && (
        <>
          <div className="menu-backdrop" onClick={(e) => { e.stopPropagation(); setMenuOpen(false); }} />
          <div className="card-menu" onClick={(e) => e.stopPropagation()}>
            <div className="menu-head">
              <span>卡片操作</span>
              <button className="icon-btn tiny" onClick={() => setMenuOpen(false)}><X size={14} /></button>
            </div>
            <button className="menu-item" onClick={() => { setMenuOpen(false); openDescView(task.id); }}><BookOpen size={15} />查看详情（渲染描述）</button>
            <button className="menu-item" onClick={() => { setMenuOpen(false); onOpen(task.id); }}><Maximize2 size={15} />编辑详情与描述</button>
            <div className="menu-divider" />
            <div className="menu-section-label">切换状态</div>
            <div className="menu-status-grid">
              {(['todo', 'doing', 'blocked', 'done'] as TaskStatus[]).map((st) => (
                <button key={st} className={`status-choice st-${st} ${task.status === st ? 'active' : ''}`} onClick={() => {
                  setMenuOpen(false);
                  if (st === 'blocked' && task.status === 'blocked') openBlockedReasonPrompt([task.id]);
                  else void setTaskStatus(task.id, st);
                }}>
                  {st === 'todo' ? <Circle size={12} /> : st === 'doing' ? <Clock size={12} /> : st === 'blocked' ? <Ban size={12} /> : <Check size={12} />}
                  {st === 'todo' ? '待办' : st === 'doing' ? '进行中' : st === 'blocked' ? (task.status === 'blocked' ? '修改受阻原因' : '受阻') : '完成'}
                </button>
              ))}
            </div>
            <div className="menu-divider" />
            <div className="menu-section-label code-stage-menu-label">代码目前状态{task.codeStage ? ` · 当前：${CODE_STAGE_META[task.codeStage].short}` : ''}</div>
            <div className="menu-cs-grid">
              {CODE_STAGE_ORDER.map((cs: CodeStage) => (
                <button key={cs} type="button" className={`cs-menu-choice cs-${cs} ${task.codeStage === cs ? 'active' : ''}`} title={CODE_STAGE_META[cs].full} style={{ '--cs-color': CODE_STAGE_META[cs].color, '--cs-bg': CODE_STAGE_META[cs].bg, '--cs-border': CODE_STAGE_META[cs].border } as React.CSSProperties} onClick={() => { void updateTask(task.id, { codeStage: cs }); setMenuOpen(false); }}>
                  <CodeStageIcon stage={cs} size={11} />{CODE_STAGE_META[cs].label}
                </button>
              ))}
              <button type="button" className={`cs-menu-choice cs-none ${!task.codeStage ? 'active' : ''}`} onClick={() => { void updateTask(task.id, { codeStage: null }); setMenuOpen(false); }}>未设置</button>
            </div>
            <div className="menu-divider" />
            <div className="menu-section-label">提醒时间（到点弹窗通知）</div>
            <div className="menu-cs-grid menu-rem-grid">
              {buildRemindPresets(task.due).filter((p) => ['m10', 'h1', 'eve', 'tm'].includes(p.key)).map((p) => (
                <button key={p.key} type="button" className="cs-menu-choice rem-menu-choice" onClick={() => {
                  void updateTask(task.id, { remindAt: p.value });
                  setMenuOpen(false);
                  pushToast(`已设置提醒：${formatRemindLabel(p.value)}`, 'success');
                }}><BellRing size={11} />{p.label}</button>
              ))}
            </div>
            {task.remindAt && (
              <button type="button" className="menu-item small rem-clear-item" onClick={() => { void updateTask(task.id, { remindAt: null }); setMenuOpen(false); pushToast('已清除这张卡片的提醒', 'info'); }}>
                <X size={12} />清除当前提醒（{formatRemindLabel(task.remindAt)}）
              </button>
            )}
            <div className="menu-section-label">稍后处理（顺延截止日）</div>
            <div className="menu-cs-grid menu-rem-grid">
              <button type="button" className="cs-menu-choice postpone-choice" onClick={() => { const d = addDays(new Date(), 1); void updateTask(task.id, { due: d }); setMenuOpen(false); pushToast(`已推到明天（${formatHumanDate(d)}）`, 'success'); }}>推到明天</button>
              <button type="button" className="cs-menu-choice postpone-choice" onClick={() => { const now = new Date(); const day = now.getDay(); const offset = ((8 - day) % 7) || 7; const d = addDays(now, offset); void updateTask(task.id, { due: d }); setMenuOpen(false); pushToast(`已推到下周一（${formatHumanDate(d)}）`, 'success'); }}>推到下周一</button>
            </div>
            <div className="menu-divider" />
            <div className="menu-section-label"><FolderInput size={12} />移动到其他清单</div>
            <div className="menu-scroll-list">
              {mdFiles.filter((f) => f.path !== task.file).slice(0, 6).map((f) => (
                <button key={f.path} className="menu-item small" onClick={() => { void moveTaskToList(task.id, f.path); setMenuOpen(false); }}>
                  <span className="list-color-dot small-dot" />{f.name.replace(/\.md$/i, '')}
                </button>
              ))}
            </div>
            {canvasFiles.length > 0 && (
              <>
                <div className="menu-section-label"><GitBranch size={12} />放到画布</div>
                <div className="menu-scroll-list">
                  {canvasFiles.slice(0, 4).map((c) => (
                    <button key={c.path} className="menu-item small" onClick={() => { void addTaskToCanvas(c.path || activeCanvas, task.id); setMenuOpen(false); }}>
                      <GitBranch size={13} />{c.name.replace(/\.canvas$/i, '')}
                    </button>
                  ))}
                </div>
              </>
            )}
            <div className="menu-divider" />
            <button className="menu-item" onClick={() => { startPomodoro(task.id, task.title); setMenuOpen(false); }}><Play size={15} />开始 25 分钟专注</button>
            <button className="menu-item" onClick={() => {
              const { openPinWindow } = requireBackend();
              void openPinWindow(task.file);
              setMenuOpen(false);
            }}><Pin size={15} />把所在清单钉到桌面</button>
            {!confirmDelete ? (
              <button className="menu-item danger" onClick={() => setConfirmDelete(true)}><Trash2 size={15} />删除任务</button>
            ) : (
              <button className="menu-item danger confirm-danger" onClick={() => { void deleteTask(task.id); setMenuOpen(false); }}><Trash2 size={15} />确认删除？（可 Ctrl+Z 撤销）</button>
            )}
          </div>
        </>
      )}
    </article>
  );
}

import * as backendApi from '../lib/backend';
function requireBackend() { return backendApi; }
