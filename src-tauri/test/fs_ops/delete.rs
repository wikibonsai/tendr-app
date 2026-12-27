//! fs_ops::delete unit tests: child module of src/fs_ops/delete.rs via #[path], so private
//! items stay testable without going pub.

use super::{remove_in, trash_in};
use crate::fs_ops::fixture::{fixture, text};
use crate::vault::registry::{REGISTRY_FILE, REGISTRY_NEXT};
use std::fs;

// trash_path: success + edges

#[test]
fn trash_path_moves_a_file_off_its_path() {
    let dir = fixture();
    let file = dir.path().join("trashed.md");
    fs::write(&file, "gone\n").unwrap();
    trash_in(&dir.bounds, &text(&file)).expect("trash");
    assert!(!file.exists());
}

#[test]
fn trash_path_takes_a_folder_and_its_contents() {
    let dir = fixture();
    let folder = dir.path().join("box");
    fs::create_dir_all(&folder).unwrap();
    fs::write(folder.join("a.md"), "a\n").unwrap();
    trash_in(&dir.bounds, &text(&folder)).expect("trash");
    assert!(!folder.exists());
}

#[cfg(unix)]
#[test]
fn trash_path_takes_a_link_in_the_vault_and_leaves_its_target() {
    let dir = fixture();
    let link = dir.path().join("alias.md");
    std::os::unix::fs::symlink(dir.path().join("note.md"), &link).unwrap();
    trash_in(&dir.bounds, &text(&link)).expect("trash");
    assert!(fs::symlink_metadata(&link).is_err(), "the link is gone");
    assert!(dir.path().join("note.md").exists(), "its target stays");
}

// trash_path: failure

#[test]
fn trash_path_fails_loudly_on_a_missing_path() {
    let dir = fixture();
    let err = trash_in(&dir.bounds, &text(&dir.path().join("nope.md"))).unwrap_err();
    assert!(err.contains("No such file"), "got: {err}");
}

#[test]
fn trash_path_refuses_a_path_outside_every_listed_vault() {
    let dir = fixture();
    for path in dir.outside() {
        let err = trash_in(&dir.bounds, &text(&path)).unwrap_err();
        assert!(err.contains("is not inside a listed vault"), "{path:?} got: {err}");
        assert!(path.exists(), "{path:?} stays where it was");
    }
}

#[test]
fn trash_path_refuses_a_dot_dot_escape() {
    let dir = fixture();
    let err = trash_in(&dir.bounds, &text(&dir.path().join("../.ssh/id_ed25519"))).unwrap_err();
    assert!(err.contains("is not inside a listed vault"), "got: {err}");
    assert!(dir.key().exists());
}

#[cfg(unix)]
#[test]
fn trash_path_refuses_a_symlink_that_leads_outside() {
    let dir = fixture();
    let link = dir.path().join("ssh");
    std::os::unix::fs::symlink(dir.home.join(".ssh"), &link).unwrap();
    let err = trash_in(&dir.bounds, &text(&link.join("id_ed25519"))).unwrap_err();
    assert!(err.contains("leads outside every listed vault"), "got: {err}");
    assert!(dir.key().exists());
}

#[test]
fn trash_path_never_trashes_the_vault_list_or_a_folder_that_holds_it() {
    let dir = fixture();
    let bounds = dir.listing(&dir.library());
    let held = [dir.config.join(REGISTRY_FILE), dir.config.join(REGISTRY_NEXT), dir.config.clone(), dir.library()];
    for path in held {
        let err = trash_in(&bounds, &text(&path)).unwrap_err();
        assert!(err.contains("vault list"), "{path:?} got: {err}");
        assert!(path.exists(), "{path:?} stays where it was");
    }
}

// the webview profile: no command serves it, even in a vault that holds it

#[test]
fn error_trash_path_never_trashes_the_webview_profile_or_a_folder_that_holds_it() {
    let dir = fixture();
    let profile = dir.make_profile();
    let library = dir.library();
    let bounds = dir.listing_with_profile(&library, &profile);
    for path in [profile.join("LocalStorage/localhost.sqlite3"), profile.clone(), library.join("WebKit")] {
        let err = trash_in(&bounds, &text(&path)).unwrap_err();
        assert!(err.contains("webview profile"), "{path:?} got: {err}");
        assert!(path.exists(), "{path:?} stays where it was");
    }
}

#[test]
fn error_trash_path_refuses_a_vault_root() {
    let dir = fixture();
    let err = trash_in(&dir.bounds, &text(dir.path())).unwrap_err();
    assert!(err.contains("is a vault root"), "got: {err}");
    assert!(dir.path().join("note.md").exists(), "the vault stays where it was");
}

// the cookie store: the webview profile's macOS cookie file and the folder beside it; no
// command serves either, even in a vault that holds them

