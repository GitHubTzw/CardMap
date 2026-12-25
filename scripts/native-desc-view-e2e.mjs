import { chromium } from 'playwright-core';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

const EXE = 'D:\\CardMap\\release\\CardMap.exe';
const PORT = process.env.CARDMAP_CDP_PORT || '9321';
const outDir = 'D:\\CardMap\\test-output';
fs.mkdirSync(outDir, { recursive: true });

const cfgPath = path.join(os.homedir(), 'AppData', 'Roaming', 'cn.cardmap.desktop', 'app-config.json');
const origCfg = fs.readFileSync(cfgPath);
const realInbox = path.join(os.homedir(), 'Documents', 'CardMap', 'inbox.md');
const origRealInbox = fs.existsSync(realInbox) ? fs.readFileSync(realInbox) : null;
const tmp = `D:\\CardMapDescViewTest_${Date.now()}`;
fs.mkdirSync(tmp, { recursive: true });

const md = [
  '# 收件箱', '',
  '- [ ] 联调接口返回码处理方案 📅2026-12-26 代码:测试中 +CardMap #后端 ^t-dv01',
  '  > ### 接口返回约定',
  '  > 所有异常返回 **统一错误码**，前端使用 `requestClient` 拦截：',
  '  > - [x] 整理 4xx 错误码表',
  '  > - [ ] 补充重试策略说明',
  '  > > 注意：不要把内部堆栈暴露给客户端',
  '  >',
  '  > ```ts',
  '  > export type Result<T> = { code: number; data?: T };',
  '  > ```',
  '  >',
  '  > 文档地址：[内部接口文档](https://example.com/docs)',
  '',
  '- [ ] 无描述的普通任务 📅2026-12-27 ^t-dv02',
  '- [-] 受阻任务示例 代码:打回修复 +CardMap ^t-dv03',
  '  > 需要确认灰度开关的回滚步骤与开关影响范围。',
  '  > 🚫 受阻原因：等待运维确认灰度开关权限',
  '',
].join('\n');

