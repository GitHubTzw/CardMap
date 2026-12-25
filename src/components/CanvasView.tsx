import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  Background, BackgroundVariant, ConnectionLineType, ConnectionMode, Handle, MarkerType, MiniMap,
  NodeResizer, Position, ReactFlow, ReactFlowProvider, SelectionMode, ViewportPortal,
  applyEdgeChanges, applyNodeChanges, useReactFlow, useViewport,
  type Connection, type Edge, type EdgeChange, type NodeChange,
} from '@xyflow/react';
import {
  Check, Circle, Download, Expand, Group, Hand, ImagePlus, Link2, Magnet, Maximize2, Minus,
  MousePointer2, Palette, Pin, Plus, PlusSquare, Search, Spline, StickyNote, Trash2, Type, Upload, X,
} from 'lucide-react';
import type { Task } from '../types';
import { useStore } from '../store/useStore';
import { parseQuickCapture, plainNotePreview, todayStr } from '../lib/markdown';
import {
  NOTE_COLORS, fromJsonCanvas, makeEdge, makeGroupNode, makeImageNode, makeNoteNode, makeTaskNode,
  notePalette, toJsonCanvas, type CanvasNode, type TemplateKey,
} from '../lib/canvas';
import { pickImageFile, readAssetDataUrl, saveAsset, writeTextFile } from '../lib/backend';
import TaskCard from './TaskCard';

interface CanvasActions {
  patchNodeData: (id: string, patch: Record<string, unknown>) => void;
  openTaskDetail: (taskId: string) => void;
  openCreateAt: (x: number, y: number) => void;
}

const CanvasActionsContext = createContext<CanvasActions>({
  patchNodeData: () => {}, openTaskDetail: () => {}, openCreateAt: () => {},
});

const SIDE_HANDLES: { id: string; pos: Position }[] = [
  { id: 'top', pos: Position.Top },
  { id: 'right', pos: Position.Right },
  { id: 'bottom', pos: Position.Bottom },
  { id: 'left', pos: Position.Left },
];

function FlowHandles() {
  return (
    <>
      {SIDE_HANDLES.map((h) => (
        <Handle key={h.id} id={h.id} type="source" position={h.pos} className="flow-handle" title="拖出连线" />
      ))}
    </>
  );
}

