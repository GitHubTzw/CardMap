import { chromium } from 'playwright-core';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

const EXE = 'D:\\CardMap\\release\\CardMap.exe';
const PORT = process.env.CARDMAP_CDP_PORT || '9341';
const outDir = 'D:\\CardMap\\test-output';
fs.mkdirSync(outDir, { recursive: true });

const cfgPath = path.join(os.homedir(), 'AppData', 'Roaming', 'cn.cardmap.desktop', 'app-config.json');
const origCfg = fs.readFileSync(cfgPath);
const realInbox = path.join(os.homedir(), 'Documents', 'CardMap', 'inbox.md');
const origRealInbox = fs.existsSync(realInbox) ? fs.readFileSync(realInbox) : null;

const tmp = `D:\\CardMapImgTest_${Date.now()}`;
fs.mkdirSync(tmp, { recursive: true });
const fixtureDir = path.join(os.tmpdir(), `cardmap-img-fixture-${Date.now()}`);
fs.mkdirSync(fixtureDir, { recursive: true });
const fixture1 = path.join(fixtureDir, 'arch-flow-diagram.png');
const fixture2 = path.join(fixtureDir, 'terminal-log-shot.png');

// 生成两张干净的测试图片（放在工作区外的系统临时目录，验证保存后确实复制进了工作区 assets）
const drawPs = path.join(fixtureDir, 'draw.ps1');
const drawSource = `
Add-Type -AssemblyName System.Drawing
function New-RoundRect($x, $y, $w, $h, $r) {
  $p = New-Object System.Drawing.Drawing2D.GraphicsPath
  $d = $r * 2
  $p.AddArc($x, $y, $d, $d, 180, 90); $p.AddArc($x + $w - $d, $y, $d, $d, 270, 90)
  $p.AddArc($x + $w - $d, $y + $h - $d, $d, $d, 0, 90); $p.AddArc($x, $y + $h - $d, $d, $d, 90, 90)
  $p.CloseFigure(); return $p
}
$bmp = New-Object System.Drawing.Bitmap 920, 420
$g = [System.Drawing.Graphics]::FromImage($bmp)
$g.SmoothingMode = 'AntiAlias'
$g.Clear([System.Drawing.Color]::FromArgb(247, 248, 253))
$fontTitle = New-Object System.Drawing.Font('Microsoft YaHei', 20, [System.Drawing.FontStyle]::Regular)
$fontBox = New-Object System.Drawing.Font('Microsoft YaHei', 15, [System.Drawing.FontStyle]::Regular)
$fontSub = New-Object System.Drawing.Font('Microsoft YaHei', 11, [System.Drawing.FontStyle]::Regular)
$brushInk = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(40, 44, 66))
$brushSub = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(105, 112, 138))
$g.DrawString('描述配图：纯本地 Markdown 渲染', $fontTitle, $brushInk, 34, 24)
$g.DrawString('图片文件保存在工作区 assets/ 目录，笔记里只写相对路径', $fontSub, $brushSub, 36, 70)
$colors = @(@(238,240,255), @(232,247,241), @(255,244,228))
$borderColors = @(@(180,185,245), @(155,216,190), @(245,200,135))
$labels = @('1. 选图 / 粘贴 / 拖入', '2. 本地 assets 落盘', '3. 预览与详情渲染')
$subs = @('支持 PNG / JPG / WebP / GIF', '图片: ![alt](assets/xxx.png)', '点击任意图片可放大查看')
for ($i = 0; $i -lt 3; $i++) {
  $x = 36 + $i * 296
  $p = New-RoundRect $x 122 264 170 14
  $b = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb($colors[$i][0], $colors[$i][1], $colors[$i][2]))
  $pen = New-Object System.Drawing.Pen ([System.Drawing.Color]::FromArgb($borderColors[$i][0], $borderColors[$i][1], $borderColors[$i][2]), 2)
  $g.FillPath($b, $p); $g.DrawPath($pen, $p)
  $g.DrawString($labels[$i], $fontBox, $brushInk, ($x + 22), 156)
  $g.DrawString($subs[$i], $fontSub, $brushSub, ($x + 22), 204)
  if ($i -lt 2) {
    $arrowPen = New-Object System.Drawing.Pen ([System.Drawing.Color]::FromArgb(140,146,180), 3)
    $g.DrawLine($arrowPen, ($x + 268), 207, ($x + 292), 207)
  }
}
$brushOk = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(22, 150, 95))
$g.DrawString('✓ 离线可用   ✓ 不上传 OBS / 图床   ✓ 与 Obsidian 兼容', $fontBox, $brushOk, 36, 338)
$bmp.Save('${fixture1.replace(/\\/g, '\\\\')}', [System.Drawing.Imaging.ImageFormat]::Png)
$g.Dispose(); $bmp.Dispose()

$bmp2 = New-Object System.Drawing.Bitmap 760, 260
$g2 = [System.Drawing.Graphics]::FromImage($bmp2)
$g2.SmoothingMode = 'AntiAlias'
$g2.Clear([System.Drawing.Color]::FromArgb(32, 35, 48))
$fontMono = New-Object System.Drawing.Font('Consolas', 14, [System.Drawing.FontStyle]::Regular)
$bGreen = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(116, 214, 152))
$bGray = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(190, 196, 214))
$g2.DrawString('$ cardmap --check --offline', $fontMono, $bGray, 24, 22)
$g2.DrawString('[OK] asset saved -> assets/local-image.png', $fontMono, $bGreen, 24, 72)
$g2.DrawString('[OK] markdown written: ![shot](assets/...)', $fontMono, $bGreen, 24, 112)
$g2.DrawString('[OK] no network requests made (0 uploads)', $fontMono, $bGreen, 24, 152)
$g2.DrawString('Press Ctrl+V to paste screenshot directly', $fontMono, $bGray, 24, 204)
$bmp2.Save('${fixture2.replace(/\\/g, '\\\\')}', [System.Drawing.Imaging.ImageFormat]::Png)
$g2.Dispose(); $bmp2.Dispose()
Write-Output 'DRAW_OK'
`;
// draw.ps1 内含中文 -> 一次性用 UTF-8 BOM 写入，避免 Windows PowerShell 5.1 按 GBK 乱码
fs.writeFileSync(drawPs, Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from(drawSource, 'utf8')]));
spawnSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', drawPs], { stdio: 'inherit' });
if (!fs.existsSync(fixture1) || !fs.existsSync(fixture2)) { console.error('生成测试图片失败'); process.exit(1); }
const fixture1Bytes = fs.readFileSync(fixture1);
const fixture2Bytes = fs.readFileSync(fixture2);

