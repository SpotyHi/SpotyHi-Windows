use std::sync::Mutex;

use serde::Serialize;
use serde_json::{json, Value};
use tauri::{AppHandle, Manager};

use crate::playback::{ConfigStore, PlaybackStore};
use crate::store::FileStorage;
use crate::windows::BrowserWindows;

#[derive(Clone, Copy, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DesktopSettings {
    pub close_to_tray: bool,
    /// Check GitHub for a new release when the app starts.
    pub auto_check_updates: bool,
}

impl Default for DesktopSettings {
    fn default() -> Self {
        Self {
            close_to_tray: true,
            auto_check_updates: true,
        }
    }
}

/// Everything the shell keeps in memory, managed by Tauri and reached from the
/// IPC commands (`state::<AppState>()`).
pub struct AppState {
    pub config: ConfigStore,
    pub playback: PlaybackStore,
    /// The extension's `browser.storage.local`.
    pub storage: FileStorage,
    /// The desktop app's own settings (closeToTray, trayHintShown).
    pub desktop: FileStorage,
    pub settings: Mutex<DesktopSettings>,
    pub browser_windows: BrowserWindows,
    /// Results of `scripting.executeScript`, keyed by call id.
    pub execute_results: Mutex<std::collections::HashMap<u32, Value>>,
}

impl AppState {
    pub fn load(app: &AppHandle) -> Self {
        let root =
            crate::paths::ensure_app_folders(app).unwrap_or_else(|_| crate::paths::app_root(app));
        let user_data = app.path().app_data_dir().unwrap_or_else(|_| root.clone());
        let desktop = FileStorage::new(user_data.join("spotyhi-desktop.json"));

        let stored = desktop.get(Some(&json!("settings")));
        let saved = stored.get("settings");
        let settings = DesktopSettings {
            close_to_tray: saved
                .and_then(|value| value.get("closeToTray"))
                .and_then(Value::as_bool)
                .unwrap_or(true),
            auto_check_updates: saved
                .and_then(|value| value.get("autoCheckUpdates"))
                .and_then(Value::as_bool)
                .unwrap_or(true),
        };

        Self {
            config: ConfigStore::new(root.join("config").join("settings.json")),
            playback: PlaybackStore::new(root.join("config").join("playback.json")),
            storage: FileStorage::new(user_data.join("spotyhi-storage.json")),
            desktop,
            settings: Mutex::new(settings),
            browser_windows: BrowserWindows::default(),
            execute_results: Mutex::new(std::collections::HashMap::new()),
        }
    }

    pub fn settings(&self) -> DesktopSettings {
        *self.settings.lock().unwrap()
    }

    /// Saves a settings change where the Electron build kept it: the desktop
    /// file and the app config, then applies it to the running app.
    pub fn update_settings(&self, change: &Value) -> DesktopSettings {
        let mut settings = self.settings.lock().unwrap();
        if let Some(close) = change.get("closeToTray").and_then(Value::as_bool) {
            settings.close_to_tray = close;
        }
        if let Some(auto) = change.get("autoCheckUpdates").and_then(Value::as_bool) {
            settings.auto_check_updates = auto;
        }
        let current = *settings;
        drop(settings);
        self.desktop.set(
            json!({ "settings": { "closeToTray": current.close_to_tray, "autoCheckUpdates": current.auto_check_updates } })
                .as_object()
                .cloned()
                .unwrap_or_default(),
        );
        self.config.set(
            json!({ "desktop": { "closeToTray": current.close_to_tray, "autoCheckUpdates": current.auto_check_updates } })
                .as_object()
                .cloned()
                .unwrap_or_default(),
        );
        current
    }

    pub fn tray_hint_shown(&self) -> bool {
        self.desktop
            .get(Some(&json!("trayHintShown")))
            .get("trayHintShown")
            .and_then(Value::as_bool)
            .unwrap_or(false)
    }

    pub fn mark_tray_hint_shown(&self) {
        self.desktop.set(
            json!({ "trayHintShown": true })
                .as_object()
                .cloned()
                .unwrap_or_default(),
        );
    }
}
