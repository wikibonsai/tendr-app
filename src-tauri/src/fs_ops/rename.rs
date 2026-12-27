//! The move command: a file or folder to a new path, and the rename an atomic write
//! lands with.

use std::fs;
use std::path::Path;
use std::sync::Mutex;
use tauri::State;

use crate::vault::bounds::{Resolved, VaultBounds};
use crate::vault::registry::{listed_bounds, VaultRegistry};
use super::refuse_holder;

/// Move a file or folder to `to`. With `replace` a file there is replaced; without it the move
/// refuses when an entry sits at `to`, unless that entry is the source itself (a case only
/// rename where the disk ignores case). The folder `to` lands in must exist.
#[tauri::command]
pub fn rename_path(from: String, to: String, replace: bool, registry: State<'_, Mutex<VaultRegistry>>) -> Result<(), String> {
    rename_in(&listed_bounds(&registry)?, &from, &to, replace)
}

/// Move the entry itself, so a symlink moves and its target stays. Both ends must sit in a
/// listed vault, and neither may be the vault list, in the webview profile, a folder that
/// holds either, or a vault root. The destination's folder is resolved, so a move through a
/// symlinked folder never lands outside the vault.
fn rename_in(bounds: &VaultBounds, from: &str, to: &str, replace: bool) -> Result<(), String> {
    let cannot: &dyn Fn(String) -> String = &|e| format!("cannot move {from} to {to}: {e}");
    let source: Resolved = bounds.resolve(from).map_err(|u| u.message(cannot))?;
    refuse_holder(bounds, &source, from)?;
    let landing: Resolved = bounds.resolve_destination(to).map_err(|u| u.message(cannot))?;
    refuse_holder(bounds, &landing, to)?;
    // fs::rename replaces a file or an empty folder, so the check runs just before it
    if !replace && taken_by_other(&source.entry, &landing.entry).map_err(|e| cannot(e.to_string()))? {
        return Err(cannot("an entry already sits at the destination".to_string()));
    }
    fs::rename(&source.entry, &landing.entry).map_err(|e| cannot(e.to_string()))
}

/// whether an entry other than `source` sits at `landing`. symlink_metadata answers for a link
/// itself, so a dangling link counts; the source under another spelling (a case only rename
/// where the disk ignores case) is the same entry
fn taken_by_other(source: &Path, landing: &Path) -> std::io::Result<bool> {
    let held: fs::Metadata = match fs::symlink_metadata(landing) {
        Ok(held) => held,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(false),
        Err(e) => return Err(e),
    };
    let moving: fs::Metadata = fs::symlink_metadata(source)?;
    Ok(!same_entry(source, &moving, landing, &held))
}

/// one entry when the device and inode match
#[cfg(unix)]
fn same_entry(_source: &Path, moving: &fs::Metadata, _landing: &Path, held: &fs::Metadata) -> bool {
    use std::os::unix::fs::MetadataExt;
    moving.dev() == held.dev() && moving.ino() == held.ino()
}

/// one entry when the two paths match in any letter case, as the disk folds them
#[cfg(not(unix))]
fn same_entry(source: &Path, _moving: &fs::Metadata, landing: &Path, _held: &fs::Metadata) -> bool {
    source.to_string_lossy().to_lowercase() == landing.to_string_lossy().to_lowercase()
}

#[cfg(test)]
#[path = "../../test/fs_ops/rename.rs"]
mod tests;
