//! vault::registry unit tests: child module of src/vault/registry.rs via #[path], so
//! private items stay testable without going pub.

use super::{
    folder_name, new_vault_path, on_disk, path_text, probe_target, read_registry, refusal, write_registry,
    ListedVault, VaultEntry, VaultRegistry, VaultTarget, REGISTRY_FILE, REGISTRY_NEXT,
};
use std::fs;
use std::path::{Path, PathBuf};

const HOME: &str = "/Users/u";
/// a webview profile folder inside a home, as macOS keeps WKWebView's data store
const PROFILE: &str = "Library/WebKit/io.wikibonsai.tendr";

fn entry(path: &str, name: &str) -> VaultEntry {
    VaultEntry { path: path.to_string(), name: name.to_string() }
}

fn listed(path: &str, name: &str) -> ListedVault {
    ListedVault { path: path.to_string(), name: name.to_string(), error: None }
}

fn registry_file(dir: &Path) -> PathBuf {
    dir.join(REGISTRY_FILE)
}

/// the registry saved in `file`, for a user whose home folder is HOME
fn load(file: PathBuf) -> VaultRegistry {
    VaultRegistry::load(file, PathBuf::from(HOME), vec![PathBuf::from(HOME).join(PROFILE)])
}

/// a registry loaded from a file that already lists `entries`
fn saved(dir: &Path, entries: &[VaultEntry]) -> VaultRegistry {
    write_registry(&registry_file(dir), entries).unwrap();
    load(registry_file(dir))
}

// read_registry / write_registry: success

#[test]
fn a_missing_registry_lists_no_vaults() {
    let dir = tempfile::tempdir().unwrap();
    assert_eq!(read_registry(&registry_file(dir.path())), Ok(vec![]));
}

#[test]
fn the_registry_round_trips_its_entries() {
    let dir = tempfile::tempdir().unwrap();
    let file = registry_file(dir.path());
    let entries = vec![entry("/g/a", "a"), entry("/g/b", "Beta")];
    write_registry(&file, &entries).unwrap();
    assert_eq!(read_registry(&file), Ok(entries));
}

// read_registry / write_registry: edges

#[test]
fn writing_creates_the_app_config_folder() {
    let dir = tempfile::tempdir().unwrap();
    let file = dir.path().join("config").join(REGISTRY_FILE);
    write_registry(&file, &[entry("/g/a", "a")]).unwrap();
    assert_eq!(read_registry(&file), Ok(vec![entry("/g/a", "a")]));
}

#[test]
fn writing_leaves_only_the_registry_in_its_folder() {
    let dir = tempfile::tempdir().unwrap();
    write_registry(&registry_file(dir.path()), &[entry("/g/a", "a")]).unwrap();
    let names: Vec<String> = fs::read_dir(dir.path())
        .unwrap()
        .map(|e| e.unwrap().file_name().to_string_lossy().into_owned())
        .collect();
    assert_eq!(names, vec![REGISTRY_FILE.to_string()]);
    assert!(!dir.path().join(REGISTRY_NEXT).exists());
}

// read_registry / write_registry: failure

#[test]
fn a_corrupt_registry_is_an_error_naming_the_file() {
    let dir = tempfile::tempdir().unwrap();
    let file = registry_file(dir.path());
    fs::write(&file, "{not json").unwrap();
    let err = read_registry(&file).unwrap_err();
    assert!(err.contains(&file.display().to_string()), "{err}");
}

