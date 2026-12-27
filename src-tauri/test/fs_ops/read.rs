//! fs_ops::read unit tests: child module of src/fs_ops/read.rs via #[path], so private
//! items stay testable without going pub.

use super::{entries_in, level_in, stat_in, texts_in};
use crate::fs_ops::fixture::{fixture, text, Fixture};
use crate::vault::bounds::VaultBounds;
use crate::vault::registry::{REGISTRY_FILE, REGISTRY_NEXT};
use std::collections::HashMap;
use std::fs;
use std::path::Path;

// file_stat: success

#[test]
fn stat_reports_ms_mtime_and_file_kind() {
    let dir = fixture();
    let p = dir.path().join("note.md");
    let expected_ms = fs::metadata(&p).unwrap()
        .modified().unwrap()
        .duration_since(std::time::UNIX_EPOCH).unwrap()
        .as_millis() as u64;
    let stat = stat_in(&dir.bounds, &text(&p)).unwrap();
    assert_eq!(stat.mtime, expected_ms);   // milliseconds, matching the JS FileStat contract
    assert!(!stat.is_folder);
}

#[test]
fn stat_flags_directories() {
    let dir = fixture();
    let stat = stat_in(&dir.bounds, &text(dir.path())).unwrap();
    assert!(stat.is_folder);
}

#[test]
fn stat_reports_the_mode_of_a_writable_file() {
    use std::os::unix::fs::PermissionsExt;
    let dir = fixture();
    let p = dir.path().join("note.md");
    fs::set_permissions(&p, fs::Permissions::from_mode(0o640)).unwrap();
    let stat = stat_in(&dir.bounds, &text(&p)).unwrap();
    assert_eq!(stat.mode, Some(0o640));
    assert!(!stat.readonly);
    assert!(!stat.is_symlink);
}

// file_stat: edges

#[test]
fn stat_reports_a_read_only_file() {
    use std::os::unix::fs::PermissionsExt;
    let dir = fixture();
    let p = dir.path().join("note.md");
    fs::set_permissions(&p, fs::Permissions::from_mode(0o444)).unwrap();
    let stat = stat_in(&dir.bounds, &text(&p)).unwrap();
    assert_eq!(stat.mode, Some(0o444));
    assert!(stat.readonly);
}

#[test]
fn stat_on_a_symlink_to_a_file_reports_it_with_the_target_mode() {
    use std::os::unix::fs::PermissionsExt;
    let dir = fixture();
    let target = dir.path().join("note.md");
    fs::set_permissions(&target, fs::Permissions::from_mode(0o600)).unwrap();
    let link = dir.path().join("link.md");
    std::os::unix::fs::symlink(&target, &link).unwrap();
    let stat = stat_in(&dir.bounds, &text(&link)).unwrap();
    assert!(stat.is_symlink);
    assert_eq!(stat.mode, Some(0o600));
}

#[test]
fn stat_on_a_file_under_a_symlinked_folder_is_not_a_symlink() {
    let dir = fixture();
    let link = dir.path().join("linked");
    std::os::unix::fs::symlink(dir.path().join("bonsai/entries"), &link).unwrap();
    let stat = stat_in(&dir.bounds, &text(&link.join("e.md"))).unwrap();
    assert!(!stat.is_symlink);
}

// file_stat: failure

#[test]
fn stat_errors_loudly_on_a_missing_path() {
    let dir = fixture();
    let err = stat_in(&dir.bounds, &text(&dir.path().join("missing.md"))).unwrap_err();
    assert!(err.contains("No such file"), "got: {err}");
}

#[test]
fn stat_errors_loudly_on_a_dangling_symlink() {
    let dir = fixture();
    let link = dir.path().join("dangling.md");
    std::os::unix::fs::symlink(dir.path().join("gone.md"), &link).unwrap();
    let err = stat_in(&dir.bounds, &text(&link)).unwrap_err();
    assert!(err.contains("No such file"), "got: {err}");
}

#[test]
fn stat_refuses_a_path_outside_every_listed_vault() {
    let dir = fixture();
    for path in dir.outside() {
        let err = stat_in(&dir.bounds, &text(&path)).unwrap_err();
        assert!(err.contains("is not inside a listed vault"), "{path:?} got: {err}");
    }
}

#[test]
fn stat_refuses_a_dot_dot_escape() {
    let dir = fixture();
    let err = stat_in(&dir.bounds, &text(&dir.path().join("../.ssh/id_ed25519"))).unwrap_err();
    assert!(err.contains("is not inside a listed vault"), "got: {err}");
}

