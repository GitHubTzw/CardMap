import { chromium } from 'playwright-core';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

const EXE = 'D:\\CardMap\\release\\CardMap.exe';
const PORT = process.env.CARDMAP_CDP_PORT || '9237';
const outDir = 'D:\\CardMap\\test-output';
fs.mkdirSync(outDir, { recursive: true });

const cfgPath = path.join(os.homedir(), 'AppData', 'Roaming', 'cn.cardmap.desktop', 'app-config.json');
const origCfg = fs.readFileSync(cfgPath);
const realInbox = path.join(os.homedir(), 'Documents', 'CardMap', 'inbox.md');
const origRealInbox = fs.existsSync(realInbox) ? fs.readFileSync(realInbox) : null;
const tmp = `D:\\CardMapPinDetailTest_${Date.now()}`;
fs.mkdirSync(tmp, { recursive: true });

const psPath = path.join(outDir, '_pin_detail_win.ps1');
const psLines = [
  'param([string]$Action, [int]$TargetPid, [int]$WinX = 0, [int]$WinY = 0, [int]$WinW = 0, [int]$WinH = 0)',
  'Add-Type @"',
  'using System;',
  'using System.Text;',
  'using System.Runtime.InteropServices;',
  'public class WinPinDet {',
  '  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();',
  '  [DllImport("user32.dll")] public static extern bool EnumWindows(EnumProc cb, IntPtr l);',
  '  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);',
  '  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);',
  '  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h);',
  '  [DllImport("user32.dll")] public static extern IntPtr GetWindow(IntPtr h, uint cmd);',
  '  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECT r);',
  '  [DllImport("user32.dll")] public static extern int GetWindowText(IntPtr h, StringBuilder sb, int n);',
  '  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int cmd);',
  '  [DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr h, IntPtr after, int x, int y, int cx, int cy, uint flags);',
  '  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);',
  '  [DllImport("user32.dll")] public static extern bool GetCursorPos(out POINT p);',
  '  [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);',
  '  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();',
  '  public delegate bool EnumProc(IntPtr h, IntPtr l);',
  '  public struct RECT { public int Left; public int Top; public int Right; public int Bottom; }',
  '  public struct POINT { public int X; public int Y; }',
  '}',
  '"@',
  '[WinPinDet]::SetProcessDPIAware() | Out-Null',
  '$script:wins = @()',
  '$cb = [WinPinDet+EnumProc]{ param($h, $l)',
  '  $wp = 0; [WinPinDet]::GetWindowThreadProcessId($h, [ref]$wp) | Out-Null',
  '  if ($wp -eq $TargetPid -and [WinPinDet]::IsWindowVisible($h) -and [WinPinDet]::GetWindow($h, 4) -eq [IntPtr]::Zero) {',
  '    $sb = New-Object System.Text.StringBuilder 256; [WinPinDet]::GetWindowText($h, $sb, 256) | Out-Null',
  '    $r = New-Object WinPinDet+RECT; [WinPinDet]::GetWindowRect($h, [ref]$r) | Out-Null',
  '    $area = [int64]($r.Right - $r.Left) * ($r.Bottom - $r.Top)',
  '    if ($sb.Length -gt 0 -and ($area -gt 10000 -or $sb.ToString().Contains("CardMap"))) { $script:wins += [PSCustomObject]@{ Hwnd = $h.ToInt64(); Title = $sb.ToString(); W = ($r.Right - $r.Left); H = ($r.Bottom - $r.Top); Area = $area } }',
  '  }; return $true }',
  '[WinPinDet]::EnumWindows($cb, [IntPtr]::Zero) | Out-Null',
  '$mainW = $script:wins | Where-Object { $_.Title -like "*CardMap*" -and $_.Title -notlike "*便签*" } | Select-Object -First 1',
  '$pinW = $script:wins | Where-Object { $_.Title -like "*便签*" } | Sort-Object Area -Descending | Select-Object -First 1',
  'if ($Action -eq "minimizeMain") { [WinPinDet]::ShowWindow([IntPtr]$mainW.Hwnd, 6) | Out-Null; Start-Sleep -Milliseconds 400; if ([WinPinDet]::IsIconic([IntPtr]$mainW.Hwnd)) { Write-Output "MINIMIZED" } else { Write-Output "NOT_MINIMIZED" } }',
  'elseif ($Action -eq "isMainMinimized") { if ($mainW -and [WinPinDet]::IsIconic([IntPtr]$mainW.Hwnd)) { Write-Output "YES" } else { Write-Output "NO" } }',
  'elseif ($Action -eq "isMainFocused") { if ($mainW -and [WinPinDet]::GetForegroundWindow().ToInt64() -eq $mainW.Hwnd) { Write-Output "YES" } else { Write-Output "NO" } }',
  'elseif ($Action -eq "placePin") {',
  '  [WinPinDet]::ShowWindow([IntPtr]$pinW.Hwnd, 9) | Out-Null',
  '  [WinPinDet]::SetWindowPos([IntPtr]$pinW.Hwnd, [IntPtr]::Zero, $WinX, $WinY, $WinW, $WinH, 0x0040) | Out-Null',
  '  [WinPinDet]::SetForegroundWindow([IntPtr]$pinW.Hwnd) | Out-Null',
  '  Write-Output ("PIN=" + $pinW.Hwnd)',
  '}',
  'elseif ($Action -eq "saveCursor") { $p = New-Object WinPinDet+POINT; [WinPinDet]::GetCursorPos([ref]$p) | Out-Null; Write-Output ("$($p.X),$($p.Y)") }',
];
fs.writeFileSync(psPath, '﻿' + psLines.join('\r\n'), 'utf8');
const ps = (action, x = 0, y = 0, w = 0, h = 0) => {
  const pid = appPid || 0;
  const r = spawnSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', psPath, action, String(pid), String(x), String(y), String(w), String(h)], { encoding: 'utf8', timeout: 15000 });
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
let appPid = 0;
const cursorOrig = ps('saveCursor');

try {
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
  if (await main.locator('[data-rail-action="expand"]').count() > 0) { await main.locator('[data-rail-action="expand"]').click(); await sleep(300); }

  const titleA = 'IsDelete全局软删除过滤';
  const titleB = '章节与资源组查询校验上架状态';
  for (const t of [titleA, titleB]) {
    await main.fill('.quick-compose-card input', t);
    await main.locator('.quick-compose-card input').press('Enter');
    await sleep(280);
  }
  await sleep(400);

  // 在主窗详情里给任务 A 加 Markdown 描述（模拟真实用户已有数据）
  await main.locator('.task-card').filter({ hasText: titleA }).first().locator('.task-title-btn').click();
  await main.waitForSelector('.task-modal');
  await main.fill('.task-modal .note-textarea', '**CRTVUP.BrightBook** 启用全局软删除：\n- 查询默认过滤 `IsDeleted`\n- 上架接口先校验状态');
  await main.locator('.task-modal .btn-primary').filter({ hasText: '保存修改' }).click();
  await sleep(900);

  // 打开 inbox 置顶便签（与用户截图场景一致）
  await main.evaluate(async () => { await window.__TAURI_INTERNALS__.invoke('open_pin_window', { pinKey: 'inbox.md' }); });
  await sleep(2200);
  const allPages = () => browser.contexts().flatMap((c) => c.pages());
  const pin = allPages().find((p) => p.url().includes('pin='));
  if (!pin) throw new Error('pin window page not found');
  pin.on('pageerror', (e) => console.error('PIN PAGEERROR', e.message));
  await pin.waitForSelector('.pin-task-row', { timeout: 10000 });
  await sleep(500);

  // 把置顶便签摆到桌面醒目位置并聚焦（模拟桌面便签独立存在）
  ps('placePin', 1500, 120, 368, 520);
  await sleep(600);

  // 最小化主窗（用户常用场景：主窗收起，只看桌面便签）
  const minRes = ps('minimizeMain');
  check('P1 前置：主窗口已最小化，仅保留桌面置顶便签', minRes === 'MINIMIZED', minRes);

  // 点击便签任务文字
  const rowA = pin.locator('.pin-task-row').filter({ hasText: titleA }).first();
  await rowA.locator('.pin-task-text').click();
  await pin.waitForSelector('[data-testid="pin-detail-view"]', { timeout: 6000 });
  await sleep(900);

  const titleVal = await pin.locator('.pin-detail-title-input').inputValue();
  const previewHtmlOk = await pin.locator('.pin-md-preview strong').count() > 0 && (await pin.locator('.pin-md-preview code').count()) > 0;
  check('P2 点击便签任务后在当前便签内打开详情，默认渲染 Markdown 预览', titleVal === titleA && previewHtmlOk && await pin.locator('.pin-list').count() === 0, `title="${titleVal}" strong/code=${previewHtmlOk}`);

  const stillMin = ps('isMainMinimized');
  const mainFocusedAfterClick = ps('isMainFocused');
  const mainModalCnt = await main.locator('.task-modal').count();
  const pinBox = await pin.locator('.pin-card').boundingBox();
  check('P3 主窗保持最小化未唤起、焦点留在便签未弹详情弹窗，便签窗尺寸保持小窗宽度',
    stillMin === 'YES' && mainFocusedAfterClick === 'NO' && mainModalCnt === 0 && pinBox && pinBox.width > 340 && pinBox.width < 390,
    `isMainMinimized=${stillMin} isMainFocused=${mainFocusedAfterClick} mainModals=${mainModalCnt} pinW=${pinBox && pinBox.width}`);

  await pin.screenshot({ path: path.join(outDir, '46-native-pin-detail-preview.png') });

  // 切「编辑」修改 Markdown 描述 -> 自动保存到磁盘 -> 切回预览
  await pin.locator('.pin-md-tabs button').filter({ hasText: '编辑' }).click();
  const ta = pin.locator('.pin-md-textarea');
  await ta.click();
  await ta.press('End');
  await ta.type('\n补充：**置顶便签直写验证**通过', { delay: 12 });
  await sleep(1700);
  const inboxText = () => fs.readFileSync(path.join(tmp, 'inbox.md'), 'utf8');
  const saveLabel = (await pin.locator('.pin-save-state').innerText()).trim();
  check('P4 在便签内编辑 Markdown 后自动保存写回磁盘，不丢原有行结构',
    inboxText().includes('补充：**置顶便签直写验证**通过') && inboxText().split(titleA).length - 1 === 1 && inboxText().includes('`IsDeleted`') && saveLabel.includes('已保存'),
    `saveLabel="${saveLabel}"`);

  await pin.locator('.pin-md-tabs button').filter({ hasText: '预览' }).click();
  await sleep(300);
  const previewText = await pin.locator('.pin-md-preview').innerText();
  check('P5 切回预览立即显示刚补充的 Markdown 内容', previewText.includes('置顶便签直写验证'), previewText.replace(/\n/g, ' | '));
  await pin.screenshot({ path: path.join(outDir, '47-native-pin-detail-saved-preview.png') });

  // 星标与代码状态直接在便签详情修改
  await pin.locator('.pin-detail-star').click();
  await sleep(800);
  await pin.selectOption('.pin-cs-select', 'testing');
  await sleep(900);
  const lineA = () => (inboxText().split(/\r?\n/).find((l) => l.includes(titleA)) || '');
  check('P6 便签内点星标、改代码状态立即写盘', lineA().includes('⭐') && lineA().includes('代码:测试中'), lineA());

  // 便签内切受阻 -> 在当前便签内弹原因卡 -> 确认写盘且详情展示原因
  await pin.locator('.pin-st-btn.st-blocked').click();
  await pin.waitForSelector('.blocked-reason-modal', { timeout: 5000 });
  await sleep(350);
  const mainBlockedCnt = await main.locator('.blocked-reason-modal').count();
  const submitBox = await pin.locator('.br-submit-btn').boundingBox();
  const vpH = await pin.evaluate(() => window.innerHeight);
  const modalFits = submitBox && submitBox.y > 0 && submitBox.y + submitBox.height <= vpH - 4;
  await pin.screenshot({ path: path.join(outDir, '48-native-pin-blocked-modal.png') });
  check('P7 便签内切受阻时原因弹窗在便签窗内展示且按钮完整不被裁切，主窗不弹窗',
    mainBlockedCnt === 0 && Boolean(modalFits), `submitBottom=${submitBox && Math.round(submitBox.y + submitBox.height)} vpH=${vpH} mainModals=${mainBlockedCnt}`);

  await pin.locator('.br-chip').filter({ hasText: '等待接口联调' }).click();
  await pin.locator('.br-submit-btn').click();
  await sleep(1200);
  const reasonBoxVal = await pin.locator('.pin-detail-reason-input').inputValue();
  check('P8 确认受阻原因后详情内展示原因且磁盘写入受阻行与原因行',
    reasonBoxVal === '等待接口联调' && /^- \[-\] IsDelete全局软删除过滤/m.test(inboxText()) && inboxText().includes('🚫 受阻原因：等待接口联调'),
    `reasonInput="${reasonBoxVal}"`);

  // 返回便签列表
  await pin.locator('.pin-detail-back').click();
  await pin.waitForSelector('.pin-task-row', { timeout: 5000 });
  await sleep(500);
  const rowReason = await pin.locator('.pin-task-row').filter({ hasText: titleA }).first().locator('.pin-blocked-reason').innerText();
  check('P9 点「返回便签」回到当前便签列表且行内同步显示受阻原因', rowReason.includes('等待接口联调') && await pin.locator('[data-testid="pin-detail-view"]').count() === 0, rowReason);

  // 勾选圆点仍只是完成/取消完成，不触发详情
  const rowB = pin.locator('.pin-task-row').filter({ hasText: titleB }).first();
  await rowB.locator('.pin-check').click();
  await sleep(900);
  check('P10 点击左侧勾选圆点只勾选完成，不误开详情页', await pin.locator('[data-testid="pin-detail-view"]').count() === 0 && /^- \[x\] 章节与资源组查询校验上架状态/m.test(inboxText()));

  // 右键菜单「查看详情」+ 显式「主窗口打开」出口正常工作
  await rowB.click({ button: 'right' });
  await pin.waitForSelector('.pin-task-menu');
  await pin.locator('.pin-menu-detail-item').click();
  await pin.waitForSelector('[data-testid="pin-detail-view"]');
  await pin.locator('.pin-open-main-link').click();
  await main.waitForSelector('.task-modal', { timeout: 10000 });
  let mainRestored = false;
  for (let i = 0; i < 20; i++) {
    if (ps('isMainMinimized') === 'NO' && ps('isMainFocused') === 'YES') { mainRestored = true; break; }
    await sleep(400);
  }
  const mainModalTitle = (await main.locator('.task-modal .title-input-lg').inputValue().catch(() => '')).trim();
  check('P11 右键「查看详情」可在便签内打开，底部显式「主窗口打开」作为可选出口正常唤起主窗',
    mainRestored && mainModalTitle === titleB, `mainRestored=${mainRestored} mainTitle="${mainModalTitle}"`);

  fs.writeFileSync(path.join(outDir, 'native-pin-detail-report.json'), JSON.stringify({ at: new Date().toISOString(), pass: results.filter((r) => r.ok).length, total: results.length, results }, null, 2), 'utf8');
  console.log(`SUMMARY ${results.filter((r) => r.ok).length}/${results.length} passed`);
} catch (err) {
  console.error('SCRIPT ERROR', err);
  results.push({ name: 'fatal', ok: false, detail: String(err) });
} finally {
  try { if (browser) await browser.close(); } catch {}
  spawnSync('powershell', ['-NoProfile', '-Command', "Get-Process -Name 'cardmap' -ErrorAction SilentlyContinue | Stop-Process -Force"], { stdio: 'ignore' });
  await sleep(1200);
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
