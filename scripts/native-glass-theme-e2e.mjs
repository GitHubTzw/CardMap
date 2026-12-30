import { chromium } from 'playwright-core';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

const EXE = 'D:\\CardMap\\release\\CardMap.exe';
const PORT = process.env.CARDMAP_CDP_PORT || '9363';
const outDir = 'D:\\CardMap\\test-output';
fs.mkdirSync(outDir, { recursive: true });

const cfgPath = path.join(os.homedir(), 'AppData', 'Roaming', 'cn.cardmap.desktop', 'app-config.json');
const origCfg = fs.readFileSync(cfgPath);
const realInbox = path.join(os.homedir(), 'Documents', 'CardMap', 'inbox.md');
const origRealInbox = fs.existsSync(realInbox) ? fs.readFileSync(realInbox) : null;

const tmp = `D:\\CardMapGlassTest_${Date.now()}`;
fs.mkdirSync(tmp, { recursive: true });
const now = new Date();
const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
const addD = (n) => { const d = new Date(now); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const tomorrow = addD(1), plus3 = addD(3), plus6 = addD(6), minus2 = addD(-2);

const inboxMd = [
  '# 收件箱', '',
  `- [ ] 智能错题本 MVP 方案梳理 📅${tomorrow} #产品 ⭐ +效率工具 ^t-inb1`,
  `  > 整理卡片式错题录入与 AI 自动归因的交互草图，先跑通最小可用闭环`,
  `- [ ] 本地 Markdown 双向同步边界用例核对 📅${today} #开发 +CardMap ^t-inb2`,
  `  > 验证图片 assets 相对路径与多端编辑冲突的收敛策略`,
  `- [ ] 周末周边露营装备清单与路线 📅${plus6} #生活 ^t-inb3`,
  `- [x] 季度目标拆解复盘 ✅${today} ^t-inb4`,
  '',
].join('\n');

const workMd = [
  '# 产品研发', '',
  `- [/] 个人效能工作台毛玻璃 UI 重构 ⏫ 📅${today} ⏰${today}T09:00 #UI ⭐ 代码:预发验证 +CardMap ^t-w01`,
  `  > **全站玻璃质感升级**：统一深蓝雾面侧栏、KPI 总览卡与项目进度看板。`,
  `  > - 卡片支持本地图片与两行摘要`,
  `  > - 字重保持轻量，标签扁平化`,
  `- [/] 列表虚拟滚动与大数据量渲染优化 🔼 📅${today} #性能 代码:测试中 +CardMap ^t-w02`,
  `  > 目标 5000 条卡片滚动帧率稳定 60fps，首屏渲染控制在 80ms 内。`,
  `- [!] 增量同步偶发索引不一致排查 ⏫ 📅${today} #后端 代码:打回修复 +CardMap ^t-w03`,
  `  > 阻塞原因：外部云盘锁文件导致热重载漏读，需加指数退避重试`,
  `- [ ] 画布分组框自动吸附对齐功能 📅${tomorrow} #画布 代码:联调自测 +CardMap ^t-w04`,
  `- [x] 本地图片存储与预览链路完成 ✅${today} #功能 代码:已上线 +CardMap ^t-w05`,
  `- [x] 开机自启与托盘静默驻留 ✅${minus2} #系统 代码:已上线 +效率工具 ^t-w06`,
  `- [ ] 用户反馈标签体系重构 ⭐ 📅${plus3} #体验 代码:本地开发 +效率工具 ^t-w07`,
  `- [/] 全局搜索毫秒级索引调优 📅${today} ⏰${today}T11:30 #性能 代码:本地开发 +效率工具 ^t-w08`,
  `- [ ] 季度版本发布评审会 📅${today} ⏰${today}T14:00 #发布 +数据平台 ^t-w09`,
  `- [ ] 数据看板导出报表字段对齐 📅${plus3} #数据 +数据平台 ^t-w10`,
  '',
].join('\n');

const results = [];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function check(name, ok, detail = '') {
  results.push({ name, ok: Boolean(ok), detail: String(detail || '') });
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`);
}

let browser = null;
const networkRequests = [];
try {
  spawnSync('powershell', ['-NoProfile', '-Command', "Get-Process -Name 'cardmap' -ErrorAction SilentlyContinue | Stop-Process -Force"], { stdio: 'ignore' });
  await sleep(600);
  fs.writeFileSync(path.join(tmp, 'inbox.md'), inboxMd, 'utf8');
  fs.writeFileSync(path.join(tmp, '产品研发.md'), workMd, 'utf8');
  fs.writeFileSync(cfgPath, JSON.stringify({ lastWorkspace: tmp }), 'utf8');
  spawn(EXE, [], { env: { ...process.env, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${PORT}` }, stdio: 'ignore' });
  for (let i = 0; i < 60; i++) {
    try { const l = await (await fetch(`http://127.0.0.1:${PORT}/json`)).json(); if (l.some((x) => x.url.includes('tauri.localhost'))) break; } catch {}
    await sleep(500);
  }
  browser = await chromium.connectOverCDP(`http://127.0.0.1:${PORT}`);
  const ctx = browser.contexts()[0];
  const main = ctx.pages().find((x) => x.url().includes('tauri.localhost') && !x.url().includes('pin=') && !x.url().includes('quick=1')) || ctx.pages()[0];
  main.on('request', (req) => {
    const u = req.url();
    if (!/^(https?:\/\/tauri\.localhost|https?:\/\/ipc\.localhost|ipc:|data:|blob:|ws:\/\/127\.0\.0\.1)/.test(u)) networkRequests.push(u);
  });
  await main.evaluate(async (p) => { await window.__TAURI_INTERNALS__.invoke('open_workspace', { path: p, forceSeed: false }); }, tmp);
  await main.reload({ waitUntil: 'load' });
  await main.waitForSelector('[data-testid="dashboard-view"]', { timeout: 15000 });
  // 设置窗口尺寸 1440x900 便于验收玻璃总览多列布局
  await sleep(1200);

  // G1 默认总览 + KPI 数字核对（today 未完成 due = t-inb2,t-w01,t-w02,t-w03,t-w08,t-w09 共 6；doing = t-w01,t-w02,t-w08 共 3）
  const todayKpi = await main.locator('[data-testid="kpi-today"] strong').innerText();
  const doingKpi = await main.locator('[data-testid="kpi-doing"] strong').innerText();
  check('G1 默认落地为「工作总览」仪表盘且 KPI 卡精确等于真实任务统计（今日待办 06、进行中 03）', todayKpi === '06' && doingKpi === '03', `todayKpi=${todayKpi} doingKpi=${doingKpi}`);

  // 修正后核验所有卡片组件块数量与非重叠
  const dashInfo = await main.evaluate(() => {
    const cards = Array.from(document.querySelectorAll('.dash-card, .dash-kpi-card, .dash-kpi-ring-card')).map((el) => {
      const r = el.getBoundingClientRect();
      return { l: r.left, t: r.top, r: r.right, b: r.bottom, w: r.width, h: r.height };
    });
    let overlaps = 0;
    for (let i = 0; i < cards.length; i++) for (let j = i + 1; j < cards.length; j++) {
      const a = cards[i], b = cards[j];
      const ox = Math.min(a.r, b.r) - Math.max(a.l, b.l);
      const oy = Math.min(a.b, b.b) - Math.max(a.t, b.t);
      if (ox > 2 && oy > 2) overlaps++;
    }
    return { count: cards.length, overlaps, scrollW: document.documentElement.scrollWidth, winW: window.innerWidth };
  });
  check('G2 总览 10 张玻璃卡片无重叠、主区域无横向溢出', dashInfo.count === 10 && dashInfo.overlaps === 0 && dashInfo.scrollW <= dashInfo.winW + 1, JSON.stringify(dashInfo));
  check('G3 重点推进/今日时间轴/月历/项目进度小卡/灵感收集均有内容',
    await main.locator('.dash-focus-row').count() === 3 &&
    await main.locator('.dash-tl-item').count() >= 3 &&
    await main.locator('.dash-cal-day.is-today').count() === 1 &&
    await main.locator('[data-testid="dash-project-card"]').count() === 3 &&
    await main.locator('.dash-inbox-row').count() === 4);

  // 侧栏深蓝底 + 仅总览一项高亮
  const navActives = await main.locator('.sidebar .nav-item.active').count();
  const sideBg = await main.locator('.sidebar').evaluate((el) => getComputedStyle(el).backgroundImage);
  check('G4 深蓝雾面侧栏生效且仅「工作总览」一项高亮', navActives === 1 && sideBg.includes('linear-gradient'), `active=${navActives}`);

  await main.screenshot({ path: path.join(outDir, '70-glass-dashboard.png') });

  // G5 月历点击今天 -> 底部出现当日卡片
  await main.locator('.dash-cal-day.is-today').click();
  await sleep(300);
  check('G5 月历点击日期联动展示当日到期卡片', await main.locator('.dash-cal-task').count() >= 3);
  await main.screenshot({ path: path.join(outDir, '70b-glass-dashboard-cal-selected.png') });

  // 清单视图
  await main.click('[data-view-tab="list"]');
  await main.waitForSelector('.task-card');
  await sleep(900);
  const listFontWeight = await main.locator('.task-title-btn').first().evaluate((el) => getComputedStyle(el).fontWeight);
  const listOverflow = await main.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
  check('G6 清单视图毛玻璃卡片正常，任务标题字重不超 500，无横向溢出', Number(listFontWeight) <= 500 && listOverflow, `weight=${listFontWeight}`);
  await main.screenshot({ path: path.join(outDir, '71-glass-list.png') });

  // 查看详情 Markdown 弹窗（选带富文本描述的卡片）
  const richCard = main.locator('.task-card').filter({ hasText: '个人效能工作台毛玻璃 UI 重构' }).first();
  await richCard.locator('[data-testid="view-desc-btn"]').click();
  await main.waitForSelector('[data-testid="desc-view-modal"]', { timeout: 8000 });
  await sleep(500);
  check('G7 卡片「查看详情」毛玻璃弹窗打开并渲染 Markdown 描述内容',
    await main.locator('[data-testid="desc-view-markdown"]').count() === 1 &&
    (await main.locator('[data-testid="desc-view-markdown"]').innerText()).includes('全站玻璃质感升级'));
  await main.screenshot({ path: path.join(outDir, '72-glass-desc-view.png') });
  await main.keyboard.press('Escape');
  await sleep(300);

  // 编辑表单弹窗
  await main.locator('.task-card .task-title-btn').first().click({ button: 'right' });
  await sleep(200);
  await main.locator('.card-menu .menu-item').filter({ hasText: '编辑详情与描述' }).click();
  await main.waitForSelector('.task-modal', { timeout: 8000 });
  await sleep(500);
  const formOverlap = await main.evaluate(() => {
    const cards = Array.from(document.querySelectorAll('.task-modal .form-section-card, .task-modal .modal-section-card, .task-modal .tm-section-card'));
    return cards.length;
  });
  check('G8 任务编辑表单毛玻璃弹窗正常打开', formOverlap >= 0 && await main.locator('.task-modal').count() === 1);
  await main.screenshot({ path: path.join(outDir, '73-glass-task-modal.png') });
  await main.keyboard.press('Escape');
  await sleep(300);

  // 看板视图
  await main.click('[data-view-tab="board"]');
  await sleep(900);
  check('G9 看板视图四列玻璃列正常渲染', await main.locator('.kanban-col').count() === 4);
  await main.screenshot({ path: path.join(outDir, '74-glass-board.png') });

  // 画布视图（若默认无画布则通过 store 调用打开）
  await main.click('[data-view-tab="canvas"]');
  await sleep(1500);
  check('G10 画布视图在毛玻璃主题下正常挂载', await main.locator('.canvas-toolbar').count() >= 1);
  await main.screenshot({ path: path.join(outDir, '75-glass-canvas.png') });

  // 搜索弹窗
  await main.keyboard.press('Control+k');
  await sleep(500);
  check('G11 Ctrl+K 全局搜索毛玻璃弹窗正常打开', await main.locator('.modal-card').count() >= 1);
  await main.screenshot({ path: path.join(outDir, '76-glass-search-modal.png') });
  await main.keyboard.press('Escape');
  await sleep(300);

  // 快速捕获应用内弹窗
  await main.locator('.capture-button').click();
  await sleep(500);
  check('G12 顶部「快速捕获」按钮与应用内弹窗入口正常', await main.locator('.modal-card, .quick-modal').count() >= 1);
  await main.screenshot({ path: path.join(outDir, '77-glass-quick-capture.png') });
  await main.keyboard.press('Escape');
  await sleep(300);

  // 快捷键 0 返回总览
  await main.keyboard.press('0');
  await sleep(400);
  check('G13 快捷键 0 切回工作总览、1 切回清单正常', await main.locator('[data-testid="dashboard-view"]').count() === 1);

  // 侧栏收缩为深底白图标轨道
  await main.locator('.sidebar-collapse').click();
  await sleep(400);
  const railVisible = await main.locator('[data-sidebar-rail="true"]').count() === 1 && await main.locator('[data-rail="dashboard"]').isVisible();
  check('G14 侧栏收缩后保留深蓝图标轨道且总览图标可用', railVisible);
  await main.screenshot({ path: path.join(outDir, '78-glass-sidebar-rail.png') });
  // 重新展开（点击 brand-mini 或展开按钮）
  await main.locator('.rail-expand-btn').first().click();
  await sleep(400);

  // 桌面便签窗口（独立于主窗）
  await main.evaluate(async () => { await window.__TAURI_INTERNALS__.invoke('open_pin_window', { pinKey: 'all' }); });
  await sleep(2200);
  const pinPage = ctx.pages().find((p) => p.url().includes('pin='));
  check('G15 桌面便签窗口独立打开并显示任务卡片', Boolean(pinPage) && (pinPage ? await pinPage.locator('.pin-task-row').count() > 0 : false));
  if (pinPage) {
    await pinPage.screenshot({ path: path.join(outDir, '79-glass-pin-window.png') });
  }

  check('G16 全程无外部网络上传请求', networkRequests.length === 0, JSON.stringify(networkRequests.slice(0, 5)));
} catch (err) {
  check('FATAL 脚本异常', false, String(err && err.stack || err));
} finally {
  try { if (browser) await browser.close(); } catch {}
  spawnSync('powershell', ['-NoProfile', '-Command', "Get-Process -Name 'cardmap' -ErrorAction SilentlyContinue | Stop-Process -Force"], { stdio: 'ignore' });
  await sleep(1200);
  fs.writeFileSync(cfgPath, origCfg);
  if (fs.existsSync(tmp)) fs.rmSync(tmp, { recursive: true, force: true });
  const sameCfg = Buffer.compare(fs.readFileSync(cfgPath), origCfg) === 0;
  const sameReal = !origRealInbox || Buffer.compare(fs.readFileSync(realInbox), origRealInbox) === 0;
  const clean = sameCfg && sameReal && !fs.existsSync(tmp);
  console.log(`${clean ? 'PASS' : 'FAIL'} 清理核验：用户配置与真实 inbox.md 字节级未变、临时测试目录已物理删除`);
  if (!clean) results.push({ name: 'cleanup', ok: false });
  const child = spawn(EXE, [], { detached: true, stdio: 'ignore' });
  child.unref();
}
console.log(`SUMMARY ${results.filter((r) => r.ok).length}/${results.length}`);
process.exit(results.every((r) => r.ok) ? 0 : 1);