#[cfg(unix)]
#[test]
fn stat_refuses_a_symlink_that_leads_outside() {
    let dir = fixture();
    let link = dir.path().join("key");
    std::os::unix::fs::symlink(dir.key(), &link).unwrap();
    let err = stat_in(&dir.bounds, &text(&link)).unwrap_err();
    assert!(err.contains("leads outside every listed vault"), "got: {err}");
}

#[test]
fn stat_refuses_the_vault_list_in_a_vault_that_holds_it() {
    let dir = fixture();
    let bounds = dir.listing(&dir.library());
    for name in [REGISTRY_FILE, REGISTRY_NEXT] {
        let err = stat_in(&bounds, &text(&dir.config.join(name))).unwrap_err();
        assert!(err.contains("is the vault list"), "got: {err}");
    }
}

/// the webview's side of the vault walk with no scope: enter every folder a level
/// returns, depth by depth. Returns the files met and the symlinks skipped
fn walk(bounds: &VaultBounds, root: &str) -> (HashMap<String, u64>, usize) {
    let mut files: HashMap<String, u64> = HashMap::new();
    let mut skipped: usize = 0;
    let mut folders: Vec<String> = vec![root.to_string()];
    while !folders.is_empty() {
        let level = level_in(bounds, root, &folders).unwrap();
        files.extend(level.files);
        skipped += level.skipped_symlinks;
        folders = level.folders;
    }
    (files, skipped)
}

fn sorted_keys<T>(map: &HashMap<String, T>) -> Vec<&String> {
    let mut keys: Vec<&String> = map.keys().collect();
    keys.sort();
    keys
}

// list_vault_level: success + edges

#[test]
fn level_lists_the_files_of_its_folders_with_ms_mtimes() {
    let dir = fixture();
    let root = text(dir.path());
    let level = level_in(&dir.bounds, &root, std::slice::from_ref(&root)).unwrap();
    let keys = sorted_keys(&level.files);
    assert_eq!(keys.len(), 2, "only the root's own files: {keys:?}");
    assert!(keys[0].ends_with("/.hidden.md"));
    assert!(keys[1].ends_with("/note.md"));
    let expected_ms = fs::metadata(dir.path().join("note.md")).unwrap()
        .modified().unwrap()
        .duration_since(std::time::UNIX_EPOCH).unwrap()
        .as_millis() as u64;
    assert_eq!(level.files[keys[1]], expected_ms);
}

#[test]
fn level_keeps_the_spelling_of_the_paths_it_was_given() {
    // a temp folder on macOS sits behind the /var link; the answer keeps the asked spelling
    let dir = fixture();
    let root = text(dir.path());
    let level = level_in(&dir.bounds, &root, std::slice::from_ref(&root)).unwrap();
    assert!(level.files.contains_key(&text(&dir.path().join("note.md"))), "{:?}", level.files);
    assert!(level.folders.contains(&text(&dir.path().join("bonsai"))), "{:?}", level.folders);
}

#[test]
fn level_returns_its_subfolders_without_entering_them() {
    let dir = fixture();
    let root = text(dir.path());
    let level = level_in(&dir.bounds, &root, std::slice::from_ref(&root)).unwrap();
    let mut folders: Vec<String> = level.folders.clone();
    folders.sort();
    assert_eq!(folders.len(), 3, "the root's three subfolders: {folders:?}");
    assert!(folders[0].ends_with("/.tendr"));
    assert!(folders[1].ends_with("/bonsai"));
    assert!(folders[2].ends_with("/node_modules"));
    assert!(!level.files.keys().any(|k| k.contains("/bonsai/")), "the walk never enters a folder by itself");
}

#[test]
fn level_lists_several_folders_in_one_call() {
    let dir = fixture();
    let root = text(dir.path());
    fs::create_dir_all(dir.path().join("other")).unwrap();
    fs::write(dir.path().join("other/o.md"), "o").unwrap();
    let bonsai = text(&dir.path().join("bonsai"));
    let other = text(&dir.path().join("other"));
    let level = level_in(&dir.bounds, &root, &[bonsai, other]).unwrap();
    let keys = sorted_keys(&level.files);
    assert_eq!(keys.len(), 2, "{keys:?}");
    assert!(keys[0].ends_with("/bonsai/readme.txt"));
    assert!(keys[1].ends_with("/other/o.md"));
    assert_eq!(level.folders.len(), 1);
    assert!(level.folders[0].ends_with("/bonsai/entries"));
}

