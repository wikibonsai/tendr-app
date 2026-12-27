//! The reading commands: stat one path, the vault walk a depth at a time, the texts of
//! the files a walk listed, and the flat entry list the file tree builds from.

use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use serde::Serialize;
use tauri::State;

use crate::vault::bounds::{Resolved, Unserved, VaultBounds};
use crate::vault::registry::{listed_bounds, VaultRegistry};

#[derive(Serialize, Debug)]
pub struct FileStat {
    mtime: u64,
    is_folder: bool,
    is_symlink: bool,  // the path itself; mtime, is_folder and mode follow the link
    mode: Option<u32>, // permission bits; None where the OS has none
    readonly: bool,
}

/// Stat one path: mtime in ms since epoch, dir flag, symlink flag, mode, and whether
/// this process can write it. Errors on a missing path or an unreadable mtime (the
/// webview relies on the loud failure).
#[tauri::command]
pub fn file_stat(path: String, registry: State<'_, Mutex<VaultRegistry>>) -> Result<FileStat, String> {
    stat_in(&listed_bounds(&registry)?, &path)
}

fn stat_in(bounds: &VaultBounds, path: &str) -> Result<FileStat, String> {
    let resolved: Resolved = bounds.resolve(path).map_err(|u| u.message(|e| format!("cannot stat {path}: {e}")))?;
    let metadata: fs::Metadata = fs::metadata(&resolved.target).map_err(|e| e.to_string())?;
    let link: fs::Metadata = fs::symlink_metadata(&resolved.entry).map_err(|e| e.to_string())?;
    Ok(FileStat {
        mtime: mtime_ms(&metadata)?,
        is_folder: metadata.is_dir(),
        is_symlink: link.file_type().is_symlink(),
        mode: mode_of(&metadata),
        readonly: is_readonly(&resolved.target, &metadata)?,
    })
}

/// The mtime in ms since epoch, the unit the JS FileStat contract speaks.
fn mtime_ms(metadata: &fs::Metadata) -> Result<u64, String> {
    Ok(metadata
        .modified()
        .map_err(|e| e.to_string())?
        .duration_since(std::time::UNIX_EPOCH)
        .map_err(|e| e.to_string())?
        .as_millis() as u64)
}

#[cfg(unix)]
fn mode_of(metadata: &fs::Metadata) -> Option<u32> {
    use std::os::unix::fs::PermissionsExt;
    Some(metadata.permissions().mode() & 0o7777)
}

#[cfg(not(unix))]
fn mode_of(_metadata: &fs::Metadata) -> Option<u32> {
    None
}

/// A file is read-only when this process cannot open it for writing (owner, mode, ACLs
/// and a read-only volume all count). Opening does not truncate or touch the bytes. A
/// folder reports its permission flag.
fn is_readonly(path: &Path, metadata: &fs::Metadata) -> Result<bool, String> {
    if metadata.is_dir() {
        return Ok(metadata.permissions().readonly());
    }
    match fs::OpenOptions::new().write(true).open(path) {
        Ok(_) => Ok(false),
        Err(e) => match e.kind() {
            std::io::ErrorKind::PermissionDenied | std::io::ErrorKind::ReadOnlyFilesystem => Ok(true),
            _ => Err(e.to_string()),
        },
    }
}

/// One depth of the vault walk: each file in the listed folders with its mtime in
/// ms since epoch, the folders one level down, and how many symlinks it skipped
/// (symlinks are not supported yet; the webview logs the count once per scan).
#[derive(Serialize, Debug)]
pub struct VaultLevel {
    files: HashMap<String, u64>,
    folders: Vec<String>,
    skipped_symlinks: usize,
}

