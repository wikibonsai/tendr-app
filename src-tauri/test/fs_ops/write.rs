//! fs_ops::write unit tests: child module of src/fs_ops/write.rs via #[path], so private
//! items stay testable without going pub.

use super::{create_dir_in, write_in};
use crate::fs_ops::fixture::{fixture, text};
use crate::vault::registry::{REGISTRY_FILE, REGISTRY_NEXT};
use std::fs;

// write_text_path and write_binary_path: every save, app state file, new note and media file

#[test]
fn happy_path_write_path_saves_over_a_note() {
    let dir = fixture();
    write_in(&dir.bounds, &text(&dir.path().join("note.md")), b"saved\n", None, false).expect("save");
    assert_eq!(fs::read_to_string(dir.path().join("note.md")).unwrap(), "saved\n");
}

#[test]
fn happy_path_write_path_makes_a_new_note_and_a_temp_file() {
    let dir = fixture();
    for name in ["new.md", ".note.md.0b9f2c1e.tmp", ".tendr/.gitignore"] {
        write_in(&dir.bounds, &text(&dir.path().join(name)), b"x", None, false).expect(name);
        assert_eq!(fs::read_to_string(dir.path().join(name)).unwrap(), "x", "{name}");
    }
}

#[test]
fn happy_path_write_path_writes_bytes() {
    let dir = fixture();
    write_in(&dir.bounds, &text(&dir.path().join("pic.png")), &[0, 159, 146, 150], None, false).expect("write");
    assert_eq!(fs::read(dir.path().join("pic.png")).unwrap(), vec![0, 159, 146, 150]);
}

#[cfg(unix)]
#[test]
fn happy_path_write_path_gives_a_new_file_its_mode() {
    use std::os::unix::fs::PermissionsExt;
    let dir = fixture();
    write_in(&dir.bounds, &text(&dir.path().join("private.md")), b"x", Some(0o600), false).expect("write");
    assert_eq!(fs::metadata(dir.path().join("private.md")).unwrap().permissions().mode() & 0o777, 0o600);
}

#[cfg(unix)]
#[test]
fn error_write_path_refuses_a_new_file_through_a_symlinked_folder_into_the_webview_profile() {
    let dir = fixture();
    let profile = dir.make_profile();
    let bounds = dir.listing_with_profile(&dir.library(), &profile);
    std::os::unix::fs::symlink(&profile, dir.library().join("web")).unwrap();
    let err = write_in(&bounds, &text(&dir.library().join("web/planted.db")), b"x", None, false).unwrap_err();
    assert!(err.contains("is in the webview profile"), "got: {err}");
    assert!(!profile.join("planted.db").exists(), "a file landed in the profile");
}

#[cfg(unix)]
#[test]
fn error_write_path_refuses_a_new_file_through_a_symlinked_folder_that_leads_outside() {
    let dir = fixture();
    std::os::unix::fs::symlink(dir.home.join(".ssh"), dir.path().join("ssh")).unwrap();
    let err = write_in(&dir.bounds, &text(&dir.path().join("ssh/authorized_keys")), b"x", None, false).unwrap_err();
    assert!(err.contains("leads outside every listed vault"), "got: {err}");
    assert!(!dir.home.join(".ssh/authorized_keys").exists(), "a file landed outside");
}

#[cfg(unix)]
#[test]
fn error_write_path_refuses_a_symlink_that_leads_nowhere() {
    let dir = fixture();
    std::os::unix::fs::symlink(dir.home.join(".ssh/authorized_keys"), dir.path().join("keys.md")).unwrap();
    let err = write_in(&dir.bounds, &text(&dir.path().join("keys.md")), b"x", None, false).unwrap_err();
    assert!(err.contains("leads outside every listed vault") || err.contains("leads nowhere"), "got: {err}");
    assert!(!dir.home.join(".ssh/authorized_keys").exists(), "the link's target was created");
}