#[test]
fn a_walk_meets_every_file_whatever_its_extension_or_name() {
    let dir = fixture();
    let (files, _) = walk(&dir.bounds, &text(dir.path()));
    let keys = sorted_keys(&files);
    assert_eq!(keys.len(), 6, "every file, dot names and node_modules too: {keys:?}");
    assert!(keys[0].ends_with("/.hidden.md"));
    assert!(keys[1].ends_with("/.tendr/state.md"));
    assert!(keys[2].ends_with("/bonsai/entries/e.md"));
    assert!(keys[3].ends_with("/bonsai/readme.txt"));
    assert!(keys[4].ends_with("/node_modules/pkg/x.md"));
    assert!(keys[5].ends_with("/note.md"));
}

#[test]
fn level_returns_dot_folders_and_node_modules_for_the_webview_to_judge() {
    let dir = fixture();
    let root = text(dir.path());
    let level = level_in(&dir.bounds, &root, std::slice::from_ref(&root)).unwrap();
    assert!(level.folders.iter().any(|f| f.ends_with("/.tendr")), "dot folder returned: {:?}", level.folders);
    assert!(level.folders.iter().any(|f| f.ends_with("/node_modules")), "node_modules returned: {:?}", level.folders);
    assert!(level.files.keys().any(|k| k.ends_with("/.hidden.md")), "dot file listed");
}

#[test]
fn level_of_an_empty_root_is_empty() {
    let dir = tempfile::tempdir().unwrap();
    let root = text(dir.path());
    let level = level_in(&VaultBounds::new(std::slice::from_ref(&root), &[], &[]), &root, std::slice::from_ref(&root)).unwrap();
    assert!(level.files.is_empty());
    assert!(level.folders.is_empty());
}

#[test]
fn a_walk_skips_a_folder_that_vanished() {
    let dir = fixture();
    let root = text(dir.path());
    let level = level_in(&dir.bounds, &root, &[text(&dir.path().join("gone"))]).unwrap();
    assert!(level.files.is_empty());
    assert!(level.folders.is_empty());
}

#[test]
fn level_never_lists_the_vault_list() {
    let dir = fixture();
    let root = text(&dir.library());
    let level = level_in(&dir.listing(&dir.library()), &root, &[text(&dir.config)]).unwrap();
    let keys = sorted_keys(&level.files);
    assert_eq!(keys.len(), 1, "only the config folder's other file: {keys:?}");
    assert!(keys[0].ends_with("/window-state.json"));
}

// list_vault_level: failure tier. An unreadable ROOT is an error, never an empty
// vault; a folder below it still degrades item-wise
#[test]
fn level_of_a_missing_root_errors_loudly() {
    let dir = fixture();
    let root = dir.home.join("gone");
    let err = level_in(&dir.listing(&root), &text(&root), &[text(&root)]).unwrap_err();
    assert!(err.contains("cannot read vault root"), "got: {err}");
}

#[cfg(unix)]
#[test]
fn a_walk_tolerates_an_unreadable_nested_subdir() {
    use std::os::unix::fs::PermissionsExt;
    let dir = fixture();
    let locked = dir.path().join("locked");
    fs::create_dir(&locked).unwrap();
    fs::write(locked.join("in.md"), "x").unwrap();
    fs::set_permissions(&locked, fs::Permissions::from_mode(0o000)).unwrap();
    let (files, _) = walk(&dir.bounds, &text(dir.path()));
    fs::set_permissions(&locked, fs::Permissions::from_mode(0o755)).unwrap();
    assert_eq!(files.len(), 6, "the readable files still arrive; the locked subdir is skipped");
}

#[test]
fn level_refuses_a_root_outside_every_listed_vault() {
    let dir = fixture();
    for path in dir.outside() {
        let err = level_in(&dir.bounds, &text(&path), &[text(&path)]).unwrap_err();
        assert!(err.contains("is not inside a listed vault"), "{path:?} got: {err}");
    }
}

#[test]
fn level_refuses_a_folder_outside_every_listed_vault() {
    let dir = fixture();
    let root = text(dir.path());
    let err = level_in(&dir.bounds, &root, &[root.clone(), text(&dir.home.join(".ssh"))]).unwrap_err();
    assert!(err.contains("is not inside a listed vault"), "got: {err}");
}

#[test]
fn level_refuses_a_folder_outside_its_root() {
    let dir = fixture();
    let root = text(&dir.path().join("bonsai"));
    let err = level_in(&dir.bounds, &root, &[text(&dir.path().join("node_modules"))]).unwrap_err();
    assert!(err.contains("not under the vault root"), "got: {err}");
}

