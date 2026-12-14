use std::time::Duration;

use tauri::WebviewWindow;

/// While the window is minimised or in the tray, nobody sees the page, so it
/// goes to the background as a browser tab would: it stops drawing and
/// decoding the video preview, and the music plays on. On Windows, the memory
/// the app then isn't using goes back to the system.
///
/// Electron exposed background-throttling as an API and minimise/hide events
/// directly; Tauri has neither, so this watches the window once a second and
/// trims the working set when it goes away.
pub fn release_memory_while_hidden(window: WebviewWindow) {
    std::thread::spawn(move || {
        let mut away = false;
        loop {
            let hidden = match window.is_visible() {
                Ok(visible) => !visible || window.is_minimized().unwrap_or(false),
                // Window destroyed: nothing left to watch.
                Err(_) => return,
            };
            if hidden && !away {
                away = true;
                trim_working_set();
            } else if !hidden {
                away = false;
            }
            std::thread::sleep(Duration::from_secs(1));
        }
    });
}

/// Asks Windows to trim this process's working set. Setting a process's
/// maximum working set to the soft default it already has makes Windows page
/// out what's over it; the process takes back what it touches again, so
/// playback keeps what it needs and the rest stays free for other apps.
#[cfg(windows)]
fn trim_working_set() {
    use windows::Win32::System::ProcessStatus::EmptyWorkingSet;
    use windows::Win32::System::Threading::GetCurrentProcess;
    unsafe {
        let _ = EmptyWorkingSet(GetCurrentProcess());
    }
}

#[cfg(not(windows))]
fn trim_working_set() {}
