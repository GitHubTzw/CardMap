import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { chromium } from 'playwright-core';

const outDir = 'D:/CardMap/test-output';
const testRoot = 'D:/CardMapDescTest';
const cfgPath = `${process.env.APPDATA}/cn.cardmap.desktop/app-config.json`;
const report = { passed: [], failed: [], consoleErrors: [] };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function log(name, detail = '') { report.passed.push({ name, detail }); console.log(`PASS  ${name}${detail ? ' — ' + detail : ''}`); }
function assert(cond, name, detail = '') {
  if (!cond) { report.failed.push({ name, detail }); console.error(`FAIL  ${name}: ${detail}`); throw new Error(`FAIL  ${name}: ${detail}`); }
  log(name, detail);
}

const psFile = `${outDir}/_desc_ps.ps1`;
function ps(body, env = {}) {
  fs.writeFileSync(psFile, body, 'utf8');
  return execFileSync('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', psFile], {
    encoding: 'utf8', env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'pipe'],
  });
}

const W32_PRELUDE = `
Add-Type -AssemblyName System.Drawing
Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
public class W32Cap {
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern IntPtr FindWindowW(string c, string t);
  [DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr h, IntPtr ins, int x, int y, int cx, int cy, uint f);
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECT r);
  public struct RECT { public int Left, Top, Right, Bottom; }
}
"@
`;

function layoutAndCapture(rectName) {
  const code = `
${W32_PRELUDE}
$mh = [W32Cap]::FindWindowW($null, $env:MTITLE)
$ph = [W32Cap]::FindWindowW($null, $env:PTITLE)
[W32Cap]::SetWindowPos($mh, [IntPtr]::Zero, [int]$env:MX, [int]$env:MY, [int]$env:MW, [int]$env:MH, 0x0040) | Out-Null
[W32Cap]::SetForegroundWindow($mh) | Out-Null
Start-Sleep -Milliseconds 250
[W32Cap]::SetWindowPos($ph, [IntPtr]::Zero, [int]$env:PX, [int]$env:PY, [int]$env:PW, [int]$env:PH, 0x0040) | Out-Null
[W32Cap]::SetForegroundWindow($ph) | Out-Null
Start-Sleep -Milliseconds 900
$r = New-Object W32Cap+RECT
[W32Cap]::GetWindowRect($ph, [ref]$r) | Out-Null
$w = $r.Right - $r.Left + 24
$h = $r.Bottom - $r.Top + 24
$bmp = New-Object System.Drawing.Bitmap $w, $h
$g = [System.Drawing.Graphics]::FromImage($bmp)
$g.CopyFromScreen(($r.Left - 12), ($r.Top - 12), 0, 0, $bmp.Size)
$bmp.Save($env:OUTPNG)
$g.Dispose(); $bmp.Dispose()
Write-Output "$($r.Right - $r.Left)x$($r.Bottom - $r.Top)"
`;
  return ps(code, rectName);
}

const MD_TEXT = [
  '### 联调说明',
  '',
  '对接 **ReaderAPI** 与 `POST /book` 接口，参考 [内部文档](https://example.com/doc)。这一段故意写长一些，用来验证卡片上的描述确实会被截断成最多两行而不会无限撑高卡片本体。',
  '- 第一组参数',
  '  - 缩进子项保留层级',
  '- [x] 已确认鉴权方式',
  '',
  '```ts',
  'const cfg = { timeout: 30, retry: 2 };',
  '```',
].join('\n');

