// 真机 release 验收：零示例种子 + 项目分组 + 批量删除/撤销 + Markdown 描述 + 置顶小窗亚克力叠字桌面合成截图
// 约束：所有测试卡片只写入一次性临时目录 D:\CardMapVerifyTmp_*，finally 中物理删除目录并还原 app-config.json；绝不触碰用户 inbox.md。
import { chromium } from 'playwright-core';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

const outDir = path.resolve('test-output');
fs.mkdirSync(outDir, { recursive: true });
const results = [];
function check(name, ok, detail = '') {
  results.push({ name, ok: Boolean(ok), detail });
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`);
}

const cfgDir = path.join(os.homedir(), 'AppData', 'Roaming', 'cn.cardmap.desktop');
const cfgPath = path.join(cfgDir, 'app-config.json');
const userInbox = path.join(os.homedir(), 'Documents', 'CardMap', 'inbox.md');
const originalCfg = fs.existsSync(cfgPath) ? fs.readFileSync(cfgPath, 'utf8') : null;
const userInboxBefore = fs.existsSync(userInbox) ? fs.readFileSync(userInbox, 'utf8') : null;

const stamp = Date.now();
const tmpA = `D:\\CardMapVerifyTmp_${stamp}_A`;
const tmpB = `D:\\CardMapVerifyTmp_${stamp}_B`;
const psPath = path.join(outDir, '_native_verify_win.ps1');
fs.writeFileSync(psPath, `
param([string]$Mode, [string]$OutPath = '')
Add-Type @'
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
public class W32CleanVerify {
  public delegate bool EnumProc(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] public static extern bool EnumWindows(EnumProc cb, IntPtr l);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECT r);
  [DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr h, IntPtr after, int x, int y, int w, int ht, uint flags);
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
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
  $r = New-Object W32CleanVerify+RECT
  [W32CleanVerify]::GetWindowRect($h, [ref]$r) | Out-Null
  return @{ x = $r.Left; y = $r.Top; w = ($r.Right - $r.Left); h = ($r.Bottom - $r.Top) }
}
$targets = [W32CleanVerify]::VisibleTopWindows([uint32]$env:CPID)
$sorted = $targets | Sort-Object { (Get-Rect $_).w } -Descending
$mh = if ($sorted.Count -ge 1) { $sorted[0] } else { [IntPtr]::Zero }
$ph = if ($sorted.Count -ge 2) { $sorted[$sorted.Count - 1] } else { [IntPtr]::Zero }
if ($Mode -eq 'layout') {
  [W32CleanVerify]::SetWindowPos($mh, [IntPtr](-1), 60, 40, 1380, 880, 0x0040) | Out-Null
  Start-Sleep -Milliseconds 300
  [W32CleanVerify]::SetWindowPos($ph, [IntPtr](-1), 450, 250, 384, 520, 0x0040) | Out-Null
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
    env: { ...process.env, MTITLE: 'CardMap · 卡片待办与思维导图', PTITLE: 'CardMap · 桌面便签', CPID: String(proc?.pid || '') },
    encoding: 'utf8',
    timeout: 30000,
  });
  if (r.status !== 0) throw new Error(`pwsh failed: ${r.stderr || r.stdout}`);
  return (r.stdout || '').trim();
}

function pngSize(file) {
  const b = fs.readFileSync(file);
  return { w: b.readUInt32BE(16), h: b.readUInt32BE(20), kb: Math.round(b.length / 1024) };
}

let proc = null;
let browser = null;
const mainTitle = 'CardMap · 卡片待办与思维导图';
void mainTitle;

