//! vault::bounds unit tests: child module of src/vault/bounds.rs via #[path], so
//! private items stay testable without going pub.

use super::{Resolved, Unserved, VaultBounds};
use crate::vault::registry::{REGISTRY_FILE, REGISTRY_NEXT};
use std::fs;
use std::path::{Path, PathBuf};

/// a stand-in home: a vault, a key in `.ssh`, the vault list in its app config folder, the
/// webview profile beside that folder, and the cookie store: the cookie file and the folder
/// beside it with a database inside
struct Home {
    _dir: tempfile::TempDir,
    home: PathBuf,
    vault: PathBuf,
    config: PathBuf,
    profile: PathBuf,
    cookies: Vec<PathBuf>,
}

impl Home {
    /// `Library/HTTPStorages`, which holds the cookie file and folder
    fn storages(&self) -> PathBuf {
        self.home.join("Library/HTTPStorages")
    }
}

fn home() -> Home {
    let dir = tempfile::tempdir().unwrap();
    let home = dir.path().join("home");
    let vault = home.join("notes");
    let config = home.join("Library/tendr");
    fs::create_dir_all(vault.join("bonsai")).unwrap();
    fs::write(vault.join("note.md"), "# note\n").unwrap();
    fs::write(vault.join("bonsai/e.md"), "e\n").unwrap();
    fs::create_dir_all(home.join(".ssh")).unwrap();
    fs::write(home.join(".ssh/id_ed25519"), "key\n").unwrap();
    fs::create_dir_all(&config).unwrap();
    fs::write(config.join(REGISTRY_FILE), "[]").unwrap();
    fs::write(config.join(REGISTRY_NEXT), "[]").unwrap();
    let profile = home.join("Library/WebKit/io.wikibonsai.tendr");
    fs::create_dir_all(profile.join("LocalStorage")).unwrap();
    fs::write(profile.join("LocalStorage/localhost.sqlite3"), "storage").unwrap();
    fs::write(profile.join(".salt"), "salt").unwrap();
    let storages = home.join("Library/HTTPStorages");
    let cookie_file = storages.join("io.wikibonsai.tendr.binarycookies");
    let cookie_folder = storages.join("io.wikibonsai.tendr");
    fs::create_dir_all(&cookie_folder).unwrap();
    fs::write(&cookie_file, "cookies").unwrap();
    fs::write(cookie_folder.join("httpstorages.sqlite"), "storage").unwrap();
    Home { _dir: dir, home, vault, config, profile, cookies: vec![cookie_file, cookie_folder] }
}

fn text(path: &Path) -> String {
    path.to_str().unwrap().to_string()
}

fn real(path: &Path) -> PathBuf {
    fs::canonicalize(path).unwrap()
}

/// bounds that list `vaults`, with the vault list in `config` and no webview profile
fn bounds(vaults: &[&Path], config: &Path) -> VaultBounds {
    let listed: Vec<String> = vaults.iter().map(|vault| text(vault)).collect();
    VaultBounds::new(&listed, &[config.join(REGISTRY_FILE), config.join(REGISTRY_NEXT)], &[])
}

/// bounds that list `vaults`, with the vault list and the webview profile of `h`
fn bounds_with_profile(vaults: &[&Path], h: &Home) -> VaultBounds {
    let listed: Vec<String> = vaults.iter().map(|vault| text(vault)).collect();
    VaultBounds::new(&listed, &[h.config.join(REGISTRY_FILE), h.config.join(REGISTRY_NEXT)], std::slice::from_ref(&h.profile))
}

/// bounds that list `vaults`, with the vault list and the cookie store of `h`
fn bounds_with_cookie_store(vaults: &[&Path], h: &Home) -> VaultBounds {
    let listed: Vec<String> = vaults.iter().map(|vault| text(vault)).collect();
    VaultBounds::new(&listed, &[h.config.join(REGISTRY_FILE), h.config.join(REGISTRY_NEXT)], &h.cookies)
}

