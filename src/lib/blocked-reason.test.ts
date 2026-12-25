import { describe, expect, it } from 'vitest';
import { applyLineOpsPure, buildTaskBlock, parseTasksFromFiles, serializeBlockedReasonLines, taskBlockExtraLines } from './markdown';

describe('受阻原因 Markdown 存储与剥离', () => {
  it('受阻原因从 note 中剥离，但物理行范围 rawLines/endLine 完整包含原因行', () => {
    const content = [
      '# 收件箱', '',
      '- [-] 章节启用接口联调 ^t-aa01',
      '  > 🚫 受阻原因：等待后端接口联调',
      '  > 这里是我的普通 Markdown 描述',
      '  > 第二行描述',
      '',
      '## 备注', '用户备注不动',
    ].join('\r\n');
    const { tasks } = parseTasksFromFiles([{ path: 'inbox.md', content }]);
    const t = tasks[0];
    expect(t.status).toBe('blocked');
    expect(t.blockedReason).toBe('等待后端接口联调');
    expect(t.note).toBe('这里是我的普通 Markdown 描述\n第二行描述');
    expect(t.noteRawLines).toHaveLength(2);
    expect(t.rawLines).toHaveLength(4);
    expect(t.endLine - t.line).toBe(4);
    expect(t.rawLines[1]).toBe('  > 🚫 受阻原因：等待后端接口联调');
  });

  it('更新受阻原因并随后移出受阻时自动清理原因行且不碰描述行', () => {
    const content = [
      '- [-] 卡片A ^t-bb01',
      '  > 🚫 受阻原因：旧原因',
      '  > 用户描述保留',
    ].join('\n');
    const t = parseTasksFromFiles([{ path: 'inbox.md', content }]).tasks[0];

    // 1. 改原因
    const next1 = applyLineOpsPure(content, [{ start: t.line, end: t.endLine, expected: t.rawLines, replacement: [t.rawLine, ...taskBlockExtraLines(t, { blockedReason: '  等待客户\n确认方案  ' })] }]);
    const t1 = parseTasksFromFiles([{ path: 'inbox.md', content: next1 }]).tasks[0];
    expect(t1.blockedReason).toBe('等待客户 确认方案');
    expect(t1.note).toBe('用户描述保留');
    expect(next1).toContain('🚫 受阻原因：等待客户 确认方案');

    // 2. 离开受阻到进行中 -> 原因行消失、描述仍在
    const next2 = applyLineOpsPure(next1, [{ start: t1.line, end: t1.endLine, expected: t1.rawLines, replacement: [t1.rawLine.replace('- [-]', '- [/]'), ...taskBlockExtraLines(t1, { status: 'doing' })] }]);
    expect(next2).not.toContain('受阻原因');
    expect(next2).toContain('  > 用户描述保留');
    const t2 = parseTasksFromFiles([{ path: 'inbox.md', content: next2 }]).tasks[0];
    expect(t2.blockedReason).toBeUndefined();
    expect(t2.note).toBe('用户描述保留');
  });

  it('非受阻状态即使外部手写原因行也不作为活跃原因显示', () => {
    const content = ['- [ ] 待办但带了历史原因行 ^t-cc01', '  > 🚫 受阻原因：历史遗留'].join('\n');
    const t = parseTasksFromFiles([{ path: 'inbox.md', content }]).tasks[0];
    expect(t.blockedReason).toBeUndefined();
    expect(t.rawLines).toHaveLength(2);
  });

  it('新建受阻卡片带原因与空原因两种块构造都正确', () => {
    const b1 = buildTaskBlock({ title: '受阻卡', status: 'blocked', blockedReason: '权限审批中' }, 't-dd01');
    expect(b1[0]).toBe('- [-] 受阻卡 ^t-dd01');
    expect(b1[1]).toBe('  > 🚫 受阻原因：权限审批中');
    expect(serializeBlockedReasonLines('')).toEqual([]);
    expect(serializeBlockedReasonLines(null)).toEqual([]);
  });
});
