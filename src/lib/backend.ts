import { invoke } from '@tauri-apps/api/core';
import type { FileDoc, LineRangeOp, VaultSnapshot } from '../types';
import { applyLineOpsPure, splitContentLines } from './markdown';

export const isTauriEnv = typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;

export async function getAutostart(): Promise<boolean> {
  if (!isTauriEnv) return false;
  return invoke<boolean>('get_autostart');
}

export async function setAutostart(enabled: boolean): Promise<boolean> {
  if (!isTauriEnv) return false;
  return invoke<boolean>('set_autostart', { enabled });
}

const LS_VAULT_KEY = 'cardmap.browser.vault.v1';
const LS_ASSET_KEY = 'cardmap.browser.assets.v1';

function browserVault(): VaultSnapshot {
  const raw = localStorage.getItem(LS_VAULT_KEY);
  if (raw) return JSON.parse(raw);
  const seed = makeBrowserSeed();
  localStorage.setItem(LS_VAULT_KEY, JSON.stringify(seed));
  return seed;
}

function saveBrowserVault(v: VaultSnapshot) {
  localStorage.setItem(LS_VAULT_KEY, JSON.stringify(v));
  window.dispatchEvent(new CustomEvent('cardmap-mock-vault'));
}

function makeBrowserSeed(): VaultSnapshot {
  const d = new Date();
  const fmt = (off: number) => {
    const x = new Date(d.getFullYear(), d.getMonth(), d.getDate() + off);
    return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
  };
  const today = fmt(0), tomorrow = fmt(1), after = fmt(2);
  const mk = (path: string, content: string): FileDoc => ({ path, name: path.split('/').pop()!, content, modified_ms: Date.now() });
  const markdownFiles = [
    mk('inbox.md', `# 收件箱\n\n- [ ] 周五前给王工回邮件 📅${tomorrow} 🔼 #沟通 ^t-b201\n  > 确认联调排期，并抄送项目组。\n- [ ] 阅读离线优先软件的设计文章 🔽 ^t-b202\n\n## 备注\n这一节由你自由书写，CardMap 永远不会改动这里的原文。\n`),
    mk('lists/工作.md', `# 工作\n\n- [ ] 确认本周优先级与里程碑 📅${tomorrow} ⏫ #产品 ^t-a101\n- [ ] 跟设计确认卡片视觉细节 📅${today} 🔼 #设计 ^t-a102\n- [/] 输出交互原型说明 📅${tomorrow} #设计 ^t-a104\n- [-] 等待后端联调环境开通 📅${after} #联调 ^t-a103\n- [x] 安装并初始化本地工作区 ✅${today} ^t-a105\n\n## 备注\n\n`),
    mk('lists/今天.md', `# 今天\n\n- [ ] 完成今日三件事复盘 📅${today} ⏫ #复盘 ^t-c301\n- [ ] 午后散步二十分钟 📅${today} 🔽 #健康 ^t-c302\n\n## 备注\n\n`),
    mk('lists/生活.md', `# 生活\n\n- [ ] 周末去奥森公园散步 📅${after} 🔽 #生活 ^t-c401\n- [ ] 给家人打个电话 📅${tomorrow} #家人 ^t-c402\n\n`),
  ];
  const canvas = {
    nodes: [
      { id: 'g1', type: 'group', label: '本周产品计划 · 拖动节点自动对齐', x: -60, y: -70, width: 990, height: 540, color: '5' },
      { id: 'n-a101', type: 'file', file: 'lists/工作.md', subpath: '#^t-a101', x: 0, y: 0, width: 280, height: 118 },
      { id: 'n-a102', type: 'file', file: 'lists/工作.md', subpath: '#^t-a102', x: 350, y: -10, width: 280, height: 118 },
      { id: 'n-a104', type: 'file', file: 'lists/工作.md', subpath: '#^t-a104', x: 700, y: 0, width: 280, height: 118 },
      { id: 'n-b201', type: 'file', file: 'inbox.md', subpath: '#^t-b201', x: 170, y: 230, width: 280, height: 118 },
      { id: 'note1', type: 'text', text: '想法便签 💡\n双击空白处新建任务卡；从圆点拖出即可连线。所有任务改动都会原位写回 .md。', x: 560, y: 230, width: 330, height: 150, color: '3' },
    ],
    edges: [
      { id: 'e1', fromNode: 'n-a101', toNode: 'n-a102', label: '先定优先级', toEnd: 'arrow' },
      { id: 'e2', fromNode: 'n-a102', toNode: 'n-a104', label: '', toEnd: 'arrow' },
      { id: 'e3', fromNode: 'n-b201', toNode: 'n-a101', label: '依赖回复', toEnd: 'arrow' },
    ],
  };
  return {
    root: 'D:/CardMap示例工作区',
    markdownFiles,
    canvasFiles: [mk('boards/产品周计划.canvas', JSON.stringify(canvas, null, 2))],
    settings: {},
  };
}

