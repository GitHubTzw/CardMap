import { chromium } from 'playwright-core';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

const EXE = 'D:\\CardMap\\release\\CardMap.exe';
const PORT = '9371';
const outDir = 'D:\\CardMap\\test-output';
fs.mkdirSync(outDir, { recursive: true });

const cfgPath = path.join(os.homedir(), 'AppData', 'Roaming', 'cn.cardmap.desktop', 'app-config.json');
const origCfg = fs.readFileSync(cfgPath);
const realInbox = path.join(os.homedir(), 'Documents', 'CardMap', 'inbox.md');
const origRealInbox = fs.existsSync(realInbox) ? fs.readFileSync(realInbox) : null;

const tmp = `D:\\CardMapPinPersistTest_${Date.now()}`;
fs.mkdirSync(tmp, { recursive: true });
const now = new Date();
const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
const tomorrow = (() => { const d = new Date(now); d.setDate(d.getDate() + 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; })();

const inboxMd = [
  '# 收件箱', '',
  `- [ ] 整理产品发布会演示流程与讲稿 📅${today} #市场 ⭐ +效率工具 ^p-f01`,
  `  > 梳理开场 Demo 顺序、备用离线方案与演讲节奏`,
  `- [/] 优化卡片列表滚动性能与渲染效率 #开发 +CardMap 代码:测试中 ^p-f02`,
  `- [ ] 给桌面便签换一套清爽的扁平便利贴样式 📅${tomorrow} #设计 ^p-f03`,
  `- [!] 修复外部文件锁导致的保存重试问题 #后端 代码:打回修复 ^p-f04`,
  `- [ ] 周五下班前提交本周迭代周报 #工作 ^p-f05`,
  '',
].join('\n');
const workMd = [
  '# 项目工作清单', '',
  `- [/] 完成发布渠道脚本联调 📅${today} #发布 +CardMap ^p-w01`,
  `- [ ] 核对官网落地页文案 #市场 +CardMap ^p-w02`,
  '',
].join('\n');

const results = [];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function check(name, ok, detail = '') {
  results.push({ name, ok: Boolean(ok) });
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`);
}
function killAllCardmap() {
  spawnSync('powershell', ['-NoProfile', '-Command', "Get-Process -Name 'cardmap' -ErrorAction SilentlyContinue | Stop-Process -Force"], { stdio: 'ignore' });
}
async function launchAndConnect(args) {
  spawn(EXE, args, { env: { ...process.env, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${PORT}` }, stdio: 'ignore' });
  for (let i = 0; i < 70; i++) {
    try {
      const l = await (await fetch(`http://127.0.0.1:${PORT}/json`)).json();
      if (l.some((x) => x.url.includes('tauri.localhost'))) break;
    } catch {}
    await sleep(400);
  }
  const b = await chromium.connectOverCDP(`http://127.0.0.1:${PORT}`);
  const ctx = b.contexts()[0];
  await sleep(1600);
  return { b, ctx };
}
async function getMain(ctx) {
  const pages = ctx.pages().filter((p) => p.url().includes('tauri.localhost') && !p.url().includes('pin='));
  return pages[0] || ctx.pages()[0];
}
// 用 Win32 SetWindowPos 直接移动/缩放真实桌面便签窗口（按原位置匹配对应 HWND，排除主窗）
function win32MovePin(targetPhysicalX, targetPhysicalY, physicalW, physicalH, nearX, nearY) {
  const ps = `
Add-Type @"
using System;
using System.Text;
using System.Runtime.InteropServices;
public class Win32PinMover {
  public delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);
  [DllImport("user32.dll")] public static extern bool EnumWindows(EnumWindowsProc lpEnumFunc, IntPtr lParam);
  [DllImport("user32.dll")] public static extern int GetWindowText(IntPtr hWnd, StringBuilder lpString, int nMaxCount);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr hWnd, out RECT lpRect);
  [DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr hWnd, IntPtr hWndInsertAfter, int X, int Y, int cx, int cy, uint uFlags);
  public struct RECT { public int Left; public int Top; public int Right; public int Bottom; }
}
"@
\$best = [IntPtr]::Zero
\$bestDist = [double]::MaxValue
\$cb = [Win32PinMover+EnumWindowsProc]{
  param(\$hWnd, \$lParam)
  if (-not [Win32PinMover]::IsWindowVisible(\$hWnd)) { return \$true }
  \$sb = New-Object System.Text.StringBuilder 256
  [void][Win32PinMover]::GetWindowText(\$hWnd, \$sb, 256)
  if (\$sb.ToString() -ne 'CardMap · 桌面便签') { return \$true }
  \$r = New-Object Win32PinMover+RECT
  [void][Win32PinMover]::GetWindowRect(\$hWnd, [ref]\$r)
  \$dist = [Math]::Abs(\$r.Left - ${nearX}) + [Math]::Abs(\$r.Top - ${nearY})
  if (\$dist -lt \$bestDist) { \$bestDist = \$dist; \$script:best = \$hWnd }
  return \$true
}
[void][Win32PinMover]::EnumWindows(\$cb, [IntPtr]::Zero)
if (\$script:best -ne [IntPtr]::Zero) {
  # HWND_TOPMOST = -1, SWP_SHOWWINDOW = 0x0040
  [void][Win32PinMover]::SetWindowPos(\$script:best, [IntPtr](-1), ${targetPhysicalX}, ${targetPhysicalY}, ${physicalW}, ${physicalH}, 0x0040)
  Write-Output 'MOVED'
} else { Write-Output 'NOT_FOUND' }
`;
  const r = spawnSync('powershell', ['-NoProfile', '-Command', ps], { encoding: 'utf8', timeout: 15000 });
  return (r.stdout || '').includes('MOVED');
}
const storageKey = (root) => `cardmap.desktopPins.v1:${root}`;

