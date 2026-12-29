use chrono::Local;
use notify::{Event, EventKind, RecommendedWatcher, RecursiveMode, Watcher};
use parking_lot::Mutex;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::fs::{self, OpenOptions};
use std::io::{Read, Write};
use std::path::{Component, Path, PathBuf};
use std::sync::mpsc;
use std::thread;
use std::time::Duration as StdDuration;
use tauri::{AppHandle, Emitter, Manager};
use walkdir::WalkDir;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FileDoc {
    pub path: String,
    pub name: String,
    pub content: String,
    pub modified_ms: u64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct VaultSnapshot {
    pub root: String,
    pub markdown_files: Vec<FileDoc>,
    pub canvas_files: Vec<FileDoc>,
    pub settings: Value,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LineRangeOp {
    pub start: usize,
    pub end: usize,
    pub expected: Vec<String>,
    pub replacement: Vec<String>,
}

#[derive(Debug, Clone)]
struct LineEntry {
    text: String,
    ending: String,
}

pub struct WorkspaceState {
    pub root: Mutex<Option<PathBuf>>,
    pub write_lock: Mutex<()>,
    watcher: Mutex<Option<RecommendedWatcher>>,
}

impl Default for WorkspaceState {
    fn default() -> Self {
        Self {
            root: Mutex::new(None),
            write_lock: Mutex::new(()),
            watcher: Mutex::new(None),
        }
    }
}

fn parse_entries(bytes: &[u8]) -> Result<(bool, Vec<LineEntry>), String> {
    let has_bom = bytes.starts_with(&[0xEF, 0xBB, 0xBF]);
    let slice = if has_bom { &bytes[3..] } else { bytes };
    let text = std::str::from_utf8(slice).map_err(|_| "文件不是有效的 UTF-8 编码，已停止写入以保护原文".to_string())?;
    let mut entries = Vec::new();
    let mut rest = text;
    while !rest.is_empty() {
        if let Some(pos) = rest.find('\n') {
            let raw_line = &rest[..pos];
            if let Some(line) = raw_line.strip_suffix('\r') {
                entries.push(LineEntry { text: line.to_string(), ending: "\r\n".to_string() });
            } else {
                entries.push(LineEntry { text: raw_line.to_string(), ending: "\n".to_string() });
            }
            rest = &rest[pos + 1..];
        } else {
            entries.push(LineEntry { text: rest.to_string(), ending: String::new() });
            break;
        }
    }
    Ok((has_bom, entries))
}

pub fn apply_line_ops_bytes(input: &[u8], mut ops: Vec<LineRangeOp>) -> Result<Vec<u8>, String> {
    let (has_bom, mut entries) = parse_entries(input)?;
    let default_ending = entries.iter().find(|e| !e.ending.is_empty()).map(|e| e.ending.clone()).unwrap_or_else(|| "\r\n".to_string());

    ops.sort_by(|a, b| b.start.cmp(&a.start).then(b.end.cmp(&a.end)));
    for i in 0..ops.len().saturating_sub(1) {
        let later = &ops[i + 1];
        let earlier = &ops[i];
        // 降序排列：相邻两个区间不得重叠；相邻的插入也拒绝以避免歧义
        if earlier.start < later.end || (earlier.start == later.end && earlier.start == earlier.end) {
            return Err("存在重叠的行修改请求，未写入任何内容".to_string());
        }
    }

    for op in ops {
        if op.start > op.end || op.end > entries.len() || op.expected.len() != op.end - op.start {
            return Err(format!("行号范围无效（{}..{}），文件可能已被外部修改", op.start, op.end));
        }
        for idx in 0..(op.end - op.start) {
            if entries[op.start + idx].text != op.expected[idx] {
                return Err(format!("第 {} 行内容与预期不一致：外部编辑器已修改此处。已停止覆盖，请先重新加载。", op.start + idx + 1));
            }
        }

        let end_had_no_eol = op.end == entries.len() && entries.last().map(|e| e.ending.is_empty()).unwrap_or(true);
        let preferred_ending = entries
            .get(op.start)
            .map(|e| if e.ending.is_empty() { default_ending.clone() } else { e.ending.clone() })
            .or_else(|| op.start.checked_sub(1).and_then(|i| entries.get(i)).map(|e| if e.ending.is_empty() { default_ending.clone() } else { e.ending.clone() }))
            .unwrap_or_else(|| default_ending.clone());

        if op.start == entries.len() && op.start > 0 && entries[op.start - 1].ending.is_empty() {
            entries[op.start - 1].ending = default_ending.clone();
        }

        let mut replacement: Vec<LineEntry> = op.replacement.iter().enumerate().map(|(idx, line)| {
            let ending = if end_had_no_eol && idx == op.replacement.len().saturating_sub(1) {
                String::new()
            } else {
                preferred_ending.clone()
            };
            LineEntry { text: line.clone(), ending }
        }).collect();

        entries.splice(op.start..op.end, replacement.drain(..));
    }

    let mut out = Vec::with_capacity(input.len() + 128);
    if has_bom { out.extend_from_slice(&[0xEF, 0xBB, 0xBF]); }
    for entry in entries {
        out.extend_from_slice(entry.text.as_bytes());
        out.extend_from_slice(entry.ending.as_bytes());
    }
    Ok(out)
}

fn modified_ms(path: &Path) -> u64 {
    fs::metadata(path).ok()
        .and_then(|m| m.modified().ok())
        .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

fn to_rel_string(root: &Path, path: &Path) -> String {
    path.strip_prefix(root).unwrap_or(path).to_string_lossy().replace('\\', "/")
}

pub fn safe_join(root: &Path, relative: &str) -> Result<PathBuf, String> {
    let rel = relative.trim();
    if rel.is_empty() { return Err("文件路径不能为空".to_string()); }
    for component in Path::new(rel).components() {
        match component {
            Component::Normal(_) | Component::CurDir => {}
            _ => return Err(format!("不允许越界路径：{}", relative)),
        }
    }
    Ok(root.join(rel).components().collect::<PathBuf>())
}

fn atomic_write_bytes(path: &Path, bytes: &[u8], backup: bool) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("无法创建目录：{}", e))?;
    }
    if backup && path.exists() {
        for i in (1..5).rev() {
            let src = PathBuf::from(format!("{}.bak{}", path.to_string_lossy(), i));
            let dst = PathBuf::from(format!("{}.bak{}", path.to_string_lossy(), i + 1));
            if src.exists() { let _ = fs::rename(&src, &dst); }
        }
        let bak1 = PathBuf::from(format!("{}.bak1", path.to_string_lossy()));
        fs::copy(path, bak1).map_err(|e| format!("创建备份失败，已取消写入：{}", e))?;
    }

    let file_name = path.file_name().map(|s| s.to_string_lossy().to_string()).unwrap_or_else(|| "data".into());
    let tmp = path.parent().unwrap_or_else(|| Path::new(".")).join(format!(".{}.{}.tmp", file_name, std::process::id()));
    if tmp.exists() { let _ = fs::remove_file(&tmp); }

    let write_result = (|| -> Result<(), String> {
        let mut file = OpenOptions::new().write(true).create_new(true).open(&tmp).map_err(|e| format!("创建临时文件失败：{}", e))?;
        file.write_all(bytes).map_err(|e| format!("写入临时文件失败：{}", e))?;
        file.sync_all().map_err(|e| format!("同步临时文件失败：{}", e))?;
        drop(file);
        let mut last_err = None;
        for attempt in 0..6 {
            match fs::rename(&tmp, path) {
                Ok(_) => return Ok(()),
                Err(e) => { last_err = Some(e); thread::sleep(StdDuration::from_millis(30 * (attempt + 1))); }
            }
        }
        Err(format!("替换文件失败（可能被其他程序占用）：{}", last_err.unwrap()))
    })();

    if write_result.is_err() { let _ = fs::remove_file(&tmp); }
    write_result
}