const results = [];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function check(name, ok, detail = '') {
  results.push({ name, ok: Boolean(ok), detail: String(detail || '') });
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`);
}

const md = [
  '# 收件箱', '',
  '- [ ] 整理本地图片插入与预览流程 📅2026-12-30 #产品 +CardMap ^t-img01', '',
].join('\n');

let browser = null;
const networkRequests = [];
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
  main.on('request', (req) => {
    const u = req.url();
    if (!u.startsWith('http://tauri.localhost') && !u.startsWith('https://tauri.localhost') && !u.startsWith('http://ipc.localhost') && !u.startsWith('https://ipc.localhost') && !u.startsWith('ipc:') && !u.startsWith('data:') && !u.startsWith('blob:') && !u.startsWith('ws://127.0.0.1')) {
      networkRequests.push(u);
    }
  });
  await main.evaluate(async (p) => { await window.__TAURI_INTERNALS__.invoke('open_workspace', { path: p, forceSeed: false }); }, tmp);
  await main.reload({ waitUntil: 'load' });
  await main.waitForSelector('.task-card', { timeout: 15000 });
  await sleep(1000);

  // 右键卡片打开编辑表单
  const card = main.locator('.task-card').filter({ hasText: '整理本地图片插入与预览流程' }).first();
  await card.locator('.task-title-btn').click({ button: 'right' });
  await sleep(250);
  await main.locator('.card-menu .menu-item').filter({ hasText: '编辑详情与描述' }).click();
  await main.waitForSelector('.task-modal', { timeout: 10000 });
  const imgBtn = main.locator('[data-testid="md-insert-image-btn"]');
  check('I1 描述编辑器工具栏出现「图片」按钮，占位与底部提示包含图片说明',
    await imgBtn.count() === 1 && (await main.locator('[data-testid="md-editor-foot"]').innerText()).includes('图片'));

  // 1. 通过工具栏按钮选文件插入 -> 所见即所得编辑框直接显示图片
  const rich = main.locator('[data-testid="md-rich-editor"]');
  await rich.click();
  const [chooser] = await Promise.all([main.waitForEvent('filechooser'), imgBtn.click()]);
  await chooser.setFiles(fixture1);
  await sleep(1200);
  const assetsDir = path.join(tmp, 'assets');
  const savedFiles1 = fs.existsSync(assetsDir) ? fs.readdirSync(assetsDir) : [];
  const richImgs1 = await rich.locator('img.md-image').evaluateAll((els) => els.map((el) => ({ w: el.naturalWidth, src: el.src.slice(0, 26), mdSrc: el.getAttribute('data-md-src') })));
  check('I2 点「图片」按钮选图后，所见即所得编辑框内立即显示图片且记录本地相对路径',
    richImgs1.length === 1 && richImgs1[0].w === 920 && richImgs1[0].src.startsWith('data:image/png') && richImgs1[0].mdSrc.startsWith('assets/'),
    JSON.stringify(richImgs1));

  // 2. 在富文本编辑框内 Ctrl+V 粘贴剪贴板图片 -> 光标处直接插入显示
  const f2B64 = fixture2Bytes.toString('base64');
  await rich.click();
  await main.keyboard.press('Control+End');
  await main.evaluate(async (b64) => {
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    const f = new File([bytes], 'pasted-terminal.png', { type: 'image/png' });
    const dt = new DataTransfer();
    dt.items.add(f);
    document.querySelector('[data-testid="md-rich-editor"]').dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
  }, f2B64);
  await sleep(1000);
  check('I3 Ctrl+V 粘贴剪贴板图片后，第二张图立即出现在编辑框内', await rich.locator('img.md-image').count() === 2);

  // 3. 通过拖拽 drop 插入第三张图片（同名防覆盖）并在图后继续打字
  await main.evaluate(async ({ b64 }) => {
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    const f = new File([bytes], 'arch-flow-diagram.png', { type: 'image/png' });
    const dt = new DataTransfer();
    dt.items.add(f);
    document.querySelector('[data-testid="md-desc-editor"]').dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt }));
  }, { b64: fixture1Bytes.toString('base64') });
  await sleep(1000);
  await main.evaluate(() => {
    const el = document.querySelector('[data-testid="md-rich-editor"]');
    el.focus();
    const sel = window.getSelection();
    const r = document.createRange();
    r.selectNodeContents(el); r.collapse(false);
    sel.removeAllRanges(); sel.addRange(r);
  });
  await main.keyboard.type('图后补充：离线本地验证通过');
  await sleep(500);

  const savedFiles3 = fs.readdirSync(assetsDir);
  const f1SavedRel = await rich.locator('img.md-image').first().getAttribute('data-md-src');
  const f1SavedPath = f1SavedRel ? path.join(tmp, ...f1SavedRel.split('/')) : '';
  const bytesMatch = f1SavedPath && fs.existsSync(f1SavedPath) && Buffer.compare(fs.readFileSync(f1SavedPath), fixture1Bytes) === 0;
  check('I4 拖入同名图片防覆盖命名（3 个独立文件），落盘字节与源图完全一致',
    savedFiles3.length === 3 && (await rich.locator('img.md-image').count()) === 3 && bytesMatch === true,
    `files=${savedFiles3.length}`);

  // 切到源码页查看真实 Markdown，再切回所见即所得编辑视图
  await main.locator('.md-mode-tabs button').filter({ hasText: '源码' }).click();
  await sleep(300);
  const noteSource = await main.locator('[data-testid="md-source-textarea"]').inputValue();
  const previewImgs = await rich.locator('img.md-image').count(); // 隐藏卸载后 rich 不在 DOM，下面回切再验
  void previewImgs;
  await main.locator('.md-mode-tabs button').filter({ hasText: '编辑' }).click();
  await sleep(1200);
  const richImgsBack = await rich.locator('img.md-image').evaluateAll((els) => els.map((el) => ({ w: el.naturalWidth, src: el.src.slice(0, 26) })));
  check('I5 切到「源码」看到的是纯相对路径 ![](assets/...)（无 base64）且包含刚打的文字，切回「编辑」图片依旧直接显示',
    noteSource.split('](assets/').length - 1 === 3 && !noteSource.includes('base64') && noteSource.includes('图后补充：离线本地验证通过') &&
    richImgsBack.length === 3 && richImgsBack.every((p) => p.src.startsWith('data:image/png;base64') && p.w === 920 || p.w === 760),
    noteSource.slice(0, 140).replace(/\n/g, ' | '));
  await rich.scrollIntoViewIfNeeded();
  await sleep(300);
  await main.screenshot({ path: path.join(outDir, '65-image-note-wysiwyg-edit.png') });

  // 保存到 Markdown
  await main.locator('[data-testid="md-rich-editor"]').focus();
  await main.keyboard.press('Control+Enter');
  await main.waitForSelector('.task-modal', { state: 'detached', timeout: 10000 });
  await sleep(1000);

  const mdText = fs.readFileSync(path.join(tmp, 'inbox.md'), 'utf8');
  const cardPreviewText = await card.locator('.task-note-preview').innerText();
  check('I6 保存后 Markdown 以缩进引用行写入本地文件，卡片摘要显示 [图片] 且不泄露路径',
    mdText.includes('  > ![arch-flow-diagram](assets/') && cardPreviewText.includes('[图片') && !cardPreviewText.includes('assets/'),
    cardPreviewText.slice(0, 80));

  // 5. 查看详情弹窗渲染 + 点击放大 + Esc 只关放大层不关详情弹窗
  await card.locator('[data-testid="view-desc-btn"]').click();
  await main.waitForSelector('[data-testid="desc-view-modal"]');
  await sleep(1200);
  const detailImgs = await main.locator('[data-testid="desc-view-markdown"] img.md-image').evaluateAll((els) => els.map((el) => ({ w: el.naturalWidth, src: el.src.slice(0, 26) })));
  check('I7 「查看详情」弹窗完整渲染 3 张本地图片',
    detailImgs.length === 3 && detailImgs.every((i) => i.w > 100 && i.src.startsWith('data:image/png;base64')));
  await main.screenshot({ path: path.join(outDir, '62-image-note-desc-view.png') });

  await main.locator('[data-testid="desc-view-markdown"] img.md-image').first().click();
  await main.waitForSelector('[data-testid="md-image-lightbox"]');
  await sleep(350);
  const lightboxOk = await main.locator('[data-testid="md-image-lightbox"] img').evaluate((el) => el.naturalWidth > 500);
  await main.screenshot({ path: path.join(outDir, '63-image-note-lightbox.png') });
  await main.keyboard.press('Escape');
  await sleep(350);
  check('I8 点击图片可放大查看；按一次 Esc 只关闭大图预览，详情弹窗保持打开',
    lightboxOk && await main.locator('[data-testid="md-image-lightbox"]').count() === 0 && await main.locator('[data-testid="desc-view-modal"]').count() === 1);
  await main.keyboard.press('Escape');
  await main.waitForSelector('[data-testid="desc-view-modal"]', { state: 'detached' });

  // 6. 桌面便签内预览同样能显示图片
  await main.evaluate(async () => { await window.__TAURI_INTERNALS__.invoke('open_pin_window', { pinKey: 'all' }); });
  await sleep(2000);
  const pinPage = ctx.pages().find((p) => p.url().includes('pin='));
  check('I9 桌面便签窗口成功打开', Boolean(pinPage));
  if (pinPage) {
    await pinPage.waitForSelector('.pin-task-row', { timeout: 10000 });
    await pinPage.locator('.pin-task-row').filter({ hasText: '整理本地图片插入与预览流程' }).first().locator('.pin-task-text').first().click();
    await pinPage.waitForSelector('[data-testid="pin-detail-view"]', { timeout: 8000 });
    await sleep(1200);
    const pinImgs = await pinPage.locator('[data-testid="pin-md-preview"] img.md-image').evaluateAll((els) => els.map((el) => el.naturalWidth));
    check('I10 桌面便签详情预览中也正常显示本地图片', pinImgs.length >= 2 && pinImgs.every((w) => w > 100), `count=${pinImgs.length}`);
    await pinPage.screenshot({ path: path.join(outDir, '64-pin-note-image-preview.png') });
  }

  check('I11 全程无任何外部网络上传请求（零 OBS / 零图床）', networkRequests.length === 0, JSON.stringify(networkRequests));
} catch (err) {
  check('FATAL 脚本异常', false, String(err && err.stack || err));
} finally {
  try { if (browser) await browser.close(); } catch {}
  spawnSync('powershell', ['-NoProfile', '-Command', "Get-Process -Name 'cardmap' -ErrorAction SilentlyContinue | Stop-Process -Force"], { stdio: 'ignore' });
  await sleep(1000);
  fs.writeFileSync(cfgPath, origCfg);
  if (fs.existsSync(tmp)) fs.rmSync(tmp, { recursive: true, force: true });
  if (fs.existsSync(fixtureDir)) fs.rmSync(fixtureDir, { recursive: true, force: true });
  const sameCfg = Buffer.compare(fs.readFileSync(cfgPath), origCfg) === 0;
  const sameReal = !origRealInbox || Buffer.compare(fs.readFileSync(realInbox), origRealInbox) === 0;
  const clean = sameCfg && sameReal && !fs.existsSync(tmp) && !fs.existsSync(fixtureDir);
  console.log(`${clean ? 'PASS' : 'FAIL'} 清理核验：用户配置与真实 inbox.md 字节级未变、临时目录与测试图已删除`);
  if (!clean) results.push({ name: 'cleanup', ok: false });
  // 恢复用户平时正常打开主窗的状态（保留开机自启注册表不变）
  const child = spawn(EXE, [], { detached: true, stdio: 'ignore' });
  child.unref();
}
console.log(`SUMMARY ${results.filter((r) => r.ok).length}/${results.length}`);
process.exit(results.every((r) => r.ok) ? 0 : 1);
