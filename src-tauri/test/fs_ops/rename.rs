//! fs_ops::rename unit tests: child module of src/fs_ops/rename.rs via #[path], so private
//! items stay testable without going pub.

use super::rename_in;
use crate::fs_ops::fixture::{fixture, text};
use crate::vault::registry::{REGISTRY_FILE, REGISTRY_NEXT};
use std::fs;

// rename_path: every move and rename, and the rename an atomic write lands with

#[test]
fn happy_path_rename_path_moves_a_file() {
    let dir = fixture();
    let to = dir.path().join("bonsai/moved.md");
    rename_in(&dir.bounds, &text(&dir.path().join("note.md")), &text(&to), false).expect("move");
    assert_eq!(fs::read_to_string(&to).unwrap(), "# note\n");
    assert!(!dir.path().join("note.md").exists());
}

#[test]
fn happy_path_rename_path_moves_a_folder_and_its_contents() {
    let dir = fixture();
    let to = dir.path().join("garden");
    rename_in(&dir.bounds, &text(&dir.path().join("bonsai")), &text(&to), false).expect("move");
    assert_eq!(fs::read_to_string(to.join("entries/e.md")).unwrap(), "entry 🌱\n");
    assert!(!dir.path().join("bonsai").exists());
}

#[test]
fn happy_path_rename_path_lands_an_atomic_write_over_a_file() {
    let dir = fixture();
    let temp = dir.path().join(".note.md.0b9f2c1e.tmp");
    fs::write(&temp, "new\n").unwrap();
    rename_in(&dir.bounds, &text(&temp), &text(&dir.path().join("note.md")), true).expect("land");
    assert_eq!(fs::read_to_string(dir.path().join("note.md")).unwrap(), "new\n");
    assert!(!temp.exists());
}

#[test]
fn happy_path_rename_path_lands_an_atomic_write_in_the_tendr_folder() {
    let dir = fixture();
    let temp = dir.path().join(".tendr/.state.md.0b9f2c1e.tmp");
    fs::write(&temp, "state\n").unwrap();
    rename_in(&dir.bounds, &text(&temp), &text(&dir.path().join(".tendr/state.md")), true).expect("land");
    assert_eq!(fs::read_to_string(dir.path().join(".tendr/state.md")).unwrap(), "state\n");
}

#[test]
fn happy_path_a_plain_folder_moves_in_a_vault_holding_the_vault_list() {
    let dir = fixture();
    let bounds = dir.listing(&dir.library());
    let folder = dir.library().join("box");
    fs::create_dir_all(&folder).unwrap();
    fs::write(folder.join("a.md"), "a").unwrap();
    rename_in(&bounds, &text(&folder), &text(&dir.library().join("crate")), false).expect("move");
    assert_eq!(fs::read_to_string(dir.library().join("crate/a.md")).unwrap(), "a");
    assert_eq!(fs::read_to_string(dir.config.join(REGISTRY_FILE)).unwrap(), "[]");
}

#[test]
fn edge_case_a_case_only_rename_lands_in_the_new_case() {
    let dir = fixture();
    rename_in(&dir.bounds, &text(&dir.path().join("note.md")), &text(&dir.path().join("Note.md")), false).expect("rename");
    let names: Vec<String> = fs::read_dir(dir.path()).unwrap().map(|e| e.unwrap().file_name().to_string_lossy().into_owned()).collect();
    assert!(names.contains(&"Note.md".to_string()) && !names.contains(&"note.md".to_string()), "{names:?}");
    assert_eq!(fs::read_to_string(dir.path().join("Note.md")).unwrap(), "# note\n");
}

#[test]
fn error_rename_path_without_replace_refuses_a_file_onto_a_file_and_keeps_both() {
    let dir = fixture();
    let taken = dir.path().join("taken.md");
    fs::write(&taken, "taken\n").unwrap();
    let err = rename_in(&dir.bounds, &text(&dir.path().join("note.md")), &text(&taken), false).unwrap_err();
    assert!(err.contains("an entry already sits at the destination"), "got: {err}");
    assert_eq!(fs::read_to_string(dir.path().join("note.md")).unwrap(), "# note\n");
    assert_eq!(fs::read_to_string(&taken).unwrap(), "taken\n");
}

#[test]
fn error_rename_path_without_replace_refuses_a_folder_onto_an_empty_folder() {
    let dir = fixture();
    let empty = dir.path().join("empty");
    fs::create_dir(&empty).unwrap();
    let err = rename_in(&dir.bounds, &text(&dir.path().join("bonsai")), &text(&empty), false).unwrap_err();
    assert!(err.contains("an entry already sits at the destination"), "got: {err}");
    assert!(dir.path().join("bonsai/entries/e.md").exists(), "the folder stays where it was");
    assert!(empty.is_dir() && fs::read_dir(&empty).unwrap().next().is_none(), "the empty folder stays empty");
}