/// the refusal `result` holds
fn refused(result: Result<Resolved, Unserved>) -> String {
    match result {
        Err(Unserved::Refused(message)) => message,
        other => panic!("expected a refusal, got {other:?}"),
    }
}

// resolve: success

#[test]
fn a_file_in_a_listed_vault_resolves_to_its_real_path() {
    let h = home();
    let note = h.vault.join("note.md");
    let resolved = bounds(&[&h.vault], &h.config).resolve(&text(&note)).unwrap();
    assert_eq!(resolved, Resolved { entry: real(&note), target: real(&note) });
}

#[test]
fn the_vault_folder_itself_resolves() {
    let h = home();
    let resolved = bounds(&[&h.vault], &h.config).resolve(&text(&h.vault)).unwrap();
    assert_eq!(resolved, Resolved { entry: real(&h.vault), target: real(&h.vault) });
}

#[test]
fn a_path_spelled_through_the_real_vault_folder_resolves() {
    // a temp folder on macOS sits behind the /var link, so its real path differs
    let h = home();
    let note = real(&h.vault).join("note.md");
    assert!(bounds(&[&h.vault], &h.config).resolve(&text(&note)).is_ok());
}

#[test]
fn a_path_in_any_listed_vault_resolves() {
    let h = home();
    let other = h.home.join("other");
    fs::create_dir_all(&other).unwrap();
    fs::write(other.join("o.md"), "o").unwrap();
    let b = bounds(&[&h.vault, &other], &h.config);
    assert!(b.resolve(&text(&h.vault.join("note.md"))).is_ok());
    assert!(b.resolve(&text(&other.join("o.md"))).is_ok());
}

// resolve: edges

#[cfg(unix)]
#[test]
fn a_symlink_to_a_file_in_the_vault_resolves_to_the_link_and_its_target() {
    let h = home();
    let link = h.vault.join("alias.md");
    std::os::unix::fs::symlink(h.vault.join("note.md"), &link).unwrap();
    let resolved = bounds(&[&h.vault], &h.config).resolve(&text(&link)).unwrap();
    assert_eq!(resolved, Resolved { entry: real(&h.vault).join("alias.md"), target: real(&h.vault.join("note.md")) });
}

#[test]
fn a_missing_path_in_a_vault_is_unreadable_not_refused() {
    let h = home();
    match bounds(&[&h.vault], &h.config).resolve(&text(&h.vault.join("gone.md"))) {
        Err(Unserved::Unreadable(message)) => assert!(message.contains("No such file"), "got: {message}"),
        other => panic!("expected an unreadable path, got {other:?}"),
    }
}

#[test]
fn an_unserved_path_says_why_in_its_message() {
    let refusal = Unserved::Refused("\"/x\" is not inside a listed vault".to_string());
    assert_eq!(refusal.message(|e| format!("cannot stat /x: {e}")), "\"/x\" is not inside a listed vault");
    let unreadable = Unserved::Unreadable("No such file or directory".to_string());
    assert_eq!(unreadable.message(|e| format!("cannot stat /x: {e}")), "cannot stat /x: No such file or directory");
}

// resolve: failure

#[test]
fn a_path_outside_every_listed_vault_is_refused() {
    let h = home();
    let b = bounds(&[&h.vault], &h.config);
    for path in [h.home.clone(), h.home.join(".ssh"), h.home.join(".ssh/id_ed25519"), h.config.join(REGISTRY_FILE), PathBuf::from("/")] {
        let message = refused(b.resolve(&text(&path)));
        assert_eq!(message, format!("\"{}\" is not inside a listed vault", text(&path)));
    }
}

#[test]
fn a_missing_path_outside_reads_like_any_other_refusal() {
    // the answer never tells whether a path outside the vaults exists
    let h = home();
    let missing = h.home.join(".ssh/nope");
    let message = refused(bounds(&[&h.vault], &h.config).resolve(&text(&missing)));
    assert_eq!(message, format!("\"{}\" is not inside a listed vault", text(&missing)));
}

