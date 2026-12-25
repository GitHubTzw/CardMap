import { chromium } from 'playwright-core';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

const EXE = 'D:\\CardMap\\release\\CardMap.exe';
const PORT = process.env.CARDMAP_CDP_PORT || '9259';
const outDir = 'D:\\CardMap\\test-output';
fs.mkdirSync(outDir, { recursive: true });

const cfgPath = path.join(os.homedir(), 'AppData', 'Roaming', 'cn.cardmap.desktop', 'app-config.json');
const origCfg = fs.readFileSync(cfgPath);
const realInbox = path.join(os.homedir(), 'Documents', 'CardMap', 'inbox.md');
const origRealInbox = fs.existsSync(realInbox) ? fs.readFileSync(realInbox) : null;
const tmp = `D:\\CardMapIsoTest_${Date.now()}`;
fs.mkdirSync(tmp, { recursive: true });

// 纯 ASCII 的 PS 脚本（按 HWND 数字操作窗口，彻底避免编码问题）
const psPath = path.join(outDir, '_iso_win.ps1');
const psLines = [
  'param([string]$Action, [int]$TargetPid, [int64]$Hwnd = 0)',
  'Add-Type @"',
  'using System;',
  'using System.Text;',
  'using System.Runtime.InteropServices;',
  'public class IsoW {',
  '  [DllImport("user32.dll")] public static extern bool EnumWindows(EnumProc cb, IntPtr l);',
  '  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);',
  '  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);',
  '  [DllImport("user32.dll")] public static extern bool IsWindow(IntPtr h);',
  '  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h);',
  '  [DllImport("user32.dll")] public static extern IntPtr GetWindow(IntPtr h, uint cmd);',
  '  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECT r);',
  '  [DllImport("user32.dll")] public static extern int GetWindowText(IntPtr h, StringBuilder sb, int n);',
  '  [DllImport("user32.dll")] public static extern bool PostMessage(IntPtr h, uint msg, IntPtr w, IntPtr l);',
  '  public delegate bool EnumProc(IntPtr h, IntPtr l);',
  '  public struct RECT { public int Left; public int Top; public int Right; public int Bottom; }',
  '}',
  '"@',
  'if ($Action -eq "wmClose") { [IsoW]::PostMessage([IntPtr]$Hwnd, 0x0010, [IntPtr]::Zero, [IntPtr]::Zero) | Out-Null; Write-Output "POSTED"; exit 0 }',
  'if ($Action -eq "info") {',
  '  $h = [IntPtr]$Hwnd',
  '  $r = New-Object IsoW+RECT; [IsoW]::GetWindowRect($h, [ref]$r) | Out-Null',
  '  Write-Output ("exists=" + [IsoW]::IsWindow($h) + " vis=" + [IsoW]::IsWindowVisible($h) + " iconic=" + [IsoW]::IsIconic($h) + " w=" + ($r.Right - $r.Left)); exit 0',
  '}',
  '$script:res = @()',
  '$cb = [IsoW+EnumProc]{ param($h, $l) $wp = 0; [IsoW]::GetWindowThreadProcessId($h, [ref]$wp) | Out-Null',
  '  if ($wp -eq $TargetPid -and [IsoW]::GetWindow($h, 4) -eq [IntPtr]::Zero) {',
  '    $sb = New-Object System.Text.StringBuilder 256; [IsoW]::GetWindowText($h, $sb, 256) | Out-Null',
  '    if ($sb.Length -gt 0 -and $sb.ToString().StartsWith("CardMap")) { $script:res += ("{0}|{1}" -f $h.ToInt64(), $sb.ToString()) }',
  '  }; return $true }',
  '[IsoW]::EnumWindows($cb, [IntPtr]::Zero) | Out-Null',
  '$script:res | ForEach-Object { Write-Output $_ }',
];
fs.writeFileSync(psPath, psLines.join('\r\n'), 'ascii');

