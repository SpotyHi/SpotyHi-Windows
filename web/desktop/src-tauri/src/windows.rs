use std::collections::HashMap;
use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::Mutex;

use tauri::{AppHandle, Manager, Url, WebviewUrl, WebviewWindow, WebviewWindowBuilder};

/// The app's built-in browser: sign-in windows for Google (YouTube Music),
/// Spotify and Discord. They share the app's session, so the cookies a
/// sign-in leaves behind are the ones the bridge reads, and they never reach
/// the page.
#[derive(Default)]
pub struct BrowserWindows {
    next_id: AtomicU32,
    pub map: Mutex<HashMap<u32, WebviewWindow>>,
}

/// Hosts a sign-in opens inside the app; every other link goes to the system
/// browser.
pub fn opens_in_app(url: &str) -> bool {
    let Some(rest) = url.strip_prefix("https://") else {
        return false;
    };
    let host = rest
        .split(['/', '?', '#'])
        .next()
        .unwrap_or("")
        .split(':')
        .next()
        .unwrap_or("")
        .to_ascii_lowercase();
    let under = |domain: &str| host == domain || host.ends_with(&format!(".{domain}"));
    under("google.com")
        || under("youtube.com")
        || under("gstatic.com")
        || host == "accounts.spotify.com"
        || host == "open.spotify.com"
        || host == "spotify.com"
        || host == "www.spotify.com"
        || host == "discord.com"
        || host == "www.discord.com"
}

pub fn open_externally(url: &str) {
    let scheme = url.split(':').next().unwrap_or("");
    if matches!(scheme, "https" | "http" | "mailto") {
        let _ = open::that(url);
    }
}

/// When a sign-in has finished: the window lands back on the service with its
/// session cookie set, and closes itself.
struct Finish {
    start: fn(&str) -> bool,
    landed: fn(&str) -> bool,
    cookie: &'static str,
}

const FINISHED: [Finish; 2] = [
    Finish {
        start: |url| url.starts_with("https://accounts.google.com/"),
        landed: |url| {
            url.starts_with("https://music.youtube.com/")
                || url.starts_with("https://www.youtube.com/")
        },
        cookie: "SAPISID",
    },
    Finish {
        start: |url| url.starts_with("https://accounts.spotify.com/"),
        landed: |url| url.starts_with("https://open.spotify.com/"),
        cookie: "sp_dc",
    },
];

fn finish_for(url: &str) -> Option<&'static Finish> {
    FINISHED.iter().find(|finish| (finish.start)(url))
}

/// A plain Chrome user agent for Google's sign-in pages: Google's "this browser
/// or app may not be secure" check dislikes an agent that admits to being an
/// embedded webview.
const CHROME_USER_AGENT: &str = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36";

fn is_google(url: &str) -> bool {
    url.contains("://") && url.contains("google.com")
}

pub fn open(app: &AppHandle, windows: &BrowserWindows, url: &str) -> Option<u32> {
    let parsed = Url::parse(url).ok()?;
    let id = windows.next_id.fetch_add(1, Ordering::SeqCst) + 1;
    let label = format!("browser-{id}");
    let mut builder = WebviewWindowBuilder::new(app, &label, WebviewUrl::External(parsed))
        .title("SpotyHi")
        .inner_size(520.0, 760.0);

    if is_google(url) {
        builder = builder.user_agent(CHROME_USER_AGENT);
    }

    if let Some(finish) = finish_for(url) {
        let app = app.clone();
        let label = label.clone();
        builder = builder.on_navigation(move |url| {
            if (finish.landed)(url.as_str()) {
                let app = app.clone();
                let label = label.clone();
                let cookie_name = finish.cookie;
                tauri::async_runtime::spawn(async move {
                    if let Some(window) = app.get_webview_window(&label) {
                        let signed_in = window
                            .cookies()
                            .map(|cookies| {
                                cookies.iter().any(|cookie| cookie.name() == cookie_name)
                            })
                            .unwrap_or(false);
                        if signed_in {
                            let _ = window.close();
                        }
                    }
                });
            }
            true
        });
    }

    let window = builder.build().ok()?;
    windows.map.lock().unwrap().insert(id, window.clone());

    // A sign-in window the user closes themselves leaves the map too.
    let app = app.clone();
    window.on_window_event(move |event| {
        if matches!(event, tauri::WindowEvent::Destroyed) {
            if let Some(state) = app.try_state::<crate::state::AppState>() {
                state.browser_windows.map.lock().unwrap().remove(&id);
            }
        }
    });
    Some(id)
}

pub fn list(windows: &BrowserWindows) -> Vec<serde_json::Value> {
    let map = windows.map.lock().unwrap();
    map.iter()
        .map(|(id, window)| {
            serde_json::json!({
                "id": id,
                "url": window.url().map(|url| url.to_string()).unwrap_or_default(),
            })
        })
        .collect()
}

pub fn close(windows: &BrowserWindows, id: u32) {
    if let Some(window) = windows.map.lock().unwrap().remove(&id) {
        let _ = window.close();
    }
}

pub fn close_all(windows: &BrowserWindows) {
    let taken: Vec<WebviewWindow> = windows
        .map
        .lock()
        .unwrap()
        .drain()
        .map(|(_, w)| w)
        .collect();
    for window in taken {
        let _ = window.close();
    }
}