fn read_doc(root: &Path, path: &Path) -> Result<FileDoc, String> {
    let mut file = fs::File::open(path).map_err(|e| format!("读取文件失败：{}", e))?;
    let mut bytes = Vec::new();
    file.read_to_end(&mut bytes).map_err(|e| format!("读取文件失败：{}", e))?;
    if bytes.len() > 20 * 1024 * 1024 { return Err("单个文本文件超过 20MB，暂不支持在应用内打开".to_string()); }
    let content = String::from_utf8(bytes).map_err(|_| format!("文件编码不是 UTF-8：{}", path.display()))?;
    Ok(FileDoc {
        path: to_rel_string(root, path),
        name: path.file_name().map(|s| s.to_string_lossy().to_string()).unwrap_or_default(),
        content,
        modified_ms: modified_ms(path),
    })
}

fn build_snapshot(root: &Path) -> Result<VaultSnapshot, String> {
    let mut markdown_files = Vec::new();
    let mut canvas_files = Vec::new();
    for entry in WalkDir::new(root).into_iter().filter_entry(|e| {
        let name = e.file_name().to_string_lossy();
        !(e.file_type().is_dir() && matches!(name.as_ref(), ".git" | "node_modules" | "target" | ".cardmap" | ".obsidian"))
    }) {
        let entry = match entry { Ok(e) => e, Err(_) => continue };
        if !entry.file_type().is_file() { continue; }
        let path = entry.path();
        let ext = path.extension().map(|s| s.to_string_lossy().to_ascii_lowercase()).unwrap_or_default();
        if ext == "md" {
            if let Ok(doc) = read_doc(root, path) { markdown_files.push(doc); }
        } else if ext == "canvas" {
            if let Ok(doc) = read_doc(root, path) { canvas_files.push(doc); }
        }
    }
    markdown_files.sort_by(|a, b| a.path.cmp(&b.path));
    canvas_files.sort_by(|a, b| a.path.cmp(&b.path));
    let settings_path = root.join(".cardmap").join("settings.json");
    let settings = fs::read_to_string(settings_path).ok()
        .and_then(|s| serde_json::from_str::<Value>(&s).ok())
        .unwrap_or_else(|| json!({}));
    Ok(VaultSnapshot { root: root.to_string_lossy().to_string(), markdown_files, canvas_files, settings })
}

