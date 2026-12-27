//! Tauri v2 app entry. The builder wires the fs/dialog/opener plugins, the
//! navigation guard, the window-state plugin, the app menu, the watcher state,
//! the vault registry (loaded and granted at startup), and the custom command
//! handlers. `main.rs` calls `run()`; the `mobile_entry_point` macro keeps the
//! mobile launch path open.
//!
//! Quit (the app menu item, Cmd+Q) closes each window instead of ending the
//! process, so the webview's close guard (`src/lib/gui/close-save.ts`) flushes
//! the editor buffers and the documents snapshot before the window is destroyed;
//! the app exits once its last window is gone.

mod app_menu;
pub mod fs_ops;
mod nav_guard;
pub mod vault;
mod watcher;

use std::sync::Mutex;

use tauri::Manager;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(nav_guard::init())
        .plugin(tauri_plugin_window_state::Builder::default().build())
        .menu(app_menu::build)
        .on_menu_event(app_menu::on_event)
        .manage(Mutex::new(watcher::WatcherState::new()))
        .setup(|app: &mut tauri::App| {
            let registry: vault::registry::VaultRegistry = vault::registry::VaultRegistry::open(app.handle())?;
            app.manage(Mutex::new(registry));
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            fs_ops::file_stat,
            fs_ops::list_vault_level,
            fs_ops::read_vault_texts,
            fs_ops::list_dir_entries,
            fs_ops::write_text_path,
            fs_ops::write_binary_path,
            fs_ops::create_dir_path,
            fs_ops::trash_path,
            fs_ops::remove_path,
            fs_ops::rename_path,
            vault::registry::list_vaults,
            vault::registry::pick_vault,
            vault::registry::pick_vault_location,
            vault::registry::probe_vault_in_location,
            vault::registry::add_vault_in_location,
            vault::registry::remove_vault,
            vault::registry::rename_vault,
            watcher::watch_dir,
            watcher::unwatch_dir,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}

#[cfg(test)]
#[path = "../test/commands.rs"]
mod commands_tests;
