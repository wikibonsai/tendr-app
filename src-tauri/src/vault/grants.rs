//! Vault grants: what a listed vault opens to the webview, with the vault list and the
//! webview profile kept out.
//!
//! Each listed vault is granted to the webview at startup, and each added one as it
//! joins: a runtime capability whose fs:scope rows admit the vault and every file
//! inside it, dotfiles included, plus the asset protocol scope. plugin-fs matches
//! capability rows with `requireLiteralLeadingDot` off (tauri.conf.json), so `**`
//! matches dot names too. One capability, granted once before the first vault, denies the
//! vault list's files and each webview profile path with everything inside it, dot names
//! included: plugin-fs compiles every granted row on each call, so the deny is not repeated
//! per vault. A deny row names
//! the path as spelled and as the disk spells it (plugin-fs matches a path that exists by
//! its real form, and one that does not yet exist as spelled), each letter in both its
//! cases, so a new path spelled in another case meets the deny where the disk ignores
//! case. A deny wins over every allow, so a vault at or above the app config
//! folder still leaves the list to Rust, and a vault at or above a profile folder
//! still leaves it to the webview. The asset protocol scope in tauri.conf.json allows
//! no path of its own and also matches with `requireLiteralLeadingDot` off. A grant
//! forbids the vault list files and the profile folders there, then allows the vault,
//! so asset:// serves every file in a listed vault, dotfiles included, and never the
//! list or the profile. A picked location grants nothing: the new-vault form asks
//! Rust what is at its target.
//!
//! The webview profile is where the webview keeps its cookies, local storage,
//! IndexedDB and caches: its profile folders (webview_profile) and, on macOS, the
//! cookie store (cookie_store); webview_data lists them all. macOS:
//! `~/Library/WebKit/<identifier>`, WKWebView's default data store, built from the home
//! folder, the app cache folder (`~/Library/Caches/<identifier>`), and the cookie store
//! the system keeps for the app: the file `~/Library/HTTPStorages/<identifier>.binarycookies`
//! and the folder `~/Library/HTTPStorages/<identifier>` beside it. Linux and Windows: the
//! app local data folder (`~/.local/share/<identifier>`, `%LOCALAPPDATA%\<identifier>`),
//! which tauri hands webkitgtk and WebView2 as their data directory, cookies included.
//! The app config folder, with `.window-state.json`, is never part of it.

use std::fs;
use std::path::{Path, PathBuf, MAIN_SEPARATOR};
use std::sync::atomic::{AtomicUsize, Ordering};

use tauri::ipc::CapabilityBuilder;
use tauri::{AppHandle, Manager, Runtime};

use super::bounds::real_entry;
use super::path_text;

/// runtime capabilities added this session; numbers their identifiers
static GRANTS: AtomicUsize = AtomicUsize::new(0);

/// the fs:scope allow rows a vault grant adds: the vault and every file inside it,
/// dotfiles included
pub fn vault_rows(vault: &str) -> Vec<String> {
    let root: String = glob::Pattern::escape(vault);
    let sep: char = MAIN_SEPARATOR;
    vec![root.clone(), format!("{root}{sep}**")]
}

/// the fs:scope deny rows grant_denies adds: each vault list file as spelled and as the disk
/// spells it, each letter in both its cases, so a vault at or above the app config folder
/// still leaves the list to Rust, and a new path spelled in another case meets the deny
/// where the disk ignores case
pub fn deny_rows(list: &[PathBuf]) -> Result<Vec<String>, String> {
    let mut rows: Vec<String> = Vec::new();
    for file in list {
        for form in forms(file) {
            push_row(&mut rows, any_case(&path_text(&form)?));
        }
    }
    Ok(rows)
}

/// the fs:scope deny rows for the webview profile's paths: each one as spelled and as the
/// disk spells it, each letter in both its cases, and everything inside it, dotfiles
/// included, the rows vault_rows gives a vault; a file's inside row matches nothing
pub fn profile_rows(profile: &[PathBuf]) -> Result<Vec<String>, String> {
    let mut rows: Vec<String> = Vec::new();
    let sep: char = MAIN_SEPARATOR;
    for path in profile {
        for form in forms(path) {
            let root: String = any_case(&path_text(&form)?);
            push_row(&mut rows, root.clone());
            push_row(&mut rows, format!("{root}{sep}**"));
        }
    }
    Ok(rows)
}

/// `path` as spelled and as the disk spells it (every symlink followed when it exists, else
/// its folder resolved and its name kept); one form when they agree. plugin-fs matches a
/// path that exists by its real form and one that does not yet exist as spelled, and adds
/// no real form of its own to a row that is not a literal path
fn forms(path: &Path) -> Vec<PathBuf> {
    let real: PathBuf = match fs::canonicalize(path) {
        Ok(real) => real,
        // a path whose folder does not resolve either has only its spelling to deny
        Err(_) => real_entry(path).unwrap_or_else(|_| path.to_path_buf()),
    };
    if real.as_path() == path {
        vec![path.to_path_buf()]
    } else {
        vec![path.to_path_buf(), real]
    }
}

/// a glob pattern matching `text` with each letter in both its cases and every glob
/// character escaped; a letter whose other case is more than one character stays as is
fn any_case(text: &str) -> String {
    let mut pattern: String = String::new();
    for c in text.chars() {
        let lower: String = c.to_lowercase().collect();
        let upper: String = c.to_uppercase().collect();
        let one_each: bool = lower.chars().count() == 1 && upper.chars().count() == 1;
        if one_each && lower != upper {
            pattern.push_str(&format!("[{lower}{upper}]"));
        } else {
            pattern.push_str(&glob::Pattern::escape(&c.to_string()));
        }
    }
    pattern
}