#[test]
fn level_refuses_a_dot_dot_escape() {
    let dir = fixture();
    let root = text(dir.path());
    let err = level_in(&dir.bounds, &root, &[text(&dir.path().join("../.ssh"))]).unwrap_err();
    assert!(err.contains("is not inside a listed vault"), "got: {err}");
}

#[cfg(unix)]
#[test]
fn level_refuses_a_symlinked_folder_that_leads_outside() {
    let dir = fixture();
    let link = dir.path().join("ssh");
    std::os::unix::fs::symlink(dir.home.join(".ssh"), &link).unwrap();
    let root = text(dir.path());
    let err = level_in(&dir.bounds, &root, &[text(&link)]).unwrap_err();
    assert!(err.contains("leads outside every listed vault"), "got: {err}");
    let err = level_in(&dir.bounds, &text(&link), &[text(&link)]).unwrap_err();
    assert!(err.contains("leads outside every listed vault"), "got: {err}");
}

#[test]
fn level_refuses_the_vault_list_as_a_folder() {
    let dir = fixture();
    let bounds = dir.listing(&dir.library());
    let list = text(&dir.config.join(REGISTRY_FILE));
    let err = level_in(&bounds, &text(&dir.library()), &[list]).unwrap_err();
    assert!(err.contains("is the vault list"), "got: {err}");
}

// read_vault_texts: success + edges

#[test]
fn read_round_trips_contents_exactly() {
    let dir = fixture();
    let root = text(dir.path());
    let e = text(&dir.path().join("bonsai/entries/e.md"));
    let got = texts_in(&dir.bounds, &root, vec![e.clone()]).unwrap();
    assert_eq!(got.len(), 1);
    assert_eq!(got[&e], "entry 🌱\n");   // unicode survives
}

#[test]
fn read_skips_a_non_utf8_file_but_keeps_the_rest() {
    let dir = fixture();
    let root = text(dir.path());
    fs::write(dir.path().join("binary.md"), [0xFF, 0xFE, 0x00, 0x9F]).unwrap();
    let binary = text(&dir.path().join("binary.md"));
    let note = text(&dir.path().join("note.md"));
    let got = texts_in(&dir.bounds, &root, vec![binary, note]).unwrap();
    assert!(!got.keys().any(|k| k.ends_with("binary.md")), "unreadable file is skipped, not fatal");
    assert_eq!(got.len(), 1, "the readable file still arrives");
}

#[test]
fn read_skips_a_file_that_vanished_but_keeps_the_rest() {
    let dir = fixture();
    let root = text(dir.path());
    let gone = text(&dir.path().join("gone.md"));
    let note = text(&dir.path().join("note.md"));
    let got = texts_in(&dir.bounds, &root, vec![gone, note.clone()]).unwrap();
    assert_eq!(got.keys().collect::<Vec<&String>>(), vec![&note]);
}

#[test]
fn read_of_no_paths_is_empty() {
    let dir = fixture();
    assert!(texts_in(&dir.bounds, &text(dir.path()), vec![]).unwrap().is_empty());
}

// read_vault_texts: dot names. A dotfile or dot folder inside the vault is skipped,
// except `.tendr`, as plugin-fs refuses it; the walks still list them

#[test]
fn read_reads_a_file_in_the_tendr_folder() {
    let dir = fixture();
    let state = text(&dir.path().join(".tendr/state.md"));
    let got = texts_in(&dir.bounds, &text(dir.path()), vec![state.clone()]).unwrap();
    assert_eq!(got.get(&state).map(String::as_str), Some("hidden dir"));
}

#[test]
fn read_skips_a_dotfile_inside_the_vault_but_keeps_the_rest() {
    let dir = fixture();
    fs::write(dir.path().join(".env"), "TOKEN=secret").unwrap();
    let note = text(&dir.path().join("note.md"));
    let paths = vec![text(&dir.path().join(".hidden.md")), text(&dir.path().join(".env")), note.clone()];
    let got = texts_in(&dir.bounds, &text(dir.path()), paths).unwrap();
    assert_eq!(got.keys().collect::<Vec<&String>>(), vec![&note]);
}

#[test]
fn read_skips_a_file_in_a_dot_folder() {
    let dir = fixture();
    fs::create_dir_all(dir.path().join(".git")).unwrap();
    fs::write(dir.path().join(".git/config"), "[remote]").unwrap();
    fs::create_dir_all(dir.path().join("bonsai/.obsidian")).unwrap();
    fs::write(dir.path().join("bonsai/.obsidian/x.md"), "x").unwrap();
    let paths = vec![text(&dir.path().join(".git/config")), text(&dir.path().join("bonsai/.obsidian/x.md"))];
    assert!(texts_in(&dir.bounds, &text(dir.path()), paths).unwrap().is_empty());
}