let browser = null;
const extRequests = [];
try {
  killAllCardmap();
  await sleep(700);
  fs.writeFileSync(path.join(tmp, 'inbox.md'), inboxMd, 'utf8');
  fs.writeFileSync(path.join(tmp, 'work.md'), workMd, 'utf8');
  fs.writeFileSync(cfgPath, JSON.stringify({ lastWorkspace: tmp }), 'utf8');

  const first = await launchAndConnect([]);
  browser = first.b;
  let ctx = first.ctx;
  let main = await getMain(ctx);
  await main.bringToFront();
  await main.evaluate(async (p) => { await window.__TAURI_INTERNALS__.invoke('open_workspace', { path: p, forceSeed: false }); }, tmp);
  await main.reload({ waitUntil: 'load' });
  await main.waitForSelector('.view-tabs', { timeout: 15000 });
  await sleep(1200);
  for (const page of ctx.pages()) page.on('request', (r) => { const u = r.url(); if (/^https?:/.test(u) && !u.includes('tauri.localhost') && !u.includes('ipc.localhost') && !u.startsWith('http://127.0.0.1')) extRequests.push(u); });

  // ---- A. 小圆角与紧凑边距实测 ----
  await main.click('button[data-view-tab="list"]');
  await sleep(700);
  const listStyle = await main.evaluate(() => {
    const vs = document.querySelector('.view-scroll');
    const tc = document.querySelector('.task-card');
    return {
      padLeft: vs ? parseFloat(getComputedStyle(vs).paddingLeft) : 999,
      cardRadius: tc ? parseFloat(getComputedStyle(tc).borderTopLeftRadius) : 99,
    };
  });
  check('主清单左侧外边距收紧(≤16px)', listStyle.padLeft <= 16.5, `paddingLeft=${listStyle.padLeft}px`);
  check('任务卡片小圆角(≤7px)', listStyle.cardRadius <= 7, `radius=${listStyle.cardRadius}px`);
  await main.screenshot({ path: path.join(outDir, '91-compact-list.png') });

  await main.click('.btn-new-task');
  await main.waitForSelector('.task-modal', { timeout: 5000 });
  await sleep(400);
  const modalStyle = await main.evaluate(() => {
    const m = document.querySelector('.task-modal');
    const fb = document.querySelector('.task-modal-body .field-block');
    const btn = document.querySelector('.task-modal .seg-item');
    return {
      mR: m ? parseFloat(getComputedStyle(m).borderTopLeftRadius) : 99,
      fbR: fb ? parseFloat(getComputedStyle(fb).borderTopLeftRadius) : 99,
      fbPad: fb ? parseFloat(getComputedStyle(fb).paddingTop) : 99,
      segR: btn ? parseFloat(getComputedStyle(btn).borderTopLeftRadius) : 99,
    };
  });
  check('弹窗外框小圆角(8px)', modalStyle.mR <= 8.5, `modal radius=${modalStyle.mR}px`);
  check('表单分区卡小圆角(6px)与薄内边距(≤12px)', modalStyle.fbR <= 6.5 && modalStyle.fbPad <= 12, `r=${modalStyle.fbR}, pad=${modalStyle.fbPad}`);
  check('表单分段按钮小圆角(4px)', modalStyle.segR <= 5, `seg radius=${modalStyle.segR}px`);
  await main.screenshot({ path: path.join(outDir, '92-compact-modal.png') });
  await main.keyboard.press('Escape');
  await sleep(350);
  await main.click('button[data-view-tab="dashboard"]');
  await sleep(600);
  await main.screenshot({ path: path.join(outDir, '93-compact-dashboard.png') });

  // ---- B. 打开两张便签，改纸色、改下拉清单、用 Win32 移动改大小 ----
  await main.evaluate(async () => {
    await window.__TAURI_INTERNALS__.invoke('open_pin_window', { pinKey: 'all' });
    await window.__TAURI_INTERNALS__.invoke('open_pin_window', { pinKey: 'today' });
  });
  await sleep(2800);
  const pins = ctx.pages().filter((p) => p.url().includes('pin='));
  check('初始打开 A/B 两张桌面便签', pins.length === 2, `count=${pins.length}`);
  const pinA = ctx.pages().find((p) => decodeURIComponent(p.url()).includes('pin=all'));
  const pinB = ctx.pages().find((p) => decodeURIComponent(p.url()).includes('pin=today'));
  await pinA.bringToFront();
  await pinA.waitForSelector('.pin-flat-note');
  await sleep(1500); // 等 ready+root hydrate 完成
  await pinA.click('.pin-paper-dot-btn'); // yellow -> pink
  await sleep(400);

  // 读取 pin A 当前真实原生屏幕逻辑坐标（devicePixelRatio 换算物理像素匹配 HWND）
  const geoA0 = await pinA.evaluate(() => {
    const sf = window.devicePixelRatio || 1;
    return { screenX: window.screenX, screenY: window.screenY, sf, scaleSF: sf };
  });
  // 目标：物理像素移到 (320, 240)，尺寸 460 x 560
  const moved = win32MovePin(320, 240, 460, 560, Math.round(geoA0.screenX * geoA0.sf), Math.round(geoA0.screenY * geoA0.sf));
  await sleep(2200);
  check('Win32 成功移动/缩放便签A原生窗口', moved, `moved=${moved}`);

  await pinB.bringToFront();
  await pinB.waitForSelector('.pin-select');
  await sleep(1200);
  await pinB.selectOption('.pin-select', 'work.md');
  await sleep(1400);

  const savedBefore = await main.evaluate((k) => JSON.parse(localStorage.getItem(k) || '[]'), storageKey(tmp));
  const recA = savedBefore.find((x) => x.pinKey === 'all');
  const recB = savedBefore.find((x) => x.pinKey === 'today');
  const recAWidthOk = recA && recA.w >= 400 && recA.w <= 465 && recA.h >= 490 && recA.h <= 560 && Math.abs(recA.x - 320 / geoA0.sf) < 15 && Math.abs(recA.y - 240 / geoA0.sf) < 15;
  check('便签A纸色与新位置/新尺寸已写入持久存储', recA && recA.paperIdx === 1 && recAWidthOk, `recA=${JSON.stringify(recA || {})} targetLogical≈(${Math.round(320/geoA0.sf)},${Math.round(240/geoA0.sf)})`);
  check('便签B下拉清单选择已持久保存', recB && recB.selected === 'work.md', JSON.stringify(recB || {}));
  await pinA.bringToFront();
  await pinA.screenshot({ path: path.join(outDir, '94-pin-before-restart-pink.png') });
  const savedRectA = recA ? { x: recA.x, y: recA.y, w: recA.w, h: recA.h } : null;

  // ---- C. 模拟关机重启 + 开机自启（--autostart）自动恢复未关闭便签 ----
  killAllCardmap();
  await sleep(1000);
  await browser.close().catch(() => {});
  const second = await launchAndConnect(['--autostart']);
  browser = second.b;
  await sleep(4500);
  ctx = browser.contexts()[0];
  const pinsAfterBoot = ctx.pages().filter((p) => p.url().includes('pin='));
  const restoredA = pinsAfterBoot.find((p) => decodeURIComponent(p.url()).includes('pin=all'));
  const restoredB = pinsAfterBoot.find((p) => decodeURIComponent(p.url()).includes('pin=today'));
  check('开机自启(--autostart)后 A/B 便签全部自动出现在桌面', Boolean(restoredA && restoredB), `count=${pinsAfterBoot.length}`);

  if (restoredA && restoredB) {
    await restoredA.waitForSelector('.pin-flat-note', { timeout: 8000 });
    await sleep(3000); // 等恢复位置/大小应用 + 轮询回读稳定
    const paperAfter = await restoredA.getAttribute('.pin-flat-note', 'data-paper');
    const afterSaved = await restoredA.evaluate((k) => JSON.parse(localStorage.getItem(k) || '[]'), storageKey(tmp));
    const recA2 = afterSaved.find((x) => x.pinKey === 'all');
    const posOk = recA2 && savedRectA && Math.abs(recA2.x - savedRectA.x) <= 6 && Math.abs(recA2.y - savedRectA.y) <= 6 && Math.abs(recA2.w - savedRectA.w) <= 8 && Math.abs(recA2.h - savedRectA.h) <= 8;
    const selB = await restoredB.$eval('.pin-select', (el) => el.value);
    check('便签A重启后恢复纸色(蜜桃粉)与原窗口位置/大小', paperAfter === 'pink' && posOk, `paper=${paperAfter}, rec ${JSON.stringify(savedRectA)} -> ${recA2 ? JSON.stringify({x:recA2.x,y:recA2.y,w:recA2.w,h:recA2.h}) : 'null'}`);
    check('便签B重启后自动恢复上次选中的清单(work.md)', selB === 'work.md', `selected=${selB}`);
    await restoredA.bringToFront();
    await sleep(400);
    await restoredA.screenshot({ path: path.join(outDir, '95-pin-after-autostart-restored.png') });
  }

  // ---- D. 手动关闭便签B后再次重启：A恢复、B不自动弹出；托盘可找回 ----
  if (restoredB) {
    await restoredB.bringToFront();
    await sleep(300);
    await restoredB.click('.pin-icon-btn.close');
    let openAfterClose = [];
    for (let i = 0; i < 25; i++) {
      await sleep(400);
      openAfterClose = browser.contexts()[0].pages().filter((p) => p.url().includes('pin=') && !p.isClosed());
      if (openAfterClose.length === 1) break;
    }
    check('手动关闭便签B不影响便签A', openAfterClose.length === 1 && openAfterClose[0].url().includes('pin=all'), `remaining=${openAfterClose.length}`);
  }

  killAllCardmap();
  await sleep(1000);
  await browser.close().catch(() => {});
  const third = await launchAndConnect([]);
  browser = third.b;
  await sleep(4500);
  const finalPins = browser.contexts()[0].pages().filter((p) => p.url().includes('pin='));
  const hasA = finalPins.some((p) => decodeURIComponent(p.url()).includes('pin=all'));
  check('普通启动自动恢复未关闭的便签A、不弹已关闭的B', finalPins.length === 1 && hasA, `count=${finalPins.length}`);

  // 托盘「显示全部桌面便签」事件广播：找回手动关掉的 B
  const main3 = await getMain(browser.contexts()[0]);
  await main3.evaluate(async () => {
    await window.__TAURI_INTERNALS__.invoke('plugin:event|emit', { event: 'cardmap-tray-show-pins', payload: null });
  });
  await sleep(3500);
  const afterTrayPages = browser.contexts()[0].pages().filter((p) => p.url().includes('pin='));
  const trayB = afterTrayPages.find((p) => decodeURIComponent(p.url()).includes('pin=today'));
  check('托盘「显示全部桌面便签」能找回手动关掉的便签B', afterTrayPages.length === 2 && Boolean(trayB), `count=${afterTrayPages.length}`);
  if (trayB) {
    await sleep(1600);
    const bSelAgain = await trayB.$eval('.pin-select', (el) => el.value);
    check('托盘找回的便签B仍保留记忆清单(work.md)', bSelAgain === 'work.md', `selected=${bSelAgain}`);
  }
  check('全程零外部网络上传统计', extRequests.length === 0, `ext=${extRequests.length}`);

  const passed = results.filter((r) => r.ok).length;
  console.log(`SUMMARY ${passed}/${results.length} passed`);
} catch (e) {
  console.error('E2E ERROR:', e);
  check('脚本无异常中断', false, String(e).slice(0, 200));
} finally {
  try {
    killAllCardmap();
    await sleep(600);
    fs.writeFileSync(cfgPath, origCfg);
    const cfgOk = Buffer.compare(fs.readFileSync(cfgPath), origCfg) === 0;
    console.log('cfg restored byte-identical:', cfgOk);
    if (origRealInbox) {
      const inboxSame = Buffer.compare(fs.readFileSync(realInbox), origRealInbox) === 0;
      console.log('real inbox.md byte-identical:', inboxSame);
    }
    fs.rmSync(tmp, { recursive: true, force: true });
    console.log('temp workspace removed:', !fs.existsSync(tmp));
    spawn(EXE, [], { detached: true, stdio: 'ignore' }).unref();
  } catch (err) {
    console.error('CLEANUP ERROR:', err);
  }
}
process.exit(results.every((r) => r.ok) ? 0 : 1);