/// 只初始化干净的目录结构与空收件箱，绝不写入任何示例任务或示例画布。
fn seed_workspace(root: &Path) -> Result<(), String> {
    fs::create_dir_all(root.join("lists")).map_err(|e| e.to_string())?;
    fs::create_dir_all(root.join("boards")).map_err(|e| e.to_string())?;
    fs::create_dir_all(root.join("assets")).map_err(|e| e.to_string())?;
    fs::create_dir_all(root.join(".cardmap")).map_err(|e| e.to_string())?;
    let inbox = root.join("inbox.md");
    if !inbox.exists() {
        atomic_write_bytes(&inbox, "# 收件箱\n\n".as_bytes(), false)?;
    }
    Ok(())
}

fn app_config_path(app: &AppHandle) -> PathBuf {
    app.path().app_config_dir().unwrap_or_else(|_| PathBuf::from(std::env::temp_dir())).join("app-config.json")
}

fn read_last_workspace(app: &AppHandle) -> Option<String> {
    fs::read_to_string(app_config_path(app)).ok()
        .and_then(|s| serde_json::from_str::<Value>(&s).ok())
        .and_then(|v| v.get("lastWorkspace").and_then(|x| x.as_str()).map(|s| s.to_string()))
}

fn save_last_workspace(app: &AppHandle, root: &Path) {
    let path = app_config_path(app);
    if let Some(parent) = path.parent() { let _ = fs::create_dir_all(parent); }
    let value = json!({ "lastWorkspace": root.to_string_lossy() });
    if let Ok(text) = serde_json::to_string_pretty(&value) { let _ = atomic_write_bytes(&path, text.as_bytes(), false); }
}

