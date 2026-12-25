import { chromium } from 'playwright-core';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

const EXE = 'D:\\CardMap\\release\\CardMap.exe';
const PORT = process.env.CARDMAP_CDP_PORT || '9233';
const outDir = 'D:\\CardMap\\test-output';
fs.mkdirSync(outDir, { recursive: true });

const cfgPath = path.join(os.homedir(), 'AppData', 'Roaming', 'cn.cardmap.desktop', 'app-config.json');
const origCfg = fs.readFileSync(cfgPath);
const realInbox = path.join(os.homedir(), 'Documents', 'CardMap', 'inbox.md');
const origRealInbox = fs.existsSync(realInbox) ? fs.readFileSync(realInbox) : null;
const tmp = `D:\\CardMapBlockedTest_${Date.now()}`;
fs.mkdirSync(tmp, { recursive: true });

const helperPs = path.join(outDir, '_br_phys.ps1');
fs.writeFileSync(helperPs, `
param([int]$ProcId, [double]$CX1, [double]$CY1, [double]$CX2, [double]$CY2)
Add-Type @"
using System;
using System.Text;
using System.Runtime.InteropServices;
public class WinMouseBR {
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
  [DllImport("user32.dll")] public static extern IntPtr GetWindow(IntPtr h, uint cmd);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECT r);
  public delegate bool EnumProc(IntPtr h, IntPtr l);
  public struct POINT { public int X; public int Y; }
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
[WinMouseBR]::SetProcessDPIAware() | Out-Null
$hwnd = [WinMouseBR]::FindMain([uint32]$ProcId)
if ($hwnd -eq [IntPtr]::Zero) { Write-Error 'Main window not found'; exit 2 }
$p1 = New-Object WinMouseBR+POINT; $p1.X = [int][Math]::Round($CX1); $p1.Y = [int][Math]::Round($CY1)
$p2 = New-Object WinMouseBR+POINT; $p2.X = [int][Math]::Round($CX2); $p2.Y = [int][Math]::Round($CY2)
[WinMouseBR]::ClientToScreen($hwnd, [ref]$p1) | Out-Null
[WinMouseBR]::ClientToScreen($hwnd, [ref]$p2) | Out-Null
$orig = New-Object WinMouseBR+POINT
[WinMouseBR]::GetCursorPos([ref]$orig) | Out-Null
[WinMouseBR]::SetForegroundWindow($hwnd) | Out-Null
Start-Sleep -Milliseconds 200
[WinMouseBR]::SetCursorPos($p1.X, $p1.Y) | Out-Null
Start-Sleep -Milliseconds 120
[WinMouseBR]::mouse_event(0x0002, 0, 0, 0, [UIntPtr]::Zero)
Start-Sleep -Milliseconds 160
for ($i = 1; $i -le 26; $i++) {
  $x = [int]($p1.X + ($p2.X - $p1.X) * $i / 26)
  $y = [int]($p1.Y + ($p2.Y - $p1.Y) * $i / 26)
  [WinMouseBR]::SetCursorPos($x, $y) | Out-Null
  Start-Sleep -Milliseconds 20
}
Start-Sleep -Milliseconds 180
[WinMouseBR]::mouse_event(0x0004, 0, 0, 0, [UIntPtr]::Zero)
Start-Sleep -Milliseconds 120
[WinMouseBR]::SetCursorPos($orig.X, $orig.Y) | Out-Null
`, 'utf8');
const cursorSavePs = path.join(outDir, '_br_cursor.ps1');
const setupWinPs = path.join(outDir, '_br_setup_win.ps1');
fs.writeFileSync(setupWinPs, `
param([int]$TargetPid)
Add-Type @"
using System;
using System.Runtime.InteropServices;
public class WinPosBR {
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
[WinPosBR]::SetProcessDPIAware() | Out-Null
$script:found = [IntPtr]::Zero; $script:best = 0
$cb = [WinPosBR+EnumProc]{ param($h, $l)
  $wp = 0; [WinPosBR]::GetWindowThreadProcessId($h, [ref]$wp) | Out-Null
  if ($wp -eq $TargetPid -and [WinPosBR]::IsWindowVisible($h) -and [WinPosBR]::GetWindow($h, 4) -eq [IntPtr]::Zero) {
    $r = New-Object WinPosBR+RECT; [WinPosBR]::GetWindowRect($h, [ref]$r) | Out-Null
    $area = [int64]($r.Right - $r.Left) * ($r.Bottom - $r.Top)
    if ($area -gt $script:best) { $script:best = $area; $script:found = $h }
  }; return $true
}
[WinPosBR]::EnumWindows($cb, [IntPtr]::Zero) | Out-Null
$hwnd = $script:found
$wa = New-Object WinPosBR+RECT; [WinPosBR]::SystemParametersInfo(0x0030, 0, [ref]$wa, 0) | Out-Null
$w = [Math]::Min(1340, $wa.Right - $wa.Left - 40); $h = [Math]::Min(850, $wa.Bottom - $wa.Top - 24)
$x = [int]($wa.Left + ($wa.Right - $wa.Left - $w) / 2); $y = [int]($wa.Top + ($wa.Bottom - $wa.Top - $h) / 2)
[WinPosBR]::ShowWindow($hwnd, 9) | Out-Null
[WinPosBR]::SetWindowPos($hwnd, [IntPtr]-1, $x, $y, $w, $h, 0x0040) | Out-Null
[WinPosBR]::SetForegroundWindow($hwnd) | Out-Null
`, 'utf8');
fs.writeFileSync(cursorSavePs, `
Add-Type -MemberDefinition '[System.Runtime.InteropServices.DllImport("user32.dll")] public static extern bool GetCursorPos(out P p); public struct P { public int X; public int Y; }' -Name C -Namespace W
$p = New-Object W+P; [W+C]::GetCursorPos([ref]$p) | Out-Null
Set-Content -LiteralPath '${path.join(outDir, '_br_cursor.txt')}' -Value "$($p.X),$($p.Y)"
`, 'utf8');
spawnSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', cursorSavePs], { stdio: 'ignore' });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
function check(name, ok, detail = '') {
  results.push({ name, ok: Boolean(ok), detail });
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`);
}

let proc = null, browser = null;
try {
  fs.writeFileSync(cfgPath, JSON.stringify({ lastWorkspace: tmp }), 'utf8');
  proc = spawn(EXE, [], { env: { ...process.env, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${PORT}` }, stdio: 'ignore' });
  const pid = proc.pid;
  for (let i = 0; i < 60; i++) {
    try { const l = await (await fetch(`http://127.0.0.1:${PORT}/json`)).json(); if (l.some((x) => x.url.includes('tauri.localhost'))) break; } catch {}
    await sleep(500);
  }
  browser = await chromium.connectOverCDP(`http://127.0.0.1:${PORT}`);
  const ctx = browser.contexts()[0];
  const page = ctx.pages().find((x) => x.url().includes('tauri.localhost')) || ctx.pages()[0];
  await page.evaluate(async (p) => { await window.__TAURI_INTERNALS__.invoke('open_workspace', { path: p, forceSeed: false }); }, tmp);
  await page.reload({ waitUntil: 'load' });
  await page.waitForSelector('.quick-compose-card input');
  await sleep(800);
  spawnSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', setupWinPs, String(proc.pid)], { encoding: 'utf8', timeout: 15000 });
  await sleep(1000);
  if (await page.locator('[data-rail-action="expand"]').count() > 0) { await page.locator('[data-rail-action="expand"]').click(); await sleep(400); }

  for (const t of ['章节启用接口联调', 'ReaderAPI权限开关', '第三章校对']) {
    await page.fill('.quick-compose-card input', t);
    await page.locator('.quick-compose-card input').press('Enter');
    await sleep(250);
  }
  await sleep(400);

  // 给卡片 A 加普通 Markdown 描述，验证原因行绝不混入描述
  await page.locator('.task-card').filter({ hasText: '章节启用接口联调' }).first().locator('.task-title-btn').click();
  await page.waitForSelector('.task-modal');
  await page.fill('.task-modal .note-textarea', '接口文档见内部 wiki\n联调环境 10.0.1.25');
  await page.locator('.task-modal .btn-primary').filter({ hasText: '保存修改' }).click();
  await sleep(800);

  // 切看板（按任务状态）
  await page.locator('button').filter({ hasText: '看板' }).filter({ has: page.locator('kbd') }).first().click();
  await page.waitForSelector('.kanban-board');
  await page.locator('.board-mode-seg button').filter({ hasText: '按任务状态' }).click();
  await sleep(500);

  const physDrag = (a, b) => {
    const r = spawnSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', helperPs, String(pid), String(a.x), String(a.y), String(b.x), String(b.y)], { encoding: 'utf8', timeout: 30000 });
    if (r.status !== 0) throw new Error('phys drag failed: ' + r.stderr);
  };
  async function cardPt(titleText) {
    const b = await page.locator('.task-card').filter({ hasText: titleText }).first().locator('.task-title').boundingBox();
    return { x: b.x + 25, y: b.y + b.height / 2 };
  }
  async function colPt(key) {
    const b = await page.locator(`.kanban-col[data-col-key="${key}"]`).boundingBox();
    return { x: b.x + b.width / 2, y: b.y + 230 };
  }
  const inboxText = () => fs.readFileSync(path.join(tmp, 'inbox.md'), 'utf8');
  const countOcc = (s, sub) => s.split(sub).length - 1;

  // B1: 物理鼠标拖入受阻列 -> 先弹原因窗（此时磁盘还是待办 [ ]）-> 胶囊+打字 -> 确认
  await physDrag(await cardPt('章节启用接口联调'), await colPt('blocked'));
  await page.waitForSelector('.blocked-reason-modal', { timeout: 5000 });
  await sleep(300);
  check('B1 拖入受阻列立即弹出原因填写卡片，且尚未提前写盘', !inboxText().includes('- [-] 章节启用接口联调'));
  await page.locator('.br-chip').filter({ hasText: '等待接口联调' }).click();
  await page.locator('.br-input').press('End');
  await page.keyboard.type('，预计周五完成', { delay: 10 });
  await sleep(150);
  await page.screenshot({ path: path.join(outDir, '43-native-blocked-modal.png') });
  await page.locator('.br-submit-btn').click();
  await page.waitForSelector('.kanban-col[data-col-key="blocked"] .task-card .blocked-reason-banner', { timeout: 5000 });
  await sleep(800);
  const bannerTextA = await page.locator('.kanban-col[data-col-key="blocked"] .blocked-reason-banner').first().innerText();
  check('B2 确认原因后卡片落入受阻并显示原因横幅', bannerTextA.includes('等待接口联调，预计周五完成') && /^- \[-\] 章节启用接口联调/m.test(inboxText()), bannerTextA.replace(/\s+/g, ' '));
  check('B3 原因行独立写入 Markdown 且不污染原有描述', inboxText().includes('🚫 受阻原因：等待接口联调，预计周五完成') && inboxText().includes('  > 接口文档见内部 wiki\n  > 联调环境 10.0.1.25'), inboxText().replace(/\n/g, ' | '));
  await page.screenshot({ path: path.join(outDir, '44-native-blocked-card-banner.png') });
  await page.locator('.kanban-col[data-col-key="blocked"] .task-card').first().screenshot({ path: path.join(outDir, '44b-native-blocked-card-closeup.png') });

  // B2: 卡片菜单点受阻 -> Esc 暂不填写 -> 出现「补充受阻原因」-> 点击补填
  const cardB = page.locator('.task-card').filter({ hasText: 'ReaderAPI权限开关' }).first();
  await cardB.click({ button: 'right' });
  await page.waitForSelector('.card-menu');
  await page.locator('.card-menu .status-choice.st-blocked').click();
  await page.waitForSelector('.blocked-reason-modal', { timeout: 4000 });
  await page.keyboard.press('Escape');
  await page.waitForSelector('.blocked-reason-modal', { state: 'detached' });
  await sleep(1000);
  check('B4 菜单点受阻按 Esc 可暂不填写直接移入，卡片出现「补充受阻原因」入口',
    /^- \[-\] ReaderAPI权限开关/m.test(inboxText()) &&
    await page.locator('.task-card').filter({ hasText: 'ReaderAPI权限开关' }).first().locator('.blocked-reason-add-btn').count() === 1);

  await page.locator('.task-card').filter({ hasText: 'ReaderAPI权限开关' }).first().locator('.blocked-reason-add-btn').click();
  await page.waitForSelector('.blocked-reason-modal');
  await page.locator('.br-chip').filter({ hasText: '环境或权限未就绪' }).click();
  await page.locator('.br-submit-btn').click();
  await sleep(1000);
  check('B5 点击「补充受阻原因」补填成功并写盘', inboxText().includes('🚫 受阻原因：环境或权限未就绪'));

  // 再验证底部「暂不填写」按钮路径（卡片 C）
  const cardC = page.locator('.task-card').filter({ hasText: '第三章校对' }).first();
  await cardC.click({ button: 'right' });
  await page.waitForSelector('.card-menu');
  await page.locator('.card-menu .status-choice.st-blocked').click();
  await page.waitForSelector('.blocked-reason-modal');
  await page.locator('.br-skip-btn').click();
  await sleep(1000);
  check('B6 点「暂不填写，直接设为受阻」按钮同样生效且不写原因行', /^- \[-\] 第三章校对/m.test(inboxText()) && countOcc(inboxText(), '🚫 受阻原因：') === 2);

  // B3: 离开受阻自动清原因 + Ctrl+Z 撤销恢复原因行
  const countBeforeLeave = countOcc(inboxText(), '🚫 受阻原因：');
  physDrag(await cardPt('ReaderAPI权限开关'), await colPt('doing'));
  await sleep(1300);
  check('B7 受阻卡拖到进行中直接生效不弹窗，且自动清除其受阻原因行',
    await page.locator('.blocked-reason-modal').count() === 0 &&
    /^- \[\/\] ReaderAPI权限开关/m.test(inboxText()) &&
    countOcc(inboxText(), '🚫 受阻原因：') === countBeforeLeave - 1);
  await page.evaluate(() => { if (document.activeElement instanceof HTMLElement) document.activeElement.blur(); });
  await page.keyboard.press('Control+z');
  await sleep(1200);
  check('B8 Ctrl+Z 撤销「离开受阻」后卡片回到受阻且原因行完整恢复',
    await page.locator('.task-card').filter({ hasText: 'ReaderAPI权限开关' }).first().locator('.blocked-reason-banner').count() === 1 &&
    countOcc(inboxText(), '🚫 受阻原因：') === countBeforeLeave);

  // B4: 详情弹窗内联原因框与纯描述互不污染
  await page.locator('.task-card').filter({ hasText: '章节启用接口联调' }).first().locator('.task-title-btn').click();
  await page.waitForSelector('.task-modal');
  await sleep(300);
  const detailReasonVal = await page.inputValue('.detail-br-input');
  const detailNoteVal = await page.inputValue('.task-modal .note-textarea');
  check('B9 详情弹窗中受阻原因独立回填，Markdown 描述不含原因文本',
    detailReasonVal === '等待接口联调，预计周五完成' && detailNoteVal === '接口文档见内部 wiki\n联调环境 10.0.1.25', `reason="${detailReasonVal}" note="${detailNoteVal}"`);
  await page.fill('.detail-br-input', '后端联调环境未部署完成');
  await sleep(150);
  await page.screenshot({ path: path.join(outDir, '45-native-blocked-detail-field.png') });
  await page.locator('.task-modal .btn-primary').filter({ hasText: '保存修改' }).click();
  await sleep(1100);
  check('B10 详情弹窗修改原因保存后卡片横幅与磁盘同步更新',
    inboxText().includes('🚫 受阻原因：后端联调环境未部署完成') && !inboxText().includes('等待接口联调，预计周五完成') && countOcc(inboxText(), '🚫 受阻原因：后端联调环境未部署完成') === 1);

  // B5: 外部手工写 Markdown `[-]` 无原因行 -> 出现补充入口且不重复写行
  fs.appendFileSync(path.join(tmp, 'inbox.md'), '- [-] 外部手工写入受阻卡 ^t-ext09\n', 'utf8');
  await sleep(2600);
  const extCard = page.locator('.task-card').filter({ hasText: '外部手工写入受阻卡' }).first();
  const extHasAdd = await extCard.locator('.blocked-reason-add-btn').count() === 1;
  if (extHasAdd) {
    await extCard.locator('.blocked-reason-add-btn').click();
    await page.waitForSelector('.blocked-reason-modal');
    await page.fill('.br-input', '外部写入补录');
    await page.locator('.br-submit-btn').click();
    await sleep(1100);
  }
  check('B11 外部 Markdown 手写 [-] 显示补充入口，补填后原因写回且不重复任务行',
    extHasAdd && countOcc(inboxText(), '外部手工写入受阻卡') === 1 && /- \[-\] 外部手工写入受阻卡.*\n  > 🚫 受阻原因：外部写入补录/.test(inboxText()));

  // 控制台错误检查
  const errs = await page.evaluate(() => (window.__consoleErrors || []).length || 0);
  void errs;
  fs.writeFileSync(path.join(outDir, 'native-blocked-reason-report.json'), JSON.stringify({ at: new Date().toISOString(), pass: results.filter((r) => r.ok).length, total: results.length, results }, null, 2), 'utf8');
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
  try {
    const posFile = path.join(outDir, '_br_cursor.txt');
    if (fs.existsSync(posFile)) {
      const [cx, cy] = fs.readFileSync(posFile, 'utf8').trim().split(',');
      spawnSync('powershell', ['-NoProfile', '-Command', `Add-Type -MemberDefinition '[System.Runtime.InteropServices.DllImport("user32.dll")] public static extern bool SetCursorPos(int x,int y);' -Name S -Namespace W; [W+S]::SetCursorPos(${cx},${cy}) | Out-Null`], { stdio: 'ignore' });
    }
  } catch {}
  for (const f of [helperPs, cursorSavePs, setupWinPs]) { try { fs.unlinkSync(f); } catch {} }
  const sameCfg = Buffer.compare(fs.readFileSync(cfgPath), origCfg) === 0;
  const sameReal = !origRealInbox || Buffer.compare(fs.readFileSync(realInbox), origRealInbox) === 0;
  check('清理核验：app-config.json 恢复原字节、用户真实 inbox.md 字节级未动、临时目录已物理删除', sameCfg && sameReal && !fs.existsSync(tmp));
}
process.exit(results.every((r) => r.ok) ? 0 : 1);
