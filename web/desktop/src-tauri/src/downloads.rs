use std::path::PathBuf;

use tauri::AppHandle;

use crate::paths::ensure_app_folders;

/// Downloads land in the app's own folder (Music/BitChord/downloads). The page
/// sends a name and the bytes; the name is cleaned here, never trusted as a
/// path, and only files inside that folder can be revealed.
const MAX_BYTES: usize = 1024 * 1024 * 1024;
const AUDIO_EXTENSIONS: [&str; 10] = [
    ".flac", ".m4a", ".mp3", ".opus", ".ogg", ".webm", ".wav", ".aac", ".alac", ".mp4",
];

fn downloads_dir(app: &AppHandle) -> PathBuf {
    ensure_app_folders(app)
        .map(|root| root.join("downloads"))
        .unwrap_or_else(|_| PathBuf::from("downloads"))
}

/// "AC/DC: Back in Black?" -> "AC-DC- Back in Black", trimmed of what Windows refuses.
pub fn clean_name(name: &str) -> String {
    let mut cleaned = String::with_capacity(name.len());
    let mut last_was_dash = false;
    for ch in name.chars() {
        let bad =
            ch.is_control() || matches!(ch, '<' | '>' | ':' | '"' | '/' | '\\' | '|' | '?' | '*');
        if bad {
            if !last_was_dash {
                cleaned.push('-');
                last_was_dash = true;
            }
        } else {
            cleaned.push(ch);
            last_was_dash = false;
        }
    }
    let trimmed = cleaned.trim_end_matches(['.', ' ']).trim();
    let cut: String = trimmed.chars().take(150).collect();
    let lower = cut.to_ascii_lowercase();
    let reserved = matches!(lower.as_str(), "con" | "prn" | "aux" | "nul")
        || (lower.len() == 4
            && (lower.starts_with("com") || lower.starts_with("lpt"))
            && lower.as_bytes()[3].is_ascii_digit());
    if reserved || cut.is_empty() {
        "Track".to_string()
    } else {
        cut
    }
}

/// Writes `bytes` as `name.extension` (numbered when taken) and returns the
/// full path, or None if refused.
pub fn save(app: &AppHandle, name: &str, extension: &str, bytes: &[u8]) -> Option<String> {
    let ext: String = format!(
        ".{}",
        extension
            .to_lowercase()
            .chars()
            .filter(|c| c.is_ascii_alphanumeric())
            .collect::<String>()
    );
    if !AUDIO_EXTENSIONS.contains(&ext.as_str()) || bytes.is_empty() || bytes.len() > MAX_BYTES {
        return None;
    }
    let dir = downloads_dir(app);
    std::fs::create_dir_all(&dir).ok()?;
    let base = clean_name(name);
    let mut path = dir.join(format!("{base}{ext}"));
    let mut n = 2;
    while path.exists() {
        path = dir.join(format!("{base} ({n}){ext}"));
        n += 1;
    }
    std::fs::write(&path, bytes).ok()?;
    Some(path.to_string_lossy().into_owned())
}

/// Shows `path` in the file manager, if it's a download; otherwise opens the
/// downloads folder.
pub fn reveal(app: &AppHandle, path: Option<&str>) -> bool {
    let dir = downloads_dir(app);
    if let Some(path) = path {
        let target = PathBuf::from(path);
        if let (Ok(dir), Ok(target)) = (dir.canonicalize(), target.canonicalize()) {
            let ext = target
                .extension()
                .map(|e| format!(".{}", e.to_string_lossy().to_ascii_lowercase()))
                .unwrap_or_default();
            if target != dir && target.starts_with(&dir) && AUDIO_EXTENSIONS.contains(&ext.as_str())
            {
                #[cfg(windows)]
                {
                    let _ = std::process::Command::new("explorer")
                        .arg(format!("/select,{}", target.display()))
                        .spawn();
                }
                #[cfg(not(windows))]
                {
                    let _ = open::that(target.parent().unwrap_or(&target));
                }
                return true;
            }
        }
    }
    let _ = std::fs::create_dir_all(&dir);
    let _ = open::that(&dir);
    false
}
