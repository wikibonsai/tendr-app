//! Vault registry: the vaults the app lists, owned by Rust. Only a folder the user
//! picks in the native folder dialog joins the list, so the webview never grants
//! itself a folder: it lists, renames and removes entries, and names at most a new
//! vault's folder inside a location the user picked. A relative path, a disk root and
//! the home folder itself are refused, as spelled and as the disk spells them (a symlink
//! to either, or another letter case), when added and when re-granted at startup; a
//! refused entry stays listed with the reason. Each listing also looks at every vault
//! on disk: one whose folder or `.tendr` marker is gone stays listed as missing, and
//! listing never creates either.
//!
//! The list lives in `.vaults.json` in the app config folder. The static capability
//! in capabilities/default.json scopes plugin-fs to no path, and no grant reaches the
//! list, so the webview cannot read or write it (test/fs_scope.rs pins that). It grants
//! plugin-fs reads, `exists` and `stat` only. A write and a new folder match a path that
//! does not exist yet as spelled, past any symlinked folder on the way, and a recursive
//! remove and a folder rename act on everything inside the folder, past the path the scope
//! checks; so writes, new folders, deletes and moves ride the custom commands
//! write_text_path, write_binary_path, create_dir_path, remove_path and rename_path
//! (src/fs_ops/).
//!
//! The custom commands that take a path (fs_ops, the watcher) serve only the vaults
//! listed and granted this session, and never the list's own files or the webview
//! profile (src/vault/bounds.rs).

use std::collections::HashMap;
use std::fs;
use std::path::{Component, Path, PathBuf, MAIN_SEPARATOR};
use std::sync::{Mutex, MutexGuard};

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager, State, Window};
use tauri_plugin_dialog::DialogExt;

use super::bounds::VaultBounds;
use super::grants::{grant_vault, webview_data};
use super::path_text;

/// the registry file, in the app config folder
pub const REGISTRY_FILE: &str = ".vaults.json";
/// where a save lands before it replaces the registry file
pub const REGISTRY_NEXT: &str = ".vaults.json.next";

/// one vault as the registry file stores it
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct VaultEntry {
    pub path: String,
    pub name: String,
}

/// one vault as the webview lists it; `error` says why it cannot open now: it was not
/// granted this session, or its folder or `.tendr` marker is missing
#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct ListedVault {
    pub path: String,
    pub name: String,
    pub error: Option<String>,
}

/// what is at a new vault's folder inside the picked location, for the new-vault form
#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct VaultTarget {
    pub exists: bool,
    pub non_empty: bool,
    /// the folder holds a `.tendr` entry, the marker synth-core's `isVaultMarker` checks
    pub is_vault: bool,
}

pub struct VaultRegistry {
    file: PathBuf,
    /// the user's home folder, which cannot itself be a vault
    home: PathBuf,
    /// the webview profile's paths (webview_data), which no grant and no custom command reaches
    profile: Vec<PathBuf>,
    /// the saved vaults, or why the registry file could not be read
    entries: Result<Vec<VaultEntry>, String>,
    /// vault path → why that vault was not granted this session
    errors: HashMap<String, String>,
    /// the folder last picked as a new vault's location
    location: Option<PathBuf>,
}

impl VaultRegistry {
    /// the registry saved in `file`; an unreadable file is kept as the error every command reports
    pub fn load(file: PathBuf, home: PathBuf, profile: Vec<PathBuf>) -> VaultRegistry {
        let entries: Result<Vec<VaultEntry>, String> = read_registry(&file);
        VaultRegistry { file, home, profile, entries, errors: HashMap::new(), location: None }
    }

    /// load the registry from the app config folder and grant every listed vault
    pub fn open(app: &AppHandle) -> tauri::Result<VaultRegistry> {
        let file: PathBuf = app.path().app_config_dir()?.join(REGISTRY_FILE);
        let home: PathBuf = app.path().home_dir()?;
        let profile: Vec<PathBuf> = webview_data(app)?;
        let mut registry: VaultRegistry = VaultRegistry::load(file, home, profile);
        if let Err(e) = &registry.entries {
            eprintln!("[vault-registry] {e}");
        }
        let list: Vec<PathBuf> = registry.files();
        let profile: Vec<PathBuf> = registry.profile();
        registry.grant_listed(|path: &str| grant_vault(app, path, &list, &profile));
        Ok(registry)
    }

    fn saved(&self) -> Result<&Vec<VaultEntry>, String> {
        self.entries.as_ref().map_err(|e| e.clone())
    }

    /// the listed vaults the custom commands serve: a refused vault and one whose grant failed are left out
    pub(crate) fn granted(&self) -> Result<Vec<String>, String> {
        Ok(self
            .saved()?
            .iter()
            .filter(|e| refusal(Path::new(&e.path), &self.home).is_none() && !self.errors.contains_key(&e.path))
            .map(|e| e.path.clone())
            .collect())
    }

