import { MarkerType, type Edge, type Node } from '@xyflow/react';
import type { Task } from '../types';

export type CanvasNode = Node<Record<string, unknown>>;

export const NOTE_COLORS: Record<string, { bg: string; border: string; accent: string; name: string }> = {
  '1': { bg: '#fff1f2', border: '#fecdd3', accent: '#e11d48', name: '玫瑰粉' },
  '2': { bg: '#fff4e8', border: '#fed7aa', accent: '#ea580c', name: '暖橙' },
  '3': { bg: '#fff9db', border: '#fde68a', accent: '#ca8a04', name: '柠檬黄' },
  '4': { bg: '#ecfdf3', border: '#bbf7d0', accent: '#16a34a', name: '薄荷绿' },
  '5': { bg: '#eef8ff', border: '#bae6fd', accent: '#0284c7', name: '天空蓝' },
  '6': { bg: '#f4f0ff', border: '#ddd6fe', accent: '#7c3aed', name: '薰衣草紫' },
  default: { bg: '#fffefb', border: '#e5e7eb', accent: '#6366f1', name: '奶油白' },
};

export function notePalette(color?: unknown) {
  const key = String(color || 'default');
  return NOTE_COLORS[key] || NOTE_COLORS.default;
}

export const uid = (prefix = 'n') => `${prefix}-${Math.random().toString(36).slice(2, 8)}${Date.now().toString(36).slice(-3)}`;

function num(v: unknown, fallback: number): number {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (typeof v === 'string') { const n = parseFloat(v); if (Number.isFinite(n)) return n; }
  return fallback;
}

function dims(raw: Record<string, unknown>, dw: number, dh: number) {
  const width = Math.max(120, num(raw.width, dw));
  const height = Math.max(56, num(raw.height, dh));
  return { width, height, style: { width, height } };
}

function sideToHandle(side?: string): string | undefined {
  return side ? side.toLowerCase() : undefined;
}

function handleToSide(handle?: string | null): string | undefined {
  if (!handle) return undefined;
  const lower = handle.toLowerCase();
  return ['top', 'right', 'bottom', 'left'].includes(lower) ? lower : undefined;
}

export function fromJsonCanvas(content: string): { nodes: CanvasNode[]; edges: Edge[] } {
  let parsed: Record<string, unknown>;
  try { parsed = JSON.parse(content) as Record<string, unknown>; } catch { return { nodes: [], edges: [] }; }
  const rawNodes = Array.isArray(parsed?.nodes) ? (parsed.nodes as Record<string, unknown>[]) : [];
  const rawEdges = Array.isArray(parsed?.edges) ? (parsed.edges as Record<string, unknown>[]) : [];

  const nodes: CanvasNode[] = rawNodes.map((raw) => {
    const pos = { x: num(raw.x, 0), y: num(raw.y, 0) };
    const id = String(raw.id || uid('n'));
    const type = String(raw.type || '');
    if (type === 'group') {
      const d = dims(raw, 520, 360);
      return { id, type: 'groupBox', position: pos, data: { label: raw.label || '分组', color: raw.color, raw }, width: d.width, height: d.height, style: { width: d.width, height: d.height }, zIndex: -10 };
    }
    if (type === 'text') {
      return { id, type: 'note', position: pos, data: { text: raw.text || '', color: raw.color || '3', raw }, ...dims(raw, 260, 150) };
    }
    if (type === 'file' && /\.(png|jpe?g|gif|webp|svg)$/i.test(String(raw.file || ''))) {
      return { id, type: 'image', position: pos, data: { file: raw.file, raw }, ...dims(raw, 300, 220) };
    }
    const blockMatch = String(raw.subpath || '').match(/\^([A-Za-z0-9-]+)/);
    if (blockMatch) {
      return { id, type: 'task', position: pos, data: { taskId: blockMatch[1], raw }, ...dims(raw, 280, 118) };
    }
    return {
      id, type: 'note', position: pos,
      data: { text: String(raw.text || `📄 ${raw.file || '文件引用'}${String(raw.subpath || '')}`), color: raw.color || '5', fileRef: raw.file, raw },
      ...dims(raw, 260, 110),
    };
  });

  const edges: Edge[] = rawEdges.map((raw) => {
    const dashed = raw.style === 'dashed' || raw.dashed === true;
    const color = String(raw.color || '#8a92a8');
    const toEnd = String(raw.toEnd || 'arrow');
    return {
      id: String(raw.id || uid('e')),
      source: String(raw.fromNode),
      target: String(raw.toNode),
      sourceHandle: sideToHandle(typeof raw.fromSide === 'string' ? raw.fromSide : undefined),
      targetHandle: sideToHandle(typeof raw.toSide === 'string' ? raw.toSide : undefined),
      label: raw.label ? String(raw.label) : undefined,
      type: 'smoothstep',
      style: { stroke: color, strokeWidth: 1.8, strokeDasharray: dashed ? '7 5' : undefined },
      markerEnd: toEnd === 'none' ? undefined : { type: MarkerType.ArrowClosed, width: 16, height: 16, color },
      data: { raw, dashed },
      zIndex: 5,
    };
  });

  return { nodes, edges };
}

