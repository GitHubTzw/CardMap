import { chromium } from 'playwright-core';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

const EXE = process.env.CARDMAP_EXE || 'D:\\CardMap\\release\\CardMap.exe';
const PORT = process.env.CARDMAP_CDP_PORT || '9230';
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\//, '').replace(/^([A-Za-z]):/, '$1:')), '..');
const outDir = path.join(ROOT, 'test-output');
fs.mkdirSync(outDir, { recursive: true });

const cfgPath = path.join(os.homedir(), 'AppData', 'Roaming', 'cn.cardmap.desktop', 'app-config.json');
const origCfg = fs.readFileSync(cfgPath);
const realInbox = path.join(os.homedir(), 'Documents', 'CardMap', 'inbox.md');
const origRealInbox = fs.existsSync(realInbox) ? fs.readFileSync(realInbox) : null;

const tmp = `D:\\CardMapPhysTest_${Date.now()}`;
const helperPs = path.join(outDir, '_phys_helper.ps1');
const restorePs = path.join(outDir, '_phys_restore.ps1');
const movePs = path.join(outDir, '_phys_move.ps1');
const setupWinPs = path.join(outDir, '_phys_setup_win.ps1');
fs.writeFileSync(setupWinPs, `
param([int]$TargetPid)
Add-Type @"
using System;
using System.Runtime.InteropServices;
public class WinPosPD {
  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
  [DllImport("user32.dll")] public static extern bool EnumWindows(EnumProc cb, IntPtr l);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] public static extern IntPtr GetWindow(IntPtr h, uint cmd);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECT r);
  [DllImport("user32.dll")] public static extern bool SystemParametersInfo(uint action, uint param, out RECT pv, uint flags);
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int cmd);
  [DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr h, IntPtr after, int x, int y, int cx, int cy, uint flags);
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
  public delegate bool EnumProc(IntPtr h, IntPtr l);
  public struct RECT { public int Left, Top, Right, Bottom; }
}
"@
[WinPosPD]::SetProcessDPIAware() | Out-Null
$script:found = [IntPtr]::Zero; $script:best = 0
$cb = [WinPosPD+EnumProc]{ param($h, $l)
  $wp = 0; [WinPosPD]::GetWindowThreadProcessId($h, [ref]$wp) | Out-Null
  if ($wp -eq $TargetPid -and [WinPosPD]::IsWindowVisible($h) -and [WinPosPD]::GetWindow($h, 4) -eq [IntPtr]::Zero) {
    $r = New-Object WinPosPD+RECT; [WinPosPD]::GetWindowRect($h, [ref]$r) | Out-Null
    $area = [int64]($r.Right - $r.Left) * ($r.Bottom - $r.Top)
    if ($area -gt $script:best) { $script:best = $area; $script:found = $h }
  }; return $true
}
[WinPosPD]::EnumWindows($cb, [IntPtr]::Zero) | Out-Null
$hwnd = $script:found
$wa = New-Object WinPosPD+RECT; [WinPosPD]::SystemParametersInfo(0x0030, 0, [ref]$wa, 0) | Out-Null
$w = [Math]::Min(1340, $wa.Right - $wa.Left - 40); $h = [Math]::Min(850, $wa.Bottom - $wa.Top - 24)
$x = [int]($wa.Left + ($wa.Right - $wa.Left - $w) / 2); $y = [int]($wa.Top + ($wa.Bottom - $wa.Top - $h) / 2)
[WinPosPD]::ShowWindow($hwnd, 9) | Out-Null
[WinPosPD]::SetWindowPos($hwnd, [IntPtr]-1, $x, $y, $w, $h, 0x0040) | Out-Null
[WinPosPD]::SetForegroundWindow($hwnd) | Out-Null
`, 'utf8');

fs.mkdirSync(tmp, { recursive: true });