    /// the vault list's files: the registry file and the file a save lands in first
    pub fn files(&self) -> Vec<PathBuf> {
        vec![self.file.clone(), self.file.with_file_name(REGISTRY_NEXT)]
    }

    /// the webview profile's paths: its folders and the cookie store (webview_data)
    pub fn profile(&self) -> Vec<PathBuf> {
        self.profile.clone()
    }

    fn listed(&self) -> Result<Vec<ListedVault>, String> {
        let entries: &Vec<VaultEntry> = self.saved()?;
        Ok(entries
            .iter()
            .map(|e| ListedVault { path: e.path.clone(), name: e.name.clone(), error: self.errors.get(&e.path).cloned() })
            .collect())
    }

    /// save `entries`; the registry holds them only once the file does
    fn replace(&mut self, entries: Vec<VaultEntry>) -> Result<(), String> {
        write_registry(&self.file, &entries)?;
        self.entries = Ok(entries);
        Ok(())
    }

    /// list `entry`; a listed path keeps its place and takes the new name
    fn add(&mut self, entry: VaultEntry) -> Result<(), String> {
        let mut entries: Vec<VaultEntry> = self.saved()?.clone();
        match entries.iter_mut().find(|e| e.path == entry.path) {
            Some(listed) => listed.name = entry.name,
            None => entries.push(entry),
        }
        self.replace(entries)
    }

    fn remove(&mut self, path: &str) -> Result<(), String> {
        let entries: Vec<VaultEntry> = self.saved()?.iter().filter(|e| e.path != path).cloned().collect();
        self.replace(entries)
    }

    fn rename(&mut self, path: &str, name: &str) -> Result<(), String> {
        let name: &str = name.trim();
        if name.is_empty() {
            return Err("a vault name cannot be empty".to_string());
        }
        let mut entries: Vec<VaultEntry> = self.saved()?.clone();
        let entry: &mut VaultEntry = entries
            .iter_mut()
            .find(|e| e.path == path)
            .ok_or_else(|| format!("no vault is listed at {path}"))?;
        entry.name = name.to_string();
        self.replace(entries)
    }

    /// keep a picked folder as the new vault's location; it grants the webview nothing
    fn pick_location(&mut self, folder: PathBuf) -> Result<String, String> {
        let path: String = path_text(&folder)?;
        self.location = Some(folder);
        Ok(path)
    }

    /// the new vault `name` inside the last picked location
    fn location_vault(&self, name: &str) -> Result<PathBuf, String> {
        let location: &Path = self
            .location
            .as_deref()
            .ok_or_else(|| "pick a location for the new vault first".to_string())?;
        new_vault_path(location, name)
    }

    /// grant every listed vault through `grant`; a refused vault is skipped, and it and a
    /// vault whose grant fails stay listed with the reason
    fn grant_listed(&mut self, mut grant: impl FnMut(&str) -> Result<(), String>) {
        let paths: Vec<String> = match &self.entries {
            Ok(entries) => entries.iter().map(|e| e.path.clone()).collect(),
            Err(_) => Vec::new(), // the read error is what list_vaults reports
        };
        for path in paths {
            if let Some(reason) = refusal(Path::new(&path), &self.home) {
                eprintln!("[vault-registry] skipped {path}: {reason}");
                self.errors.insert(path, reason);
                continue;
            }
            if let Err(e) = grant(&path) {
                eprintln!("[vault-registry] could not grant {path}: {e}");
                self.errors.insert(path, e);
            }
        }
    }

    /// grant a picked folder through `grant` and list it under its folder name
    fn admit(&mut self, folder: &Path, grant: impl FnOnce(&str) -> Result<(), String>) -> Result<ListedVault, String> {
        let path: String = path_text(folder)?;
        // a registry that cannot be read takes no new vault, so nothing is granted
        self.saved()?;
        if let Some(reason) = refusal(folder, &self.home) {
            return Err(reason);
        }
        grant(&path)?;
        let entry: VaultEntry = VaultEntry { path: path.clone(), name: folder_name(folder) };
        self.add(entry.clone())?;
        self.errors.remove(&path);
        Ok(ListedVault { path: entry.path, name: entry.name, error: None })
    }
}

/// read the registry file; a missing file lists no vaults, since nothing was saved yet
fn read_registry(file: &Path) -> Result<Vec<VaultEntry>, String> {
    let text: String = match fs::read_to_string(file) {
        Ok(text) => text,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(Vec::new()),
        Err(e) => return Err(format!("cannot read the vault list {}: {}", file.display(), e)),
    };
    serde_json::from_str(&text).map_err(|e| format!("cannot read the vault list {}: {}", file.display(), e))
}

