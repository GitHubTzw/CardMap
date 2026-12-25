//! Windows 全局 Alt+Space 原生低级键盘钩子。
//! Windows 将 Alt+Space 保留给系统窗口菜单，普通 RegisterHotKey 常常失败；
//! 这里与 PowerToys Run 采用同样的 WH_KEYBOARD_LL 方案，仅拦截裸 Alt+Space，
//! 钩子回调内只做原子判定与投递线程消息，所有窗口操作均异步执行。
#![cfg(target_os = "windows")]

use std::sync::atomic::{AtomicBool, AtomicU32, Ordering};
use std::sync::{mpsc, OnceLock};
use std::time::Duration;
use tauri::AppHandle;
use windows_sys::Win32::Foundation::{LPARAM, LRESULT, WPARAM};
use windows_sys::Win32::System::LibraryLoader::GetModuleHandleW;
use windows_sys::Win32::System::Threading::GetCurrentThreadId;
use windows_sys::Win32::UI::Input::KeyboardAndMouse::{
    GetAsyncKeyState, VK_CONTROL, VK_LWIN, VK_MENU, VK_RCONTROL, VK_RWIN, VK_SPACE,
};
use windows_sys::Win32::UI::WindowsAndMessaging::{
    CallNextHookEx, DispatchMessageW, GetMessageW, PostThreadMessageW, SetWindowsHookExW,
    TranslateMessage, UnhookWindowsHookEx, KBDLLHOOKSTRUCT, MSG, WH_KEYBOARD_LL, WM_APP,
    WM_KEYDOWN, WM_KEYUP, WM_QUIT, WM_SYSKEYDOWN, WM_SYSKEYUP, HC_ACTION, LLKHF_ALTDOWN,
};

const WM_TRIGGER_ALT_SPACE: u32 = WM_APP + 1;

static APP: OnceLock<AppHandle> = OnceLock::new();
static THREAD_ID: AtomicU32 = AtomicU32::new(0);
static CONSUMING_SPACE: AtomicBool = AtomicBool::new(false);
static ACTIVE: AtomicBool = AtomicBool::new(false);

#[inline]
fn key_down(vk: u16) -> bool {
    unsafe { GetAsyncKeyState(vk as i32) as u16 & 0x8000 != 0 }
}

unsafe extern "system" fn hook_proc(code: i32, wparam: WPARAM, lparam: LPARAM) -> LRESULT {
    if code == HC_ACTION as i32 && lparam != 0 {
        let kb = &*(lparam as *const KBDLLHOOKSTRUCT);
        if kb.vkCode == VK_SPACE as u32 {
            let message = wparam as u32;
            let is_down = message == WM_KEYDOWN || message == WM_SYSKEYDOWN;
            let is_up = message == WM_KEYUP || message == WM_SYSKEYUP;
            let alt_down = (kb.flags & LLKHF_ALTDOWN) != 0 || key_down(VK_MENU);
            let ctrl_down = key_down(VK_CONTROL) || key_down(VK_RCONTROL);
            let win_down = key_down(VK_LWIN) || key_down(VK_RWIN);

            if is_down && alt_down && !ctrl_down && !win_down {
                if !CONSUMING_SPACE.swap(true, Ordering::SeqCst) {
                    let tid = THREAD_ID.load(Ordering::Relaxed);
                    if tid != 0 {
                        PostThreadMessageW(tid, WM_TRIGGER_ALT_SPACE, 0, 0);
                    }
                }
                // 吞掉按键，阻止系统菜单弹出或把空格送进前台输入框。
                return 1;
            }
            if is_up && CONSUMING_SPACE.load(Ordering::SeqCst) {
                CONSUMING_SPACE.store(false, Ordering::SeqCst);
                return 1;
            }
        }
    }
    CallNextHookEx(std::ptr::null_mut(), code, wparam, lparam)
}

pub fn start(app: AppHandle) -> bool {
    if ACTIVE.load(Ordering::SeqCst) {
        return true;
    }
    let _ = APP.set(app);
    let (tx, rx) = mpsc::sync_channel::<bool>(1);

    let spawned = std::thread::Builder::new()
        .name("cardmap-alt-space-hook".into())
        .spawn(move || unsafe {
            let tid = GetCurrentThreadId();
            THREAD_ID.store(tid, Ordering::SeqCst);
            let hmod = GetModuleHandleW(std::ptr::null()) as windows_sys::Win32::Foundation::HINSTANCE;
            let hook = SetWindowsHookExW(WH_KEYBOARD_LL, Some(hook_proc), hmod, 0);
            if hook.is_null() {
                ACTIVE.store(false, Ordering::SeqCst);
                let _ = tx.send(false);
                return;
            }
            ACTIVE.store(true, Ordering::SeqCst);
            let _ = tx.send(true);

            let mut msg: MSG = std::mem::zeroed();
            loop {
                let ret = GetMessageW(&mut msg, std::ptr::null_mut(), 0, 0);
                if ret <= 0 {
                    break;
                }
                if msg.message == WM_TRIGGER_ALT_SPACE {
                    if let Some(app_handle) = APP.get().cloned() {
                        tauri::async_runtime::spawn(async move {
                            if let Err(e) = crate::vault::toggle_quick_capture(app_handle).await {
                                eprintln!("Alt+Space toggle quick capture failed: {e}");
                            }
                        });
                    }
                } else {
                    TranslateMessage(&msg);
                    DispatchMessageW(&msg);
                }
            }
            UnhookWindowsHookEx(hook);
            ACTIVE.store(false, Ordering::SeqCst);
            THREAD_ID.store(0, Ordering::SeqCst);
        });
    if spawned.is_err() {
        return false;
    }

    rx.recv_timeout(Duration::from_secs(3)).unwrap_or(false)
}

pub fn stop() {
    let tid = THREAD_ID.load(Ordering::SeqCst);
    if tid != 0 {
        unsafe {
            PostThreadMessageW(tid, WM_QUIT, 0, 0);
        }
    }
}

#[tauri::command]
pub fn alt_space_hook_active() -> bool {
    ACTIVE.load(Ordering::SeqCst)
}
