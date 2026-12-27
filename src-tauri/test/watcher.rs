//! watcher unit tests: child module of src/watcher.rs via #[path], so private
//! items stay testable without going pub.

use super::{should_emit, events_to_batch};
use std::path::Path;
use notify::{Event, EventKind};

// Regression for the watcher-blackout bug: a vault nested under a hidden ANCESTOR
// dir (e.g. `.claude/…`) must still emit — the dot component is in the watched root
// prefix, which we strip before inspecting. (Previously `should_emit` checked every
// component of the absolute path, so any hidden ancestor rejected every event.)
#[test]
fn emits_files_when_the_root_itself_is_under_a_hidden_dir() {
    let root = "/Users/x/.claude/g/vault";
    assert!(should_emit(root, Path::new("/Users/x/.claude/g/vault/note.md")));
    assert!(should_emit(root, Path::new("/Users/x/.claude/g/vault/t.doc.toml")));
    assert!(should_emit(root, Path::new("/Users/x/.claude/g/vault/bonsai/entries/e.md")));
}

#[test]
fn skips_hidden_dirs_and_node_modules_below_the_root() {
    let root = "/vault";
    assert!(!should_emit(root, Path::new("/vault/.tendr/state.json")));
    assert!(!should_emit(root, Path::new("/vault/node_modules/pkg/index.js")));
    assert!(!should_emit(root, Path::new("/vault/.git/HEAD")));
    assert!(!should_emit(root, Path::new("/vault/.DS_Store")));
}

#[test]
fn emits_normal_files_and_config_at_the_root() {
    let root = "/vault";
    assert!(should_emit(root, Path::new("/vault/note.md")));
    assert!(should_emit(root, Path::new("/vault/config.toml")));
    assert!(should_emit(root, Path::new("/vault/t.attr.toml")));
    assert!(should_emit(root, Path::new("/vault/bonsai/index/i.root.md")));
}

// a path OUTSIDE the watched root falls back to inspecting its absolute components,
// so unrelated events under hidden ancestors stay rejected (current contract)
#[test]
fn paths_outside_the_root_are_judged_on_their_absolute_components() {
    let root = "/vault";
    assert!(!should_emit(root, Path::new("/Users/x/.cache/other.md")));
    assert!(should_emit(root, Path::new("/elsewhere/plain/other.md")));
}

// OUR wiring around the debouncer: map EventKind → type, drop ignored paths, assemble
// the batch. (The debounce / dedup / rename-correlation itself is notify-debouncer-full's.)
#[test]
fn batch_classifies_maps_and_drops_ignored() {
    use notify::event::{CreateKind, ModifyKind, RemoveKind};
    let events = vec![
        Event::new(EventKind::Create(CreateKind::Any)).add_path(Path::new("/vault/a.md").to_path_buf()),
        Event::new(EventKind::Modify(ModifyKind::Any)).add_path(Path::new("/vault/b.md").to_path_buf()),
        Event::new(EventKind::Remove(RemoveKind::Any)).add_path(Path::new("/vault/c.md").to_path_buf()),
        Event::new(EventKind::Create(CreateKind::Any)).add_path(Path::new("/vault/.git/x").to_path_buf()), // ignored
        Event::new(EventKind::Other).add_path(Path::new("/vault/d.md").to_path_buf()),                      // unclassified
    ];
    let got: Vec<(String, String)> = events_to_batch("/vault", events.iter())
        .iter()
        .map(|e| (e.event_type.clone(), e.path.clone()))
        .collect();
    assert_eq!(got, vec![
        ("create".to_string(), "/vault/a.md".to_string()),
        ("modify".to_string(), "/vault/b.md".to_string()),
        ("remove".to_string(), "/vault/c.md".to_string()),
    ]);
}

// a rename-correlated event carries BOTH paths in one Event: each emits
#[test]
fn multi_path_events_emit_one_entry_per_path() {
    use notify::event::ModifyKind;
    let ev = Event::new(EventKind::Modify(ModifyKind::Any))
        .add_path(Path::new("/vault/old.md").to_path_buf())
        .add_path(Path::new("/vault/new.md").to_path_buf());
    let got = events_to_batch("/vault", std::iter::once(&ev));
    assert_eq!(got.len(), 2);
    assert_eq!(got[0].path, "/vault/old.md");
    assert_eq!(got[1].path, "/vault/new.md");
}

// access events are noise: never classified, never emitted
#[test]
fn access_events_are_dropped() {
    use notify::event::AccessKind;
    let ev = Event::new(EventKind::Access(AccessKind::Any)).add_path(Path::new("/vault/a.md").to_path_buf());
    assert!(events_to_batch("/vault", std::iter::once(&ev)).is_empty());
}

#[test]
fn never_emits_the_vault_list_in_a_watched_folder() {
    let root = "/Users/x/Library";
    assert!(!should_emit(root, Path::new("/Users/x/Library/tendr/.vaults.json")));
    assert!(!should_emit(root, Path::new("/Users/x/Library/tendr/.vaults.json.next")));
}