// 物理鼠标辅助：统一在 DPI 感知进程里做 ClientToScreen 换算与鼠标输入
fs.writeFileSync(helperPs, `
param([int]$ProcId, [double]$CX1, [double]$CY1, [double]$CX2, [double]$CY2, [string]$Mode = 'drag', [string]$ShotPath = '')
Add-Type @"
using System;
using System.Text;
using System.Runtime.InteropServices;
using System.Collections.Generic;
public class WinMouse {
  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
  [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] public static extern bool GetCursorPos(out POINT p);
  [DllImport("user32.dll")] public static extern void mouse_event(uint flags, uint dx, uint dy, uint data, UIntPtr extra);
  [DllImport("user32.dll")] public static extern bool ClientToScreen(IntPtr h, ref POINT p);
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] public static extern bool EnumWindows(EnumProc cb, IntPtr l);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll")] public static extern int GetWindowText(IntPtr h, StringBuilder sb, int n);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
  public delegate bool EnumProc(IntPtr h, IntPtr l);
  public struct POINT { public int X; public int Y; }
  [DllImport("user32.dll")] public static extern IntPtr GetWindow(IntPtr h, uint cmd);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECT r);
  public struct RECT { public int Left, Top, Right, Bottom; }
  public static IntPtr FindMain(uint pid) {
    IntPtr found = IntPtr.Zero; long bestArea = 0;
    EnumWindows((h, l) => {
      uint wp; GetWindowThreadProcessId(h, out wp);
      if (wp == pid && IsWindowVisible(h) && GetWindow(h, 4) == IntPtr.Zero) {
        var sb = new StringBuilder(256); GetWindowText(h, sb, 256);
        RECT r; GetWindowRect(h, out r);
        long area = (long)(r.Right - r.Left) * (r.Bottom - r.Top);
        if (sb.Length > 0 && area > bestArea && area > 10000) { bestArea = area; found = h; }
      }
      return true;
    }, IntPtr.Zero);
    return found;
  }
}
"@
[WinMouse]::SetProcessDPIAware() | Out-Null
$hwnd = [WinMouse]::FindMain([uint32]$ProcId)
if ($hwnd -eq [IntPtr]::Zero) { Write-Error 'Main window not found'; exit 2 }
$p1 = New-Object WinMouse+POINT; $p1.X = [int][Math]::Round($CX1); $p1.Y = [int][Math]::Round($CY1)
$p2 = New-Object WinMouse+POINT; $p2.X = [int][Math]::Round($CX2); $p2.Y = [int][Math]::Round($CY2)
[WinMouse]::ClientToScreen($hwnd, [ref]$p1) | Out-Null
[WinMouse]::ClientToScreen($hwnd, [ref]$p2) | Out-Null
$orig = New-Object WinMouse+POINT
[WinMouse]::GetCursorPos([ref]$orig) | Out-Null
[WinMouse]::SetForegroundWindow($hwnd) | Out-Null
Start-Sleep -Milliseconds 200
[WinMouse]::SetCursorPos($p1.X, $p1.Y) | Out-Null
Start-Sleep -Milliseconds 150
[WinMouse]::mouse_event(0x0002, 0, 0, 0, [UIntPtr]::Zero)
Start-Sleep -Milliseconds 180
$steps = 28
for ($i = 1; $i -le $steps; $i++) {
  $x = [int]($p1.X + ($p2.X - $p1.X) * $i / $steps)
  $y = [int]($p1.Y + ($p2.Y - $p1.Y) * $i / $steps)
  [WinMouse]::SetCursorPos($x, $y) | Out-Null
  Start-Sleep -Milliseconds 22
}
Start-Sleep -Milliseconds 220
if ($Mode -eq 'holdShot') {
  Start-Sleep -Milliseconds 2800
  [WinMouse]::mouse_event(0x0004, 0, 0, 0, [UIntPtr]::Zero)
  Start-Sleep -Milliseconds 150
  [WinMouse]::SetCursorPos($orig.X, $orig.Y) | Out-Null
  exit 0
}
[WinMouse]::mouse_event(0x0004, 0, 0, 0, [UIntPtr]::Zero)
Start-Sleep -Milliseconds 150
[WinMouse]::SetCursorPos($orig.X, $orig.Y) | Out-Null
`, 'utf8');