export async function startupInfo(): Promise<{ defaultWorkspace: string; lastWorkspace: string | null }> {
  if (isTauriEnv) return invoke('startup_info');
  return { defaultWorkspace: 'D:/CardMap数据', lastWorkspace: localStorage.getItem('cardmap.browser.lastWorkspace') || localStorage.getItem('cardmap.browser.workspacePath') };
}

export async function openWorkspace(path: string, forceSeed = false): Promise<VaultSnapshot> {
  if (isTauriEnv) return invoke('open_workspace', { path, forceSeed });
  const existing = localStorage.getItem(LS_VAULT_KEY);
  const currentPath = localStorage.getItem('cardmap.browser.workspacePath');
  let v = existing && currentPath === path && !forceSeed ? JSON.parse(existing) : makeBrowserSeed();
  v.root = path;
  localStorage.setItem('cardmap.browser.workspacePath', path);
  localStorage.setItem('cardmap.browser.lastWorkspace', path);
  localStorage.setItem(LS_VAULT_KEY, JSON.stringify(v));
  return structuredClone(v);
}

export async function getVaultSnapshot(): Promise<VaultSnapshot> {
  if (isTauriEnv) return invoke('get_vault_snapshot');
  return structuredClone(browserVault());
}

export async function applyMarkdownOps(relativePath: string, ops: LineRangeOp[]): Promise<FileDoc> {
  if (isTauriEnv) return invoke('apply_markdown_ops', { relativePath, ops });
  const v = browserVault();
  const idx = v.markdownFiles.findIndex((f) => f.path === relativePath);
  if (idx < 0) throw new Error(`找不到清单文件：${relativePath}`);
  const next = applyLineOpsPure(v.markdownFiles[idx].content, ops);
  v.markdownFiles[idx] = { ...v.markdownFiles[idx], content: next, modified_ms: Date.now() };
  saveBrowserVault(v);
  return { ...v.markdownFiles[idx] };
}

export async function writeTextFile(relativePath: string, content: string, createOnly = false, backup = true): Promise<FileDoc> {
  if (isTauriEnv) return invoke('write_text_file', { relativePath, content, createOnly, backup });
  const v = browserVault();
  const all = [...v.markdownFiles, ...v.canvasFiles];
  const found = all.find((f) => f.path === relativePath);
  if (found && createOnly) throw new Error('同名文件已存在，请换一个名称');
  const doc: FileDoc = { path: relativePath, name: relativePath.split('/').pop() || relativePath, content, modified_ms: Date.now() };
  if (relativePath.toLowerCase().endsWith('.md')) {
    const idx = v.markdownFiles.findIndex((f) => f.path === relativePath);
    if (idx >= 0) v.markdownFiles[idx] = doc; else v.markdownFiles.push(doc);
    v.markdownFiles.sort((a, b) => a.path.localeCompare(b.path));
  } else {
    const idx = v.canvasFiles.findIndex((f) => f.path === relativePath);
    if (idx >= 0) v.canvasFiles[idx] = doc; else v.canvasFiles.push(doc);
    v.canvasFiles.sort((a, b) => a.path.localeCompare(b.path));
  }
  saveBrowserVault(v);
  return doc;
}

export async function moveToTrash(relativePath: string): Promise<void> {
  if (isTauriEnv) return invoke('move_to_trash', { relativePath });
  const v = browserVault();
  v.markdownFiles = v.markdownFiles.filter((f) => f.path !== relativePath);
  v.canvasFiles = v.canvasFiles.filter((f) => f.path !== relativePath);
  saveBrowserVault(v);
}

export async function saveSettings(settings: unknown): Promise<void> {
  if (isTauriEnv) return invoke('save_settings', { settings });
  const v = browserVault();
  v.settings = settings as Record<string, unknown>;
  localStorage.setItem(LS_VAULT_KEY, JSON.stringify(v));
}

export async function saveAsset(fileName: string, dataBase64: string): Promise<string> {
  if (isTauriEnv) return invoke('save_asset', { fileName, dataBase64 });
  const map = JSON.parse(localStorage.getItem(LS_ASSET_KEY) || '{}');
  const rel = `assets/${Date.now()}-${fileName.replace(/[\\/]/g, '_')}`;
  map[rel] = dataBase64;
  localStorage.setItem(LS_ASSET_KEY, JSON.stringify(map));
  return rel;
}

