//! App menu: Tauri's default menu with a Quit item that closes the windows instead
//! of terminating the process. The predefined Quit skips the windows' close
//! requests, so the webview's close guard (`src/lib/gui/close-save.ts`) never
//! flushes the editor buffers or the documents snapshot. The item here asks each
//! window to close the way the red close button does: the guard runs, destroys the
//! window, and the app exits once its last window is gone.

use tauri::menu::{AboutMetadata, Menu, MenuEvent, MenuItem, PredefinedMenuItem, Submenu};
use tauri::menu::{HELP_SUBMENU_ID, WINDOW_SUBMENU_ID};
use tauri::{AppHandle, Manager, PackageInfo, Runtime};

/// the quit item's id; `on_event` answers it
pub const QUIT_ID: &str = "quit";

/// the app menu: Tauri's default submenus, with the quit item built here
pub fn build<R: Runtime>(app: &AppHandle<R>) -> tauri::Result<Menu<R>> {
    let info: &PackageInfo = app.package_info();
    let about: AboutMetadata = AboutMetadata {
        name: Some(info.name.clone()),
        version: Some(info.version.to_string()),
        copyright: app.config().bundle.copyright.clone(),
        authors: app.config().bundle.publisher.clone().map(|publisher: String| vec![publisher]),
        ..Default::default()
    };
    let window: Submenu<R> = Submenu::with_id_and_items(app, WINDOW_SUBMENU_ID, "Window", true, &[
        &PredefinedMenuItem::minimize(app, None)?,
        &PredefinedMenuItem::maximize(app, None)?,
        #[cfg(target_os = "macos")]
        &PredefinedMenuItem::separator(app)?,
        &PredefinedMenuItem::close_window(app, None)?,
    ])?;
    let help: Submenu<R> = Submenu::with_id_and_items(app, HELP_SUBMENU_ID, "Help", true, &[
        #[cfg(not(target_os = "macos"))]
        &PredefinedMenuItem::about(app, None, Some(about.clone()))?,
    ])?;
    Menu::with_items(app, &[
        // the macOS app submenu
        #[cfg(target_os = "macos")]
        &Submenu::with_items(app, info.name.clone(), true, &[
            &PredefinedMenuItem::about(app, None, Some(about))?,
            &PredefinedMenuItem::separator(app)?,
            &PredefinedMenuItem::services(app, None)?,
            &PredefinedMenuItem::separator(app)?,
            &PredefinedMenuItem::hide(app, None)?,
            &PredefinedMenuItem::hide_others(app, None)?,
            &PredefinedMenuItem::separator(app)?,
            &MenuItem::with_id(app, QUIT_ID, format!("Quit {}", info.name), true, Some("CmdOrCtrl+Q"))?,
        ])?,
        // the File submenu holds Exit on Windows
        #[cfg(not(any(
            target_os = "linux",
            target_os = "dragonfly",
            target_os = "freebsd",
            target_os = "netbsd",
            target_os = "openbsd"
        )))]
        &Submenu::with_items(app, "File", true, &[
            &PredefinedMenuItem::close_window(app, None)?,
            #[cfg(not(target_os = "macos"))]
            &MenuItem::with_id(app, QUIT_ID, "&Exit", true, Some("CmdOrCtrl+Q"))?,
        ])?,
        &Submenu::with_items(app, "Edit", true, &[
            &PredefinedMenuItem::undo(app, None)?,
            &PredefinedMenuItem::redo(app, None)?,
            &PredefinedMenuItem::separator(app)?,
            &PredefinedMenuItem::cut(app, None)?,
            &PredefinedMenuItem::copy(app, None)?,
            &PredefinedMenuItem::paste(app, None)?,
            &PredefinedMenuItem::select_all(app, None)?,
        ])?,
        #[cfg(target_os = "macos")]
        &Submenu::with_items(app, "View", true, &[&PredefinedMenuItem::fullscreen(app, None)?])?,
        &window,
        &help,
    ])
}

/// the quit item asks every window to close; the other items keep their predefined action
pub fn on_event<R: Runtime>(app: &AppHandle<R>, event: MenuEvent) {
    if event.id() != QUIT_ID {
        return;
    }
    for failure in close_windows(app) {
        eprintln!("[app-menu] {failure}");
    }
}

/// ask each webview window to close, which emits its close request; the windows the request could not reach, by label
fn close_windows<R: Runtime>(app: &AppHandle<R>) -> Vec<String> {
    app.webview_windows()
        .iter()
        .filter_map(|(label, window)| {
            window.close().err().map(|e: tauri::Error| format!("could not close window {label}: {e}"))
        })
        .collect()
}

#[cfg(test)]
#[path = "../test/app_menu.rs"]
mod tests;
