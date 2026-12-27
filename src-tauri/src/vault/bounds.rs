//! Vault bounds: the custom commands take a path from the webview, so each one
//! touches only a path at or inside a listed vault. A path is first checked as
//! spelled: absolute, no ".." part, and under a listed vault's path or its real
//! path, so a refusal never tells whether a path outside exists. It is then
//! resolved: its entry (its folder resolved, a final symlink kept as the link) and
//! its target (every symlink followed) must both sit inside a listed vault's real
//! path. The vault list's own files and the webview profile (its folders and the cookie
//! store: cookies, local storage, caches) are out of bounds even inside a vault, spelled
//! in any letter case, since a disk that ignores case lands a new path spelled in another
//! case on them. A move's or a write's destination may not exist yet: it resolves through its
//! folder, which must exist, so a symlinked folder on the way is followed. A new folder
//! resolves through the folders above it that exist. A listed vault whose folder is not on
//! disk yet is its location resolved with its name kept, so a new vault's init makes the
//! folder and writes inside it. A file the user picked in the save
//! dialog may sit outside every vault, and is still never the vault list or in the webview
//! profile. A path may also be told
//! hidden (a dot name inside its vault other than `.tendr`), a vault root, or a folder
//! that holds the vault list or the webview profile, for the commands that act on
//! everything inside a folder.

use std::fs;
use std::path::{Component, Path, PathBuf};

/// one listed vault: its path as listed, and its real path when it resolves
struct Vault {
    listed: PathBuf,
    real: Option<PathBuf>,
}

/// the listed vaults the custom commands may touch, and the vault list's files and the
/// webview profile they may not
pub struct VaultBounds {
    vaults: Vec<Vault>,
    /// the vault list's files, their folder resolved when it exists
    registry: Vec<PathBuf>,
    /// the webview profile's paths, its folders and the cookie store, resolved when they exist
    profile: Vec<PathBuf>,
}

/// where a path in bounds sits and where it leads
#[derive(Debug, PartialEq)]
pub struct Resolved {
    /// the path with its folder resolved; a final symlink stays the link
    pub entry: PathBuf,
    /// the path with every symlink followed
    pub target: PathBuf,
}

/// why a command does not serve a path
#[derive(Debug, PartialEq)]
pub enum Unserved {
    /// outside every listed vault, leading out of one, or the vault list; the message names the path
    Refused(String),
    /// inside a listed vault but it does not resolve, e.g. it is missing; the io error
    Unreadable(String),
}

impl Unserved {
    /// the message for the webview: a refusal as is, an io error worded by `unreadable`
    pub fn message(self, unreadable: impl FnOnce(String) -> String) -> String {
        match self {
            Unserved::Refused(message) => message,
            Unserved::Unreadable(error) => unreadable(error),
        }
    }
}

impl VaultBounds {
    /// the bounds of the vaults at `vaults`, with the vault list's files at `registry` and
    /// the webview profile's paths at `profile`
    pub fn new(vaults: &[String], registry: &[PathBuf], profile: &[PathBuf]) -> VaultBounds {
        let vaults: Vec<Vault> = vaults
            .iter()
            .map(|path| Vault {
                listed: PathBuf::from(path),
                // a vault whose folder is not on disk yet (a new vault is listed before its init
                // makes the folder) resolves through its location; one that does not resolve at
                // all (its location is missing, or its drive is out) holds no real path, so a
                // path in it then fails to resolve and says why
                real: fs::canonicalize(path).ok().or_else(|| real_entry(Path::new(path)).ok()),
            })
            .collect();
        // a vault list whose folder does not exist yet has no file to protect; its path stays as given
        let registry: Vec<PathBuf> = registry.iter().map(|file| real_entry(file).unwrap_or_else(|_| file.clone())).collect();
        // a profile path that does not exist yet holds no file; it stays as given
        let profile: Vec<PathBuf> =
            profile.iter().map(|folder| fs::canonicalize(folder).unwrap_or_else(|_| folder.clone())).collect();
        VaultBounds { vaults, registry, profile }
    }

    /// where `path` sits and leads, when both are at or inside a listed vault and neither is the
    /// vault list or in the webview profile
    pub fn resolve(&self, path: &str) -> Result<Resolved, Unserved> {
        let asked: &Path = Path::new(path);
        if !self.spelled_inside(asked) {
            return Err(Unserved::Refused(format!("\"{path}\" is not inside a listed vault")));
        }
        let unreadable: fn(std::io::Error) -> Unserved = |e| Unserved::Unreadable(e.to_string());
        let target: PathBuf = fs::canonicalize(asked).map_err(unreadable)?;
        // only a final symlink sits apart from its target
        let link: bool = fs::symlink_metadata(asked).map_err(unreadable)?.file_type().is_symlink();
        let entry: PathBuf = if link { real_entry(asked).map_err(unreadable)? } else { target.clone() };
        self.admit(path, entry, target)
    }