#[test]
fn a_relative_path_is_refused() {
    let h = home();
    let b = bounds(&[&h.vault], &h.config);
    for path in ["notes/note.md", "note.md", ""] {
        refused(b.resolve(path));
    }
}

#[test]
fn a_dot_dot_part_is_refused_even_when_it_stays_in_the_vault() {
    let h = home();
    let b = bounds(&[&h.vault], &h.config);
    for path in [h.vault.join("../.ssh/id_ed25519"), h.vault.join("bonsai/../note.md")] {
        refused(b.resolve(&text(&path)));
    }
}

#[test]
fn a_sibling_whose_name_starts_like_the_vault_is_refused() {
    let h = home();
    let sibling = h.home.join("notes2");
    fs::create_dir_all(&sibling).unwrap();
    fs::write(sibling.join("x.md"), "x").unwrap();
    refused(bounds(&[&h.vault], &h.config).resolve(&text(&sibling.join("x.md"))));
}

#[test]
fn no_listed_vault_refuses_every_path() {
    let h = home();
    refused(bounds(&[], &h.config).resolve(&text(&h.vault.join("note.md"))));
}

#[cfg(unix)]
#[test]
fn a_symlink_to_a_file_outside_is_refused() {
    let h = home();
    let link = h.vault.join("key");
    std::os::unix::fs::symlink(h.home.join(".ssh/id_ed25519"), &link).unwrap();
    let message = refused(bounds(&[&h.vault], &h.config).resolve(&text(&link)));
    assert_eq!(message, format!("\"{}\" leads outside every listed vault", text(&link)));
}

#[cfg(unix)]
#[test]
fn a_path_through_a_symlinked_folder_outside_is_refused() {
    let h = home();
    std::os::unix::fs::symlink(h.home.join(".ssh"), h.vault.join("ssh")).unwrap();
    let b = bounds(&[&h.vault], &h.config);
    refused(b.resolve(&text(&h.vault.join("ssh"))));
    refused(b.resolve(&text(&h.vault.join("ssh/id_ed25519"))));
}

#[cfg(unix)]
#[test]
fn a_path_whose_folder_leads_out_and_back_in_is_refused() {
    // the target is in the vault, but the entry itself sits outside it
    let h = home();
    let out = h.home.join("out");
    fs::create_dir_all(&out).unwrap();
    std::os::unix::fs::symlink(h.vault.join("note.md"), out.join("back")).unwrap();
    std::os::unix::fs::symlink(&out, h.vault.join("out")).unwrap();
    refused(bounds(&[&h.vault], &h.config).resolve(&text(&h.vault.join("out/back"))));
}

// the vault list is out of bounds, even in a listed vault

#[test]
fn the_vault_list_is_refused_in_a_vault_that_holds_it() {
    let h = home();
    for vault in [h.home.join("Library"), h.config.clone()] {
        let b = bounds(&[&vault], &h.config);
        for name in [REGISTRY_FILE, REGISTRY_NEXT] {
            let file = h.config.join(name);
            let message = refused(b.resolve(&text(&file)));
            assert_eq!(message, format!("\"{}\" is the vault list, which no command touches", text(&file)));
        }
    }
}

#[cfg(unix)]
#[test]
fn a_symlink_to_the_vault_list_is_refused() {
    let h = home();
    let vault = h.home.join("Library");
    let link = vault.join("list.json");
    std::os::unix::fs::symlink(h.config.join(REGISTRY_FILE), &link).unwrap();
    let message = refused(bounds(&[&vault], &h.config).resolve(&text(&link)));
    assert!(message.contains("is the vault list"), "got: {message}");
}

#[cfg(target_os = "macos")]
#[test]
fn the_vault_list_spelled_in_another_case_is_refused() {
    // the macOS disk ignores case; the real path takes the case on disk
    let h = home();
    let vault = h.home.join("Library");
    let file = h.config.join(".VAULTS.JSON");
    let message = refused(bounds(&[&vault], &h.config).resolve(&text(&file)));
    assert!(message.contains("is the vault list"), "got: {message}");
}

