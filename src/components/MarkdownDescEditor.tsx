import { useEffect, useRef, useState } from 'react';
import { Bold, Code, Code2, Eye, Heading3, Image, Italic, Link2, List, SquareCheck } from 'lucide-react';
import { useStore } from '../store/useStore';
import { resolveMarkdownImageSources, saveImageFilesLocally, insertImageSnippet, filesFromClipboardData, isImageFile, type SavedImageRef } from '../lib/noteImages';
import { createImageElement, prepareRichEditorHtml, serializeRichEditorHtml } from '../lib/richNote';

interface Props {
  value: string;
  onChange: (next: string) => void;
}

type WrapKind = 'bold' | 'italic' | 'code' | 'link' | 'heading' | 'list' | 'task';

export default function MarkdownDescEditor({ value, onChange }: Props) {
  // edit = 所见即所得（直接显示图片与排版）；source = Markdown 源码
  const [tab, setTab] = useState<'edit' | 'source'>('edit');
  const [imgBusy, setImgBusy] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const editorRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const savedRangeRef = useRef<Range | null>(null);
  const lastEmittedRef = useRef<string>(value);
  const composingRef = useRef(false);
  const pushToast = useStore((s) => s.pushToast);

  const syncFromValue = async (md: string) => {
    const el = editorRef.current;
    if (!el) return;
    el.innerHTML = prepareRichEditorHtml(md);
    if (md.includes('![')) {
      const resolved = await resolveMarkdownImageSources(el.innerHTML);
      if (editorRef.current && lastEmittedRef.current === md) editorRef.current.innerHTML = resolved;
    }
  };

  // 首次挂载及每次从「源码」切回「编辑」时，把最新 Markdown 渲染进富文本框（本地图片换成 data URL）
  useEffect(() => {
    if (tab === 'edit') void syncFromValue(value);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab]);

  // 外部值变化（例如源码页修改后切回编辑、或外部更新）时同步 DOM；打字过程不重置 DOM 以免跳光标
  useEffect(() => {
    if (value !== lastEmittedRef.current && !composingRef.current) {
      lastEmittedRef.current = value;
      void syncFromValue(value);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);

  // 记录编辑器内最近的光标/选区，方便点工具栏按钮或异步选完图片后放回原处
  useEffect(() => {
    const onSel = () => {
      const sel = window.getSelection();
      const el = editorRef.current;
      if (sel && sel.rangeCount && el && el.contains(sel.anchorNode)) {
        savedRangeRef.current = sel.getRangeAt(0).cloneRange();
      }
    };
    document.addEventListener('selectionchange', onSel);
    return () => document.removeEventListener('selectionchange', onSel);
  }, []);

  function emitFromEditor() {
    const el = editorRef.current;
    if (!el || composingRef.current) return;
    const md = serializeRichEditorHtml(el);
    lastEmittedRef.current = md;
    onChange(md);
  }

  function restoreEditorSelection(): Range | null {
    const el = editorRef.current;
    if (!el) return null;
    el.focus();
    const sel = window.getSelection();
    if (!sel) return null;
    sel.removeAllRanges();
    if (savedRangeRef.current && el.contains(savedRangeRef.current.commonAncestorContainer)) {
      sel.addRange(savedRangeRef.current);
    } else {
      const r = document.createRange();
      r.selectNodeContents(el);
      r.collapse(false);
      sel.addRange(r);
    }
    return sel.getRangeAt(0);
  }

  function execInEditor(cmd: string, arg?: string) {
    setTab('edit');
    requestAnimationFrame(() => {
      restoreEditorSelection();
      document.execCommand(cmd, false, arg);
      emitFromEditor();
    });
  }

  function wrapCodeInEditor() {
    const r = restoreEditorSelection();
    if (!r) return;
    const code = document.createElement('code');
    if (!r.collapsed) {
      code.appendChild(r.extractContents());
    } else {
      code.textContent = '代码';
    }
    r.insertNode(code);
    const next = document.createRange();
    next.selectNodeContents(code);
    const sel = window.getSelection();
    sel?.removeAllRanges();
    sel?.addRange(next);
    emitFromEditor();
  }

  function insertImageElements(items: SavedImageRef[]) {
    const r = restoreEditorSelection();
    if (!r) return;
    r.deleteContents();
    r.collapse(true);
    // 每张图包成独立块级 div，保证序列化回 Markdown 时每张图都独占一行，且末尾留一个可继续打字的空行
    const frag = document.createDocumentFragment();
    items.forEach((it) => {
      const line = document.createElement('div');
      line.appendChild(createImageElement(it.rel, it.dataUrl || '', it.alt));
      frag.appendChild(line);
    });
    const park = document.createElement('div');
    park.appendChild(document.createElement('br'));
    frag.appendChild(park);

    // 如果光标位于行内文本节点中，先退到所在块末尾插入，避免把块级 div 塞进文本节点中间报错
    const insertPos = document.createRange();
    if (r.startContainer.nodeType === Node.TEXT_NODE) {
      const p = r.startContainer.parentElement;
      insertPos.selectNodeContents(p || editorRef.current!);
      insertPos.collapse(false);
    } else {
      insertPos.setStart(r.startContainer, r.startOffset);
      insertPos.collapse(true);
    }
    insertPos.insertNode(frag);
    const caret = document.createRange();
    caret.selectNodeContents(park);
    caret.collapse(false);
    const sel = window.getSelection();
    sel?.removeAllRanges();
    sel?.addRange(caret);
    savedRangeRef.current = caret.cloneRange();
    emitFromEditor();
  }

  async function insertImageFiles(files: File[]) {
    const images = files.filter(isImageFile);
    if (!images.length) return;
    // 保存文件前先把当前光标选区存好（文件选择框会导致失焦）
    if (tab === 'edit') {
      const sel = window.getSelection();
      if (sel?.rangeCount && editorRef.current?.contains(sel.anchorNode)) savedRangeRef.current = sel.getRangeAt(0).cloneRange();
    }
    setImgBusy(true);
    try {
      const saved = await saveImageFilesLocally(images);
      if (tab === 'edit') {
        insertImageElements(saved);
      } else {
        const el = textareaRef.current;
        const s = el?.selectionStart ?? value.length;
        const e = el?.selectionEnd ?? s;
        const { next, caret } = insertImageSnippet(value, s, e, saved);
        lastEmittedRef.current = next;
        onChange(next);
        requestAnimationFrame(() => { el?.focus(); el?.setSelectionRange(caret, caret); });
      }
      pushToast(`已将 ${saved.length} 张图片保存到本地工作区 assets 文件夹`, 'success');
    } catch (err) {
      pushToast(`保存本地图片失败：${err instanceof Error ? err.message : String(err)}`, 'error');
    } finally {
      setImgBusy(false);
    }
  }

  // 源码模式下的传统包裹逻辑
  function applyWrapSource(kind: WrapKind) {
    const el = textareaRef.current;
    if (!el) return;
    const start = el.selectionStart;
    const end = el.selectionEnd;
    const selected = value.slice(start, end);
    const map: Record<WrapKind, [string, string, string]> = {
      bold: ['**', '**', '加粗文字'], italic: ['*', '*', '斜体文字'], code: ['`', '`', '代码'],
      link: ['[', '](https://)', '链接文字'], heading: ['### ', '', '小标题'], list: ['- ', '', '列表项'], task: ['- [ ] ', '', '待办事项'],
    };
    const [before, after, fallback] = map[kind];
    const core = selected || fallback;
    const next = value.slice(0, start) + before + core + after + value.slice(end);
    onChange(next);
    requestAnimationFrame(() => { el.focus(); el.setSelectionRange(start + before.length, start + before.length + core.length); });
  }

  function onTool(kind: WrapKind) {
    if (tab === 'source') { applyWrapSource(kind); return; }
    if (kind === 'bold') execInEditor('bold');
    if (kind === 'italic') execInEditor('italic');
    if (kind === 'list') execInEditor('insertUnorderedList');
    if (kind === 'code') { setTab('edit'); requestAnimationFrame(wrapCodeInEditor); }
    if (kind === 'heading') execInEditor('formatBlock', 'h5');
    if (kind === 'link') execInEditor('createLink', 'https://example.com');
    if (kind === 'task') {
      execInEditor('insertHTML', '<ul><li class="md-check-item"><span class="md-box" contenteditable="false"></span>待办事项</li></ul>');
    }
  }

  return (
    <div
      className={`md-editor-box ${dragOver ? 'md-drop-over' : ''}`}
      data-testid="md-desc-editor"
      onDragOver={(e) => {
        if (Array.from(e.dataTransfer?.types || []).includes('Files')) {
          e.preventDefault();
          e.dataTransfer.dropEffect = 'copy';
          setDragOver(true);
        }
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragOver(false);
      }}
      onDrop={(e) => {
        if (!e.dataTransfer?.files?.length) return;
        e.preventDefault();
        e.stopPropagation();
        setDragOver(false);
        void insertImageFiles(Array.from(e.dataTransfer.files).filter(isImageFile));
      }}
      onPaste={(e) => {
        // 源码模式也直接拦截图片粘贴，富文本模式下非图片内容做纯文本粘贴避免带入网页杂色样式
        const imgs = filesFromClipboardData(e.clipboardData);
        if (imgs.length) {
          e.preventDefault();
          void insertImageFiles(imgs);
          return;
        }
        if (tab === 'edit') {
          e.preventDefault();
          const text = e.clipboardData.getData('text/plain');
          restoreEditorSelection();
          document.execCommand('insertText', false, text);
          emitFromEditor();
        }
      }}
    >
      <div className="md-editor-bar">
        <div className="md-format-tools" role="group" aria-label="Markdown 快捷格式">
          <button type="button" title="加粗（Ctrl+B）" onMouseDown={(e) => e.preventDefault()} onClick={() => onTool('bold')}><Bold size={13} /></button>
          <button type="button" title="斜体（Ctrl+I）" onMouseDown={(e) => e.preventDefault()} onClick={() => onTool('italic')}><Italic size={13} /></button>
          <button type="button" title="小标题" onMouseDown={(e) => e.preventDefault()} onClick={() => onTool('heading')}><Heading3 size={13} /></button>
          <button type="button" title="行内代码" onMouseDown={(e) => e.preventDefault()} onClick={() => onTool('code')}><Code size={13} /></button>
          <button type="button" title="无序列表" onMouseDown={(e) => e.preventDefault()} onClick={() => onTool('list')}><List size={13} /></button>
          <button type="button" title="勾选项" onMouseDown={(e) => e.preventDefault()} onClick={() => onTool('task')}><SquareCheck size={13} /></button>
          <button type="button" title="插入链接（选中文字后点击）" onMouseDown={(e) => e.preventDefault()} onClick={() => onTool('link')}><Link2 size={13} /></button>
          <button
            type="button"
            className="md-insert-img-btn"
            data-testid="md-insert-image-btn"
            title={imgBusy ? '正在保存图片到本地 assets…' : '插入本地图片（支持多选；也可直接在编辑框里 Ctrl+V 粘贴截图）'}
            disabled={imgBusy}
            aria-label="插入本地图片"
            onMouseDown={(e) => {
              e.preventDefault();
              const sel = window.getSelection();
              if (tab === 'edit' && sel?.rangeCount && editorRef.current?.contains(sel.anchorNode)) savedRangeRef.current = sel.getRangeAt(0).cloneRange();
            }}
            onClick={() => fileInputRef.current?.click()}
          ><Image size={13} /></button>
        </div>
        <input
          ref={fileInputRef}
          type="file"
          accept="image/png,image/jpeg,image/gif,image/webp,image/bmp,image/svg+xml"
          multiple
          style={{ display: 'none' }}
          data-testid="md-image-file-input"
          onChange={(e) => {
            const files = Array.from(e.target.files || []);
            e.target.value = '';
            void insertImageFiles(files);
          }}
        />
        <div className="md-mode-tabs">
          <button type="button" className={tab === 'edit' ? 'active' : ''} onClick={() => setTab('edit')}><Eye size={12} />编辑</button>
          <button type="button" className={tab === 'source' ? 'active' : ''} onClick={() => setTab('source')}><Code2 size={12} />源码</button>
        </div>
      </div>

      {tab === 'edit' ? (
        <div
          ref={editorRef}
          className="md-rich-editor md-markdown-body"
          data-testid="md-rich-editor"
          contentEditable
          suppressContentEditableWarning
          role="textbox"
          aria-multiline="true"
          aria-label="任务描述富文本编辑器"
          data-placeholder="选填，支持 Markdown 排版与图片。直接 Ctrl+V 粘贴截图，或把图片拖进这里，即贴即显…"
          onInput={emitFromEditor}
          onCompositionStart={() => { composingRef.current = true; }}
          onCompositionEnd={() => { composingRef.current = false; emitFromEditor(); }}
          onKeyDown={(e) => {
            if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'b') { e.preventDefault(); onTool('bold'); }
            if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'i') { e.preventDefault(); onTool('italic'); }
          }}
          onClickCapture={(e) => {
            const target = e.target as HTMLElement;
            const box = target.closest?.('.md-box');
            if (box) {
              box.classList.toggle('on');
              box.textContent = box.classList.contains('on') ? '✓' : '';
              emitFromEditor();
              return;
            }
            const link = target.closest?.('a');
            if (link) e.preventDefault();
          }}
        />
      ) : (
        <textarea
          ref={textareaRef}
          className="note-textarea md-desc-textarea"
          data-testid="md-source-textarea"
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
            if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'b') { e.preventDefault(); applyWrapSource('bold'); }
          }}
          placeholder={'纯 Markdown 源码编辑（留空选填）：\n![图片描述](assets/xxx.png)\n**重点说明**、`命令/代码`\n- 列表项'}
        />
      )}
      <div className="md-editor-foot" data-testid="md-editor-foot">
        {dragOver ? '松开鼠标即可把图片插入当前光标处并显示' : tab === 'edit' ? '所见即所得 · 图片直接显示在编辑框里 · Ctrl+V 粘贴截图 / 拖入图片 / 点工具栏图片按钮 · 点选图片后按 Delete 删除 · Ctrl+Enter 保存' : 'Markdown 源码模式 · Ctrl+V 粘贴或拖入图片也会自动存到本地 assets · Ctrl+Enter 保存'}
      </div>
    </div>
  );
}