#[test]
fn read_skips_a_dotfile_inside_the_tendr_folder() {
    let dir = fixture();
    fs::write(dir.path().join(".tendr/.state.md.0b9f2c1e.tmp"), "temp").unwrap();
    let temp = text(&dir.path().join(".tendr/.state.md.0b9f2c1e.tmp"));
    assert!(texts_in(&dir.bounds, &text(dir.path()), vec![temp]).unwrap().is_empty());
}

#[test]
fn read_skips_dot_names_under_a_root_that_is_a_dot_folder() {
    // a dot name counts from the vault, not from the root the webview asks with
    let dir = fixture();
    fs::create_dir_all(dir.path().join(".git")).unwrap();
    fs::write(dir.path().join(".git/config"), "[remote]").unwrap();
    let root = text(&dir.path().join(".git"));
    assert!(texts_in(&dir.bounds, &root, vec![text(&dir.path().join(".git/config"))]).unwrap().is_empty());
}

#[test]
fn read_reads_a_vault_that_sits_inside_a_dot_folder() {
    let dir = fixture();
    let vault = dir.home.join(".notes/vault");
    fs::create_dir_all(&vault).unwrap();
    fs::write(vault.join("a.md"), "a").unwrap();
    let a = text(&vault.join("a.md"));
    let got = texts_in(&dir.listing(&vault), &text(&vault), vec![a.clone()]).unwrap();
    assert_eq!(got.get(&a).map(String::as_str), Some("a"));
}

#[test]
fn read_reads_a_listed_vault_inside_a_dot_folder_of_another() {
    let dir = fixture();
    let inner = dir.path().join(".nested/vault");
    fs::create_dir_all(&inner).unwrap();
    fs::write(inner.join("a.md"), "a").unwrap();
    let registry = vec![dir.config.join(REGISTRY_FILE), dir.config.join(REGISTRY_NEXT)];
    let bounds = VaultBounds::new(&[text(dir.path()), text(&inner)], &registry, &[]);
    let a = text(&inner.join("a.md"));
    let got = texts_in(&bounds, &text(dir.path()), vec![a.clone()]).unwrap();
    assert_eq!(got.get(&a).map(String::as_str), Some("a"));
}

#[cfg(unix)]
#[test]
fn read_skips_a_symlink_that_leads_to_a_dotfile_in_the_vault() {
    let dir = fixture();
    fs::write(dir.path().join(".env"), "TOKEN=secret").unwrap();
    let link = dir.path().join("env.md");
    std::os::unix::fs::symlink(dir.path().join(".env"), &link).unwrap();
    assert!(texts_in(&dir.bounds, &text(dir.path()), vec![text(&link)]).unwrap().is_empty());
}

#[cfg(unix)]
#[test]
fn read_skips_a_dot_named_symlink_to_a_note() {
    let dir = fixture();
    let link = dir.path().join(".note.md");
    std::os::unix::fs::symlink(dir.path().join("note.md"), &link).unwrap();
    assert!(texts_in(&dir.bounds, &text(dir.path()), vec![text(&link)]).unwrap().is_empty());
}

// read_vault_texts: failure tier. The command reads nothing outside the vault root

#[test]
fn read_refuses_a_path_outside_the_root() {
    let dir = fixture();
    let root = text(&dir.path().join("bonsai"));
    let note = text(&dir.path().join("note.md"));
    let err = texts_in(&dir.bounds, &root, vec![note]).unwrap_err();
    assert!(err.contains("not under the vault root"), "got: {err}");
}

#[test]
fn read_refuses_a_path_that_climbs_out_with_dot_dot() {
    let dir = fixture();
    let root = text(&dir.path().join("bonsai"));
    let climb = text(&dir.path().join("bonsai/../note.md"));
    let err = texts_in(&dir.bounds, &root, vec![climb]).unwrap_err();
    assert!(err.contains("is not inside a listed vault"), "got: {err}");
}

#[test]
fn read_refuses_a_sibling_whose_name_starts_like_the_root() {
    let dir = fixture();
    fs::create_dir_all(dir.path().join("bonsai2")).unwrap();
    fs::write(dir.path().join("bonsai2/x.md"), "x").unwrap();
    let root = text(&dir.path().join("bonsai"));
    let sibling = text(&dir.path().join("bonsai2/x.md"));
    assert!(texts_in(&dir.bounds, &root, vec![sibling]).is_err(), "a prefix of the name is not a parent folder");
}