#[test]
fn a_folder_that_holds_the_vault_list_holds_it() {
    let h = home();
    let library = h.home.join("Library");
    let b = bounds(&[&library], &h.config);
    for path in [library.clone(), h.config.clone()] {
        let resolved = b.resolve(&text(&path)).unwrap();
        assert!(b.holds_registry(&resolved), "{path:?}");
    }
    fs::create_dir_all(library.join("other")).unwrap();
    assert!(!b.holds_registry(&b.resolve(&text(&library.join("other"))).unwrap()));
}

#[test]
fn the_vault_list_files_are_known_by_their_real_path() {
    let h = home();
    let b = bounds(&[&h.home.join("Library")], &h.config);
    assert!(b.is_registry(&real(&h.config).join(REGISTRY_FILE)));
    assert!(b.is_registry(&real(&h.config).join(REGISTRY_NEXT)));
    assert!(!b.is_registry(&real(&h.config).join("other.json")));
}

// the webview profile is out of bounds, even in a listed vault

#[test]
fn happy_path_a_note_beside_the_webview_profile_resolves_in_a_vault_that_holds_it() {
    let h = home();
    let library = h.home.join("Library");
    let note = library.join("note.md");
    fs::write(&note, "note").unwrap();
    let resolved = bounds_with_profile(&[&library], &h).resolve(&text(&note)).unwrap();
    assert_eq!(resolved, Resolved { entry: real(&note), target: real(&note) });
}

#[test]
fn error_the_webview_profile_is_refused_in_a_vault_that_holds_it() {
    let h = home();
    let webkit = h.home.join("Library/WebKit");
    for vault in [h.home.join("Library"), webkit, h.profile.clone()] {
        let b = bounds_with_profile(&[&vault], &h);
        for path in [h.profile.clone(), h.profile.join("LocalStorage"), h.profile.join("LocalStorage/localhost.sqlite3")] {
            let message = refused(b.resolve(&text(&path)));
            assert_eq!(message, format!("\"{}\" is in the webview profile, which no command touches", text(&path)));
        }
    }
}

#[test]
fn edge_case_a_dot_name_in_the_webview_profile_is_refused() {
    let h = home();
    let library = h.home.join("Library");
    let salt = h.profile.join(".salt");
    let message = refused(bounds_with_profile(&[&library], &h).resolve(&text(&salt)));
    assert!(message.contains("is in the webview profile"), "got: {message}");
}

#[cfg(unix)]
#[test]
fn error_a_symlink_into_the_webview_profile_is_refused() {
    let h = home();
    let library = h.home.join("Library");
    let link = library.join("storage");
    std::os::unix::fs::symlink(h.profile.join("LocalStorage"), &link).unwrap();
    let b = bounds_with_profile(&[&library], &h);
    for path in [link.clone(), link.join("localhost.sqlite3")] {
        let message = refused(b.resolve(&text(&path)));
        assert!(message.contains("is in the webview profile"), "{path:?} got: {message}");
    }
}

#[cfg(target_os = "macos")]
#[test]
fn error_the_webview_profile_spelled_in_another_case_is_refused() {
    // the macOS disk ignores case; the real path takes the case on disk
    let h = home();
    let library = h.home.join("Library");
    let file = h.home.join("Library/WEBKIT/IO.WIKIBONSAI.TENDR/LocalStorage/localhost.sqlite3");
    let message = refused(bounds_with_profile(&[&library], &h).resolve(&text(&file)));
    assert!(message.contains("is in the webview profile"), "got: {message}");
}

#[test]
fn happy_path_a_folder_that_holds_the_webview_profile_holds_it() {
    let h = home();
    let library = h.home.join("Library");
    let b = bounds_with_profile(&[&library], &h);
    for path in [library.clone(), library.join("WebKit")] {
        let resolved = b.resolve(&text(&path)).unwrap();
        assert!(b.holds_profile(&resolved), "{path:?}");
    }
    fs::create_dir_all(library.join("other")).unwrap();
    assert!(!b.holds_profile(&b.resolve(&text(&library.join("other"))).unwrap()));
}

