mod commands;
mod downloads;
mod memory;
mod paths;
mod playback;
mod state;
mod store;
mod thumbar;
mod tray;
mod windows;

use std::sync::atomic::{AtomicBool, Ordering};

use serde_json::json;
use tauri::{
    AppHandle, Emitter, Manager, Url, WebviewUrl, WebviewWindow, WebviewWindowBuilder, WindowEvent,
};

/// Set once the app is really quitting, so the close handler lets the window go.
pub static QUITTING: AtomicBool = AtomicBool::new(false);

/// Brings the window back: from the tray, or launching SpotyHi again.
pub fn show_main_window(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        if window.is_minimized().unwrap_or(false) {
            let _ = window.unminimize();
        }
        let _ = window.show();
        let _ = window.set_focus();
    }
}

/// The app's own pages: the bundled assets (tauri.localhost on Windows) or the
/// Vite dev server. Everything else a link points at is opened outside.
fn is_app_origin(url: &Url) -> bool {
    match url.host_str() {
        Some(host) => {
            host == "localhost" || host == "127.0.0.1" || host.ends_with("tauri.localhost")
        }
        None => false,
    }
}

fn open_link(app: &AppHandle, url: &str) {
    let state = app.state::<state::AppState>();
    if windows::opens_in_app(url) {
        let _ = windows::open(app, &state.browser_windows, url);
    } else {
        windows::open_externally(url);
    }
}

fn create_main_window(app: &AppHandle) -> tauri::Result<WebviewWindow> {
    let nav_handle = app.clone();
    let shim = include_str!("../../tauri/bridge-shim.js")
        .replace("__SPOTYHI_VERSION__", env!("CARGO_PKG_VERSION"));
    WebviewWindowBuilder::new(app, "main", WebviewUrl::App("index.html".into()))
        .title("SpotyHi")
        .inner_size(1280.0, 820.0)
        .min_inner_size(760.0, 560.0)
        // The page draws its own title bar (windowControls in preload.ts).
        .decorations(false)
        .visible(false)
        // window.spotyhiDesktop, and the bridge relay, exactly as preload.ts
        // defined them - now over Tauri IPC instead of Electron IPC.
        .initialization_script(&shim)
        // Sign-ins open in the app's own browser; every other link in the
        // system's (main.ts's setWindowOpenHandler / will-navigate).
        .on_navigation(move |url| {
            if matches!(url.scheme(), "http" | "https") && !is_app_origin(url) {
                let app = nav_handle.clone();
                let target = url.to_string();
                tauri::async_runtime::spawn(async move { open_link(&app, &target) });
                return false;
            }
            true
        })
        .on_page_load(|window, _payload| {
            let _ = window.show();
        })
        .build()
}

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            show_main_window(app);
        }))
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        .setup(|app| {
            let handle = app.handle().clone();
            let state = state::AppState::load(&handle);
            let settings = state.settings();
            app.manage(state);
            create_main_window(&handle)?;
            tray::setup(&handle, settings.close_to_tray)?;
            thumbar::attach(&handle);
            if let Some(window) = handle.get_webview_window("main") {
                memory::release_memory_while_hidden(window);
            }
            if settings.auto_check_updates {
                let app = handle.clone();
                tauri::async_runtime::spawn(async move { commands::check_on_startup(app).await });
            }
            Ok(())
        })
        .on_window_event(|window, event| match event {
            WindowEvent::CloseRequested { api, .. } => {
                let app = window.app_handle();
                let state = app.state::<state::AppState>();
                if !QUITTING.load(Ordering::SeqCst) && state.settings().close_to_tray {
                    // With the tray on, closing hides the window and the music
                    // keeps playing. (Tauri has no tray balloon, so Windows
                    // does not say where the window went the first time.)
                    api.prevent_close();
                    let _ = window.hide();
                }
            }
            WindowEvent::Resized(_) => {
                if window.label() == "main" {
                    let app = window.app_handle();
                    if let Some(main) = app.get_webview_window("main") {
                        let _ = app.emit(
                            "spotyhi-desktop:window-state",
                            json!({
                                "maximized": main.is_maximized().unwrap_or(false),
                                "fullscreen": main.is_fullscreen().unwrap_or(false),
                            }),
                        );
                    }
                }
            }
            WindowEvent::Destroyed => {
                if window.label() == "main" {
                    // Sign-in windows don't outlive the player.
                    let app = window.app_handle();
                    if let Some(state) = app.try_state::<state::AppState>() {
                        windows::close_all(&state.browser_windows);
                    }
                }
            }
            _ => {}
        })
        .invoke_handler(tauri::generate_handler![
            commands::get_root,
            commands::save_download,
            commands::reveal_download,
            commands::config_get,
            commands::config_set,
            commands::playback_get,
            commands::playback_set,
            commands::playback_save_now,
            commands::storage_get,
            commands::storage_set,
            commands::storage_remove,
            commands::storage_clear,
            commands::settings_get,
            commands::settings_set,
            commands::window_state,
            commands::window_set_fullscreen,
            commands::window_minimize,
            commands::window_maximize,
            commands::window_close,
            commands::thumbar_update,
            commands::open_browser_window,
            commands::browser_windows,
            commands::close_browser_window,
            commands::open_external,
            commands::open_link,
            commands::app_version,
            commands::update_check,
            commands::update_install,
            commands::update_restart,
            commands::cookies_get_all,
            commands::http_fetch,
            commands::tabs_execute,
            commands::tabs_execute_result,
        ])
        .run(tauri::generate_context!())
        .expect("error while running SpotyHi");
}