fn start_watcher(app: &AppHandle, state: &WorkspaceState, root: &Path) -> Result<(), String> {
    let (tx, rx) = mpsc::channel::<()>();
    let mut watcher = notify::recommended_watcher(move |res: notify::Result<Event>| {
        if let Ok(event) = res {
            if !matches!(event.kind, EventKind::Create(_) | EventKind::Modify(_) | EventKind::Remove(_)) { return; }
            let relevant = event.paths.iter().any(|p| {
                let s = p.to_string_lossy();
                if s.contains(".tmp") || s.contains(".bak") || s.contains(".cardmap") { return false; }
                matches!(p.extension().and_then(|e| e.to_str()).map(|e| e.to_ascii_lowercase()).as_deref(), Some("md") | Some("canvas"))
            });
            if relevant { let _ = tx.send(()); }
        }
    }).map_err(|e| format!("无法启动文件监听：{}", e))?;
    watcher.watch(root, RecursiveMode::Recursive).map_err(|e| format!("无法监听工作区：{}", e))?;

    let app_handle = app.clone();
    thread::spawn(move || {
        while rx.recv().is_ok() {
            while rx.recv_timeout(StdDuration::from_millis(320)).is_ok() {}
            let _ = app_handle.emit("vault-changed", ());
        }
    });
    *state.watcher.lock() = Some(watcher);
    Ok(())
}

#[tauri::command]
pub fn startup_info(app: AppHandle) -> Value {
    let docs = std::env::var_os("USERPROFILE").map(|p| PathBuf::from(p).join("Documents")).unwrap_or_else(|| PathBuf::from("Documents"));
    let default_workspace = docs.join("CardMap");
    json!({ "defaultWorkspace": default_workspace.to_string_lossy(), "lastWorkspace": read_last_workspace(&app) })
}

const RUN_KEY: &str = r"HKCU\Software\Microsoft\Windows\CurrentVersion\Run";
const AUTOSTART_VALUE: &str = "CardMap";

#[tauri::command]
pub fn get_autostart() -> Result<bool, String> {
    let (ok, _) = run_reg(&["query", RUN_KEY, "/v", AUTOSTART_VALUE])?;
    Ok(ok)
}

#[tauri::command]
pub fn set_autostart(enabled: bool) -> Result<bool, String> {
    if enabled {
        let exe = std::env::current_exe().map_err(|e| format!("无法获取当前程序路径：{}", e))?;
        let exe_str = exe.to_string_lossy().replace('/', "\\");
        let data = format!("\"{}\" --autostart", exe_str);
        let (ok, msg) = run_reg(&["add", RUN_KEY, "/v", AUTOSTART_VALUE, "/t", "REG_SZ", "/d", &data, "/f"])?;
        if !ok { return Err(format!("写入开机自启失败：{}", msg)); }
    } else {
        // 值不存在时同样视为已关闭
        let _ = run_reg(&["delete", RUN_KEY, "/v", AUTOSTART_VALUE, "/f"])?;
    }
    get_autostart()
}

fn run_reg(args: &[&str]) -> Result<(bool, String), String> {
    let mut cmd = std::process::Command::new("reg.exe");
    cmd.args(args);
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x08000000); // CREATE_NO_WINDOW：后台执行不弹黑框
    }
    let output = cmd.output().map_err(|e| format!("调用 reg.exe 失败：{}", e))?;
    let msg = format!("{}{}", String::from_utf8_lossy(&output.stdout), String::from_utf8_lossy(&output.stderr));
    Ok((output.status.success(), msg.trim().to_string()))
}

#[tauri::command]
pub fn open_workspace(app: AppHandle, state: tauri::State<WorkspaceState>, path: String, force_seed: Option<bool>) -> Result<VaultSnapshot, String> {
    let root = PathBuf::from(path.trim());
    fs::create_dir_all(&root).map_err(|e| format!("无法创建或打开工作区目录：{}", e))?;
    let _ = force_seed; // 兼容旧参数名，但不再注入任何示例数据
    seed_workspace(&root)?;
    fs::create_dir_all(root.join(".cardmap")).map_err(|e| e.to_string())?;
    *state.root.lock() = Some(root.clone());
    start_watcher(&app, &state, &root)?;
    save_last_workspace(&app, &root);
    build_snapshot(&root)
}

#[tauri::command]
pub fn get_vault_snapshot(state: tauri::State<WorkspaceState>) -> Result<VaultSnapshot, String> {
    let root_guard = state.root.lock();
    let root = root_guard.as_ref().ok_or("尚未打开工作区")?;
    build_snapshot(root)
}