    /// where a move's destination sits, when it is at or inside a listed vault and is neither
    /// the vault list nor in the webview profile. Its folder must exist and is resolved, so a
    /// symlinked folder on the way is followed; its last part keeps its spelling, so a case
    /// only rename lands in the new case and a link there is replaced, not followed. A path
    /// that exists also leads to its target, which must pass too
    pub fn resolve_destination(&self, path: &str) -> Result<Resolved, Unserved> {
        let asked: &Path = Path::new(path);
        if !self.spelled_inside(asked) {
            return Err(Unserved::Refused(format!("\"{path}\" is not inside a listed vault")));
        }
        let unreadable: fn(std::io::Error) -> Unserved = |e| Unserved::Unreadable(e.to_string());
        let entry: PathBuf = real_entry(asked).map_err(unreadable)?;
        let target: PathBuf = match fs::canonicalize(asked) {
            Ok(target) => target,
            // nothing there yet, or a dangling link the move replaces
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => entry.clone(),
            Err(e) => return Err(unreadable(e)),
        };
        self.admit(path, entry, target)
    }

    /// where a new folder lands, when it is at or inside a listed vault and is neither the vault
    /// list nor in the webview profile. The folders on its way that exist are resolved, so a
    /// symlinked folder is followed; the parts that do not exist yet keep their spelling
    pub fn resolve_new_folder(&self, path: &str) -> Result<Resolved, Unserved> {
        let asked: &Path = Path::new(path);
        if !self.spelled_inside(asked) {
            return Err(Unserved::Refused(format!("\"{path}\" is not inside a listed vault")));
        }
        let mut missing: Vec<&std::ffi::OsStr> = Vec::new();
        let mut existing: &Path = asked;
        let real: PathBuf = loop {
            match fs::canonicalize(existing) {
                Ok(real) => break real,
                Err(e) if e.kind() == std::io::ErrorKind::NotFound => match (existing.parent(), existing.file_name()) {
                    (Some(parent), Some(name)) => {
                        missing.push(name);
                        existing = parent;
                    }
                    _ => return Err(Unserved::Unreadable(e.to_string())),
                },
                Err(e) => return Err(Unserved::Unreadable(e.to_string())),
            }
        };
        let target: PathBuf = missing.iter().rev().fold(real, |folder, name| folder.join(name));
        self.admit(path, target.clone(), target)
    }

    /// where a file the user picked in the save dialog sits: absolute with no ".." part, its
    /// folder resolved as for a move's destination, and neither it nor what it leads to the
    /// vault list or in the webview profile. It may sit outside every listed vault
    pub fn resolve_picked(&self, path: &str) -> Result<Resolved, Unserved> {
        let asked: &Path = Path::new(path);
        if !asked.is_absolute() || asked.components().any(|c| c == Component::ParentDir) {
            return Err(Unserved::Refused(format!("\"{path}\" is not an absolute path without a \"..\" part")));
        }
        let unreadable: fn(std::io::Error) -> Unserved = |e| Unserved::Unreadable(e.to_string());
        let entry: PathBuf = real_entry(asked).map_err(unreadable)?;
        let target: PathBuf = match fs::canonicalize(asked) {
            Ok(target) => target,
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => entry.clone(),
            Err(e) => return Err(unreadable(e)),
        };
        self.protect(path, entry, target)
    }

    /// `entry` and `target` as Resolved, when both sit inside a listed vault and neither is the
    /// vault list or in the webview profile
    fn admit(&self, path: &str, entry: PathBuf, target: PathBuf) -> Result<Resolved, Unserved> {
        if !self.inside(&entry) || !self.inside(&target) {
            return Err(Unserved::Refused(format!("\"{path}\" leads outside every listed vault")));
        }
        self.protect(path, entry, target)
    }

    /// `entry` and `target` as Resolved, when neither is the vault list or in the webview profile
    fn protect(&self, path: &str, entry: PathBuf, target: PathBuf) -> Result<Resolved, Unserved> {
        if self.is_registry(&entry) || self.is_registry(&target) {
            return Err(Unserved::Refused(format!("\"{path}\" is the vault list, which no command touches")));
        }
        if self.in_profile(&entry) || self.in_profile(&target) {
            return Err(Unserved::Refused(format!("\"{path}\" is in the webview profile, which no command touches")));
        }
        Ok(Resolved { entry, target })
    }