#[cfg(unix)]
#[test]
fn error_rename_path_without_replace_refuses_a_dangling_link_at_the_destination() {
    let dir = fixture();
    let link = dir.path().join("gone.md");
    std::os::unix::fs::symlink(dir.path().join("missing.md"), &link).unwrap();
    let err = rename_in(&dir.bounds, &text(&dir.path().join("note.md")), &text(&link), false).unwrap_err();
    assert!(err.contains("an entry already sits at the destination"), "got: {err}");
    assert!(fs::symlink_metadata(&link).unwrap().file_type().is_symlink(), "the link stays");
    assert!(dir.path().join("note.md").exists(), "the note stays where it was");
}

#[cfg(target_os = "macos")]
#[test]
fn error_rename_path_without_replace_refuses_a_name_another_file_holds_in_another_case() {
    let dir = fixture();
    let err = rename_in(&dir.bounds, &text(&dir.path().join("note.md")), &text(&dir.path().join("bonsai/README.TXT")), false).unwrap_err();
    assert!(err.contains("an entry already sits at the destination"), "got: {err}");
    assert_eq!(fs::read_to_string(dir.path().join("bonsai/readme.txt")).unwrap(), "not md");
    assert!(dir.path().join("note.md").exists(), "the note stays where it was");
}

#[cfg(unix)]
#[test]
fn edge_case_rename_path_moves_a_link_and_leaves_its_target() {
    let dir = fixture();
    let link = dir.path().join("alias.md");
    std::os::unix::fs::symlink(dir.path().join("note.md"), &link).unwrap();
    let to = dir.path().join("bonsai/alias.md");
    rename_in(&dir.bounds, &text(&link), &text(&to), false).expect("move");
    assert!(fs::symlink_metadata(&to).unwrap().file_type().is_symlink(), "the link moved");
    assert!(dir.path().join("note.md").exists(), "its target stays");
}

#[cfg(unix)]
#[test]
fn edge_case_rename_path_moves_a_note_through_a_symlinked_folder_inside_the_vault() {
    let dir = fixture();
    std::os::unix::fs::symlink(dir.path().join("bonsai/entries"), dir.path().join("entries")).unwrap();
    rename_in(&dir.bounds, &text(&dir.path().join("note.md")), &text(&dir.path().join("entries/note.md")), false).expect("move");
    assert_eq!(fs::read_to_string(dir.path().join("bonsai/entries/note.md")).unwrap(), "# note\n");
}

#[test]
fn error_rename_path_fails_loudly_on_a_missing_source() {
    let dir = fixture();
    let err = rename_in(&dir.bounds, &text(&dir.path().join("nope.md")), &text(&dir.path().join("b.md")), false).unwrap_err();
    assert!(err.contains("No such file"), "got: {err}");
}

#[test]
fn error_rename_path_fails_loudly_when_the_destination_folder_is_missing() {
    let dir = fixture();
    let to = dir.path().join("nowhere/note.md");
    let err = rename_in(&dir.bounds, &text(&dir.path().join("note.md")), &text(&to), false).unwrap_err();
    assert!(err.contains("No such file"), "got: {err}");
    assert!(dir.path().join("note.md").exists(), "the note stays where it was");
}

#[test]
fn error_rename_path_refuses_a_source_outside_every_listed_vault() {
    let dir = fixture();
    for path in dir.outside() {
        let err = rename_in(&dir.bounds, &text(&path), &text(&dir.path().join("taken")), false).unwrap_err();
        assert!(err.contains("is not inside a listed vault"), "{path:?} got: {err}");
        assert!(path.exists(), "{path:?} stays where it was");
    }
    assert!(!dir.path().join("taken").exists());
}

#[test]
fn error_rename_path_refuses_a_destination_outside_every_listed_vault() {
    let dir = fixture();
    for to in [dir.home.join("note.md"), dir.home.join(".ssh/note.md"), dir.config.join("note.md")] {
        let err = rename_in(&dir.bounds, &text(&dir.path().join("note.md")), &text(&to), false).unwrap_err();
        assert!(err.contains("is not inside a listed vault"), "{to:?} got: {err}");
        assert!(!to.exists(), "{to:?} was created");
    }
    assert!(dir.path().join("note.md").exists(), "the note stays where it was");
}

