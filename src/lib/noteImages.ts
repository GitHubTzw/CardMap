import { readAssetDataUrl, saveAsset } from './backend';

const IMAGE_EXTS = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'svg']);

export function isImageFile(file: File): boolean {
  if (file.type && file.type.startsWith('image/')) return true;
  const ext = file.name.split('.').pop()?.toLowerCase() || '';
  return IMAGE_EXTS.has(ext);
}

function readBlobAsBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const url = String(reader.result || '');
      resolve(url.includes(',') ? url.split(',')[1] : url);
    };
    reader.onerror = () => reject(reader.error || new Error('读取图片失败'));
    reader.readAsDataURL(blob);
  });
}

/** 从剪贴板 DataTransferItem 中取图片 File（截图工具粘贴时名字可能为空或重复，补一个默认名）。 */
export function filesFromClipboardData(dt: DataTransfer | null): File[] {
  if (!dt) return [];
  const out: File[] = [];
  const items = Array.from(dt.items || []);
  for (const item of items) {
    if (item.kind === 'file' && item.type.startsWith('image/')) {
      const f = item.getAsFile();
      if (f) out.push(f);
    }
  }
  if (!out.length && dt.files?.length) {
    for (const f of Array.from(dt.files)) if (isImageFile(f)) out.push(f);
  }
  return out.map((f, idx) => (f.name ? f : new File([f], `paste-${idx + 1}.png`, { type: f.type || 'image/png' })));
}

export interface SavedImageRef { rel: string; alt: string; dataUrl?: string }

/** 把图片二进制保存到当前工作区的本地 assets/ 文件夹，绝不走网络上传。 */
export async function saveImageFilesLocally(files: File[]): Promise<SavedImageRef[]> {
  const result: SavedImageRef[] = [];
  for (const f of files) {
    const name = f.name || 'paste.png';
    const base64 = await readBlobAsBase64(f);
    if (!base64) continue;
    const rel = await saveAsset(name, base64);
    const rawAlt = (name.split(/[\\/]/).pop() || '图片').replace(/\.[^.]+$/, '').replace(/[\[\]()]/g, '').trim();
    const mime = f.type && f.type.startsWith('image/') ? f.type : (name.toLowerCase().endsWith('.jpg') || name.toLowerCase().endsWith('.jpeg') ? 'image/jpeg' : 'image/png');
    result.push({ rel, alt: rawAlt || '图片', dataUrl: `data:${mime};base64,${base64}` });
  }
  return result;
}

/** 在 textarea 选区位置插入一段或多段图片 Markdown，返回新文本和光标位置。 */
export function insertImageSnippet(
  value: string,
  selectionStart: number | null | undefined,
  selectionEnd: number | null | undefined,
  items: SavedImageRef[],
): { next: string; caret: number } {
  if (!items.length) return { next: value, caret: selectionStart ?? value.length };
  const s = Math.max(0, Math.min(value.length, selectionStart ?? value.length));
  const e = Math.max(s, Math.min(value.length, selectionEnd ?? s));
  const before = value.slice(0, s);
  const after = value.slice(e);
  const snippet = items.map((it) => `![${it.alt}](${it.rel})`).join('\n');
  const prefix = before && !before.endsWith('\n') ? '\n' : '';
  const suffix = after && !after.startsWith('\n') ? '\n' : '';
  const inserted = prefix + snippet + suffix;
  return { next: before + inserted + after, caret: before.length + inserted.length };
}

const assetUrlCache = new Map<string, Promise<string>>();

function loadLocalAssetCached(rel: string): Promise<string> {
  let p = assetUrlCache.get(rel);
  if (!p) {
    p = readAssetDataUrl(rel).catch((err) => {
      assetUrlCache.delete(rel);
      throw err;
    });
    assetUrlCache.set(rel, p);
  }
  return p;
}

/** 把渲染后的 HTML 中指向工作区相对路径的图片（如 assets/xxx.png）替换为本地 data URL。 */
export async function resolveMarkdownImageSources(html: string): Promise<string> {
  if (!html.includes('<img')) return html;
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const imgs = Array.from(doc.querySelectorAll('img.md-image'));
  await Promise.all(imgs.map(async (img) => {
    const src = (img.getAttribute('src') || '').trim();
    if (!src || /^data:/i.test(src) || /^https?:\/\//i.test(src)) return;
    try {
      const dataUrl = await loadLocalAssetCached(src);
      if (dataUrl) { img.setAttribute('data-md-src', src); img.setAttribute('src', dataUrl); }
      else throw new Error('empty');
    } catch {
      const span = doc.createElement('span');
      span.className = 'md-image-missing';
      span.textContent = `[图片文件未找到：${src}]`;
      img.replaceWith(span);
    }
  }));
  return doc.body.innerHTML;
}
