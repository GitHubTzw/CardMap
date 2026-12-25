import { useEffect, useMemo } from 'react';
import { Ban, BookOpen, CalendarDays, PencilLine, X } from 'lucide-react';
import type { Task, TaskStatus } from '../types';
import { CODE_STAGE_META } from '../types';
import { formatHumanDate } from '../lib/markdown';
import { renderMarkdownHtml } from '../lib/markdownRender';

const STATUS_LABEL: Record<TaskStatus, string> = {
  todo: '待办',
  doing: '进行中',
  blocked: '受阻',
  done: '已完成',
};

interface Props {
  task: Task;
  onClose: () => void;
  onEdit: (id: string) => void;
}

export default function DescViewModal({ task, onClose, onEdit }: Props) {
  const html = useMemo(() => renderMarkdownHtml(task.note || ''), [task.note]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      } else if (e.key === '1' || e.key === '2' || e.key === '3' || e.key === 'Delete') {
        e.stopPropagation();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [onClose]);

  return (
    <div className="modal-backdrop desc-view-backdrop" data-testid="desc-view-modal" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="modal-card desc-view-modal" role="dialog" aria-modal="true" aria-label="查看任务描述详情">
        <div className="modal-header desc-view-header">
          <div className="task-modal-title-wrap">
            <div className="task-modal-icon"><BookOpen size={19} /></div>
            <div>
              <div className="modal-eyebrow">描述详情 · Markdown 渲染视图</div>
              <h2>查看详情</h2>
            </div>
          </div>
          <button type="button" className="icon-btn task-modal-close" onClick={onClose} title="关闭（Esc）"><X size={18} /></button>
        </div>

        <div className="desc-view-body">
          <section className="desc-view-card">
            <div className="desc-view-title-row" data-testid="desc-view-title">{task.title}</div>
            <div className="desc-view-meta-line">
              <span>{STATUS_LABEL[task.status]}</span>
              {task.listName && <span>· {task.listName}</span>}
              {task.project && <span>· 项目：{task.project}</span>}
              {task.codeStage && <span>· 代码：{CODE_STAGE_META[task.codeStage].label}</span>}
              {task.due && (
                <span className="desc-view-due"><CalendarDays size={12} /> {formatHumanDate(task.due)}</span>
              )}
            </div>
            {task.status === 'blocked' && task.blockedReason && (
              <div className="desc-view-blocked" data-testid="desc-view-blocked">
                <Ban size={13} />
                <span><strong>受阻原因：</strong>{task.blockedReason}</span>
              </div>
            )}
          </section>

          <section className="desc-view-card desc-view-md-card">
            <div className="desc-view-section-label">Markdown 描述</div>
            {html ? (
              <div className="desc-view-markdown md-markdown-body" data-testid="desc-view-markdown" dangerouslySetInnerHTML={{ __html: html }} />
            ) : (
              <div className="desc-view-empty" data-testid="desc-view-empty">
                <p>这张卡片还没有填写描述。</p>
                <button type="button" className="btn btn-soft btn-sm" onClick={() => onEdit(task.id)}>
                  <PencilLine size={13} />去填写描述
                </button>
              </div>
            )}
          </section>
        </div>

        <div className="desc-view-footer">
          <span className="desc-view-esc-hint">Esc 关闭 · 只读预览不会修改文件</span>
          <div className="desc-view-footer-btns">
            <button type="button" className="btn btn-soft" data-testid="desc-view-edit-btn" onClick={() => onEdit(task.id)}>
              <PencilLine size={14} />编辑描述
            </button>
            <button type="button" className="btn btn-primary" data-testid="desc-view-close-btn" onClick={onClose}>关闭</button>
          </div>
        </div>
      </div>
    </div>
  );
}
