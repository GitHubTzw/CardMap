import { describe, expect, it } from 'vitest';
import Fuse from 'fuse.js';
import { buildTemplate, fromJsonCanvas, makeEdge, toJsonCanvas } from './canvas';
import { parseTasksFromFiles } from './markdown';
import type { Task } from '../types';

describe('JSON Canvas 双向转换与搜索性能', () => {
  it('任务只引用块 ID，重开后坐标、连线、标签与未知字段完整还原', () => {
    const md = '- [ ] 写 CardMap 文档 📅2026-12-25 ⏫ #文档 ^t-8f3a\n';
    const tasks = parseTasksFromFiles([{ path: 'lists/工作.md', content: md }]).tasks;
    const map = new Map<string, Task>(tasks.map((t) => [t.id, t]));
    const raw = JSON.stringify({
      nodes: [
        { id: 'n1', type: 'file', file: 'old/路径.md', subpath: '#^t-8f3a', x: 10, y: 20, width: 240, height: 96, customProp: 'keep-me' },
        { id: 'n2', type: 'text', text: '先确认字段', x: 320, y: -60, width: 220, height: 80, color: '4' },
        { id: 'g1', type: 'group', label: '周一到周三', x: -40, y: -120, width: 640, height: 400 },
      ],
      edges: [{ id: 'e1', fromNode: 'n1', toNode: 'n2', label: '依赖', style: 'dashed', toEnd: 'arrow' }],
    });
    const loaded = fromJsonCanvas(raw);
    expect(loaded.nodes).toHaveLength(3);
    const taskNode = loaded.nodes.find((n) => n.type === 'task')!;
    expect(taskNode.data.taskId).toBe('t-8f3a');
    taskNode.position.x = 99;
    const out = toJsonCanvas(loaded.nodes, loaded.edges, map);
    const parsed = JSON.parse(out);
    // 即使任务被剪切到另一文件，引用 file 跟随最新位置、块 ID 不变
    expect(parsed.nodes.find((n: { id: string }) => n.id === taskNode.id)).toMatchObject({ type: 'file', file: 'lists/工作.md', subpath: '#^t-8f3a', x: 99, customProp: 'keep-me' });
    expect(parsed.edges[0]).toMatchObject({ fromNode: taskNode.id, label: '依赖', style: 'dashed' });

    const reopened = fromJsonCanvas(out);
    expect(reopened.nodes.find((n) => n.id === taskNode.id)?.position.x).toBe(99);
    expect(reopened.edges[0].label).toBe('依赖');
    expect(reopened.edges[0].data?.dashed).toBe(true);
  });

  it('新建连线按 JSON Canvas 规范写入小写 fromSide/toSide 并能重开还原', () => {
    const raw = JSON.stringify({ nodes: [
      { id: 'a', type: 'text', text: 'A', x: 0, y: 0, width: 200, height: 100 },
      { id: 'b', type: 'text', text: 'B', x: 320, y: 0, width: 200, height: 100 },
    ], edges: [] });
    const loaded = fromJsonCanvas(raw);
    const edge = { ...makeEdge('a', 'b', '下一步', false, 'right', 'left'), selected: true };
    const out = JSON.parse(toJsonCanvas(loaded.nodes, [edge], new Map()));
    expect(out.edges[0]).toMatchObject({ fromNode: 'a', toNode: 'b', fromSide: 'right', toSide: 'left', label: '下一步' });
    const reopened = fromJsonCanvas(JSON.stringify(out));
    expect(reopened.edges[0]).toMatchObject({ sourceHandle: 'right', targetHandle: 'left', label: '下一步' });
  });

  it('项目模板连线指向任务卡而非便签，周计划分组框不压任务标题', () => {
    const tasks = ['t1', 't2', 't3', 't4'].map((id, i) => ({ id, title: `任务${i}`, file: 'inbox.md', listName: 'inbox', status: 'todo', priority: 'none', tags: [], note: '', rawLine: '', rawLines: [], line: 1, endLine: 1, noteRawLines: [], extraTokens: [], indent: '', completionDate: undefined, due: undefined, hasBlockId: true })) as Task[];
    const proj = buildTemplate('project', tasks);
    const nodeMap = new Map(proj.nodes.map((n) => [n.id, n]));
    for (const e of proj.edges) {
      expect(nodeMap.get(e.source)?.type).toBe('task');
      expect(nodeMap.get(e.target)?.type).toBe('task');
      expect(e.sourceHandle).toBe('right');
    }
    const week = buildTemplate('week', tasks);
    const groups = week.nodes.filter((n) => n.type === 'groupBox');
    expect(groups).toHaveLength(3);
    for (const n of week.nodes.filter((x) => x.type === 'task')) {
      const g = groups.find((gr) => Math.abs(gr.position.x + 18 - n.position.x) < 1)!;
      expect(n.position.y).toBeGreaterThan(g.position.y);
    }
  });

  it('5000 条任务索引与搜索在 300ms 内完成', () => {
    const tasks = Array.from({ length: 5000 }, (_, i) => ({
      id: `t-${i}`, title: i === 3777 ? '给王工回邮件并提交周报' : `普通项目任务 ${i} 优化模块`, tags: i % 3 === 0 ? ['工作'] : ['生活'],
      note: '本地 Markdown 数据', listName: '工作', file: 'lists/工作.md', status: 'todo', priority: 'none',
    })) as unknown as Task[];
    const t0 = performance.now();
    const fuse = new Fuse(tasks, { keys: ['title', 'tags', 'note'], threshold: 0.32, ignoreLocation: true });
    const results = fuse.search('周报');
    const elapsed = performance.now() - t0;
    expect(results.length).toBeGreaterThan(0);
    expect(elapsed).toBeLessThan(300);
    console.log(`5000 任务 Fuse 搜索耗时：${elapsed.toFixed(1)}ms`);
  });
});