let appPid = 0;
const ps = (action, hwnd = 0) => spawnSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', psPath, action, String(appPid || 0), String(hwnd)], { encoding: 'utf8', timeout: 15000 }).stdout.trim();
const allWinLines = () => ps('list').split(/\r?\n/).filter((l) => l.includes('|'));
const mainHwnd = () => { const l = allWinLines().find((x) => x.includes('思维导图')); return l ? Number(l.split('|')[0]) : 0; };
const pinHwnds = () => allWinLines().filter((x) => x.includes('便签')).map((x) => Number(x.split('|')[0]));
const winVis = (h) => h > 0 && ps('info', h).includes('vis=True');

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
  await sleep(600);

  for (const t of ['主便签隔离验证任务A', '主便签隔离验证任务B']) {
    await main.fill('.quick-compose-card input', t);
    await main.locator('.quick-compose-card input').press('Enter');
    await sleep(260);
  }
  await sleep(300);

  await main.evaluate(async () => { await window.__TAURI_INTERNALS__.invoke('open_pin_window', { pinKey: 'inbox.md' }); });
  await sleep(2000);
  const getPinPage = () => browser.contexts().flatMap((c) => c.pages()).find((p) => p.url().includes('pin=') && p.url().includes('inbox'));
  let pin = getPinPage();
  await pin.waitForSelector('.pin-task-row', { timeout: 10000 });
  const mh0 = mainHwnd();
  const pinHwnd0 = pinHwnds()[0];
  check('C0 前置：主窗与便签各自独立窗口同时存在且可见', mh0 > 0 && pinHwnd0 > 0 && mh0 !== pinHwnd0 && winVis(mh0) && winVis(pinHwnd0), `main=${mh0} pin=${pinHwnd0}`);

  // 1. 点便签右上角 X 按钮：只关这扇便签，主窗纹丝不动
  await pin.locator('.pin-icon-btn.close').click();
  await sleep(1500);
  const pinStillHandle = ps('info', pinHwnd0);
  const hkAfterPinX = await main.evaluate(async () => await window.__TAURI_INTERNALS__.invoke('alt_space_hook_active'));
  check('C1 点便签 X 只销毁该便签窗口，主窗保持可见且句柄不变、全局快捷键仍有效',
    pinStillHandle.includes('exists=False') && winVis(mh0) && mainHwnd() === mh0 && hkAfterPinX === true && pinHwnds().length === 0,
    `pinHandle="${pinStillHandle}" mainVis=${winVis(mh0)} hotkey=${hkAfterPinX}`);

  // 2. 重开便签后用 WM_CLOSE（Alt+F4 / 系统关闭）关闭便签：不影响主窗，不会自动重开
  await main.evaluate(async () => { await window.__TAURI_INTERNALS__.invoke('open_pin_window', { pinKey: 'inbox.md' }); });
  await sleep(1800);
  const pinHwnd1 = pinHwnds()[0];
  ps('wmClose', pinHwnd1);
  await sleep(1500);
  check('C2 用系统关闭消息（Alt+F4/WM_CLOSE）关便签也只关便签，主窗不变、便签不自动重开',
    ps('info', pinHwnd1).includes('exists=False') && winVis(mh0) && pinHwnds().length === 0 && (await main.locator('.task-modal').count()) === 0);

  // 3. 同时开两扇不同便签（inbox + starred），关其中一扇另一扇与主窗都不受影响
  await main.evaluate(async () => { await window.__TAURI_INTERNALS__.invoke('open_pin_window', { pinKey: 'inbox.md' }); });
  await sleep(1500);
  await main.evaluate(async () => { await window.__TAURI_INTERNALS__.invoke('open_pin_window', { pinKey: 'starred' }); });
  await sleep(1800);
  const twoPins = pinHwnds();
  check('C3a 可同时打开两扇独立桌面便签', twoPins.length === 2 && winVis(mh0), `pins=${twoPins.join(',')}`);
  if (twoPins.length === 2) {
    ps('wmClose', twoPins[0]);
    await sleep(1300);
    check('C3b 关掉其中一扇便签，另一扇便签（HWND 不变）与主窗都完整保留',
      !winVis(twoPins[0]) && winVis(twoPins[1]) && ps('info', twoPins[1]).includes('exists=True') && winVis(mh0));
  }

  // 4. 关闭主窗（WM_CLOSE 模拟主窗原生 X 按钮）——便签留在桌面原样运行，主窗退到托盘且全局快捷键仍活
  const remainPinHwnd = pinHwnds()[0];
  const remainPin = browser.contexts().flatMap((c) => c.pages()).find((p) => p.url().includes('starred')) || browser.contexts().flatMap((c) => c.pages()).find((p) => p.url().includes('pin='));
  await remainPin.bringToFront();
  ps('wmClose', mh0);
  await sleep(1500);
  const mainInfoHidden = ps('info', mh0);
  const pinInfoOpen = ps('info', remainPinHwnd);
  const hkWhenMainClosed = await remainPin.evaluate(async () => await window.__TAURI_INTERNALS__.invoke('alt_space_hook_active'));
  check('C4 关闭主窗后：主窗隐藏到托盘、便签仍可见未最小化且 HWND 不变，全局快捷键继续有效',
    mainInfoHidden.includes('vis=False') && mainInfoHidden.includes('exists=True') && pinInfoOpen.includes('vis=True') && pinInfoOpen.includes('iconic=False') && hkWhenMainClosed === true,
    `main="${mainInfoHidden}" pin="${pinInfoOpen}" hotkey=${hkWhenMainClosed}`);

  // 5. 主窗已关闭状态下，在便签里点任务看详情——主窗绝不弹出，便签内正常打开
  await remainPin.locator('.pin-task-text').first().click();
  await remainPin.waitForSelector('[data-testid="pin-detail-view"]', { timeout: 6000 });
  await sleep(700);
  const mainVisAfterPinDetail = winVis(mh0);
  const pinDetailTitle = await remainPin.locator('.pin-detail-title-input').inputValue();
  check('C5 主窗关闭状态下点便签任务，详情在当前便签内打开且主窗依然保持关闭不弹出不抢焦点',
    mainVisAfterPinDetail === false && pinDetailTitle.length > 0, `mainVis=${mainVisAfterPinDetail} detailTitle="${pinDetailTitle}"`);
  await remainPin.screenshot({ path: path.join(outDir, '51-native-pin-independent-main-closed.png') });

  // 6. 从便签底部点「主窗口」重新打开主窗——主窗恢复显示，但便签本身完全不被关闭或重置
  await remainPin.locator('.pin-open-main-link').click();
  await sleep(1800);
  const mh1 = mainHwnd();
  const pinStillAfterReopenMain = ps('info', remainPinHwnd);
  const detailStillThere = await remainPin.locator('[data-testid="pin-detail-view"]').count();
  check('C6 从便签重新打开主窗后主窗恢复可见，原便签窗口不被关闭/重建且内部详情状态保留',
    mh1 === mh0 && winVis(mh1) && pinStillAfterReopenMain.includes('vis=True') && detailStillThere === 1,
    `mainHwndSame=${mh1 === mh0} pinVis=${pinStillAfterReopenMain.includes('vis=True')} detailKept=${detailStillThere}`);

  // 7. 再关主窗 -> 再关便签：主窗保持托盘隐藏不会被弹出来，进程继续存活
  ps('wmClose', mh1);
  await sleep(900);
  ps('wmClose', remainPinHwnd);
  await sleep(1300);
  const procAlive = (() => { try { process.kill(proc.pid, 0); return true; } catch { return false; } })();
  const mainVisAtEnd = winVis(mh0);
  const hkAtEnd = await main.evaluate(async () => await window.__TAURI_INTERNALS__.invoke('alt_space_hook_active')).catch(() => false);
  check('C7 先关主窗再关便签：便签独立关闭、主窗保持托盘隐藏不弹出、进程与全局快捷键继续存活',
    procAlive && mainVisAtEnd === false && pinHwnds().length === 0 && hkAtEnd === true, `alive=${procAlive} mainVis=${mainVisAtEnd} hotkey=${hkAtEnd}`);

  fs.writeFileSync(path.join(outDir, 'native-window-isolation-report.json'), JSON.stringify({ at: new Date().toISOString(), pass: results.filter((r) => r.ok).length, total: results.length, results }, null, 2), 'utf8');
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