#[test]
fn read_refuses_a_root_outside_every_listed_vault() {
    let dir = fixture();
    for path in dir.outside() {
        let err = texts_in(&dir.bounds, &text(&path), vec![text(&dir.key())]).unwrap_err();
        assert!(err.contains("is not inside a listed vault"), "{path:?} got: {err}");
    }
}

#[test]
fn read_refuses_a_key_asked_under_a_vault_root() {
    let dir = fixture();
    let err = texts_in(&dir.bounds, &text(dir.path()), vec![text(&dir.key())]).unwrap_err();
    assert!(err.contains("is not inside a listed vault"), "got: {err}");
}

#[cfg(unix)]
#[test]
fn read_refuses_a_symlink_that_leads_outside() {
    let dir = fixture();
    let link = dir.path().join("key");
    std::os::unix::fs::symlink(dir.key(), &link).unwrap();
    let err = texts_in(&dir.bounds, &text(dir.path()), vec![text(&link)]).unwrap_err();
    assert!(err.contains("leads outside every listed vault"), "got: {err}");
}

#[test]
fn read_never_reads_the_vault_list() {
    let dir = fixture();
    let bounds = dir.listing(&dir.library());
    for name in [REGISTRY_FILE, REGISTRY_NEXT] {
        let err = texts_in(&bounds, &text(&dir.library()), vec![text(&dir.config.join(name))]).unwrap_err();
        assert!(err.contains("is the vault list"), "got: {err}");
    }
}

// list_dir_entries: success + edges. Unlike the vault walk, the file tree sees
// EVERYTHING (non-md, hidden dirs/files, node_modules) and lets the webview
// filter. This mirrors the old recursive readDir.

#[test]
fn list_returns_every_entry_flat_with_dir_flags() {
    let dir = fixture();
    let got = entries_in(&dir.bounds, &text(dir.path())).unwrap().entries;
    // 4 dirs (bonsai, bonsai/entries, .tendr, node_modules, node_modules/pkg = 5)
    // + files (note.md, e.md, readme.txt, .tendr/state.md, .hidden.md, x.md = 6)
    assert_eq!(got.len(), 11, "every entry, flat: {got:?}");
    let find = |suffix: &str| got.iter().find(|e| e.path.ends_with(suffix));
    assert!(find("/bonsai").unwrap().is_folder, "a folder is flagged is_folder");
    assert!(!find("/note.md").unwrap().is_folder, "a file is not");
    assert_eq!(find("/bonsai/entries/e.md").unwrap().name, "e.md", "leaf name is the basename");
}

#[test]
fn list_keeps_the_spelling_of_the_root_it_was_given() {
    let dir = fixture();
    let got = entries_in(&dir.bounds, &text(dir.path())).unwrap().entries;
    assert!(got.iter().any(|e| e.path == text(&dir.path().join("bonsai/entries/e.md"))), "{got:?}");
}

#[test]
fn list_includes_hidden_and_node_modules_and_non_md() {
    let dir = fixture();
    let got = entries_in(&dir.bounds, &text(dir.path())).unwrap().entries;
    assert!(got.iter().any(|e| e.path.ends_with("/.tendr/state.md")), "hidden dir contents kept");
    assert!(got.iter().any(|e| e.path.ends_with("/.hidden.md")), "hidden file kept");
    assert!(got.iter().any(|e| e.path.contains("node_modules")), "node_modules kept");
    assert!(got.iter().any(|e| e.path.ends_with("/readme.txt")), "non-md kept");
}

#[test]
fn list_never_lists_the_vault_list() {
    let dir = fixture();
    let got = entries_in(&dir.listing(&dir.library()), &text(&dir.library())).unwrap().entries;
    let mut names: Vec<&str> = got.iter().map(|e| e.name.as_str()).collect();
    names.sort();
    assert_eq!(names, vec!["tendr", "window-state.json"]);
}

// list_dir_entries: failure tier (an unreadable root errors, as in the vault walk)
#[test]
fn list_of_a_missing_root_errors_loudly() {
    let dir = fixture();
    let root = dir.home.join("gone");
    let err = entries_in(&dir.listing(&root), &text(&root)).unwrap_err();
    assert!(err.contains("cannot read vault root"), "got: {err}");
}

#[test]
fn list_refuses_a_root_outside_every_listed_vault() {
    let dir = fixture();
    for path in dir.outside() {
        let err = entries_in(&dir.bounds, &text(&path)).unwrap_err();
        assert!(err.contains("is not inside a listed vault"), "{path:?} got: {err}");
    }
}

#[test]
fn list_refuses_a_dot_dot_escape() {
    let dir = fixture();
    let err = entries_in(&dir.bounds, &text(&dir.path().join("../.ssh"))).unwrap_err();
    assert!(err.contains("is not inside a listed vault"), "got: {err}");
}

