import { useEffect, useState } from 'react';
import { Ban, Sparkles, X } from 'lucide-react';
import { useStore } from '../store/useStore';

export const BLOCK_REASON_SUGGESTIONS = [
  '等待接口联调',
  '等待外部数据',
  '等待客户确认',
  '依赖其他需求',
  '技术方案待评审',
  '环境或权限未就绪',
];

export default function BlockedReasonModal() {
  const prompt = useStore((s) => s.pendingBlockedPrompt);
  const tasks = useStore((s) => s.tasks);
  const confirmBlockedReason = useStore((s) => s.confirmBlockedReason);
  const skipBlockedReason = useStore((s) => s.skipBlockedReason);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);

  const targets = prompt ? tasks.filter((t) => prompt.taskIds.includes(t.id)) : [];
  const first = targets[0];
  const alreadyBlocked = targets.length > 0 && targets.every((t) => t.status === 'blocked');

  useEffect(() => {
    if (prompt) setReason(targets[0]?.blockedReason || '');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prompt]);

  if (!prompt || targets.length === 0) return null;

  async function submit(e?: React.FormEvent) {
    e?.preventDefault();
    if (busy) return;
    setBusy(true);
    await confirmBlockedReason(reason);
    setBusy(false);
  }

  async function skip() {
    if (busy) return;
    setBusy(true);
    await skipBlockedReason();
    setBusy(false);
  }

  return (
    <div className="modal-backdrop blocked-reason-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) void skip(); }}>
      <form
        className="modal-card blocked-reason-modal"
        data-testid="blocked-reason-modal"
        onSubmit={submit}
        onKeyDown={(e) => {
          if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); void skip(); }
        }}
      >
        <div className="br-top-accent" aria-hidden="true" />
        <div className="modal-header br-header">
          <div>
            <div className="br-eyebrow"><Ban size={13} />{alreadyBlocked ? '修改受阻原因' : '卡片移入受阻'}</div>
            <h2 className="br-title">{alreadyBlocked ? '这张卡片卡在什么地方？' : '让受阻原因一目了然'}</h2>
            <p className="br-subtitle">{alreadyBlocked ? '补充或调整下面的受阻原因，卡片上会同步更新。' : '写一句卡在什么地方，回到看板时能一眼接着推进。'}</p>
          </div>
          <button type="button" className="icon-btn" onClick={() => void skip()} title="暂不填写并关闭（Esc）"><X size={19} /></button>
        </div>

        <div className="modal-body br-body">
          <div className="br-task-preview">
            <span className="br-task-dot" aria-hidden="true" />
            <span className="br-task-title">{first.title}</span>
            {targets.length > 1 && <span className="br-more-tag">等 {targets.length} 张卡片</span>}
          </div>

          <label className="field-label br-input-label" htmlFor="blocked-reason-input">受阻原因</label>
          <input
            id="blocked-reason-input"
            aria-label="受阻原因输入框"
            autoFocus
            maxLength={200}
            className="br-input"
            value={reason}
            placeholder="例如：等后端提供章节启用接口，预计周五联调…"
            onChange={(e) => setReason(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) { e.preventDefault(); void submit(); } }}
          />

          <div className="br-suggest-block">
            <div className="br-suggest-label"><Sparkles size={12} />常用原因快速填入</div>
            <div className="br-chip-wrap">
              {BLOCK_REASON_SUGGESTIONS.map((chip) => (
                <button
                  key={chip}
                  type="button"
                  className={`br-chip ${reason === chip || reason.startsWith(`${chip}：`) || reason.startsWith(`${chip} `) ? 'active' : ''}`}
                  onClick={() => {
                    setReason(chip);
                    requestAnimationFrame(() => {
                      const el = document.getElementById('blocked-reason-input') as HTMLInputElement | null;
                      if (el) { el.focus(); el.setSelectionRange(el.value.length, el.value.length); }
                    });
                  }}
                >{chip}</button>
              ))}
            </div>
          </div>
          <div className="br-storage-hint">会以 <code>&gt; 🚫 受阻原因：…</code> 记在 Markdown 任务下方，不混入你的描述；移出受阻自动清除。</div>
        </div>

        <div className="modal-footer br-footer">
          <button type="button" className="btn btn-soft br-skip-btn" data-action="skip-blocked" onClick={() => void skip()} disabled={busy}>
            {alreadyBlocked ? '取消' : '暂不填写，直接设为受阻'}
          </button>
          <button type="submit" className="btn btn-primary br-submit-btn" disabled={busy}>
            <Ban size={15} />{alreadyBlocked ? '保存原因' : '确认受阻'}
          </button>
        </div>
      </form>
    </div>
  );
}
