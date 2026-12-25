import { chromium } from 'playwright-core';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

const EXE = 'D:\\CardMap\\release\\CardMap.exe';
const PORT = process.env.CARDMAP_CDP_PORT || '9249';
const outDir = 'D:\\CardMap\\test-output';
fs.mkdirSync(outDir, { recursive: true });

const cfgPath = path.join(os.homedir(), 'AppData', 'Roaming', 'cn.cardmap.desktop', 'app-config.json');
const origCfg = fs.readFileSync(cfgPath);
const realInbox = path.join(os.homedir(), 'Documents', 'CardMap', 'inbox.md');
const origRealInbox = fs.existsSync(realInbox) ? fs.readFileSync(realInbox) : null;
const tmp = `D:\\CardMapPinSlimTest_${Date.now()}`;
fs.mkdirSync(tmp, { recursive: true });

const psPath = path.join(outDir, '_pin_slim_win.ps1');
const psLines = [
  'param([string]$Action, [int]$TargetPid)',
  'Add-Type @"',
  'using System;',
  'using System.Text;',
  'using System.Runtime.InteropServices;',
  'public class WinSlim {',
  '  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();',
  '  [DllImport("user32.dll")] public static extern bool EnumWindows(EnumProc cb, IntPtr l);',
  '  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);',
  '  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);',
  '  [DllImport("user32.dll")] public static extern IntPtr GetWindow(IntPtr h, uint cmd);',
  '  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECT r);',
  '  [DllImport("user32.dll")] public static extern int GetWindowText(IntPtr h, StringBuilder sb, int n);',
  '  [DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr h, IntPtr after, int x, int y, int cx, int cy, uint flags);',
  '  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int cmd);',
  '  [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);',
  '  [DllImport("user32.dll")] public static extern bool GetCursorPos(out POINT p);',
  '  public delegate bool EnumProc(IntPtr h, IntPtr l);',
  '  public struct RECT { public int Left; public int Top; public int Right; public int Bottom; }',
  '  public struct POINT { public int X; public int Y; }',
  '}',
  '"@',
  '[WinSlim]::SetProcessDPIAware() | Out-Null',
  '$script:pinHwnd = [IntPtr]::Zero',
  '$cb = [WinSlim+EnumProc]{ param($h, $l)',
  '  $wp = 0; [WinSlim]::GetWindowThreadProcessId($h, [ref]$wp) | Out-Null',
  '  if ($wp -eq $TargetPid -and [WinSlim]::IsWindowVisible($h) -and [WinSlim]::GetWindow($h, 4) -eq [IntPtr]::Zero) {',
  '    $sb = New-Object System.Text.StringBuilder 256; [WinSlim]::GetWindowText($h, $sb, 256) | Out-Null',
  '    if ($sb.ToString() -like "*便签*") { $script:pinHwnd = $h }',
  '  }; return $true }',
  '[WinSlim]::EnumWindows($cb, [IntPtr]::Zero) | Out-Null',
  'if ($Action -eq "saveCursor") { $p = New-Object WinSlim+POINT; [WinSlim]::GetCursorPos([ref]$p) | Out-Null; Write-Output ("$($p.X),$($p.Y)"); exit 0 }',
  'if ($Action -eq "placePin") {',
  '  [WinSlim]::ShowWindow($script:pinHwnd, 9) | Out-Null',
  '  [WinSlim]::SetWindowPos($script:pinHwnd, [IntPtr]::Zero, 900, 150, 368, 520, 0x0040) | Out-Null',
  '  Start-Sleep -Milliseconds 300; Write-Output "OK"; exit 0',
  '}',
  'if ($Action -eq "getPinRect") {',
  '  $r = New-Object WinSlim+RECT; [WinSlim]::GetWindowRect($script:pinHwnd, [ref]$r) | Out-Null',
  '  Write-Output ("$($r.Left),$($r.Top),$($r.Right - $r.Left),$($r.Bottom - $r.Top)"); exit 0',
  '}',
  'if ($Action -eq "moveOutside") {',
  '  $r = New-Object WinSlim+RECT; [WinSlim]::GetWindowRect($script:pinHwnd, [ref]$r) | Out-Null',
  '  $sx = [int]($r.Left + ($r.Right - $r.Left) / 2); $sy = [int]($r.Top + ($r.Bottom - $r.Top) / 2)',
  '  [WinSlim]::SetCursorPos($sx, $sy) | Out-Null; Start-Sleep -Milliseconds 120',
  '  $tx = $r.Left - 80; $ty = $r.Top + 40',
  '  for ($i = 1; $i -le 8; $i++) { [WinSlim]::SetCursorPos([int]($sx + ($tx - $sx) * $i / 8), [int]($sy + ($ty - $sy) * $i / 8)) | Out-Null; Start-Sleep -Milliseconds 25 }',
  '  Write-Output "OUT"; exit 0',
  '}',
  'if ($Action -eq "moveInside") {',
  '  $r = New-Object WinSlim+RECT; [WinSlim]::GetWindowRect($script:pinHwnd, [ref]$r) | Out-Null',
  '  $tx = [int]($r.Left + ($r.Right - $r.Left) / 2); $ty = [int]($r.Top + 90)',
  '  for ($i = 1; $i -le 6; $i++) { [WinSlim]::SetCursorPos([int]($r.Left - 60 + ($tx - ($r.Left - 60)) * $i / 6), [int]($ty - 10 + $i)) | Out-Null; Start-Sleep -Milliseconds 25 }',
  '  Write-Output "IN"; exit 0',
  '}',
];
// 写入带 UTF-8 BOM 的 ps1，避免 Windows PowerShell 5.1 按 GBK 解码中文导致匹配失败
fs.writeFileSync(psPath, '﻿' + psLines.join('\r\n'), 'utf8');
let appPid = 0;
const ps = (action) => {
  const r = spawnSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', psPath, action, String(appPid || 0)], { encoding: 'utf8', timeout: 20000 });
  return (r.stdout || '').trim();
};