// protected paths in another letter case: where the disk ignores case, a new path that differs
// only in case lands on the protected one, so the compare ignores case everywhere

#[test]
fn edge_case_the_vault_list_spelled_in_another_case_is_known_as_the_vault_list() {
    let h = home();
    let b = bounds(&[&h.home.join("Library")], &h.config);
    assert!(b.is_registry(&real(&h.config).join(".VAULTS.JSON")));
    assert!(b.is_registry(&real(&h.config).join(".Vaults.Json.Next")));
    assert!(!b.is_registry(&real(&h.config).join(".VAULTS.JSON.BAK")));
}

#[test]
fn edge_case_a_destination_spelled_as_the_vault_list_save_path_in_another_case_is_refused() {
    // nothing sits at the save path between saves, so the destination resolves as spelled
    let h = home();
    fs::remove_file(h.config.join(REGISTRY_NEXT)).unwrap();
    let squat = h.config.join(".VAULTS.JSON.NEXT");
    let message = refused(bounds(&[&h.home.join("Library")], &h.config).resolve_destination(&text(&squat)));
    assert!(message.contains("is the vault list"), "got: {message}");
}

#[test]
fn edge_case_a_path_spelled_in_the_webview_profile_in_another_case_is_in_it() {
    let h = home();
    let b = bounds_with_profile(&[&h.home.join("Library")], &h);
    let webkit = real(&h.profile).parent().unwrap().to_path_buf();
    assert!(b.in_profile(&webkit.join("IO.WIKIBONSAI.TENDR")));
    assert!(b.in_profile(&webkit.join("IO.WIKIBONSAI.TENDR/new.db")));
    assert!(!b.in_profile(&webkit.join("IO.WIKIBONSAI.OTHER/new.db")));
}

#[test]
fn edge_case_a_folder_spelled_in_another_case_that_holds_the_vault_list_or_the_profile_holds_them() {
    let h = home();
    let b = bounds_with_profile(&[&h.home], &h);
    let library = Resolved { entry: real(&h.home).join("LIBRARY"), target: real(&h.home).join("LIBRARY") };
    assert!(b.holds_registry(&library));
    assert!(b.holds_profile(&library));
    let other = Resolved { entry: real(&h.home).join("OTHER"), target: real(&h.home).join("OTHER") };
    assert!(!b.holds_registry(&other));
    assert!(!b.holds_profile(&other));
}

// the cookie store is out of bounds, even in a listed vault: the webview profile's macOS
// cookie file and the folder beside it

#[test]
fn happy_path_a_file_beside_the_cookie_store_resolves_in_a_vault_that_holds_it() {
    let h = home();
    let other = h.storages().join("other.binarycookies");
    fs::write(&other, "other").unwrap();
    let resolved = bounds_with_cookie_store(&[&h.storages()], &h).resolve(&text(&other)).unwrap();
    assert_eq!(resolved, Resolved { entry: real(&other), target: real(&other) });
}

#[test]
fn error_the_cookie_store_is_refused_in_a_vault_that_holds_it() {
    let h = home();
    let [file, folder] = [h.cookies[0].clone(), h.cookies[1].clone()];
    for vault in [h.home.join("Library"), h.storages()] {
        let b = bounds_with_cookie_store(&[&vault], &h);
        for path in [file.clone(), folder.clone(), folder.join("httpstorages.sqlite")] {
            let message = refused(b.resolve(&text(&path)));
            assert_eq!(message, format!("\"{}\" is in the webview profile, which no command touches", text(&path)));
        }
    }
}

#[test]
fn happy_path_a_folder_that_holds_the_cookie_store_holds_it() {
    let h = home();
    let library = h.home.join("Library");
    let b = bounds_with_cookie_store(&[&library], &h);
    for path in [library.clone(), h.storages()] {
        let resolved = b.resolve(&text(&path)).unwrap();
        assert!(b.holds_profile(&resolved), "{path:?}");
    }
    fs::create_dir_all(library.join("other")).unwrap();
    assert!(!b.holds_profile(&b.resolve(&text(&library.join("other"))).unwrap()));
}

