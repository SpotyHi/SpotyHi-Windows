//! The IPC the page's `window.spotyhiDesktop` (bridge-shim.js) calls: the
//! same channels preload.ts exposed in the Electron build.

use serde_json::{json, Map, Value};
use tauri::{AppHandle, Emitter, Manager, State};
use tauri_plugin_updater::UpdaterExt;

use crate::state::AppState;

/// What the Settings page shows about a found update.
#[derive(Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateInfo {
    pub version: String,
    pub current_version: String,
    pub body: Option<String>,
}

fn info_of(update: &tauri_plugin_updater::Update) -> UpdateInfo {
    UpdateInfo {
        version: update.version.clone(),
        current_version: update.current_version.clone(),
        body: update.body.clone(),
    }
}

#[tauri::command]
pub fn app_version() -> String {
    env!("CARGO_PKG_VERSION").to_string()
}

/// Asks GitHub Releases (the endpoint in tauri.conf.json) for a newer version.
#[tauri::command]
pub async fn update_check(app: AppHandle) -> Result<Option<UpdateInfo>, String> {
    let updater = app.updater().map_err(|error| error.to_string())?;
    let update = updater.check().await.map_err(|error| error.to_string())?;
    Ok(update.as_ref().map(info_of))
}

/// Downloads the newer release's installer, verifies its signature and runs it.
#[tauri::command]
pub async fn update_install(app: AppHandle) -> Result<(), String> {
    let updater = app.updater().map_err(|error| error.to_string())?;
    let Some(update) = updater.check().await.map_err(|error| error.to_string())? else {
        return Ok(());
    };
    update
        .download_and_install(|_chunk, _total| {}, || {})
        .await
        .map_err(|error| error.to_string())
}

/// The installer has run: start the new version.
#[tauri::command]
pub fn update_restart(app: AppHandle) {
    app.restart();
}

/// On launch, when "Automatically check for updates" is on: tell the page if
/// a newer release exists.
pub async fn check_on_startup(app: AppHandle) {
    if let Ok(updater) = app.updater() {
        if let Ok(Some(update)) = updater.check().await {
            let _ = app.emit("spotyhi-updates:available", info_of(&update));
        }
    }
}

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
    let settings = state.settings();
    json!({ "closeToTray": settings.close_to_tray, "autoCheckUpdates": settings.auto_check_updates })
}