const results = [];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function check(name, ok, detail = '') {
  results.push({ name, ok: Boolean(ok), detail: String(detail || '') });
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`);
}

let browser = null;
let proc = null;
let cursorOrig = '';
try {
  cursorOrig = spawnSync('powershell', ['-NoProfile', '-Command', "Add-Type -MemberDefinition '[System.Runtime.InteropServices.DllImport(\"user32.dll\")] public static extern bool GetCursorPos(out POINT p); public struct POINT { public int X; public int Y; }' -Name C1 -Namespace W1; $p = New-Object W1+POINT; [W1+C1]::GetCursorPos([ref]$p) | Out-Null; Write-Output \"$($p.X),$($p.Y)\""], { encoding: 'utf8' }).stdout.trim();

  fs.writeFileSync(cfgPath, JSON.stringify({ lastWorkspace: tmp }), 'utf8');
  proc = spawn(EXE, [], { env: { ...process.env, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${PORT}` }, stdio: 'ignore' });
  appPid = proc.pid;
  for (let i = 0; i < 60; i++) {
    try { const l = await (await fetch(`http://127.0.0.1:${PORT}/json`)).json(); if (l.some((x) => x.url.includes('tauri.localhost'))) break; } catch {}
    await sleep(500);
  }
  browser = await chromium.connectOverCDP(`http://127.0.0.1:${PORT}`);
  const ctx = browser.contexts()[0];
  const main = ctx.pages().find((x) => x.url().includes('tauri.localhost') && !x.url().includes('pin=')) || ctx.pages()[0];
  await main.evaluate(async (p) => { await window.__TAURI_INTERNALS__.invoke('open_workspace', { path: p, forceSeed: false }); }, tmp);
  await main.reload({ waitUntil: 'load' });
  await main.waitForSelector('.quick-compose-card input');
  await sleep(800);

  const titles = [
    '联调订单接口并核对异常重试日志',
    '章节、资源组查询列表前要判断图书的上架状态以及出版社审核结果与权限范围',
    'IsDelete 全局软删除过滤器补充单测',
    '整理本周发版清单并同步给测试同学',
    '跟进第三方支付回调超时问题',
  ];
  for (const t of titles) {
    await main.fill('.quick-compose-card input', t);
    await main.locator('.quick-compose-card input').press('Enter');
    await sleep(260);
  }
  await sleep(400);

  // 给两条任务写描述（在临时工作区内通过 UI 正常创建）
  for (const t of [titles[0], titles[1]]) {
    await main.locator('.task-card').filter({ hasText: t.slice(0, 6) }).first().locator('.task-title-btn').click();
    await main.waitForSelector('.task-modal');
    await main.fill('.task-modal .note-textarea', '这是详细的 Markdown 描述内容：\n- 第一点核对接口返回字段\n- 第二点补充异常分支断言');
    await main.locator('.task-modal .btn-primary').filter({ hasText: '保存修改' }).click();
    await sleep(800);
  }

  // 打开 inbox 置顶便签并摆到屏幕固定位置
  await main.evaluate(async () => { await window.__TAURI_INTERNALS__.invoke('open_pin_window', { pinKey: 'inbox.md' }); });
  await sleep(2200);
  const pin = browser.contexts().flatMap((c) => c.pages()).find((p) => p.url().includes('pin='));
  if (!pin) throw new Error('pin window not found');
  await pin.waitForSelector('.pin-task-row', { timeout: 10000 });
  ps('placePin');
  await sleep(500);

  const innerH = () => pin.evaluate(() => window.innerHeight);
  const hFullBefore = await innerH();
  const descVisBefore = await pin.locator('.pin-task-desc:visible').count();
  check('S1 前置：便签完整模式显示 5 行任务与描述预览', await pin.locator('.pin-task-row').count() === 5 && descVisBefore >= 2 && hFullBefore >= 480, `rows=5 descVis=${descVisBefore} ih=${hFullBefore}`);

  // 开启「自动收缩」太阳按钮
  const sunBtn = pin.locator('.pin-header-actions .pin-icon-btn').nth(0);
  await sunBtn.click();
  await sleep(250);
  check('S2 开启自动收缩按钮且提示文案更新为「标题速览」不全部隐藏', (await sunBtn.getAttribute('class')).includes('on') && (await sunBtn.getAttribute('title')).includes('标题速览'));

  // 用 Win32 把真实鼠标移出便签窗口
  ps('moveOutside');
  await sleep(2300);
  const dataSlim1 = await pin.locator('.pin-card').getAttribute('data-slim');
  const hSlim = await innerH();
  const slimRowCount = await pin.locator('.pin-slim-row').count();
  check('S3 鼠标移出后收缩为「标题速览」而非 52px 空顶栏，窗口高度贴合 5 行任务',
    dataSlim1 === 'true' && await pin.locator('[data-testid="pin-slim-list"]').count() === 1 && slimRowCount === 5 && hSlim >= 180 && hSlim <= 245,
    `dataSlim=${dataSlim1} rows=${slimRowCount} ih=${hSlim}`);

  // 校验每条标题可见且单行高度一致（超长标题省略号截断不换行）
  const rowHeights = [];
  const rowTexts = [];
  for (let i = 0; i < slimRowCount; i++) {
    const r = pin.locator('.pin-slim-row').nth(i);
    const bb = await r.locator('.pin-task-title').boundingBox();
    rowHeights.push(bb ? Math.round(bb.height) : 0);
    rowTexts.push((await r.locator('.pin-task-title').innerText()).trim());
  }
  const allTitlesPresent = titles.every((t) => rowTexts.some((rt) => rt.includes(t)));
  check('S4 收缩后 5 条任务标题全部显示，超长标题单行截断不换行', allTitlesPresent && rowHeights.every((h) => h > 0 && h <= 21), `heights=${rowHeights.join(',')}`);

  const descDomInSlim = await pin.locator('.pin-slim-row .pin-task-desc').count();
  const metaDomInSlim = await pin.locator('.pin-slim-row .pin-task-meta').count();
  const reasonDomInSlim = await pin.locator('.pin-slim-row .pin-blocked-reason').count();
  check('S5 收缩态只保留标题（DOM 中无描述/元信息/受阻原因行），隐藏新增框与底栏',
    descDomInSlim === 0 && metaDomInSlim === 0 && reasonDomInSlim === 0 && await pin.locator('.pin-quick-form').count() === 0 && await pin.locator('.pin-footer').count() === 0,
    `desc=${descDomInSlim} meta=${metaDomInSlim} quickForm=0`);
  await pin.screenshot({ path: path.join(outDir, '49-native-pin-slim-titles.png') });

  // 鼠标移回便签内部 -> 自动恢复完整模式
  ps('moveInside');
  await sleep(1100);
  const dataSlim2 = await pin.locator('.pin-card').getAttribute('data-slim');
  const hRestored = await innerH();
  const descVisRestored = await pin.locator('.pin-task-desc:visible').count();
  check('S6 鼠标移回便签自动展开恢复完整卡片与描述', dataSlim2 === 'false' && hRestored >= 480 && descVisRestored >= 2, `dataSlim=${dataSlim2} ih=${hRestored} descVis=${descVisRestored}`);

  // 手动点收起箭头也进入标题速览而非隐藏全部，再点一次恢复
  const chevBtn = pin.locator('.pin-header-actions .pin-icon-btn').nth(3);
  await chevBtn.click();
  await sleep(800);
  const manualSlimOk = (await pin.locator('.pin-card').getAttribute('data-slim')) === 'true' && await pin.locator('.pin-slim-row').count() === 5;
  await chevBtn.click();
  await sleep(800);
  const manualExpandOk = (await pin.locator('.pin-card').getAttribute('data-slim')) === 'false' && (await innerH()) >= 480;
  check('S7 手动收起箭头同样收成标题列表（不全部隐藏），再点可完整展开', manualSlimOk && manualExpandOk, `manualSlimOk=${manualSlimOk} manualExpandOk=${manualExpandOk}`);

  // 速览态点击标题 -> 自动展开并打开该任务的便签内详情
  ps('moveOutside');
  await sleep(2100);
  const targetSlimRow = pin.locator('.pin-slim-row').filter({ hasText: 'IsDelete' }).first();
  await targetSlimRow.locator('.pin-slim-text').click();
  await pin.waitForSelector('[data-testid="pin-detail-view"]', { timeout: 5000 });
  await sleep(800);
  const detailTitle = await pin.locator('.pin-detail-title-input').inputValue();
  check('S8 在标题速览里点某条标题自动展开窗口并打开该任务详情', (await pin.locator('.pin-card').getAttribute('data-slim')) === 'false' && detailTitle === titles[2], detailTitle);

  fs.writeFileSync(path.join(outDir, 'native-pin-slim-report.json'), JSON.stringify({ at: new Date().toISOString(), pass: results.filter((r) => r.ok).length, total: results.length, results }, null, 2), 'utf8');
  console.log(`SUMMARY ${results.filter((r) => r.ok).length}/${results.length} passed`);
} catch (err) {
  console.error('SCRIPT ERROR', err);
  results.push({ name: 'fatal', ok: false, detail: String(err) });
} finally {
  try { if (browser) await browser.close(); } catch {}
  spawnSync('powershell', ['-NoProfile', '-Command', "Get-Process -Name 'cardmap' -ErrorAction SilentlyContinue | Stop-Process -Force"], { stdio: 'ignore' });
  await sleep(1000);
  fs.writeFileSync(cfgPath, origCfg);
  if (fs.existsSync(tmp)) fs.rmSync(tmp, { recursive: true, force: true });
  try { fs.unlinkSync(psPath); } catch {}
  if (cursorOrig && /^\d+,\d+$/.test(cursorOrig)) {
    const [cx, cy] = cursorOrig.split(',');
    spawnSync('powershell', ['-NoProfile', '-Command', `Add-Type -MemberDefinition '[System.Runtime.InteropServices.DllImport("user32.dll")] public static extern bool SetCursorPos(int x,int y);' -Name S -Namespace W; [W+S]::SetCursorPos(${cx},${cy}) | Out-Null`], { stdio: 'ignore' });
  }
  const sameCfg = Buffer.compare(fs.readFileSync(cfgPath), origCfg) === 0;
  const sameReal = !origRealInbox || Buffer.compare(fs.readFileSync(realInbox), origRealInbox) === 0;
  check('清理核验：app-config.json 恢复原字节、用户真实 inbox.md 字节级未动、临时目录已物理删除', sameCfg && sameReal && !fs.existsSync(tmp));
}
process.exit(results.every((r) => r.ok) ? 0 : 1);