#[cfg(unix)]
#[test]
fn error_write_path_refuses_a_symlink_inside_the_vault_that_leads_nowhere() {
    let dir = fixture();
    std::os::unix::fs::symlink(dir.path().join("gone.md"), dir.path().join("alias.md")).unwrap();
    let err = write_in(&dir.bounds, &text(&dir.path().join("alias.md")), b"x", None, false).unwrap_err();
    assert!(err.contains("a symlink that leads nowhere"), "got: {err}");
    assert!(!dir.path().join("gone.md").exists(), "the link's target was created");
}

#[test]
fn error_write_path_never_writes_the_vault_list_to_a_vault_at_or_above_it() {
    let dir = fixture();
    for vault in [dir.config.clone(), dir.library(), dir.home.clone()] {
        let bounds = dir.listing(&vault);
        for file in [dir.config.join(REGISTRY_FILE), dir.config.join(REGISTRY_NEXT)] {
            let err = write_in(&bounds, &text(&file), b"[{}]", None, false).unwrap_err();
            assert!(err.contains("is the vault list"), "{vault:?} {file:?} got: {err}");
            assert_eq!(fs::read_to_string(&file).unwrap(), "[]");
        }
    }
}

#[test]
fn error_write_path_never_writes_in_the_webview_profile_to_a_vault_at_or_above_it() {
    let dir = fixture();
    let profile = dir.make_profile();
    for vault in [profile.clone(), dir.library().join("WebKit"), dir.library()] {
        let bounds = dir.listing_with_profile(&vault, &profile);
        for file in [profile.join("LocalStorage/localhost.sqlite3"), profile.join(".salt"), profile.join("planted.db")] {
            let err = write_in(&bounds, &text(&file), b"planted", None, false).unwrap_err();
            assert!(err.contains("is in the webview profile"), "{vault:?} {file:?} got: {err}");
        }
    }
    assert_eq!(fs::read_to_string(profile.join("LocalStorage/localhost.sqlite3")).unwrap(), "storage");
    assert!(!profile.join("planted.db").exists());
}

#[test]
fn error_write_path_never_writes_the_cookie_store_to_a_vault_at_or_above_it() {
    let dir = fixture();
    let cookies = dir.make_cookie_store();
    for vault in [dir.storages(), dir.library()] {
        let bounds = dir.listing_with_webview(&vault, &cookies);
        for file in [cookies[0].clone(), cookies[1].join("httpstorages.sqlite"), cookies[1].join("planted.db")] {
            let err = write_in(&bounds, &text(&file), b"planted", None, false).unwrap_err();
            assert!(err.contains("is in the webview profile"), "{vault:?} {file:?} got: {err}");
        }
    }
    assert_eq!(fs::read_to_string(&cookies[0]).unwrap(), "cookies");
}

#[test]
fn error_write_path_refuses_a_dot_dot_part() {
    let dir = fixture();
    let err = write_in(&dir.bounds, &text(&dir.path().join("../.ssh/id_ed25519")), b"x", None, false).unwrap_err();
    assert!(err.contains("is not inside a listed vault"), "got: {err}");
    assert_eq!(fs::read_to_string(dir.key()).unwrap(), "key\n");
}

#[cfg(target_os = "macos")]
#[test]
fn error_write_path_refuses_the_vault_list_and_the_profile_spelled_in_another_case() {
    let dir = fixture();
    let profile = dir.make_profile();
    let bounds = dir.listing_with_profile(&dir.library(), &profile);
    for file in [dir.config.join(".VAULTS.JSON"), dir.config.join(".Vaults.Json.Next"), dir.library().join("WEBKIT/IO.WIKIBONSAI.TENDR/new.db")] {
        let err = write_in(&bounds, &text(&file), b"x", None, false).unwrap_err();
        assert!(err.contains("is the vault list") || err.contains("is in the webview profile"), "{file:?} got: {err}");
    }
    assert_eq!(fs::read_to_string(dir.config.join(REGISTRY_FILE)).unwrap(), "[]");
    assert!(!profile.join("new.db").exists());
}