#[tauri::command]
pub fn apply_markdown_ops(app: AppHandle, state: tauri::State<WorkspaceState>, relative_path: String, ops: Vec<LineRangeOp>) -> Result<FileDoc, String> {
    let _guard = state.write_lock.lock();
    let root_guard = state.root.lock();
    let root = root_guard.as_ref().ok_or("尚未打开工作区")?;
    let full_path = safe_join(root, &relative_path)?;
    let current = fs::read(&full_path).map_err(|e| format!("无法读取目标清单：{}", e))?;
    let next = apply_line_ops_bytes(&current, ops)?;
    if next != current { atomic_write_bytes(&full_path, &next, true)?; }
    let doc = read_doc(root, &full_path)?;
    let _ = app.emit("vault-changed", ());
    Ok(doc)
}

#[tauri::command]
pub fn write_text_file(app: AppHandle, state: tauri::State<WorkspaceState>, relative_path: String, content: String, create_only: Option<bool>, backup: Option<bool>) -> Result<FileDoc, String> {
    let _guard = state.write_lock.lock();
    let root_guard = state.root.lock();
    let root = root_guard.as_ref().ok_or("尚未打开工作区")?;
    let full_path = safe_join(root, &relative_path)?;
    if create_only.unwrap_or(false) && full_path.exists() { return Err("同名文件已存在，请换一个名称".to_string()); }
    atomic_write_bytes(&full_path, content.as_bytes(), backup.unwrap_or(true))?;
    let doc = read_doc(root, &full_path)?;
    let _ = app.emit("vault-changed", ());
    Ok(doc)
}

#[tauri::command]
pub fn move_to_trash(state: tauri::State<WorkspaceState>, relative_path: String) -> Result<(), String> {
    let _guard = state.write_lock.lock();
    let root_guard = state.root.lock();
    let root = root_guard.as_ref().ok_or("尚未打开工作区")?;
    let full_path = safe_join(root, &relative_path)?;
    if !full_path.exists() { return Ok(()); }
    let trash_dir = root.join(".cardmap").join("trash");
    fs::create_dir_all(&trash_dir).map_err(|e| e.to_string())?;
    let stamp = Local::now().format("%Y%m%d-%H%M%S");
    let file_name = full_path.file_name().map(|s| s.to_string_lossy().to_string()).unwrap_or_else(|| "item".into());
    let dest = trash_dir.join(format!("{}-{}", stamp, file_name));
    fs::rename(&full_path, &dest).map_err(|e| format!("移动到回收目录失败：{}", e))?;
    Ok(())
}

#[tauri::command]
pub fn save_settings(state: tauri::State<WorkspaceState>, settings: Value) -> Result<(), String> {
    let _guard = state.write_lock.lock();
    let root_guard = state.root.lock();
    let root = root_guard.as_ref().ok_or("尚未打开工作区")?;
    let dir = root.join(".cardmap");
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let content = serde_json::to_string_pretty(&settings).map_err(|e| e.to_string())?;
    atomic_write_bytes(&dir.join("settings.json"), content.as_bytes(), false)
}

#[tauri::command]
pub fn save_asset(state: tauri::State<WorkspaceState>, file_name: String, data_base64: String) -> Result<String, String> {
    use base64::Engine;
    let _guard = state.write_lock.lock();
    let root_guard = state.root.lock();
    let root = root_guard.as_ref().ok_or("尚未打开工作区")?;
    let clean_name: String = file_name.chars().filter(|c| c.is_alphanumeric() || matches!(c, '.' | '_' | '-' | '一'..='龥')).collect();
    let clean_name = if clean_name.contains('.') { clean_name } else { format!("{}.png", clean_name) };
    let final_name = format!("{}-{}", Local::now().format("%Y%m%d%H%M%S"), clean_name);
    let mut rel = format!("assets/{}", final_name);
    let mut path = safe_join(root, &rel)?;
    // 同一秒内插入多张同名图片时自动追加序号，绝不互相覆盖
    let stem = path.file_stem().map(|s| s.to_string_lossy().to_string()).unwrap_or_else(|| "img".into());
    let ext = path.extension().map(|s| s.to_string_lossy().to_string()).unwrap_or_else(|| "png".into());
    let mut seq = 1;
    while path.exists() {
        rel = format!("assets/{}-{}.{}", stem, seq, ext);
        path = safe_join(root, &rel)?;
        seq += 1;
    }
    fs::create_dir_all(path.parent().unwrap()).map_err(|e| e.to_string())?;
    let bytes = base64::engine::general_purpose::STANDARD.decode(data_base64).map_err(|e| format!("图片数据解析失败：{}", e))?;
    atomic_write_bytes(&path, &bytes, false)?;
    Ok(rel)
}