/// List one depth of the vault walk in one IPC call: every file in `folders`,
/// whatever its extension, and the folders below them, which it does not enter.
/// The webview judges each entry against the `[vault]` scope and passes back
/// only the folders it admits, so the walk never enters an excluded folder.
/// A symlink is never followed: it is skipped and counted. The ROOT is load-bearing, so failing to
/// open it is an error (an unreadable vault must never read as an empty vault);
/// a folder below it, or a file whose mtime cannot be read, degrades item-wise.
/// Each folder must sit under the root, and the vault list and the webview profile
/// are never listed.
#[tauri::command]
pub fn list_vault_level(
    root: String,
    folders: Vec<String>,
    registry: State<'_, Mutex<VaultRegistry>>,
) -> Result<VaultLevel, String> {
    level_in(&listed_bounds(&registry)?, &root, &folders)
}

fn level_in(bounds: &VaultBounds, root: &str, folders: &[String]) -> Result<VaultLevel, String> {
    let real_root: PathBuf = resolve_root(bounds, root)?;
    let mut level: VaultLevel = VaultLevel { files: HashMap::new(), folders: Vec::new(), skipped_symlinks: 0 };
    for folder in folders {
        let real: PathBuf = match bounds.resolve(folder) {
            Ok(resolved) => resolved.target,
            // a folder that vanished since the last level degrades item-wise, as an unreadable one does
            Err(Unserved::Unreadable(_)) => continue,
            Err(Unserved::Refused(message)) => return Err(message),
        };
        if !real.starts_with(&real_root) {
            return Err(format!("cannot list {folder}: not under the vault root {root}"));
        }
        let entries: fs::ReadDir = match fs::read_dir(&real) {
            Ok(e) => e,
            Err(e) if real == real_root => return Err(format!("cannot read vault root {}: {}", root, e)),
            Err(_) => continue,
        };
        for entry in entries.flatten() {
            if bounds.is_registry(&entry.path()) || bounds.in_profile(&entry.path()) {
                continue;
            }
            // file_type answers for the entry itself, so a link reads as a link
            let file_type: fs::FileType = match entry.file_type() {
                Ok(t) => t,
                Err(_) => continue,
            };
            if file_type.is_symlink() {
                level.skipped_symlinks += 1;
                continue;
            }
            let path: String = Path::new(folder).join(entry.file_name()).to_string_lossy().into_owned();
            if file_type.is_dir() {
                level.folders.push(path);
            } else if let Ok(mtime) = fs::metadata(entry.path()).map_err(|e| e.to_string()).and_then(|m| mtime_ms(&m)) {
                level.files.insert(path, mtime);
            }
        }
    }
    Ok(level)
}

/// the real path of a walk's root: it must resolve, since an unreadable vault must never read as an empty one
fn resolve_root(bounds: &VaultBounds, root: &str) -> Result<PathBuf, String> {
    let resolved: Resolved = bounds.resolve(root).map_err(|u| u.message(|e| format!("cannot read vault root {root}: {e}")))?;
    Ok(resolved.target)
}

/// Read the texts of files the walk listed, in one IPC call: path → text. Every
/// path must resolve under `root`, so the command reads nothing outside the
/// vault. A dot-named file or folder inside the vault, other than `.tendr`, is
/// skipped, as plugin-fs refuses it; the walks, stat and trash still serve dot
/// names. A file that cannot be read as UTF-8 text, or that vanished since the
/// walk, is skipped, so one unreadable file never stops the rest of the vault
/// from loading.
#[tauri::command]
pub fn read_vault_texts(
    root: String,
    paths: Vec<String>,
    registry: State<'_, Mutex<VaultRegistry>>,
) -> Result<HashMap<String, String>, String> {
    texts_in(&listed_bounds(&registry)?, &root, paths)
}

