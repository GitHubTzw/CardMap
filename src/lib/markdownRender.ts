/** 轻量、离线、防 XSS 的 Markdown 渲染器（专用于任务描述预览）。 */

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function isSafeImageUrl(url: string): boolean {
  const u = url.trim();
  if (/^https?:\/\//i.test(u)) return true;
  if (/^data:image\/(?:png|jpeg|jpg|gif|webp|bmp);base64,/i.test(u)) return true;
  // 工作区内的相对路径（如 assets/xxx.png），禁止绝对路径、盘符、协议和 .. 目录逃逸
  if (!u || u.startsWith('/') || u.startsWith('\\') || u.includes('\\')) return false;
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(u)) return false;
  return u.split('/').every((seg) => seg !== '..' && seg !== '.');
}

function inlineMd(raw: string): string {
  let s = escapeHtml(raw);
  const codes: string[] = [];
  // 先把行内代码摘出来，避免内部星号被当成加粗/斜体
  s = s.replace(/`([^`]+)`/g, (_m, code: string) => {
    codes.push(`<code>${code}</code>`);
    return `\u0000C${codes.length - 1}\u0000`;
  });
  // 图片语法放在普通链接之前处理，避免留下前缀 !
  s = s.replace(/!\[([^\]]*)\]\(([^)\s]+)(?:\s+&quot;[^&]*&quot;)?\)/g, (_m, alt: string, url: string) => {
    const safeUrl = url.replace(/&quot;/g, '');
    if (isSafeImageUrl(safeUrl)) {
      return `<img class="md-image" src="${safeUrl}" alt="${alt || '图片'}" title="${alt ? `${alt}（点击放大）` : '点击放大'}" loading="lazy">`;
    }
    return alt ? `[${alt}]` : '';
  });
  s = s.replace(/\[([^\]]+)\]\(([^)\s]+)(?:\s+&quot;[^&]*&quot;)?\)/g, (_m, label: string, url: string) => {
    const safeUrl = url.replace(/&quot;/g, '');
    if (/^(https?:\/\/|mailto:)/i.test(safeUrl)) {
      return `<a href="${safeUrl}" target="_blank" rel="noopener noreferrer">${label}</a>`;
    }
    return label;
  });
  s = s.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  s = s.replace(/__([^_]+)__/g, '<strong>$1</strong>');
  s = s.replace(/(^|[^*])\*([^*\n]+)\*/g, '$1<em>$2</em>');
  s = s.replace(/~~([^~]+)~~/g, '<del>$1</del>');
  s = s.replace(/\u0000C(\d+)\u0000/g, (_m, i: string) => codes[Number(i)] ?? '');
  return s;
}

export function renderMarkdownHtml(md: string): string {
  if (!md || !md.trim()) return '';
  const lines = md.replace(/\r\n?/g, '\n').split('\n');
  const out: string[] = [];
  let i = 0;
  let listType: 'ul' | 'ol' | null = null;

  const closeList = () => {
    if (listType) { out.push(`</${listType}>`); listType = null; }
  };

  while (i < lines.length) {
    const line = lines[i];
    if (/^```/.test(line.trim())) {
      closeList();
      const buf: string[] = [];
      i++;
      while (i < lines.length && !/^```\s*$/.test(lines[i].trim())) { buf.push(lines[i]); i++; }
      i++; // skip closing fence if present
      out.push(`<pre><code>${escapeHtml(buf.join('\n'))}</code></pre>`);
      continue;
    }
    if (!line.trim()) { closeList(); i++; continue; }

    const h = line.match(/^(#{1,4})\s+(.+)$/);
    if (h) {
      closeList();
      const tag = h[1].length <= 2 ? 'h4' : 'h5';
      out.push(`<${tag}>${inlineMd(h[2])}</${tag}>`);
      i++; continue;
    }
    if (/^\s*(?:---|\*\*\*)\s*$/.test(line)) { closeList(); out.push('<hr>'); i++; continue; }

    const ul = line.match(/^\s*[-*+]\s+(.*)$/);
    if (ul) {
      if (listType !== 'ul') { closeList(); out.push('<ul>'); listType = 'ul'; }
      const body = ul[1];
      const taskItem = body.match(/^\[([ xX])\]\s+(.*)$/);
      if (taskItem) {
        out.push(`<li class="md-check-item"><span class="md-box ${taskItem[1].toLowerCase() === 'x' ? 'on' : ''}">${taskItem[1].toLowerCase() === 'x' ? '✓' : ''}</span>${inlineMd(taskItem[2])}</li>`);
      } else {
        const sub = /^\s{2,}/.test(line);
        out.push(sub ? `<li class="md-sub-li">${inlineMd(body)}</li>` : `<li>${inlineMd(body)}</li>`);
      }
      i++; continue;
    }

    const ol = line.match(/^\s*\d+\.\s+(.+)$/);
    if (ol) {
      if (listType !== 'ol') { closeList(); out.push('<ol>'); listType = 'ol'; }
      out.push(`<li>${inlineMd(ol[1])}</li>`);
      i++; continue;
    }

    const quote = line.match(/^\s*&gt;\s?(.*)$/) || line.match(/^\s*>\s?(.*)$/);
    if (quote) {
      closeList();
      out.push(`<blockquote>${inlineMd(quote[1])}</blockquote>`);
      i++; continue;
    }

    closeList();
    // 连续普通行合并为一个段落，行间保留换行
    const para: string[] = [line];
    i++;
    while (
      i < lines.length &&
      lines[i].trim() &&
      !/^```/.test(lines[i].trim()) &&
      !/^(#{1,4})\s+/.test(lines[i]) &&
      !/^\s*([-*+]|\d+\.)\s+/.test(lines[i]) &&
      !/^\s*>\s?/.test(lines[i])
    ) { para.push(lines[i]); i++; }
    out.push(`<p>${para.map((p) => inlineMd(p)).join('<br>')}</p>`);
  }
  closeList();
  return out.join('');
}
