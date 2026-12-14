//! The IPC the page's `window.bitchordDesktop` (bridge-shim.js) calls: the
//! same channels preload.ts exposed in the Electron build.

use serde_json::{json, Map, Value};
use tauri::{AppHandle, Manager, State};

use crate::state::AppState;

#[tauri::command]
pub fn get_root(app: AppHandle) -> Option<String> {
    crate::paths::ensure_app_folders(&app)
        .ok()
        .map(|path| path.to_string_lossy().into_owned())
}

#[tauri::command]
pub fn save_download(
    app: AppHandle,
    name: String,
    extension: String,
    bytes: Vec<u8>,
) -> Option<String> {
    crate::downloads::save(&app, &name, &extension, &bytes)
}

#[tauri::command]
pub fn reveal_download(app: AppHandle, path: Option<String>) -> bool {
    crate::downloads::reveal(&app, path.as_deref())
}

#[tauri::command]
pub fn config_get(state: State<'_, AppState>) -> Value {
    Value::Object(state.config.get())
}

#[tauri::command]
pub fn config_set(state: State<'_, AppState>, patch: Value) -> Value {
    if let Some(patch) = patch.as_object() {
        state.config.set(patch.clone());
    }
    Value::Object(state.config.get())
}

#[tauri::command]
pub fn playback_get(state: State<'_, AppState>) -> Option<Value> {
    state.playback.get()
}

#[tauri::command]
pub fn playback_set(state: State<'_, AppState>, value: Value) -> Option<Value> {
    state.playback.set(&value)
}

#[tauri::command]
pub fn playback_save_now(state: State<'_, AppState>, value: Value) {
    state.playback.save_now(&value);
}

#[tauri::command]
pub fn storage_get(state: State<'_, AppState>, keys: Option<Value>) -> Value {
    Value::Object(state.storage.get(keys.as_ref()))
}

#[tauri::command]
pub fn storage_set(state: State<'_, AppState>, items: Map<String, Value>) {
    state.storage.set(items);
}

#[tauri::command]
pub fn storage_remove(state: State<'_, AppState>, keys: Vec<String>) {
    state.storage.remove(&keys);
}

#[tauri::command]
pub fn storage_clear(state: State<'_, AppState>) {
    state.storage.clear();
}

#[tauri::command]
pub fn settings_get(state: State<'_, AppState>) -> Value {
    json!({ "closeToTray": state.settings().close_to_tray })
}

#[tauri::command]
pub fn settings_set(app: AppHandle, state: State<'_, AppState>, change: Value) -> Value {
    let current = state.update_settings(&change);
    crate::tray::set_visible(&app, current.close_to_tray);
    json!({ "closeToTray": current.close_to_tray })
}

#[tauri::command]
pub fn window_state(app: AppHandle) -> Value {
    let window = app.get_webview_window("main");
    let maximized = window
        .as_ref()
        .and_then(|w| w.is_maximized().ok())
        .unwrap_or(false);
    let fullscreen = window
        .as_ref()
        .and_then(|w| w.is_fullscreen().ok())
        .unwrap_or(false);
    json!({ "maximized": maximized, "fullscreen": fullscreen })
}

#[tauri::command]
pub fn window_set_fullscreen(app: AppHandle, on: bool) -> bool {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.set_fullscreen(on);
        return window.is_fullscreen().unwrap_or(on);
    }
    false
}

#[tauri::command]
pub fn window_minimize(app: AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.minimize();
    }
}

#[tauri::command]
pub fn window_maximize(app: AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        if window.is_maximized().unwrap_or(false) {
            let _ = window.unmaximize();
        } else {
            let _ = window.maximize();
        }
    }
}

#[tauri::command]
pub fn window_close(app: AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.close();
    }
}

#[tauri::command]
pub fn thumbar_update(value: Value) {
    crate::thumbar::update(&value);
}

#[tauri::command]
pub fn open_browser_window(app: AppHandle, state: State<'_, AppState>, url: String) -> Option<u32> {
    crate::windows::open(&app, &state.browser_windows, &url)
}

#[tauri::command]
pub fn browser_windows(state: State<'_, AppState>) -> Vec<Value> {
    crate::windows::list(&state.browser_windows)
}

#[tauri::command]
pub fn close_browser_window(state: State<'_, AppState>, id: u32) {
    crate::windows::close(&state.browser_windows, id);
}

#[tauri::command]
pub fn open_external(url: String) {
    crate::windows::open_externally(&url);
}

#[tauri::command]
pub fn open_link(app: AppHandle, url: String) {
    if crate::windows::opens_in_app(&url) {
        let state = app.state::<AppState>();
        let _ = crate::windows::open(&app, &state.browser_windows, &url);
    } else {
        crate::windows::open_externally(&url);
    }
}