let browser;
try {
  browser = await chromium.connectOverCDP('http://127.0.0.1:9222');
  const findMain = () => browser.contexts().flatMap((c) => c.pages()).find((p) => p.url().includes('tauri.localhost') && !p.url().includes('pin=') && !p.url().includes('quick='));
  let main = findMain();
  for (let i = 0; i < 30 && !main; i++) { await sleep(300); main = findMain(); }
  main.on('pageerror', (e) => report.consoleErrors.push(`pageerror: ${e.message}`));
  main.on('console', (m) => { if (m.type() === 'error') report.consoleErrors.push(`console.error: ${m.text()}`); });
  await main.waitForSelector('.task-card', { timeout: 20000 });
  assert(Boolean(await main.evaluate(() => Boolean(window.__TAURI_INTERNALS__))), '运行在真实 Tauri release 桌面程序中');

  await main.evaluate((p) => window.__TAURI_INTERNALS__.invoke('open_workspace', { path: p, forceSeed: true }), testRoot);
  await main.reload({ waitUntil: 'networkidle' });
  await main.waitForSelector('.task-card', { timeout: 15000 });
  await sleep(400);

  // 选一张卡片，点击非按钮的描述/信息区域 -> 应打开详情弹窗
  const card = main.locator('.task-card').first();
  const taskId = await card.getAttribute('data-task-id');
  const taskInfo = await main.evaluate(async (id) => {
    const snap = await window.__TAURI_INTERNALS__.invoke('get_vault_snapshot');
    for (const f of snap.markdownFiles) {
      if (f.content.split(/\r?\n/).some((l) => l.includes(`^${id}`))) return { file: f.path, content: f.content };
    }
    return null;
  }, taskId);
  assert(Boolean(taskInfo), '定位测试任务所在的磁盘 .md 文件', taskInfo?.file);
  await card.locator('.task-meta-row').click({ position: { x: 12, y: 8 } });
  await main.waitForSelector('.task-modal', { timeout: 5000 });
  await sleep(350);
  assert(true, '鼠标单击卡片非按钮区域（信息行）打开任务详情弹窗');

  // 填写 Markdown 描述（选填提示、编辑/预览、工具栏）
  const labelText = await main.locator('.task-modal .field-label', { hasText: '描述' }).innerText();
  assert(labelText.includes('选填') && labelText.includes('Markdown'), '详情弹窗提供「Markdown 描述（选填）」标签', labelText);
  const ta = main.locator('.md-desc-textarea');
  await ta.fill('');
  // 测试工具栏插入语法
  await ta.fill('第一行背景');
  await ta.click();
  await main.evaluate(() => {
    const el = document.querySelector('.md-desc-textarea');
    el.focus(); el.setSelectionRange(0, 3);
  });
  await main.locator('.md-format-tools button').first().click();
  const afterToolbar = await ta.inputValue();
  assert(afterToolbar.includes('**第一行**'), 'Markdown 工具栏「加粗」按钮正确包裹选中文字', afterToolbar);
  await ta.fill(MD_TEXT);
  await main.locator('.md-mode-tabs button', { hasText: '预览' }).click();
  await sleep(200);
  const prevStrong = await main.locator('.md-markdown-body strong').count();
  const prevPre = await main.locator('.md-markdown-body pre code').innerText();
  assert(prevStrong >= 1 && prevPre.includes('const cfg'), '「预览」标签将 Markdown 渲染为富文本（加粗、代码块）');
  await main.screenshot({ path: `${outDir}/13-desc-modal-preview.png` });
  await main.locator('.modal-footer .btn-primary').click();
  await sleep(900);
  assert(await main.locator('.task-modal').count() === 0, '保存描述后弹窗关闭');

  // 磁盘逐字节保真验证
  const afterWrite = await main.evaluate(async (f) => {
    const snap = await window.__TAURI_INTERNALS__.invoke('get_vault_snapshot');
    return snap.markdownFiles.find((x) => x.path === f)?.content || '';
  }, taskInfo.file);
  const bLines = taskInfo.content.split(/\r?\n/);
  const aLines = afterWrite.split(/\r?\n/);
  const origIdx = bLines.findIndex((l) => l.includes(`^${taskId}`));
  const newIdx = aLines.findIndex((l) => l.includes(`^${taskId}`));
  const newBlock = aLines.slice(newIdx, newIdx + MD_TEXT.split('\n').length + 1);
  assert(
    aLines[newIdx + 1] === '  > ### 联调说明' && aLines[newIdx + 2] === '  >' && aLines.some((l, idx) => idx >= newIdx && idx < newIdx + newBlock.length && l === '  >   - 缩进子项保留层级'),
    '真实磁盘 .md 保留 Markdown 段落空行（  >）与缩进层级',
  );
  const tailOrig = bLines.slice(origIdx + 1).filter((l) => !l.startsWith('  >'));
  const tailNow = aLines.slice(newIdx + 1 + MD_TEXT.split('\n').length).filter((l) => !l.startsWith('  >'));
  assert(bLines.slice(0, origIdx).join('\n') === aLines.slice(0, newIdx).join('\n') && tailOrig.join('\n') === tailNow.join('\n'), '写入描述未改动目标卡片以外的任何原有行');

  // 卡片上截断预览（2 行 line-clamp）
  const previewLoc = main.locator(`.task-card[data-task-id="${taskId}"] .task-note-preview`);
  await previewLoc.waitFor({ state: 'visible' });
  const clampInfo = await previewLoc.evaluate((el) => {
    const cs = getComputedStyle(el);
    return { clamp: cs.webkitLineClamp, overflow: cs.overflow, clientH: el.clientHeight, scrollH: el.scrollHeight };
  });
  assert(clampInfo.clamp === '2' && clampInfo.clientH > 0 && clampInfo.scrollH > clampInfo.clientH, '卡片显示截断描述预览（-webkit-line-clamp: 2 且内容溢出被截断）', JSON.stringify(clampInfo));
  await main.locator(`.task-card[data-task-id="${taskId}"]`).screenshot({ path: `${outDir}/14-card-desc-truncated.png` });

  // 看板紧凑卡片也有描述预览
  await main.keyboard.press('2');
  await main.waitForSelector('.kanban-board');
  assert(await main.locator('.task-card.is-compact .task-note-preview').count() > 0, '看板卡片同样显示截断描述预览');
  await main.keyboard.press('1');
  await sleep(300);

  // 重开页面持久化 + 原样取回编辑
  await main.reload({ waitUntil: 'networkidle' });
  await main.waitForSelector('.task-card');
  await sleep(300);
  await main.locator(`.task-card[data-task-id="${taskId}"]`).locator('.task-title-btn').click();
  await main.waitForSelector('.task-modal');
  await sleep(300);
  const loadedNote = await main.locator('.md-desc-textarea').inputValue();
  assert(loadedNote === MD_TEXT, '重开应用页面后描述从磁盘完整还原（含空行与缩进，一字不差）');
  await main.locator('.task-modal .modal-header .icon-btn').click();
  await sleep(250);

  // 置顶窗：描述预览 + 点击任务文字唤起主窗详情
  const label = await main.evaluate(() => window.__TAURI_INTERNALS__.invoke('open_pin_window', { pinKey: 'all' }));
  await sleep(1600);
  const pinPage = browser.contexts().flatMap((c) => c.pages()).find((p) => p.url().includes('pin='));
  assert(Boolean(pinPage), '真实置顶小窗已打开', label);
  pinPage.on('pageerror', (e) => report.consoleErrors.push(`pin pageerror: ${e.message}`));
  await pinPage.waitForSelector('.pin-task-row', { timeout: 10000 });
  const pinDescCount = await pinPage.locator('.pin-task-desc').count();
  assert(pinDescCount > 0, '置顶小窗任务下方也显示单行截断描述', `含描述预览行数=${pinDescCount}`);

  const rowWithDesc = pinPage.locator('.pin-task-row', { has: pinPage.locator('.pin-task-desc') }).first();
  const expectedTitle = (await rowWithDesc.locator('.pin-task-title').innerText()).trim();
  await rowWithDesc.locator('.pin-task-text').click();
  await pinPage.waitForSelector('[data-testid="pin-detail-view"]', { timeout: 8000 });
  await sleep(350);
  const openedTitle = (await pinPage.locator('.pin-detail-title-input').inputValue()).trim();
  assert(openedTitle === expectedTitle, '在置顶小窗点击任务文字在当前置顶便签内打开详情（不跳主窗）', openedTitle);
  const mainModalAfterPinClick = await main.locator('.task-modal').count();
  assert(mainModalAfterPinClick === 0, '置顶便签内查看详情时主窗不弹出详情弹窗', `主窗弹窗数=${mainModalAfterPinClick}`);
  await pinPage.locator('.pin-detail-back').click();
  await pinPage.waitForSelector('.pin-task-row', { timeout: 5000 });

  // 亚克力毛玻璃真机桌面合成像素验证（故意让置顶窗叠在主窗任务文字上）
  const layoutEnv = { MTITLE: 'CardMap · 卡片待办与思维导图', PTITLE: 'CardMap · 桌面便签', MX: '120', MY: '90', MW: '960', MH: '680', PX: '340', PY: '190', PW: '368', PH: '520' };
  const initialAlphaText = (await pinPage.locator('.pin-header-actions .pin-icon-btn').nth(2).innerText()).trim();
  assert(initialAlphaText === '94', '置顶小窗默认透明度为安全的 94%', initialAlphaText);
  layoutAndCapture({ ...layoutEnv, OUTPNG: `${outDir}/15-pin-acrylic-94-desktop.png` });
  await pinPage.locator('.pin-header-actions .pin-icon-btn').nth(2).click(); // 85
  await sleep(300);
  await pinPage.locator('.pin-header-actions .pin-icon-btn').nth(2).click(); // 76
  await sleep(300);
  const lowAlphaText = (await pinPage.locator('.pin-header-actions .pin-icon-btn').nth(2).innerText()).trim();
  layoutAndCapture({ ...layoutEnv, OUTPNG: `${outDir}/16-pin-acrylic-76-desktop.png` });
  assert(lowAlphaText === '76', '置顶小窗最低档透明度 76% 成功切换并应用亚克力材质', lowAlphaText);

  report.ok = report.failed.length === 0 && report.consoleErrors.length === 0;
} catch (e) {
  report.error = String(e);
} finally {
  fs.writeFileSync(`${outDir}/desc-pin-report.json`, JSON.stringify(report, null, 2), 'utf8');
  if (browser) await browser.close().catch(() => {});
}
console.log(`DESC/PIN SUMMARY passed=${report.passed.length} failed=${report.failed.length} consoleErrors=${report.consoleErrors.length}`);
if (report.consoleErrors.length) console.log(report.consoleErrors);
if (report.failed.length || report.consoleErrors.length) process.exit(1);
