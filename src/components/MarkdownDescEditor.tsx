import { useMemo, useRef, useState } from 'react';
import { Bold, Code, Eye, Heading3, Italic, Link2, List, PencilLine, SquareCheck } from 'lucide-react';
import { renderMarkdownHtml } from '../lib/markdownRender';

interface Props {
  value: string;
  onChange: (next: string) => void;
}

type WrapKind = 'bold' | 'italic' | 'code' | 'link' | 'heading' | 'list' | 'task';

export default function MarkdownDescEditor({ value, onChange }: Props) {
  const [tab, setTab] = useState<'edit' | 'preview'>('edit');
  const ref = useRef<HTMLTextAreaElement>(null);
  const html = useMemo(() => renderMarkdownHtml(value), [value]);

  function applyWrap(kind: WrapKind) {
    const el = ref.current;
    if (!el) return;
    setTab('edit');
    const start = el.selectionStart;
    const end = el.selectionEnd;
    const selected = value.slice(start, end);
    let before = '';
    let after = '';
    let fallback = '';
    if (kind === 'bold') { before = '**'; after = '**'; fallback = '加粗文字'; }
    if (kind === 'italic') { before = '*'; after = '*'; fallback = '斜体文字'; }
    if (kind === 'code') { before = '`'; after = '`'; fallback = '代码'; }
    if (kind === 'link') { before = '['; after = '](https://)'; fallback = '链接文字'; }
    if (kind === 'heading') { before = '### '; after = ''; fallback = '小标题'; }
    if (kind === 'list') { before = '- '; after = ''; fallback = '列表项'; }
    if (kind === 'task') { before = '- [ ] '; after = ''; fallback = '待办事项'; }
    const core = selected || fallback;
    const next = value.slice(0, start) + before + core + after + value.slice(end);
    onChange(next);
    requestAnimationFrame(() => {
      el.focus();
      const s = start + before.length;
      el.setSelectionRange(s, s + core.length);
    });
  }

  return (
    <div className="md-editor-box">
      <div className="md-editor-bar">
        <div className="md-format-tools" role="group" aria-label="Markdown 快捷格式">
          <button type="button" title="加粗 **文字**" onClick={() => applyWrap('bold')}><Bold size={13} /></button>
          <button type="button" title="斜体 *文字*" onClick={() => applyWrap('italic')}><Italic size={13} /></button>
          <button type="button" title="小标题 ### " onClick={() => applyWrap('heading')}><Heading3 size={13} /></button>
          <button type="button" title="行内代码 `code`" onClick={() => applyWrap('code')}><Code size={13} /></button>
          <button type="button" title="无序列表" onClick={() => applyWrap('list')}><List size={13} /></button>
          <button type="button" title="勾选项" onClick={() => applyWrap('task')}><SquareCheck size={13} /></button>
          <button type="button" title="插入链接" onClick={() => applyWrap('link')}><Link2 size={13} /></button>
        </div>
        <div className="md-mode-tabs">
          <button type="button" className={tab === 'edit' ? 'active' : ''} onClick={() => setTab('edit')}><PencilLine size={12} />编辑</button>
          <button type="button" className={tab === 'preview' ? 'active' : ''} onClick={() => setTab('preview')}><Eye size={12} />预览</button>
        </div>
      </div>

      {tab === 'edit' ? (
        <textarea
          ref={ref}
          className="note-textarea md-desc-textarea"
          rows={6}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Tab') {
              e.preventDefault();
              const el = e.currentTarget;
              const s = el.selectionStart;
              const next = value.slice(0, s) + '  ' + value.slice(el.selectionEnd);
              onChange(next);
              requestAnimationFrame(() => { el.focus(); el.setSelectionRange(s + 2, s + 2); });
            }
            if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'b') { e.preventDefault(); applyWrap('bold'); }
          }}
          placeholder={'选填。支持 Markdown：\n**重点说明**、`命令/代码`、[参考链接](https://)\n- 列表项\n- [x] 已完成子项'}
        />
      ) : (
        <div className="md-preview-pane md-markdown-body">
          {html ? <div dangerouslySetInnerHTML={{ __html: html }} /> : <div className="md-empty-hint">还没有填写描述，切到「编辑」补充背景、步骤或参考链接（选填）。</div>}
        </div>
      )}
      <div className="md-editor-foot">支持 Markdown 排版 · 留空不会占用卡片空间 · Ctrl+Enter 保存</div>
    </div>
  );
}
