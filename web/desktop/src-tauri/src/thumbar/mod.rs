//! Windows taskbar hover controls: Shuffle / Previous / Play-Pause / Next /
//! Repeat, ported from thumbar.ts.
//!
//! The state machine and the glyph bitmaps are pure Rust and always compiled.
//! The Win32 taskbar calls are behind the `win32-thumbar` Cargo feature: they
//! need the shell's `ITaskbarList3`, a window subclass to catch the button
//! clicks, and the `TaskbarButtonCreated` message, and they could not be
//! compiled on the conversion machine (no MSVC linker). Enable the feature once
//! a Rust toolchain with the MSVC target is available.

pub mod glyph;

use serde_json::Value;
use std::sync::Mutex;

use glyph::Glyph;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Default)]
pub enum Repeat {
    #[default]
    Off,
    All,
    One,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Default)]
pub struct PlaybackState {
    pub has_track: bool,
    pub playing: bool,
    pub has_next: bool,
    pub shuffle: bool,
    pub repeat: Repeat,
}

static STATE: Mutex<PlaybackState> = Mutex::new(PlaybackState {
    has_track: false,
    playing: false,
    has_next: false,
    shuffle: false,
    repeat: Repeat::Off,
});

fn bool_of(value: Option<&Value>) -> bool {
    match value {
        Some(Value::Bool(b)) => *b,
        Some(Value::Number(n)) => n.as_f64().map(|f| f != 0.0).unwrap_or(false),
        Some(Value::String(s)) => !s.is_empty(),
        Some(Value::Array(a)) => !a.is_empty(),
        Some(Value::Object(_)) => true,
        _ => false,
    }
}

/// The same validation thumbar.ts applied to what the page sends.
pub fn normalize(raw: &Value) -> Option<PlaybackState> {
    let value = raw.as_object()?;
    let repeat = match value.get("repeat").and_then(Value::as_str) {
        Some("one") => Repeat::One,
        Some("all") => Repeat::All,
        _ => Repeat::Off,
    };
    Some(PlaybackState {
        has_track: bool_of(value.get("hasTrack")),
        playing: bool_of(value.get("playing")),
        has_next: bool_of(value.get("hasNext")),
        shuffle: bool_of(value.get("shuffle")),
        repeat,
    })
}

pub fn current() -> PlaybackState {
    *STATE.lock().unwrap()
}

/// Applies what the page sent; returns whether anything changed.
pub fn update(raw: &Value) -> bool {
    let Some(next) = normalize(raw) else {
        return false;
    };
    let mut state = STATE.lock().unwrap();
    if *state == next {
        return false;
    }
    *state = next;
    drop(state);
    apply();
    true
}

fn repeat_glyph(repeat: Repeat) -> Glyph {
    match repeat {
        Repeat::One => Glyph::RepeatOne,
        Repeat::All => Glyph::RepeatAll,
        Repeat::Off => Glyph::RepeatOff,
    }
}

fn button_glyphs(state: PlaybackState) -> [Glyph; 5] {
    [
        if state.shuffle {
            Glyph::ShuffleOn
        } else {
            Glyph::ShuffleOff
        },
        Glyph::Previous,
        if state.playing {
            Glyph::Pause
        } else {
            Glyph::Play
        },
        Glyph::Next,
        repeat_glyph(state.repeat),
    ]
}

fn apply() {
    let state = current();
    let _glyphs = button_glyphs(state);
    #[cfg(all(windows, feature = "win32-thumbar"))]
    taskbar::apply(state, &_glyphs);
    #[cfg(not(all(windows, feature = "win32-thumbar")))]
    let _ = state;
}

#[cfg(all(windows, feature = "win32-thumbar"))]
mod taskbar {
    //! The Win32 side: `ITaskbarList3::ThumbBarAddButtons`, a window subclass
    //! for `WM_COMMAND` / `TaskbarButtonCreated`, and `HICON`s from the glyph
    //! bitmaps.