export function toJsonCanvas(nodes: CanvasNode[], edges: Edge[], taskMap: Map<string, Task>): string {
  const outNodes = nodes.map((n) => {
    const raw = { ...((n.data?.raw as Record<string, unknown>) || {}) } as Record<string, unknown>;
    const width = Math.round(num(n.measured?.width ?? n.width ?? n.style?.width, 280));
    const height = Math.round(num(n.measured?.height ?? n.height ?? n.style?.height, 120));
    const x = Math.round(n.position.x);
    const y = Math.round(n.position.y);

    let base: Record<string, unknown>;
    if (n.type === 'groupBox') {
      base = { ...raw, id: n.id, type: 'group', label: String(n.data.label || '分组'), x, y, width, height };
      if (n.data.color) base.color = n.data.color; else delete base.color;
    } else if (n.type === 'task') {
      const task = taskMap.get(String(n.data.taskId));
      const file = task?.file || String(raw.file || '');
      base = { ...raw, id: n.id, type: 'file', file, subpath: `#^${n.data.taskId}`, x, y, width, height };
    } else if (n.type === 'image') {
      base = { ...raw, id: n.id, type: 'file', file: String(n.data.file || raw.file || ''), x, y, width, height };
    } else {
      base = { ...raw, id: n.id, type: 'text', text: String(n.data.text || ''), x, y, width, height };
      if (n.data.color && n.data.color !== 'default') base.color = String(n.data.color); else delete base.color;
    }
    if (n.type !== 'task') delete base.subpath;
    return base;
  });

  const outEdges = edges.map((e) => {
    const raw = { ...((e.data?.raw as Record<string, unknown>) || {}) } as Record<string, unknown>;
    const dashed = Boolean(e.data?.dashed);
    const label = typeof e.label === 'string' ? e.label : '';
    const base: Record<string, unknown> = { ...raw, id: e.id, fromNode: e.source, toNode: e.target, toEnd: e.markerEnd ? 'arrow' : 'none' };
    const fromSide = handleToSide(e.sourceHandle);
    const toSide = handleToSide(e.targetHandle);
    if (fromSide) base.fromSide = fromSide; else delete base.fromSide;
    if (toSide) base.toSide = toSide; else delete base.toSide;
    if (label.trim()) base.label = label.trim(); else delete base.label;
    if (dashed) base.style = 'dashed'; else { delete base.style; delete base.dashed; }
    return base;
  });

  return JSON.stringify({ nodes: outNodes, edges: outEdges }, null, 2);
}

export function makeTaskNode(taskId: string, x: number, y: number): CanvasNode {
  return { id: uid('task'), type: 'task', position: { x, y }, data: { taskId }, style: { width: 280, height: 118 } };
}