/// add `row` to `rows` unless it is there already
fn push_row(rows: &mut Vec<String>, row: String) {
    if !rows.contains(&row) {
        rows.push(row);
    }
}

/// the folders the webview keeps its own profile in (cookies, local storage, IndexedDB,
/// caches). macOS: WKWebView's default data store, `~/Library/WebKit/<identifier>`, and
/// the app cache folder. Elsewhere: the app local data folder, which tauri hands the
/// webview as its data directory (webkitgtk on Linux, WebView2 on Windows)
pub fn webview_profile<R: Runtime>(app: &AppHandle<R>) -> tauri::Result<Vec<PathBuf>> {
    let path: &tauri::path::PathResolver<R> = app.path();
    #[cfg(target_os = "macos")]
    let folders: Vec<PathBuf> = vec![
        path.home_dir()?.join("Library").join("WebKit").join(&app.config().identifier),
        path.app_cache_dir()?,
    ];
    #[cfg(not(target_os = "macos"))]
    let folders: Vec<PathBuf> = vec![path.app_local_data_dir()?];
    Ok(folders)
}

/// the cookie store the system keeps for the app outside its profile folders. macOS:
/// the file `~/Library/HTTPStorages/<identifier>.binarycookies` and the folder
/// `~/Library/HTTPStorages/<identifier>` beside it. Elsewhere the profile folder holds
/// the cookies, so there is none
#[cfg_attr(not(target_os = "macos"), allow(unused_variables))]
pub fn cookie_store<R: Runtime>(app: &AppHandle<R>) -> tauri::Result<Vec<PathBuf>> {
    #[cfg(target_os = "macos")]
    let entries: Vec<PathBuf> = {
        let storages: PathBuf = app.path().home_dir()?.join("Library").join("HTTPStorages");
        let identifier: &str = &app.config().identifier;
        vec![storages.join(format!("{identifier}.binarycookies")), storages.join(identifier)]
    };
    #[cfg(not(target_os = "macos"))]
    let entries: Vec<PathBuf> = Vec::new();
    Ok(entries)
}

/// every path the webview keeps its own data in, which a vault grant denies and no custom
/// command serves: the profile folders (webview_profile) and the cookie store (cookie_store)
pub fn webview_data<R: Runtime>(app: &AppHandle<R>) -> tauri::Result<Vec<PathBuf>> {
    Ok([webview_profile(app)?, cookie_store(app)?].concat())
}

/// add a runtime capability for the main window whose fs:scope allows `allow` and denies `deny`
fn grant_rows<R: Runtime>(app: &AppHandle<R>, allow: &[String], deny: &[String]) -> Result<(), String> {
    let identifier: String = format!("vault-grant-{}", GRANTS.fetch_add(1, Ordering::Relaxed));
    app.add_capability(grant_capability(&identifier, allow, deny)).map_err(|e| e.to_string())
}

/// marks an app whose vault list and webview profile denies are granted (grant_denies)
struct VaultDenies;

/// grant the fs:scope denies for the vault list files in `list` and the webview profile's
/// paths in `profile`, once per app; true when this call granted them
pub fn grant_denies<R: Runtime>(app: &AppHandle<R>, list: &[PathBuf], profile: &[PathBuf]) -> Result<bool, String> {
    if app.try_state::<VaultDenies>().is_some() {
        return Ok(false);
    }
    let deny: Vec<String> = [deny_rows(list)?, profile_rows(profile)?].concat();
    grant_rows(app, &[], &deny)?;
    app.manage(VaultDenies);
    Ok(true)
}

/// grant one vault to the webview: its fs rows, after the denies for the vault list files in
/// `list` and the webview profile's paths in `profile` (grant_denies), and the asset protocol
/// with the same files and paths forbidden
pub fn grant_vault<R: Runtime>(app: &AppHandle<R>, path: &str, list: &[PathBuf], profile: &[PathBuf]) -> Result<(), String> {
    grant_denies(app, list, profile)?;
    grant_rows(app, &vault_rows(path), &[])?;
    let assets: tauri::scope::fs::Scope = app.asset_protocol_scope();
    // forbidden before the folder is allowed, so asset:// never serves the list or the profile
    for file in list {
        assets.forbid_file(file).map_err(|e| e.to_string())?;
    }
    // each profile path with everything inside it; a file's inside row matches nothing
    for path in profile {
        assets.forbid_directory(path, true).map_err(|e| e.to_string())?;
    }
    assets.allow_directory(path, true).map_err(|e| e.to_string())
}

/// a runtime capability for the main window whose fs:scope allows `allow` and denies `deny`
fn grant_capability(identifier: &str, allow: &[String], deny: &[String]) -> CapabilityBuilder {
    let allow: Vec<serde_json::Value> = allow.iter().map(|row| serde_json::json!({ "path": row })).collect();
    let deny: Vec<serde_json::Value> = deny.iter().map(|row| serde_json::json!({ "path": row })).collect();
    CapabilityBuilder::new(identifier)
        .window("main")
        .permission_scoped("fs:scope", allow, deny)
}

#[cfg(test)]
#[path = "../../test/vault/grants.rs"]
mod tests;