#[tauri::command]
pub fn read_asset_base64(state: tauri::State<WorkspaceState>, relative_path: String) -> Result<String, String> {
    use base64::Engine;
    let root_guard = state.root.lock();
    let root = root_guard.as_ref().ok_or("尚未打开工作区")?;
    let path = safe_join(root, &relative_path)?;
    let bytes = fs::read(path).map_err(|e| format!("读取附件失败：{}", e))?;
    Ok(base64::engine::general_purpose::STANDARD.encode(bytes))
}

#[tauri::command]
pub fn write_export_file(path: String, content: String) -> Result<(), String> {
    let target = PathBuf::from(path);
    atomic_write_bytes(&target, content.as_bytes(), true)
}

#[tauri::command]
pub fn read_import_file(path: String) -> Result<String, String> {
    fs::read_to_string(&path).map_err(|e| format!("导入文件读取失败（需为 UTF-8 文本）：{}", e))
}

#[tauri::command]
pub fn open_in_explorer(path: String) {
    #[cfg(target_os = "windows")]
    { let _ = std::process::Command::new("explorer.exe").arg(path).spawn(); }
}

#[tauri::command]
pub async fn open_pin_window(app: AppHandle, pin_key: String) -> Result<String, String> {
    use std::collections::hash_map::DefaultHasher;
    use std::hash::{Hash, Hasher};
    use tauri::{WebviewUrl, WebviewWindowBuilder};
    let mut hasher = DefaultHasher::new();
    pin_key.hash(&mut hasher);
    let label = format!("pin-{:x}", hasher.finish());
    if let Some(win) = app.get_webview_window(&label) {
        let _ = win.show();
        let _ = win.unminimize();
        let _ = win.set_focus();
        return Ok(label);
    }
    let url = format!("index.html?pin={}", urlencoding_simple(&pin_key));
    let existing_pins = app.webview_windows().keys().filter(|k| k.starts_with("pin-")).count();
    let win = WebviewWindowBuilder::new(&app, &label, WebviewUrl::App(url.into()))
        .disable_drag_drop_handler()
        .title("CardMap · 桌面便签")
        .inner_size(368.0, 520.0)
        .min_inner_size(320.0, 120.0)
        .decorations(false)
        .transparent(true)
        .always_on_top(true)
        .skip_taskbar(false)
        .resizable(true)
        .build()
        .map_err(|e| format!("无法创建桌面置顶窗：{}", e))?;

    // 放到主窗靠右上区域并做级联偏移，避免正好压在主窗同一批任务文字上
    if let Some(main) = app.get_webview_window("main") {
        if let (Ok(mp), Ok(ms), Ok(sf)) = (main.outer_position(), main.outer_size(), main.scale_factor()) {
            let scale = sf.max(1.0) as f64;
            let offset = existing_pins as f64 * 28.0;
            let px = mp.x as f64 / scale + ms.width as f64 / scale - 368.0 - 24.0 - offset;
            let py = mp.y as f64 / scale + 64.0 + offset;
            let _ = win.set_position(tauri::Position::Logical(tauri::LogicalPosition::new(px.max(20.0), py.max(20.0))));
        }
    }

    #[cfg(target_os = "windows")]
    apply_pin_acrylic(&win, 0.94)?;
    Ok(label)
}

fn urlencoding_simple(s: &str) -> String {
    s.bytes().map(|b| match b {
        b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' => (b as char).to_string(),
        _ => format!("%{:02X}", b),
    }).collect()
}

