//! The delete commands: to the OS trash, or for good.

use std::fs;
use std::sync::Mutex;
use tauri::State;

use crate::vault::bounds::{Resolved, VaultBounds};
use crate::vault::registry::{listed_bounds, VaultRegistry};
use super::refuse_holder;

/// Move a file or folder to the OS trash. macOS uses NSFileManager: Finder's method can ask
/// for an extra permission and plays a sound, at the cost of "Put Back" on some systems.
#[tauri::command]
pub fn trash_path(path: String, registry: State<'_, Mutex<VaultRegistry>>) -> Result<(), String> {
    trash_in(&listed_bounds(&registry)?, &path)
}

/// Trash the entry itself, so a symlink goes and its target stays. The vault list,
/// the webview profile, a folder that holds either, and a vault root are never trashed.
fn trash_in(bounds: &VaultBounds, path: &str) -> Result<(), String> {
    let resolved: Resolved = bounds.resolve(path).map_err(|u| u.message(|e| format!("cannot trash {path}: {e}")))?;
    refuse_holder(bounds, &resolved, path)?;
    #[cfg_attr(not(target_os = "macos"), allow(unused_mut))]
    let mut ctx: trash::TrashContext = trash::TrashContext::new();
    #[cfg(target_os = "macos")]
    {
        use trash::macos::{DeleteMethod, TrashContextExtMacos};
        ctx.set_delete_method(DeleteMethod::NsFileManager);
    }
    ctx.delete(&resolved.entry).map_err(|e| e.to_string())
}

/// Delete a file or folder for good. A folder goes with everything inside it only when
/// `recursive` is set.
#[tauri::command]
pub fn remove_path(path: String, recursive: bool, registry: State<'_, Mutex<VaultRegistry>>) -> Result<(), String> {
    remove_in(&listed_bounds(&registry)?, &path, recursive)
}

/// Delete the entry itself, so a symlink goes and its target stays. The vault list, the
/// webview profile, a folder that holds either, and a vault root are never deleted.
fn remove_in(bounds: &VaultBounds, path: &str, recursive: bool) -> Result<(), String> {
    let resolved: Resolved = bounds.resolve(path).map_err(|u| u.message(|e| format!("cannot delete {path}: {e}")))?;
    refuse_holder(bounds, &resolved, path)?;
    let cannot: &dyn Fn(std::io::Error) -> String = &|e| format!("cannot delete {path}: {e}");
    // symlink_metadata answers for the entry itself, so a link reads as a file
    let metadata: fs::Metadata = fs::symlink_metadata(&resolved.entry).map_err(cannot)?;
    let removed: std::io::Result<()> = match (metadata.is_dir(), recursive) {
        (false, _) => fs::remove_file(&resolved.entry),
        (true, true) => fs::remove_dir_all(&resolved.entry),
        (true, false) => fs::remove_dir(&resolved.entry),
    };
    removed.map_err(cannot)
}

#[cfg(test)]
#[path = "../../test/fs_ops/delete.rs"]
mod tests;
