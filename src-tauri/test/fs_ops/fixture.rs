//! the fixture the fs_ops unit tests share: child module of src/fs_ops/mod.rs via #[path].

use crate::vault::bounds::VaultBounds;
use crate::vault::registry::{REGISTRY_FILE, REGISTRY_NEXT};
use std::fs;
use std::path::{Path, PathBuf};

/// a listed vault of nested files and decoys, in a stand-in home that also holds a
/// key in `.ssh` and the vault list in its app config folder
pub(super) struct Fixture {
    _dir: tempfile::TempDir,
    pub(super) home: PathBuf,
    vault: PathBuf,
    pub(super) config: PathBuf,
    pub(super) bounds: VaultBounds,
}

impl Fixture {
    /// the vault folder
    pub(super) fn path(&self) -> &Path {
        &self.vault
    }

    pub(super) fn key(&self) -> PathBuf {
        self.home.join(".ssh/id_ed25519")
    }

    /// the folder that holds the app config folder, listed as a vault in place of the fixture's
    pub(super) fn library(&self) -> PathBuf {
        self.home.join("Library")
    }

    /// bounds that list `vault` in place of the fixture's vault, with no webview profile
    pub(super) fn listing(&self, vault: &Path) -> VaultBounds {
        VaultBounds::new(&[text(vault)], &[self.config.join(REGISTRY_FILE), self.config.join(REGISTRY_NEXT)], &[])
    }

    /// the webview profile beside the app config folder, made with a storage file and a dot file
    pub(super) fn make_profile(&self) -> PathBuf {
        let profile = self.home.join("Library/WebKit/io.wikibonsai.tendr");
        fs::create_dir_all(profile.join("LocalStorage")).unwrap();
        fs::write(profile.join("LocalStorage/localhost.sqlite3"), "storage").unwrap();
        fs::write(profile.join(".salt"), "salt").unwrap();
        profile
    }

    /// bounds that list `vault` in place of the fixture's vault, with the webview profile at `profile`
    pub(super) fn listing_with_profile(&self, vault: &Path, profile: &Path) -> VaultBounds {
        self.listing_with_webview(vault, &[profile.to_path_buf()])
    }

    /// `Library/HTTPStorages`, which holds the cookie store
    pub(super) fn storages(&self) -> PathBuf {
        self.home.join("Library/HTTPStorages")
    }

    /// the cookie store beside the app config folder: the cookie file and the folder beside it
    /// with a database inside
    pub(super) fn make_cookie_store(&self) -> Vec<PathBuf> {
        let file = self.storages().join("io.wikibonsai.tendr.binarycookies");
        let folder = self.storages().join("io.wikibonsai.tendr");
        fs::create_dir_all(&folder).unwrap();
        fs::write(&file, "cookies").unwrap();
        fs::write(folder.join("httpstorages.sqlite"), "storage").unwrap();
        vec![file, folder]
    }

    /// bounds that list `vault` in place of the fixture's vault, with the webview profile's paths at `webview`
    pub(super) fn listing_with_webview(&self, vault: &Path, webview: &[PathBuf]) -> VaultBounds {
        let registry = [self.config.join(REGISTRY_FILE), self.config.join(REGISTRY_NEXT)];
        VaultBounds::new(&[text(vault)], &registry, webview)
    }

    /// the paths outside the vault that every command refuses
    pub(super) fn outside(&self) -> Vec<PathBuf> {
        vec![self.home.clone(), self.home.join(".ssh"), self.key(), self.config.join(REGISTRY_FILE), PathBuf::from("/")]
    }
}

pub(super) fn text(path: &Path) -> String {
    path.to_str().unwrap().to_string()
}

pub(super) fn fixture() -> Fixture {
    let dir = tempfile::tempdir().expect("tempdir");
    let home = dir.path().join("home");
    let root = home.join("notes");
    fs::create_dir_all(&root).unwrap();
    fs::write(root.join("note.md"), "# note\n").unwrap();
    fs::create_dir_all(root.join("bonsai/entries")).unwrap();
    fs::write(root.join("bonsai/entries/e.md"), "entry 🌱\n").unwrap();
    fs::write(root.join("bonsai/readme.txt"), "not md").unwrap();
    fs::create_dir_all(root.join(".tendr")).unwrap();
    fs::write(root.join(".tendr/state.md"), "hidden dir").unwrap();
    fs::write(root.join(".hidden.md"), "hidden file").unwrap();
    fs::create_dir_all(root.join("node_modules/pkg")).unwrap();
    fs::write(root.join("node_modules/pkg/x.md"), "dep").unwrap();
    fs::create_dir_all(home.join(".ssh")).unwrap();
    fs::write(home.join(".ssh/id_ed25519"), "key\n").unwrap();
    let config = home.join("Library/tendr");
    fs::create_dir_all(&config).unwrap();
    fs::write(config.join(REGISTRY_FILE), "[]").unwrap();
    fs::write(config.join(REGISTRY_NEXT), "[]").unwrap();
    fs::write(config.join("window-state.json"), "{}").unwrap();
    let bounds = VaultBounds::new(&[text(&root)], &[config.join(REGISTRY_FILE), config.join(REGISTRY_NEXT)], &[]);
    Fixture { _dir: dir, home, vault: root, config, bounds }
}