#[cfg(target_os = "windows")]
fn apply_pin_acrylic(win: &tauri::WebviewWindow, alpha: f64) -> Result<(), String> {
    use std::ffi::c_void;
    #[repr(C)]
    struct AccentPolicy {
        accent_state: u32,
        accent_flags: u32,
        gradient_color: u32,
        animation_id: u32,
    }
    #[repr(C)]
    struct WinCompAttrData {
        attribute: u32,
        data: *mut AccentPolicy,
        size: u32,
    }
    #[link(name = "kernel32")]
    extern "system" {
        fn GetModuleHandleW(name: *const u16) -> *mut c_void;
        fn GetProcAddress(module: *mut c_void, name: *const u8) -> *mut c_void;
    }
    #[link(name = "dwmapi")]
    extern "system" {
        fn DwmSetWindowAttribute(hwnd: *mut c_void, attr: u32, value: *const c_void, size: u32) -> i32;
    }

    let hwnd = win.hwnd().map_err(|e| format!("获取窗口句柄失败：{}", e))?.0 as *mut c_void;
    let alpha_byte = (alpha.clamp(0.65, 1.0) * 255.0).round() as u32;
    // ABGR: 底色 (252, 252, 255)，由 Windows 合成器对背后内容做真亚克力模糊
    let gradient_color = (alpha_byte << 24) | (255u32 << 16) | (252u32 << 8) | 252u32;
    let mut accent = AccentPolicy {
        accent_state: 4, // ACCENT_ENABLE_ACRYLICBLURBEHIND
        accent_flags: 2,
        gradient_color,
        animation_id: 0,
    };
    let mut data = WinCompAttrData { attribute: 19, data: &mut accent, size: std::mem::size_of::<AccentPolicy>() as u32 };
    let u32_name: Vec<u16> = "user32.dll".encode_utf16().chain(std::iter::once(0)).collect();
    let ok = unsafe {
        let h_user = GetModuleHandleW(u32_name.as_ptr());
        let p_fn = if h_user.is_null() { std::ptr::null_mut() } else { GetProcAddress(h_user, b"SetWindowCompositionAttribute\0".as_ptr()) };
        if p_fn.is_null() {
            return Err("系统缺少 SetWindowCompositionAttribute 接口".into());
        }
        let func: unsafe extern "system" fn(*mut c_void, *mut WinCompAttrData) -> i32 = std::mem::transmute(p_fn);
        func(hwnd, &mut data)
    };
    if ok == 0 {
        return Err("当前系统不支持亚克力窗口材质".into());
    }
    // DWMWA_WINDOW_CORNER_PREFERENCE = 33, DWMWCP_ROUND = 2，让亚克力外框跟随圆角
    let corner: u32 = 2;
    unsafe {
        let _ = DwmSetWindowAttribute(hwnd, 33, &corner as *const u32 as *const c_void, 4);
    }
    Ok(())
}

#[tauri::command]
pub fn set_pin_window_alpha(app: AppHandle, label: String, alpha: f64) -> Result<(), String> {
    let win = app.get_webview_window(&label).ok_or("置顶小窗不存在")?;
    #[cfg(target_os = "windows")]
    {
        apply_pin_acrylic(&win, alpha)?;
    }
    #[cfg(not(target_os = "windows"))]
    let _ = (win, alpha);
    Ok(())
}

#[tauri::command]
pub async fn toggle_quick_capture(app: AppHandle) -> Result<(), String> {
    use tauri::{WebviewUrl, WebviewWindowBuilder};
    if let Some(win) = app.get_webview_window("quick-capture") {
        if win.is_visible().unwrap_or(false) {
            let _ = win.hide();
        } else {
            let _ = win.center();
            let _ = win.show();
            let _ = win.set_focus();
            let _ = app.emit_to("quick-capture", "quick-capture-focus", ());
        }
        return Ok(());
    }
    WebviewWindowBuilder::new(&app, "quick-capture", WebviewUrl::App("index.html?quick=1".into()))
        .disable_drag_drop_handler()
        .title("快速捕获")
        .inner_size(640.0, 124.0)
        .decorations(false)
        .transparent(true)
        .always_on_top(true)
        .skip_taskbar(true)
        .resizable(false)
        .center()
        .focused(true)
        .build()
        .map_err(|e| format!("无法打开快速捕获窗：{}", e))?;
    Ok(())
}

