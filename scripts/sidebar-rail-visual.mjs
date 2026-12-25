import { chromium } from 'playwright-core';
import path from 'node:path';
import fs from 'node:fs';

const url = process.env.TEST_URL || 'http://127.0.0.1:4173';
const outDir = path.resolve('test-output');
fs.mkdirSync(outDir, { recursive: true });
const results = [];
const check = (name, ok, detail = '') => { results.push({ name, ok, detail }); console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`); };

const browser = await chromium.launch({ executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', headless: true, args: ['--no-sandbox'] });
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 920 } });
  await page.goto(url, { waitUntil: 'networkidle' });
  await page.waitForSelector('.task-card');
  // 先点亮一个星标，让收起栏显示金色星标计数角标
  await page.locator('.card-star-btn').first().click();
  await page.waitForTimeout(250);

  await page.locator('.sidebar-collapse').click();
  await page.waitForSelector('[data-sidebar-rail="true"]');
  await page.waitForTimeout(250);
  const info = await page.evaluate(() => {
    const aside = document.querySelector('.sidebar');
    const btns = Array.from(document.querySelectorAll('.rail-btn, .brand-mini'));
    return {
      width: Math.round(aside.getBoundingClientRect().width),
      railBtns: document.querySelectorAll('.rail-btn').length,
      borderedBtns: btns.filter((b) => getComputedStyle(b).borderTopWidth !== '0px').length,
    };
  });
  check('收起侧栏变成约 76px 图标栏（非空白窄条），至少 10 个功能图标按钮', info.width >= 72 && info.width <= 80 && info.railBtns >= 10, JSON.stringify(info));
  check('所有图标按钮 border 均为 0，彻底消除原生黑框', info.borderedBtns === 0);

  await page.locator('[data-rail="starred"]').hover();
  await page.waitForSelector('.rail-floating-tip');
  const tipText = await page.locator('.rail-floating-tip').innerText();
  check('鼠标悬停图标弹出浮动名称气泡（不被容器裁切）', tipText === '星标待办');
  await page.screenshot({ path: path.join(outDir, '39-sidebar-rail-collapsed.png') });

  await page.locator('[data-rail="starred"]').click();
  await page.waitForTimeout(250);
  const cards = await page.locator('.task-card').count();
  check('收起状态下直接点「星标」图标切换星标视图并高亮', cards >= 1 && await page.locator('[data-rail="starred"].active').count() === 1);

  await page.locator('[data-rail="today"]').click();
  await page.waitForTimeout(250);
  check('收起状态下点「今天到期」图标也能直接切换视图', await page.locator('[data-rail="today"].active').count() === 1);
  if (await page.locator('[data-rail-project]').count() > 0) {
    await page.locator('[data-rail-project]').first().click();
    await page.waitForTimeout(200);
    check('点项目字母方块直接切换该项目分组卡片', await page.locator('[data-rail-project].active').count() === 1);
  }

  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForSelector('[data-sidebar-rail="true"]');
  check('刷新页面后仍记住收起状态与图标栏', await page.locator('[data-sidebar-rail="true"]').count() === 1);

  await page.locator('[data-rail-action="expand"]').click();
  await page.waitForSelector('.sidebar:not(.is-collapsed)');
  check('点展开图标恢复完整文字侧栏', (await page.locator('.nav-item').count()) >= 4);
} finally {
  await browser.close();
}
fs.writeFileSync(path.join(outDir, 'sidebar-rail-report.json'), JSON.stringify({ passed: results.filter((r) => r.ok).length, failed: results.filter((r) => !r.ok).length }, null, 2));
if (results.some((r) => !r.ok)) process.exit(1);
console.log(`ALL ${results.length} PASSED`);