export async function readAssetDataUrl(relativePath: string): Promise<string> {
  const ext = relativePath.split('.').pop()?.toLowerCase() || 'png';
  const mime = ext === 'jpg' || ext === 'jpeg' ? 'image/jpeg' : ext === 'svg' ? 'image/svg+xml' : `image/${ext}`;
  if (isTauriEnv) {
    const b64 = await invoke<string>('read_asset_base64', { relativePath });
    return `data:${mime};base64,${b64}`;
  }
  const map = JSON.parse(localStorage.getItem(LS_ASSET_KEY) || '{}');
  return map[relativePath] ? `data:${mime};base64,${map[relativePath]}` : '';
}

export async function writeExportFile(path: string, content: string): Promise<void> {
  if (isTauriEnv) return invoke('write_export_file', { path, content });
  const blob = new Blob([content], { type: path.endsWith('.json') || path.endsWith('.canvas') ? 'application/json;charset=utf-8' : 'text/markdown;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = path.split(/[\\/]/).pop() || 'export.md';
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function readImportFile(path: string): Promise<string> {
  if (isTauriEnv) return invoke('read_import_file', { path });
  const res = await fetch(path);
  return res.text();
}

export async function pickFolder(): Promise<string | null> {
  if (isTauriEnv) {
    const { open } = await import('@tauri-apps/plugin-dialog');
    const result = await open({ directory: true, multiple: false, title: '选择或新建 CardMap 工作区文件夹' });
    return typeof result === 'string' ? result : null;
  }
  const input = prompt('输入工作区名称或路径（浏览器演示模式使用本地存储模拟）：', 'D:/CardMap数据');
  return input?.trim() || null;
}

export async function pickTextFile(extensions: string[]): Promise<{ name: string; content: string } | null> {
  if (isTauriEnv) {
    const { open } = await import('@tauri-apps/plugin-dialog');
    const selected = await open({ multiple: false, filters: [{ name: 'Markdown / Canvas / 文本', extensions }] });
    if (typeof selected !== 'string') return null;
    const content = await invoke<string>('read_import_file', { path: selected });
    return { name: selected.split(/[\\/]/).pop() || '导入文件', content };
  }
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = extensions.map((e) => `.${e}`).join(',');
    input.onchange = async () => {
      const file = input.files?.[0];
      if (!file) return resolve(null);
      resolve({ name: file.name, content: await file.text() });
    };
    input.click();
  });
}

export async function pickImageFile(): Promise<{ name: string; base64: string } | null> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/png,image/jpeg,image/gif,image/webp,image/svg+xml';
    input.onchange = async () => {
      const file = input.files?.[0];
      if (!file) return resolve(null);
      const reader = new FileReader();
      reader.onload = () => {
        const url = String(reader.result || '');
        resolve({ name: file.name, base64: url.split(',')[1] || '' });
      };
      reader.onerror = () => resolve(null);
      reader.readAsDataURL(file);
    };
    input.click();
  });
}

export async function saveFileDialog(defaultName: string, extensions: string[]): Promise<string | null> {
  if (isTauriEnv) {
    const { save } = await import('@tauri-apps/plugin-dialog');
    const result = await save({ defaultPath: defaultName, filters: [{ name: '导出文件', extensions }] });
    return result || null;
  }
  return defaultName;
}

export async function notifySystem(title: string, body: string): Promise<void> {
  if (!isTauriEnv) {
    if ('Notification' in window && Notification.permission === 'granted') new Notification(title, { body });
    return;
  }
  try {
    const mod = await import('@tauri-apps/plugin-notification');
    let granted = await mod.isPermissionGranted();
    if (!granted) granted = (await mod.requestPermission()) === 'granted';
    if (granted) mod.sendNotification({ title, body });
  } catch { /* 通知不可用时静默降级 */ }
}

export async function openInExplorer(path: string): Promise<void> {
  if (isTauriEnv) return invoke('open_in_explorer', { path });
}

export async function openPinWindow(pinKey: string): Promise<void> {
  if (isTauriEnv) {
    await invoke('open_pin_window', { pinKey });
    return;
  }
  window.open(`${location.origin}${location.pathname}?pin=${encodeURIComponent(pinKey)}`, `cardmap-pin-${pinKey}`, 'width=380,height=560');
}

export async function toggleQuickCaptureWindow(): Promise<void> {
  if (isTauriEnv) {
    await invoke('toggle_quick_capture');
    return;
  }
  window.dispatchEvent(new CustomEvent('cardmap-open-quick-capture'));
}

export function listenVaultChanges(handler: () => void): () => void {
  if (!isTauriEnv) {
    window.addEventListener('cardmap-mock-vault', handler);
    window.addEventListener('storage', handler);
    return () => {
      window.removeEventListener('cardmap-mock-vault', handler);
      window.removeEventListener('storage', handler);
    };
  }
  let unlisten: (() => void) | undefined;
  import('@tauri-apps/api/event').then(({ listen }) => listen('vault-changed', handler).then((fn) => { unlisten = fn; }));
  return () => unlisten?.();
}

export function readFileLineCount(content: string): number {
  return splitContentLines(content).length;
}
