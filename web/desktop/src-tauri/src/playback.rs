use std::path::PathBuf;
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};

use serde_json::{json, Map, Value};

/// The saved app config (config/settings.json), the same file the Electron
/// build kept: a flat JSON object merged key by key.
pub struct ConfigStore {
    file: PathBuf,
    cache: Mutex<Map<String, Value>>,
}

impl ConfigStore {
    pub fn new(file: PathBuf) -> Self {
        let cache = std::fs::read_to_string(&file)
            .ok()
            .and_then(|text| serde_json::from_str::<Map<String, Value>>(&text).ok())
            .unwrap_or_default();
        Self {
            file,
            cache: Mutex::new(cache),
        }
    }

    /// A snapshot of everything saved so far.
    pub fn get(&self) -> Map<String, Value> {
        self.cache.lock().unwrap().clone()
    }

    /// Merges `patch` into the saved config and writes it.
    pub fn set(&self, patch: Map<String, Value>) {
        {
            let mut cache = self.cache.lock().unwrap();
            for (key, value) in patch {
                cache.insert(key, value);
            }
        }
        self.flush();
    }

    pub fn flush(&self) {
        let cache = self.cache.lock().unwrap();
        if let Some(parent) = self.file.parent() {
            let _ = std::fs::create_dir_all(parent);
        }
        let temp = PathBuf::from(format!("{}.tmp", self.file.display()));
        if let Ok(text) = serde_json::to_string_pretty(&*cache) {
            if std::fs::write(&temp, text).is_ok() {
                let _ = std::fs::rename(&temp, &self.file);
            }
        }
    }
}

// ---- Playback -------------------------------------------------------------

pub struct PlaybackStore {
    file: PathBuf,
    cache: Mutex<Option<Value>>,
}

impl PlaybackStore {
    pub fn new(file: PathBuf) -> Self {
        let cache = std::fs::read_to_string(&file)
            .ok()
            .and_then(|text| serde_json::from_str::<Value>(&text).ok())
            .and_then(|raw| normalize(&raw));
        Self {
            file,
            cache: Mutex::new(cache),
        }
    }

    pub fn get(&self) -> Option<Value> {
        self.cache.lock().unwrap().clone()
    }

    /// Updates the saved state and writes it. Invalid input keeps the old one.
    pub fn set(&self, raw: &Value) -> Option<Value> {
        let mut cache = self.cache.lock().unwrap();
        let next = normalize(raw)?;
        *cache = Some(next.clone());
        drop(cache);
        self.flush();
        Some(next)
    }

    /// Updates and immediately writes (for window close / unload).
    pub fn save_now(&self, raw: &Value) {
        if normalize(raw).is_some() {
            let _ = self.set(raw);
        }
    }

    pub fn flush(&self) {
        let cache = self.cache.lock().unwrap();
        let Some(value) = cache.as_ref() else {
            return;
        };
        if let Some(parent) = self.file.parent() {
            let _ = std::fs::create_dir_all(parent);
        }
        let temp = PathBuf::from(format!("{}.tmp", self.file.display()));
        if let Ok(text) = serde_json::to_string_pretty(value) {
            if std::fs::write(&temp, text).is_ok() {
                let _ = std::fs::rename(&temp, &self.file);
            }
        }
    }
}

fn now_millis() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

/// JavaScript's `Number(value)`, near enough: numbers, numeric strings,
/// booleans, null. Everything else is NaN.
fn js_number(value: Option<&Value>) -> f64 {
    match value {
        None | Some(Value::Null) => 0.0,
        Some(Value::Bool(true)) => 1.0,
        Some(Value::Bool(false)) => 0.0,
        Some(Value::Number(n)) => n.as_f64().unwrap_or(f64::NAN),
        Some(Value::String(s)) => {
            let trimmed = s.trim();
            if trimmed.is_empty() {
                0.0
            } else {
                trimmed.parse::<f64>().unwrap_or(f64::NAN)
            }
        }
        Some(Value::Array(items)) if items.is_empty() => 0.0,
        _ => f64::NAN,
    }
}

/// JavaScript's `Boolean(value)`.
fn js_truthy(value: Option<&Value>) -> bool {
    match value {
        None | Some(Value::Null) => false,
        Some(Value::Bool(b)) => *b,
        Some(Value::Number(n)) => n.as_f64().map(|f| f != 0.0 && !f.is_nan()).unwrap_or(false),
        Some(Value::String(s)) => !s.is_empty(),
        Some(Value::Array(_)) | Some(Value::Object(_)) => true,
    }
}

/// The same validation playbackStore.ts applied: a usable track or nothing.
pub fn normalize(raw: &Value) -> Option<Value> {
    let obj = raw.as_object()?;
    let track = obj.get("track")?.as_object()?;
    let video_id = track.get("videoId")?.as_str()?;
    if video_id.is_empty() {
        return None;
    }

    let artists: Vec<Value> = track
        .get("artists")
        .and_then(Value::as_array)
        .map(|items| {
            items
                .iter()
                .filter_map(|artist| {
                    let artist = artist.as_object()?;
                    let name = artist.get("name")?.as_str()?;
                    Some(json!({
                        "name": name,
                        "id": artist.get("id").and_then(Value::as_str),
                    }))
                })
                .collect()
        })
        .unwrap_or_default();

    let album = track.get("album").and_then(|album| {
        let album = album.as_object()?;
        let name = album.get("name")?.as_str()?;
        Some(json!({
            "name": name,
            "id": album.get("id").and_then(Value::as_str),
        }))
    });

    let track_duration = track
        .get("durationSec")
        .and_then(Value::as_f64)
        .filter(|value| value.is_finite() && *value > 0.0);
    let index = track
        .get("index")
        .and_then(Value::as_f64)
        .filter(|value| value.is_finite());

    let position = js_number(obj.get("positionSec"));
    let duration = js_number(obj.get("durationSec"));
    let saved_at = js_number(obj.get("savedAt"));

    let source = obj.get("source").and_then(|source| {
        let source = source.as_object()?;
        let title = source.get("title")?.as_str()?;
        let kind = source.get("type")?.as_str()?;
        let mut out = Map::new();
        out.insert("title".into(), json!(title));
        out.insert("type".into(), json!(kind));
        if let Some(id) = source.get("id").and_then(Value::as_str) {
            out.insert("id".into(), json!(id));
        }
        Some(Value::Object(out))
    });

    Some(json!({
        "accountId": obj.get("accountId").and_then(Value::as_str),
        "track": {
            "videoId": video_id,
            "title": track.get("title").and_then(Value::as_str).unwrap_or(""),
            "artists": artists,
            "album": album,
            "durationSec": track_duration,
            "explicit": js_truthy(track.get("explicit")),
            "thumbnail": track.get("thumbnail").and_then(Value::as_str),
            "index": index,
            "plays": track.get("plays").and_then(Value::as_str),
        },
        "positionSec": if position.is_finite() && position >= 0.0 { position } else { 0.0 },
        "durationSec": if duration.is_finite() && duration >= 0.0 { duration } else { 0.0 },
        "source": source,
        "savedAt": if saved_at.is_finite() && saved_at != 0.0 { saved_at } else { now_millis() as f64 },
    }))
}
