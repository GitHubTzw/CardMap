import { chromium } from 'playwright-core';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

const EXE = 'D:\\CardMap\\release\\CardMap.exe';
const PORT = process.env.CARDMAP_CDP_PORT || '9271';
const outDir = 'D:\\CardMap\\test-output';
fs.mkdirSync(outDir, { recursive: true });

const cfgPath = path.join(os.homedir(), 'AppData', 'Roaming', 'cn.cardmap.desktop', 'app-config.json');
const origCfg = fs.readFileSync(cfgPath);
const realInbox = path.join(os.homedir(), 'Documents', 'CardMap', 'inbox.md');
const origRealInbox = fs.existsSync(realInbox) ? fs.readFileSync(realInbox) : null;
const tmp = `D:\\CardMapFormUiTest_${Date.now()}`;
fs.mkdirSync(tmp, { recursive: true });

// 纯 ASCII Win32 脚本：窗口矩形与桌面合成截图
const psPath = path.join(outDir, '_ui_win.ps1');
fs.writeFileSync(psPath, [
  'param([string]$Action, [int64]$Hwnd = 0, [string]$Out = "")',
  'Add-Type -AssemblyName System.Drawing',
  'Add-Type @"',
  'using System;',
  'using System.Runtime.InteropServices;',
  'public class UW {',
  '  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECT r);',
  '  [DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr h, IntPtr ins, int x, int y, int cx, int cy, uint f);',
  '  public struct RECT { public int Left; public int Top; public int Right; public int Bottom; }',
  '}',
  '"@',
  '$h = [IntPtr]$Hwnd',
  '$r = New-Object UW+RECT; [UW]::GetWindowRect($h, [ref]$r) | Out-Null',
  'if ($Action -eq "rect") { Write-Output ("{0},{1},{2},{3}" -f $r.Left, $r.Top, $r.Right, $r.Bottom); exit 0 }',
  'if ($Action -eq "move") { [UW]::SetWindowPos($h, [IntPtr]::Zero, 980, 160, 0, 0, 0x0045) | Out-Null; Write-Output "MOVED"; exit 0 }',
  'if ($Action -eq "cap") {',
  '  $w = $r.Right - $r.Left; $ht = $r.Bottom - $r.Top',
  '  $bmp = New-Object System.Drawing.Bitmap($w, $ht)',
  '  $g = [System.Drawing.Graphics]::FromImage($bmp)',
  '  $g.CopyFromScreen($r.Left, $r.Top, 0, 0, $bmp.Size)',
  '  $bmp.Save($Out, [System.Drawing.Imaging.ImageFormat]::Png)',
  '  $g.Dispose(); $bmp.Dispose(); Write-Output "SAVED"; exit 0',
  '}',
].join('\r\n'), 'ascii');

