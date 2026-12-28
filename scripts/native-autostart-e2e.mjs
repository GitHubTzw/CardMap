import { chromium } from 'playwright-core';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

const EXE = 'D:\\CardMap\\release\\CardMap.exe';
const PORT = process.env.CARDMAP_CDP_PORT || '9331';
const outDir = 'D:\\CardMap\\test-output';
const RUN_KEY = 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Run';
const VALUE_NAME = 'CardMap';

const cfgPath = path.join(os.homedir(), 'AppData', 'Roaming', 'cn.cardmap.desktop', 'app-config.json');
const origCfg = fs.readFileSync(cfgPath);
const realInbox = path.join(os.homedir(), 'Documents', 'CardMap', 'inbox.md');
const origRealInbox = fs.existsSync(realInbox) ? fs.readFileSync(realInbox) : null;
const origRegVal = (() => {
  try { return fs.readFileSync('NUL') && null; } catch { return null; }
})();
const getReg = () => {
  try {
    const out = spawnSync('powershell', ['-NoProfile', '-Command', `(Get-ItemProperty -Path '${RUN_KEY}' -Name '${VALUE_NAME}' -ErrorAction SilentlyContinue).'${VALUE_NAME}'`], { encoding: 'utf8' }).stdout.trim();
    return out || null;
  } catch { return null; }
};
const initialReg = getReg();
const tmp = `D:\\CardMapAutostartTest_${Date.now()}`;
fs.mkdirSync(tmp, { recursive: true });
fs.writeFileSync(path.join(tmp, 'inbox.md'), '# 收件箱\n', 'utf8');

const results = [];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function check(name, ok, detail = '') {
  results.push({ name, ok: Boolean(ok), detail: String(detail || '') });
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`);
}

// Win32 检查主窗口真实可见性（避免隐藏窗口仍有句柄造成误判）
const visPs = path.join(outDir, '_autostart_vis.ps1');
fs.writeFileSync(visPs, [
  'Add-Type @"',
  'using System;',
  'using System.Text;',
  'using System.Runtime.InteropServices;',
  'public class WV {',
  '  [DllImport("user32.dll")] public static extern bool EnumWindows(EnumProc cb, IntPtr l);',
  '  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);',
  '  [DllImport("user32.dll")] public static extern int GetWindowText(IntPtr h, StringBuilder s, int n);',
  '  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);',
  '  public delegate bool EnumProc(IntPtr h, IntPtr l);',
  '}',
  '"@',
  '$targetPids = (Get-Process -Name "cardmap" -ErrorAction SilentlyContinue).Id',
  '$script:vis = "FALSE"',
  '$cb = [WV+EnumProc]{ param($h, $l) $procId = [uint32]0; [WV]::GetWindowThreadProcessId($h, [ref]$procId) | Out-Null; if ($targetPids -contains [int]$procId) { $sb = New-Object System.Text.StringBuilder 256; [WV]::GetWindowText($h, $sb, 256) | Out-Null; if ($sb.ToString().StartsWith("CardMap")) { if ([WV]::IsWindowVisible($h)) { $script:vis = "TRUE" } } } ; return $true }',
  '[WV]::EnumWindows($cb, [IntPtr]::Zero) | Out-Null',
  'Write-Output $script:vis',
].join('\r\n'), 'ascii');
const mainWindowVisible = () => spawnSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', visPs], { encoding: 'utf8' }).stdout.trim().split(/\r?\n/)[0] === 'TRUE';

const killApp = () => { spawnSync('powershell', ['-NoProfile', '-Command', "Get-Process -Name 'cardmap' -ErrorAction SilentlyContinue | Stop-Process -Force"], { stdio: 'ignore' }); };

const launchApp = async (args = []) => {
  const proc = spawn(EXE, args, { env: { ...process.env, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${PORT}` }, stdio: 'ignore' });
  for (let i = 0; i < 60; i++) {
    try { const l = await (await fetch(`http://127.0.0.1:${PORT}/json`)).json(); if (l.some((x) => x.url.includes('tauri.localhost'))) break; } catch {}
    await sleep(500);
  }
  await sleep(1200);
  const browser = await chromium.connectOverCDP(`http://127.0.0.1:${PORT}`);
  const ctx = browser.contexts()[0];
  const main = ctx.pages().find((x) => x.url().includes('tauri.localhost') && !x.url().includes('pin=') && !x.url().includes('quick=')) || ctx.pages()[0];
  return { proc, browser, main };
};