#[test]
fn a_registry_of_the_wrong_shape_is_an_error() {
    let dir = tempfile::tempdir().unwrap();
    let file = registry_file(dir.path());
    fs::write(&file, r#"{"path":"/g/a","name":"a"}"#).unwrap();
    assert!(read_registry(&file).is_err());
}

#[test]
fn an_unreadable_registry_is_an_error() {
    let dir = tempfile::tempdir().unwrap();
    let file = registry_file(dir.path());
    fs::create_dir(&file).unwrap(); // a folder where the file belongs
    let err = read_registry(&file).unwrap_err();
    assert!(err.contains(&file.display().to_string()), "{err}");
}

#[test]
fn writing_where_the_folder_cannot_be_made_is_an_error() {
    let dir = tempfile::tempdir().unwrap();
    let blocker = dir.path().join("config");
    fs::write(&blocker, "a file where the folder belongs").unwrap();
    assert!(write_registry(&blocker.join(REGISTRY_FILE), &[]).is_err());
}

// VaultRegistry: success

#[test]
fn a_loaded_registry_lists_its_saved_vaults() {
    let dir = tempfile::tempdir().unwrap();
    let registry = saved(dir.path(), &[entry("/g/a", "a"), entry("/g/b", "b")]);
    assert_eq!(registry.listed(), Ok(vec![listed("/g/a", "a"), listed("/g/b", "b")]));
}

#[test]
fn adding_a_vault_lists_and_saves_it() {
    let dir = tempfile::tempdir().unwrap();
    let mut registry = saved(dir.path(), &[entry("/g/a", "a")]);
    registry.add(entry("/g/b", "b")).unwrap();
    assert_eq!(registry.listed(), Ok(vec![listed("/g/a", "a"), listed("/g/b", "b")]));
    assert_eq!(read_registry(&registry_file(dir.path())), Ok(vec![entry("/g/a", "a"), entry("/g/b", "b")]));
}

#[test]
fn removing_a_vault_lists_and_saves_the_rest() {
    let dir = tempfile::tempdir().unwrap();
    let mut registry = saved(dir.path(), &[entry("/g/a", "a"), entry("/g/b", "b")]);
    registry.remove("/g/a").unwrap();
    assert_eq!(registry.listed(), Ok(vec![listed("/g/b", "b")]));
    assert_eq!(read_registry(&registry_file(dir.path())), Ok(vec![entry("/g/b", "b")]));
}

#[test]
fn renaming_a_vault_changes_only_its_name() {
    let dir = tempfile::tempdir().unwrap();
    let mut registry = saved(dir.path(), &[entry("/g/a", "a"), entry("/g/b", "b")]);
    registry.rename("/g/a", "Alpha").unwrap();
    assert_eq!(registry.listed(), Ok(vec![listed("/g/a", "Alpha"), listed("/g/b", "b")]));
    assert_eq!(read_registry(&registry_file(dir.path())), Ok(vec![entry("/g/a", "Alpha"), entry("/g/b", "b")]));
}

#[test]
fn startup_grants_every_listed_vault() {
    let dir = tempfile::tempdir().unwrap();
    let mut registry = saved(dir.path(), &[entry("/g/a", "a"), entry("/g/b", "b")]);
    let mut granted: Vec<String> = Vec::new();
    registry.grant_listed(|path: &str| {
        granted.push(path.to_string());
        Ok(())
    });
    assert_eq!(granted, vec!["/g/a", "/g/b"]);
    assert_eq!(registry.listed(), Ok(vec![listed("/g/a", "a"), listed("/g/b", "b")]));
}

#[test]
fn a_picked_folder_is_granted_then_listed_under_its_folder_name() {
    let dir = tempfile::tempdir().unwrap();
    let mut registry = saved(dir.path(), &[]);
    let mut granted: Vec<String> = Vec::new();
    let vault = registry
        .admit(Path::new("/g/my notes"), |path: &str| {
            granted.push(path.to_string());
            Ok(())
        })
        .unwrap();
    assert_eq!(vault, listed("/g/my notes", "my notes"));
    assert_eq!(granted, vec!["/g/my notes"]);
    assert_eq!(read_registry(&registry_file(dir.path())), Ok(vec![entry("/g/my notes", "my notes")]));
}

// VaultRegistry: edges

#[test]
fn re_adding_a_listed_folder_keeps_one_entry_under_the_new_name() {
    // path is the vault's identity: it keys the vault list in the webview
    let dir = tempfile::tempdir().unwrap();
    let mut registry = saved(dir.path(), &[entry("/g/me", "me")]);
    registry.add(entry("/g/me", "Me")).unwrap();
    assert_eq!(registry.listed(), Ok(vec![listed("/g/me", "Me")]));
}

#[test]
fn removing_an_unlisted_path_changes_nothing() {
    let dir = tempfile::tempdir().unwrap();
    let mut registry = saved(dir.path(), &[entry("/g/a", "a")]);
    registry.remove("/g/nope").unwrap();
    assert_eq!(registry.listed(), Ok(vec![listed("/g/a", "a")]));
}

#[test]
fn a_registry_with_no_file_yet_lists_no_vaults() {
    let dir = tempfile::tempdir().unwrap();
    let registry = load(registry_file(dir.path()));
    assert_eq!(registry.listed(), Ok(vec![]));
}

// VaultRegistry: failure

#[test]
fn renaming_an_unlisted_path_is_an_error() {
    let dir = tempfile::tempdir().unwrap();
    let mut registry = saved(dir.path(), &[entry("/g/a", "a")]);
    assert!(registry.rename("/g/nope", "x").is_err());
    assert_eq!(registry.listed(), Ok(vec![listed("/g/a", "a")]));
}

#[test]
fn renaming_to_an_empty_name_is_an_error() {
    let dir = tempfile::tempdir().unwrap();
    let mut registry = saved(dir.path(), &[entry("/g/a", "a")]);
    assert!(registry.rename("/g/a", "  ").is_err());
    assert_eq!(registry.listed(), Ok(vec![listed("/g/a", "a")]));
}

#[test]
fn a_corrupt_registry_lists_as_an_error_not_as_no_vaults() {
    let dir = tempfile::tempdir().unwrap();
    fs::write(registry_file(dir.path()), "{not json").unwrap();
    let registry = load(registry_file(dir.path()));
    let err = registry.listed().unwrap_err();
    assert!(err.contains(REGISTRY_FILE), "{err}");
}

#[test]
fn a_corrupt_registry_refuses_every_change_and_stays_on_disk() {
    let dir = tempfile::tempdir().unwrap();
    let file = registry_file(dir.path());
    fs::write(&file, "{not json").unwrap();
    let mut registry = load(file.clone());
    assert!(registry.add(entry("/g/a", "a")).is_err());
    assert!(registry.remove("/g/a").is_err());
    assert!(registry.rename("/g/a", "A").is_err());
    assert_eq!(fs::read_to_string(&file).unwrap(), "{not json");
}

#[test]
fn a_vault_whose_grant_fails_at_startup_lists_with_the_reason() {
    let dir = tempfile::tempdir().unwrap();
    let mut registry = saved(dir.path(), &[entry("/g/a", "a"), entry("/g/b", "b")]);
    registry.grant_listed(|path: &str| if path == "/g/a" { Err("scope refused".to_string()) } else { Ok(()) });
    let vaults: Vec<ListedVault> = registry.listed().unwrap();
    assert_eq!(vaults[0].error.as_deref(), Some("scope refused"));
    assert_eq!(vaults[1].error, None);
}

#[test]
fn a_corrupt_registry_grants_nothing_at_startup() {
    let dir = tempfile::tempdir().unwrap();
    fs::write(registry_file(dir.path()), "{not json").unwrap();
    let mut registry = load(registry_file(dir.path()));
    registry.grant_listed(|path: &str| panic!("granted {path}"));
    assert!(registry.listed().is_err());
}

#[test]
fn a_picked_folder_whose_grant_fails_is_not_listed() {
    let dir = tempfile::tempdir().unwrap();
    let mut registry = saved(dir.path(), &[entry("/g/a", "a")]);
    let err = registry.admit(Path::new("/g/b"), |_: &str| Err("scope refused".to_string())).unwrap_err();
    assert_eq!(err, "scope refused");
    assert_eq!(registry.listed(), Ok(vec![listed("/g/a", "a")]));
    assert_eq!(read_registry(&registry_file(dir.path())), Ok(vec![entry("/g/a", "a")]));
}

#[test]
fn a_corrupt_registry_admits_and_grants_nothing() {
    let dir = tempfile::tempdir().unwrap();
    let file = registry_file(dir.path());
    fs::write(&file, "{not json").unwrap();
    let mut registry = load(file.clone());
    assert!(registry.admit(Path::new("/g/a"), |path: &str| panic!("granted {path}")).is_err());
    assert_eq!(fs::read_to_string(&file).unwrap(), "{not json");
}

#[test]
fn re_picking_a_vault_whose_grant_failed_clears_the_reason() {
    let dir = tempfile::tempdir().unwrap();
    let mut registry = saved(dir.path(), &[entry("/g/a", "a")]);
    registry.grant_listed(|_: &str| Err("scope refused".to_string()));
    registry.admit(Path::new("/g/a"), |_: &str| Ok(())).unwrap();
    assert_eq!(registry.listed(), Ok(vec![listed("/g/a", "a")]));
}

#[test]
fn a_failed_save_leaves_the_listed_vaults_unchanged() {
    let dir = tempfile::tempdir().unwrap();
    let config = dir.path().join("config");
    let mut registry = load(config.join(REGISTRY_FILE));
    fs::write(&config, "a file where the folder belongs").unwrap();
    assert!(registry.add(entry("/g/a", "a")).is_err());
    assert_eq!(registry.listed(), Ok(vec![]));
}

// a new vault inside the picked location

#[test]
fn a_new_vault_is_the_named_folder_inside_the_location() {
    assert_eq!(new_vault_path(Path::new("/g/loc"), "notes"), Ok(PathBuf::from("/g/loc/notes")));
}

#[test]
fn a_new_vault_name_must_be_one_folder_name() {
    for name in ["", ".", "..", "a/b", "/abs", "../up"] {
        assert!(new_vault_path(Path::new("/g/loc"), name).is_err(), "{name:?} should be refused");
    }
}

#[test]
fn a_new_vault_name_must_not_start_with_a_dot() {
    // a dot folder stays out of the webview's scope unless it is a granted vault
    assert!(new_vault_path(Path::new("/Users/u"), ".ssh").is_err());
}

#[test]
fn naming_a_new_vault_before_picking_a_location_is_an_error() {
    let dir = tempfile::tempdir().unwrap();
    let registry = load(registry_file(dir.path()));
    assert!(registry.location_vault("notes").is_err());
}

#[test]
fn a_picked_location_is_kept_for_the_new_vault() {
    let dir = tempfile::tempdir().unwrap();
    let mut registry = load(registry_file(dir.path()));
    let location: String = registry.pick_location(PathBuf::from("/Volumes/x")).unwrap();
    assert_eq!(location, "/Volumes/x");
    assert_eq!(registry.location_vault("notes"), Ok(PathBuf::from("/Volumes/x/notes")));
}

#[test]
fn a_root_or_home_location_is_kept_too() {
    // a location grants the webview nothing: only the vault made inside it is granted
    let dir = tempfile::tempdir().unwrap();
    let mut registry = load(registry_file(dir.path()));
    for folder in ["/", HOME] {
        let location: String = registry.pick_location(PathBuf::from(folder)).unwrap();
        assert_eq!(location, folder);
        assert_eq!(registry.location_vault("notes"), Ok(Path::new(folder).join("notes")));
    }
}

#[test]
fn a_picked_location_that_is_not_unicode_is_not_kept() {
    use std::ffi::OsStr;
    use std::os::unix::ffi::OsStrExt;
    let dir = tempfile::tempdir().unwrap();
    let mut registry = load(registry_file(dir.path()));
    assert!(registry.pick_location(PathBuf::from(OsStr::from_bytes(b"/g/\xff"))).is_err());
    assert!(registry.location_vault("notes").is_err());
}

#[test]
fn a_new_vault_lands_in_the_last_picked_location() {
    let dir = tempfile::tempdir().unwrap();
    let mut registry = load(registry_file(dir.path()));
    registry.location = Some(PathBuf::from("/g/loc"));
    assert_eq!(registry.location_vault("notes"), Ok(PathBuf::from("/g/loc/notes")));
}

// probing a new vault's folder: the form asks rust, since the webview holds no grant in the location

fn target(exists: bool, non_empty: bool, is_vault: bool) -> VaultTarget {
    VaultTarget { exists, non_empty, is_vault }
}

#[test]
fn probing_a_missing_folder_finds_nothing_there() {
    let dir = tempfile::tempdir().unwrap();
    assert_eq!(probe_target(&dir.path().join("notes")), Ok(target(false, false, false)));
}

#[test]
fn probing_an_empty_folder_finds_it_empty() {
    let dir = tempfile::tempdir().unwrap();
    fs::create_dir(dir.path().join("notes")).unwrap();
    assert_eq!(probe_target(&dir.path().join("notes")), Ok(target(true, false, false)));
}

#[test]
fn probing_a_folder_with_files_finds_it_not_empty() {
    let dir = tempfile::tempdir().unwrap();
    fs::create_dir(dir.path().join("notes")).unwrap();
    fs::write(dir.path().join("notes/a.md"), "a").unwrap();
    assert_eq!(probe_target(&dir.path().join("notes")), Ok(target(true, true, false)));
}

#[test]
fn probing_a_vault_finds_its_tendr_marker() {
    let dir = tempfile::tempdir().unwrap();
    fs::create_dir_all(dir.path().join("notes/.tendr")).unwrap();
    assert_eq!(probe_target(&dir.path().join("notes")), Ok(target(true, true, true)));
}

#[test]
fn probing_a_file_is_an_error_naming_it() {
    let dir = tempfile::tempdir().unwrap();
    fs::write(dir.path().join("notes"), "a file").unwrap();
    let err: String = probe_target(&dir.path().join("notes")).unwrap_err();
    assert!(err.contains("is a file, not a folder") && err.contains("notes"), "{err}");
}

#[cfg(unix)]
#[test]
fn probing_an_unreadable_folder_is_an_error_naming_it() {
    use std::os::unix::fs::PermissionsExt;
    let dir = tempfile::tempdir().unwrap();
    let folder: PathBuf = dir.path().join("notes");
    fs::create_dir(&folder).unwrap();
    fs::write(folder.join("a.md"), "a").unwrap();
    fs::set_permissions(&folder, fs::Permissions::from_mode(0o000)).unwrap();
    let result: Result<VaultTarget, String> = probe_target(&folder);
    fs::set_permissions(&folder, fs::Permissions::from_mode(0o755)).unwrap();
    let err: String = result.unwrap_err();
    assert!(err.contains("cannot check") && err.contains("notes"), "{err}");
}

// a listed vault as it is on disk: listing only looks, so it never creates a folder or a marker

fn listed_at(folder: &Path) -> ListedVault {
    listed(folder.to_str().unwrap(), "notes")
}

#[test]
fn a_listed_vault_with_its_folder_and_marker_lists_without_an_error() {
    let dir = tempfile::tempdir().unwrap();
    let folder: PathBuf = dir.path().join("notes");
    fs::create_dir_all(folder.join(".tendr")).unwrap();
    assert_eq!(on_disk(listed_at(&folder)), listed_at(&folder));
}

#[test]
fn a_listed_vault_whose_folder_was_deleted_lists_as_missing_and_stays_deleted() {
    let dir = tempfile::tempdir().unwrap();
    let folder: PathBuf = dir.path().join("notes");
    fs::create_dir_all(folder.join(".tendr")).unwrap();
    fs::remove_dir_all(&folder).unwrap();
    let err: String = on_disk(listed_at(&folder)).error.expect("a deleted folder lists as missing");
    assert!(err.contains("missing") && err.contains(folder.to_str().unwrap()), "{err}");
    assert!(!folder.exists(), "listing recreated the folder");
}

#[test]
fn a_listed_vault_whose_marker_was_deleted_lists_as_missing_and_gets_no_new_marker() {
    let dir = tempfile::tempdir().unwrap();
    let folder: PathBuf = dir.path().join("notes");
    fs::create_dir_all(folder.join(".tendr")).unwrap();
    fs::write(folder.join("note.md"), "# note\n").unwrap();
    fs::remove_dir_all(folder.join(".tendr")).unwrap();
    let err: String = on_disk(listed_at(&folder)).error.expect("a folder without its marker lists as missing");
    assert!(err.contains("missing") && err.contains(".tendr") && err.contains(folder.to_str().unwrap()), "{err}");
    assert!(!folder.join(".tendr").exists(), "listing recreated the marker");
}

#[test]
fn a_vault_refused_this_session_keeps_its_reason() {
    let refused: ListedVault = ListedVault {
        path: HOME.to_string(),
        name: "u".to_string(),
        error: Some(format!("\"{HOME}\" is the home folder itself, so it cannot be a vault")),
    };
    assert_eq!(on_disk(refused.clone()), refused);
}

#[test]
fn a_listed_vault_whose_folder_is_now_a_file_lists_with_an_error_naming_it() {
    let dir = tempfile::tempdir().unwrap();
    let folder: PathBuf = dir.path().join("notes");
    fs::write(&folder, "a file").unwrap();
    let err: String = on_disk(listed_at(&folder)).error.expect("a file where the vault was lists with an error");
    assert!(err.contains("is a file, not a folder") && err.contains("notes"), "{err}");
}

#[cfg(unix)]
#[test]
fn a_listed_vault_that_cannot_be_checked_lists_with_an_error_naming_it() {
    use std::os::unix::fs::PermissionsExt;
    let dir = tempfile::tempdir().unwrap();
    let folder: PathBuf = dir.path().join("notes");
    fs::create_dir_all(folder.join(".tendr")).unwrap();
    fs::set_permissions(&folder, fs::Permissions::from_mode(0o000)).unwrap();
    let vault: ListedVault = on_disk(listed_at(&folder));
    fs::set_permissions(&folder, fs::Permissions::from_mode(0o755)).unwrap();
    let err: String = vault.error.expect("a folder that cannot be checked lists with an error");
    assert!(err.contains("cannot check") && err.contains("notes"), "{err}");
}

// refusals: a vault grants its whole folder, so some folders cannot be one

#[test]
fn the_filesystem_root_cannot_be_a_vault() {
    assert!(refusal(Path::new("/"), Path::new(HOME)).is_some());
}

#[cfg(windows)]
#[test]
fn a_drive_root_cannot_be_a_vault() {
    assert!(refusal(Path::new("C:\\"), Path::new("C:\\Users\\u")).is_some());
    assert!(refusal(Path::new("\\\\server\\share\\"), Path::new("C:\\Users\\u")).is_some());
}

#[test]
fn the_home_folder_itself_cannot_be_a_vault() {
    assert!(refusal(Path::new("/Users/u"), Path::new(HOME)).is_some());
    assert!(refusal(Path::new("/Users/u/"), Path::new(HOME)).is_some());
}

#[test]
fn a_relative_path_cannot_be_a_vault() {
    for path in ["notes", "./notes", "../notes", ""] {
        assert!(refusal(Path::new(path), Path::new(HOME)).is_some(), "{path:?} should be refused");
    }
}

#[test]
fn a_path_with_a_parent_part_cannot_be_a_vault() {
    // a ".." part can name the home folder or a root in another spelling
    assert!(refusal(Path::new("/Users/u/notes/.."), Path::new(HOME)).is_some());
    assert!(refusal(Path::new("/Users/../.."), Path::new(HOME)).is_some());
}

#[test]
fn a_folder_inside_home_or_outside_it_can_be_a_vault() {
    for path in ["/Users/u/notes", "/Users/u/.notes/vault", "/Volumes/x/vault", "/Users"] {
        assert_eq!(refusal(Path::new(path), Path::new(HOME)), None, "{path:?} should be allowed");
    }
}

#[cfg(unix)]
#[test]
fn happy_path_a_picked_symlink_to_a_folder_inside_home_can_be_a_vault() {
    let dir = tempfile::tempdir().unwrap();
    let home = dir.path().join("home");
    fs::create_dir_all(home.join("notes")).unwrap();
    let link = dir.path().join("notes-link");
    std::os::unix::fs::symlink(home.join("notes"), &link).unwrap();
    assert_eq!(refusal(&link, &home), None);
}

#[cfg(unix)]
#[test]
fn error_a_picked_symlink_to_the_home_folder_cannot_be_a_vault() {
    // the grant would cover the real folder, which is the whole home
    let dir = tempfile::tempdir().unwrap();
    let home = dir.path().join("home");
    fs::create_dir_all(home.join("notes")).unwrap();
    let link = dir.path().join("me");
    std::os::unix::fs::symlink(&home, &link).unwrap();
    let reason = refusal(&link, &home).expect("a symlink to the home folder is refused");
    assert!(reason.contains("home folder"), "{reason}");
    let mut registry = VaultRegistry::load(registry_file(dir.path()), home.clone(), Vec::new());
    let err = registry.admit(&link, |path: &str| panic!("granted {path}")).unwrap_err();
    assert_eq!(err, reason);
    assert_eq!(registry.listed(), Ok(Vec::new()));
}

#[cfg(unix)]
#[test]
fn error_a_picked_symlink_to_the_filesystem_root_cannot_be_a_vault() {
    let dir = tempfile::tempdir().unwrap();
    let link = dir.path().join("disk");
    std::os::unix::fs::symlink("/", &link).unwrap();
    let reason = refusal(&link, Path::new(HOME)).expect("a symlink to the root is refused");
    assert!(reason.contains("root of a disk"), "{reason}");
}

#[cfg(target_os = "macos")]
#[test]
fn edge_case_the_home_folder_spelled_in_another_case_cannot_be_a_vault() {
    // the macOS disk ignores case, so HOME and home are one folder
    let dir = tempfile::tempdir().unwrap();
    let home = dir.path().join("home");
    fs::create_dir_all(&home).unwrap();
    let reason = refusal(&dir.path().join("HOME"), &home).expect("the home folder in another case is refused");
    assert!(reason.contains("home folder"), "{reason}");
}

#[test]
fn a_refused_folder_is_neither_granted_nor_listed() {
    let dir = tempfile::tempdir().unwrap();
    let mut registry = saved(dir.path(), &[entry("/g/a", "a")]);
    for folder in ["/", HOME] {
        let err = registry.admit(Path::new(folder), |path: &str| panic!("granted {path}")).unwrap_err();
        assert!(err.contains(folder), "{err}");
    }
    assert_eq!(registry.listed(), Ok(vec![listed("/g/a", "a")]));
    assert_eq!(read_registry(&registry_file(dir.path())), Ok(vec![entry("/g/a", "a")]));
}

#[test]
fn a_refused_entry_is_skipped_at_startup_and_listed_with_the_reason() {
    let dir = tempfile::tempdir().unwrap();
    let entries = vec![entry(HOME, "home"), entry("/Users/u/notes", "notes"), entry("notes", "relative")];
    let mut registry = saved(dir.path(), &entries);
    let mut granted: Vec<String> = Vec::new();
    registry.grant_listed(|path: &str| {
        granted.push(path.to_string());
        Ok(())
    });
    assert_eq!(granted, vec!["/Users/u/notes"]);
    let vaults: Vec<ListedVault> = registry.listed().unwrap();
    assert_eq!(vaults.iter().map(|v| v.path.as_str()).collect::<Vec<&str>>(), vec![HOME, "/Users/u/notes", "notes"]);
    assert!(vaults[0].error.is_some());
    assert_eq!(vaults[1].error, None);
    assert!(vaults[2].error.is_some());
    assert_eq!(read_registry(&registry_file(dir.path())), Ok(entries));
}

// picked folders

#[test]
fn a_picked_vault_is_named_after_its_folder() {
    assert_eq!(folder_name(Path::new("/g/my notes")), "my notes");
}

#[cfg(unix)]
#[test]
fn a_folder_path_that_is_not_unicode_is_an_error() {
    use std::ffi::OsStr;
    use std::os::unix::ffi::OsStrExt;
    let path: &Path = Path::new(OsStr::from_bytes(b"/g/\xff"));
    assert!(path_text(path).is_err());
    assert_eq!(path_text(Path::new("/g/a")), Ok("/g/a".to_string()));
}

// the vaults the custom commands serve

#[test]
fn the_commands_serve_every_listed_vault() {
    let dir = tempfile::tempdir().unwrap();
    let registry = saved(dir.path(), &[entry("/g/a", "a"), entry("/g/b", "b")]);
    assert_eq!(registry.granted(), Ok(vec!["/g/a".to_string(), "/g/b".to_string()]));
}

#[test]
fn the_commands_serve_no_refused_vault_and_none_whose_grant_failed() {
    let dir = tempfile::tempdir().unwrap();
    let entries = vec![entry(HOME, "home"), entry("/", "root"), entry("notes", "relative"), entry("/g/a", "a"), entry("/g/b", "b")];
    let mut registry = saved(dir.path(), &entries);
    assert_eq!(registry.granted(), Ok(vec!["/g/a".to_string(), "/g/b".to_string()]), "refused before startup grants");
    registry.grant_listed(|path: &str| if path == "/g/b" { Err("scope refused".to_string()) } else { Ok(()) });
    assert_eq!(registry.granted(), Ok(vec!["/g/a".to_string()]));
}

#[test]
fn a_removed_vault_is_no_longer_served() {
    let dir = tempfile::tempdir().unwrap();
    let mut registry = saved(dir.path(), &[entry("/g/a", "a"), entry("/g/b", "b")]);
    registry.remove("/g/a").unwrap();
    assert_eq!(registry.granted(), Ok(vec!["/g/b".to_string()]));
}

#[test]
fn a_corrupt_registry_serves_the_commands_no_vault() {
    let dir = tempfile::tempdir().unwrap();
    fs::write(registry_file(dir.path()), "{not json").unwrap();
    let err = load(registry_file(dir.path())).granted().unwrap_err();
    assert!(err.contains("cannot read the vault list"), "{err}");
}

#[test]
fn the_vault_list_files_are_the_registry_and_the_file_a_save_lands_in() {
    let dir = tempfile::tempdir().unwrap();
    let registry = load(registry_file(dir.path()));
    assert_eq!(registry.files(), vec![dir.path().join(REGISTRY_FILE), dir.path().join(REGISTRY_NEXT)]);
}

#[test]
fn happy_path_the_registry_keeps_the_webview_profile_it_was_loaded_with() {
    let dir = tempfile::tempdir().unwrap();
    let registry = load(registry_file(dir.path()));
    assert_eq!(registry.profile(), vec![PathBuf::from(HOME).join(PROFILE)]);
}
