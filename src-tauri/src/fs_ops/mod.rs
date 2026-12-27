//! Filesystem commands: single-path stat, the bulk vault walk, which lists a
//! whole folder depth per IPC call (per-file round-trips were the slow path), every
//! write and new folder, and the three ops whose effect reaches past the path they
//! name: trash, delete and move. Every path a command takes must sit at or inside a
//! listed vault, and none touches the vault list or the webview profile
//! (src/vault/bounds.rs); a refused path rejects the command with a message naming it.
//! A write or a new folder resolves the folders on its way, so a new path through a
//! symlinked folder never lands outside the vault or in the profile. A write may also
//! land on the one file the save dialog granted this session outside the vaults, and
//! still never on the vault list or in the profile. Trash, delete and move take
//! everything inside a folder, so they also refuse a folder that holds the vault
//! list or the webview profile, and a vault root. A move replaces what sits at its
//! destination only when the caller asks (an atomic write's swap); every other move
//! refuses a taken name. A command reads the resolved path and answers in the spelling
//! it was given.

mod delete;
mod read;
mod rename;
mod write;

// each glob also carries its commands' `__cmd__` macros, which generate_handler! finds beside the command
pub use delete::*;
pub use read::*;
pub use rename::*;
pub use write::*;

use crate::vault::bounds::{Resolved, VaultBounds};

/// Refuse a path that holds the vault list or the webview profile, or is a vault root:
/// trash, delete and move take everything inside a folder.
fn refuse_holder(bounds: &VaultBounds, resolved: &Resolved, path: &str) -> Result<(), String> {
    if bounds.holds_registry(resolved) {
        return Err(format!("\"{path}\" holds the vault list, which no command touches"));
    }
    if bounds.holds_profile(resolved) {
        return Err(format!("\"{path}\" holds the webview profile, which no command touches"));
    }
    if bounds.is_vault_root(resolved) {
        return Err(format!("\"{path}\" is a vault root, which no command trashes, deletes or moves"));
    }
    Ok(())
}

#[cfg(test)]
#[path = "../../test/fs_ops/fixture.rs"]
mod fixture;
