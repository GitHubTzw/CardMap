import { chromium } from 'playwright-core';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

const EXE = 'D:\\CardMap\\release\\CardMap.exe';
const PORT = process.env.CARDMAP_CDP_PORT || '9367';
const outDir = 'D:\\CardMap\\test-output';
const docImgDir = 'D:\\CardMap\\docs\\images';
fs.mkdirSync(outDir, { recursive: true });

const cfgPath = path.join(os.homedir(), 'AppData', 'Roaming', 'cn.cardmap.desktop', 'app-config.json');
const origCfg = fs.readFileSync(cfgPath);
const realInbox = path.join(os.homedir(), 'Documents', 'CardMap', 'inbox.md');
const origRealInbox = fs.existsSync(realInbox) ? fs.readFileSync(realInbox) : null;

const tmp = `D:\\CardMapShowcase_${Date.now()}`;
fs.mkdirSync(path.join(tmp, 'boards'), { recursive: true });
const now = new Date();
const fmtD = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const today = fmtD(now);
const addD = (n) => { const d = new Date(now); d.setDate(d.getDate() + n); return fmtD(d); };
const tomorrow = addD(1), plus2 = addD(2), plus5 = addD(5), plus12 = addD(12), minus2 = addD(-2);

const inboxMd = [
  '# 收件箱', '',
  `- [ ] 整理个人知识库标签收敛方案 📅${tomorrow} #产品 ⭐ +效率工具 ^t-inb1`,
  `  > 把重复标签合并为 8 个核心维度，统一命名与颜色`,
  `- [ ] 本地 Markdown 双向同步边界用例核对 📅${today} #开发 +CardMap ^t-inb2`,
  `  > 验证图片 assets 相对路径与多端编辑冲突的收敛策略`,
  `- [ ] 周五团队分享会案例收集 📅${plus2} #分享 ^t-inb3`,
  `- [x] 月度复盘模板整理 ✅${today} ^t-inb4`,
  '',
].join('\n');

const workMd = [
  '# 产品研发', '',
  `- [/] 个人效能工作台毛玻璃 UI 重构 ⏫ 📅${today} ⏰${today}T23:30 #UI ⭐ 代码:预发验证 +CardMap ^t-w01`,
  `  > **全站玻璃质感升级**：统一深蓝雾面侧栏、KPI 总览卡与项目进度看板。`,
  `  > - 卡片支持本地图片与两行摘要`,
  `  > - 字重保持轻量，标签扁平化`,
  `- [/] 列表虚拟滚动与大数据量渲染优化 🔼 📅${today} #性能 代码:测试中 +CardMap ^t-w02`,
  `  > 目标 5000 条卡片滚动帧率稳定 60fps，首屏渲染控制在 80ms 内。`,
  `- [!] 外部目录锁文件冲突重试策略 ⏫ 📅${today} #后端 代码:打回修复 +CardMap ^t-w03`,
  `  > 阻塞原因：云盘同步客户端短暂锁定文件句柄，需加指数退避重试`,
  `- [ ] 画布分组框自动吸附对齐功能 📅${tomorrow} #画布 代码:联调自测 +CardMap ^t-w04`,
  `  > 拖动节点靠近网格时自动对齐，支持方向键微调位置`,
  `- [x] 本地图片存储与预览链路完成 ✅${today} #功能 代码:已上线 +CardMap ^t-w05`,
  `- [x] 开机自启与托盘静默驻留 ✅${minus2} #系统 代码:已上线 +效率工具 ^t-w06`,
  `- [ ] 用户反馈标签体系重构 ⭐ 📅${plus5} #体验 代码:本地开发 +效率工具 ^t-w07`,
  `- [/] 全局搜索毫秒级索引调优 📅${today} ⏰${today}T23:45 #性能 代码:本地开发 +效率工具 ^t-w08`,
  `- [ ] 季度版本发布评审会 📅${today} ⏰${today}T23:50 #发布 +数据平台 ^t-w09`,
  `- [ ] 数据看板导出报表字段对齐 📅${plus12} #数据 +数据平台 ^t-w10`,
  `- [ ] 接口响应耗时埋点看板 📅${plus2} #数据 代码:本地开发 +数据平台 ^t-w11`,
  '',
].join('\n');

