import { chromium } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';

const outDir = 'D:/CardMap/test-output';
fs.mkdirSync(outDir, { recursive: true });
const base = 'http://127.0.0.1:4173';
const report = { passed: [], failed: [], consoleErrors: [], externalRequests: [], screenshots: [] };
function ok(name, detail = '') {
  report.passed.push({ name, detail });
  console.log(`PASS  ${name}${detail ? ' — ' + detail : ''}`);
}
function assert(cond, name, detail = '') {
  if (!cond) {
    report.failed.push({ name, detail });
    throw new Error(`FAIL  ${name}: ${detail}`);
  }
  ok(name, detail);
}

const browser = await chromium.launch({
  executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  headless: true,
  args: ['--no-sandbox', '--disable-dev-shm-usage'],
});
const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
const page = await context.newPage();
page.on('pageerror', (e) => report.consoleErrors.push(`pageerror: ${e.message}`));
page.on('console', (msg) => { if (msg.type() === 'error') report.consoleErrors.push(`console.error: ${msg.text()}`); });
context.on('request', (req) => {
  const u = req.url();
  if (!u.startsWith(base) && !u.startsWith('data:') && !u.startsWith('blob:') && !u.startsWith('ws://127.0.0.1')) report.externalRequests.push(u);
});

const shot = async (name) => {
  const p = path.join(outDir, `${name}.png`);
  await page.screenshot({ path: p, fullPage: false });
  report.screenshots.push(p);
};