pub fn ensure_main_window(app: &AppHandle) -> Result<(), String> {
    if let Some(main) = app.get_webview_window("main") {
        let _ = main.show();
        let _ = main.unminimize();
        let _ = main.set_focus();
        return Ok(());
    }
    let win = tauri::WebviewWindowBuilder::new(app, "main", tauri::WebviewUrl::App("index.html".into()))
        .title("CardMap · 卡片待办与思维导图")
        .inner_size(1380.0, 880.0)
        .min_inner_size(1024.0, 680.0)
        .resizable(true)
        .center()
        .disable_drag_drop_handler()
        .build()
        .map_err(|e| format!("无法重新打开主窗口：{}", e))?;
    let _ = win.show();
    let _ = win.set_focus();
    Ok(())
}

#[tauri::command]
pub async fn open_main_window(app: AppHandle) -> Result<(), String> {
    ensure_main_window(&app)
}

pub fn handle_window_event(window: &tauri::Window, event: &tauri::WindowEvent) {
    let label = window.label();
    if label == "quick-capture" {
        if let tauri::WindowEvent::Focused(false) = event {
            if let Some(w) = window.app_handle().get_webview_window("quick-capture") {
                let _ = w.hide();
            }
        }
    } else if label == "main" {
        // 主窗点关闭只把主窗隐藏到托盘，绝不触碰任何桌面便签窗口
        if let tauri::WindowEvent::CloseRequested { api, .. } = event {
            api.prevent_close();
            let _ = window.hide();
        }
    } else if label.starts_with("pin-") {
        // 便签关闭请求：不拦截、不唤起主窗、不隐藏或关闭其他便签，由系统正常销毁当前这一扇便签
        if let tauri::WindowEvent::CloseRequested { .. } = event {
            // 保持完全默认关闭行为；防退出由 app.run 的 ExitRequested(code=None) 保护
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn s(lines: &str) -> Vec<u8> { lines.as_bytes().to_vec() }

    #[test]
    fn replaces_only_target_crlf_line_and_keeps_user_section() {
        let input = s("# 工作\r\n\r\n- [ ] 写 CardMap 开发文档 📅2026-12-25 ⏫ #文档 ^t-8f3a  \r\n- [ ] 手工插字段 #标签 ^t-1234  ⏫ 📅2026-12-30\r\n\r\n## 备注\r\n用户自己写的段落，不能动。\r\n");
        let ops = vec![LineRangeOp { start: 2, end: 3, expected: vec!["- [ ] 写 CardMap 开发文档 📅2026-12-25 ⏫ #文档 ^t-8f3a  ".into()], replacement: vec!["- [/] 写 CardMap 开发文档 📅2026-12-25 ⏫ #文档 ^t-8f3a  ".into()] }];
        let out = String::from_utf8(apply_line_ops_bytes(&input, ops).unwrap()).unwrap();
        assert_eq!(out, "# 工作\r\n\r\n- [/] 写 CardMap 开发文档 📅2026-12-25 ⏫ #文档 ^t-8f3a  \r\n- [ ] 手工插字段 #标签 ^t-1234  ⏫ 📅2026-12-30\r\n\r\n## 备注\r\n用户自己写的段落，不能动。\r\n");
    }

    #[test]
    fn rejects_stale_expected_line() {
        let input = s("- [ ] A ^t-0001\n");
        let ops = vec![LineRangeOp { start: 0, end: 1, expected: vec!["- [ ] 旧内容".into()], replacement: vec!["- [x] 新".into()] }];
        assert!(apply_line_ops_bytes(&input, ops).is_err());
    }

    #[test]
    fn preserves_bom_lf_no_trailing_newline_and_multi_line_notes() {
        let mut input = vec![0xEF, 0xBB, 0xBF];
        input.extend_from_slice(b"# T\n- [ ] \xE4\xB8\xAD ^t-aa01\n  > old\n## End");
        let ops = vec![LineRangeOp { start: 1, end: 3, expected: vec!["- [ ] 中 ^t-aa01".into(), "  > old".into()], replacement: vec!["- [x] 中 ✅2026-12-24 ^t-aa01".into(), "  > 第一行".into(), "  > 第二行".into()] }];
        let out = String::from_utf8(apply_line_ops_bytes(&input, ops).unwrap()).unwrap();
        assert!(out.starts_with('\u{feff}'));
        assert_eq!(out, "\u{feff}# T\n- [x] 中 ✅2026-12-24 ^t-aa01\n  > 第一行\n  > 第二行\n## End");
    }
}