    use super::{glyph, Glyph, PlaybackState};
    use std::mem::size_of;
    use std::sync::{Mutex, OnceLock};

    use tauri::{Emitter, Manager};
    use windows::core::PCWSTR;
    use windows::Win32::Foundation::{HWND, LPARAM, LRESULT, WPARAM};
    use windows::Win32::Graphics::Gdi::{
        CreateBitmap, CreateDIBSection, DeleteObject, BITMAPINFO, BITMAPINFOHEADER, BI_RGB,
        DIB_RGB_COLORS, HBITMAP,
    };
    use windows::Win32::System::Com::{
        CoCreateInstance, CoInitializeEx, CLSCTX_INPROC_SERVER, COINIT_APARTMENTTHREADED,
    };
    use windows::Win32::UI::Shell::{
        ITaskbarList3, TaskbarList, THBF_DISABLED, THBF_ENABLED, THBN_CLICKED, THB_FLAGS, THB_ICON,
        THB_TOOLTIP, THUMBBUTTON, THUMBBUTTONFLAGS, THUMBBUTTONMASK,
    };
    use windows::Win32::UI::WindowsAndMessaging::{
        CallWindowProcW, CreateIconIndirect, DefWindowProcW, RegisterWindowMessageW,
        SetWindowLongPtrW, GWLP_WNDPROC, HICON, ICONINFO, WM_COMMAND, WNDPROC,
    };

    static HWND: Mutex<isize> = Mutex::new(0);
    static ADDED: Mutex<bool> = Mutex::new(false);
    static PREV: Mutex<isize> = Mutex::new(0);
    static TASKBAR_MSG: Mutex<u32> = Mutex::new(0);
    static APP: OnceLock<tauri::AppHandle> = OnceLock::new();

    const IDS: [u32; 5] = [1, 2, 3, 4, 5];
    const ACTIONS: [&str; 5] = [
        "toggleShuffle",
        "previous",
        "togglePlay",
        "next",
        "cycleRepeat",
    ];

    pub fn attach(app: &tauri::AppHandle) {
        let _ = APP.set(app.clone());
        let Some(window) = app.get_webview_window("main") else {
            return;
        };
        let Ok(raw) = window.hwnd() else { return };
        let hwnd = HWND(raw.0 as _);
        *HWND.lock().unwrap() = hwnd.0 as isize;
        unsafe {
            let msg = RegisterWindowMessageW(windows::core::w!("TaskbarButtonCreated"));
            *TASKBAR_MSG.lock().unwrap() = msg;
            let prev = SetWindowLongPtrW(hwnd, GWLP_WNDPROC, wnd_proc as usize as isize);
            *PREV.lock().unwrap() = prev;
        }
    }

    unsafe extern "system" fn wnd_proc(
        hwnd: HWND,
        msg: u32,
        wparam: WPARAM,
        lparam: LPARAM,
    ) -> LRESULT {
        let taskbar_msg = *TASKBAR_MSG.lock().unwrap();
        if taskbar_msg != 0 && msg == taskbar_msg {
            paint(hwnd);
        } else if msg == WM_COMMAND {
            let id = (wparam.0 & 0xffff) as u32;
            let notification = ((wparam.0 >> 16) & 0xffff) as u32;
            if notification == THBN_CLICKED {
                if let Some(index) = IDS.iter().position(|x| *x == id) {
                    if let Some(app) = APP.get() {
                        let _ = app.emit("bitchord-playback:thumbar-action", ACTIONS[index]);
                    }
                }
            }
        }
        let prev = *PREV.lock().unwrap();
        if prev != 0 {
            let proc: WNDPROC = std::mem::transmute(prev);
            return CallWindowProcW(proc, hwnd, msg, wparam, lparam);
        }
        DefWindowProcW(hwnd, msg, wparam, lparam)
    }