#[test]
fn error_write_path_refuses_a_path_outside_every_listed_vault_the_save_dialog_never_granted() {
    let dir = fixture();
    let copy = dir.home.join("copy.md");
    let err = write_in(&dir.bounds, &text(&copy), b"copy", None, false).unwrap_err();
    assert!(err.contains("is not inside a listed vault"), "got: {err}");
    assert!(!copy.exists());
}

#[test]
fn happy_path_write_path_writes_the_file_the_save_dialog_granted_outside_every_vault() {
    let dir = fixture();
    let copy = dir.home.join("copy.md");
    write_in(&dir.bounds, &text(&copy), b"copy", None, true).expect("save a copy");
    assert_eq!(fs::read_to_string(&copy).unwrap(), "copy");
}

#[test]
fn error_write_path_never_writes_a_picked_vault_list_or_profile_file() {
    let dir = fixture();
    let profile = dir.make_profile();
    let bounds = dir.listing_with_profile(dir.path(), &profile);
    for file in [dir.config.join(REGISTRY_FILE), profile.join("LocalStorage/localhost.sqlite3"), profile.join("planted.db")] {
        let err = write_in(&bounds, &text(&file), b"planted", None, true).unwrap_err();
        assert!(err.contains("is the vault list") || err.contains("is in the webview profile"), "{file:?} got: {err}");
    }
    assert_eq!(fs::read_to_string(dir.config.join(REGISTRY_FILE)).unwrap(), "[]");
    assert!(!profile.join("planted.db").exists());
}

#[test]
fn error_write_path_refuses_a_picked_path_with_a_dot_dot_part() {
    let dir = fixture();
    let err = write_in(&dir.bounds, &text(&dir.home.join("Documents/../.ssh/id_ed25519")), b"x", None, true).unwrap_err();
    assert!(err.contains("without a \"..\" part"), "got: {err}");
    assert_eq!(fs::read_to_string(dir.key()).unwrap(), "key\n");
}

#[test]
fn error_write_path_fails_loudly_when_the_folder_is_missing() {
    let dir = fixture();
    let err = write_in(&dir.bounds, &text(&dir.path().join("nowhere/new.md")), b"x", None, false).unwrap_err();
    assert!(err.contains("cannot write") && err.contains("No such file"), "got: {err}");
}

// create_dir_path: every new folder (the tree, a new vault's init, a move's destination)

#[test]
fn happy_path_create_dir_path_makes_nested_folders() {
    let dir = fixture();
    create_dir_in(&dir.bounds, &text(&dir.path().join("a/b/c")), true).expect("make");
    assert!(dir.path().join("a/b/c").is_dir());
}

#[test]
fn edge_case_create_dir_path_leaves_an_existing_folder_and_the_vault_root_as_they_are() {
    let dir = fixture();
    for folder in [dir.path().to_path_buf(), dir.path().join("bonsai")] {
        create_dir_in(&dir.bounds, &text(&folder), true).expect("keep");
    }
    assert!(dir.path().join("bonsai/entries/e.md").exists());
}

#[test]
fn error_create_dir_path_without_recursive_fails_loudly_when_the_folder_above_is_missing() {
    let dir = fixture();
    let err = create_dir_in(&dir.bounds, &text(&dir.path().join("a/b")), false).unwrap_err();
    assert!(err.contains("cannot make the folder") && err.contains("No such file"), "got: {err}");
}

#[cfg(unix)]
#[test]
fn error_create_dir_path_refuses_a_new_folder_through_a_symlinked_folder_into_the_webview_profile() {
    let dir = fixture();
    let profile = dir.make_profile();
    let bounds = dir.listing_with_profile(&dir.library(), &profile);
    std::os::unix::fs::symlink(&profile, dir.library().join("web")).unwrap();
    let err = create_dir_in(&bounds, &text(&dir.library().join("web/IndexedDB/x")), true).unwrap_err();
    assert!(err.contains("is in the webview profile"), "got: {err}");
    assert!(!profile.join("IndexedDB").exists(), "a folder landed in the profile");
}

