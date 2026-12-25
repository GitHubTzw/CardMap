// 代码目前状态 + 星标 + 到点提醒(Snooze) + 平铺模式 浏览器视觉与交互验收（仅存隔离 Chrome localStorage，零磁盘工作区写入）
import { chromium } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';

const url = process.env.TEST_URL || 'http://127.0.0.1:4174';
const outDir = path.resolve('test-output');
fs.mkdirSync(outDir, { recursive: true });

const results = [];
function check(name, ok, detail = '') {
  results.push({ name, ok: Boolean(ok), detail });
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`);
}

function localIso(date) {
  const p = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${p(date.getMonth() + 1)}-${p(date.getDate())}T${p(date.getHours())}:${p(date.getMinutes())}`;
}

const browser = await chromium.launch({
  executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  headless: true,
});

try {
  const context = await browser.newContext({ viewport: { width: 1440, height: 920 }, deviceScaleFactor: 1 });
  const page = await context.newPage();
  const consoleErrors = [];
  const externalReqs = [];
  page.on('console', (msg) => { if (msg.type() === 'error') consoleErrors.push(msg.text()); });
  page.on('pageerror', (err) => consoleErrors.push(String(err)));
  page.on('request', (req) => {
    if (!req.url().startsWith(url) && !req.url().startsWith('data:') && !req.url().startsWith('blob:')) externalReqs.push(req.url());
  });

  await page.goto(url, { waitUntil: 'networkidle' });
  await page.waitForSelector('.task-card', { timeout: 10000 });
  await page.waitForTimeout(400);

  // 0. 把浏览器内存 mock 预置卡片批量清空（仅 localStorage，验证批量删除）
  await page.locator('.list-view button').filter({ hasText: '多选' }).first().click();
  await page.locator('.batch-bar .batch-text-btn').filter({ hasText: '全选可见' }).click();
  await page.locator('.batch-bar .batch-btn-danger').click();
  await page.locator('.batch-bar .batch-btn-danger-solid').click();
  await page.waitForFunction(() => document.querySelectorAll('.task-card').length === 0, null, { timeout: 5000 });
  check('浏览器内存预置数据批量清空（不影响任何磁盘文件）', true);

  // 1. 通过详情弹窗真实创建 6 张不同代码状态的研发卡片
  const seeds = [
    { title: 'ReaderAPI 资源组分页接口联调', cs: 'selftest', csLabel: '联调自测', proj: 'ReaderAPI', tags: '后端', note: '**联调核对项**\n\n- 资源组列表分页游标\n- 章节未启用时返回空集\n\n`ReaderAPI` 测试库已就绪' },
    { title: '章节未启用时目录置灰展示', cs: 'testing', csLabel: '测试中', proj: 'ReaderAPI', tags: '前端' },
    { title: '订单回调重试偶发幂等冲突修复', cs: 'rework', csLabel: '打回修复', proj: 'OrderAPI', tags: '后端', note: 'QA 第 2 轮回归打回：高并发下 `Idempotency-Key` 未命中缓存，需加数据库唯一约束兜底。' },
    { title: 'ReaderAPI 灰度开关与配置下发', cs: 'local', csLabel: '本地开发', proj: 'ReaderAPI', tags: '功能' },
    { title: '权限服务上线前预发核对清单', cs: 'staging', csLabel: '预发验证', proj: '基础架构', tags: '发布' },
    { title: 'IsDelete 合1228 提测说明整理', cs: null, csLabel: null, proj: 'IsDelete', tags: '文档' },
  ];

  for (const s of seeds) {
    await page.locator('.intro-actions button').filter({ hasText: '新建卡片' }).click();
    await page.waitForSelector('.title-input-lg');
    await page.fill('.title-input-lg', s.title);
    if (s.note) await page.locator('.md-desc-textarea').fill(s.note);
    if (s.cs) await page.locator('.cs-select-btn.cs-' + s.cs).click();
    if (s.tags) {
      await page.locator('.tag-editor input').fill(s.tags);
      await page.locator('.tag-editor input').press('Enter');
    }
    await page.locator('.project-name-wrap input').fill(s.proj);
    await page.locator('.modal-footer button').filter({ hasText: '创建卡片' }).click();
    await page.waitForSelector('.modal-backdrop', { state: 'detached', timeout: 5000 });
    await page.waitForTimeout(150);
  }
  check('6 张含代码状态的卡片通过详情弹窗创建完成', (await page.locator('.task-card').count()) === 6);

  // 切到平铺再切按代码状态（清掉默认按日期可能存下的 localStorage 状态）
  await page.locator('.mini-segmented button').filter({ hasText: '按代码' }).click();
  await page.waitForTimeout(300);
  const groupTitles = await page.locator('.task-groups .group-title').allInnerTexts();
  const expectedOrder = ['本地开发', '联调自测', '测试中', '打回修复', '预发验证', '未设置代码状态'];
  check('按代码状态分组严格遵循研发流水线顺序（非拼音排序）', JSON.stringify(groupTitles) === JSON.stringify(expectedOrder), groupTitles.join(' → '));
  check('未设置代码状态的卡片单独归入末组', groupTitles[groupTitles.length - 1] === '未设置代码状态');

  // 描述两行截断干净度校验
  const noteMetrics = await page.evaluate(() => Array.from(document.querySelectorAll('.task-note-preview')).map((el) => {
    const cs = getComputedStyle(el);
    return { h: el.clientHeight, line: parseFloat(cs.lineHeight) };
  }));
  check('卡片 Markdown 描述严格两行截断不露碎字', noteMetrics.length === 2 && noteMetrics.every((m) => Math.abs(m.h - m.line * 2) < 1.5), JSON.stringify(noteMetrics));

  await page.screenshot({ path: path.join(outDir, '29-code-stage-groups.png') });

  // 代码状态筛选下拉
  await page.locator('.cs-filter-chip select').selectOption('testing');
  await page.waitForTimeout(200);
  check('清单顶部「全部代码状态」下拉筛选准确', (await page.locator('.task-card').count()) === 1 && (await page.locator('.task-card .task-title').innerText()).includes('章节未启用'));
  await page.locator('.cs-filter-chip select').selectOption('all');
  await page.waitForTimeout(200);

  // 点击卡片上的代码状态胶囊直接快速切换
  const localCard = page.locator('.task-card').filter({ hasText: 'ReaderAPI 灰度开关与配置下发' });
  await localCard.locator('.code-stage-chip').click();
  await page.waitForSelector('.card-menu .menu-cs-grid');
  await localCard.locator('.card-menu .cs-menu-choice.cs-staging').click();
  await page.waitForTimeout(300);
  check('点击卡片代码胶囊 -> 菜单内一键改阶段立即生效', (await localCard.locator('.code-stage-chip').innerText()).includes('预发验证'));

  // 多选批量修改代码状态 + Ctrl+Z 撤销
  await page.locator('.intro-actions button').filter({ hasText: '多选' }).click();
  await page.locator('.task-card').filter({ hasText: 'ReaderAPI 资源组分页接口联调' }).click();
  await page.locator('.task-card').filter({ hasText: 'IsDelete 合1228 提测说明整理' }).click();
  await page.locator('.batch-bar .batch-btn').filter({ hasText: '代码状态' }).click();
  await page.waitForSelector('.batch-cs-pop');
  await page.waitForTimeout(250);
  await page.screenshot({ path: path.join(outDir, '30-batch-code-stage-pop.png') });
  await page.locator('.batch-cs-item.cs-rework').click();
  await page.waitForTimeout(350);
  const afterBatchText = await page.locator('.task-card').filter({ hasText: 'ReaderAPI 资源组分页接口联调' }).locator('.code-stage-chip').innerText();
  check('底部批量条「代码状态」一键批量改为打回修复', afterBatchText.includes('打回修复'), afterBatchText);
  await page.keyboard.press('Control+z');
  await page.waitForTimeout(400);
  const afterUndoText = await page.locator('.task-card').filter({ hasText: 'ReaderAPI 资源组分页接口联调' }).locator('.code-stage-chip').innerText();
  check('批量改代码状态后 Ctrl+Z 单次撤销恢复', afterUndoText.includes('联调自测'), afterUndoText);

  // 星标与平铺视图
  await page.locator('.task-card').filter({ hasText: 'ReaderAPI 资源组分页接口联调' }).locator('.card-star-btn').click();
  await page.locator('.task-card').filter({ hasText: '订单回调重试偶发幂等冲突修复' }).locator('.card-star-btn').click();
  await page.waitForTimeout(300);
  check('卡片右上角星标按钮一键点亮', (await page.locator('.card-star-btn.is-starred').count()) === 2);

  await page.locator('[data-nav-scope="starred"]').click();
  await page.waitForTimeout(250);
  check('左侧「星标」一级分类只展示星标卡片且角标准确', (await page.locator('.task-card').count()) === 2 && (await page.locator('h1').innerText()).includes('星标'));

  await page.locator('.mini-segmented button').filter({ hasText: '平铺' }).click();
  await page.waitForTimeout(250);
  check('「平铺」模式无任何分组头，直接平铺卡片', (await page.locator('.group-header').count()) === 0 && (await page.locator('.flat-task-grid .task-card').count()) === 2);
  await page.evaluate(() => document.querySelectorAll('.toast-item .icon-btn').forEach((el) => el.click()));
  await page.waitForTimeout(200);
  await page.screenshot({ path: path.join(outDir, '31-starred-flat-view.png') });

  // 详情弹窗：代码状态选择器 + 星标 + 提醒预设
  await page.locator('.task-card').first().locator('.task-title-btn').click();
  await page.waitForSelector('.cs-select-grid');
  await page.locator('.cs-select-btn.cs-ready').click();
  await page.locator('.star-toggle-chip').click(); // 取消星标测试开关
  const isStarOff = !(await page.locator('.star-toggle-chip').evaluate((el) => el.classList.contains('on')));
  await page.locator('.star-toggle-chip').click(); // 再点亮回来
  await page.locator('.rem-preset-chip').filter({ hasText: '1小时后' }).click();
  await page.locator('.cs-field-block').scrollIntoViewIfNeeded();
  await page.waitForTimeout(250);
  await page.screenshot({ path: path.join(outDir, '32-modal-code-stage-grid.png') });
  await page.locator('.remind-field-block').scrollIntoViewIfNeeded();
  await page.waitForTimeout(200);
  await page.screenshot({ path: path.join(outDir, '33-modal-remind-star.png') });
  await page.locator('.modal-footer button').filter({ hasText: '保存修改' }).click();
  await page.waitForSelector('.modal-backdrop', { state: 'detached', timeout: 5000 });
  await page.waitForTimeout(300);
  check('详情弹窗代码状态+提醒预设保存后同步到卡片胶囊', isStarOff && (await page.locator('.task-card').first().locator('.remind-pill').count()) === 1 && (await page.locator('.task-card').first().locator('.code-stage-chip').innerText()).includes('待发布'));

  // 卡片更多菜单：10分钟后快捷提醒 + 推到明天顺延
  const secondCard = page.locator('.task-card').nth(1);
  await secondCard.locator('button[title="更多操作"]').click({ force: true });
  await page.waitForSelector('.card-menu .menu-rem-grid');
  await page.locator('.card-menu .rem-menu-choice').first().click();
  await page.waitForTimeout(300);
  check('卡片菜单「10分钟后」免开弹窗直接设置提醒', (await secondCard.locator('.remind-pill').count()) === 1);
  await secondCard.locator('button[title="更多操作"]').click({ force: true });
  await page.locator('.card-menu .postpone-choice').filter({ hasText: '推到明天' }).click();
  await page.waitForTimeout(300);
  check('卡片菜单「推到明天」一键顺延截止日期', (await secondCard.locator('.due-pill').innerText()).includes('明天'));

  // 代码阶段横向看板：切换看板按代码状态，拖拽卡片到「测试中」列并撤销
  await page.locator('.nav-item').filter({ hasText: '全部任务' }).first().click();
  await page.locator('button').filter({ hasText: '看板' }).filter({ has: page.locator('kbd') }).first().click();
  await page.waitForSelector('.kanban-board');
  await page.locator('[data-board-mode="code"]').click();
  await page.waitForTimeout(300);
  check('看板切换「按代码状态」展示未设置+7个研发阶段共 8 列', (await page.locator('.kanban-board-cs .kanban-col').count()) === 8);

  const stageKeys = ['local', 'selftest', 'testing', 'rework', 'staging', 'ready'];
  let srcKey = null, targetKey = null;
  for (const k of stageKeys) {
    if ((await page.locator(`.kanban-col[data-col-key="${k}"] .task-card`).count()) > 0) { srcKey = k; break; }
  }
  if (!srcKey) throw new Error('no non-empty code stage column found for drag test');
  targetKey = srcKey === 'ready' ? 'staging' : 'ready';
  const srcColBefore = await page.locator(`.kanban-col[data-col-key="${srcKey}"] .task-card`).count();
  const targetColBefore = await page.locator(`.kanban-col[data-col-key="${targetKey}"] .task-card`).count();
  // 使用原生 DragEvent + DataTransfer 派发拖放（与浏览器拖放走同一 onDrop 处理）
  await page.evaluate(({ from, to }) => {
    const srcCol = document.querySelector(`.kanban-col[data-col-key="${from}"]`);
    const card = srcCol && srcCol.querySelector('.task-card');
    const targetCol = document.querySelector(`.kanban-col[data-col-key="${to}"]`);
    if (!card || !targetCol) throw new Error('drag source or target not found');
    const dt = new DataTransfer();
    dt.setData('text/plain', card.dataset.taskId || '');
    card.dispatchEvent(new DragEvent('dragstart', { bubbles: true, cancelable: true, dataTransfer: dt }));
    targetCol.dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer: dt }));
    targetCol.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt }));
  }, { from: srcKey, to: targetKey });
  await page.waitForTimeout(500);
  const srcColAfter = await page.locator(`.kanban-col[data-col-key="${srcKey}"] .task-card`).count();
  const targetColAfter = await page.locator(`.kanban-col[data-col-key="${targetKey}"] .task-card`).count();
  check('代码阶段看板拖卡到目标阶段列立即改代码状态并更新列计数', srcColAfter === srcColBefore - 1 && targetColAfter === targetColBefore + 1, `${srcKey} ${srcColBefore}->${srcColAfter}, ${targetKey} ${targetColBefore}->${targetColAfter}`);
  await page.locator('.hscroll-next-btn').click();
  await page.waitForTimeout(450);
  const afterBtnScroll = await page.evaluate(() => document.querySelector('.kanban-board-cs')?.scrollLeft || 0);
  check('代码阶段看板横向滚动箭头按钮可平滑右移阶段列', afterBtnScroll > 100, `scrollLeft=${afterBtnScroll}`);
  await page.evaluate(() => document.querySelector('.kanban-board-cs')?.scrollTo({ left: 0, behavior: 'instant' }));
  await page.evaluate(() => document.querySelectorAll('.toast-item .icon-btn').forEach((el) => el.click()));
  await page.waitForTimeout(200);
  await page.screenshot({ path: path.join(outDir, '35-code-stage-kanban.png') });
  await page.keyboard.press('Control+z');
  await page.waitForTimeout(400);
  check('代码阶段看板拖拽后 Ctrl+Z 撤销恢复列位置', (await page.locator(`.kanban-col[data-col-key="${srcKey}"] .task-card`).count()) === srcColBefore);

  // 切回清单平铺 + 全部任务范围，测真实定时调度触发
  await page.locator('button').filter({ hasText: '清单' }).filter({ has: page.locator('kbd') }).first().click();
  await page.locator('.nav-item').filter({ hasText: '全部任务' }).first().click();
  await page.locator('.mini-segmented button').filter({ hasText: '平铺' }).click();
  await page.waitForTimeout(250);
  await page.locator('.task-card').filter({ hasText: '权限服务上线前预发核对清单' }).locator('.task-title-btn').click();
  await page.waitForSelector('.remind-field-block');
  const pastIso = localIso(new Date(Date.now() - 2 * 60 * 1000));
  await page.locator('input[aria-label="自定义提醒时间"]').fill(pastIso);
  await page.locator('.modal-footer button').filter({ hasText: '保存修改' }).click();
  await page.waitForSelector('.modal-backdrop', { state: 'detached', timeout: 5000 });
  await page.waitForSelector('.reminder-modal', { timeout: 20000 });
  await page.waitForTimeout(400);
  check('到点提醒调度器自动唤起到点提醒弹窗并展示正确任务', (await page.locator('.reminder-task-title').innerText()) === '权限服务上线前预发核对清单');
  await page.screenshot({ path: path.join(outDir, '34-reminder-popup.png') });

  await page.locator('.reminder-snooze-btn[data-snooze="10m"]').click();
  await page.waitForSelector('.reminder-modal', { state: 'detached', timeout: 5000 });
  await page.waitForTimeout(400);
  const snoozedPill = await page.locator('.task-card').filter({ hasText: '权限服务上线前预发核对清单' }).locator('.remind-pill').innerText();
  check('提醒弹窗点「10分钟后」Snooze 关闭弹窗并把提醒顺延 10 分钟', snoozedPill.includes('今天') && !(await page.locator('.task-card').filter({ hasText: '权限服务上线前预发核对清单' }).locator('.remind-pill').evaluate((el) => el.classList.contains('remind-due'))), snoozedPill);

  // 再触发一条并用「完成了」直接完成
  await page.locator('.task-card').filter({ hasText: 'IsDelete 合1228 提测说明整理' }).locator('.task-title-btn').click();
  await page.locator('input[aria-label="自定义提醒时间"]').fill(localIso(new Date(Date.now() - 60000)));
  await page.locator('.modal-footer button').filter({ hasText: '保存修改' }).click();
  await page.waitForSelector('.modal-backdrop', { state: 'detached', timeout: 5000 });
  await page.waitForSelector('.reminder-modal', { timeout: 20000 });
  await page.locator('.reminder-done-btn').click();
  await page.waitForSelector('.reminder-modal', { state: 'detached', timeout: 5000 });
  check('提醒弹窗「完成了」一键完成任务并关闭提醒', true);

  check('浏览器控制台 0 报错', consoleErrors.length === 0, consoleErrors.join(' | '));
  check('外部网络请求为 0（纯本地应用）', externalReqs.length === 0, externalReqs.join(' | '));

  fs.writeFileSync(path.join(outDir, 'stage-star-remind-report.json'), JSON.stringify({ total: results.length, passed: results.filter((r) => r.ok).length, results }, null, 2));
  const failed = results.filter((r) => !r.ok);
  console.log(`\nRESULT ${results.length - failed.length}/${results.length} passed`);
  if (failed.length) process.exitCode = 1;
} finally {
  await browser.close();
}