export function makeNoteNode(text: string, x: number, y: number, color = '3'): CanvasNode {
  return { id: uid('note'), type: 'note', position: { x, y }, data: { text, color }, style: { width: 270, height: 150 } };
}

export function makeGroupNode(label: string, x: number, y: number, width = 520, height = 360, color = '5'): CanvasNode {
  return { id: uid('group'), type: 'groupBox', position: { x, y }, data: { label, color }, style: { width, height }, zIndex: -10 };
}

export function makeImageNode(file: string, x: number, y: number): CanvasNode {
  return { id: uid('img'), type: 'image', position: { x, y }, data: { file }, style: { width: 300, height: 220 } };
}

export function makeEdge(source: string, target: string, label = '', dashed = false, sourceHandle?: string | null, targetHandle?: string | null): Edge {
  const color = '#7b85a8';
  return {
    id: uid('edge'), source, target, sourceHandle: sourceHandle || undefined, targetHandle: targetHandle || undefined,
    label: label || undefined, type: 'smoothstep',
    style: { stroke: color, strokeWidth: 1.8, strokeDasharray: dashed ? '7 5' : undefined },
    markerEnd: { type: MarkerType.ArrowClosed, width: 16, height: 16, color },
    data: { dashed },
  };
}

export type TemplateKey = 'blank' | 'project' | 'week' | 'review';

export function buildTemplate(key: TemplateKey, allTasks: Task[]): { nodes: CanvasNode[]; edges: Edge[] } {
  if (key === 'blank') return { nodes: [], edges: [] };
  if (key === 'project') {
    const top = allTasks.filter((t) => t.status !== 'done').slice(0, 4);
    const nodes: CanvasNode[] = [
      makeGroupNode('项目执行区 · 可直接拖入更多任务卡', -50, -90, 1050, 480, '5'),
      makeNoteNode('🎯 项目目标\n在这里写清楚最终交付物与验收标准。', -20, 470, '6'),
      makeNoteNode('⚠️ 风险与依赖\n哪些外部条件可能卡住进度？', 300, 470, '1'),
      makeNoteNode('✅ 本周里程碑\n双击编辑文字，选中后可改颜色。', 620, 470, '4'),
    ];
    top.forEach((t, i) => nodes.push(makeTaskNode(t.id, i * 255, i % 2 === 0 ? 20 : 185)));
    const taskNodes = nodes.filter((n) => n.type === 'task');
    const edges: Edge[] = [];
    for (let i = 0; i < taskNodes.length - 1 && i < 2; i++) edges.push(makeEdge(taskNodes[i].id, taskNodes[i + 1].id, i === 0 ? '前置依赖' : '', i === 1, 'right', 'left'));
    return { nodes, edges };
  }
  if (key === 'week') {
    const cols = [
      { label: '上半周 · 攻坚', x: 0, color: '5' },
      { label: '下半周 · 收尾', x: 340, color: '4' },
      { label: '复盘与沉淀', x: 680, color: '6' },
    ];
    const nodes: CanvasNode[] = cols.map((c) => makeGroupNode(c.label, c.x - 18, -52, 318, 405, c.color));
    const weekTasks = allTasks.filter((t) => t.status !== 'done').slice(0, 6);
    weekTasks.forEach((t, i) => nodes.push(makeTaskNode(t.id, cols[Math.min(2, Math.floor(i / 2))].x, 18 + (i % 2) * 145)));
    return { nodes, edges: [] };
  }
  const nodes = [
    makeNoteNode('✨ 做得好\n哪些事情值得继续保持？', 0, 0, '4'),
    makeNoteNode('🔍 可以改进\n哪里浪费了时间或精力？', 340, 0, '2'),
    makeNoteNode('🚀 下一步行动\n写下下一轮最重要的三件事', 680, 0, '6'),
  ];
  return { nodes, edges: [makeEdge(nodes[0].id, nodes[1].id, '复盘', false, 'right', 'left'), makeEdge(nodes[1].id, nodes[2].id, '转化', false, 'right', 'left')] };
}