#[cfg(unix)]
#[test]
fn error_create_dir_path_refuses_a_new_folder_through_a_symlinked_folder_that_leads_outside() {
    let dir = fixture();
    std::os::unix::fs::symlink(&dir.home, dir.path().join("home")).unwrap();
    let err = create_dir_in(&dir.bounds, &text(&dir.path().join("home/planted/deep")), true).unwrap_err();
    assert!(err.contains("leads outside every listed vault"), "got: {err}");
    assert!(!dir.home.join("planted").exists(), "a folder landed outside");
}

#[test]
fn error_create_dir_path_never_makes_a_folder_on_the_vault_list_or_in_the_profile() {
    let dir = fixture();
    let profile = dir.make_profile();
    fs::remove_file(dir.config.join(REGISTRY_NEXT)).unwrap();
    let bounds = dir.listing_with_profile(&dir.library(), &profile);
    for folder in [dir.config.join(REGISTRY_NEXT), profile.join("IndexedDB"), profile.join("a/b")] {
        let err = create_dir_in(&bounds, &text(&folder), true).unwrap_err();
        assert!(err.contains("is the vault list") || err.contains("is in the webview profile"), "{folder:?} got: {err}");
        assert!(!folder.exists(), "{folder:?} was made");
    }
}

#[cfg(target_os = "macos")]
#[test]
fn error_create_dir_path_never_squats_the_vault_list_save_path_in_another_case() {
    let dir = fixture();
    fs::remove_file(dir.config.join(REGISTRY_NEXT)).unwrap();
    let bounds = dir.listing(&dir.library());
    let squat = dir.config.join(".VAULTS.JSON.NEXT");
    let err = create_dir_in(&bounds, &text(&squat), true).unwrap_err();
    assert!(err.contains("is the vault list"), "got: {err}");
    assert!(!dir.config.join(REGISTRY_NEXT).exists(), "a folder landed on the save path");
}

#[test]
fn error_create_dir_path_refuses_a_dot_dot_part_and_a_path_outside_every_listed_vault() {
    let dir = fixture();
    for folder in [dir.path().join("../planted"), dir.home.join("planted")] {
        let err = create_dir_in(&dir.bounds, &text(&folder), true).unwrap_err();
        assert!(err.contains("is not inside a listed vault"), "{folder:?} got: {err}");
    }
    assert!(!dir.home.join("planted").exists());
}

// create_dir_path and write_path into a listed vault whose folder is not on disk yet: the
// create flow lists the new vault inside the picked location, then its init makes `.tendr`
// and writes inside it

#[test]
fn happy_path_create_dir_path_makes_the_tendr_folder_of_a_listed_vault_not_on_disk_yet() {
    let dir = fixture();
    let new = dir.home.join("fresh-vault");
    let bounds = dir.listing(&new);
    create_dir_in(&bounds, &text(&new.join(".tendr")), true).expect("make");
    assert!(new.join(".tendr").is_dir());
    write_in(&bounds, &text(&new.join(".tendr/.gitignore")), b"*\n", None, false).expect("write");
    assert_eq!(fs::read_to_string(new.join(".tendr/.gitignore")).unwrap(), "*\n");
}

#[test]
fn error_create_dir_path_refuses_a_folder_beside_a_listed_vault_not_on_disk_yet() {
    let dir = fixture();
    let new = dir.home.join("fresh-vault");
    let bounds = dir.listing(&new);
    let err = create_dir_in(&bounds, &text(&dir.home.join("fresh-vault-2/.tendr")), true).unwrap_err();
    assert!(err.contains("is not inside a listed vault"), "got: {err}");
    assert!(!dir.home.join("fresh-vault-2").exists());
}
