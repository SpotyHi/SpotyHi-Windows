use std::sync::atomic::Ordering;

use tauri::menu::{Menu, MenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Manager};

/// Closing the window can keep SpotyHi running in the system tray, still
/// playing; the tray icon brings it back or quits. On by default; the site's
/// Settings page turns it off.
pub fn setup(app: &AppHandle, close_to_tray: bool) -> tauri::Result<()> {
    let show = MenuItem::with_id(app, "show", "Show SpotyHi", true, None::<&str>)?;
    let quit = MenuItem::with_id(app, "quit", "Quit SpotyHi", true, None::<&str>)?;
    let menu = Menu::with_items(app, &[&show, &quit])?;

    let mut builder = TrayIconBuilder::with_id("main-tray")
        .tooltip("SpotyHi")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id.as_ref() {
            "show" => crate::show_main_window(app),
            "quit" => {
                crate::QUITTING.store(true, Ordering::SeqCst);
                app.exit(0);
            }
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            // Windows and most Linux trays: a click brings the window back.
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                crate::show_main_window(tray.app_handle());
            }
        });

    if let Ok(icon) = tauri::image::Image::from_bytes(include_bytes!("../icons/icon.png")) {
        builder = builder.icon(icon);
    }
    let tray = builder.build(app)?;
    tray.set_visible(close_to_tray)?;
    Ok(())
}

/// The Settings toggle: with close-to-tray off there is no tray icon to
/// restore from, so closing really closes.
pub fn set_visible(app: &AppHandle, visible: bool) {
    if let Some(tray) = app.tray_by_id("main-tray") {
        let _ = tray.set_visible(visible);
    }
}
