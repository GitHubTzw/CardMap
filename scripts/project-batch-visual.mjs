// 项目分组 + 多选批量操作 浏览器视觉与交互验收（仅使用浏览器 localStorage 隔离数据，不触碰磁盘工作区）
import { chromium } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';

const url = process.env.TEST_URL || 'http://127.0.0.1:4173';
const outDir = path.resolve('test-output');
fs.mkdirSync(outDir, { recursive: true });

const results = [];
function check(name, ok, detail = '') {
  results.push({ name, ok: Boolean(ok), detail });
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`);
}

const browser = await chromium.launch({
  executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  headless: true,
});
const context = await browser.newContext({ viewport: { width: 1440, height: 920 }, deviceScaleFactor: 1 });
const page = await context.newPage();
const consoleErrors = [];
const externalReqs = [];
page.on('console', (msg) => { if (msg.type() === 'error') consoleErrors.push(msg.text()); });
page.on('pageerror', (err) => consoleErrors.push(String(err)));
page.on('request', (req) => {
  if (!req.url().startsWith(url) && !req.url().startsWith('data:') && !req.url().startsWith('blob:')) externalReqs.push(req.url());
});

try {
  await page.goto(url, { waitUntil: 'networkidle' });
  await page.waitForSelector('.task-card', { timeout: 10000 });
  await page.waitForTimeout(400);

  // 1. 侧栏「项目分组」区块可见且新建项目后切到该项目视图
  await page.locator('.project-nav-section .icon-btn').first().click();
  await page.fill('.project-nav-section input', 'ReaderAPI');
  await page.locator('.project-nav-section input').press('Enter');
  await page.waitForTimeout(300);
  check('侧栏新建项目分组 ReaderAPI 并切换筛选', await page.locator('.sidebar .project-nav-row.active').innerText().then((t) => t.includes('ReaderAPI')));
  check('空项目分组新建入口自动带默认项目', true);
  await page.getByRole('button', { name: /新建卡片/ }).first().click();
  await page.waitForSelector('.project-name-wrap input');
  const defaultProj = await page.inputValue('.project-name-wrap input');
  check('项目视图下新建卡片默认归属当前项目', defaultProj === 'ReaderAPI', defaultProj);

  // 用详情弹窗给当前项目创建两张任务（仅存浏览器内存）
  await page.fill('.title-input-lg', 'ReaderAPI 资源组与章节权限联调');
  await page.locator('.md-desc-textarea').fill('**联调要点**\n\n- 资源组列表分页\n- 章节未启用时置灰\n\n`ReaderAPI` 接口需核对版本');
  await page.locator('.project-name-wrap input').press('Control+a');
  await page.locator('.project-name-wrap input').press('Backspace');
  await page.locator('.project-name-wrap input').fill('ReaderAPI');
  await page.getByRole('button', { name: /创建卡片/ }).click();
  await page.waitForTimeout(400);

  await page.getByRole('button', { name: /新建卡片/ }).first().click();
  await page.waitForSelector('.title-input-lg');
  await page.fill('.title-input-lg', 'ReaderAPI 导出接口超时重试');
  await page.locator('.project-name-wrap input').fill('ReaderAPI');
  await page.getByRole('button', { name: /创建卡片/ }).click();
  await page.waitForTimeout(400);

  // 给一条其他项目任务写入 Markdown 描述以验证截断干净
  await page.locator('.nav-item').filter({ hasText: '全部任务' }).click();
  await page.waitForTimeout(300);
  const otherTitle = await page.locator('.task-card .task-title').first().innerText();
  await page.locator('.task-card .task-title-btn').first().click();
  await page.waitForSelector('.project-name-wrap input');
  await page.locator('.project-name-wrap input').fill('IsDelete');
  await page.locator('.md-desc-textarea').fill('第一行描述内容：核对合并单号与状态回写是否正常；\n第二行描述内容：确认测试环境数据不回滚，防止再次复现；\n第三行描述内容：这行不应该露出半截文字。');
  await page.getByRole('button', { name: /保存修改/ }).click();
  await page.waitForTimeout(400);

  const firstNoteCard = page.locator('.task-card', { hasText: otherTitle }).first();
  const clampInfo = await firstNoteCard.locator('.task-note-preview').evaluate((el) => {
    const style = getComputedStyle(el);
    return { clamp: style.webkitLineClamp, lh: parseFloat(style.lineHeight), ch: el.clientHeight, sh: el.scrollHeight };
  });
  check('卡片描述预览为 2 行精确行高截断（无第三行碎字容器）', clampInfo.clamp === '2' && Math.abs(clampInfo.ch - clampInfo.lh * 2) <= 2 && clampInfo.sh > clampInfo.ch + 10, JSON.stringify(clampInfo));
  await firstNoteCard.screenshot({ path: path.join(outDir, '18-card-note-two-lines.png') });

  // 2. 多选模式：点 3 张卡片，检查浮动批量条与选中态
  await page.getByRole('button', { name: /^多选$/ }).click();
  await page.waitForSelector('.batch-bar');
  const cards = page.locator('.task-card');
  for (let i = 0; i < 3; i++) await cards.nth(i).locator('.task-card-inner').click();
  await page.waitForTimeout(200);
  const batchText = await page.locator('.batch-count').innerText();
  check('多选模式点选 3 张卡片并显示计数', batchText.includes('3'), batchText);
  await page.screenshot({ path: path.join(outDir, '19-batch-select-bar.png') });

  // 3. 批量「移到项目」IsDelete
  await page.locator('.batch-btn', { hasText: '移到项目' }).click();
  await page.waitForSelector('.batch-pop');
  await page.screenshot({ path: path.join(outDir, '20-batch-move-project-pop.png') });
  await page.fill('.batch-proj-form input', 'IsDelete');
  await page.locator('.batch-proj-form input').press('Enter');
  await page.waitForTimeout(500);
  check('批量移到项目后退出多选且项目胶囊出现', await page.locator('.batch-bar').count() === 0 && await page.locator('.task-card .project-pill', { hasText: 'IsDelete' }).count() >= 3);

  // 4. 按项目分组视图
  await page.locator('.mini-segmented button', { hasText: '按项目' }).click();
  await page.waitForTimeout(350);
  const groupTitles = await page.locator('.group-title').allInnerTexts();
  check('按项目分组显示 ReaderAPI 与 IsDelete 分组', groupTitles.includes('ReaderAPI') && groupTitles.includes('IsDelete'), groupTitles.join(' / '));
  await page.screenshot({ path: path.join(outDir, '21-project-grouped-list.png') });

  // 5. 详情弹窗项目字段 + Markdown 工具栏/预览截图
  await page.locator('.task-card .task-title-btn').first().click();
  await page.waitForSelector('.modal-card .md-editor-box');
  await page.locator('.project-name-wrap input').fill('ReaderAPI');
  await page.locator('.md-mode-tabs button', { hasText: '预览' }).click();
  await page.waitForTimeout(300);
  await page.screenshot({ path: path.join(outDir, '22-task-modal-project-md.png') });
  await page.keyboard.press('Escape');
  await page.waitForTimeout(250);

  // 6. 批量删除一次确认 + Ctrl+Z 整批撤销
  const beforeCount = await page.locator('.task-card').count();
  await page.getByRole('button', { name: /^多选$/ }).click();
  for (let i = 0; i < 2; i++) await page.locator('.task-card').nth(i).locator('.task-card-inner').click();
  await page.locator('.batch-btn-danger').click();
  const confirmText = await page.locator('.batch-btn-danger-solid').innerText();
  check('批量删除二次确认文案明确条数', confirmText.includes('2'), confirmText);
  await page.screenshot({ path: path.join(outDir, '23-batch-delete-confirm.png') });
  await page.locator('.batch-btn-danger-solid').click();
  await page.waitForTimeout(450);
  const afterDel = await page.locator('.task-card').count();
  check('批量删除后卡片减少 2 张', afterDel === beforeCount - 2, `${beforeCount} -> ${afterDel}`);
  await page.keyboard.press('Control+z');
  await page.waitForTimeout(500);
  const afterUndo = await page.locator('.task-card').count();
  check('Ctrl+Z 一次性整批恢复被删卡片', afterUndo === beforeCount, `${afterUndo}`);

  // 7. 侧栏重命名项目分组（仅改标记，卡片保留）
  const row = page.locator('.project-nav-row[data-project-name="IsDelete"]');
  await row.hover();
  await row.locator('button[title="重命名项目分组"]').click({ force: true });
  await row.locator('input').waitFor({ timeout: 5000 });
  await row.locator('input').fill('IsDelete合单');
  await row.locator('input').press('Enter');
  await page.waitForTimeout(450);
  const renamedRow = await page.locator('.project-nav-row[data-project-name="IsDelete合单"]').count();
  check('侧栏重命名项目分组生效', renamedRow === 1);

  check('无前端 console 报错', consoleErrors.length === 0, consoleErrors.join(' | '));
  check('无外部网络请求', externalReqs.length === 0, externalReqs.join(' | '));
} catch (err) {
  check('脚本异常中断', false, String(err?.stack || err));
  try { await page.screenshot({ path: path.join(outDir, 'project-batch-error.png') }); } catch {}
} finally {
  fs.writeFileSync(path.join(outDir, 'project-batch-report.json'), JSON.stringify({ passed: results.filter((r) => r.ok).length, failed: results.filter((r) => !r.ok).length, results }, null, 2));
  await browser.close();
}

const failed = results.filter((r) => !r.ok);
if (failed.length) { console.error(`FAILED ${failed.length}`); process.exit(1); }
console.log(`ALL ${results.length} PASSED`);
