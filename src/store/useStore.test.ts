/** @vitest-environment jsdom */
import { beforeEach, describe, expect, it } from 'vitest';
import { useStore } from './useStore';
import { getVaultSnapshot, openWorkspace } from '../lib/backend';
import { parseTasksFromFiles, splitContentLines } from '../lib/markdown';
import type { CardMapSettings } from '../types';

const cleanSettings: CardMapSettings = {
  hideCompletedAfter3s: false, snapGuides: true, showMiniMap: true, notifications: false, remindersEnabled: true,
  defaultList: 'inbox.md', sidebarCollapsed: false, customProjects: [], canvasViewports: {},
};

beforeEach(async () => {
  localStorage.clear();
  useStore.setState({
    tasks: [], mdFiles: [], canvasFiles: [], undoStack: [], hiddenCompletedIds: [], view: 'list',
    scope: { type: 'all' }, activeCanvas: '', toast: null, settings: { ...cleanSettings }, ready: true,
    selectMode: false, selectedIds: [], pendingBlockedPrompt: null,
  });
  await openWorkspace('D:/自动化测试工作区', true);
  await useStore.getState().loadFromDisk(true);
});

describe('跨视图统一数据层、写回与撤销集成测试', () => {
  it('看板列间改状态只改该行 - [ ] -> - [/]，撤销恢复原行，其余字节不变', async () => {
    const beforeSnap = await getVaultSnapshot();
    const beforeDoc = beforeSnap.markdownFiles.find((f) => f.path === 'lists/工作.md')!;
    const target = parseTasksFromFiles(beforeSnap.markdownFiles).tasks.find((t) => t.id === 't-a101')!;
    const oldLines = splitContentLines(beforeDoc.content);

    const ok = await useStore.getState().setTaskStatus(target.id, 'doing');
    expect(ok).toBe(true);
    const afterDoc = (await getVaultSnapshot()).markdownFiles.find((f) => f.path === 'lists/工作.md')!;
    const newLines = splitContentLines(afterDoc.content);
    expect(newLines.length).toBe(oldLines.length);
    expect(newLines[target.line]).toContain('- [/]');
    expect(newLines[target.line]).toContain('^t-a101');
    for (let i = 0; i < oldLines.length; i++) {
      if (i !== target.line) expect(newLines[i]).toBe(oldLines[i]);
    }
    expect(useStore.getState().tasks.find((t) => t.id === target.id)?.status).toBe('doing');

    await useStore.getState().undo();
    const undoneDoc = (await getVaultSnapshot()).markdownFiles.find((f) => f.path === 'lists/工作.md')!;
    expect(undoneDoc.content).toBe(beforeDoc.content);
  });

  it('新建带备注与属性任务、勾选完成自动写完成日，删除后可撤销恢复', async () => {
    const created = await useStore.getState().createTask({
      title: '给王工回邮件 📎', file: 'inbox.md', due: '2026-12-25', priority: 'high', tags: ['沟通', '邮件'], note: '第一行备注\n第二行备注',
    });
    expect(created, JSON.stringify(useStore.getState().toast)).not.toBeNull();
    const id = created!.id;
    const afterCreate = parseTasksFromFiles((await getVaultSnapshot()).markdownFiles).tasks.find((t) => t.id === id)!;
    expect(afterCreate.tags).toEqual(['沟通', '邮件']);
    expect(afterCreate.note).toBe('第一行备注\n第二行备注');

    expect(await useStore.getState().toggleTaskDone(id)).toBe(true);
    const doneTask = parseTasksFromFiles((await getVaultSnapshot()).markdownFiles).tasks.find((t) => t.id === id)!;
    expect(doneTask.status).toBe('done');
    expect(doneTask.completionDate).toBeTruthy();
    expect(doneTask.note).toBe('第一行备注\n第二行备注');

    expect(await useStore.getState().deleteTask(id)).toBe(true);
    expect((await useStore.getState().tasks).find((t) => t.id === id)).toBeUndefined();
    await useStore.getState().undo();
    expect(useStore.getState().tasks.some((t) => t.id === id)).toBe(true);
  });

  it('跨清单移动保持块 ID，并同步更新引用它的 .canvas 节点 file 路径，撤销完整回滚', async () => {
    const ok = await useStore.getState().moveTaskToList('t-a101', 'lists/生活.md');
    expect(ok).toBe(true);
    let snap = await getVaultSnapshot();
    let parsed = parseTasksFromFiles(snap.markdownFiles).tasks;
    expect(parsed.find((t) => t.id === 't-a101')?.file).toBe('lists/生活.md');
    expect(parsed.some((t) => t.file === 'lists/工作.md' && t.id === 't-a101')).toBe(false);
    const canvasDoc = snap.canvasFiles.find((c) => c.path === 'boards/产品周计划.canvas')!;
    const nodeRef = JSON.parse(canvasDoc.content).nodes.find((n: { subpath?: string }) => n.subpath === '#^t-a101');
    expect(nodeRef.file).toBe('lists/生活.md');

    await useStore.getState().undo();
    snap = await getVaultSnapshot();
    expect(parseTasksFromFiles(snap.markdownFiles).tasks.find((t) => t.id === 't-a101')?.file).toBe('lists/工作.md');
    const restoredCanvas = snap.canvasFiles.find((c) => c.path === 'boards/产品周计划.canvas')!;
    expect(JSON.parse(restoredCanvas.content).nodes.find((n: { subpath?: string }) => n.subpath === '#^t-a101').file).toBe('lists/工作.md');
  });

  it('画布模板生成合法 JSON Canvas，添加已有任务不产生重复内容', async () => {
    const path = await useStore.getState().createCanvas('季度路线图', 'project');
    expect(path).toBe('boards/季度路线图.canvas');
    await useStore.getState().addTaskToCanvas(path!, 't-b202');
    const doc = (await getVaultSnapshot()).canvasFiles.find((c) => c.path === path)!;
    const parsed = JSON.parse(doc.content);
    expect(parsed.nodes.some((n: { subpath?: string }) => n.subpath === '#^t-b202')).toBe(true);
    expect(parsed.nodes.some((n: { type: string }) => n.type === 'group')).toBe(true);
    const countBefore = parsed.nodes.filter((n: { subpath?: string }) => n.subpath === '#^t-b202').length;
    await useStore.getState().addTaskToCanvas(path!, 't-b202');
    const docAgain = (await getVaultSnapshot()).canvasFiles.find((c) => c.path === path)!;
    expect(JSON.parse(docAgain.content).nodes.filter((n: { subpath?: string }) => n.subpath === '#^t-b202').length).toBe(countBefore);
  });

  it('项目分组 +标记解析、写回与清除、快速捕获识别 +项目 均符合约定', async () => {
    const { parseQuickCapture } = await import('../lib/markdown');
    expect(await useStore.getState().updateTask('t-a101', { project: 'ReaderAPI' })).toBe(true);
    let doc = (await getVaultSnapshot()).markdownFiles.find((f) => f.path === 'lists/工作.md')!;
    let t = parseTasksFromFiles([doc]).tasks.find((x) => x.id === 't-a101')!;
    expect(t.project).toBe('ReaderAPI');
    expect(t.title).toBe('确认本周优先级与里程碑');
    expect(doc.content.split('\n').find((l) => l.includes('^t-a101'))).toContain('+ReaderAPI #产品');

    expect(await useStore.getState().updateTask('t-a101', { project: null })).toBe(true);
    doc = (await getVaultSnapshot()).markdownFiles.find((f) => f.path === 'lists/工作.md')!;
    t = parseTasksFromFiles([doc]).tasks.find((x) => x.id === 't-a101')!;
    expect(t.project).toBeUndefined();
    expect(doc.content).not.toContain('+ReaderAPI');

    const parsed = parseQuickCapture('明天修复接口 +ReaderAPI #后端');
    expect(parsed.project).toBe('ReaderAPI');
    expect(parsed.tags).toEqual(['后端']);
    expect(parsed.title).not.toContain('+ReaderAPI');
  });

  it('多选批量删除跨文件且含多行描述任务，单次撤销按原字节完整恢复', async () => {
    const ids = ['t-a101', 't-a102', 't-b201'];
    const beforeSnap = await getVaultSnapshot();
    const workBefore = beforeSnap.markdownFiles.find((f) => f.path === 'lists/工作.md')!.content;
    const inboxBefore = beforeSnap.markdownFiles.find((f) => f.path === 'inbox.md')!.content;
    const removedLineCount = ids.map((id) => useStore.getState().tasks.find((t) => t.id === id)!.rawLines.length).reduce((a, b) => a + b, 0);

    useStore.getState().setSelectMode(true);
    ids.forEach((id) => useStore.getState().toggleSelected(id));
    expect(useStore.getState().selectedIds).toHaveLength(3);

    const deleted = await useStore.getState().batchDeleteTasks(useStore.getState().selectedIds);
    expect(deleted).toBe(3);
    expect(useStore.getState().selectedIds).toHaveLength(0);
    expect(useStore.getState().selectMode).toBe(false);
    const afterSnap = await getVaultSnapshot();
    expect(parseTasksFromFiles(afterSnap.markdownFiles).tasks.some((t) => ids.includes(t.id))).toBe(false);
    // 精确核对：两文件总行数合计恰好减少被删块（含多行描述）的总行数，其余任务与原文不变
    const afterLines = splitContentLines(afterSnap.markdownFiles.find((f) => f.path === 'lists/工作.md')!.content).length
      + splitContentLines(afterSnap.markdownFiles.find((f) => f.path === 'inbox.md')!.content).length;
    const beforeLines = splitContentLines(workBefore).length + splitContentLines(inboxBefore).length;
    expect(afterLines).toBe(beforeLines - removedLineCount);
    const beforeCount = parseTasksFromFiles(beforeSnap.markdownFiles).tasks.length;
    expect(parseTasksFromFiles(afterSnap.markdownFiles).tasks.length).toBe(beforeCount - 3);

    await useStore.getState().undo();
    const undone = await getVaultSnapshot();
    expect(undone.markdownFiles.find((f) => f.path === 'lists/工作.md')!.content).toBe(workBefore);
    expect(undone.markdownFiles.find((f) => f.path === 'inbox.md')!.content).toBe(inboxBefore);
    expect(removedLineCount).toBeGreaterThanOrEqual(3);
  });

  it('批量移动到项目与批量完成可撤销；新建/重命名/取消项目分组闭环正常', async () => {
    const ids = ['t-a101', 't-b201'];
    const origProj = ids.map((id) => useStore.getState().tasks.find((t) => t.id === id)?.project);

    useStore.getState().createProject('新项目组');
    expect(useStore.getState().scope).toEqual({ type: 'project', name: '新项目组' });
    expect(useStore.getState().settings.customProjects).toContain('新项目组');

    expect(await useStore.getState().batchUpdateTasks(ids, { project: '新项目组' })).toBe(true);
    ids.forEach((id) => expect(useStore.getState().tasks.find((t) => t.id === id)?.project).toBe('新项目组'));

    await useStore.getState().undo();
    ids.forEach((id, i) => expect(useStore.getState().tasks.find((t) => t.id === id)?.project).toBe(origProj[i]));

    expect(await useStore.getState().batchUpdateTasks(ids, { status: 'done' })).toBe(true);
    ids.forEach((id) => expect(useStore.getState().tasks.find((t) => t.id === id)?.status).toBe('done'));
    await useStore.getState().undo();
    ids.forEach((id) => expect(useStore.getState().tasks.find((t) => t.id === id)?.status).toBe('todo'));

    await useStore.getState().renameProject('新项目组', 'ReaderAPI');
    expect(useStore.getState().settings.customProjects).toContain('ReaderAPI');
    expect(useStore.getState().settings.customProjects).not.toContain('新项目组');

    await useStore.getState().batchUpdateTasks(ids, { project: 'ReaderAPI' });
    await useStore.getState().removeProjectGroup('ReaderAPI');
    ids.forEach((id) => expect(useStore.getState().tasks.find((t) => t.id === id)?.project).toBeUndefined());
  });

  it('代码目前状态、星标与提醒时间写入本地文件行并可独立清除、改值不残留旧标记', async () => {
    const created = await useStore.getState().createTask({
      title: 'OrderAPI 订单接口改造', file: 'inbox.md', codeStage: 'local', starred: true, remindAt: '2026-12-25 15:30', tags: ['接口'],
    });
    expect(created).not.toBeNull();
    const id = created!.id;
    const getLine = async () => (await getVaultSnapshot()).markdownFiles.find((f) => f.path === 'inbox.md')!.content.split('\n').find((l) => l.includes(`^${id}`)) || '';
    let line = await getLine();
    expect(line).toContain('代码:本地开发');
    expect(line).toContain('⭐');
    expect(line).toContain('⏰2026-12-25T15:30');
    expect(created!.title).toBe('OrderAPI 订单接口改造');

    expect(await useStore.getState().updateTask(id, { codeStage: 'testing', remindAt: '2026-12-25T18:00', starred: true })).toBe(true);
    line = await getLine();
    expect(line).toContain('代码:测试中');
    expect(line).not.toContain('本地开发');
    expect(line).toContain('⏰2026-12-25T18:00');
    expect(line).not.toContain('15:30');

    expect(await useStore.getState().updateTask(id, { codeStage: null, remindAt: null, starred: false })).toBe(true);
    line = await getLine();
    expect(line).not.toContain('代码:');
    expect(line).not.toContain('⭐');
    expect(line).not.toContain('⏰');
    expect(line).toContain('#接口');
  });

  it('批量修改代码目前状态支持单次撤销按原字节恢复，跨文件混合属性也不丢标签与项目', async () => {
    const ids = ['t-a101', 't-a102', 't-b201'];
    const beforeInbox = (await getVaultSnapshot()).markdownFiles.find((f) => f.path === 'inbox.md')!.content;
    expect(await useStore.getState().batchUpdateTasks(ids, { codeStage: 'rework' })).toBe(true);
    for (const id of ids) {
      const t = useStore.getState().tasks.find((x) => x.id === id)!;
      expect(t.codeStage).toBe('rework');
      expect(t.rawLine).toContain('代码:打回修复');
    }
    await useStore.getState().undo();
    const afterUndoInbox = (await getVaultSnapshot()).markdownFiles.find((f) => f.path === 'inbox.md')!.content;
    expect(afterUndoInbox).toBe(beforeInbox);
    ids.forEach((id) => expect(useStore.getState().tasks.find((x) => x.id === id)?.codeStage).toBeUndefined());
  });

  it('进入受阻弹出原因提示：确认落盘原因行、不污染描述，移出自动清除且撤销按字节恢复', async () => {
    const t = useStore.getState().tasks.find((x) => x.status !== 'blocked')!;
    const beforeSnap = (await getVaultSnapshot()).markdownFiles.find((f) => f.path === t.file)!.content;

    // 1. 发起移入受阻 -> 先弹窗，不落盘
    await useStore.getState().setTaskStatus(t.id, 'blocked');
    expect(useStore.getState().pendingBlockedPrompt?.taskIds).toEqual([t.id]);
    expect((await getVaultSnapshot()).markdownFiles.find((f) => f.path === t.file)!.content).toBe(beforeSnap);

    // 2. 确认填写原因 -> 落盘 [-] + 原因行，原有描述不变
    await useStore.getState().confirmBlockedReason('等待外部接口联调');
    expect(useStore.getState().pendingBlockedPrompt).toBeNull();
    let fresh = useStore.getState().tasks.find((x) => x.id === t.id)!;
    expect(fresh.status).toBe('blocked');
    expect(fresh.blockedReason).toBe('等待外部接口联调');
    expect(fresh.note).toBe(t.note);
    const afterReasonContent = (await getVaultSnapshot()).markdownFiles.find((f) => f.path === t.file)!.content;
    expect(afterReasonContent).toContain('🚫 受阻原因：等待外部接口联调');

    // 3. 修改原因不会叠出多条原因行
    useStore.getState().openBlockedReasonPrompt([t.id]);
    await useStore.getState().confirmBlockedReason('改等客户确认方案');
    fresh = useStore.getState().tasks.find((x) => x.id === t.id)!;
    expect(fresh.blockedReason).toBe('改等客户确认方案');
    const afterEditContent = (await getVaultSnapshot()).markdownFiles.find((f) => f.path === t.file)!.content;
    expect(afterEditContent.split('🚫 受阻原因：').length - 1).toBe(1);

    // 4. 暂不填写路径：另找一张非受阻卡 skip -> 进入受阻但无原因行
    const t2 = useStore.getState().tasks.find((x) => x.id !== t.id && x.status !== 'blocked')!;
    await useStore.getState().setTaskStatus(t2.id, 'blocked');
    await useStore.getState().skipBlockedReason();
    const t2Fresh = useStore.getState().tasks.find((x) => x.id === t2.id)!;
    expect(t2Fresh.status).toBe('blocked');
    expect(t2Fresh.blockedReason).toBeUndefined();

    // 5. 移出受阻自动清除原因行；撤销一次字节级恢复移出前状态
    const beforeLeaveContent = (await getVaultSnapshot()).markdownFiles.find((f) => f.path === t.file)!.content;
    await useStore.getState().setTaskStatus(t.id, 'doing');
    expect(useStore.getState().pendingBlockedPrompt).toBeNull();
    fresh = useStore.getState().tasks.find((x) => x.id === t.id)!;
    expect(fresh.status).toBe('doing');
    expect(fresh.blockedReason).toBeUndefined();
    expect((await getVaultSnapshot()).markdownFiles.find((f) => f.path === t.file)!.content).not.toContain('改等客户确认方案');

    await useStore.getState().undo();
    const afterUndo = (await getVaultSnapshot()).markdownFiles.find((f) => f.path === t.file)!.content;
    expect(afterUndo).toBe(beforeLeaveContent);
    expect(afterEditContent).not.toBe(beforeLeaveContent);
  });
});