#[test]
fn error_rename_path_refuses_a_dot_dot_part_at_either_end() {
    let dir = fixture();
    let note = text(&dir.path().join("note.md"));
    let err = rename_in(&dir.bounds, &note, &text(&dir.path().join("../note.md")), false).unwrap_err();
    assert!(err.contains("is not inside a listed vault"), "got: {err}");
    let err = rename_in(&dir.bounds, &text(&dir.path().join("../.ssh/id_ed25519")), &text(&dir.path().join("key")), false).unwrap_err();
    assert!(err.contains("is not inside a listed vault"), "got: {err}");
    assert!(dir.path().join("note.md").exists() && dir.key().exists());
}

#[cfg(unix)]
#[test]
fn error_rename_path_refuses_a_destination_through_a_symlinked_folder_that_leads_outside() {
    let dir = fixture();
    std::os::unix::fs::symlink(dir.home.join(".ssh"), dir.path().join("ssh")).unwrap();
    let err = rename_in(&dir.bounds, &text(&dir.path().join("note.md")), &text(&dir.path().join("ssh/note.md")), false).unwrap_err();
    assert!(err.contains("leads outside every listed vault"), "got: {err}");
    assert!(dir.path().join("note.md").exists(), "the note stays in the vault");
    assert!(!dir.home.join(".ssh/note.md").exists(), "nothing landed outside");
}

#[cfg(unix)]
#[test]
fn error_rename_path_refuses_a_destination_through_a_symlinked_folder_into_the_webview_profile() {
    let dir = fixture();
    let profile = dir.make_profile();
    let bounds = dir.listing_with_profile(&dir.library(), &profile);
    fs::write(dir.library().join("note.md"), "note").unwrap();
    std::os::unix::fs::symlink(&profile, dir.library().join("web")).unwrap();
    let err = rename_in(&bounds, &text(&dir.library().join("note.md")), &text(&dir.library().join("web/note.md")), false).unwrap_err();
    assert!(err.contains("is in the webview profile"), "got: {err}");
    assert!(!profile.join("note.md").exists(), "nothing landed in the profile");
}

#[cfg(unix)]
#[test]
fn error_rename_path_refuses_a_source_symlink_that_leads_outside() {
    let dir = fixture();
    let link = dir.path().join("ssh");
    std::os::unix::fs::symlink(dir.home.join(".ssh"), &link).unwrap();
    let err = rename_in(&dir.bounds, &text(&link.join("id_ed25519")), &text(&dir.path().join("key")), false).unwrap_err();
    assert!(err.contains("leads outside every listed vault"), "got: {err}");
    assert!(dir.key().exists());
}

#[test]
fn error_rename_path_never_moves_the_vault_list_or_a_folder_that_holds_it() {
    let dir = fixture();
    // a vault at the app config folder, and one two folders above the vault list
    for vault in [dir.config.clone(), dir.home.clone()] {
        let bounds = dir.listing(&vault);
        let held = [dir.config.join(REGISTRY_FILE), dir.config.join(REGISTRY_NEXT), dir.config.clone(), dir.library()];
        for path in held.iter().filter(|path| path.starts_with(&vault)) {
            let err = rename_in(&bounds, &text(path), &text(&vault.join("moved")), false).unwrap_err();
            assert!(err.contains("vault list"), "{path:?} got: {err}");
            assert!(path.exists(), "{path:?} stays where it was");
        }
    }
}

#[test]
fn error_rename_path_never_moves_a_note_onto_the_vault_list() {
    let dir = fixture();
    let bounds = dir.listing(&dir.library());
    let note = dir.library().join("note.md");
    fs::write(&note, "note").unwrap();
    for to in [dir.config.join(REGISTRY_FILE), dir.config.join(REGISTRY_NEXT)] {
        let err = rename_in(&bounds, &text(&note), &text(&to), true).unwrap_err();
        assert!(err.contains("is the vault list"), "{to:?} got: {err}");
        assert_eq!(fs::read_to_string(&to).unwrap(), "[]");
    }
}

#[test]
fn error_rename_path_never_moves_the_webview_profile_or_a_folder_that_holds_it() {
    let dir = fixture();
    let profile = dir.make_profile();
    // a vault at the profile folder, and one two folders above it
    for vault in [profile.clone(), dir.library()] {
        let bounds = dir.listing_with_profile(&vault, &profile);
        let held = [profile.join("LocalStorage/localhost.sqlite3"), profile.join(".salt"), profile.clone(), dir.library().join("WebKit")];
        for path in held.iter().filter(|path| path.starts_with(&vault)) {
            let err = rename_in(&bounds, &text(path), &text(&vault.join("moved")), false).unwrap_err();
            assert!(err.contains("webview profile"), "{path:?} got: {err}");
            assert!(path.exists(), "{path:?} stays where it was");
        }
    }
}