#[test]
fn error_trash_path_never_trashes_the_cookie_store_or_a_folder_that_holds_it() {
    let dir = fixture();
    let cookies = dir.make_cookie_store();
    let bounds = dir.listing_with_webview(&dir.library(), &cookies);
    for path in [cookies[1].join("httpstorages.sqlite"), cookies[0].clone(), cookies[1].clone(), dir.storages()] {
        let err = trash_in(&bounds, &text(&path)).unwrap_err();
        assert!(err.contains("webview profile"), "{path:?} got: {err}");
        assert!(path.exists(), "{path:?} stays where it was");
    }
}

// remove_path: a permanent delete, the `rm` delete setting

#[test]
fn happy_path_remove_path_deletes_a_file() {
    let dir = fixture();
    let file = dir.path().join("note.md");
    remove_in(&dir.bounds, &text(&file), false).expect("delete");
    assert!(!file.exists());
}

#[test]
fn happy_path_remove_path_deletes_a_folder_and_its_contents_when_recursive() {
    let dir = fixture();
    let folder = dir.path().join("bonsai");
    remove_in(&dir.bounds, &text(&folder), true).expect("delete");
    assert!(!folder.exists());
    assert!(dir.path().join("note.md").exists(), "its sibling stays");
}

#[test]
fn happy_path_remove_path_deletes_a_note_folder_beside_the_vault_list() {
    let dir = fixture();
    let bounds = dir.listing(&dir.library());
    let folder = dir.library().join("box");
    fs::create_dir_all(&folder).unwrap();
    fs::write(folder.join("a.md"), "a").unwrap();
    remove_in(&bounds, &text(&folder), true).expect("delete");
    assert!(!folder.exists());
    assert_eq!(fs::read_to_string(dir.config.join(REGISTRY_FILE)).unwrap(), "[]");
}

#[test]
fn happy_path_remove_path_deletes_a_dot_named_file_in_the_vault() {
    let dir = fixture();
    let file = dir.path().join(".hidden.md");
    remove_in(&dir.bounds, &text(&file), false).expect("delete");
    assert!(!file.exists());
}

#[test]
fn edge_case_remove_path_deletes_an_empty_folder_without_recursive() {
    let dir = fixture();
    let folder = dir.path().join("empty");
    fs::create_dir_all(&folder).unwrap();
    remove_in(&dir.bounds, &text(&folder), false).expect("delete");
    assert!(!folder.exists());
}

#[cfg(unix)]
#[test]
fn edge_case_remove_path_deletes_a_link_and_leaves_its_target() {
    let dir = fixture();
    let link = dir.path().join("alias");
    std::os::unix::fs::symlink(dir.path().join("bonsai"), &link).unwrap();
    remove_in(&dir.bounds, &text(&link), true).expect("delete");
    assert!(fs::symlink_metadata(&link).is_err(), "the link is gone");
    assert!(dir.path().join("bonsai/entries/e.md").exists(), "its target stays");
}

#[cfg(unix)]
#[test]
fn edge_case_removing_a_folder_that_holds_a_link_to_the_vault_list_removes_only_the_link() {
    let dir = fixture();
    let bounds = dir.listing(&dir.library());
    let folder = dir.library().join("box");
    fs::create_dir_all(&folder).unwrap();
    std::os::unix::fs::symlink(dir.config.join(REGISTRY_FILE), folder.join("list")).unwrap();
    remove_in(&bounds, &text(&folder), true).expect("delete");
    assert!(!folder.exists());
    assert_eq!(fs::read_to_string(dir.config.join(REGISTRY_FILE)).unwrap(), "[]");
}

#[cfg(unix)]
#[test]
fn edge_case_removing_a_folder_that_holds_a_link_out_of_the_vault_removes_only_the_link() {
    let dir = fixture();
    let folder = dir.path().join("box");
    fs::create_dir_all(&folder).unwrap();
    std::os::unix::fs::symlink(dir.home.join(".ssh"), folder.join("ssh")).unwrap();
    remove_in(&dir.bounds, &text(&folder), true).expect("delete");
    assert!(!folder.exists());
    assert!(dir.key().exists(), "the key stays where it was");
}

#[test]
fn error_remove_path_refuses_a_folder_that_is_not_empty_without_recursive() {
    let dir = fixture();
    let folder = dir.path().join("bonsai");
    let err = remove_in(&dir.bounds, &text(&folder), false).unwrap_err();
    assert!(err.contains("cannot delete"), "got: {err}");
    assert!(folder.join("entries/e.md").exists(), "the folder keeps its contents");
}

#[test]
fn error_remove_path_fails_loudly_on_a_missing_path() {
    let dir = fixture();
    let err = remove_in(&dir.bounds, &text(&dir.path().join("nope.md")), false).unwrap_err();
    assert!(err.contains("No such file"), "got: {err}");
}

