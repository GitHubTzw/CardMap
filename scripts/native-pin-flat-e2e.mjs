import { chromium } from 'playwright-core';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

const EXE = 'D:\\CardMap\\release\\CardMap.exe';
const PORT = '9369';
const outDir = 'D:\\CardMap\\test-output';
fs.mkdirSync(outDir, { recursive: true });

const cfgPath = path.join(os.homedir(), 'AppData', 'Roaming', 'cn.cardmap.desktop', 'app-config.json');
const origCfg = fs.readFileSync(cfgPath);
const realInbox = path.join(os.homedir(), 'Documents', 'CardMap', 'inbox.md');
const origRealInbox = fs.existsSync(realInbox) ? fs.readFileSync(realInbox) : null;

const tmp = `D:\\CardMapPinFlatTest_${Date.now()}`;
fs.mkdirSync(tmp, { recursive: true });
const now = new Date();
const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
const tomorrow = (() => { const d = new Date(now); d.setDate(d.getDate() + 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; })();

const md = [
  '# 收件箱', '',
  `- [ ] 整理产品发布会演示流程与讲稿 📅${today} #市场 ⭐ +效率工具 ^p-f01`,
  `  > 梳理开场 Demo 顺序、备用离线方案与演讲节奏`,
  `- [/] 优化卡片列表滚动性能与渲染效率 #开发 +CardMap 代码:测试中 ^p-f02`,
  `  > 目标 5000 张卡片下保持 60fps 流畅滚动，减少重复渲染`,
  `- [ ] 给桌面便签换一套清爽的扁平便利贴样式 📅${tomorrow} #设计 ^p-f03`,
  `- [!] 修复外部文件锁导致的保存重试问题 #后端 代码:打回修复 ^p-f04`,
  `  > 阻塞原因：第三方同步工具占用文件句柄`,
  `- [ ] 周五下班前提交本周迭代周报 #工作 ^p-f05`,
  '',
].join('\n');

const results = [];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function check(name, ok, detail = '') {
  results.push({ name, ok: Boolean(ok) });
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
  await main.waitForSelector('.view-tabs');
  await sleep(1000);

  await main.evaluate(async () => { await window.__TAURI_INTERNALS__.invoke('open_pin_window', { pinKey: 'all' }); });
  await sleep(2200);
  const pinPage = ctx.pages().find((p) => p.url().includes('pin='));
  check('P1 桌面便签窗口成功打开', Boolean(pinPage));
  await pinPage.waitForSelector('.pin-task-row', { timeout: 10000 });
  await sleep(500);

  // 扁平样式计算属性核验
  const flat = await pinPage.evaluate(() => {
    const row = document.querySelector('.pin-card .pin-list .pin-task-row');
    const rs = getComputedStyle(row);
    const before = getComputedStyle(row, '::before');
    const qf = getComputedStyle(document.querySelector('.pin-quick-form'));
    const hd = getComputedStyle(document.querySelector('.pin-header'));
    const ls = getComputedStyle(document.querySelector('.pin-list'));
    return { radius: rs.borderTopLeftRadius, shadow: rs.boxShadow, beforeDisplay: before.display, qfRadius: qf.borderTopLeftRadius, headerBg: hd.backgroundColor, listBg: ls.backgroundColor };
  });
  check('P2 列表行扁平化：0 圆角、无阴影、无左侧色条、底部输入框去悬浮圆角、头部与列表背景融为一体',
    flat.radius === '0px' && flat.shadow === 'none' && flat.beforeDisplay === 'none' && flat.qfRadius === '0px' && (flat.headerBg === 'rgba(0, 0, 0, 0)' || flat.headerBg === 'transparent') && flat.listBg === 'rgba(0, 0, 0, 0)',
    JSON.stringify(flat));

  await pinPage.screenshot({ path: path.join(outDir, '86-pin-flat-yellow.png') });
  fs.copyFileSync(path.join(outDir, '86-pin-flat-yellow.png'), 'D:\\CardMap\\docs\\images\\screenshot-pin.png');

  // 换纸色：黄 -> 粉
  await pinPage.locator('.pin-paper-dot-btn').click();
  await sleep(350);
  const paperAttr = await pinPage.locator('.pin-flat-note').getAttribute('data-paper');
  await pinPage.screenshot({ path: path.join(outDir, '87-pin-flat-pink.png') });
  check('P3 点击纸色圆点可切换便签纸色（黄色 → 蜜桃粉）', paperAttr === 'pink', paperAttr);
  await pinPage.locator('.pin-paper-dot-btn').click();
  await sleep(200);
  await pinPage.locator('.pin-paper-dot-btn').click();
  await sleep(200);
  await pinPage.locator('.pin-paper-dot-btn').click();
  await sleep(200);
  await pinPage.locator('.pin-paper-dot-btn').click(); // 回到 yellow
  await sleep(200);

  // 原地详情不跳主窗
  const mainCountBefore = ctx.pages().filter((p) => p.url().includes('tauri.localhost') && !p.url().includes('pin=')).length;
  await pinPage.locator('.pin-task-text').first().click();
  await pinPage.waitForSelector('[data-testid="pin-detail-view"]', { timeout: 8000 });
  await sleep(600);
  await pinPage.screenshot({ path: path.join(outDir, '88-pin-flat-detail.png') });
  await pinPage.locator('.pin-detail-back').first().click();
  await sleep(600);
  const backToList = await pinPage.locator('.pin-card .pin-list .pin-task-row').count();
  check('P4 便签内点击文字原地查看详情并正常返回，主窗页面数不变',
    backToList === 5 && ctx.pages().filter((p) => p.url().includes('tauri.localhost') && !p.url().includes('pin=')).length === mainCountBefore,
    `rows=${backToList}`);

  // 手动收缩标题速览扁平化
  await pinPage.locator('.pin-header-actions button[title="收起为标题列表"]').click();
  await sleep(1200);
  const slimInfo = await pinPage.evaluate(() => {
    const rows = Array.from(document.querySelectorAll('.pin-slim-row'));
    const r0 = rows[0] ? getComputedStyle(rows[0]) : null;
    return { count: rows.length, radius: r0?.borderTopLeftRadius, shadow: r0?.boxShadow, dataSlim: document.querySelector('.pin-card')?.getAttribute('data-slim') };
  });
  await pinPage.screenshot({ path: path.join(outDir, '89-pin-flat-slim.png') });
  check('P5 收缩为「标题速览」仍保留全部标题且为扁平纸面风格', slimInfo.dataSlim === 'true' && slimInfo.count === 5 && slimInfo.radius === '0px' && slimInfo.shadow === 'none', JSON.stringify(slimInfo));

  // 恢复展开并拍桌面合成图
  await pinPage.locator('.pin-header-actions button[title="展开完整便签"]').click();
  await sleep(1200);

  // 用 PowerShell C# 定位便签窗口句柄并在真实桌面取景（带周围桌面背景）
  const psShot = path.join(outDir, '_cap_pin_desktop.ps1');
  const psCode = `
Add-Type -AssemblyName System.Drawing
Add-Type @'
using System;
using System.Runtime.InteropServices;
using System.Text;
public class WinCap {
  [DllImport("user32.dll")] public static extern bool EnumWindows(EnumWindowsProc cb, IntPtr lParam);
  public delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint pid);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern int GetWindowTextLengthW(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern int GetWindowTextW(IntPtr hWnd, StringBuilder sb, int max);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr hWnd, out RECT r);
  [DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr hWnd, IntPtr after, int x, int y, int cx, int cy, uint flags);
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr hWnd, int cmd);
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int Left; public int Top; public int Right; public int Bottom; }
}
'@
$procs = Get-Process -Name 'cardmap' -ErrorAction SilentlyContinue
$pids = @($procs | ForEach-Object { [uint32]$_.Id })
$found = @()
$cb = [WinCap+EnumWindowsProc]{
  param($h, $l)
  $pidv = [uint32]0
  [void][WinCap]::GetWindowThreadProcessId($h, [ref]$pidv)
  if ($pids -contains $pidv -and [WinCap]::IsWindowVisible($h)) {
    $len = [WinCap]::GetWindowTextLengthW($h)
    if ($len -gt 0) {
      $sb = New-Object System.Text.StringBuilder ($len + 2)
      [void][WinCap]::GetWindowTextW($h, $sb, $sb.Capacity)
      $r = New-Object WinCap+RECT
      [void][WinCap]::GetWindowRect($h, [ref]$r)
      $w = $r.Right - $r.Left; $ht = $r.Bottom - $r.Top
      if ($w -lt 520 -and $ht -gt 250 -and $ht -lt 760) {
        $script:pinH = $h
        $script:pinRect = $r
      }
    }
  }
  return $true
}
[void][WinCap]::EnumWindows($cb, [IntPtr]::Zero)
if ($script:pinH) {
  $targetW = 384; $targetH = 520
  [void][WinCap]::SetWindowPos($script:pinH, [IntPtr]::Zero, 980, 120, $targetW, $targetH, 0x0040)
  Start-Sleep -Milliseconds 700
  $r2 = New-Object WinCap+RECT
  [void][WinCap]::GetWindowRect($script:pinH, [ref]$r2)
  $cx = $r2.Left - 70; $cy = $r2.Top - 60
  if ($cx -lt 0) { $cx = 0 }
  $cw = ($r2.Right - $r2.Left) + 140; $ch = ($r2.Bottom - $r2.Top) + 120
  $bmp = New-Object System.Drawing.Bitmap $cw, $ch
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.CopyFromScreen($cx, $cy, 0, 0, (New-Object System.Drawing.Size($cw, $ch)))
  $out = '${outDir}\\90-pin-flat-on-real-desktop.png'
  $bmp.Save($out, [System.Drawing.Imaging.ImageFormat]::Png)
  $g.Dispose(); $bmp.Dispose()
  Write-Output "CAPTURED $out"
} else {
  Write-Output 'PIN HWND NOT FOUND'
}
`;
  fs.writeFileSync(psShot, Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from(psCode, 'utf8')]));
  const capOut = spawnSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', psShot], { encoding: 'utf8' });
  console.log('DESKTOP CAPTURE:', capOut.stdout?.trim(), capOut.stderr?.trim());
  fs.unlinkSync(psShot);

  // 关闭便签不影响主窗
  await pinPage.locator('.pin-icon-btn.close').click();
  await sleep(1000);
  const pinStillThere = ctx.pages().some((p) => p.url().includes('pin=') && !p.isClosed());
  const mainAlive = await main.locator('.view-tabs').count() === 1;
  check('P6 关闭便签后不影响主窗口正常运行', mainAlive && (!pinStillThere || pinPage.isClosed()));
} catch (err) {
  check('FATAL', false, String(err && err.stack || err));
} finally {
  try { if (browser) await browser.close(); } catch {}
  spawnSync('powershell', ['-NoProfile', '-Command', "Get-Process -Name 'cardmap' -ErrorAction SilentlyContinue | Stop-Process -Force"], { stdio: 'ignore' });
  await sleep(1200);
  fs.writeFileSync(cfgPath, origCfg);
  if (fs.existsSync(tmp)) fs.rmSync(tmp, { recursive: true, force: true });
  const clean = Buffer.compare(fs.readFileSync(cfgPath), origCfg) === 0 && (!origRealInbox || Buffer.compare(fs.readFileSync(realInbox), origRealInbox) === 0) && !fs.existsSync(tmp);
  console.log(`${clean ? 'PASS' : 'FAIL'} 清理核验：用户配置与真实 inbox.md 字节级未变，临时目录已删除`);
  if (!clean) results.push({ name: 'cleanup', ok: false });
  const child = spawn(EXE, [], { detached: true, stdio: 'ignore' });
  child.unref();
}
console.log(`SUMMARY ${results.filter((r) => r.ok).length}/${results.length}`);
process.exit(results.every((r) => r.ok) ? 0 : 1);
