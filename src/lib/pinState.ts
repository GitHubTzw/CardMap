export interface SavedPinRecord {
  pinKey: string;       // 窗口唯一身份（URL 中的 ?pin= 值，与 Rust 窗口 label 一一对应）
  selected?: string;    // 下拉框当前选中的清单
  paperIdx?: number;    // 纸色索引
  alwaysTop?: boolean;  // 是否置顶
  autoHide?: boolean;   // 鼠标移出自动收缩开关
  slim?: boolean;       // 手动标题速览模式
  x?: number;           // 窗口左上角逻辑坐标
  y?: number;
  w?: number;           // 窗口逻辑宽高（完整展开态尺寸）
  h?: number;
  updatedAt?: number;
  open?: boolean;         // 当前是否处于钉在桌面的打开状态（点 X 关闭后记为 false，不再随开机自动弹出）
}

function storageKey(root: string): string {
  return `cardmap.desktopPins.v1:${root || 'default'}`;
}

export function readSavedPins(root: string): SavedPinRecord[] {
  try {
    const raw = localStorage.getItem(storageKey(root));
    if (!raw) return [];
    const arr = JSON.parse(raw);
    if (!Array.isArray(arr)) return [];
    return arr.filter((x): x is SavedPinRecord => Boolean(x && typeof x === 'object' && typeof x.pinKey === 'string' && x.pinKey.length > 0));
  } catch {
    return [];
  }
}

export function writeSavedPins(root: string, list: SavedPinRecord[]): void {
  try {
    localStorage.setItem(storageKey(root), JSON.stringify(list));
  } catch { /* 忽略存储配额异常 */ }
}

export function upsertPinState(root: string, pinKey: string, patch: Partial<Omit<SavedPinRecord, 'pinKey'>>): void {
  if (!root || !pinKey) return;
  const list = readSavedPins(root);
  const idx = list.findIndex((p) => p.pinKey === pinKey);
  const next: SavedPinRecord = idx >= 0
    ? { ...list[idx], ...patch, pinKey, updatedAt: Date.now() }
    : { pinKey, ...patch, updatedAt: Date.now() };
  if (idx >= 0) list[idx] = next; else list.push(next);
  writeSavedPins(root, list);
}

export function removeSavedPin(root: string, pinKey: string): void {
  if (!root || !pinKey) return;
  const list = readSavedPins(root);
  const next = list.filter((p) => p.pinKey !== pinKey);
  if (next.length !== list.length) writeSavedPins(root, next);
}