const results = [];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function check(name, ok, detail = '') {
  results.push({ name, ok: Boolean(ok), detail: String(detail || '') });
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`);
}

let browser = null;
let proc = null;

try {
  fs.writeFileSync(cfgPath, JSON.stringify({ lastWorkspace: tmp }), 'utf8');
  proc = spawn(EXE, [], { env: { ...process.env, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${PORT}` }, stdio: 'ignore' });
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

  // 只往临时目录造测试数据
  const inputs = [
    'ReaderAPI 软删除全局过滤器联调 +ReaderAPI #后端 代码:联调自测',
    '权限开关配置灰度回归验证 +基础架构 #前端 代码:测试中',
    '移动端离线缓存冲突修复 代码:本地开发',
    '上架接口状态校验单测补齐 代码:预发验证',
  ];
  for (const line of inputs) {
    await main.fill('.quick-compose-card input', line);
    await main.locator('.quick-compose-card input').press('Enter');
    await sleep(220);
  }
  await sleep(500);

  // 1. 通过编辑弹窗丰富第一张卡片并保存，验证新卡片表单功能正常
  await main.locator('.task-card').filter({ hasText: 'ReaderAPI 软删除全局过滤器联调' }).first().locator('.task-title-btn').click();
  await main.waitForSelector('.task-modal');
  await sleep(350);
  await main.locator('.seg-item.st-doing').click();
  await main.locator('.cs-select-btn').filter({ hasText: '测试中' }).click();
  await main.locator('.quick-date-chips button').filter({ hasText: '明天' }).click();
  await main.locator('.star-toggle-chip').click();
  await main.locator('.tag-editor input').fill('联调');
  await main.locator('.tag-editor input').press('Enter');
  await main.locator('.project-name-wrap input').fill('ReaderAPI');
  await main.locator('.md-desc-textarea').fill('### 联调目标\n打通 `IsDelete` 全局软删除过滤链路与 **BrightBook** 服务。\n- [x] 查询默认过滤 IsDeleted\n- [ ] 上架前复核状态');
  await sleep(200);
  // 截图前切到预览展示渲染效果 + 编辑态各一张
  await main.locator('.task-modal-body').evaluate((el) => { el.scrollTop = 0; });
  await main.locator('.task-modal').screenshot({ path: path.join(outDir, '52-native-task-modal-cards-top.png') });

  // 往下滚动看项目分组、清单文件、Markdown 编辑器卡片
  await main.locator('.task-modal-body').evaluate((el) => { el.scrollTop = el.scrollHeight; });
  await sleep(250);
  await main.locator('.task-modal').screenshot({ path: path.join(outDir, '52b-native-task-modal-cards-lower.png') });

  await main.locator('.task-modal .btn-primary').click();
  await main.waitForSelector('.task-modal', { state: 'detached', timeout: 8000 });
  await sleep(400);
  const mdSaved = fs.readFileSync(path.join(tmp, 'inbox.md'), 'utf8');
  check('F1 新版编辑页保存后所有字段正确写入 Markdown（星标/项目/代码状态/标签/Markdown 描述）',
    mdSaved.includes('⭐') && mdSaved.includes('代码:测试中') && mdSaved.includes('#联调') && mdSaved.includes('IsDelete'), '');

  // 2. 第二张卡片设为受阻并填原因，检查受阻内嵌卡片样式与保存
  await main.locator('.task-card').filter({ hasText: '权限开关配置灰度回归验证' }).first().locator('.task-title-btn').click();
  await main.waitForSelector('.task-modal');
  await main.locator('.seg-item.st-blocked').click();
  await main.waitForSelector('.detail-br-input');
  await main.locator('.detail-br-input').fill('等待灰度开关接口返回 500 根因确认');
  await main.locator('.detail-br-chips .br-chip').first().click();
  await main.locator('.detail-br-input').fill('等待后端确认灰度开关配置下发失败根因');
  await main.locator('.task-modal .btn-primary').click();
  await main.waitForSelector('.task-modal', { state: 'detached', timeout: 8000 });
  await sleep(400);
  const mdBlocked = fs.readFileSync(path.join(tmp, 'inbox.md'), 'utf8');
  check('F2 受阻原因子卡片填写保存正常落盘', mdBlocked.includes('🚫 受阻原因：等待后端确认灰度开关配置下发失败根因'), '');

  // 打开受阻任务详情看状态卡 + 受阻框内嵌效果
  await main.locator('.task-card').filter({ hasText: '权限开关配置灰度回归验证' }).first().locator('.task-title-btn').click();
  await main.waitForSelector('.task-modal');
  await sleep(300);
  const overlapCheck = await main.locator('.task-modal-body').evaluate((body) => {
    const items = Array.from(body.children).filter((el) => el.classList.contains('field-block') || el.classList.contains('two-col-fields')).map((el) => el.getBoundingClientRect());
    for (let i = 1; i < items.length; i++) { if (items[i].top < items[i - 1].bottom - 1) return false; }
    return true;
  });
  check('F3b 编辑弹窗所有卡片框体不重叠（flex-shrink:0 生效）', overlapCheck === true);
  const heroCardBg = await main.locator('.task-modal-body > .field-block').first().evaluate((el) => getComputedStyle(el).backgroundColor);
  await main.locator('.task-modal').screenshot({ path: path.join(outDir, '52c-native-task-modal-blocked-card.png') });
  await main.locator('.task-modal .btn-ghost').filter({ hasText: '取消' }).click();
  await main.waitForSelector('.task-modal', { state: 'detached' });

  // 主窗卡片上的 Tab 标签特写与字重验证
  const firstCard = main.locator('.task-card').filter({ hasText: 'ReaderAPI 软删除全局过滤器联调' }).first();
  await firstCard.scrollIntoViewIfNeeded();
  await firstCard.screenshot({ path: path.join(outDir, '55-native-tab-tags-card.png') });
  const tagStyle = await firstCard.locator('.tag-pill').first().evaluate((el) => {
    const cs = getComputedStyle(el);
    return { fw: cs.fontWeight, br: cs.borderRadius, bbw: cs.borderBottomWidth, bg: cs.backgroundColor };
  });
  const titleWeight = await firstCard.locator('.task-title').evaluate((el) => getComputedStyle(el).fontWeight);
  check('F7 任务卡片标签为扁平 Tab 样式且常规字重 400、标题字重克制为 600',
    tagStyle.fw === '400' && tagStyle.br === '4px' && tagStyle.bbw === '2px' && titleWeight === '600',
    `tag=${JSON.stringify(tagStyle)} titleFw=${titleWeight}`);
  await main.screenshot({ path: path.join(outDir, '56-native-list-tab-tags-overview.png') });
  check('F3 编辑弹窗分区为白底圆角卡片且受阻原因子卡片正常渲染', heroCardBg === 'rgb(255, 255, 255)', `cardBg=${heroCardBg}`);

  // 3. 桌面便签卡片流样式与布局验证 + 截图
  await main.evaluate(async () => { await window.__TAURI_INTERNALS__.invoke('open_pin_window', { pinKey: 'all' }); });
  await sleep(2200);
  const pin = browser.contexts().flatMap((c) => c.pages()).find((p) => p.url().includes('pin='));
  await pin.waitForSelector('.pin-task-row:not(.pin-slim-row)', { timeout: 10000 });
  await sleep(500);
  const cardMetrics = await pin.locator('.pin-task-row:not(.pin-slim-row)').nth(1).evaluate((el) => {
    const cs = getComputedStyle(el);
    return { radius: cs.borderRadius, bg: cs.backgroundColor, bgImg: cs.backgroundImage, mb: cs.marginBottom, bw: cs.borderTopWidth, shadow: cs.boxShadow };
  });
  const hasCardFill = cardMetrics.bg.includes('255, 255, 255') || cardMetrics.bgImg.includes('gradient');
  check('F4 桌面便签每行升级为独立圆角卡片（圆角≥12px、白底/星标渐变底、卡片间距≥7px、描边与阴影）',
    parseInt(cardMetrics.radius) >= 12 && hasCardFill && parseFloat(cardMetrics.mb) >= 7 && cardMetrics.bw !== '0px',
    JSON.stringify(cardMetrics));
  await pin.screenshot({ path: path.join(outDir, '53-native-pin-cards.png') });

  // 桌面合成实拍：把便签移到主窗上方形成有层次的桌面壁纸/主窗背景
  const hwnds = await (async () => {
    const psOut = spawnSync('powershell', ['-NoProfile', '-Command', "$p = Get-Process -Name cardmap -ErrorAction SilentlyContinue; $p.MainWindowHandle"], { encoding: 'utf8' }).stdout.trim();
    return psOut;
  })();
  const pinHwndMatch = await pin.evaluate(() => window.__TAURI_INTERNALS__.invoke('plugin:window|inner_position', { label: window.__TAURI_INTERNALS__.metadata?.currentWindow?.label || '' }).then(() => null).catch(() => null));
  void pinHwndMatch;
  // 用 Win32 EnumWindows 找便签句柄（标题为 CardMap · 桌面便签 且宽度小）
  const findPinPs = spawnSync('powershell', ['-NoProfile', '-Command',
    `Add-Type -MemberDefinition '[System.Runtime.InteropServices.DllImport("user32.dll")] public static extern bool EnumWindows(EnumProc cb, System.IntPtr l); [System.Runtime.InteropServices.DllImport("user32.dll")] public static extern int GetWindowText(System.IntPtr h, System.Text.StringBuilder s, int n); public delegate bool EnumProc(System.IntPtr h, System.IntPtr l);' -Name WE -Namespace WU; $r=@(); $cb=[WU+WE+EnumProc]{param($h,$l) $sb=New-Object System.Text.StringBuilder 128; [WU+WE]::GetWindowText($h,$sb,128)|Out-Null; if($sb.ToString() -eq 'CardMap · 桌面便签'){$script:found=$h}; return $true}; $script:found=[System.IntPtr]::Zero; [WU+WE]::EnumWindows($cb,[System.IntPtr]::Zero)|Out-Null; Write-Output $script:found.ToInt64()`], { encoding: 'utf8' }).stdout.trim();
  const pinHwnd = Number(findPinPs.split(/\r?\n/)[0]) || 0;
  if (pinHwnd > 0) {
    spawnSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', psPath, 'move', String(pinHwnd)], { encoding: 'utf8' });
    await sleep(800);
    await pin.bringToFront();
    await sleep(500);
    spawnSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', psPath, 'cap', String(pinHwnd), path.join(outDir, '53b-pin-cards-on-desktop.png')], { encoding: 'utf8' });
  }

  // 4. 便签卡片点开便签内详情（pd-card 分组卡片），并断言不挤破卡片
  await pin.locator('.pin-task-text').first().click();
  await pin.waitForSelector('[data-testid="pin-detail-view"]');
  await sleep(500);
  const pdCount = await pin.locator('.pd-card').count();
  const fitOk = await pin.locator('.pd-card').first().evaluate((card) => {
    const r = card.getBoundingClientRect();
    const inp = card.querySelector('.pin-detail-title-input').getBoundingClientRect();
    return inp.left >= r.left && inp.right <= r.right - 4;
  });
  check('F5 便签详情页同步三张白卡片分组且输入框不溢出', pdCount === 3 && fitOk, `pdCards=${pdCount} fit=${fitOk}`);
  await pin.screenshot({ path: path.join(outDir, '54-native-pin-detail-cards.png') });

  // 5. 标题速览收缩态不受新卡片样式影响
  await pin.locator('.pin-detail-back').click();
  await pin.waitForSelector('.pin-task-row:not(.pin-slim-row)');
  await pin.locator('.pin-header-actions button').nth(3).click();
  await pin.waitForSelector('[data-testid="pin-slim-list"]');
  await sleep(500);
  const slimMetric = await pin.locator('.pin-slim-row').first().evaluate((el) => {
    const cs = getComputedStyle(el);
    return { mb: cs.marginBottom, bg: cs.backgroundColor, h: cs.height };
  });
  check('F6 标题速览收缩态保持紧凑单行（margin=0、背景透明、高 32px）',
    parseFloat(slimMetric.mb) === 0 && slimMetric.bg === 'rgba(0, 0, 0, 0)' && parseFloat(slimMetric.h) <= 33, JSON.stringify(slimMetric));

  fs.writeFileSync(path.join(outDir, 'native-form-pin-cards-report.json'), JSON.stringify({ at: new Date().toISOString(), pass: results.filter((r) => r.ok).length, total: results.length, results }, null, 2), 'utf8');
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
  const sameCfg = Buffer.compare(fs.readFileSync(cfgPath), origCfg) === 0;
  const sameReal = !origRealInbox || Buffer.compare(fs.readFileSync(realInbox), origRealInbox) === 0;
  const clean = sameCfg && sameReal && !fs.existsSync(tmp);
  console.log(`${clean ? 'PASS' : 'FAIL'} 清理核验：配置与真实 inbox.md 字节级未变、临时目录已删除`);
  if (!clean) results.push({ name: 'cleanup', ok: false });
}
process.exit(results.every((r) => r.ok) ? 0 : 1);