const results = [];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function check(name, ok, detail = '') {
  results.push({ name, ok: Boolean(ok), detail: String(detail || '') });
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`);
}

let browser = null;
try {
  spawnSync('powershell', ['-NoProfile', '-Command', "Get-Process -Name 'cardmap' -ErrorAction SilentlyContinue | Stop-Process -Force"], { stdio: 'ignore' });
  await sleep(600);
  fs.writeFileSync(path.join(tmp, 'inbox.md'), md, 'utf8');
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
  await main.waitForSelector('.task-card', { timeout: 15000 });
  await sleep(1000);

  const card1 = main.locator('.task-card').filter({ hasText: '联调接口返回码处理方案' }).first();
  const btns = main.locator('.task-card [data-testid="view-desc-btn"]');
  check('D1 每张任务卡片均显示「查看详情」按钮且字重为轻量 400', await btns.count() === 3 && (await btns.first().innerText()).includes('查看详情') && await btns.first().evaluate((el) => getComputedStyle(el).fontWeight) === '400');

  await card1.scrollIntoViewIfNeeded();
  await sleep(250);
  await card1.screenshot({ path: path.join(outDir, '57-desc-view-card-btn.png') });
  await card1.locator('[data-testid="view-desc-btn"]').click();
  await main.waitForSelector('[data-testid="desc-view-modal"]');
  await sleep(400);
  check('D2 点击「查看详情」弹出只读渲染弹窗，未打开编辑表单', await main.locator('.task-modal').count() === 0);

  const renderInfo = await main.locator('[data-testid="desc-view-markdown"]').evaluate((el) => ({
    heading: el.querySelector('h4, h5')?.textContent || '',
    strong: Array.from(el.querySelectorAll('strong')).map((x) => x.textContent).join(','),
    codeInline: Array.from(el.querySelectorAll('p code, li code')).map((x) => x.textContent).join(','),
    checks: el.querySelectorAll('.md-check-item').length,
    quote: el.querySelector('blockquote')?.textContent || '',
    pre: el.querySelector('pre code')?.textContent || '',
    link: el.querySelector('a')?.getAttribute('href') || '',
    text: el.innerText,
  }));
  check('D3 弹窗内 Markdown 渲染为真实 HTML 元素（标题/加粗/行内代码/勾选项/引用/代码块/链接）',
    renderInfo.heading === '接口返回约定' && renderInfo.strong.includes('统一错误码') && renderInfo.codeInline.includes('requestClient') &&
    renderInfo.checks === 2 && renderInfo.quote.includes('不要把内部堆栈') && renderInfo.pre.includes('Result<T>') && renderInfo.link === 'https://example.com/docs',
    JSON.stringify({ heading: renderInfo.heading, strong: renderInfo.strong, checks: renderInfo.checks, pre: renderInfo.pre.slice(0, 20) }));
  check('D4 渲染结果不残留原始 Markdown 标记符号', !renderInfo.text.includes('###') && !renderInfo.text.includes('**统一错误码**'));

  const cardClamp = await card1.locator('.task-note-preview').evaluate((el) => ({ clamp: getComputedStyle(el).webkitLineClamp, overflow: el.scrollHeight > el.clientHeight + 2 }));
  check('D5 卡片本身仍只通过两行 CSS 截断展示摘要', cardClamp.clamp === '2' && cardClamp.overflow, JSON.stringify(cardClamp));
  await main.screenshot({ path: path.join(outDir, '58-desc-view-modal-rendered.png') });

  // 弹窗打开时按 2 不应切换主界面视图
  await main.keyboard.press('2');
  await sleep(300);
  const activeTab = await main.locator('.view-tabs button.active').innerText();
  check('D6 弹窗打开期间按 2 不会误切换背后视图', activeTab.includes('清单') && await main.locator('[data-testid="desc-view-modal"]').count() === 1);

  await main.keyboard.press('Escape');
  await main.waitForSelector('[data-testid="desc-view-modal"]', { state: 'detached' });
  check('D7 Esc 可关闭查看详情弹窗', true);

  // 受阻卡片：受阻原因单独显示，不混入 Markdown 描述正文
  const card3 = main.locator('.task-card').filter({ hasText: '受阻任务示例' }).first();
  await card3.locator('[data-testid="view-desc-btn"]').click();
  await main.waitForSelector('[data-testid="desc-view-modal"]');
  await sleep(300);
  const blockedBox = await main.locator('[data-testid="desc-view-blocked"]').innerText();
  const blockedMd = await main.locator('[data-testid="desc-view-markdown"]').innerText();
  check('D8 受阻任务弹窗单独展示受阻原因且不污染描述正文', blockedBox.includes('等待运维确认灰度开关权限') && !blockedMd.includes('受阻原因') && blockedMd.includes('灰度开关的回滚步骤'));
  await main.locator('[data-testid="desc-view-close-btn"]').click();
  await main.waitForSelector('[data-testid="desc-view-modal"]', { state: 'detached' });

  // 无描述卡片：空态提示 + 去填写描述跳转编辑表单
  const card2 = main.locator('.task-card').filter({ hasText: '无描述的普通任务' }).first();
  await card2.locator('[data-testid="view-desc-btn"]').click();
  await main.waitForSelector('[data-testid="desc-view-empty"]');
  check('D9 无描述卡片弹出干净的空态提示', (await main.locator('[data-testid="desc-view-empty"]').innerText()).includes('还没有填写描述'));
  await main.locator('[data-testid="desc-view-edit-btn"]').click();
  await main.waitForSelector('.task-modal');
  check('D10 「编辑描述」可从渲染弹窗切换到编辑表单', await main.locator('[data-testid="desc-view-modal"]').count() === 0);
  await main.locator('.task-modal .btn-ghost').filter({ hasText: '取消' }).click();
  await main.waitForSelector('.task-modal', { state: 'detached' });

  // 右键菜单入口
  await card1.locator('.task-title-btn').click({ button: 'right' });
  await sleep(200);
  await main.locator('.card-menu .menu-item').filter({ hasText: '查看详情（渲染描述）' }).click();
  await main.waitForSelector('[data-testid="desc-view-modal"]');
  check('D11 右键菜单「查看详情（渲染描述）」同样可打开渲染弹窗', true);
} catch (err) {
  check('FATAL 脚本异常', false, String(err && err.stack || err));
} finally {
  try { if (browser) await browser.close(); } catch {}
  spawnSync('powershell', ['-NoProfile', '-Command', "Get-Process -Name 'cardmap' -ErrorAction SilentlyContinue | Stop-Process -Force"], { stdio: 'ignore' });
  await sleep(1000);
  fs.writeFileSync(cfgPath, origCfg);
  if (fs.existsSync(tmp)) fs.rmSync(tmp, { recursive: true, force: true });
  const sameCfg = Buffer.compare(fs.readFileSync(cfgPath), origCfg) === 0;
  const sameReal = !origRealInbox || Buffer.compare(fs.readFileSync(realInbox), origRealInbox) === 0;
  const clean = sameCfg && sameReal && !fs.existsSync(tmp);
  console.log(`${clean ? 'PASS' : 'FAIL'} 清理核验：用户配置与真实 inbox.md 字节级未变、临时目录已删除`);
  if (!clean) results.push({ name: 'cleanup', ok: false });
}
console.log(`SUMMARY ${results.filter((r) => r.ok).length}/${results.length}`);
process.exit(results.every((r) => r.ok) ? 0 : 1);