    /// whether the real path `real` is one of the vault list's files, in any letter case
    pub fn is_registry(&self, real: &Path) -> bool {
        self.registry.iter().any(|file| same_path(file, real))
    }

    /// whether `resolved` is one of the vault list's files or a folder that holds one, in any letter case
    pub fn holds_registry(&self, resolved: &Resolved) -> bool {
        self.registry.iter().any(|file| under(file, &resolved.entry) || under(file, &resolved.target))
    }

    /// whether the real path `real` is a webview profile path or sits inside one, in any letter case
    pub fn in_profile(&self, real: &Path) -> bool {
        self.profile.iter().any(|path| under(real, path))
    }

    /// whether `resolved` is a webview profile path or a folder that holds one, in any letter case
    pub fn holds_profile(&self, resolved: &Resolved) -> bool {
        self.profile.iter().any(|path| under(path, &resolved.entry) || under(path, &resolved.target))
    }

    /// whether `resolved` is a listed vault's own folder
    pub fn is_vault_root(&self, resolved: &Resolved) -> bool {
        self.vaults
            .iter()
            .filter_map(|vault| vault.real.as_deref())
            .any(|root| root == resolved.entry || root == resolved.target)
    }

    /// whether `resolved` is, or sits in, a dot-named file or folder inside its vault other
    /// than `.tendr`, counted from the innermost listed vault that holds it
    pub fn hidden(&self, resolved: &Resolved) -> bool {
        self.hidden_in_vault(&resolved.entry) || self.hidden_in_vault(&resolved.target)
    }

    fn hidden_in_vault(&self, real: &Path) -> bool {
        let rest: Option<&Path> = self
            .vaults
            .iter()
            .filter_map(|vault| vault.real.as_deref())
            .filter_map(|root| real.strip_prefix(root).ok())
            .min_by_key(|rest| rest.components().count());
        match rest {
            Some(rest) => rest.components().any(is_hidden_part),
            // resolve admits only paths inside a vault, so a path outside one never reaches here
            None => true,
        }
    }

    /// whether `path` is spelled as a listed vault or a path under one, with no ".." part
    fn spelled_inside(&self, path: &Path) -> bool {
        path.is_absolute()
            && !path.components().any(|c| c == Component::ParentDir)
            && self.vaults.iter().any(|vault| {
                path.starts_with(&vault.listed) || vault.real.as_deref().is_some_and(|real| path.starts_with(real))
            })
    }

    /// whether the real path `real` is at or inside a listed vault's real path
    fn inside(&self, real: &Path) -> bool {
        self.vaults.iter().any(|vault| vault.real.as_deref().is_some_and(|root| real.starts_with(root)))
    }
}

/// a dot-named part other than `.tendr`, the folder the app keeps its vault state in
fn is_hidden_part(part: Component<'_>) -> bool {
    match part {
        Component::Normal(name) => {
            let name: std::borrow::Cow<'_, str> = name.to_string_lossy();
            name.starts_with('.') && name != ".tendr"
        }
        _ => false,
    }
}

/// whether `path` is `folder` or sits inside it, their parts compared in any letter case
fn under(path: &Path, folder: &Path) -> bool {
    let mut parts: std::path::Components<'_> = path.components();
    folder.components().all(|part| parts.next().is_some_and(|other| same_part(part, other)))
}

/// whether `a` and `b` are one path, their parts compared in any letter case
fn same_path(a: &Path, b: &Path) -> bool {
    under(a, b) && a.components().count() == b.components().count()
}

/// whether two path parts are one name in any letter case
fn same_part(a: Component<'_>, b: Component<'_>) -> bool {
    match (a, b) {
        (Component::Normal(a), Component::Normal(b)) => a.to_string_lossy().to_lowercase() == b.to_string_lossy().to_lowercase(),
        (a, b) => a == b,
    }
}

/// `path` with its folder resolved and its last part kept, so a final symlink stays the link
pub(crate) fn real_entry(path: &Path) -> std::io::Result<PathBuf> {
    match (path.parent(), path.file_name()) {
        (Some(folder), Some(name)) => Ok(fs::canonicalize(folder)?.join(name)),
        _ => fs::canonicalize(path),
    }
}

#[cfg(test)]
#[path = "../../test/vault/bounds.rs"]
mod tests;