/// write the registry file whole: the list lands in REGISTRY_NEXT, then replaces the file
fn write_registry(file: &Path, entries: &[VaultEntry]) -> Result<(), String> {
    let folder: &Path = file
        .parent()
        .ok_or_else(|| format!("the vault list {} has no folder", file.display()))?;
    let next: PathBuf = folder.join(REGISTRY_NEXT);
    let text: String = serde_json::to_string_pretty(entries).map_err(|e| e.to_string())?;
    fs::create_dir_all(folder).map_err(|e| format!("cannot save the vault list in {}: {}", folder.display(), e))?;
    fs::write(&next, text).map_err(|e| format!("cannot save the vault list {}: {}", next.display(), e))?;
    fs::rename(&next, file).map_err(|e| format!("cannot save the vault list {}: {}", file.display(), e))
}

/// why `path` cannot be a vault, if it cannot: a grant covers the whole folder, so a
/// relative path, a root, and the home folder itself are refused
fn refusal(path: &Path, home: &Path) -> Option<String> {
    let shown: std::path::Display<'_> = path.display();
    if !path.is_absolute() {
        return Some(format!("\"{shown}\" is not an absolute path, so it cannot be a vault"));
    }
    // a ".." part can spell the home folder or a root another way
    if path.components().any(|c| c == Component::ParentDir) {
        return Some(format!("\"{shown}\" has a \"..\" part, so it cannot be a vault"));
    }
    if !path.components().any(|c| matches!(c, Component::Normal(_))) {
        return Some(format!("\"{shown}\" is the root of a disk, so it cannot be a vault"));
    }
    if path == home {
        return Some(format!("\"{shown}\" is the home folder itself, so it cannot be a vault; pick a folder inside it"));
    }
    // a symlink to the home folder or a root, or either spelled in another case where the disk
    // ignores case, grants the same folder; a path that does not resolve lists as missing or
    // unreadable (on_disk), so there is nothing to compare
    if let Ok(real) = fs::canonicalize(path) {
        if !real.components().any(|c| matches!(c, Component::Normal(_))) {
            return Some(format!("\"{shown}\" leads to the root of a disk, so it cannot be a vault"));
        }
        // a home folder that does not resolve is compared as spelled
        let real_home: PathBuf = fs::canonicalize(home).unwrap_or_else(|_| home.to_path_buf());
        if real == real_home {
            return Some(format!("\"{shown}\" leads to the home folder itself, so it cannot be a vault; pick a folder inside it"));
        }
    }
    None
}

/// the folder `name` inside `location`: one plain folder name, never a dot folder
fn new_vault_path(location: &Path, name: &str) -> Result<PathBuf, String> {
    let components: Vec<Component<'_>> = Path::new(name).components().collect();
    let plain: bool = matches!(components.as_slice(), [Component::Normal(_)])
        && !name.contains('/')
        && !name.contains(MAIN_SEPARATOR)
        && !name.starts_with('.');
    if !plain {
        return Err(format!("a new vault needs a plain folder name, not \"{name}\""));
    }
    Ok(location.join(name))
}

/// what is at `folder`: nothing, or a folder checked for entries and for a `.tendr`
/// entry; a file, or a folder that cannot be checked, is an error naming it
fn probe_target(folder: &Path) -> Result<VaultTarget, String> {
    let metadata: fs::Metadata = match fs::metadata(folder) {
        Ok(metadata) => metadata,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => {
            return Ok(VaultTarget { exists: false, non_empty: false, is_vault: false });
        }
        Err(e) => return Err(cannot_check(folder, e)),
    };
    if !metadata.is_dir() {
        return Err(format!("{} is a file, not a folder", folder.display()));
    }
    let is_vault: bool = folder.join(".tendr").try_exists().map_err(|e| cannot_check(folder, e))?;
    let non_empty: bool = fs::read_dir(folder).map_err(|e| cannot_check(folder, e))?.next().is_some();
    Ok(VaultTarget { exists: true, non_empty, is_vault })
}

/// `vault` as it is on disk now: one with no error whose folder or `.tendr` marker is gone
/// lists as missing. It only looks, so listing never creates the folder or the marker
fn on_disk(vault: ListedVault) -> ListedVault {
    if vault.error.is_some() {
        return vault;
    }
    let folder: &Path = Path::new(&vault.path);
    let error: Option<String> = match probe_target(folder) {
        Ok(VaultTarget { exists: false, .. }) => Some(format!("missing: {} does not exist", folder.display())),
        Ok(VaultTarget { is_vault: false, .. }) => {
            Some(format!("missing: {} has no .tendr folder, so it is not a vault", folder.display()))
        }
        Ok(_) => None,
        Err(e) => Some(e),
    };
    ListedVault { error, ..vault }
}