// a listed vault whose folder is not on disk yet: the create flow lists the new vault inside the
// picked location, then its init makes the folder and writes inside it

#[test]
fn happy_path_a_new_folder_in_a_listed_vault_not_on_disk_yet_resolves_through_its_location() {
    let h = home();
    let new = h.home.join("fresh-vault");
    let resolved = bounds(&[&new], &h.config).resolve_new_folder(&text(&new.join(".tendr"))).unwrap();
    assert_eq!(resolved.target, real(&h.home).join("fresh-vault/.tendr"));
    assert_eq!(resolved.entry, resolved.target);
}

#[test]
fn edge_case_the_folder_of_a_listed_vault_not_on_disk_yet_resolves_as_a_new_folder() {
    let h = home();
    let new = h.home.join("fresh-vault");
    let resolved = bounds(&[&new], &h.config).resolve_new_folder(&text(&new)).unwrap();
    assert_eq!(resolved.target, real(&h.home).join("fresh-vault"));
}

#[test]
fn edge_case_a_listed_vault_not_on_disk_yet_in_a_symlinked_location_resolves_where_the_link_leads() {
    let h = home();
    let location = h.home.join("Documents");
    fs::create_dir_all(&location).unwrap();
    std::os::unix::fs::symlink(&location, h.home.join("docs")).unwrap();
    let new = h.home.join("docs/fresh-vault");
    let resolved = bounds(&[&new], &h.config).resolve_new_folder(&text(&new.join(".tendr"))).unwrap();
    assert_eq!(resolved.target, real(&location).join("fresh-vault/.tendr"));
}

#[test]
fn edge_case_a_write_into_a_listed_vault_not_on_disk_yet_is_unreadable_until_its_folder_is_made() {
    // the init makes `.tendr` before it writes inside it
    let h = home();
    let new = h.home.join("fresh-vault");
    match bounds(&[&new], &h.config).resolve_destination(&text(&new.join(".tendr/.gitignore"))) {
        Err(Unserved::Unreadable(message)) => assert!(message.contains("No such file"), "got: {message}"),
        other => panic!("expected an unreadable path, got {other:?}"),
    }
}

#[test]
fn error_a_listed_vault_whose_location_is_gone_admits_no_new_folder() {
    let h = home();
    let new = h.home.join("gone/fresh-vault");
    let message = refused(bounds(&[&new], &h.config).resolve_new_folder(&text(&new.join(".tendr"))));
    assert!(message.contains("leads outside every listed vault"), "got: {message}");
}

#[test]
fn error_a_listed_vault_not_on_disk_yet_whose_location_links_into_the_webview_profile_is_refused() {
    let h = home();
    std::os::unix::fs::symlink(&h.profile, h.home.join("web")).unwrap();
    let new = h.home.join("web/fresh-vault");
    let message = refused(bounds_with_profile(&[&new], &h).resolve_new_folder(&text(&new.join(".tendr"))));
    assert!(message.contains("is in the webview profile"), "got: {message}");
}

#[test]
fn error_a_listed_vault_not_on_disk_yet_whose_location_links_outside_admits_only_what_the_link_holds() {
    // a path spelled through the link resolves where it leads, which is the vault itself
    let h = home();
    let outside = h.home.join("Documents");
    fs::create_dir_all(&outside).unwrap();
    std::os::unix::fs::symlink(&outside, h.home.join("docs")).unwrap();
    let new = h.home.join("docs/fresh-vault");
    let b = bounds(&[&new], &h.config);
    assert!(b.resolve_new_folder(&text(&new.join(".tendr"))).is_ok());
    let message = refused(b.resolve_new_folder(&text(&h.home.join("Documents/other"))));
    assert!(message.contains("is not inside a listed vault"), "got: {message}");
}