let browser = null;
try {
  killApp();
  await sleep(600);
  fs.writeFileSync(cfgPath, JSON.stringify({ lastWorkspace: tmp }), 'utf8');

  // 1. 正常启动：主窗可见；在设置里操作自启开关
  ({ browser } = await launchApp([]));
  const ctx = browser.contexts()[0];
  const main = ctx.pages().find((x) => x.url().includes('tauri.localhost') && !x.url().includes('pin=') && !x.url().includes('quick=')) || ctx.pages()[0];
  await main.waitForSelector('.task-card, .quick-compose-card', { timeout: 15000 });
  check('A1 正常双击启动时主窗口可见', mainWindowVisible());

  await main.getByRole('button', { name: '设置', exact: true }).first().click();
  await main.waitForSelector('.settings-modal');
  await sleep(400);
  const row = main.locator('[data-testid="autostart-row"]');
  const sw = row.locator('.switch-control');
  await sleep(400);
  check('A2 设置-常规中出现「开机自动启动」开关', await row.innerText().then((t) => t.includes('开机自动启动')));

  // 关闭再打开一次，验证双向写入注册表
  await sw.click();
  await sleep(600);
  const firstChecked = await sw.getAttribute('aria-checked');
  // 确保测试起点统一为 true 后再关一次、再开一次
  if (firstChecked !== 'true') { await sw.click(); await sleep(500); }
  await sw.click(); // off
  await sleep(600);
  const offReg = getReg();
  const offChecked = await sw.getAttribute('aria-checked');
  check('A3 开关关闭时删除注册表自启项且界面同步', offReg === null && offChecked === 'false', `offReg=${offReg} checked=${offChecked}`);

  await sw.click(); // on
  await sleep(700);
  const onReg = getReg();
  const onChecked = await sw.getAttribute('aria-checked');
  const expectedVal = `"${EXE}" --autostart`;
  check('A4 开关开启时写入注册表且路径与 --autostart 参数正确', onChecked === 'true' && onReg === expectedVal, `onReg=${onReg}`);

  await main.screenshot({ path: path.join(outDir, '59-settings-autostart-on.png') });
  await browser.close(); browser = null;
  killApp(); await sleep(1000);

  // 2. 模拟开机自启（带 --autostart 参数）：主窗静默隐藏，进程在托盘继续运行
  const boot = await launchApp(['--autostart']);
  browser = boot.browser;
  await sleep(1000);
  check('A5 带 --autostart 启动（模拟开机自启）主窗口不弹出、保持隐藏', !mainWindowVisible());
  const bootProcs = spawnSync('powershell', ['-NoProfile', '-Command', "(Get-Process -Name 'cardmap' -ErrorAction SilentlyContinue).Count"], { encoding: 'utf8' }).stdout.trim();
  check('A6 静默自启后进程仍驻留托盘（提醒/快捷键可用）', Number(bootProcs.split(/\r?\n/)[0]) >= 1);

  // 3. 从托盘点显示主窗口后恢复正常可见
  await boot.main.evaluate(async () => { await window.__TAURI_INTERNALS__.invoke('open_main_window'); });
  await sleep(800);
  check('A7 静默自启后从托盘打开主窗口恢复正常显示', mainWindowVisible());
} catch (err) {
  check('FATAL 脚本异常', false, String(err && err.stack || err));
} finally {
  try { if (browser) await browser.close(); } catch {}
  killApp();
  await sleep(1000);
  fs.writeFileSync(cfgPath, origCfg);
  if (fs.existsSync(tmp)) fs.rmSync(tmp, { recursive: true, force: true });
  try { fs.unlinkSync(visPs); } catch {}
  const sameCfg = Buffer.compare(fs.readFileSync(cfgPath), origCfg) === 0;
  const sameReal = !origRealInbox || Buffer.compare(fs.readFileSync(realInbox), origRealInbox) === 0;
  const clean = sameCfg && sameReal && !fs.existsSync(tmp);
  console.log(`${clean ? 'PASS' : 'FAIL'} 清理核验：配置与真实 inbox.md 字节级未变、临时目录已删除`);
  if (!clean) results.push({ name: 'cleanup', ok: false });

  // 按用户要求正式启用开机自启，并让 CardMap 以托盘模式在后台运行
  spawnSync('powershell', ['-NoProfile', '-Command', `Set-ItemProperty -Path '${RUN_KEY}' -Name '${VALUE_NAME}' -Value '"${EXE}" --autostart' -Type String`], { stdio: 'ignore' });
  const finalReg = getReg();
  console.log(`${finalReg === `"${EXE}" --autostart` ? 'PASS' : 'FAIL'} 已正式写入开机自启注册表项 — ${finalReg}`);
  spawn(EXE, ['--autostart'], { detached: true, stdio: 'ignore' }).unref();
  await sleep(3000);
  console.log(`INFO 后台托盘运行中=${!mainWindowVisible()}`);
}
console.log(`SUMMARY ${results.filter((r) => r.ok).length}/${results.length}`);
process.exit(results.every((r) => r.ok) ? 0 : 1);