#[cfg(unix)]
#[test]
fn list_refuses_a_symlinked_root_that_leads_outside() {
    let dir = fixture();
    let link = dir.path().join("ssh");
    std::os::unix::fs::symlink(dir.home.join(".ssh"), &link).unwrap();
    let err = entries_in(&dir.bounds, &text(&link)).unwrap_err();
    assert!(err.contains("leads outside every listed vault"), "got: {err}");
}

#[test]
fn list_refuses_the_vault_list_as_a_root() {
    let dir = fixture();
    let err = entries_in(&dir.listing(&dir.library()), &text(&dir.config.join(REGISTRY_FILE))).unwrap_err();
    assert!(err.contains("is the vault list"), "got: {err}");
}

// symlinks are not supported yet: every walk skips a link whatever its target (file,
// folder, missing, a loop, an ancestor), never follows it, and counts it so the
// webview can log the skip once per scan

#[cfg(unix)]
fn linked_fixture() -> Fixture {
    use std::os::unix::fs::symlink;
    let dir = fixture();
    let root = dir.path();
    symlink(root.join("note.md"), root.join("alias.md")).unwrap();
    symlink(root.join("bonsai"), root.join("bonsai-link")).unwrap();
    symlink(root.join("gone.md"), root.join("broken.md")).unwrap();
    symlink(root.join("loop"), root.join("loop")).unwrap();
    symlink(root, root.join("bonsai/up")).unwrap();
    dir
}

#[cfg(unix)]
#[test]
fn a_walk_skips_every_link_and_counts_it() {
    let dir = linked_fixture();
    let (files, skipped) = walk(&dir.bounds, &text(dir.path()));
    let keys = sorted_keys(&files);
    assert_eq!(keys.len(), 6, "only the fixture's real files: {keys:?}");
    assert!(!keys.iter().any(|k| k.contains("alias") || k.contains("-link") || k.contains("/up/")));
    assert_eq!(skipped, 5);
}

#[cfg(unix)]
#[test]
fn a_level_never_returns_a_linked_folder_to_enter() {
    let dir = linked_fixture();
    let root = text(dir.path());
    let level = level_in(&dir.bounds, &root, std::slice::from_ref(&root)).unwrap();
    assert!(!level.folders.iter().any(|f| f.ends_with("-link") || f.ends_with("/loop")), "{:?}", level.folders);
}

#[cfg(unix)]
#[test]
fn list_skips_every_link_and_counts_it() {
    let dir = linked_fixture();
    let got = entries_in(&dir.bounds, &text(dir.path())).unwrap();
    assert_eq!(got.entries.len(), 11, "the fixture's own entries, no links: {:?}", got.entries);
    assert!(!got.entries.iter().any(|e| e.name == "alias.md" || e.name == "bonsai-link" || e.name == "up"));
    assert_eq!(got.skipped_symlinks, 5);
}

#[cfg(unix)]
#[test]
fn a_walk_counts_a_dot_named_link_like_any_other() {
    use std::os::unix::fs::symlink;
    let dir = fixture();
    symlink(dir.path().join("note.md"), dir.path().join(".alias.md")).unwrap();
    let (files, skipped) = walk(&dir.bounds, &text(dir.path()));
    assert_eq!(skipped, 1, "a dot name is no reason to skip a link uncounted");
    assert!(!files.keys().any(|k| k.ends_with("/.alias.md")), "the link itself is never listed");
}

#[test]
fn a_walk_with_no_links_counts_none() {
    let dir = fixture();
    let root = text(dir.path());
    assert_eq!(walk(&dir.bounds, &root).1, 0);
    assert_eq!(entries_in(&dir.bounds, &root).unwrap().skipped_symlinks, 0);
}

// the webview profile: no command serves it, even in a vault that holds it

#[test]
fn error_stat_refuses_the_webview_profile_in_a_vault_that_holds_it() {
    let dir = fixture();
    let profile = dir.make_profile();
    let bounds = dir.listing_with_profile(&dir.library(), &profile);
    for path in [profile.clone(), profile.join("LocalStorage/localhost.sqlite3")] {
        let err = stat_in(&bounds, &text(&path)).unwrap_err();
        assert!(err.contains("is in the webview profile"), "{path:?} got: {err}");
    }
}

