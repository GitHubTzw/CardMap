import { describe, expect, it } from 'vitest';
import { buildTaskBlock, normalizeRemindToken, parseQuickCapture, parseTaskLine, serializeTaskLine } from './markdown';
import { addMinutesLocal, atTimeOnDay, buildRemindPresets, dueReminders, formatRemindLabel, reminderKey } from './reminder';
import type { Task } from '../types';

describe('代码目前状态 + 星标 + 提醒时间的 Markdown 与提醒逻辑', () => {
  it('提醒时间规范化支持无补零、空格分隔、中文冒号，拒绝非法时间', () => {
    expect(normalizeRemindToken('2026-12-25T9:05')).toBe('2026-12-25T09:05');
    expect(normalizeRemindToken('2026-12-25 14:30')).toBe('2026-12-25T14:30');
    expect(normalizeRemindToken('2026-12-25_8：03')).toBe('2026-12-25T08:03');
    expect(normalizeRemindToken('2026-13-01T10:00')).toBeUndefined();
    expect(normalizeRemindToken('2026-12-25T25:00')).toBeUndefined();
  });

  it('⭐、⏰、代码:、+项目、#标签 混合行解析后标题纯净，序列化可逆且无重复 token', () => {
    const line = '- [/] ReaderAPI章节联调 ⏫ 代码:测试环境测试 ⭐ +ReaderAPI 📅2026-12-26 ⏰2026-12-26T9:30 #后端 ^t-cs01';
    const t = parseTaskLine(line, 0, 'inbox.md', ['  > 接口见 #联调文档']);
    expect(t.codeStage).toBe('testing');
    expect(t.starred).toBe(true);
    expect(t.remindAt).toBe('2026-12-26T09:30');
    expect(t.project).toBe('ReaderAPI');
    expect(t.due).toBe('2026-12-26');
    expect(t.tags).toEqual(['后端']);
    expect(t.title).toBe('ReaderAPI章节联调');

    const fullTask = { ...t, id: t.id!, indent: '', listName: 'inbox', noteRawLines: ['  > 接口见 #联调文档'] } as unknown as Task;
    const serialized = serializeTaskLine(fullTask, {});
    const re = parseTaskLine(serialized, 0, 'inbox.md');
    expect(re.codeStage).toBe('testing');
    expect(re.starred).toBe(true);
    expect(re.remindAt).toBe('2026-12-26T09:30');
    expect(serialized.match(/代码:/g)?.length).toBe(1);
    expect(serialized.match(/⭐/g)?.length).toBe(1);
    expect(serialized.match(/⏰/g)?.length).toBe(1);
    expect(serialized).not.toContain('  >'); // 任务行本身不含描述

    const cleared = serializeTaskLine(fullTask, { codeStage: null, starred: false, remindAt: null });
    expect(cleared).not.toContain('代码:');
    expect(cleared).not.toContain('⭐');
    expect(cleared).not.toContain('⏰');
    expect(parseTaskLine(cleared, 0, 'inbox.md').title).toBe('ReaderAPI章节联调');
  });

  it('手写中文别名（正式环境发布、测试环境测试）可识别，分隔符全角冒号也支持', () => {
    expect(parseTaskLine('- [ ] 上线正式包 代码:正式环境发布 ^t-cs02', 0, 'inbox.md').codeStage).toBe('released');
    expect(parseTaskLine('- [ ] 提测回归 代码：测试环境测试 ^t-cs03', 0, 'inbox.md').codeStage).toBe('testing');
    expect(parseTaskLine('- [ ] 预发环境验证 代码:预发验证 🔁 every week ^t-cs04', 0, 'inbox.md').extraTokens).toEqual(['🔁', 'every', 'week']);
  });

  it('新建任务块同时携带星标、提醒、代码状态，快速捕获支持显式 代码:xxx', () => {
    const block = buildTaskBlock({ title: '发布 ReaderAPI v1.2', codeStage: 'ready', starred: true, remindAt: '2026-12-25 16:20' }, 't-new01');
    expect(block[0]).toContain('⏰2026-12-25T16:20');
    expect(block[0]).toContain('⭐');
    expect(block[0]).toContain('代码:待发布');
    const parsed = parseQuickCapture('代码:预发验证 明天完成预发验收');
    expect(parsed.codeStage).toBe('staging');
    expect(parsed.due).toBeTruthy();
    expect(parsed.title).not.toContain('代码:');
  });

  it('提醒预设与文案：傍晚后自动把今晚换成明晚，截止日预设避免重复或过去时间', () => {
    const morning = new Date(2026, 11, 25, 10, 0, 0);
    const evening = new Date(2026, 11, 25, 20, 0, 0);
    const pm = buildRemindPresets(undefined, morning);
    expect(pm.find((x) => x.key === 'eve')?.label).toBe('今晚 19:00');
    const pe = buildRemindPresets('2026-12-27', evening);
    expect(pe.find((x) => x.key === 'eve')?.label).toBe('明晚 19:00');
    expect(pe.find((x) => x.key === 'due')?.value).toBe('2026-12-27T09:00');
    const pDup = buildRemindPresets('2026-12-26', evening);
    expect(pDup.filter((x) => x.value === '2026-12-26T09:00').length).toBe(1);
    expect(new Set(pe.map((x) => x.value)).size).toBe(pe.length);
    expect(addMinutesLocal(10, morning)).toBe('2026-12-25T10:10');
    expect(atTimeOnDay(1, 9, 0, morning)).toBe('2026-12-26T09:00');
    expect(formatRemindLabel('2026-12-25T14:30', morning)).toBe('今天 14:30');
    expect(formatRemindLabel('2026-12-26T09:00', morning)).toBe('明天 09:00');
    expect(formatRemindLabel('2026-12-29T08:00', morning)).toBe('12-29 08:00');
  });

  it('到点提醒筛选：跳过已完成、未来时间、已触发过同一时间点，并尊重总开关', () => {
    const now = new Date(2026, 11, 25, 12, 0, 0);
    const mk = (id: string, remindAt: string | undefined, status: Task['status'] = 'todo'): Task => ({
      id, file: 'inbox.md', line: 1, endLine: 2, rawLine: '', rawLines: [''], title: `任务${id}`, status, priority: 'none', tags: [], note: '', noteRawLines: [], extraTokens: [], indent: '', listName: 'inbox', remindAt,
    });
    const tasks = [
      mk('a', '2026-12-25T11:50'),
      mk('b', '2026-12-25T11:55', 'done'),
      mk('c', '2026-12-25T12:10'),
      mk('d', '2026-12-25T11:00'),
      mk('e', undefined),
    ];
    const fired = new Set([reminderKey(tasks[3])]);
    const due = dueReminders(tasks, fired, now, true);
    expect(due.map((t) => t.id)).toEqual(['a']);
    expect(dueReminders(tasks, fired, now, false)).toEqual([]);
  });
});
