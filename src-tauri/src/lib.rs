mod hotkey;
mod vault;

use tauri::menu::{MenuBuilder, MenuItemBuilder};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{Emitter, Manager};use vault::WorkspaceState;

pub fn run() {
    let builder = tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            let _ = vault::ensure_main_window(app);
        }))
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .plugin(tauri_plugin_notification::init())
        .manage(WorkspaceState::default())
        .setup(|app| {
            hotkey::start(app.handle().clone());
            let show = MenuItemBuilder::with_id("show", "显示主窗口").build(app)?;
            let quick = MenuItemBuilder::with_id("quick", "快速捕获到收件箱").build(app)?;
            let pin = MenuItemBuilder::with_id("pin", "打开桌面便签").build(app)?;
            let show_pins = MenuItemBuilder::with_id("show-pins", "显示全部桌面便签").build(app)?;
            let close_main = MenuItemBuilder::with_id("close-main", "仅关闭主窗口（保留桌面便签）").build(app)?;
            let quit = MenuItemBuilder::with_id("quit", "退出 CardMap（主窗与全部便签一起退出）").build(app)?;
            let menu = MenuBuilder::new(app).items(&[&show, &quick, &pin, &show_pins, &close_main]).separator().item(&quit).build()?;
            let mut tray = TrayIconBuilder::new()
                .menu(&menu)
                .tooltip("CardMap · 卡片待办")
                .on_menu_event(|app, event| match event.id.as_ref() {
                    "show" => { let _ = vault::ensure_main_window(app); }
                    "close-main" => {
                        if let Some(w) = app.get_webview_window("main") { let _ = w.hide(); }
                    }
                    "quick" => {
                        let handle = app.clone();
                        tauri::async_runtime::spawn(async move { let _ = vault::toggle_quick_capture(handle).await; });
                    }
                    "pin" => {
                        let handle = app.clone();
                        tauri::async_runtime::spawn(async move { let _ = vault::open_pin_window(handle, "all".into()).await; });
                    }
                    "show-pins" => {
                        let _ = app.emit("cardmap-tray-show-pins", ());
                    }
                    "quit" => app.exit(0),
                    _ => {}
                })
                .on_tray_icon_event(|tray, event| {
                    if let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. } = event {
                        let _ = vault::ensure_main_window(tray.app_handle());
                    }
                });
            if let Some(icon) = app.default_window_icon() { tray = tray.icon(icon.clone()); }
            let _tray = tray.build(app)?;
            // 开机自启携带 --autostart 时静默隐藏主窗到系统托盘，不弹窗抢焦点；双击图标仍可正常打开
            if std::env::args().any(|a| a == "--autostart") {
                if let Some(main_win) = app.get_webview_window("main") {
                    let _ = main_win.hide();
                }
            }
            Ok(())
        })
        .on_window_event(|window, event| vault::handle_window_event(window, event))
        .invoke_handler(tauri::generate_handler![
            vault::startup_info,
            vault::get_autostart,
            vault::set_autostart,
            vault::open_workspace,
            vault::get_vault_snapshot,
            vault::apply_markdown_ops,
            vault::write_text_file,
            vault::move_to_trash,
            vault::save_settings,
            vault::save_asset,
            vault::read_asset_base64,
            vault::write_export_file,
            vault::read_import_file,
            vault::open_in_explorer,
            vault::open_pin_window,
            vault::open_main_window,
            vault::set_pin_window_alpha,
            vault::toggle_quick_capture,
            hotkey::alt_space_hook_active,
        ]);
    let app = builder
        .build(tauri::generate_context!())
        .expect("error while building tauri application");
    app.run(|_app, event| {
        match event {
            // 仅当没有任何窗口因关闭而触发自动退出（code=None）时拦截退出，保证托盘/其余窗口继续存活；
            // 托盘「退出 CardMap（一起退出）」走 app.exit(0) 带明确退出码，绝不被拦截。
            tauri::RunEvent::ExitRequested { code, ref api, .. } => {
                if code.is_none() {
                    api.prevent_exit();
                }
            }
            tauri::RunEvent::Exit => hotkey::stop(),
            _ => {}
        }
    });
}