fn texts_in(bounds: &VaultBounds, root: &str, paths: Vec<String>) -> Result<HashMap<String, String>, String> {
    let real_root: PathBuf = resolve_root(bounds, root)?;
    let mut texts: HashMap<String, String> = HashMap::new();
    for path in paths {
        let resolved: Resolved = match bounds.resolve(&path) {
            Ok(resolved) => resolved,
            // a file that vanished since the walk listed it is skipped, as an unreadable one is
            Err(Unserved::Unreadable(_)) => continue,
            Err(Unserved::Refused(message)) => return Err(message),
        };
        let real: &Path = &resolved.target;
        if real == real_root || !real.starts_with(&real_root) {
            return Err(format!("cannot read {}: not under the vault root {}", path, root));
        }
        if bounds.hidden(&resolved) {
            continue;
        }
        if let Ok(text) = fs::read_to_string(real) {
            texts.insert(path, text);
        }
    }
    Ok(texts)
}

/// A flat directory entry for the file tree: absolute path, leaf name, dir flag.
#[derive(Serialize, Debug)]
pub struct DirEntry {
    path: String,
    name: String,
    is_folder: bool,
}

/// Recursively list EVERY entry (files + directories) under a root in one IPC
/// call — the file tree builds its hierarchy from these flat paths, so a
/// per-directory round-trip (the v2 plugin-fs readDir is shallow-only) is
/// avoided. Nothing is filtered here (hidden / node_modules): the webview owns
/// that policy (the showHiddenFiles toggle), mirroring the old recursive
/// readDir. Symlinks are the one exception: they are skipped and counted. The
/// vault list and the webview profile are never listed. The root is load-bearing
/// (fail-fast if unreadable); entries below degrade item-wise.
#[tauri::command]
pub fn list_dir_entries(root: String, registry: State<'_, Mutex<VaultRegistry>>) -> Result<DirScan, String> {
    entries_in(&listed_bounds(&registry)?, &root)
}

fn entries_in(bounds: &VaultBounds, root: &str) -> Result<DirScan, String> {
    let real_root: PathBuf = resolve_root(bounds, root)?;
    let mut result: Vec<DirEntry> = Vec::new();
    let mut skipped_symlinks: usize = 0;
    fs::read_dir(&real_root)
        .map_err(|e| format!("cannot read vault root {}: {}", root, e))?;
    walk_all_entries(bounds, Path::new(root), &real_root, &mut result, &mut skipped_symlinks);
    Ok(DirScan { entries: result, skipped_symlinks })
}

/// list_dir_entries' answer: the flat entries, plus how many symlinks the walk skipped.
#[derive(Serialize, Debug)]
pub struct DirScan {
    entries: Vec<DirEntry>,
    skipped_symlinks: usize,
}

/// Shared walker for list_dir_entries: yields every entry, recursing into
/// directories. It reads the real folder `real` and names each entry under
/// `shown`, the spelling the webview asked with. Unreadable subdirs are skipped
/// (item-wise degrade). A symlink is never followed: it is skipped and counted.
fn walk_all_entries(bounds: &VaultBounds, shown: &Path, real: &Path, out: &mut Vec<DirEntry>, skipped_symlinks: &mut usize) {
    let entries: fs::ReadDir = match fs::read_dir(real) {
        Ok(e) => e,
        Err(_) => return,
    };
    for entry in entries.flatten() {
        let real_path: PathBuf = entry.path();
        if bounds.is_registry(&real_path) || bounds.in_profile(&real_path) {
            continue;
        }
        let path: PathBuf = shown.join(entry.file_name());
        let file_type: fs::FileType = match entry.file_type() {
            Ok(t) => t,
            Err(_) => continue,
        };
        if file_type.is_symlink() {
            *skipped_symlinks += 1;
            continue;
        }
        let is_folder: bool = file_type.is_dir();
        out.push(DirEntry {
            path: path.to_string_lossy().into_owned(),
            name: entry.file_name().to_string_lossy().into_owned(),
            is_folder,
        });
        if is_folder {
            walk_all_entries(bounds, &path, &real_path, out, skipped_symlinks);
        }
    }
}

#[cfg(test)]
#[path = "../../test/fs_ops/read.rs"]
mod tests;