#[test]
fn error_rename_path_never_moves_a_note_into_the_webview_profile() {
    let dir = fixture();
    let profile = dir.make_profile();
    let bounds = dir.listing_with_profile(&dir.library(), &profile);
    let note = dir.library().join("note.md");
    fs::write(&note, "note").unwrap();
    for to in [profile.join("note.md"), profile.join("LocalStorage/localhost.sqlite3")] {
        let err = rename_in(&bounds, &text(&note), &text(&to), true).unwrap_err();
        assert!(err.contains("is in the webview profile"), "{to:?} got: {err}");
    }
    assert!(note.exists(), "the note stays where it was");
    assert_eq!(fs::read_to_string(profile.join("LocalStorage/localhost.sqlite3")).unwrap(), "storage");
}

#[test]
fn error_rename_path_never_moves_the_cookie_store_or_a_folder_that_holds_it() {
    let dir = fixture();
    let cookies = dir.make_cookie_store();
    // a vault at the folder holding the cookie store, and one above it
    for vault in [dir.storages(), dir.library()] {
        let bounds = dir.listing_with_webview(&vault, &cookies);
        let held = [cookies[1].join("httpstorages.sqlite"), cookies[0].clone(), cookies[1].clone(), dir.storages()];
        for path in held.iter().filter(|path| path != &&vault) {
            let err = rename_in(&bounds, &text(path), &text(&vault.join("moved")), false).unwrap_err();
            assert!(err.contains("webview profile"), "{path:?} got: {err}");
            assert!(path.exists(), "{path:?} stays where it was");
        }
    }
}

#[test]
fn error_rename_path_never_moves_a_note_into_the_cookie_store() {
    let dir = fixture();
    let cookies = dir.make_cookie_store();
    let bounds = dir.listing_with_webview(&dir.library(), &cookies);
    let note = dir.library().join("note.md");
    fs::write(&note, "note").unwrap();
    for to in [cookies[0].clone(), cookies[1].join("note.md"), cookies[1].join("httpstorages.sqlite")] {
        let err = rename_in(&bounds, &text(&note), &text(&to), true).unwrap_err();
        assert!(err.contains("is in the webview profile"), "{to:?} got: {err}");
    }
    assert!(note.exists(), "the note stays where it was");
    assert_eq!(fs::read_to_string(&cookies[0]).unwrap(), "cookies");
    assert_eq!(fs::read_to_string(cookies[1].join("httpstorages.sqlite")).unwrap(), "storage");
}

#[test]
fn error_rename_path_refuses_a_vault_root_at_either_end() {
    let dir = fixture();
    let vault = text(dir.path());
    let err = rename_in(&dir.bounds, &vault, &text(&dir.path().join("bonsai/vault")), false).unwrap_err();
    assert!(err.contains("is a vault root"), "got: {err}");
    let err = rename_in(&dir.bounds, &text(&dir.path().join("bonsai")), &vault, true).unwrap_err();
    assert!(err.contains("is a vault root"), "got: {err}");
    assert!(dir.path().join("note.md").exists() && dir.path().join("bonsai/entries/e.md").exists());
}

#[test]
fn error_rename_path_refuses_a_destination_spelled_as_the_vault_list_save_path_in_another_case() {
    // nothing sits at the save path between saves; a folder landing there in another letter
    // case blocks every later save where the disk ignores case
    let dir = fixture();
    fs::remove_file(dir.config.join(REGISTRY_NEXT)).unwrap();
    let bounds = dir.listing(&dir.library());
    let folder = dir.library().join("box");
    fs::create_dir_all(&folder).unwrap();
    let squat = dir.config.join(".VAULTS.JSON.NEXT");
    let err = rename_in(&bounds, &text(&folder), &text(&squat), false).unwrap_err();
    assert!(err.contains("is the vault list"), "got: {err}");
    assert!(folder.exists(), "the folder stays where it was");
    assert!(!squat.exists() && !dir.config.join(REGISTRY_NEXT).exists(), "a folder landed on the save path");
}

#[cfg(target_os = "macos")]
#[test]
fn error_rename_path_refuses_the_vault_list_spelled_in_another_case() {
    let dir = fixture();
    let bounds = dir.listing(&dir.home);
    let note = dir.home.join("note.md");
    fs::write(&note, "note").unwrap();
    let err = rename_in(&bounds, &text(&dir.home.join("Library/TENDR")), &text(&dir.home.join("moved")), false).unwrap_err();
    assert!(err.contains("vault list"), "got: {err}");
    let err = rename_in(&bounds, &text(&note), &text(&dir.config.join(".VAULTS.JSON")), true).unwrap_err();
    assert!(err.contains("is the vault list"), "got: {err}");
    assert_eq!(fs::read_to_string(dir.config.join(REGISTRY_FILE)).unwrap(), "[]");
}