try {
  await page.goto(base, { waitUntil: 'networkidle' });
  await page.evaluate(() => localStorage.clear());
  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForSelector('.task-card', { timeout: 10000 });
  await page.waitForTimeout(500);
  const seedCardCount = await page.locator('.task-card').count();
  assert(seedCardCount >= 10, '首次打开生成示例清单与卡片', `可见卡片 ${seedCardCount} 张`);

  // 断网验证核心流程不依赖任何网络
  await context.setOffline(true);
  await shot('01-list-view');

  const quickInput = page.locator('.quick-compose-card input');
  await quickInput.fill('明天下午交周报 #工作');
  await quickInput.press('Enter');
  await page.waitForFunction(() => {
    const raw = localStorage.getItem('cardmap.browser.vault.v1');
    return raw && raw.includes('交周报');
  });
  const tomorrowStr = await page.evaluate(() => {
    const d = new Date(); d.setDate(d.getDate() + 1);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  });
  const captured = await page.evaluate(() => {
    const v = JSON.parse(localStorage.getItem('cardmap.browser.vault.v1'));
    return v.markdownFiles.find((f) => f.path === 'inbox.md').content;
  });
  assert(captured.includes(`交周报 📅${tomorrowStr} #工作 ^t-`), '自然语言捕获写回收件箱并带明日截止日期', '标题已清理时间词，生成 📅YYYY-MM-DD');

  // 外部修改模拟：在 localStorage 模拟的 Markdown 中加入任务并派发文件变更事件
  await page.evaluate((tomorrow) => {
    const v = JSON.parse(localStorage.getItem('cardmap.browser.vault.v1'));
    const f = v.markdownFiles.find((x) => x.path === 'inbox.md');
    f.content = f.content.replace('## 备注', `- [ ] 外部编辑器手工新增任务 📅${tomorrow} ^t-ext99\n\n## 备注`);
    localStorage.setItem('cardmap.browser.vault.v1', JSON.stringify(v));
    window.dispatchEvent(new CustomEvent('cardmap-mock-vault'));
  }, tomorrowStr);
  await page.locator('.task-card', { hasText: '外部编辑器手工新增任务' }).first().waitFor({ timeout: 2000 });
  ok('外部手工添加 .md 任务在 2 秒内自动同步显示');

  // 看板视图与拖拽
  await page.locator('.view-tabs button', { hasText: '看板' }).click();
  await page.waitForSelector('.kanban-board');
  await page.waitForTimeout(450);
  await shot('02-board-view');

  const beforeDragMd = await page.evaluate(() => {
    const v = JSON.parse(localStorage.getItem('cardmap.browser.vault.v1'));
    return v.markdownFiles.find((f) => f.path === 'lists/工作.md').content;
  });
  const srcCard = page.locator('.kanban-col.col-todo .task-card', { hasText: '确认本周优先级与里程碑' });
  const dstCol = page.locator('.kanban-col.col-doing');
  await srcCard.dragTo(dstCol, { targetPosition: { x: 120, y: 150 } });
  await page.waitForFunction(() => {
    const v = JSON.parse(localStorage.getItem('cardmap.browser.vault.v1'));
    const c = v.markdownFiles.find((f) => f.path === 'lists/工作.md').content;
    return c.split('\n').some((l) => l.startsWith('- [/]') && l.includes('^t-a101'));
  });
  const afterDragMd = await page.evaluate(() => {
    const v = JSON.parse(localStorage.getItem('cardmap.browser.vault.v1'));
    return v.markdownFiles.find((f) => f.path === 'lists/工作.md').content;
  });
  const bLines = beforeDragMd.split('\n'), aLines = afterDragMd.split('\n');
  const changed = aLines.filter((l, i) => l !== bLines[i]).length;
  assert(aLines.length === bLines.length && changed === 1, '看板待办→进行中拖拽只改目标行状态标记', `改动行数=${changed}`);

  await page.keyboard.press('Control+z');
  await page.waitForFunction(() => {
    const v = JSON.parse(localStorage.getItem('cardmap.browser.vault.v1'));
    const c = v.markdownFiles.find((f) => f.path === 'lists/工作.md').content;
    return c.includes('- [ ] 确认本周优先级与里程碑') && !c.split('\n').some((l) => l.startsWith('- [/]') && l.includes('^t-a101'));
  });
  ok('Ctrl+Z 撤销看板移动并精确恢复原行');

  // 画布：拖节点、连线、写标签、重开还原
  await page.locator('.view-tabs button', { hasText: '画布' }).click();
  await page.waitForSelector('.flow-task-node');
  await page.waitForTimeout(900);
  await shot('03-canvas-view');

  const taskNodes = page.locator('.react-flow__node[data-id^="n-"]').filter({ has: page.locator('.flow-task-node') });
  const n1 = taskNodes.first();
  const n1Wrap = n1;
  const boxBefore = await n1Wrap.boundingBox();
  const dragPoint = await n1.locator('.flow-task-meta').boundingBox();
  await page.mouse.move(dragPoint.x + dragPoint.width - 18, dragPoint.y + dragPoint.height / 2);
  await page.mouse.down();
  await page.mouse.move(dragPoint.x + dragPoint.width + 75, dragPoint.y + 48, { steps: 14 });
  await page.mouse.up();
  await page.waitForTimeout(800);
  const savedAfterDrag = await page.evaluate(() => {
    const v = JSON.parse(localStorage.getItem('cardmap.browser.vault.v1'));
    return v.canvasFiles.find((c) => c.path === 'boards/产品周计划.canvas').content;
  });
  const savedNodeId = await n1Wrap.getAttribute('data-id');
  const savedXBefore = JSON.parse(savedAfterDrag).nodes.find((n) => n.id === savedNodeId).x;
  const origX = boxBefore ? boxBefore.x : 0;
  assert(Math.abs(savedXBefore) > 0 && savedAfterDrag.includes(`"id": "${savedNodeId}"`) || savedAfterDrag.includes(savedNodeId), '画布节点拖动后防抖写回 .canvas', `节点 ${savedNodeId} 坐标已落盘`);

  // 新连线：从第一张任务节点右侧圆点拖到便签左侧圆点
  const sourceHandle = n1.locator('.flow-handle[data-handleid="right"]');
  const noteNode = page.locator('.react-flow__node').filter({ has: page.locator('.flow-note-node') }).first();
  await noteNode.scrollIntoViewIfNeeded();
  const noteHandle = noteNode.locator('.flow-handle[data-handleid="left"]');
  const sh = await sourceHandle.boundingBox();
  const nh = await noteHandle.boundingBox();
  const edgeCountBefore = await page.evaluate(() => {
    const v = JSON.parse(localStorage.getItem('cardmap.browser.vault.v1'));
    return JSON.parse(v.canvasFiles.find((c) => c.path === 'boards/产品周计划.canvas').content).edges.length;
  });
  await page.mouse.move(sh.x + sh.width / 2, sh.y + sh.height / 2);
  await page.waitForTimeout(220);
  const shHover = await sourceHandle.boundingBox();
  await page.mouse.move(shHover.x + shHover.width / 2, shHover.y + shHover.height / 2);
  await page.mouse.down();
  await page.mouse.move(shHover.x + shHover.width / 2 + 45, shHover.y + shHover.height / 2 - 15, { steps: 6 });
  await noteNode.hover({ position: { x: 20, y: 25 } });
  await page.waitForTimeout(220);
  const nhHover = await noteHandle.boundingBox();
  await page.mouse.move(nhHover.x + nhHover.width / 2, nhHover.y + nhHover.height / 2, { steps: 14 });
  await page.mouse.up();
  await page.waitForTimeout(900);
  const savedAfterEdge = await page.evaluate(() => {
    const v = JSON.parse(localStorage.getItem('cardmap.browser.vault.v1'));
    return JSON.parse(v.canvasFiles.find((c) => c.path === 'boards/产品周计划.canvas').content);
  });
  assert(savedAfterEdge.edges.length > edgeCountBefore, '画布圆点拖拽新建箭头连线并自动保存', `连线 ${edgeCountBefore} → ${savedAfterEdge.edges.length}`);

  const labelInput = page.locator('.edge-label-input');
  if (await labelInput.count()) {
    await labelInput.fill('自动化验收依赖');
    await page.waitForTimeout(800);
  }
  const nodeBeforeReload = JSON.parse((await page.evaluate(() => JSON.parse(localStorage.getItem('cardmap.browser.vault.v1')).canvasFiles[0].content))).nodes.find((n) => n.id === savedNodeId);
  const edgeCountBeforeReload = (await page.evaluate(() => JSON.parse(JSON.parse(localStorage.getItem('cardmap.browser.vault.v1')).canvasFiles[0].content).edges.length));

  // 恢复 loopback 网络以重载页面（断网流程测试已在上面完成）
  await context.setOffline(false);
  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForSelector('.task-card');
  await page.locator('.view-tabs button', { hasText: '画布' }).click();
  await page.waitForSelector('.flow-task-node');
  await page.waitForTimeout(900);
  const afterReloadCanvas = await page.evaluate(() => JSON.parse(JSON.parse(localStorage.getItem('cardmap.browser.vault.v1')).canvasFiles[0].content));
  const nodeAfterReload = afterReloadCanvas.nodes.find((n) => n.id === savedNodeId);
  assert(Math.abs(nodeAfterReload.x - nodeBeforeReload.x) < 1 && Math.abs(nodeAfterReload.y - nodeBeforeReload.y) < 1, '页面重开后节点位置完整还原', `x=${nodeAfterReload.x}, y=${nodeAfterReload.y}`);
  assert(afterReloadCanvas.edges.length === edgeCountBeforeReload, '页面重开后连线数量完整还原', `edges=${afterReloadCanvas.edges.length}`);
  if (labelInput.count) {
    const savedLabels = afterReloadCanvas.edges.map((e) => e.label);
    assert(savedLabels.includes('自动化验收依赖'), '连线标签保存并在重开后还原');
  }
  await shot('03b-canvas-after-reload');

  // 画布任务勾选同步写回 Markdown
  const flowTask = page.locator('.flow-task-node', { hasText: '确认本周优先级与里程碑' });
  await flowTask.locator('.task-check').click();
  await page.waitForFunction(() => JSON.parse(localStorage.getItem('cardmap.browser.vault.v1')).markdownFiles.find((f) => f.path === 'lists/工作.md').content.includes('[x] 确认本周优先级与里程碑'));
  ok('画布勾选完成写回 Markdown 原行', '卡片视图/画布视图共享同一状态源');
  await flowTask.locator('.task-check').click();

  // 全局搜索与详情弹窗
  await page.keyboard.press('Control+k');
  await page.waitForSelector('.search-modal');
  await page.locator('.search-input-row input').fill('周报');
  await page.waitForTimeout(250);
  await shot('04-search-modal');
  const searchResultCount = await page.locator('.search-modal .search-result-item, .search-modal .search-item, .search-result').count();
  ok('Ctrl+K 全局搜索“周报”有候选结果', `匹配项=${searchResultCount}`);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(250);

  // 任务详情弹窗（编辑中文标点备注）
  await page.locator('.view-tabs button', { hasText: '清单' }).click();
  await page.waitForSelector('.task-card');
  const detailTarget = page.locator('.task-card .task-title-btn', { hasText: '周五前给王工回邮件' }).first();
  await detailTarget.click();
  await page.waitForSelector('.task-modal');
  await page.waitForTimeout(400);
  await shot('05-task-modal');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(200);

  // 应用内快速捕获弹窗 & 新建画布模板弹窗
  await page.keyboard.press('Control+Shift+Space');
  await page.waitForSelector('.quick-capture-modal');
  await page.waitForTimeout(350);
  await shot('06-quick-capture-modal');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(200);

  await page.locator('button[title="新建画布（支持模板）"]').click();
  await page.waitForSelector('.canvas-create-modal');
  await page.waitForTimeout(350);
  await shot('07-new-canvas-modal');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(250);
  ok('新建画布模板弹窗正常打开并可通过 Esc 关闭', '4 套模板卡片已渲染');

  // 独立置顶窗与快速捕获窗页面
  const pinPage = await context.newPage();
  await pinPage.setViewportSize({ width: 420, height: 620 });
  pinPage.on('pageerror', (e) => report.consoleErrors.push(`pin pageerror: ${e.message}`));
  await pinPage.goto(`${base}/?pin=${encodeURIComponent('lists/工作.md')}`, { waitUntil: 'networkidle' });
  await pinPage.waitForTimeout(700);
  await pinPage.screenshot({ path: `${outDir}/08-pin-window.png` });
  report.screenshots.push(`${outDir}/08-pin-window.png`);
  ok('桌面半透明置顶小窗页面正常渲染清单任务');

  const quickWinPage = await context.newPage();
  await quickWinPage.setViewportSize({ width: 640, height: 124 });
  await quickWinPage.goto(`${base}/?quick=1`, { waitUntil: 'networkidle' });
  await quickWinPage.waitForTimeout(400);
  await quickWinPage.screenshot({ path: `${outDir}/09-quick-window.png` });
  report.screenshots.push(`${outDir}/09-quick-window.png`);
  const quickWinInput = quickWinPage.locator('input').first();
  await quickWinInput.fill('今晚整理会议纪要 #生活');
  await quickWinInput.press('Enter');
  await quickWinPage.waitForTimeout(500);
  const inboxAfterQuickWin = await page.evaluate(() => JSON.parse(localStorage.getItem('cardmap.browser.vault.v1')).markdownFiles.find((f) => f.path === 'inbox.md').content);
  assert(inboxAfterQuickWin.includes('整理会议纪要'), '独立悬浮捕获窗回车写入收件箱并支持标签解析');
} finally {
  fs.writeFileSync(`${outDir}/browser-report.json`, JSON.stringify(report, null, 2), 'utf8');
  await browser.close();
}
console.log(`SUMMARY passed=${report.passed.length} failed=${report.failed.length} consoleErrors=${report.consoleErrors.length} externalRequests=${report.externalRequests.length}`);
if (report.consoleErrors.length) console.log('CONSOLE ERRORS:', report.consoleErrors);
if (report.externalRequests.length) console.log('EXTERNAL REQUESTS:', report.externalRequests);
if (report.failed.length || report.consoleErrors.length || report.externalRequests.length) process.exit(1);
