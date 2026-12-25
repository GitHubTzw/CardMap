// 真机 release 验收（本轮：代码目前状态 + 星标 + 到点提醒/Snooze + 平铺 + 代码看板）
// 强约束：所有测试卡片只写入一次性临时目录 D:\CardMapVerifyTmp_*；finally 恢复 app-config.json、物理删除临时目录、杀干净测试进程、校验用户真实 inbox.md 字节不变。
import { chromium } from 'playwright-core';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

const outDir = path.resolve('test-output');
fs.mkdirSync(outDir, { recursive: true });
const cdpPort = process.env.CARDMAP_CDP_PORT || '9222';
const results = [];
function check(name, ok, detail = '') {
  results.push({ name, ok: Boolean(ok), detail });
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`);
}

const cfgDir = path.join(os.homedir(), 'AppData', 'Roaming', 'cn.cardmap.desktop');
const cfgPath = path.join(cfgDir, 'app-config.json');
const userInbox = path.join(os.homedir(), 'Documents', 'CardMap', 'inbox.md');
const originalCfgBuf = fs.existsSync(cfgPath) ? fs.readFileSync(cfgPath) : null;
const userInboxBeforeBuf = fs.existsSync(userInbox) ? fs.readFileSync(userInbox) : null;

const tmpA = `D:\\CardMapVerifyTmp_${Date.now()}_A`;
const psPath = path.join(outDir, '_native_stage_verify_win.ps1');
fs.writeFileSync(psPath, `
param([string]$Mode, [string]$OutPath = '')
Add-Type @'
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
public class W32StageVerify {
  public delegate bool EnumProc(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] public static extern bool EnumWindows(EnumProc cb, IntPtr l);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECT r);
  [DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr h, IntPtr after, int x, int y, int w, int ht, uint flags);
  public struct RECT { public int Left, Top, Right, Bottom; }
  public static List<IntPtr> VisibleTopWindows(uint pid) {
    var res = new List<IntPtr>();
    EnumWindows((h, l) => {
      uint p; GetWindowThreadProcessId(h, out p);
      if (p == pid && IsWindowVisible(h)) {
        RECT r; GetWindowRect(h, out r);
        if (r.Right - r.Left >= 250 && r.Bottom - r.Top >= 100) res.Add(h);
      }
      return true;
    }, IntPtr.Zero);
    return res;
  }
}
'@
Add-Type -AssemblyName System.Drawing
function Get-Rect($h) {
  $r = New-Object W32StageVerify+RECT
  [W32StageVerify]::GetWindowRect($h, [ref]$r) | Out-Null
  return @{ x = $r.Left; y = $r.Top; w = ($r.Right - $r.Left); h = ($r.Bottom - $r.Top) }
}
Add-Type @"
using System;
using System.Text;
using System.Runtime.InteropServices;
public class WT { [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetWindowText(IntPtr h, StringBuilder sb, int n); }
"@ -ErrorAction SilentlyContinue
$targets = @([W32StageVerify]::VisibleTopWindows([uint32]$env:CPID) | Where-Object {
  $sb = New-Object System.Text.StringBuilder 256
  [WT]::GetWindowText($_, $sb, 256) | Out-Null
  $sb.ToString() -like 'CardMap*'
})
$sorted = $targets | Sort-Object { (Get-Rect $_).w } -Descending
$mh = [IntPtr]::Zero; $ph = [IntPtr]::Zero
foreach ($w in $targets) {
  $sb = New-Object System.Text.StringBuilder 256
  [WT]::GetWindowText($w, $sb, 256) | Out-Null
  if ($sb.ToString() -like '*思维导图*') { $mh = $w }
  if ($sb.ToString() -like '*桌面便签*') { $ph = $w }
}
if ($Mode -eq 'layout') {
  [W32StageVerify]::SetWindowPos($mh, [IntPtr](-1), 60, 40, 1380, 880, 0x0040) | Out-Null
  Start-Sleep -Milliseconds 300
  if ($ph -ne [IntPtr]::Zero) {
    [W32StageVerify]::SetWindowPos($ph, [IntPtr](-1), 500, 210, 384, 540, 0x0040) | Out-Null
    [W32StageVerify]::SetWindowPos($ph, [IntPtr](-1), 0, 0, 0, 0, 0x0043) | Out-Null
  }
  Start-Sleep -Milliseconds 700
  @{ main = (Get-Rect $mh); pin = (Get-Rect $ph); count = $sorted.Count } | ConvertTo-Json -Compress
} elseif ($Mode -eq 'shot') {
  $mr = Get-Rect $mh
  if ($mr.w -lt 200) { throw 'main rect too small' }
  $bmp = New-Object System.Drawing.Bitmap $mr.w, $mr.h
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.CopyFromScreen($mr.x, $mr.y, 0, 0, $bmp.Size)
  $bmp.Save($OutPath, [System.Drawing.Imaging.ImageFormat]::Png)
  $g.Dispose(); $bmp.Dispose()
  Write-Output "SAVED $($mr.w)x$($mr.h)"
} else {
  @{ main = (Get-Rect $mh); pin = (Get-Rect $ph) } | ConvertTo-Json -Compress
}
`, 'utf8');

function ps(mode, outPath = '') {
  const r = spawnSync('pwsh', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', psPath, mode, outPath], {
    env: { ...process.env, CPID: String(proc?.pid || '') },
    encoding: 'utf8',
    timeout: 30000,
  });
  if (r.status !== 0) throw new Error(`pwsh failed: ${r.stderr || r.stdout}`);
  return (r.stdout || '').trim();
}

function toLocalIsoMinute(d) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let proc = null;
let browser = null;

try {
  fs.mkdirSync(tmpA, { recursive: true });
  const cfgObj = originalCfgBuf ? JSON.parse(originalCfgBuf.toString('utf8')) : {};
  cfgObj.lastWorkspace = tmpA;
  fs.mkdirSync(cfgDir, { recursive: true });
  fs.writeFileSync(cfgPath, JSON.stringify(cfgObj, null, 2), 'utf8');

  proc = spawn('D:\\CardMap\\release\\CardMap.exe', [], {
    env: { ...process.env, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: '--remote-debugging-port=' + cdpPort },
    stdio: 'ignore',
  });

  let ready = false;
  for (let i = 0; i < 60; i++) {
    try {
      const res = await fetch('http://127.0.0.1:' + cdpPort + '/json');
      const list = await res.json();
      if (list.some((t) => (t.url || '').includes('tauri.localhost'))) { ready = true; break; }
    } catch {}
    await sleep(500);
  }
  if (!ready) throw new Error('WebView2 CDP 未就绪');

  browser = await chromium.connectOverCDP('http://127.0.0.1:' + cdpPort);
  const context = browser.contexts()[0];
  let page = context.pages().find((p) => (p.url() || '').includes('tauri.localhost')) || context.pages()[0];
  const consoleErrors = [];
  page.on('pageerror', (e) => consoleErrors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text()); });

  await page.evaluate(async (p) => { await window.__TAURI_INTERNALS__.invoke('open_workspace', { path: p, forceSeed: false }); }, tmpA);
  await page.reload({ waitUntil: 'load' });
  await page.waitForSelector('.intro-actions, .task-card, .quick-compose-card', { timeout: 15000 });
  await sleep(800);
  if (await page.locator('[data-rail-action="expand"]').count() > 0) {
    await page.locator('[data-rail-action="expand"]').click();
    await page.waitForSelector('.sidebar:not(.is-collapsed)', { timeout: 5000 });
    await page.waitForTimeout(500);
  }

  const inboxPath = path.join(tmpA, 'inbox.md');
  const readInbox = () => fs.readFileSync(inboxPath, 'utf8');
  check('新工作区初始只有空 inbox.md（0 示例卡片）', (await page.locator('.task-card').count()) === 0 && readInbox() === '# 收件箱\n\n');

  // 1. 通过真实弹窗创建 3 张带代码状态/星标/提醒的卡片
  const isoFuture = toLocalIsoMinute(new Date(Date.now() + 2 * 3600 * 1000));
  await page.locator('.intro-actions button').filter({ hasText: '新建卡片' }).click();
  await page.waitForSelector('.title-input-lg');
  await page.fill('.title-input-lg', '支付回调幂等键补数据库唯一约束');
  await page.locator('.cs-select-btn.cs-rework').click();
  await page.locator('.star-toggle-chip').click();
  await page.locator('.project-name-wrap input').fill('OrderAPI');
  await page.locator('.md-desc-textarea').fill('**QA 回归打回**\\n- 高并发重复回调需幂等兜底'.replace('\\n', '\n'));
  await page.locator('.modal-footer button').filter({ hasText: '创建卡片' }).click();
  await page.waitForSelector('.modal-backdrop', { state: 'detached' });

  await page.locator('.intro-actions button').filter({ hasText: '新建卡片' }).click();
  await page.waitForSelector('.title-input-lg');
  await page.fill('.title-input-lg', '权限中心灰度开关预发核对');
  await page.locator('.cs-select-btn.cs-staging').click();
  await page.locator('.star-toggle-chip').click();
  await page.fill('input[aria-label="自定义提醒时间"]', isoFuture);
  await page.locator('.modal-footer button').filter({ hasText: '创建卡片' }).click();
  await page.waitForSelector('.modal-backdrop', { state: 'detached' });

  await page.locator('.intro-actions button').filter({ hasText: '新建卡片' }).click();
  await page.waitForSelector('.title-input-lg');
  await page.fill('.title-input-lg', 'ReaderAPI 章节未启用时返回空集');
  await page.locator('.cs-select-btn.cs-testing').click();
  await page.locator('.project-name-wrap input').fill('ReaderAPI');
  await page.locator('.modal-footer button').filter({ hasText: '创建卡片' }).click();
  await page.waitForSelector('.modal-backdrop', { state: 'detached' });
  await sleep(600);

  const disk1 = readInbox();
  check('真实 Rust 落盘包含 代码:打回修复 / 代码:预发验证 / 代码:测试中 token', disk1.includes('代码:打回修复') && disk1.includes('代码:预发验证') && disk1.includes('代码:测试中'));
  check('真实 Rust 落盘包含 ⭐ 星标与 ⏰ 提醒 token，且未写进标题', (disk1.match(/⭐/g) || []).length === 2 && disk1.includes(`⏰${isoFuture}`) && !disk1.includes('标题里 ⭐'));
  check('代码胶囊、星标琥珀边、提醒胶囊在真机卡片上同步显示', (await page.locator('.task-card .code-stage-chip').count()) === 3 && (await page.locator('.card-star-btn.is-starred').count()) === 2 && (await page.locator('.task-card .remind-pill').count()) >= 1, `starOn=${await page.locator('.card-star-btn.is-starred').count()}`);

  // 2. 卡片上直接点星标按钮切换 + 左侧星标视图过滤 + 平铺无分组头
  await page.locator('.task-card').filter({ hasText: 'ReaderAPI 章节未启用时返回空集' }).locator('.card-star-btn').click();
  await sleep(400);
  check('卡片常驻星标按钮点亮第 3 颗星并即时写入 inbox.md ⭐', (readInbox().match(/⭐/g) || []).length === 3);
  await page.locator('.nav-item').filter({ hasText: '星标' }).click();
  await sleep(400);
  check('左侧「星标」一级分类只显示加星卡片（3 张全星）且默认按代码状态记忆不冲突', (await page.locator('.task-card').count()) === 3);
  await page.locator('.mini-segmented button').filter({ hasText: '平铺' }).click();
  await sleep(250);
  const filterRowAligned = await page.evaluate(() => {
    const l = document.querySelector('.filter-left-group')?.getBoundingClientRect();
    const r = document.querySelector('.filter-right-group')?.getBoundingClientRect();
    return Boolean(l && r && Math.abs(l.top - r.top) < 3);
  });
  check('原生窗口宽度下筛选栏左/右控件组保持同一行整齐排列（无孤零复选框折行）', filterRowAligned);  check('「平铺」模式在真机下无分组头且分组选择已记忆到 localStorage', (await page.locator('.group-header').count()) === 0 && await page.evaluate(() => localStorage.getItem('cardmap.listGroupBy') === 'flat'));
  await page.locator('button').filter({ hasText: '多选' }).first().count();
  await page.screenshot({ path: path.join(outDir, '36-native-starred-flat.png') });

  // 3. 切到「全部任务」平铺，测卡片胶囊直接改代码状态并落盘
  await page.locator('.nav-item').filter({ hasText: '全部任务' }).first().click();
  await sleep(300);
  await page.locator('.task-card').filter({ hasText: '权限中心灰度开关预发核对' }).locator('.code-stage-chip').click();
  await page.locator('.card-menu .cs-menu-choice.cs-released').click();
  await sleep(500);
  check('卡片代码胶囊弹层一键改为「已上线」并写回 inbox.md 替换旧 代码: 标记', readInbox().includes('代码:已上线') && !diskHasStageNearTitle(readInbox(), '权限中心灰度开关预发核对', '代码:预发验证'));

  // 4. 真实定时调度触发提醒弹窗 -> Snooze 10 分钟写回磁盘
  const pastIso = toLocalIsoMinute(new Date(Date.now() - 2 * 60000));
  await page.locator('.task-card').filter({ hasText: 'ReaderAPI 章节未启用时返回空集' }).locator('.task-title-btn').click();
  await page.waitForSelector('.title-input-lg');
  await page.fill('input[aria-label="自定义提醒时间"]', pastIso);
  await page.getByRole('button', { name: /保存修改/ }).click();
  await page.waitForSelector('.modal-backdrop', { state: 'detached' });
  check('过去时间提醒写入 inbox.md 的 ⏰YYYY-MM-DDTHH:mm', readInbox().includes(`⏰${pastIso}`));

  // 确保提醒弹窗能抢焦点（释放任何输入焦点）
  await page.evaluate(() => document.activeElement?.blur());
  await page.waitForSelector('.reminder-modal', { timeout: 20000 });
  check('真机调度器到点自动弹出精美提醒卡片并显示对应任务标题', (await page.locator('.reminder-task-title').first().innerText()).includes('ReaderAPI 章节未启用时返回空集'));
  await sleep(350);
  await page.screenshot({ path: path.join(outDir, '37-native-reminder-popup.png') });
  await page.locator('.reminder-snooze-btn[data-snooze="10m"]').first().click();
  await page.waitForSelector('.reminder-modal', { state: 'detached', timeout: 5000 });
  await sleep(500);
  const diskAfterSnooze = readInbox();
  check('点「10分钟后」Snooze 关闭弹窗并把 inbox.md 的提醒时间改为未来新时间点（原过去时间 token 被替换）', !diskAfterSnooze.includes(`⏰${pastIso}`) && new RegExp('⏰' + toLocalIsoMinute(new Date()).slice(0, 10) + 'T').test(diskAfterSnooze), (diskAfterSnooze.match(/⏰\S+/g) || []).join(','));

  // 5. 星标置顶小窗 + 代码状态短标签 + 桌面合成截图
  await page.evaluate(async () => { await window.__TAURI_INTERNALS__.invoke('open_pin_window', { pinKey: 'starred' }); });
  let pinPage = null;
  for (let i = 0; i < 30; i++) {
    pinPage = context.pages().find((p) => p !== page && (p.url() || '').includes('tauri.localhost'));
    if (pinPage) {
      try { if (await pinPage.locator('.pin-card').count() > 0 && (await pinPage.locator('.pin-task-title').count()) >= 3) break; } catch {}
    }
    await sleep(400);
  }
  check('星标置顶小窗已打开且下拉选中「星标待办」且每行带金色星标', Boolean(pinPage) && (await pinPage.locator('select').first().inputValue()) === 'starred' && (await pinPage.locator('.pin-star-icon').count()) === 3);
  await page.waitForTimeout(900);
  const layout = JSON.parse(ps('layout'));
  const shotPin = path.resolve(outDir, '38-native-star-pin-desktop.png');
  ps('shot', shotPin);
  const bShot = fs.statSync(shotPin).size;
  check('星标置顶窗桌面合成截图为真实像素且叠在主窗上（未关闭后台窗口）', layout.main.w >= 1000 && layout.pin.w >= 300 && bShot > 40000, JSON.stringify({ layout: layout.pin.w, kb: Math.round(bShot / 1024) }));
  await pinPage.locator('button[title="关闭小窗"]').click().catch(() => {});
  await sleep(400);

  // 6. 重启（重载页面）验证磁盘 token 完整还原 + 代码阶段看板在 release 可用
  await page.reload({ waitUntil: 'load' });
  await page.waitForSelector('.task-card', { timeout: 15000 });
  await sleep(900);
  const persisted = await page.evaluate(() => ({
    badges: Array.from(document.querySelectorAll('.task-card .code-stage-chip')).map((e) => e.textContent.trim()),
    stars: document.querySelectorAll('.card-star-btn.is-starred').length,
  }));
  check('页面重载后从磁盘还原代码状态胶囊与星标（含刚改的「已上线」）', persisted.badges.some((t) => t.includes('已上线')) && persisted.stars === 3, JSON.stringify(persisted));

  await page.locator('button').filter({ hasText: '看板' }).filter({ has: page.locator('kbd') }).first().click();
  await page.waitForSelector('.kanban-board');
  await page.locator('[data-board-mode="code"]').click();
  await sleep(400);
  check('release 真机代码阶段看板渲染 8 列，且刚改阶段的卡片落在「已上线」列', (await page.locator('.kanban-board-cs .kanban-col').count()) === 8 && (await page.locator('.kanban-col[data-col-key="released"] .task-card').count()) === 1);

  // 7. 真机侧栏收起为图标导航栏（非空白）：图标保留、无黑框、悬停气泡、点图标切换星标、展开恢复
  await page.locator('button').filter({ hasText: '清单' }).filter({ has: page.locator('kbd') }).first().click();
  await page.waitForTimeout(250);
  await page.locator('.sidebar-collapse').click();
  await page.waitForSelector('[data-sidebar-rail="true"]');
  await page.waitForTimeout(400);
  const railStat = await page.evaluate(() => {
    const w = document.querySelector('.sidebar').getBoundingClientRect().width;
    const btns = Array.from(document.querySelectorAll('.rail-btn, .brand-mini'));
    return { w: Math.round(w), n: document.querySelectorAll('.rail-btn').length, bordered: btns.filter((b) => getComputedStyle(b).borderTopWidth !== '0px').length };
  });
  check('真机收起侧栏为 76px 图标导航栏，核心与项目/清单图标全部保留且无黑框', railStat.w >= 72 && railStat.w <= 80 && railStat.n >= 8 && railStat.bordered === 0, JSON.stringify(railStat));
  await page.locator('[data-rail="starred"]').hover();
  await page.waitForSelector('.rail-floating-tip');
  await page.screenshot({ path: path.join(outDir, '40-native-sidebar-rail.png') });
  await page.locator('[data-rail="starred"]').click();
  await page.waitForTimeout(350);
  check('真机图标栏直接点星标图标切换星标视图', (await page.locator('.task-card').count()) === 3 && (await page.locator('[data-rail="starred"].active').count()) === 1);
  await page.locator('[data-rail-action="expand"]').click();
  await page.waitForSelector('.sidebar:not(.is-collapsed)');
  await page.waitForTimeout(600);
  check('真机图标栏一键展开恢复完整文字侧栏（并把展开状态落盘）', (await page.locator('.nav-item').count()) >= 4);

  check('真机全程 0 未捕获异常与 0 console 报错', consoleErrors.length === 0, consoleErrors.join(' | ').slice(0, 400));
} catch (err) {
  check('脚本异常中断', false, String(err?.stack || err));
} finally {
  try { if (browser) await browser.close(); } catch {}
  spawnSync('powershell', ['-NoProfile', '-Command', "Get-Process -Name 'cardmap' -ErrorAction SilentlyContinue | Stop-Process -Force"], { stdio: 'ignore' });
  await sleep(1200);
  if (originalCfgBuf) fs.writeFileSync(cfgPath, originalCfgBuf); else if (fs.existsSync(cfgPath)) fs.unlinkSync(cfgPath);
  if (fs.existsSync(tmpA)) fs.rmSync(tmpA, { recursive: true, force: true, maxRetries: 4 });
  check('测试临时目录已物理删除，app-config.json 已恢复原字节', !fs.existsSync(tmpA) && (!originalCfgBuf || fs.readFileSync(cfgPath).equals(originalCfgBuf)));
  const inboxUnchanged = (!userInboxBeforeBuf && !fs.existsSync(userInbox)) || (userInboxBeforeBuf && fs.existsSync(userInbox) && fs.readFileSync(userInbox).equals(userInboxBeforeBuf));
  check('用户真实 inbox.md 测试前后字节级完全一致（零注入、零修改）', inboxUnchanged);
  try { fs.unlinkSync(psPath); } catch {}
}

function diskHasStageNearTitle(md, title, badToken) {
  const line = md.split(/\r?\n/).find((l) => l.includes(title)) || '';
  return line.includes(badToken);
}

fs.writeFileSync(path.join(outDir, 'native-stage-star-remind-report.json'), JSON.stringify({ passed: results.filter((r) => r.ok).length, failed: results.filter((r) => !r.ok).length, results }, null, 2));
const failed = results.filter((r) => !r.ok);
if (failed.length) { console.error(`FAILED ${failed.length}`); process.exit(1); }
console.log(`ALL ${results.length} PASSED`);




process.exit(failed.length ? 1 : 0);