fs.writeFileSync(movePs, `
param([int]$ProcId, [double]$CX1, [double]$CY1, [double]$CX2, [double]$CY2, [string]$Action)
. '${helperPs}' -ProcId $ProcId -CX1 $CX1 -CY1 $CY1 -CX2 $CX2 -CY2 $CY2 -Mode noop 2>$null
`, 'utf8');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
function check(name, ok, detail = '') {
  results.push({ name, ok: Boolean(ok), detail });
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`);
}

let proc = null, browser = null;
let savedCursor = null;
try {
  // 先保存用户当前光标位置，测试全程结束时恢复
  fs.writeFileSync(path.join(outDir, '_save_cursor.ps1'), `
Add-Type -MemberDefinition '[System.Runtime.InteropServices.DllImport("user32.dll")] public static extern bool GetCursorPos(out P p); public struct P { public int X; public int Y; }' -Name C -Namespace W
$p = New-Object W+P; [W+C]::GetCursorPos([ref]$p) | Out-Null
Set-Content -LiteralPath '${path.join(outDir, '_cursor_pos.txt')}' -Value "$($p.X),$($p.Y)"
`, 'utf8');
  spawnSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(outDir, '_save_cursor.ps1')], { stdio: 'ignore' });

  fs.writeFileSync(cfgPath, JSON.stringify({ lastWorkspace: tmp }), 'utf8');
  const tsMain = fs.readdirSync(tmp);
  check('临时目录初始无示例文件', tsMain.length === 0, tsMain.join(','));

  proc = spawn(EXE, [], {
    env: { ...process.env, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${PORT}` },
    stdio: 'ignore',
  });
  const pid = proc.pid;
  for (let i = 0; i < 60; i++) {
    try { const l = await (await fetch(`http://127.0.0.1:${PORT}/json`)).json(); if (l.some((x) => x.url.includes('tauri.localhost'))) break; } catch {}
    await sleep(500);
  }
  browser = await chromium.connectOverCDP(`http://127.0.0.1:${PORT}`);
  const ctx = browser.contexts()[0];
  const page = ctx.pages().find((x) => x.url().includes('tauri.localhost')) || ctx.pages()[0];

  await page.evaluate(async (p) => { await window.__TAURI_INTERNALS__.invoke('open_workspace', { path: p, forceSeed: true }); }, tmp);
  await page.reload({ waitUntil: 'load' });
  await page.waitForSelector('.quick-compose-card input');
  await sleep(800);
  spawnSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', setupWinPs, String(pid)], { encoding: 'utf8', timeout: 15000 });
  await sleep(1000);
  check('forceSeed=true 也不写示例任务', !fs.readFileSync(path.join(tmp, 'inbox.md'), 'utf8').includes('- ['));

  // 建第二个清单文件（用于侧栏拖入清单测试）
  fs.writeFileSync(path.join(tmp, '工作.md'), '# 工作\n\n', 'utf8');

  if (await page.locator('[data-rail-action="expand"]').count() > 0) { await page.locator('[data-rail-action="expand"]').click(); await sleep(400); }

  // 通过快速录入建 4 张卡片（无外部脚本往磁盘写测试任务，走真实 UI 创建）
  for (const t of ['ReaderAPI资源组和章节加书未启用', 'IsDelete 合入测试', '第三章排版校对', '发布前回归验证']) {
    await page.fill('.quick-compose-card input', t);
    await page.locator('.quick-compose-card input').press('Enter');
    await sleep(250);
  }
  await sleep(400);

  // 切到看板按任务状态
  await page.locator('button').filter({ hasText: '看板' }).filter({ has: page.locator('kbd') }).first().click();
  await page.waitForSelector('.kanban-board');
  await page.locator('.board-mode-seg button').filter({ hasText: '按任务状态' }).click();
  await sleep(400);

  await page.evaluate(() => {
    window.__drops = 0; window.__overs = 0;
    window.addEventListener('drop', () => window.__drops++, true);
    window.addEventListener('dragover', () => window.__overs++, true);
  });

  const inboxText = () => fs.readFileSync(path.join(tmp, 'inbox.md'), 'utf8');
  const physDrag = (fromBox, toBox, mode = 'drag') => {
    const r = spawnSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', helperPs,
      String(pid), String(fromBox.x), String(fromBox.y), String(toBox.x), String(toBox.y), mode, ''], { encoding: 'utf8', timeout: 30000 });
    if (r.status !== 0) throw new Error(`phys helper failed: ${r.stderr}`);
  };
  // 获取指定标题卡片中心内某点（viewport 相对坐标）
  async function pointOfCard(titleText, selector = '.task-title') {
    const card = page.locator('.task-card').filter({ hasText: titleText }).first();
    const box = await card.locator(selector).boundingBox();
    return { x: box.x + Math.min(box.width * 0.4, 60), y: box.y + box.height / 2 };
  }
  async function pointOfCol(colKey, mode = 'body') {
    const col = page.locator(`.kanban-col[data-col-key="${colKey}"]`);
    const b = await col.boundingBox();
    if (mode === 'header') {
      const hb = await col.locator('.kanban-col-header').boundingBox();
      return { x: hb.x + hb.width / 2, y: hb.y + hb.height / 2 };
    }
    // 拖到列体偏下空白处（不压在其他卡片正中央也测冒泡）
    return { x: b.x + b.width * 0.5, y: Math.min(b.y + 280, b.y + b.height - 40) };
  }

  // P1: 标题 -> 进行中列（真实 Win32 鼠标）
  const d0 = await page.evaluate(() => window.__drops);
  await physDrag(await pointOfCard('ReaderAPI资源组和章节加书未启用'), await pointOfCol('doing'));
  await sleep(1100);
  check('P1 物理鼠标从标题拖 待办→进行中 落盘为 [/]', /^- \[\/\] ReaderAPI资源组和章节加书未启用/m.test(inboxText()));
  const d1 = await page.evaluate(() => ({ drops: window.__drops, overs: window.__overs }));
  check('P2 拖拽过程真实触发 dragover 与 drop 事件', d1.drops === d0 + 1 && d1.overs > 10, `drops=${d1.drops - d0} overs=${d1.overs}`);

  // P2: 从卡片非标题正文区域拖到受阻列（现在会先弹出受阻原因卡片，填写后落盘）
  const c2Box = await page.locator('.task-card').filter({ hasText: 'IsDelete 合入测试' }).first().boundingBox();
  await physDrag({ x: c2Box.x + 95, y: c2Box.y + c2Box.height - 16 }, await pointOfCol('blocked'));
  await sleep(900);
  try { await page.waitForSelector('.blocked-reason-modal', { timeout: 5000 }); }
  catch (e) { console.log('P3 debug inbox:', inboxText(), 'blockedCards=', await page.locator('.kanban-col[data-col-key="blocked"] .task-card').count()); throw e; }
  await page.fill('.br-input', '等待接口联调');
  await page.locator('.br-submit-btn').click();
  await sleep(1200);
  check('P3 物理鼠标从卡片正文拖入受阻列 弹原因窗并落盘为 [-] + 原因行', /^- \[-\] IsDelete 合入测试/m.test(inboxText()) && inboxText().includes('🚫 受阻原因：等待接口联调'), inboxText().replace(/\n/g, ' | '));

  // P3: 从受阻拖到完成列已有卡片上（松在别的卡片正上方，测冒泡 drop）
  // 先把第三张卡弄到完成列当“已有卡”
  await physDrag(await pointOfCard('第三章排版校对'), await pointOfCol('done'));
  await sleep(1000);
  check('P4 物理鼠标拖到完成列空白 落盘为 [x]', /^- \[x\] 第三章排版校对/m.test(inboxText()));
  const existingCardBox = await page.locator('.kanban-col[data-col-key="done"] .task-card').first().boundingBox();
  await physDrag(await pointOfCard('IsDelete 合入测试'), { x: existingCardBox.x + existingCardBox.width / 2, y: existingCardBox.y + existingCardBox.height / 2 });
  await sleep(1100);
  check('P5 松在目标列已有卡片正上方也能落盘 [x]', /^- \[x\] IsDelete 合入测试/m.test(inboxText()));

  // 撤销拖拽
  await page.locator('.app-shell, .main-content').first().click({ position: { x: 10, y: 10 } }).catch(() => {});
  await page.keyboard.press('Control+z');
  await sleep(1100);
  check('P6 拖拽后 Ctrl+Z 可撤销回受阻 [-] 且原因保留', /^- \[-\] IsDelete 合入测试/m.test(inboxText()) && inboxText().includes('🚫 受阻原因：等待接口联调'));

  // P7: 拖到列头 header 上
  await physDrag(await pointOfCard('发布前回归验证'), await pointOfCol('doing', 'header'));
  await sleep(1100);
  check('P7 拖到目标列列头松手也能识别', /^- \[\/\] 发布前回归验证/m.test(inboxText()));

  // P8: 拖到列外空白（不落入任何列）应取消回弹不改状态
  await physDrag(await pointOfCard('发布前回归验证'), { x: (await page.locator('.board-mode-seg').boundingBox()).x + 20, y: (await page.locator('.board-mode-seg').boundingBox()).y });
  await sleep(900);
  check('P8 拖到列外松手回弹不改状态', /^- \[\/\] 发布前回归验证/m.test(inboxText()));

  // P9: 拖拽中悬停截图（helper 到点后保持按住鼠标 2.8s 不移动光标，期间截图后再松开）
  const holdP1 = await pointOfCard('第三章排版校对'); // 在完成列
  const holdP2 = await pointOfCol('todo');
  const holdProc = spawn('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', helperPs,
    String(pid), String(holdP1.x), String(holdP1.y), String(holdP2.x), String(holdP2.y), 'holdShot', ''], { stdio: 'ignore' });
  await sleep(1900);
  await page.screenshot({ path: path.join(outDir, '41-physical-drag-over-highlight.png') });
  await new Promise((r) => holdProc.on('close', r));
  await sleep(1000);
  check('P9 拖拽悬停目标列松手后「完成→待办」落盘 [ ]', /^- \[ \] 第三章排版校对/m.test(inboxText()));

  // P10: 代码状态看板物理鼠标拖拽
  await page.locator('.board-mode-seg button').filter({ hasText: '按代码状态' }).click();
  await sleep(600);
  const codeCol1 = page.locator('.kanban-col[data-col-key="local"]');
  const cb1 = await codeCol1.boundingBox();
  await physDrag(await pointOfCard('第三章排版校对'), { x: cb1.x + cb1.width * 0.5, y: cb1.y + 280 });
  await sleep(1200);
  check('P10 代码状态看板物理拖到「本地开发」写入 代码: token', /^- \[ \] 第三章排版校对.*代码:/m.test(inboxText()), inboxText().replace(/\n/g, ' | '));
  check('P11 「本地开发」列卡片数变为 1', await codeCol1.locator('.task-card').count() === 1);

  // P12: 侧栏拖入清单（切回清单视图，把一张卡拖到侧栏「工作」清单上）
  await page.locator('button').filter({ hasText: '清单' }).filter({ has: page.locator('kbd') }).first().click();
  await page.waitForSelector('.list-nav-row');
  await sleep(600);
  const workRow = page.locator('.list-nav-row').filter({ hasText: '工作' }).first();
  const wb = await workRow.boundingBox();
  const cardP = await pointOfCard('第三章排版校对');
  await physDrag(cardP, { x: wb.x + wb.width * 0.5, y: wb.y + wb.height * 0.5 });
  await sleep(1300);
  const workText = fs.readFileSync(path.join(tmp, '工作.md'), 'utf8');
  check('P12 物理拖拽卡片到左侧清单「工作」移动成功', workText.includes('第三章排版校对') && !inboxText().includes('第三章排版校对'), workText.replace(/\n/g, ' | '));

  // 保存测试报告
  fs.writeFileSync(path.join(outDir, 'native-physical-drag-report.json'), JSON.stringify({ at: new Date().toISOString(), pass: results.filter((r) => r.ok).length, total: results.length, results }, null, 2), 'utf8');
  console.log(`\nSUMMARY ${results.filter((r) => r.ok).length}/${results.length} passed`);
} catch (err) {
  console.error('SCRIPT ERROR', err);
  results.push({ name: 'script-fatal', ok: false, detail: String(err) });
} finally {
  try { if (browser) await browser.close(); } catch {}
  spawnSync('powershell', ['-NoProfile', '-Command', "Get-Process -Name 'cardmap' -ErrorAction SilentlyContinue | Stop-Process -Force"], { stdio: 'ignore' });
  await sleep(1000);
  fs.writeFileSync(cfgPath, origCfg);
  if (fs.existsSync(tmp)) fs.rmSync(tmp, { recursive: true, force: true });
  // 恢复用户鼠标位置
  try {
    const posFile = path.join(outDir, '_cursor_pos.txt');
    if (fs.existsSync(posFile)) {
      const [cx, cy] = fs.readFileSync(posFile, 'utf8').trim().split(',');
      spawnSync('powershell', ['-NoProfile', '-Command', `Add-Type -MemberDefinition '[System.Runtime.InteropServices.DllImport("user32.dll")] public static extern bool SetCursorPos(int x,int y);' -Name S -Namespace W; [W+S]::SetCursorPos(${cx},${cy}) | Out-Null`], { stdio: 'ignore' });
    }
  } catch {}
  for (const f of [helperPs, restorePs, movePs, setupWinPs, path.join(outDir, '_save_cursor.ps1')]) { try { if (fs.existsSync(f)) fs.unlinkSync(f); } catch {} }
  const sameCfg = Buffer.compare(fs.readFileSync(cfgPath), origCfg) === 0;
  const sameReal = !origRealInbox || Buffer.compare(fs.readFileSync(realInbox), origRealInbox) === 0;
  console.log('CLEANUP ok: cfgRestored=' + sameCfg + ' userInboxUntouched=' + sameReal + ' tmpDeleted=' + !fs.existsSync(tmp));
}
process.exit(results.every((r) => r.ok) ? 0 : 1);