#[test]
fn happy_path_level_walks_a_vault_holding_the_webview_profile_and_leaves_the_profile_out() {
    let dir = fixture();
    let profile = dir.make_profile();
    let library = dir.library();
    let webkit = library.join("WebKit");
    fs::write(library.join("note.md"), "note").unwrap();
    let bounds = dir.listing_with_profile(&library, &profile);
    let level = level_in(&bounds, &text(&library), &[text(&library), text(&webkit)]).unwrap();
    assert!(level.files.contains_key(&text(&library.join("note.md"))), "{level:?}");
    assert!(level.folders.contains(&text(&webkit)), "{level:?}");
    assert!(!level.folders.iter().any(|folder| Path::new(folder).starts_with(&profile)), "{level:?}");
}

#[test]
fn happy_path_list_walks_a_vault_holding_the_webview_profile_and_leaves_the_profile_out() {
    let dir = fixture();
    let profile = dir.make_profile();
    let library = dir.library();
    fs::write(library.join("note.md"), "note").unwrap();
    let scan = entries_in(&dir.listing_with_profile(&library, &profile), &text(&library)).unwrap();
    let paths: Vec<&str> = scan.entries.iter().map(|entry| entry.path.as_str()).collect();
    assert!(paths.contains(&text(&library.join("note.md")).as_str()), "{paths:?}");
    assert!(paths.contains(&text(&library.join("WebKit")).as_str()), "{paths:?}");
    assert!(!paths.iter().any(|path| Path::new(path).starts_with(&profile)), "{paths:?}");
}

#[test]
fn error_read_never_reads_the_webview_profile() {
    let dir = fixture();
    let profile = dir.make_profile();
    let library = dir.library();
    let bounds = dir.listing_with_profile(&library, &profile);
    let storage = profile.join("LocalStorage/localhost.sqlite3");
    let err = texts_in(&bounds, &text(&library), vec![text(&storage)]).unwrap_err();
    assert!(err.contains("is in the webview profile"), "got: {err}");
}

// the cookie store: the webview profile's macOS cookie file and the folder beside it; no
// command serves either, even in a vault that holds them

#[test]
fn error_stat_refuses_the_cookie_store_in_a_vault_that_holds_it() {
    let dir = fixture();
    let cookies = dir.make_cookie_store();
    let bounds = dir.listing_with_webview(&dir.storages(), &cookies);
    for path in [cookies[0].clone(), cookies[1].clone(), cookies[1].join("httpstorages.sqlite")] {
        let err = stat_in(&bounds, &text(&path)).unwrap_err();
        assert!(err.contains("is in the webview profile"), "{path:?} got: {err}");
    }
}

#[test]
fn error_read_never_reads_the_cookie_store() {
    let dir = fixture();
    let cookies = dir.make_cookie_store();
    let bounds = dir.listing_with_webview(&dir.library(), &cookies);
    for path in [cookies[0].clone(), cookies[1].join("httpstorages.sqlite")] {
        let err = texts_in(&bounds, &text(&dir.library()), vec![text(&path)]).unwrap_err();
        assert!(err.contains("is in the webview profile"), "{path:?} got: {err}");
    }
}

#[test]
fn happy_path_level_walks_a_vault_holding_the_cookie_store_and_leaves_it_out() {
    let dir = fixture();
    let cookies = dir.make_cookie_store();
    let library = dir.library();
    let storages = dir.storages();
    fs::write(storages.join("other.binarycookies"), "other").unwrap();
    let bounds = dir.listing_with_webview(&library, &cookies);
    let level = level_in(&bounds, &text(&library), &[text(&library), text(&storages)]).unwrap();
    assert!(level.folders.contains(&text(&storages)), "{level:?}");
    assert!(level.files.contains_key(&text(&storages.join("other.binarycookies"))), "{level:?}");
    assert!(!level.files.contains_key(&text(&cookies[0])), "{level:?}");
    assert!(!level.folders.contains(&text(&cookies[1])), "{level:?}");
}

#[test]
fn happy_path_list_walks_a_vault_holding_the_cookie_store_and_leaves_it_out() {
    let dir = fixture();
    let cookies = dir.make_cookie_store();
    let library = dir.library();
    fs::write(dir.storages().join("other.binarycookies"), "other").unwrap();
    let scan = entries_in(&dir.listing_with_webview(&library, &cookies), &text(&library)).unwrap();
    let paths: Vec<&str> = scan.entries.iter().map(|entry| entry.path.as_str()).collect();
    assert!(paths.contains(&text(&dir.storages()).as_str()), "{paths:?}");
    assert!(paths.contains(&text(&dir.storages().join("other.binarycookies")).as_str()), "{paths:?}");
    assert!(!paths.iter().any(|path| cookies.iter().any(|cookie| Path::new(path).starts_with(cookie))), "{paths:?}");
}