fn cannot_check(folder: &Path, e: std::io::Error) -> String {
    format!("cannot check {}: {e}", folder.display())
}

/// a picked vault's name in the list: its folder's name, else its whole path
fn folder_name(path: &Path) -> String {
    match path.file_name() {
        Some(name) => name.to_string_lossy().into_owned(),
        None => path.display().to_string(),
    }
}

/// the native folder dialog over `window`; None when the user cancels
fn pick_folder(app: &AppHandle, window: &Window) -> Result<Option<PathBuf>, String> {
    match app.dialog().file().set_parent(window).blocking_pick_folder() {
        Some(folder) => folder.simplified().into_path().map(Some).map_err(|e| e.to_string()),
        None => Ok(None),
    }
}

fn lock<'a>(registry: &'a State<'_, Mutex<VaultRegistry>>) -> Result<MutexGuard<'a, VaultRegistry>, String> {
    registry.lock().map_err(|e| e.to_string())
}

/// the bounds of the vaults the custom commands serve now; the lock is held only to copy the list
pub(crate) fn listed_bounds(registry: &State<'_, Mutex<VaultRegistry>>) -> Result<VaultBounds, String> {
    let (vaults, files, profile): (Vec<String>, Vec<PathBuf>, Vec<PathBuf>) = {
        let registry: MutexGuard<'_, VaultRegistry> = lock(registry)?;
        (registry.granted()?, registry.files(), registry.profile())
    };
    Ok(VaultBounds::new(&vaults, &files, &profile))
}

// commands

#[tauri::command]
pub fn list_vaults(registry: State<'_, Mutex<VaultRegistry>>) -> Result<Vec<ListedVault>, String> {
    // the lock is held only to copy the list; the disk checks run without it
    let vaults: Vec<ListedVault> = lock(&registry)?.listed()?;
    Ok(vaults.into_iter().map(on_disk).collect())
}

/// open the folder dialog and list the picked folder as a vault; None when the user cancels
#[tauri::command]
pub async fn pick_vault(
    app: AppHandle,
    window: Window,
    registry: State<'_, Mutex<VaultRegistry>>,
) -> Result<Option<ListedVault>, String> {
    let folder: PathBuf = match pick_folder(&app, &window)? {
        Some(folder) => folder,
        None => return Ok(None),
    };
    let mut registry: MutexGuard<'_, VaultRegistry> = lock(&registry)?;
    let list: Vec<PathBuf> = registry.files();
    let profile: Vec<PathBuf> = registry.profile();
    let vault: ListedVault = registry.admit(&folder, |path: &str| grant_vault(&app, path, &list, &profile))?;
    Ok(Some(vault))
}

/// open the folder dialog for a new vault's location; None when the user cancels
#[tauri::command]
pub async fn pick_vault_location(
    app: AppHandle,
    window: Window,
    registry: State<'_, Mutex<VaultRegistry>>,
) -> Result<Option<String>, String> {
    let folder: PathBuf = match pick_folder(&app, &window)? {
        Some(folder) => folder,
        None => return Ok(None),
    };
    let path: String = lock(&registry)?.pick_location(folder)?;
    Ok(Some(path))
}

/// what is at the folder `name` inside the last picked location, for the new-vault form
#[tauri::command]
pub fn probe_vault_in_location(name: String, registry: State<'_, Mutex<VaultRegistry>>) -> Result<VaultTarget, String> {
    // the lock is held only to name the folder; the disk checks run without it
    let folder: PathBuf = lock(&registry)?.location_vault(&name)?;
    probe_target(&folder)
}

/// list the folder `name` inside the last picked location as a vault
#[tauri::command]
pub fn add_vault_in_location(
    app: AppHandle,
    name: String,
    registry: State<'_, Mutex<VaultRegistry>>,
) -> Result<ListedVault, String> {
    let mut registry: MutexGuard<'_, VaultRegistry> = lock(&registry)?;
    let folder: PathBuf = registry.location_vault(&name)?;
    let list: Vec<PathBuf> = registry.files();
    let profile: Vec<PathBuf> = registry.profile();
    registry.admit(&folder, |path: &str| grant_vault(&app, path, &list, &profile))
}

/// drop a vault from the list; its grant lasts until the app restarts
#[tauri::command]
pub fn remove_vault(path: String, registry: State<'_, Mutex<VaultRegistry>>) -> Result<(), String> {
    lock(&registry)?.remove(&path)
}

#[tauri::command]
pub fn rename_vault(path: String, name: String, registry: State<'_, Mutex<VaultRegistry>>) -> Result<(), String> {
    lock(&registry)?.rename(&path, &name)
}

#[cfg(test)]
#[path = "../../test/vault/registry.rs"]
mod tests;
