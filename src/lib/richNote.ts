import { renderMarkdownHtml } from './markdownRender';

/** 把 Markdown 渲染成适合 contenteditable 所见即所得编辑的初始 HTML（勾选框方块设为不可直接编辑文本）。 */
export function prepareRichEditorHtml(md: string): string {
  if (!md || !md.trim()) return '';
  const doc = new DOMParser().parseFromString(renderMarkdownHtml(md), 'text/html');
  doc.querySelectorAll('.md-box').forEach((el) => el.setAttribute('contenteditable', 'false'));
  return doc.body.innerHTML;
}

function inlineToMd(node: Node, skipBox = false): string {
  if (node.nodeType === Node.TEXT_NODE) return (node.nodeValue || '').replace(/\u00a0/g, ' ').replace(/\r?\n/g, '');
  if (!(node instanceof HTMLElement)) return '';
  const tag = node.tagName;
  if (tag === 'BR') return '\n';
  if (skipBox && node.classList.contains('md-box')) return '';
  if (node.classList.contains('md-box')) return '';
  if (tag === 'IMG') {
    const src = node.getAttribute('data-md-src') || node.getAttribute('src') || '';
    if (!src || src.startsWith('data:')) return src.startsWith('data:') ? '[图片]' : '';
    const alt = (node.getAttribute('alt') || '图片').replace(/[\[\]]/g, '');
    return `![${alt}](${src})`;
  }
  const inner = () => Array.from(node.childNodes).map((c) => inlineToMd(c)).join('');
  if (tag === 'STRONG' || tag === 'B') { const v = inner().trim(); return v ? `**${inner()}**` : ''; }
  if (tag === 'EM' || tag === 'I') { const v = inner().trim(); return v ? `*${inner()}*` : ''; }
  if (tag === 'CODE') { const t = node.textContent || ''; return t ? `\`${t.replace(/`/g, "'")}\`` : ''; }
  if (tag === 'S' || tag === 'DEL' || tag === 'STRIKE') { const v = inner().trim(); return v ? `~~${inner()}~~` : ''; }
  if (tag === 'A') {
    const href = node.getAttribute('href') || '';
    if (/^https?:\/\//i.test(href)) return `[${inner() || href}](${href})`;
    return inner();
  }
  return Array.from(node.childNodes).map((c) => inlineToMd(c)).join('');
}

const BLOCK_TAGS = new Set(['P', 'DIV', 'UL', 'OL', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'PRE', 'BLOCKQUOTE', 'HR']);

function isInlineNode(n: Node): boolean {
  if (n.nodeType === Node.TEXT_NODE) return true;
  return n instanceof HTMLElement && !BLOCK_TAGS.has(n.tagName);
}

function serializeBlock(el: HTMLElement): string {
  const tag = el.tagName;
  if (tag === 'HR') return '---';
  if (tag === 'PRE') return `\`\`\`\n${(el.textContent || '').replace(/\n$/, '')}\n\`\`\``;
  if (tag === 'H1' || tag === 'H2' || tag === 'H4') return `## ${inlineChildren(el).trim()}`;
  if (tag === 'H3' || tag === 'H5' || tag === 'H6') return `### ${inlineChildren(el).trim()}`;
  if (tag === 'BLOCKQUOTE') {
    const t = inlineChildren(el).replace(/\n+$/, '').replace(/^\n+/, '');
    return (t || '').split('\n').map((l) => (l ? `> ${l}` : '>')).join('\n');
  }
  if (tag === 'UL' || tag === 'OL') {
    const items: string[] = [];
    Array.from(el.children).forEach((li, idx) => {
      if (!(li instanceof HTMLElement) || li.tagName !== 'LI') return;
      if (li.classList.contains('md-check-item') || li.querySelector(':scope > .md-box')) {
        const box = li.querySelector('.md-box');
        const checked = box?.classList.contains('on');
        items.push(`- [${checked ? 'x' : ' '}] ${inlineChildren(li, true).replace(/\n/g, ' ').trim()}`);
      } else if (tag === 'UL') {
        items.push(`- ${inlineChildren(li, true).replace(/\n/g, ' ').trim()}`);
      } else {
        items.push(`${idx + 1}. ${inlineChildren(li, true).replace(/\n/g, ' ').trim()}`);
      }
    });
    return items.join('\n');
  }
  // P / DIV：保留内部 <br> 换行，连续 <div> 子块递归按行展开
  const raw = inlineChildren(el);
  return raw.replace(/[ \t]+\n/g, '\n').replace(/\n+$/, '');
}

function inlineChildren(el: HTMLElement, skipBox = false): string {
  return Array.from(el.childNodes).map((c) => inlineToMd(c, skipBox)).join('');
}

/** 将 contenteditable 内的 DOM 反向序列化为纯 Markdown（图片一律写回本地相对路径）。 */
export function serializeRichEditorHtml(root: HTMLElement): string {
  const out: string[] = [];
  let inlineBuf: Node[] = [];
  const flushInline = () => {
    if (!inlineBuf.length) return;
    const parts: string[] = [];
    inlineBuf.forEach((n) => {
      if (n.nodeType === Node.TEXT_NODE) parts.push((n.nodeValue || '').replace(/\u00a0/g, ' ').replace(/\r?\n/g, ''));
      else if (n instanceof HTMLBRElement) parts.push('\n');
      else parts.push(inlineToMd(n));
    });
    out.push(parts.join('').replace(/\n+$/, ''));
    inlineBuf = [];
  };

  Array.from(root.childNodes).forEach((node) => {
    if (isInlineNode(node)) { inlineBuf.push(node); return; }
    flushInline();
    if (node instanceof HTMLElement) {
      // Chrome contenteditable 有时产出空的包装 div
      if (node.tagName === 'DIV' && node.querySelector('ul,ol,pre,blockquote,h4,h5,p')) {
        Array.from(node.children).forEach((sub) => { if (sub instanceof HTMLElement) out.push(serializeBlock(sub)); });
      } else {
        out.push(serializeBlock(node));
      }
    }
  });
  flushInline();

  return out.join('\n')
    .replace(/\u00a0/g, ' ')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/^\n+/, '')
    .replace(/\n+$/, '');
}

/** 构造一张图片对应的富文本节点（本地 data URL 即时显示，data-md-src 存相对路径供序列化写回）。 */
export function createImageElement(rel: string, dataUrl: string, alt: string): HTMLImageElement {
  const img = document.createElement('img');
  img.className = 'md-image';
  img.src = dataUrl || '';
  img.alt = alt || '图片';
  img.setAttribute('data-md-src', rel);
  return img;
}