    fn icon(glyph: Glyph, dark: bool) -> HICON {
        let size = glyph::ICON_SIZE;
        let bgra = glyph::render(glyph, dark, size);
        unsafe {
            let header = BITMAPINFOHEADER {
                biSize: size_of::<BITMAPINFOHEADER>() as u32,
                biWidth: size as i32,
                biHeight: -(size as i32),
                biPlanes: 1,
                biBitCount: 32,
                biCompression: BI_RGB.0,
                ..Default::default()
            };
            let info = BITMAPINFO {
                bmiHeader: header,
                ..Default::default()
            };
            let mut bits: *mut core::ffi::c_void = std::ptr::null_mut();
            let Ok(color) = CreateDIBSection(None, &info, DIB_RGB_COLORS, &mut bits, None, 0)
            else {
                return HICON::default();
            };
            std::ptr::copy_nonoverlapping(bgra.as_ptr(), bits as *mut u8, bgra.len());
            let mask = CreateBitmap(size as i32, size as i32, 1, 1, None);
            let icon_info = ICONINFO {
                fIcon: true.into(),
                hbmMask: mask,
                hbmColor: color,
                ..Default::default()
            };
            let icon = CreateIconIndirect(&icon_info).unwrap_or_default();
            let _ = DeleteObject(color.into());
            let _ = DeleteObject(mask.into());
            icon
        }
    }

    fn paint(hwnd: HWND) {
        let state = super::current();
        let icons = [
            icon(
                if state.shuffle {
                    Glyph::ShuffleOn
                } else {
                    Glyph::ShuffleOff
                },
                true,
            ),
            icon(Glyph::Previous, true),
            icon(
                if state.playing {
                    Glyph::Pause
                } else {
                    Glyph::Play
                },
                true,
            ),
            icon(Glyph::Next, true),
            icon(super::repeat_glyph(state.repeat), true),
        ];
        let tips = [
            if state.shuffle {
                "Shuffle: On"
            } else {
                "Shuffle: Off"
            },
            "Previous",
            if state.playing { "Pause" } else { "Play" },
            "Next",
            match state.repeat {
                super::Repeat::One => "Repeat: One",
                super::Repeat::All => "Repeat: All",
                super::Repeat::Off => "Repeat: Off",
            },
        ];
        let mut buttons = [THUMBBUTTON::default(); 5];
        for (index, button) in buttons.iter_mut().enumerate() {
            button.iId = IDS[index];
            button.hIcon = icons[index];
            button.dwMask = THUMBBUTTONMASK(THB_ICON.0 | THB_TOOLTIP.0 | THB_FLAGS.0);
            button.dwFlags = if (index == 1 && !state.has_track)
                || (index == 2 && !state.has_track)
                || (index == 3 && !state.has_next)
            {
                THUMBBUTTONFLAGS(THBF_DISABLED.0)
            } else {
                THUMBBUTTONFLAGS(THBF_ENABLED.0)
            };
            let tip: Vec<u16> = tips[index].encode_utf16().collect();
            let len = tip.len().min(button.szTip.len() - 1);
            button.szTip[..len].copy_from_slice(&tip[..len]);
        }
        unsafe {
            let _ = CoInitializeEx(None, COINIT_APARTMENTTHREADED);
            let Ok(taskbar) = CoCreateInstance(&TaskbarList, None, CLSCTX_INPROC_SERVER) else {
                return;
            };
            let _ = taskbar.HrInit();
            let mut added = ADDED.lock().unwrap();
            if *added {
                let _ = taskbar.ThumbBarUpdateButtons(hwnd, &buttons);
            } else {
                let _ = taskbar.ThumbBarAddButtons(hwnd, &buttons);
                *added = true;
            }
        }
    }
}

#[cfg(all(windows, feature = "win32-thumbar"))]
pub fn attach(app: &tauri::AppHandle) {
    taskbar::attach(app);
}

#[cfg(not(all(windows, feature = "win32-thumbar")))]
pub fn attach(_app: &tauri::AppHandle) {}