#[tauri::command]
pub fn settings_set(app: AppHandle, state: State<'_, AppState>, change: Value) -> Value {
    let current = state.update_settings(&change);
    crate::tray::set_visible(&app, current.close_to_tray);
    json!({ "closeToTray": current.close_to_tray, "autoCheckUpdates": current.auto_check_updates })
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

// ---- The bridge worker's browser APIs -------------------------------------

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CookieJson {
    pub name: String,
    pub value: String,
    pub domain: String,
    pub host_only: bool,
    pub path: String,
    pub secure: bool,
    pub http_only: bool,
    pub same_site: String,
    pub session: bool,
    pub expiration_date: Option<f64>,
    pub store_id: String,
}

/// `browser.cookies.getAll`: the app session's cookies for a URL, which is
/// what the sign-in windows and the player share.
#[tauri::command]
pub fn cookies_get_all(app: AppHandle, url: String, name: Option<String>) -> Vec<CookieJson> {
    let Some(window) = app.get_webview_window("main") else {
        return Vec::new();
    };
    let Ok(parsed) = tauri::Url::parse(&url) else {
        return Vec::new();
    };
    let Ok(cookies) = window.cookies_for_url(parsed) else {
        return Vec::new();
    };
    cookies
        .iter()
        .filter(|cookie| {
            name.as_deref()
                .map_or(true, |wanted| cookie.name() == wanted)
        })
        .map(|cookie| {
            let same_site = match cookie.same_site() {
                Some(cookie::SameSite::None) => "no_restriction",
                Some(cookie::SameSite::Lax) => "lax",
                Some(cookie::SameSite::Strict) => "strict",
                None => "unspecified",
            };
            let expiration = cookie
                .expires_datetime()
                .map(|date| date.unix_timestamp() as f64);
            CookieJson {
                name: cookie.name().to_string(),
                value: cookie.value().to_string(),
                domain: cookie.domain().unwrap_or_default().to_string(),
                host_only: false,
                path: cookie.path().unwrap_or("/").to_string(),
                secure: cookie.secure().unwrap_or(false),
                http_only: cookie.http_only().unwrap_or(false),
                same_site: same_site.to_string(),
                session: expiration.is_none(),
                expiration_date: expiration,
                store_id: "0".to_string(),
            }
        })
        .collect()
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FetchResponse {
    pub status: u16,
    pub status_text: String,
    pub headers: std::collections::HashMap<String, String>,
    pub body: String,
    /// True when the body is base64 (it wasn't UTF-8, e.g. an image).
    pub body_base64: bool,
    pub url: String,
}

/// The bridge worker's `fetch`, made from Rust so no CORS applies and the
/// app session's cookies go along - the Electron build used the session's
/// network stack for the same reason.
#[tauri::command]
pub async fn http_fetch(
    app: AppHandle,
    url: String,
    method: String,
    headers: std::collections::HashMap<String, String>,
    body: Option<String>,
) -> Result<FetchResponse, String> {
    use base64::Engine as _;

    let client = reqwest::Client::builder()
        .user_agent("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36")
        .build()
        .map_err(|error| error.to_string())?;
    let method =
        reqwest::Method::from_bytes(method.as_bytes()).map_err(|error| error.to_string())?;
    let mut request = client.request(method, &url);

    if let (Some(window), Ok(parsed)) = (app.get_webview_window("main"), tauri::Url::parse(&url)) {
        if let Ok(cookies) = window.cookies_for_url(parsed) {
            let header = cookies
                .iter()
                .map(|cookie| format!("{}={}", cookie.name(), cookie.value()))
                .collect::<Vec<_>>()
                .join("; ");
            if !header.is_empty() {
                request = request.header(reqwest::header::COOKIE, header);
            }
        }
    }
    for (name, value) in headers {
        request = request.header(name, value);
    }
    if let Some(body) = body {
        request = request.body(body);
    }

    let response = request.send().await.map_err(|error| error.to_string())?;
    let status = response.status();
    let final_url = response.url().to_string();
    let mut out_headers = std::collections::HashMap::new();
    for (name, value) in response.headers() {
        out_headers.insert(
            name.to_string(),
            value.to_str().unwrap_or_default().to_string(),
        );
    }
    let bytes = response.bytes().await.map_err(|error| error.to_string())?;
    let (body, body_base64) = match String::from_utf8(bytes.to_vec()) {
        Ok(text) => (text, false),
        Err(error) => (
            base64::engine::general_purpose::STANDARD.encode(error.as_bytes()),
            true,
        ),
    };
    Ok(FetchResponse {
        status: status.as_u16(),
        status_text: status.canonical_reason().unwrap_or_default().to_string(),
        headers: out_headers,
        body,
        body_base64,
        url: final_url,
    })
}

/// `browser.scripting.executeScript` for a sign-in window: Discord's token
/// lives in the page's localStorage, which only the window itself can read.
/// The script's value comes back over IPC (`tabs_execute_result`).
static EXEC_ID: std::sync::atomic::AtomicU32 = std::sync::atomic::AtomicU32::new(1);

#[tauri::command]
pub async fn tabs_execute(
    app: AppHandle,
    tab_id: u32,
    source: String,
) -> Result<serde_json::Value, String> {
    use std::sync::atomic::Ordering;
    let id = EXEC_ID.fetch_add(1, Ordering::SeqCst);
    let window = {
        let state = app.state::<AppState>();
        let map = state.browser_windows.map.lock().unwrap();
        map.get(&tab_id).cloned()
    };
    let Some(window) = window else {
        return Err(format!("No window {tab_id}"));
    };
    let wrapped = format!(
        "Promise.resolve(({source})).then((result) => window.__TAURI_INTERNALS__.invoke('tabs_execute_result', {{ id: {id}, result: result === undefined ? null : result }})).catch(() => window.__TAURI_INTERNALS__.invoke('tabs_execute_result', {{ id: {id}, result: null }}))"
    );
    window.eval(&wrapped).map_err(|error| error.to_string())?;
    for _ in 0..40 {
        tokio::time::sleep(std::time::Duration::from_millis(50)).await;
        if let Some(value) = app
            .state::<AppState>()
            .execute_results
            .lock()
            .unwrap()
            .remove(&id)
        {
            return Ok(value);
        }
    }
    Ok(serde_json::Value::Null)
}

#[tauri::command]
pub fn tabs_execute_result(state: State<'_, AppState>, id: u32, result: serde_json::Value) {
    state.execute_results.lock().unwrap().insert(id, result);
}