#[test]
fn error_remove_path_refuses_a_path_outside_every_listed_vault() {
    let dir = fixture();
    for path in dir.outside() {
        let err = remove_in(&dir.bounds, &text(&path), true).unwrap_err();
        assert!(err.contains("is not inside a listed vault"), "{path:?} got: {err}");
        assert!(path.exists(), "{path:?} stays where it was");
    }
}

#[test]
fn error_remove_path_refuses_a_dot_dot_escape() {
    let dir = fixture();
    let err = remove_in(&dir.bounds, &text(&dir.path().join("../.ssh")), true).unwrap_err();
    assert!(err.contains("is not inside a listed vault"), "got: {err}");
    assert!(dir.key().exists());
}

#[cfg(unix)]
#[test]
fn error_remove_path_refuses_a_symlink_that_leads_outside() {
    let dir = fixture();
    let link = dir.path().join("ssh");
    std::os::unix::fs::symlink(dir.home.join(".ssh"), &link).unwrap();
    for path in [link.clone(), link.join("id_ed25519")] {
        let err = remove_in(&dir.bounds, &text(&path), true).unwrap_err();
        assert!(err.contains("leads outside every listed vault"), "{path:?} got: {err}");
    }
    assert!(dir.key().exists());
}

#[cfg(unix)]
#[test]
fn error_remove_path_refuses_a_symlink_to_the_vault_list() {
    let dir = fixture();
    let bounds = dir.listing(&dir.library());
    let link = dir.library().join("list");
    std::os::unix::fs::symlink(dir.config.join(REGISTRY_FILE), &link).unwrap();
    let err = remove_in(&bounds, &text(&link), false).unwrap_err();
    assert!(err.contains("is the vault list"), "got: {err}");
    assert!(fs::symlink_metadata(&link).is_ok(), "the link stays");
}

#[test]
fn error_remove_path_never_deletes_the_vault_list_or_a_folder_that_holds_it() {
    let dir = fixture();
    // a vault at the app config folder, and one two folders above the vault list
    for vault in [dir.config.clone(), dir.home.clone()] {
        let bounds = dir.listing(&vault);
        let held = [dir.config.join(REGISTRY_FILE), dir.config.join(REGISTRY_NEXT), dir.config.clone(), dir.library()];
        for path in held.iter().filter(|path| path.starts_with(&vault)) {
            let err = remove_in(&bounds, &text(path), true).unwrap_err();
            assert!(err.contains("vault list"), "{path:?} got: {err}");
            assert!(path.exists(), "{path:?} stays where it was");
        }
    }
}

#[test]
fn error_remove_path_never_deletes_the_webview_profile_or_a_folder_that_holds_it() {
    let dir = fixture();
    let profile = dir.make_profile();
    // a vault at the profile folder, and one two folders above it
    for vault in [profile.clone(), dir.library()] {
        let bounds = dir.listing_with_profile(&vault, &profile);
        let held = [profile.join("LocalStorage/localhost.sqlite3"), profile.join(".salt"), profile.clone(), dir.library().join("WebKit")];
        for path in held.iter().filter(|path| path.starts_with(&vault)) {
            let err = remove_in(&bounds, &text(path), true).unwrap_err();
            assert!(err.contains("webview profile"), "{path:?} got: {err}");
            assert!(path.exists(), "{path:?} stays where it was");
        }
    }
}

#[test]
fn error_remove_path_never_deletes_the_cookie_store_or_a_folder_that_holds_it() {
    let dir = fixture();
    let cookies = dir.make_cookie_store();
    // a vault at the folder holding the cookie store, and one above it
    for vault in [dir.storages(), dir.library()] {
        let bounds = dir.listing_with_webview(&vault, &cookies);
        let held = [cookies[1].join("httpstorages.sqlite"), cookies[0].clone(), cookies[1].clone(), dir.storages()];
        for path in held.iter().filter(|path| path != &&vault) {
            let err = remove_in(&bounds, &text(path), true).unwrap_err();
            assert!(err.contains("webview profile"), "{path:?} got: {err}");
            assert!(path.exists(), "{path:?} stays where it was");
        }
    }
}

#[test]
fn error_remove_path_refuses_a_vault_root() {
    let dir = fixture();
    let err = remove_in(&dir.bounds, &text(dir.path()), true).unwrap_err();
    assert!(err.contains("is a vault root"), "got: {err}");
    assert!(dir.path().join("note.md").exists(), "the vault stays where it was");
}

#[cfg(target_os = "macos")]
#[test]
fn error_remove_path_refuses_the_vault_list_spelled_in_another_case() {
    let dir = fixture();
    let bounds = dir.listing(&dir.home);
    for path in [dir.home.join("Library/TENDR"), dir.config.join(".VAULTS.JSON")] {
        let err = remove_in(&bounds, &text(&path), true).unwrap_err();
        assert!(err.contains("vault list"), "{path:?} got: {err}");
    }
    assert_eq!(fs::read_to_string(dir.config.join(REGISTRY_FILE)).unwrap(), "[]");
}
