use std::path::PathBuf;
use std::sync::Mutex;

use serde_json::{Map, Value};

/// `browser.storage.local`, kept in one JSON file under the app's user data.
/// What the extension stores there is small: preferences, the Spotify device
/// id, the Discord account.
///
/// The Electron build debounced writes by 250 ms; here every change is written
/// through, so the file on disk is never behind what the app believes.
pub struct FileStorage {
    file: PathBuf,
    data: Mutex<Map<String, Value>>,
}

impl FileStorage {
    pub fn new(file: impl Into<PathBuf>) -> Self {
        let file = file.into();
        let data = std::fs::read_to_string(&file)
            .ok()
            .and_then(|text| serde_json::from_str::<Map<String, Value>>(&text).ok())
            .unwrap_or_default();
        Self {
            file,
            data: Mutex::new(data),
        }
    }

    pub fn file(&self) -> &PathBuf {
        &self.file
    }

    /// `storage.local.get(keys)`: everything for `null`/missing, a single key,
    /// a list of keys, or an object of defaults.
    pub fn get(&self, keys: Option<&Value>) -> Map<String, Value> {
        let data = self.data.lock().unwrap();
        match keys {
            None | Some(Value::Null) => data.clone(),
            Some(Value::String(key)) => {
                let mut out = Map::new();
                if let Some(value) = data.get(key) {
                    out.insert(key.clone(), value.clone());
                }
                out
            }
            Some(Value::Array(keys)) => {
                let mut out = Map::new();
                for key in keys.iter().filter_map(Value::as_str) {
                    if let Some(value) = data.get(key) {
                        out.insert(key.to_string(), value.clone());
                    }
                }
                out
            }
            Some(Value::Object(defaults)) => {
                let mut out = Map::new();
                for (key, fallback) in defaults {
                    out.insert(
                        key.clone(),
                        data.get(key).cloned().unwrap_or_else(|| fallback.clone()),
                    );
                }
                out
            }
            _ => Map::new(),
        }
    }

    pub fn set(&self, items: Map<String, Value>) {
        {
            let mut data = self.data.lock().unwrap();
            for (key, value) in items {
                data.insert(key, value);
            }
        }
        self.flush();
    }

    pub fn remove(&self, keys: &[String]) {
        {
            let mut data = self.data.lock().unwrap();
            for key in keys {
                data.remove(key);
            }
        }
        self.flush();
    }

    pub fn clear(&self) {
        self.data.lock().unwrap().clear();
        self.flush();
    }

    /// Writes the file now: temp file, then rename, as the Electron build did.
    pub fn flush(&self) {
        let data = self.data.lock().unwrap();
        if let Some(parent) = self.file.parent() {
            let _ = std::fs::create_dir_all(parent);
        }
        let temp = PathBuf::from(format!("{}.tmp", self.file.display()));
        if let Ok(text) = serde_json::to_string(&*data) {
            if std::fs::write(&temp, text).is_ok() {
                let _ = std::fs::rename(&temp, &self.file);
            }
        }
    }
}