function TaskFlowNode(props: { id: string; data: Record<string, unknown>; selected?: boolean }) {
  const task = useStore((s) => s.tasks.find((t) => t.id === String(props.data.taskId)));
  const toggleTaskDone = useStore((s) => s.toggleTaskDone);
  const { openTaskDetail } = useContext(CanvasActionsContext);
  const prioColor = task?.priority === 'high' ? '#ef5b67' : task?.priority === 'medium' ? '#e5a320' : task?.priority === 'low' ? '#a3adbd' : 'transparent';

  if (!task) {
    return (
      <div className={`flow-task-node is-missing ${props.selected ? 'selected' : ''}`}>
        <NodeResizer isVisible={props.selected} minWidth={230} minHeight={100} />
        <FlowHandles />
        <div className="missing-task-title">未找到原任务</div>
        <div className="missing-task-sub">原 Markdown 行可能已被删除。此卡片引用仍保留在 .canvas 中。</div>
      </div>
    );
  }

  return (
    <div
      className={`flow-task-node prio-${task.priority} status-${task.status} ${task.status === 'done' ? 'is-done' : ''} ${props.selected ? 'selected' : ''}`}
      onDoubleClick={() => openTaskDetail(task.id)}
    >
      <NodeResizer isVisible={props.selected} minWidth={235} minHeight={108} />
      <FlowHandles />
      <span className="flow-prio-bar" style={{ background: prioColor }} />
      <div className="flow-task-top">
        <button
          type="button"
          className={`task-check nodrag ${task.status === 'done' ? 'checked' : ''}`}
          onClick={(e) => { e.stopPropagation(); void toggleTaskDone(task.id); }}
          title={task.status === 'done' ? '取消完成' : '完成（写回 Markdown）'}
        >
          {task.status === 'done' && <Check size={13} strokeWidth={3} />}
        </button>
        <button type="button" className="flow-task-title nodrag" onClick={() => openTaskDetail(task.id)}>{task.title}</button>
        <button type="button" className="icon-btn tiny nodrag flow-detail-btn" onClick={() => openTaskDetail(task.id)} title="编辑详情"><Maximize2 size={13} /></button>
      </div>
      {task.note && plainNotePreview(task.note) && (
        <button type="button" className="flow-task-desc nodrag" onClick={() => openTaskDetail(task.id)} title={plainNotePreview(task.note)}>
          {plainNotePreview(task.note)}
        </button>
      )}
      <div className="flow-task-meta">
        {task.due && <span className={`flow-due ${task.due < todayStr() && task.status !== 'done' ? 'overdue' : ''}`}>📅 {task.due.slice(5)}</span>}
        {task.tags.slice(0, 2).map((t) => <span key={t} className="flow-tag">#{t}</span>)}
        {task.status === 'doing' && <span className="flow-status doing">进行中</span>}
        {task.status === 'blocked' && <span className="flow-status blocked">受阻</span>}
        <span className="flow-file">{task.listName}</span>
      </div>
    </div>
  );
}

function ColorBar({ current, onPick }: { current?: unknown; onPick: (c: string) => void }) {
  return (
    <div className="node-color-bar nodrag" onClick={(e) => e.stopPropagation()}>
      {['1', '2', '3', '4', '5', '6'].map((c) => (
        <button key={c} style={{ background: NOTE_COLORS[c].accent }} className={String(current) === c ? 'active' : ''} onClick={() => onPick(c)} title={NOTE_COLORS[c].name}>
          {String(current) === c && <Check size={10} color="#fff" strokeWidth={3} />}
        </button>
      ))}
    </div>
  );
}

function NoteFlowNode(props: { id: string; data: Record<string, unknown>; selected?: boolean }) {
  const { patchNodeData } = useContext(CanvasActionsContext);
  const pal = notePalette(props.data.color || '3');
  return (
    <div className={`flow-note-node ${props.selected ? 'selected' : ''}`} style={{ background: pal.bg, borderColor: pal.border }}>
      <NodeResizer isVisible={props.selected} minWidth={200} minHeight={110} />
      <FlowHandles />
      {props.selected && <ColorBar current={props.data.color} onPick={(c) => patchNodeData(props.id, { color: c })} />}
      <div className="flow-note-header" style={{ color: pal.accent }}>
        <StickyNote size={13} />
        <span>便签</span>
      </div>
      <textarea
        className="flow-note-text nodrag nowheel"
        value={String(props.data.text || '')}
        onChange={(e) => patchNodeData(props.id, { text: e.target.value })}
        placeholder="记录一个想法…"
        spellCheck={false}
      />
    </div>
  );
}

function GroupFlowNode(props: { id: string; data: Record<string, unknown>; selected?: boolean }) {
  const { patchNodeData } = useContext(CanvasActionsContext);
  const pal = notePalette(props.data.color || '5');
  return (
    <div className={`flow-group-box ${props.selected ? 'selected' : ''}`} style={{ background: `${pal.bg}88`, borderColor: `${pal.accent}55` }}>
      <NodeResizer isVisible={props.selected} minWidth={260} minHeight={160} />
      {props.selected && <ColorBar current={props.data.color} onPick={(c) => patchNodeData(props.id, { color: c })} />}
      <div className="flow-group-header">
        <Group size={13} style={{ color: pal.accent }} />
        <input
          className="nodrag"
          value={String(props.data.label || '')}
          onChange={(e) => patchNodeData(props.id, { label: e.target.value })}
          placeholder="分组标题"
        />
      </div>
    </div>
  );
}

function ImageFlowNode(props: { data: Record<string, unknown>; selected?: boolean }) {
  const [src, setSrc] = useState('');
  const file = String(props.data.file || '');
  useEffect(() => {
    let alive = true;
    if (file) void readAssetDataUrl(file).then((url) => { if (alive) setSrc(url); });
    return () => { alive = false; };
  }, [file]);
  return (
    <div className={`flow-image-node ${props.selected ? 'selected' : ''}`}>
      <NodeResizer isVisible={props.selected} minWidth={180} minHeight={140} />
      <FlowHandles />
      <div className="flow-image-wrap">{src ? <img src={src} alt={file} draggable={false} /> : <span>图片加载中…</span>}</div>
      <div className="flow-image-caption">{file.split('/').pop()}</div>
    </div>
  );
}

const nodeTypes = { task: TaskFlowNode, note: NoteFlowNode, groupBox: GroupFlowNode, image: ImageFlowNode };

interface ContextMenuState {
  x: number; y: number; flowX: number; flowY: number;
  kind: 'pane' | 'node' | 'edge'; id?: string;
}

interface Props {
  onOpenTask: (id: string) => void;
  onNewCanvas: () => void;
}

export default function CanvasView(props: Props) {
  return (
    <ReactFlowProvider>
      <CanvasFlow {...props} />
    </ReactFlowProvider>
  );
}

function CanvasFlow({ onOpenTask, onNewCanvas }: Props) {
  const activeCanvas = useStore((s) => s.activeCanvas);
  const canvasFiles = useStore((s) => s.canvasFiles);
  const tasks = useStore((s) => s.tasks);
  const settings = useStore((s) => s.settings);
  const createTask = useStore((s) => s.createTask);
  const scope = useStore((s) => s.scope);
  const saveViewport = useStore((s) => s.saveCanvasViewport);
  const pushToast = useStore((s) => s.pushToast);

  const [nodes, setNodes] = useState<CanvasNode[]>([]);
  const [edges, setEdges] = useState<Edge[]>([]);
  const nodesRef = useRef(nodes);
  const edgesRef = useRef(edges);
  const tasksRef = useRef(tasks);
  nodesRef.current = nodes;
  edgesRef.current = edges;
  tasksRef.current = tasks;

  const [tool, setTool] = useState<'select' | 'hand' | 'connect'>('select');
  const [spaceDown, setSpaceDown] = useState(false);
  const [snapGuidesOn, setSnapGuidesOn] = useState(settings.snapGuides);
  const [guides, setGuides] = useState<{ v: number[]; h: number[] }>({ v: [], h: [] });
  const [menu, setMenu] = useState<ContextMenuState | null>(null);
  const [pointCreate, setPointCreate] = useState<{ x: number; y: number } | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickerQuery, setPickerQuery] = useState('');
  const [saveState, setSaveState] = useState<'saved' | 'saving' | 'error'>('saved');
  const [canvasLabel, setCanvasLabel] = useState('');
  const [edgeLabelDraft, setEdgeLabelDraft] = useState('');

  const containerRef = useRef<HTMLDivElement>(null);
  const historyRef = useRef<{ nodes: CanvasNode[]; edges: Edge[] }[]>([]);
  const lastSavedRef = useRef('');
  const dirtyRef = useRef(false);
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const snapGuidesRef = useRef(snapGuidesOn);
  snapGuidesRef.current = snapGuidesOn;

  const { screenToFlowPosition, fitView, setViewport, getViewport, zoomIn, zoomOut } = useReactFlow();
  const { zoom } = useViewport();
  useEffect(() => { setSnapGuidesOn(settings.snapGuides); }, [settings.snapGuides]);
  const taskMap = useMemo(() => new Map(tasks.map((t) => [t.id, t])), [tasks]);
  const taskMapRef = useRef(taskMap);
  taskMapRef.current = taskMap;

  const doc = useMemo(() => canvasFiles.find((c) => c.path === activeCanvas), [canvasFiles, activeCanvas]);

  const persistNow = useCallback(async (pathToSave: string, sourceNodes: CanvasNode[], sourceEdges: Edge[]) => {
    const json = toJsonCanvas(sourceNodes, sourceEdges, taskMapRef.current);
    lastSavedRef.current = json;
    dirtyRef.current = false;
    setSaveState('saving');
    try {
      await writeTextFile(pathToSave, json, false, true);
      setSaveState('saved');
    } catch {
      setSaveState('error');
    }
  }, []);

  const scheduleSave = useCallback((nextNodes: CanvasNode[], nextEdges: Edge[]) => {
    dirtyRef.current = true;
    setSaveState('saving');
    if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    const pathAtSchedule = activeCanvas;
    saveTimerRef.current = setTimeout(() => {
      if (dirtyRef.current) void persistNow(pathAtSchedule, nodesRef.current, edgesRef.current);
    }, 550);
  }, [activeCanvas, persistNow]);

  // 初次/切换画布时载入 .canvas
  useEffect(() => {
    const targetPath = activeCanvas;
    setMenu(null);
    historyRef.current = [];
    if (!targetPath || !doc) {
      setNodes([]); setEdges([]);
      nodesRef.current = []; edgesRef.current = [];
      lastSavedRef.current = '';
      return;
    }
    const loaded = fromJsonCanvas(doc.content);
    setNodes(loaded.nodes); setEdges(loaded.edges);
    nodesRef.current = loaded.nodes; edgesRef.current = loaded.edges;
    lastSavedRef.current = doc.content;
    dirtyRef.current = false;
    setSaveState('saved');
    setCanvasLabel(doc.name.replace(/\.canvas$/i, ''));

    const timer = setTimeout(() => {
      const vp = settingsRef.current.canvasViewports[targetPath];
      if (vp) void setViewport(vp, { duration: 250 });
      else void fitView({ padding: 0.18, maxZoom: 1.05, duration: 350 });
    }, 60);

    return () => {
      clearTimeout(timer);
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
      // 切换画布前把未落盘的修改写到旧画布
      if (dirtyRef.current && targetPath) {
        const json = toJsonCanvas(nodesRef.current, edgesRef.current, taskMapRef.current);
        if (json !== lastSavedRef.current) void writeTextFile(targetPath, json, false, true);
      }
      dirtyRef.current = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeCanvas]);

  // 外部编辑器或其他窗口更新 .canvas 时同步（自身刚写入的内容不重复重置）
  const prevContentRef = useRef(doc?.content || '');
  useEffect(() => {
    const content = doc?.content || '';
    if (content === prevContentRef.current) return;
    prevContentRef.current = content;
    if (content !== lastSavedRef.current && !dirtyRef.current && activeCanvas) {
      const loaded = fromJsonCanvas(content);
      setNodes(loaded.nodes); setEdges(loaded.edges);
      nodesRef.current = loaded.nodes; edgesRef.current = loaded.edges;
      lastSavedRef.current = content;
    }
  }, [doc?.content, activeCanvas]);

  const pushHistory = useCallback(() => {
    historyRef.current = [...historyRef.current.slice(-29), { nodes: structuredClone(nodesRef.current), edges: structuredClone(edgesRef.current) }];
  }, []);

  const focusEdgeLabel = useCallback((edgeId: string) => {
    const edge = edgesRef.current.find((e) => e.id === edgeId);
    if (!edge) return;
    setEdgeLabelDraft(typeof edge.label === 'string' ? edge.label : '');
    setEdges(edgesRef.current.map((e) => ({ ...e, selected: e.id === edgeId })));
    setMenu(null);
    setTimeout(() => (document.querySelector('.edge-label-input') as HTMLInputElement | null)?.focus(), 50);
  }, [setEdges]);

  const patchNodeData = useCallback((id: string, patch: Record<string, unknown>) => {
    const next = nodesRef.current.map((n) => n.id === id ? { ...n, data: { ...n.data, ...patch } } : n);
    nodesRef.current = next;
    setNodes(next);
    scheduleSave(next, edgesRef.current);
  }, [scheduleSave]);

  const canvasActions = useMemo<CanvasActions>(() => ({
    patchNodeData,
    openTaskDetail: onOpenTask,
    openCreateAt: (x, y) => setPointCreate({ x, y }),
  }), [patchNodeData, onOpenTask]);

  const onNodesChange = useCallback((changes: NodeChange[]) => {
    const next = applyNodeChanges(changes, nodesRef.current) as CanvasNode[];
    nodesRef.current = next;
    setNodes(next);
    if (changes.some((c) => c.type !== 'select' && c.type !== 'dimensions')) scheduleSave(next, edgesRef.current);
  }, [scheduleSave]);

  const onEdgesChange = useCallback((changes: EdgeChange[]) => {
    const next = applyEdgeChanges(changes, edgesRef.current);
    edgesRef.current = next;
    setEdges(next);
    if (changes.some((c) => c.type !== 'select')) scheduleSave(nodesRef.current, next);
  }, [scheduleSave]);

  const onConnect = useCallback((connection: Connection) => {
    pushHistory();
    const created = { ...makeEdge(connection.source!, connection.target!, '', false, connection.sourceHandle, connection.targetHandle), selected: true };
    const next = [...edgesRef.current.map((e) => ({ ...e, selected: false })), created];
    setEdgeLabelDraft('');
    edgesRef.current = next;
    setEdges(next);
    scheduleSave(nodesRef.current, next);
    setTimeout(() => (document.querySelector('.edge-label-input') as HTMLInputElement | null)?.focus(), 80);
  }, [pushHistory, scheduleSave]);

  const onNodeDragStart = useCallback(() => { pushHistory(); }, [pushHistory]);

  const onNodeDrag = useCallback((_evt: unknown, dragged: CanvasNode) => {
    if (!snapGuidesRef.current) return;
    const others = nodesRef.current.filter((n) => n.id !== dragged.id && n.type !== 'groupBox');
    const w = Number(dragged.measured?.width || dragged.style?.width || 280);
    const h = Number(dragged.measured?.height || dragged.style?.height || 118);
    const threshold = 8 / (zoom || 1);
    let bestX = threshold + 1, bestY = threshold + 1;
    let snapDx = 0, snapDy = 0;
    const vGuides: number[] = [], hGuides: number[] = [];

    for (const other of others) {
      const ow = Number(other.measured?.width || other.style?.width || 260);
      const oh = Number(other.measured?.height || other.style?.height || 130);
      const ox = other.position.x, oy = other.position.y;
      for (const sx of [dragged.position.x, dragged.position.x + w / 2, dragged.position.x + w]) {
        for (const tx of [ox, ox + ow / 2, ox + ow]) {
          const diff = tx - sx;
          if (Math.abs(diff) < Math.abs(bestX) && Math.abs(diff) <= threshold) { bestX = diff; snapDx = diff; }
        }
      }
      for (const sy of [dragged.position.y, dragged.position.y + h / 2, dragged.position.y + h]) {
        for (const ty of [oy, oy + oh / 2, oy + oh]) {
          const diff = ty - sy;
          if (Math.abs(diff) < Math.abs(bestY) && Math.abs(diff) <= threshold) { bestY = diff; snapDy = diff; }
        }
      }
    }
    if (Math.abs(snapDx) > 0.01) {
      dragged.position.x += snapDx;
      vGuides.push(dragged.position.x);
      vGuides.push(dragged.position.x + w);
    }
    if (Math.abs(snapDy) > 0.01) {
      dragged.position.y += snapDy;
      hGuides.push(dragged.position.y);
      hGuides.push(dragged.position.y + h);
    }
    if (vGuides.length || hGuides.length) {
      const next = nodesRef.current.map((n) => n.id === dragged.id ? { ...n, position: { ...dragged.position } } : n);
      nodesRef.current = next;
      setNodes(next);
    }
    setGuides({ v: vGuides, h: hGuides });
  }, [zoom]);

  const onNodeDragStop = useCallback(() => {
    setGuides({ v: [], h: [] });
    scheduleSave(nodesRef.current, edgesRef.current);
  }, [scheduleSave]);

  const addNodes = useCallback((added: CanvasNode[]) => {
    pushHistory();
    const next = [...nodesRef.current, ...added];
    nodesRef.current = next;
    setNodes(next);
    scheduleSave(next, edgesRef.current);
  }, [pushHistory, scheduleSave]);

  const removeTarget = useCallback((targetNodes: string[], targetEdges: string[] = []) => {
    pushHistory();
    const nodeSet = new Set(targetNodes);
    const edgeSet = new Set(targetEdges);
    const nextNodes = nodesRef.current.filter((n) => !nodeSet.has(n.id));
    const nextEdges = edgesRef.current.filter((e) => !edgeSet.has(e.id) && !nodeSet.has(e.source) && !nodeSet.has(e.target));
    nodesRef.current = nextNodes; edgesRef.current = nextEdges;
    setNodes(nextNodes); setEdges(nextEdges);
    scheduleSave(nextNodes, nextEdges);
    if (targetNodes.length) pushToast('节点已从画布移除，Markdown 中的原任务不会删除');
  }, [pushHistory, pushToast, scheduleSave]);

  const groupSelection = useCallback(() => {
    const selected = nodesRef.current.filter((n) => n.selected && n.type !== 'groupBox');
    if (!selected.length) { pushToast('先框选或按住 Ctrl 选中几个节点，再按 Ctrl+G 打包分组'); return; }
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const n of selected) {
      const w = Number(n.measured?.width || n.style?.width || 260);
      const h = Number(n.measured?.height || n.style?.height || 130);
      minX = Math.min(minX, n.position.x); minY = Math.min(minY, n.position.y);
      maxX = Math.max(maxX, n.position.x + w); maxY = Math.max(maxY, n.position.y + h);
    }
    const box = makeGroupNode(`分组 · ${selected.length} 个节点`, minX - 32, minY - 56, maxX - minX + 64, maxY - minY + 88, '5');
    // 放在数组最前使其渲染在底层
    pushHistory();
    const next = [box, ...nodesRef.current];
    nodesRef.current = next; setNodes(next);
    scheduleSave(next, edgesRef.current);
    pushToast('已生成分组框，可拖动左上角标题移动分组', 'success');
  }, [pushHistory, pushToast, scheduleSave]);

  const insertImage = useCallback(async (x?: number, y?: number) => {
    const img = await pickImageFile();
    if (!img) return;
    try {
      const rel = await saveAsset(img.name, img.base64);
      const center = screenToFlowPosition({ x: containerRef.current!.clientWidth / 2 + containerRef.current!.getBoundingClientRect().left, y: containerRef.current!.clientHeight / 2 + containerRef.current!.getBoundingClientRect().top });
      addNodes([makeImageNode(rel, x ?? center.x, y ?? center.y)]);
    } catch (e) { pushToast(e instanceof Error ? e.message : '插入图片失败', 'error'); }
  }, [addNodes, pushToast, screenToFlowPosition]);

  const openPointCreate = useCallback((x: number, y: number) => setPointCreate({ x, y }), []);

  const centerFlowPoint = useCallback(() => {
    const el = containerRef.current;
    if (!el) return { x: 100, y: 100 };
    const rect = el.getBoundingClientRect();
    return screenToFlowPosition({ x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 });
  }, [screenToFlowPosition]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const typing = Boolean(target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable));
      if (e.code === 'Space' && !typing && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        setSpaceDown(true);
      }
      if (typing) return;
      if (e.key === 'Delete' || e.key === 'Backspace') {
        const selectedNodes = nodesRef.current.filter((n) => n.selected).map((n) => n.id);
        const selectedEdges = edgesRef.current.filter((x) => x.selected).map((x) => x.id);
        if (selectedNodes.length || selectedEdges.length) {
          e.preventDefault();
          removeTarget(selectedNodes, selectedEdges);
        }
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'g') {
        e.preventDefault();
        groupSelection();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        const prev = historyRef.current[historyRef.current.length - 1];
        if (prev) {
          e.preventDefault();
          e.stopImmediatePropagation();
          historyRef.current = historyRef.current.slice(0, -1);
          const n = prev.nodes, ed = prev.edges;
          nodesRef.current = n; edgesRef.current = ed;
          setNodes(n); setEdges(ed);
          scheduleSave(n, ed);
        }
      } else if (e.key.toLowerCase() === 'v' && !e.ctrlKey && !e.altKey) setTool('select');
      else if (e.key.toLowerCase() === 'h' && !e.ctrlKey && !e.altKey) setTool('hand');
      else if (e.key.toLowerCase() === 'f' && !e.ctrlKey && !e.altKey) void fitView({ padding: 0.2, duration: 350 });
    };
    const onKeyUp = (e: KeyboardEvent) => { if (e.code === 'Space') setSpaceDown(false); };
    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('keyup', onKeyUp);
    return () => { window.removeEventListener('keydown', onKeyDown, true); window.removeEventListener('keyup', onKeyUp); };
  }, [fitView, groupSelection, removeTarget, scheduleSave]);

  const selectedEdges = edges.filter((e) => e.selected);
  const selectedNodes = nodes.filter((n) => n.selected);

  useEffect(() => {
    setEdgeLabelDraft(typeof selectedEdges[0]?.label === 'string' ? selectedEdges[0].label : '');
  }, [selectedEdges.length, selectedEdges[0]?.id]);

  async function handleContextImage(x: number, y: number) {
    setMenu(null);
    await insertImage(x, y);
  }

  const filterPickerTasks = tasks.filter((t) => {
    const q = pickerQuery.toLowerCase().trim();
    return !q || `${t.title} ${t.tags.join(' ')}`.toLowerCase().includes(q);
  }).slice(0, 30);

  return (
    <div
      ref={containerRef}
      className={`canvas-stage ${spaceDown || tool === 'hand' ? 'pan-cursor' : ''} ${tool === 'connect' ? 'connect-cursor' : ''}`}
      onDoubleClick={(e) => {
        const target = e.target as HTMLElement;
        if (target.closest('.react-flow__node, .react-flow__edge, .canvas-toolbar, .context-menu')) return;
        const p = screenToFlowPosition({ x: e.clientX, y: e.clientY });
        openPointCreate(p.x, p.y);
      }}
      onPaste={(e) => {
        const target = e.target as HTMLElement;
        if (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA') return;
        const items = Array.from(e.clipboardData?.items || []);
        const imageItem = items.find((it) => it.type.startsWith('image/'));
        if (imageItem) {
          e.preventDefault();
          const file = imageItem.getAsFile();
          if (!file) return;
          const reader = new FileReader();
          reader.onload = async () => {
            const rel = await saveAsset(file.name || 'paste.png', String(reader.result).split(',')[1]);
            const c = centerFlowPoint();
            addNodes([makeImageNode(rel, c.x, c.y)]);
          };
          reader.readAsDataURL(file);
        }
      }}
    >
      <ReactFlow
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        onNodesChange={onNodesChange}
        onEdgesChange={onEdgesChange}
        onConnect={onConnect}
        onNodeDragStart={onNodeDragStart}
        onNodeDrag={onNodeDrag}
        onNodeDragStop={onNodeDragStop}
        connectionMode={ConnectionMode.Loose}
        connectionLineType={ConnectionLineType.SmoothStep}
        connectionLineStyle={{ stroke: '#6366f1', strokeWidth: 2.2 }}
        panOnDrag={spaceDown || tool === 'hand' ? true : [1, 2]}
        selectionOnDrag={!spaceDown && tool === 'select'}
        panOnScroll={false}
        zoomOnScroll
        zoomOnPinch
        zoomOnDoubleClick={false}
        selectionMode={SelectionMode.Partial}
        deleteKeyCode={null}
        minZoom={0.2}
        maxZoom={2.2}
        onlyRenderVisibleElements
        defaultEdgeOptions={{ type: 'smoothstep' }}
        onPaneClick={() => setMenu(null)}
        onMoveEnd={(_e, viewport) => { if (activeCanvas) saveViewport(activeCanvas, viewport); }}
        onPaneContextMenu={(e) => {
          e.preventDefault();
          const me = e as React.MouseEvent;
          const p = screenToFlowPosition({ x: me.clientX, y: me.clientY });
          const rect = containerRef.current!.getBoundingClientRect();
          setMenu({ kind: 'pane', x: me.clientX - rect.left, y: me.clientY - rect.top, flowX: p.x, flowY: p.y });
        }}
        onNodeContextMenu={(e, node) => {
          e.preventDefault();
          const rect = containerRef.current!.getBoundingClientRect();
          const p = screenToFlowPosition({ x: e.clientX, y: e.clientY });
          setMenu({ kind: 'node', id: node.id, x: e.clientX - rect.left, y: e.clientY - rect.top, flowX: p.x, flowY: p.y });
        }}
        onEdgeContextMenu={(e, edge) => {
          e.preventDefault();
          setEdges((prev) => prev.map((x) => ({ ...x, selected: x.id === edge.id })));
          const rect = containerRef.current!.getBoundingClientRect();
          const p = screenToFlowPosition({ x: e.clientX, y: e.clientY });
          setMenu({ kind: 'edge', id: edge.id, x: e.clientX - rect.left, y: e.clientY - rect.top, flowX: p.x, flowY: p.y });
        }}
        onEdgeDoubleClick={(e, edge) => {
          e.preventDefault();
          focusEdgeLabel(edge.id);
        }}
        proOptions={{ hideAttribution: true }}
      >
        <Background variant={BackgroundVariant.Dots} gap={22} size={1.4} color="#d3d7e6" />
        {settings.showMiniMap && <MiniMap position="bottom-right" pannable zoomable nodeColor={(n) => n.type === 'groupBox' ? '#e0e7ff' : n.type === 'note' ? '#fde68a' : '#a5b4fc'} maskColor="rgba(238,240,248,0.65)" />}
        <ViewportPortal>
          {guides.v.map((x, i) => <div key={`v-${i}`} style={{ position: 'absolute', left: x, top: -5000, height: 10000, width: 1, background: '#6366f1', boxShadow: '0 0 6px rgba(99,102,241,.45)', zIndex: 999, pointerEvents: 'none' }} />)}
          {guides.h.map((y, i) => <div key={`h-${i}`} style={{ position: 'absolute', left: -5000, top: y, width: 10000, height: 1, background: '#6366f1', boxShadow: '0 0 6px rgba(99,102,241,.45)', zIndex: 999, pointerEvents: 'none' }} />)}
        </ViewportPortal>
      </ReactFlow>

      {/* 顶部极简画布工具条 */}
      <div className="canvas-toolbar" onContextMenu={(e) => e.preventDefault()}>
        <div className="canvas-board-select-wrap">
          <Spline size={14} />
          <select value={activeCanvas} onChange={(e) => useStore.getState().setActiveCanvas(e.target.value)} title="切换画布">
            {canvasFiles.map((c) => <option key={c.path} value={c.path}>{c.name.replace(/\.canvas$/i, '')}</option>)}
            {!doc && <option value="">未选择画布</option>}
          </select>
          <button className="icon-btn tiny" onClick={onNewCanvas} title="新建画布"><Plus size={15} /></button>
        </div>
        <span className="toolbar-sep" />
        <button className={`tool-btn ${tool === 'select' ? 'active' : ''}`} onClick={() => setTool('select')} title="选择 / 框选（V）"><MousePointer2 size={16} /><span>选择</span></button>
        <button className={`tool-btn ${tool === 'hand' ? 'active' : ''}`} onClick={() => setTool('hand')} title="抓手平移（H 或按住空格）"><Hand size={16} /></button>
        <button className={`tool-btn ${tool === 'connect' ? 'active' : ''}`} onClick={() => { setTool('connect'); pushToast('连线模式：从卡片边缘圆点拖到另一张卡即可连线', 'info'); }} title="连线提示"><Link2 size={16} /></button>
        <span className="toolbar-sep" />
        <button className="tool-btn accent" onClick={() => { const c = centerFlowPoint(); openPointCreate(c.x, c.y); }} title="新建任务卡"><PlusSquare size={16} /><span>任务</span></button>
        <button className="tool-btn" onClick={() => { const c = centerFlowPoint(); addNodes([makeNoteNode('新的想法…', c.x, c.y, '3')]); }} title="添加便签"><StickyNote size={16} /><span>便签</span></button>
        <button className="tool-btn icon-only-toolbar" onClick={() => void insertImage()} title="插入图片到 assets/"><ImagePlus size={16} /></button>
        <button className="tool-btn icon-only-toolbar" onClick={() => { const c = centerFlowPoint(); addNodes([makeGroupNode('新的分组', c.x - 150, c.y - 120, 420, 300, '5')]); }} title="添加分组框"><Group size={16} /></button>
        <button className="tool-btn icon-only-toolbar" onClick={() => setPickerOpen(true)} title="把现有任务放到画布"><Upload size={16} /></button>
        <span className="toolbar-sep" />
        <button className={`icon-btn small ${snapGuidesOn ? 'toggled-on' : ''}`} onClick={() => { const v = !snapGuidesOn; setSnapGuidesOn(v); useStore.getState().updateSettings({ snapGuides: v }); }} title="8px 对齐参考线与吸附"><Magnet size={15} /></button>
        <button className="icon-btn small" onClick={() => void zoomOut({ duration: 200 })} title="缩小"><Minus size={15} /></button>
        <button className="zoom-label" onClick={() => void setViewport({ ...getViewport(), zoom: 1 }, { duration: 250 })} title="恢复 100%">{Math.round(zoom * 100)}%</button>
        <button className="icon-btn small" onClick={() => void zoomIn({ duration: 200 })} title="放大"><Plus size={15} /></button>
        <button className="icon-btn small" onClick={() => void fitView({ padding: 0.2, duration: 350 })} title="适应画布（F）"><Expand size={15} /></button>
      </div>

      {/* 选中对象浮动工具 */}
      {(selectedEdges.length > 0 || selectedNodes.length > 0) && (
        <div className="selection-toolbar">
          {selectedEdges.length > 0 ? (
            <>
              <Type size={14} className="muted-icon" />
              <input
                className="edge-label-input"
                value={edgeLabelDraft}
                onChange={(e) => {
                  setEdgeLabelDraft(e.target.value);
                  const next = edgesRef.current.map((x) => selectedEdges.some((s) => s.id === x.id) ? { ...x, label: e.target.value || undefined } : x);
                  edgesRef.current = next; setEdges(next); scheduleSave(nodesRef.current, next);
                }}
                placeholder="连线文字，如：依赖"
              />
              <button className={`btn btn-ghost btn-xs ${selectedEdges[0]?.data?.dashed ? 'active-soft' : ''}`} onClick={() => {
                pushHistory();
                const next = edgesRef.current.map((x) => selectedEdges.some((s) => s.id === x.id) ? { ...x, data: { ...x.data, dashed: !x.data?.dashed }, style: { ...x.style, strokeDasharray: x.data?.dashed ? undefined : '7 5' } } : x);
                edgesRef.current = next; setEdges(next); scheduleSave(nodesRef.current, next);
              }}>{selectedEdges[0]?.data?.dashed ? '虚线' : '实线'}</button>
              {['#7b85a8', '#6366f1', '#ef5b67', '#14b8a6', '#f59e0b'].map((c) => (
                <button key={c} className="edge-color-dot" style={{ background: c }} onClick={() => {
                  const next = edgesRef.current.map((x) => selectedEdges.some((s) => s.id === x.id) ? { ...x, style: { ...x.style, stroke: c }, markerEnd: { type: MarkerType.ArrowClosed, width: 16, height: 16, color: c } } : x);
                  edgesRef.current = next; setEdges(next); scheduleSave(nodesRef.current, next);
                }} />
              ))}
              <button className="icon-btn small danger-hover" title="删除连线" onClick={() => removeTarget([], selectedEdges.map((e) => e.id))}><Trash2 size={14} /></button>
            </>
          ) : selectedNodes.length === 1 && selectedNodes[0].type === 'note' || selectedNodes.length === 1 && selectedNodes[0].type === 'groupBox' ? (
            <>
              <Palette size={14} className="muted-icon" />
              {['1', '2', '3', '4', '5', '6'].map((c) => <button key={c} className="swatch-btn" style={{ background: NOTE_COLORS[c].accent }} onClick={() => patchNodeData(selectedNodes[0].id, { color: c })} title={NOTE_COLORS[c].name} />)}
            </>
          ) : (
            <>
              <span className="selection-count">已选中 {selectedNodes.length} 项</span>
              <button className="btn btn-ghost btn-xs" onClick={groupSelection}><Group size={13} />打包分组 Ctrl+G</button>
            </>
          )}
          <span className="toolbar-sep" />
          <button className="icon-btn small danger-hover" title="从画布移除（不删原任务）" onClick={() => removeTarget(selectedNodes.map((n) => n.id), selectedEdges.map((e) => e.id))}><Trash2 size={14} /></button>
        </div>
      )}

      {/* 左下角画布状态与提示 */}
      <div className="canvas-status-bar">
        <span className={`save-status-dot ${saveState}`} />
        <span>{saveState === 'saving' ? '正在保存画布…' : saveState === 'error' ? '保存失败' : '已自动保存'}</span>
        {doc && <code title={doc.path}>{doc.path}</code>}
        <span className="status-divider">·</span>
        <span className="canvas-gesture-hint">双击空白建卡 · 右键菜单 · 空格平移 · 滚轮缩放</span>
      </div>

      {/* 右键菜单 */}
      {menu && (
        <>
          <div className="menu-backdrop" onClick={() => setMenu(null)} onContextMenu={(e) => { e.preventDefault(); setMenu(null); }} />
          <div className="context-menu" style={{ left: Math.min(menu.x, (containerRef.current?.clientWidth || 900) - 235), top: Math.min(menu.y, (containerRef.current?.clientHeight || 700) - 330) }} onClick={(e) => e.stopPropagation()}>
            {menu.kind === 'pane' && (
              <>
                <div className="context-menu-title">在画布这里创建</div>
                <button className="menu-item" onClick={() => { openPointCreate(menu.flowX, menu.flowY); setMenu(null); }}><PlusSquare size={15} />新建任务卡<span className="menu-shortcut">双击</span></button>
                <button className="menu-item" onClick={() => { addNodes([makeNoteNode('新想法…', menu.flowX, menu.flowY, '3')]); setMenu(null); }}><StickyNote size={15} />新建便签</button>
                <button className="menu-item" onClick={() => { addNodes([makeGroupNode('分组框', menu.flowX, menu.flowY, 440, 300, '5')]); setMenu(null); }}><Group size={15} />新建分组框</button>
                <button className="menu-item" onClick={() => void handleContextImage(menu.flowX, menu.flowY)}><ImagePlus size={15} />插入图片</button>
                <div className="menu-divider" />
                <button className="menu-item" onClick={() => { setPickerOpen(true); setMenu(null); }}><Search size={15} />放入已有任务</button>
                <button className="menu-item" onClick={() => { void navigator.clipboard?.readText().then((txt) => { if (txt) addNodes([makeNoteNode(txt.slice(0, 500), menu.flowX, menu.flowY, '4')]); }); setMenu(null); }}><Type size={15} />粘贴为便签</button>
                <button className="menu-item" onClick={() => { void fitView({ padding: 0.2, duration: 300 }); setMenu(null); }}><Expand size={15} />适应全部节点<span className="menu-shortcut">F</span></button>
              </>
            )}
            {menu.kind === 'node' && menu.id && (
              <>
                <div className="context-menu-title">节点操作</div>
                {nodes.find((n) => n.id === menu.id)?.type === 'task' && (
                  <button className="menu-item" onClick={() => { const n = nodes.find((x) => x.id === menu.id); if (n) onOpenTask(String(n.data.taskId)); setMenu(null); }}><Maximize2 size={15} />编辑任务详情</button>
                )}
                <button className="menu-item" onClick={() => {
                  const n = nodes.find((x) => x.id === menu.id);
                  if (n && n.type !== 'task') addNodes([{ ...structuredClone(n), id: `${n.type}-${Date.now().toString(36)}`, position: { x: n.position.x + 28, y: n.position.y + 28 }, selected: true }]);
                  setMenu(null);
                }} disabled={nodes.find((n) => n.id === menu.id)?.type === 'task'}><Pin size={15} />复制便签/分组节点</button>
                <button className="menu-item" onClick={() => { pushHistory(); const next = nodesRef.current.map((n) => ({ ...n, selected: n.id === menu.id })); setNodes(next); setMenu(null); }}><MousePointer2 size={15} />单独选中</button>
                <div className="menu-divider" />
                <button className="menu-item danger" onClick={() => { removeTarget([menu.id!]); setMenu(null); }}><Trash2 size={15} />从画布移除<span className="menu-shortcut">Del</span></button>
                <div className="context-footnote">移除卡片不会删除 Markdown 中的任务</div>
              </>
            )}
            {menu.kind === 'edge' && menu.id && (
              <>
                <div className="context-menu-title">连线样式</div>
                <button className="menu-item" onClick={() => focusEdgeLabel(menu.id!)}><Type size={15} />编辑连线标签</button>
                <button className="menu-item" onClick={() => {
                  pushHistory();
                  const next = edgesRef.current.map((x) => x.id === menu.id ? { ...x, data: { ...x.data, dashed: !x.data?.dashed }, style: { ...x.style, strokeDasharray: x.data?.dashed ? undefined : '7 5' } } : x);
                  edgesRef.current = next; setEdges(next); scheduleSave(nodesRef.current, next);
                  setMenu(null);
                }}><Spline size={15} />切换实线 / 虚线</button>
                <button className="menu-item" onClick={() => {
                  pushHistory();
                  const next = edgesRef.current.map((x) => x.id === menu.id ? { ...x, markerEnd: x.markerEnd ? undefined : { type: MarkerType.ArrowClosed, width: 16, height: 16, color: '#7b85a8' } } : x);
                  edgesRef.current = next; setEdges(next); scheduleSave(nodesRef.current, next);
                  setMenu(null);
                }}><Circle size={15} />切换箭头 / 无箭头</button>
                <div className="menu-divider" />
                <button className="menu-item danger" onClick={() => { removeTarget([], [menu.id!]); setMenu(null); }}><Trash2 size={15} />删除连线</button>
              </>
            )}
          </div>
        </>
      )}

      {/* 双击空白处的新建小卡片 */}
      {pointCreate && (
        <PointTaskCreate
          initialX={pointCreate.x}
          initialY={pointCreate.y}
          onClose={() => setPointCreate(null)}
          onCreate={async (title, extra) => {
            const targetFile = scope.type === 'list' ? scope.path : undefined;
            const task = await createTask({ title, due: extra.due, priority: extra.priority, tags: extra.tags, file: targetFile });
            if (task) {
              addNodes([makeTaskNode(task.id, pointCreate.x, pointCreate.y)]);
              setPointCreate(null);
            }
          }}
        />
      )}

      {/* 选择已有任务放到画布 */}
      {pickerOpen && (
        <div className="modal-backdrop" onClick={() => setPickerOpen(false)}>
          <div className="modal-card picker-modal" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header compact-header">
              <div><h3>放入已有任务</h3><p>选择一张工作区卡片放到当前画布，不会复制数据</p></div>
              <button className="icon-btn" onClick={() => setPickerOpen(false)}><X size={18} /></button>
            </div>
            <div className="picker-search"><Search size={16} /><input autoFocus value={pickerQuery} onChange={(e) => setPickerQuery(e.target.value)} placeholder="搜索标题或标签…" /></div>
            <div className="picker-list">
              {filterPickerTasks.map((t) => (
                <button key={t.id} className="picker-item" onClick={() => {
                  const c = centerFlowPoint();
                  addNodes([makeTaskNode(t.id, c.x - 140 + Math.round(Math.random() * 60), c.y - 60 + Math.round(Math.random() * 60))]);
                  setPickerOpen(false);
                  pushToast(`已放入「${t.title}」`, 'success');
                }}>
                  <span className={`prio-mini p-${t.priority}`} />
                  <span className="picker-title">{t.title}</span>
                  <span className="picker-file">{t.listName}</span>
                  <Plus size={16} />
                </button>
              ))}
              {filterPickerTasks.length === 0 && <div className="picker-empty">没有找到匹配的任务</div>}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function PointTaskCreate({ initialX, initialY, onClose, onCreate }: { initialX: number; initialY: number; onClose: () => void; onCreate: (title: string, extra: { due?: string; priority: 'none' | 'high' | 'medium' | 'low'; tags: string[] }) => Promise<void> }) {
  const [value, setValue] = useState('');
  const [busy, setBusy] = useState(false);
  const parsed = parseQuickCapture(value);
  const submit = async () => {
    if (!value.trim() || busy) return;
    setBusy(true);
    await onCreate(parsed.title, { due: parsed.due, priority: parsed.priority, tags: parsed.tags });
    setBusy(false);
  };
  return (
    <div className="point-create-pop" style={{ left: '50%', top: 92, transform: 'translateX(-50%)' }} onClick={(e) => e.stopPropagation()}>
      <form onSubmit={(e) => { e.preventDefault(); void submit(); }}>
        <div className="point-create-head"><PlusSquare size={15} />新建画布任务卡<span>放在 ({Math.round(initialX)}, {Math.round(initialY)})</span></div>
        <input autoFocus value={value} onChange={(e) => setValue(e.target.value)} onKeyDown={(e) => { if (e.key === 'Escape') onClose(); }} placeholder="标题，可写「周五前交方案 #产品 ⏫」" />
        {value && (parsed.due || parsed.tags.length > 0 || parsed.priority !== 'none') && (
          <div className="point-parse-row">{parsed.due && <span>📅 {parsed.due}</span>}{parsed.tags.map((t) => <span key={t}>#{t}</span>)}</div>
        )}
        <div className="point-create-actions"><button type="button" className="btn btn-ghost btn-xs" onClick={onClose}>取消</button><button className="btn btn-primary btn-xs" disabled={!value.trim() || busy}>{busy ? '创建中…' : '放到画布'}</button></div>
      </form>
    </div>
  );
}
