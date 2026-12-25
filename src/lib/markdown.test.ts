import { describe, expect, it } from 'vitest';
import {
  applyLineOpsPure, findInsertionIndex, parseQuickCapture, parseTaskLine,
  parseTasksFromFiles, serializeTaskLine, splitContentLines, todayStr,
} from './markdown';

describe('Markdown 任务解析与行级写回', () => {
  it('解析 Obsidian Tasks 兼容字段、中文标签与缩进备注', () => {
    const line = '- [/] 跟王工确认接口字段，别改原意 📅2026-12-26 🔼 #联调 #接口 ^t-2c71';
    const t = parseTaskLine(line, 2, 'lists/工作.md', ['  > 第一条备注：确认字段类型', '  > 第二条备注：含中文，标点！', '## 备注'])!;
    expect(t.status).toBe('doing');
    expect(t.due).toBe('2026-12-26');
    expect(t.priority).toBe('medium');
    expect(t.tags).toEqual(['联调', '接口']);
    expect(t.title).toBe('跟王工确认接口字段，别改原意');
    expect(t.note).toBe('第一条备注：确认字段类型\n第二条备注：含中文，标点！');
    expect(t.endLine).toBe(5);
    expect(t.id).toBe('t-2c71');
    expect(t.hasBlockId).toBe(true);
  });

  it('支持 [/] [-] [x] 四状态并保留未知字段与尾随空格', () => {
    const original = '- [-] 手工插字段 #先 #后  ⏳2026-12-30 ^t-1234  \r\n用户手写尾行\r\n';
    const content = `# 工作\r\n\r\n${original}\r\n## 备注\r\n绝不能动的原文段落。\r\n`;
    const lines = splitContentLines(content);
    const t = parseTaskLine(lines[2], 2, 'lists/工作.md', lines.slice(3))!;
    expect(t.status).toBe('blocked');
    const nextLine = serializeTaskLine({ ...t, id: t.id! }, { status: 'doing', priority: 'high' });
    expect(nextLine).toContain('- [/]');
    expect(nextLine).toContain('⏳2026-12-30');
    expect(nextLine).toContain('#先 #后');
    expect(nextLine).toContain('^t-1234');
    const next = applyLineOpsPure(content, [{ start: 2, end: 2 + t.rawLines.length, expected: t.rawLines, replacement: [nextLine] }]);
    const beforeLines = content.split('\r\n');
    const afterLines = next.split('\r\n');
    expect(afterLines[0]).toBe(beforeLines[0]);
    expect(afterLines[1]).toBe(beforeLines[1]);
    expect(afterLines[4]).toBe(beforeLines[4]);
    expect(afterLines[5]).toBe(beforeLines[5]);
    expect(afterLines[6]).toBe(beforeLines[6]);
  });

  it('只改受影响行并保持 LF、BOM、无末尾换行', () => {
    const content = '\uFEFF# T\n- [ ] 甲 ^t-0001\n说明段落\n- [ ] 乙 ^t-0002  ';
    const { tasks } = parseTasksFromFiles([{ path: 'inbox.md', content }]);
    const t2 = tasks.find((t) => t.title === '乙')!;
    const nextLine = serializeTaskLine(t2, { status: 'done' });
    const out = applyLineOpsPure(content, [{ start: t2.line, end: t2.endLine, expected: t2.rawLines, replacement: [nextLine] }]);
    expect(out.startsWith('\uFEFF')).toBe(true);
    expect(out).toBe(`\uFEFF# T\n- [ ] 甲 ^t-0001\n说明段落\n- [x] 乙 ✅${todayStr()} ^t-0002`);
  });

  it('缺少块 ID 自动补齐，重复块 ID 去重', () => {
    const content = '- [ ] 没有 ID\n- [ ] 同 ID ^t-ab12\n- [ ] 重复 ID ^t-ab12\n';
    const first = parseTasksFromFiles([{ path: 'inbox.md', content }]);
    expect(first.missingIds.get('inbox.md')).toHaveLength(2);
    const fixed = applyLineOpsPure(content, first.missingIds.get('inbox.md')!);
    const second = parseTasksFromFiles([{ path: 'inbox.md', content: fixed }]);
    expect(second.missingIds.size).toBe(0);
    expect(new Set(second.tasks.map((t) => t.id)).size).toBe(3);
    expect(second.tasks[1].id).toBe('t-ab12');
  });

  it('冲突的旧行号/旧内容拒绝覆盖', () => {
    const before = '- [ ] 旧行 ^t-0001\r\n手写备注';
    expect(() => applyLineOpsPure(before, [{ start: 0, end: 1, expected: ['- [ ] 外部已改 ^t-0001'], replacement: ['- [x] 覆盖'] }])).toThrow();
    expect(before).toBe('- [ ] 旧行 ^t-0001\r\n手写备注');
  });

  it('插入位置在已有任务块之后、备注章节之前', () => {
    const content = '# 工作\n\n- [ ] 第一条 ^t-0001\n  > 它的备注\n\n## 备注\n自由段落';
    const { tasks } = parseTasksFromFiles([{ path: 'lists/工作.md', content }]);
    expect(findInsertionIndex(content, tasks)).toBe(4);
  });
});

describe('自然语言快速捕获', () => {
  const base = new Date(2026, 11, 24, 10, 0, 0); // 2026-12-24 周四

  it('明天下午交周报 -> 明日截止且去掉时间前缀', () => {
    const r = parseQuickCapture('明天下午交周报', base);
    expect(r).toMatchObject({ title: '交周报', due: '2026-12-25' });
  });

  it('周五前给王工回邮件 -> 本周五并保留正文', () => {
    const r = parseQuickCapture('周五前给王工回邮件 #工作', base);
    expect(r.title).toBe('给王工回邮件');
    expect(r.due).toBe('2026-12-25');
    expect(r.tags).toEqual(['工作']);
  });

  it('支持下周一、大后天、指定月日与内嵌优先级', () => {
    expect(parseQuickCapture('下周一交方案', base)).toMatchObject({ title: '交方案', due: '2026-12-28' });
    expect(parseQuickCapture('大后天交材料', base).due).toBe('2026-12-27');
    expect(parseQuickCapture('12月30日买礼物 🔽', base)).toMatchObject({ title: '买礼物', due: '2026-12-30', priority: 'low' });
  });

  it('纯文本无日期时不强行加日期', () => {
    const r = parseQuickCapture('整理书架上本季度的纸质书', base);
    expect(r.due).toBeUndefined();
    expect(r.title).toBe('整理书架上本季度的纸质书');
  });
});
