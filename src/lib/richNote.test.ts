// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { createImageElement, prepareRichEditorHtml, serializeRichEditorHtml } from './richNote';
import { renderMarkdownHtml } from './markdownRender';

describe('所见即所得富文本描述与 Markdown 双向转换', () => {
  it('复杂 Markdown 渲染进富文本再序列化回 Markdown 不丢结构且幂等', () => {
    const md = [
      '### 背景说明',
      '对接 **核心接口** 与 `POST /task`，参考 [文档](https://example.com/doc)',
      '- 普通列表项',
      '- [x] 已完成项',
      '- [ ] 未完成项',
      '',
      '```ts',
      'const a = 1;',
      '```',
      '![架构图](assets/arch.png)',
    ].join('\n');
    const host = document.createElement('div');
    host.innerHTML = prepareRichEditorHtml(md);
    const back = serializeRichEditorHtml(host);
    expect(back).toContain('**核心接口**');
    expect(back).toContain('`POST /task`');
    expect(back).toContain('[文档](https://example.com/doc)');
    expect(back).toContain('- [x] 已完成项');
    expect(back).toContain('- [ ] 未完成项');
    expect(back).toContain('```\nconst a = 1;\n```');
    expect(back).toContain('![架构图](assets/arch.png)');
    // 再次渲染并转回，结果幂等稳定
    const host2 = document.createElement('div');
    host2.innerHTML = prepareRichEditorHtml(back);
    expect(serializeRichEditorHtml(host2)).toBe(back);
    expect(renderMarkdownHtml(back)).toContain('<pre><code>');
  });

  it('富文本里图片已解析成 data URL 显示时，仍通过 data-md-src 写回本地相对路径', () => {
    const host = document.createElement('div');
    host.appendChild(document.createTextNode('前面一段'));
    const img = createImageElement('assets/2026-test.png', 'data:image/png;base64,AAAA', '报错截图');
    host.appendChild(img);
    host.appendChild(document.createElement('br'));
    host.appendChild(document.createTextNode('图片后面的补充文字'));
    const out = serializeRichEditorHtml(host);
    expect(out).toBe('前面一段![报错截图](assets/2026-test.png)\n图片后面的补充文字');
    expect(out).not.toContain('base64');
  });

  it('富文本里勾选方块切换 on 类后，序列化同步改变 [x]/[ ]', () => {
    const host = document.createElement('div');
    host.innerHTML = prepareRichEditorHtml('- [ ] 子任务A');
    expect(serializeRichEditorHtml(host)).toBe('- [ ] 子任务A');
    const box = host.querySelector('.md-box')!;
    box.classList.add('on');
    box.textContent = '✓';
    expect(serializeRichEditorHtml(host)).toBe('- [x] 子任务A');
  });

  it('连续多个块级图片容器与尾部空行序列化为每张图独占一行且无残留空行', () => {
    const host = document.createElement('div');
    host.innerHTML = `<div><img class="md-image" data-md-src="assets/1.png" src="data:image/png;base64,AAA" alt="一"></div><div><img class="md-image" data-md-src="assets/2.png" src="data:image/png;base64,BBB" alt="二"></div><div><br></div>`;
    expect(serializeRichEditorHtml(host)).toBe('![一](assets/1.png)\n![二](assets/2.png)');
  });
});
