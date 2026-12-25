import { chromium } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync, spawn } from 'node:child_process';

const outDir = 'D:/CardMap/test-output';
fs.mkdirSync(outDir, { recursive: true });
const vaultDir = 'D:/CardMapNativeTest';
const report = { passed: [], failed: [], consoleErrors: [], externalRequests: [] };
const log = (name, detail = '') => { report.passed.push({ name, detail }); console.log(`PASS  ${name}${detail ? ' — ' + detail : ''}`); };
function assert(cond, name, detail = '') {
  if (!cond) { report.failed.push({ name, detail }); throw new Error(`FAIL  ${name}: ${detail}`); }
  log(name, detail);
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const browser = await chromium.connectOverCDP('http://127.0.0.1:9222');
let main = browser.contexts().flatMap((c) => c.pages()).find((p) => p.url().includes('tauri.localhost/') && !p.url().includes('pin=') && !p.url().includes('quick='));
if (!main) throw new Error('未找到 Tauri 主窗口页面');
main.on('pageerror', (e) => report.consoleErrors.push(`pageerror: ${e.message}`));
main.on('console', (m) => { if (m.type() === 'error') report.consoleErrors.push(`console.error: ${m.text()}`); });

let notepad = null;
try {
  const tauriEnv = await main.evaluate(() => Boolean(window.__TAURI_INTERNALS__));
  assert(tauriEnv, '运行在真实 Tauri WebView2 环境中（非浏览器模拟桥）');

  const startup = await main.evaluate(() => window.__TAURI_INTERNALS__.invoke('startup_info'));
  await main.evaluate((p) => window.__TAURI_INTERNALS__.invoke('open_workspace', { path: p, forceSeed: false }), startup.defaultWorkspace);
  await main.reload({ waitUntil: 'networkidle' });
  await main.waitForSelector('.task-card', { timeout: 15000 });
  const defaultSnap = await main.evaluate(() => window.__TAURI_INTERNALS__.invoke('get_vault_snapshot'));
  log('首次启动默认工作区已就绪', defaultSnap.root);
  assert(fs.existsSync(path.join(defaultSnap.root, 'inbox.md')), '默认工作区真实生成 .md 与 .canvas 文件', defaultSnap.root);

  // 切到独立测试工作区验证磁盘操作
  await main.evaluate(() => window.__TAURI_INTERNALS__.invoke('open_workspace', { path: 'D:\\CardMapNativeTest', forceSeed: true }));
  await main.reload({ waitUntil: 'networkidle' });
  await main.waitForSelector('.task-card', { timeout: 15000 });
  await sleep(500);
  const snap1 = await main.evaluate(() => window.__TAURI_INTERNALS__.invoke('get_vault_snapshot'));
  assert(snap1.root.toLowerCase().includes('cardmapnativetest'), '切换工作区后重开自动恢复该工作区', snap1.root);

  // 卡片勾选只改对应行
  const workPath = path.join(vaultDir, 'lists', '工作.md');
  const beforeMd = fs.readFileSync(workPath, 'utf8');
  const bLines = beforeMd.split(/\r?\n/);
  const card = main.locator('.task-card', { hasText: '确认本周优先级与里程碑' }).first();
  await card.locator('.task-check').click();
  await sleep(700);
  const afterMd = fs.readFileSync(workPath, 'utf8');
  const aLines = afterMd.split(/\r?\n/);
  const changedLines = aLines.filter((l, i) => l !== bLines[i]);
  assert(aLines.length === bLines.length && changedLines.length === 1 && changedLines[0].startsWith('- [x]') && changedLines[0].includes('^t-a101'),
    '真实 Rust 写回：勾选完成仅修改目标行，其他行逐字节不变', changedLines[0] || '');
  assert(changedLines[0].includes('✅'), '完成行自动写入 ✅完成日期');
  await card.locator('.task-check').click();
  await sleep(600);

  // 看板真实拖拽写回
  await main.locator('.view-tabs button', { hasText: '看板' }).click();
  await main.waitForSelector('.kanban-board');
  await main.locator('.kanban-col.col-todo .task-card', { hasText: '确认本周优先级与里程碑' }).dragTo(main.locator('.kanban-col.col-doing'), { targetPosition: { x: 100, y: 120 } });
  await sleep(900);
  const boardMd = fs.readFileSync(workPath, 'utf8');
  assert(boardMd.split(/\r?\n/).some((l) => l.startsWith('- [/]') && l.includes('^t-a101')), '真实桌面看板拖拽写回磁盘 - [/] 状态');
  await main.keyboard.press('Control+z');
  await sleep(700);
  assert(fs.readFileSync(workPath, 'utf8').includes('- [ ] 确认本周优先级与里程碑'), '真实桌面撤销恢复磁盘原状态');

  // 外部编辑器写文件 -> Rust notify watcher -> 2s 内上屏
  await main.locator('.view-tabs button', { hasText: '清单' }).click();
  await main.waitForSelector('.task-card');
  const inboxPath = path.join(vaultDir, 'inbox.md');
  const beforeExternal = fs.readFileSync(inboxPath, 'utf8');
  const marker = `外部真机记事本修改${Date.now().toString().slice(-4)}`;
  const t0 = Date.now();
  fs.writeFileSync(inboxPath, beforeExternal.replace('## 备注', `- [ ] ${marker} ^t-rex99\n\n## 备注`), 'utf8');
  await main.locator('.task-card', { hasText: marker }).first().waitFor({ timeout: 2000 });
  const elapsed = Date.now() - t0;
  assert(elapsed < 2000, '外部修改真实 .md 文件后 2 秒内自动上屏', `实测 ${elapsed}ms`);
  await main.screenshot({ path: `${outDir}/10-native-main.png` });

  // 真实置顶窗创建与同步
  const openPinBtn = main.locator('button', { hasText: '钉到桌面' }).first();
  await openPinBtn.click();
  let pinPage = null;
  for (let i = 0; i < 30; i++) {
    await sleep(300);
    pinPage = browser.contexts().flatMap((c) => c.pages()).find((p) => p.url().includes('pin='));
    if (pinPage) break;
  }
  assert(Boolean(pinPage), '点击“钉到桌面”创建真实独立置顶 OS 窗口', pinPage ? decodeURIComponent(pinPage.url()) : '');
  await pinPage.waitForSelector('.pin-window-shell', { timeout: 10000 });
  await sleep(700);
  await pinPage.screenshot({ path: `${outDir}/11-native-pin-window.png` });
  const pinTasksBefore = await pinPage.locator('.pin-check').count();
  assert(pinTasksBefore > 0, '置顶小窗成功加载同一工作区任务', `显示 ${pinTasksBefore} 个任务`);
  const pinTargetRow = pinPage.locator('.pin-task-row', { hasText: '确认本周优先级与里程碑' }).first();
  await pinTargetRow.locator('.pin-check').click();
  await sleep(900);
  assert(fs.readFileSync(workPath, 'utf8').split(/\r?\n/).some((l) => l.startsWith('- [x]') && l.includes('^t-a101')), '在置顶小窗勾选任务直接写回真实磁盘 .md');
  await pinTargetRow.locator('.pin-check').click();
  await sleep(700);

  const psFile = `${outDir}/_win.ps1`;
  const ps = (body, env = {}) => {
    fs.writeFileSync(psFile, body, 'utf8');
    return execFileSync('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', psFile], {
      encoding: 'utf8', env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'pipe'],
    });
  };

  // 全局 Alt+Space：原生低级键盘钩子 + 记事本前台真实模拟按键
  const hookActive = await main.evaluate(() => window.__TAURI_INTERNALS__.invoke('alt_space_hook_active'));
  assert(hookActive === true, '原生 Alt+Space 全局键盘钩子已启动');
  notepad = spawn('notepad.exe', [], { detached: false, stdio: 'ignore' });
  await sleep(1500);
  ps(`
    $w = New-Object -ComObject WScript.Shell
    $w.AppActivate([int]$env:NP_PID) | Out-Null
    Start-Sleep -Milliseconds 400
    Add-Type -TypeDefinition 'using System; using System.Runtime.InteropServices; public class Kbd { [DllImport("user32.dll")] public static extern void keybd_event(byte bVk, byte bScan, uint dwFlags, UIntPtr dwExtraInfo); }'
    [Kbd]::keybd_event(0xA4, 0x38, 0, [UIntPtr]::Zero)
    Start-Sleep -Milliseconds 80
    [Kbd]::keybd_event(0x20, 0x39, 0, [UIntPtr]::Zero)
    Start-Sleep -Milliseconds 110
    [Kbd]::keybd_event(0x20, 0x39, 2, [UIntPtr]::Zero)
    Start-Sleep -Milliseconds 60
    [Kbd]::keybd_event(0xA4, 0x38, 2, [UIntPtr]::Zero)
  `, { NP_PID: String(notepad.pid) });

  let quickPage = null;
  for (let i = 0; i < 30; i++) {
    await sleep(250);
    quickPage = browser.contexts().flatMap((c) => c.pages()).find((p) => p.url().includes('quick=1'));
    if (quickPage) break;
  }
  assert(Boolean(quickPage), '在记事本前台按 Alt+Space 跨应用唤起真实悬浮捕获窗', quickPage ? decodeURIComponent(quickPage.url()) : '');
  await quickPage.waitForLoadState('domcontentloaded');
  await quickPage.waitForSelector('input', { timeout: 8000 });

  // 关闭记事本；若焦点跳走使悬浮窗触发失焦自隐，则像用户再按一次一样恢复显示并置前
  const npPid = notepad.pid;
  if (notepad) { try { notepad.kill(); } catch {} notepad = null; }
  await sleep(500);
  let vis = ps(`
    Add-Type -TypeDefinition 'using System; using System.Runtime.InteropServices; public class V32 { [DllImport("user32.dll")] public static extern IntPtr FindWindowW(string c, string t); [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h); }'
    $h = [V32]::FindWindowW($null, $env:QWIN_TITLE)
    if ($h -ne [IntPtr]::Zero -and [V32]::IsWindowVisible($h)) { 'yes' } else { 'no' }
  `, { QWIN_TITLE: '快速捕获' }).trim();
  if (vis !== 'yes') {
    await main.evaluate(() => window.__TAURI_INTERNALS__.invoke('toggle_quick_capture'));
    await sleep(700);
  }
  ps(`
    Add-Type -TypeDefinition 'using System; using System.Runtime.InteropServices; public class F32 { [DllImport("user32.dll")] public static extern IntPtr FindWindowW(string c, string t); [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h); }'
    [F32]::SetForegroundWindow([F32]::FindWindowW($null, $env:QWIN_TITLE)) | Out-Null
  `, { QWIN_TITLE: '快速捕获' });

  const qInput = quickPage.locator('input').first();
  await qInput.fill('明天下午交周报 #工作');
  await sleep(250);
  await quickPage.screenshot({ path: `${outDir}/12-native-quick-capture.png`, timeout: 8000 });
  await qInput.press('Enter');
  await sleep(1400);
  const inboxAfterQuick = fs.readFileSync(inboxPath, 'utf8');
  const tomorrow = new Date(); tomorrow.setDate(tomorrow.getDate() + 1);
  const tStr = `${tomorrow.getFullYear()}-${String(tomorrow.getMonth() + 1).padStart(2, '0')}-${String(tomorrow.getDate()).padStart(2, '0')}`;
  assert(inboxAfterQuick.includes(`交周报 📅${tStr} #工作 ^t-`), 'Alt+Space 捕获“明天下午交周报 #工作”真实写入收件箱并带明日截止日期');
  const afterSaveVis = ps(`
    Add-Type -TypeDefinition 'using System; using System.Runtime.InteropServices; public class V32b { [DllImport("user32.dll")] public static extern IntPtr FindWindowW(string c, string t); [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h); }'
    $h = [V32b]::FindWindowW($null, $env:QWIN_TITLE)
    if ($h -ne [IntPtr]::Zero -and [V32b]::IsWindowVisible($h)) { 'yes' } else { 'no' }
  `, { QWIN_TITLE: '快速捕获' }).trim();
  assert(afterSaveVis === 'no', '悬浮捕获窗回车保存后自动收起', afterSaveVis);

  // 关闭主窗 -> 隐藏到托盘且进程继续运行（先关闭置顶小窗避免句柄歧义）
  for (const p of browser.contexts().flatMap((c) => c.pages())) {
    if (p.url().includes('pin=')) await main.evaluate((url) => window.__TAURI_INTERNALS__.invoke('plugin:core|webview|close_webview_window', { label: 'pin-all' }).catch(() => {}), p.url()).catch(() => {});
  }
  const mainTitle = await main.evaluate(() => document.title);
  const closeOut = ps(`
    Add-Type -TypeDefinition 'using System; using System.Runtime.InteropServices; public class C32 { [DllImport("user32.dll")] public static extern IntPtr FindWindowW(string c, string t); [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h); [DllImport("user32.dll")] public static extern bool PostMessageW(IntPtr h, uint m, IntPtr w, IntPtr l); }'
    $h = [C32]::FindWindowW($null, $env:MTITLE)
    [C32]::PostMessageW($h, 0x0010, [IntPtr]::Zero, [IntPtr]::Zero) | Out-Null
    Start-Sleep -Milliseconds 800
    $vis = [C32]::IsWindowVisible($h)
    $alive = [bool](Get-Process -Name cardmap -ErrorAction SilentlyContinue)
    Write-Output ('visible=' + $vis + ';alive=' + $alive)
  `, { MTITLE: mainTitle }).trim();
  assert(closeOut.includes('visible=False') && closeOut.includes('alive=True'), '点击关闭主窗仅隐藏到系统托盘，后台进程继续运行', closeOut);

  // 恢复用户默认工作区，避免下次打开落在测试目录（直接写配置，避免主窗隐藏后 IPC 状态差异）
  const cfgPath = `${process.env.APPDATA}/cn.cardmap.desktop/app-config.json`;
  fs.writeFileSync(cfgPath, JSON.stringify({ lastWorkspace: defaultSnap.root }), 'utf8');
} finally {
  fs.writeFileSync(`${outDir}/native-report.json`, JSON.stringify(report, null, 2), 'utf8');
  if (notepad) { try { notepad.kill(); } catch {} }
  await browser.close();
}
console.log(`NATIVE SUMMARY passed=${report.passed.length} failed=${report.failed.length} consoleErrors=${report.consoleErrors.length}`);
if (report.consoleErrors.length) console.log('CONSOLE ERRORS:', report.consoleErrors);
if (report.failed.length || report.consoleErrors.length) process.exit(1);