const canvasJson = {
  nodes: [
    { id: 'grp1', type: 'group', label: '个人效能工作台 · 核心链路', x: -40, y: -50, width: 1060, height: 430, color: '4' },
    { id: 'n1', type: 'file', file: '产品研发.md', subpath: '#^t-w01', x: 20, y: 20, width: 300, height: 130 },
    { id: 'n2', type: 'file', file: '产品研发.md', subpath: '#^t-w02', x: 370, y: 20, width: 300, height: 130 },
    { id: 'n3', type: 'file', file: '产品研发.md', subpath: '#^t-w03', x: 710, y: 20, width: 300, height: 130 },
    { id: 'n4', type: 'text', text: '## 设计原则\n- 深蓝雾面侧栏 + 柔光渐变背景\n- 半透白毛玻璃卡片承载内容\n- 字重克制、标签扁平小页签', x: 20, y: 230, width: 300, height: 130, color: '3' },
    { id: 'n5', type: 'text', text: '## 数据闭环\n纯本地 Markdown 实时写回\n图片只存工作区 assets/\n零云端上传，离线可用', x: 370, y: 230, width: 300, height: 130, color: '5' },
  ],
  edges: [
    { id: 'e1', fromNode: 'n1', toNode: 'n2', fromSide: 'right', toSide: 'left', label: '组件规范同步' },
    { id: 'e2', fromNode: 'n2', toNode: 'n3', fromSide: 'right', toSide: 'left', label: '性能基线验证' },
    { id: 'e3', fromNode: 'n4', toNode: 'n1', fromSide: 'top', toSide: 'bottom' },
    { id: 'e4', fromNode: 'n5', toNode: 'n2', fromSide: 'top', toSide: 'bottom' },
  ],
};

