import { describe, expect, it } from 'vitest';
import {
  applyLineOpsPure, buildTaskBlock, parseTaskLine, plainNotePreview, serializeNoteLines, splitContentLines,
} from './markdown';
import { renderMarkdownHtml } from './markdownRender';
import { insertImageSnippet, isImageFile } from './noteImages';

const MD_NOTE = [
  '### 联调背景',
  '',
  '对接 **ReaderAPI** 与 `POST /book` 接口，详见 [接口文档](https://example.com/api)。',
  '- 第一组参数',
  '  - 缩进子项保留层级',
  '- [x] 已确认鉴权方式',
  '',
  '```ts',
  'const cfg = { timeout: 30, retry: 2 };',
  'if (!cfg.retry) return;',
  '```',
].join('\n');

describe('任务 Markdown 描述（选填 note）', () => {
  it('Markdown 描述序列化为 2 空格缩进引用行，段落空行与内部缩进完整保留', () => {
    const lines = serializeNoteLines(MD_NOTE);
    expect(lines[0]).toBe('  > ### 联调背景');
    expect(lines[1]).toBe('  >');
    expect(lines.some((l) => l === '  >   - 缩进子项保留层级')).toBe(true);
    expect(lines[lines.length - 1]).toBe('  > ```');

    const block = buildTaskBlock({ title: '接入书籍接口' }, 't-desc01');
    const full = buildTaskBlock({ title: '接入书籍接口', note: MD_NOTE }, 't-desc01');
    const parsed = parseTaskLine(full[0], 0, 'inbox.md', full.slice(1))!;
    expect(parsed.note).toBe(MD_NOTE);
    expect(parsed.endLine).toBe(1 + block.length + lines.length - 1);
  });

  it('描述选填：留空时不生成任何引用行，清空描述只删本卡描述行不动其他段落', () => {
    expect(serializeNoteLines('   \n  ')).toEqual([]);
    const emptyBlock = buildTaskBlock({ title: '无描述任务' }, 't-empty1');
    expect(emptyBlock).toHaveLength(1);

    const withNote = buildTaskBlock({ title: '有描述任务', note: MD_NOTE }, 't-note2');
    const content = ['# 收件箱', '', ...withNote, '', '## 备注', '这一段是用户手写的备注，绝不能动。', ''].join('\r\n');
    const t = parseTaskLine(splitContentLines(content)[2], 2, 'inbox.md', splitContentLines(content).slice(3))!;
    expect(t.endLine).toBe(2 + withNote.length);
    const next = applyLineOpsPure(content, [{ start: t.line, end: t.endLine, expected: t.rawLines, replacement: [t.rawLine] }]);
    expect(next).toBe(['# 收件箱', '', t.rawLine, '', '## 备注', '这一段是用户手写的备注，绝不能动。', ''].join('\r\n'));
  });

  it('卡片预览摘要去掉 Markdown 标记并压成单行，便于截断显示', () => {
    const preview = plainNotePreview(MD_NOTE);
    expect(preview).not.toContain('###');
    expect(preview).not.toContain('**');
    expect(preview).not.toContain('```');
    expect(preview).toContain('ReaderAPI');
    expect(preview).toContain('接口文档');
    expect(preview).not.toContain('\n');
  });

  it('Markdown 预览渲染加粗/代码/列表/代码块，并拦截 HTML 注入和危险链接', () => {
    const html = renderMarkdownHtml(`${MD_NOTE}\n<script>alert(1)</script>\n<img src=x onerror="alert(1)">\n[危险](javascript:alert(1))`);
    expect(html).toContain('<strong>ReaderAPI</strong>');
    expect(html).toContain('<code>POST /book</code>');
    expect(html).toContain('<pre><code>');
    expect(html).toContain('md-check-item');
    expect(html).not.toContain('<script>');
    expect(html).not.toContain('<img src=x');
    expect(html).not.toContain('href="javascript:');
  });

  it('支持本地相对路径与 https 图片，拦截危险协议与 HTML 注入图片', () => {
    const html = renderMarkdownHtml([
      '![界面截图](assets/20261229-界面截图.png)',
      '![官网图](https://example.com/a.png)',
      '![坏协议](javascript:alert(1))',
      '![逃逸](../outside.png)',
      '<img src=x onerror=alert(1)>',
    ].join('\n'));
    expect(html).toContain('src="assets/20261229-界面截图.png"');
    expect(html).toContain('src="https://example.com/a.png"');
    expect(html).toContain('class="md-image"');
    expect(html).not.toContain('src="javascript:');
    expect(html).not.toContain('../outside.png');
    expect(html).not.toContain('<img src=x');
  });

  it('卡片摘要中的图片语法显示为友好的 [图片] 占位，不泄露 assets 路径', () => {
    const p = plainNotePreview('看这里：\n![登录报错截图](assets/20261229120000-shot.png)\n其余说明');
    expect(p).toContain('[图片：登录报错截图]');
    expect(p).not.toContain('assets/');
    expect(p).not.toContain('![');
  });

  it('图片插入片段自动补齐换行，返回正确光标位置；图片类型识别覆盖常见格式', () => {
    const { next, caret } = insertImageSnippet('前文文字', 4, 4, [{ rel: 'assets/a.png', alt: '图1' }]);
    expect(next).toBe('前文文字\n![图1](assets/a.png)');
    expect(next[caret]).toBeUndefined();
    expect(isImageFile(new File(['x'], 'demo.WEBP', { type: '' }))).toBe(true);
    expect(isImageFile(new File(['x'], 'note.md', { type: 'text/markdown' }))).toBe(false);
  });
});