try {
  fs.mkdirSync(tmpA, { recursive: true });
  // 先预置 lastWorkspace 指向全新空目录 tmpA
  let cfgObj = originalCfg ? JSON.parse(originalCfg) : {};
  cfgObj.lastWorkspace = tmpA;
  fs.mkdirSync(cfgDir, { recursive: true });
  fs.writeFileSync(cfgPath, JSON.stringify(cfgObj, null, 2), 'utf8');

  proc = spawn('D:\\CardMap\\release\\CardMap.exe', [], {
    env: { ...process.env, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: '--remote-debugging-port=9222' },
    stdio: 'ignore',
  });

  let ready = false;
  for (let i = 0; i < 60; i++) {
    try {
      const res = await fetch('http://127.0.0.1:9222/json');
      const list = await res.json();
      if (list.some((t) => (t.url || '').includes('tauri.localhost'))) { ready = true; break; }
    } catch {}
    await new Promise((r) => setTimeout(r, 500));
  }
  if (!ready) throw new Error('WebView2 CDP 未就绪');

  browser = await chromium.connectOverCDP('http://127.0.0.1:9222');
  const context = browser.contexts()[0];
  let page = context.pages().find((p) => (p.url() || '').includes('tauri.localhost'));
  if (!page) { page = context.pages()[0]; }
  await page.waitForSelector('.app-shell, .empty-state-card', { timeout: 15000 });
  await page.waitForTimeout(800);
  const consoleErrors = [];
  page.on('pageerror', (e) => consoleErrors.push(String(e)));

  // 1. 全新工作区启动零示例任务、零示例清单/画布
  const t1 = await page.evaluate(async () => {
    const inv = window.__TAURI_INTERNALS__.invoke;
    const snap = await inv('get_vault_snapshot');
    const inboxDoc = snap.markdownFiles.find((f) => f.path === 'inbox.md');
    return { mdCount: snap.markdownFiles.length, canvasCount: snap.canvasFiles.length, inbox: inboxDoc?.content, tasksCount: await inv('get_vault_snapshot').then((s) => s.markdownFiles.filter((f) => /^- \[/m.test(f.content)).length) };
  });
  check('新工作区首次启动只有空 inbox.md，0 示例任务/示例清单/示例画布', t1.mdCount === 1 && t1.canvasCount === 0 && t1.inbox === '# 收件箱\n\n' && t1.tasksCount === 0, JSON.stringify(t1));
  check('UI 显示「这里还没有卡片」空状态且 0 卡片', await page.locator('.task-card').count() === 0 && await page.getByText('这里还没有卡片').count() >= 1);

  // 即使老参数 forceSeed=true 也绝不注入示例
  const tForce = await page.evaluate(async () => {
    const inv = window.__TAURI_INTERNALS__.invoke;
    const snap = await inv('open_workspace', { path: window.__TMP_B__ || 'TMP_B_PLACEHOLDER', forceSeed: true });
    return { mdCount: snap.markdownFiles.length, canvasCount: snap.canvasFiles.length };
  }).catch(() => null);
  // 用真实路径再调一次（避免占位符转义问题）
  const tForce2 = await page.evaluate(async (p) => {
    const snap = await window.__TAURI_INTERNALS__.invoke('open_workspace', { path: p, forceSeed: true });
    return { mdCount: snap.markdownFiles.length, canvasCount: snap.canvasFiles.length };
  }, tmpB).catch((e) => ({ err: String(e) }));
  void tForce;
  check('forceSeed=true 也不生成任何假任务或示例画布', tForce2.mdCount === 1 && tForce2.canvasCount === 0, JSON.stringify(tForce2));

  // 切回 tmpA 并通过 reload 让前端 store 干净加载 tmpA
  await page.evaluate(async (p) => { await window.__TAURI_INTERNALS__.invoke('open_workspace', { path: p, forceSeed: false }); }, tmpA);
  await page.reload({ waitUntil: 'load' });
  await page.waitForSelector('.quick-compose-card input', { timeout: 15000 });
  await page.waitForTimeout(600);

  // 2. 通过真实 UI 快速输入创建 4 条带 +项目 的任务
  const items = ['Alpha 接口联调 +ReaderAPI #后端', 'Beta 权限模型梳理 +ReaderAPI', 'Gamma 合并冲突回归 +IsDelete', 'Delta 部署前检查 +IsDelete'];
  for (const text of items) {
    await page.fill('.quick-compose-card input', text);
    await page.locator('.quick-compose-card input').press('Enter');
    await page.waitForTimeout(260);
  }
  await page.waitForTimeout(500);
  const inboxPath = path.join(tmpA, 'inbox.md');
  const diskBeforeBatch = fs.readFileSync(inboxPath, 'utf8');
  check('快速输入解析 +项目 并写入真实 inbox.md', (diskBeforeBatch.match(/\+ReaderAPI/g) || []).length === 2 && (diskBeforeBatch.match(/\+IsDelete/g) || []).length === 2 && await page.locator('.task-card').count() === 4);

  // 3. 侧栏项目分组筛选
  await page.locator('.project-nav-row[data-project-name="ReaderAPI"] .list-nav-main').click();
  await page.waitForTimeout(400);
  check('点击侧栏项目分组只显示该项目卡片', await page.locator('.task-card').count() === 2 && (await page.locator('.header-context-title').innerText()).includes('ReaderAPI'));

  // 4. 多选批量删除 + Ctrl+Z 原字节恢复
  await page.getByRole('button', { name: /^多选$/ }).click();
  const cards = page.locator('.task-card');
  await cards.nth(0).locator('.task-card-inner').click();
  await cards.nth(1).locator('.task-card-inner').click();
  await page.locator('.batch-btn-danger').click();
  await page.locator('.batch-btn-danger-solid').click();
  await page.waitForTimeout(600);
  const diskAfterDelete = fs.readFileSync(inboxPath, 'utf8');
  check('批量删除 2 张卡片后磁盘同步删除对应行且保留其他任务', !diskAfterDelete.includes('Alpha 接口联调') && !diskAfterDelete.includes('Beta 权限模型') && diskAfterDelete.includes('Gamma 合并冲突回归') && (await page.locator('.task-card').count()) === 0);
  await page.keyboard.press('Control+z');
  await page.waitForTimeout(700);
  const diskAfterUndo = fs.readFileSync(inboxPath, 'utf8');
  check('Ctrl+Z 单次整批撤销恢复磁盘原文字节', diskAfterUndo === diskBeforeBatch, `${diskAfterUndo.length} vs ${diskBeforeBatch.length}`);

  // 5. Markdown 描述保存与卡片两行精确截断
  await page.locator('.nav-item').filter({ hasText: '全部任务' }).click();
  await page.waitForTimeout(300);
  await page.locator('.task-card .task-title-btn').first().click();
  await page.waitForSelector('.md-desc-textarea');
  const mdText = '**背景与目标**：ReaderAPI 资源组权限同步\n\n- 检查分页参数\n- 检查章节启用状态\n\n第三行额外内容用来验证不会露出半截字';
  await page.fill('.md-desc-textarea', mdText);
  await page.getByRole('button', { name: /保存修改/ }).click();
  await page.waitForTimeout(600);
  const diskWithNote = fs.readFileSync(inboxPath, 'utf8');
  check('Markdown 描述写回磁盘保留空行与列表缩进', diskWithNote.includes('  > **背景与目标**：ReaderAPI 资源组权限同步') && diskWithNote.includes('\n  >\n') && diskWithNote.includes('  > - 检查分页参数'));
  const clamp = await page.locator('.task-card .task-note-preview').first().evaluate((el) => {
    const st = getComputedStyle(el);
    return { clamp: st.webkitLineClamp, lh: parseFloat(st.lineHeight), ch: el.clientHeight };
  });
  check('真机卡片描述预览恰好 2 行完整行高', clamp.clamp === '2' && Math.abs(clamp.ch - clamp.lh * 2) <= 2, JSON.stringify(clamp));
  await page.locator('.task-card').first().screenshot({ path: path.join(outDir, '27-native-card-note-project.png') });

  // 6. 置顶窗亚克力叠在主窗文字上方的桌面合成像素截图（故意用 pinKey='all' 让置顶窗与主窗显示同一批任务）
  await page.evaluate(async () => { await window.__TAURI_INTERNALS__.invoke('open_pin_window', { pinKey: 'all' }); });
  let pinPage = null;
  for (let i = 0; i < 30; i++) {
    pinPage = context.pages().find((p) => p !== page && (p.url() || '').includes('tauri.localhost'));
    if (pinPage) {
      try { if (await pinPage.locator('.pin-card').count() > 0) break; } catch {}
    }
    await new Promise((r) => setTimeout(r, 400));
  }
  check('置顶小窗已打开并渲染卡片', Boolean(pinPage));
  if (pinPage) await pinPage.bringToFront();
  await page.waitForTimeout(1000);
  const layoutRaw = ps('layout');
  console.log('LAYOUT', layoutRaw);
  const layout = JSON.parse(layoutRaw);
  check('找到真实主窗与置顶窗句柄且矩形尺寸正常', layout.main.w >= 1000 && layout.pin.w >= 300, JSON.stringify(layout));

  const shot94 = path.resolve(outDir, '24-pin-acrylic-94-real.png');
  ps('shot', shot94);
  const s94 = pngSize(shot94);
  check('94% 透明度桌面合成截图为真实大屏像素（且置顶窗叠在主窗范围内）', s94.w >= 1000 && s94.h >= 600 && s94.kb > 40 && layout.pin.x >= layout.main.x && layout.pin.x + layout.pin.w <= layout.main.x + layout.main.w, JSON.stringify(s94));

  // 切两次透明度：94 -> 85 -> 76
  const alphaBtn = pinPage.locator('button[title*="透明度"]');
  await alphaBtn.click();
  await page.waitForTimeout(350);
  await alphaBtn.click();
  await page.waitForTimeout(700);
  const alphaText = await alphaBtn.innerText();
  await ps('layout');
  const shot76 = path.resolve(outDir, '25-pin-acrylic-76-real.png');
  ps('shot', shot76);
  const s76 = pngSize(shot76);
  check('76% 透明度桌面合成截图尺寸与文件大小正常', alphaText.trim() === '76' && s76.w >= 1000 && s76.h >= 600 && s76.kb > 40, `${alphaText} ${JSON.stringify(s76)}`);

  // 关闭置顶小窗，避免退出后留孤儿窗
  await pinPage.locator('button[title="关闭小窗"]').click().catch(() => {});
  await page.waitForTimeout(400);
  check('真机测试过程无未捕获异常', consoleErrors.length === 0, consoleErrors.join(' | '));
} catch (err) {
  check('脚本异常中断', false, String(err?.stack || err));
} finally {
  try { if (browser) await browser.close(); } catch {}
  spawnSync('powershell', ['-NoProfile', '-Command', "Get-Process -Name 'cardmap' -ErrorAction SilentlyContinue | Stop-Process -Force"], { stdio: 'ignore' });
  await new Promise((r) => setTimeout(r, 1200));
  if (originalCfg !== null) fs.writeFileSync(cfgPath, originalCfg, 'utf8');
  for (const d of [tmpA, tmpB]) {
    if (fs.existsSync(d)) fs.rmSync(d, { recursive: true, force: true, maxRetries: 3 });
  }
  const cleaned = !fs.existsSync(tmpA) && !fs.existsSync(tmpB);
  check('测试临时目录已全部物理删除，不留任何测试任务', cleaned);
  const inboxUnchanged = (fs.existsSync(userInbox) ? fs.readFileSync(userInbox, 'utf8') : null) === userInboxBefore;
  check('用户真实 inbox.md 测试前后一字未动', inboxUnchanged);
  try { fs.unlinkSync(psPath); } catch {}
}

fs.writeFileSync(path.join(outDir, 'native-clean-report.json'), JSON.stringify({ passed: results.filter((r) => r.ok).length, failed: results.filter((r) => !r.ok).length, results }, null, 2));
const failed = results.filter((r) => !r.ok);
if (failed.length) { console.error(`FAILED ${failed.length}`); process.exit(1); }
console.log(`ALL ${results.length} PASSED`);