const results = [];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let browser = null;
try {
  spawnSync('powershell', ['-NoProfile', '-Command', "Get-Process -Name 'cardmap' -ErrorAction SilentlyContinue | Stop-Process -Force"], { stdio: 'ignore' });
  await sleep(600);
  fs.writeFileSync(path.join(tmp, 'inbox.md'), inboxMd, 'utf8');
  fs.writeFileSync(path.join(tmp, '产品研发.md'), workMd, 'utf8');
  fs.writeFileSync(path.join(tmp, 'boards', '产品规划.canvas'), JSON.stringify(canvasJson, null, 2), 'utf8');
  fs.writeFileSync(cfgPath, JSON.stringify({ lastWorkspace: tmp }), 'utf8');
  spawn(EXE, [], { env: { ...process.env, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${PORT}` }, stdio: 'ignore' });
  for (let i = 0; i < 60; i++) {
    try { const l = await (await fetch(`http://127.0.0.1:${PORT}/json`)).json(); if (l.some((x) => x.url.includes('tauri.localhost'))) break; } catch {}
    await sleep(500);
  }
  browser = await chromium.connectOverCDP(`http://127.0.0.1:${PORT}`);
  const ctx = browser.contexts()[0];
  const main = ctx.pages().find((x) => x.url().includes('tauri.localhost') && !x.url().includes('pin=')) || ctx.pages()[0];
  await main.evaluate(async (p) => { await window.__TAURI_INTERNALS__.invoke('open_workspace', { path: p, forceSeed: false }); }, tmp);
  await main.reload({ waitUntil: 'load' });
  await main.waitForSelector('[data-testid="dashboard-view"]', { timeout: 15000 });
  await sleep(1500);
  // 关掉可能出现的其他浮层（确保没有弹窗遮挡）
  await main.keyboard.press('Escape');
  await sleep(400);

  // 1. 工作总览
  await main.screenshot({ path: path.join(outDir, '80-glass-dashboard-hero.png') });
  fs.copyFileSync(path.join(outDir, '80-glass-dashboard-hero.png'), path.join(docImgDir, 'screenshot-dashboard.png'));
  results.push('dashboard ok');

  // 2. 清单视图（选全部任务，展示按清单分组）
  await main.click('[data-view-tab="list"]');
  await main.waitForSelector('.task-card');
  await sleep(1200);
  await main.screenshot({ path: path.join(outDir, '81-glass-list-hero.png') });
  fs.copyFileSync(path.join(outDir, '81-glass-list-hero.png'), path.join(docImgDir, 'screenshot-list.png'));
  results.push('list ok');

  // 3. 看板视图
  await main.click('[data-view-tab="board"]');
  await sleep(1200);
  await main.screenshot({ path: path.join(outDir, '82-glass-board-hero.png') });
  fs.copyFileSync(path.join(outDir, '82-glass-board-hero.png'), path.join(docImgDir, 'screenshot-board.png'));
  results.push('board ok');

  // 4. 画布视图：点击侧栏的画布文件
  const cvRow = main.locator('.canvas-nav-row').first();
  if (await cvRow.count()) {
    await cvRow.click();
  } else {
    await main.click('[data-view-tab="canvas"]');
  }
  await sleep(1800);
  // 适配视图让节点居中
  await main.keyboard.press('f').catch(() => {});
  await sleep(600);
  await main.screenshot({ path: path.join(outDir, '83-glass-canvas-hero.png') });
  fs.copyFileSync(path.join(outDir, '83-glass-canvas-hero.png'), path.join(docImgDir, 'screenshot-canvas.png'));
  results.push('canvas ok');

  // 5. 任务编辑表单弹窗
  await main.click('[data-view-tab="list"]');
  await main.waitForSelector('.task-card');
  await sleep(600);
  await main.locator('.task-card').filter({ hasText: '个人效能工作台毛玻璃 UI 重构' }).first().locator('.task-title-btn').click({ button: 'right' });
  await sleep(250);
  await main.locator('.card-menu .menu-item').filter({ hasText: '编辑详情与描述' }).click();
  await main.waitForSelector('.task-modal');
  await sleep(700);
  await main.screenshot({ path: path.join(outDir, '84-glass-modal-hero.png') });
  fs.copyFileSync(path.join(outDir, '84-glass-modal-hero.png'), path.join(docImgDir, 'screenshot-modal.png'));
  await main.keyboard.press('Escape');
  await sleep(300);

  // 6. 桌面便签截图
  await main.evaluate(async () => { await window.__TAURI_INTERNALS__.invoke('open_pin_window', { pinKey: 'all' }); });
  await sleep(2200);
  const pinPage = ctx.pages().find((p) => p.url().includes('pin='));
  if (pinPage) {
    await pinPage.locator('.pin-list').evaluate((el) => { el.scrollTop = 0; });
    await sleep(300);
    await pinPage.screenshot({ path: path.join(outDir, '85-glass-pin-hero.png') });
  }
  results.push('pin ok');
  console.log('SHOWCASE DONE:', results.join(', '));
} catch (err) {
  console.error('SHOWCASE ERROR', err);
  results.push('FAILED');
} finally {
  try { if (browser) await browser.close(); } catch {}
  spawnSync('powershell', ['-NoProfile', '-Command', "Get-Process -Name 'cardmap' -ErrorAction SilentlyContinue | Stop-Process -Force"], { stdio: 'ignore' });
  await sleep(1200);
  fs.writeFileSync(cfgPath, origCfg);
  if (fs.existsSync(tmp)) fs.rmSync(tmp, { recursive: true, force: true });
  const clean = Buffer.compare(fs.readFileSync(cfgPath), origCfg) === 0 && (!origRealInbox || Buffer.compare(fs.readFileSync(realInbox), origRealInbox) === 0) && !fs.existsSync(tmp);
  console.log(clean ? 'CLEANUP VERIFIED (config & real inbox byte-identical)' : 'CLEANUP FAILED');
  const child = spawn(EXE, [], { detached: true, stdio: 'ignore' });
  child.unref();
}
process.exit(results.includes('FAILED') || !results.length ? 1 : 0);
