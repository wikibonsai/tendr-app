//! The writing commands: text or bytes into a file, and a new folder.

use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use percent_encoding::percent_decode;
use tauri::http::{HeaderMap, HeaderValue};
use tauri::ipc::{InvokeBody, Request};
use tauri::{AppHandle, Runtime, State};
use tauri_plugin_fs::FsExt;

use crate::vault::bounds::{Resolved, Unserved, VaultBounds};
use crate::vault::registry::{listed_bounds, VaultRegistry};

/// Write text to a file, creating it or cutting it to the new text; a new file takes `mode`
/// where the OS keeps permission bits (the umask may narrow them). The folder it lands in
/// must exist.
#[tauri::command]
pub fn write_text_path<R: Runtime>(
    app: AppHandle<R>,
    path: String,
    contents: String,
    mode: Option<u32>,
    registry: State<'_, Mutex<VaultRegistry>>,
) -> Result<(), String> {
    write_in(&listed_bounds(&registry)?, &path, contents.as_bytes(), mode, saved_by_dialog(&app, &path))
}

/// Write bytes to a file, as write_text_path writes text. The bytes come as the raw IPC body;
/// the path rides the `path` header, percent encoded, and the mode the `mode` header, in
/// decimal, when one is asked. A JSON body is refused.
#[tauri::command]
pub fn write_binary_path<R: Runtime>(
    app: AppHandle<R>,
    request: Request<'_>,
    registry: State<'_, Mutex<VaultRegistry>>,
) -> Result<(), String> {
    let path: String = header_path(request.headers())?;
    let mode: Option<u32> = header_mode(request.headers(), &path)?;
    let contents: &[u8] = match request.body() {
        InvokeBody::Raw(bytes) => bytes,
        InvokeBody::Json(_) => return Err(format!("cannot write {path}: the bytes must come as the raw body")),
    };
    write_in(&listed_bounds(&registry)?, &path, contents, mode, saved_by_dialog(&app, &path))
}

/// the path a binary write names in its `path` header, percent decoded
fn header_path(headers: &HeaderMap) -> Result<String, String> {
    let spelled: &HeaderValue = headers.get("path").ok_or_else(|| "cannot write: the request has no path header".to_string())?;
    percent_decode(spelled.as_bytes())
        .decode_utf8()
        .map(|path| path.into_owned())
        .map_err(|e| format!("cannot write: the path header is not percent encoded UTF-8: {e}"))
}

/// the mode a binary write asks in its `mode` header, in decimal; None when it asks none
fn header_mode(headers: &HeaderMap, path: &str) -> Result<Option<u32>, String> {
    headers
        .get("mode")
        .map(|spelled| {
            let text: String = String::from_utf8_lossy(spelled.as_bytes()).into_owned();
            text.parse::<u32>().map_err(|e| format!("cannot write {path}: the mode header {text} is not a number: {e}"))
        })
        .transpose()
}

/// Write into a listed vault, or onto the file the save dialog granted when `picked`. A file
/// that is a symlink is written where it leads, which must pass too; one that leads nowhere
/// is refused, since opening it would create its target wherever it points.
fn write_in(bounds: &VaultBounds, path: &str, contents: &[u8], mode: Option<u32>, picked: bool) -> Result<(), String> {
    let cannot: &dyn Fn(String) -> String = &|e| format!("cannot write {path}: {e}");
    let resolved: Result<Resolved, Unserved> = if picked { bounds.resolve_picked(path) } else { bounds.resolve_destination(path) };
    let landing: Resolved = resolved.map_err(|u| u.message(cannot))?;
    let dangling: bool = landing.entry == landing.target
        && fs::symlink_metadata(&landing.entry).is_ok_and(|m| m.file_type().is_symlink());
    if dangling {
        return Err(cannot("it is a symlink that leads nowhere".to_string()));
    }
    let mut options: fs::OpenOptions = fs::OpenOptions::new();
    options.write(true).create(true).truncate(true);
    #[cfg(unix)]
    if let Some(mode) = mode {
        use std::os::unix::fs::OpenOptionsExt;
        options.mode(mode);
    }
    #[cfg(not(unix))]
    let _: Option<u32> = mode;
    let mut file: fs::File = options.open(&landing.target).map_err(|e| cannot(e.to_string()))?;
    file.write_all(contents).map_err(|e| cannot(e.to_string()))
}

/// whether the save dialog granted exactly `path` this session. The dialog adds the file it
/// picks to plugin-fs's own scope, which nothing else adds to; a folder row never matches
fn saved_by_dialog<R: Runtime>(app: &AppHandle<R>, path: &str) -> bool {
    let spelled: PathBuf = Path::new(path).components().collect();
    let row: String = glob::Pattern::escape(&spelled.to_string_lossy());
    app.try_fs_scope().is_some_and(|scope| scope.allowed_patterns().iter().any(|allowed| allowed.as_str() == row))
}

/// Make a folder, and with `recursive` every missing folder above it.
#[tauri::command]
pub fn create_dir_path(path: String, recursive: bool, registry: State<'_, Mutex<VaultRegistry>>) -> Result<(), String> {
    create_dir_in(&listed_bounds(&registry)?, &path, recursive)
}

/// Make the folder where its resolved path says, so a symlinked folder on the way never
/// leads it outside the vault or into the profile.
fn create_dir_in(bounds: &VaultBounds, path: &str, recursive: bool) -> Result<(), String> {
    let cannot: &dyn Fn(String) -> String = &|e| format!("cannot make the folder {path}: {e}");
    let landing: Resolved = bounds.resolve_new_folder(path).map_err(|u| u.message(cannot))?;
    let made: std::io::Result<()> = if recursive { fs::create_dir_all(&landing.target) } else { fs::create_dir(&landing.target) };
    made.map_err(|e| cannot(e.to_string()))
}

#[cfg(test)]
#[path = "../../test/fs_ops/write.rs"]
mod tests;
