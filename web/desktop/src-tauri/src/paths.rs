use std::path::PathBuf;

use tauri::{AppHandle, Manager};

/// Dev builds (launched with `--dev`) get their own folder, so they never
/// clobber a release install's data.
pub fn is_dev() -> bool {
    std::env::args().any(|arg| arg == "--dev")
}

/// The subfolders created inside the app folder on first run.
pub const APP_SUBFOLDERS: [&str; 5] = ["cache", "config", "thumbnails", "downloads", "lyrics"];

/// The app's own folder in the user's Music directory.
pub fn app_root(app: &AppHandle) -> PathBuf {
    let music = app
        .path()
        .audio_dir()
        .unwrap_or_else(|_| PathBuf::from("."));
    music.join(if is_dev() { "BitChord-Dev" } else { "BitChord" })
}

/// Creates the app folder and its subfolders. Returns the root path.
pub fn ensure_app_folders(app: &AppHandle) -> std::io::Result<PathBuf> {
    let root = app_root(app);
    std::fs::create_dir_all(&root)?;
    for name in APP_SUBFOLDERS {
        std::fs::create_dir_all(root.join(name))?;
    }
    Ok(root)
}
