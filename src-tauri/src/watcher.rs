//! Vault file watcher: a debounced notify watcher whose batches are filtered
//! (should_emit) + classified (events_to_batch) before one `fs-change` emit.

use std::path::Path;
use std::sync::Mutex;
use std::time::Duration;
use serde::Serialize;
use notify::{RecursiveMode, EventKind, Event};
use notify_debouncer_full::{new_debouncer, DebounceEventResult, Debouncer, RecommendedCache};
use tauri::Emitter;

use crate::vault::registry::{listed_bounds, VaultRegistry};

/// Event payload emitted to the frontend.
#[derive(Clone, Serialize)]
pub struct FsChangeEvent {
    #[serde(rename = "type")]
    event_type: String,
    path: String,
}

/// Classify a notify event kind into our simple type string.
fn classify_event(kind: &EventKind) -> Option<&'static str> {
    match kind {
        EventKind::Create(_) => Some("create"),
        EventKind::Modify(_) => Some("modify"),
        EventKind::Remove(_) => Some("remove"),
        _ => None,
    }
}

/// Check if a path should be watched (skip hidden dirs, node_modules, .tendr).
/// Only inspect components BELOW the watched root — otherwise a vault nested under a
/// hidden ancestor dir (e.g. `/Users/x/.claude/…/vault`) would reject every event.
fn should_emit(root: &str, path: &Path) -> bool {
    let rel: &Path = path.strip_prefix(root).unwrap_or(path);
    for component in rel.components() {
        let name: std::borrow::Cow<'_, str> = component.as_os_str().to_string_lossy();
        if name.starts_with('.') || name == "node_modules" {
            return false;
        }
    }
    true
}

/// Filter + classify a batch of (debounced) fs events into the frontend payload.
/// Pure — the debounce / dedup / rename-correlation is notify-debouncer-full's job;
/// this is OUR part: skip ignored paths (should_emit) and map EventKind → type string.
fn events_to_batch<'a>(root: &str, events: impl IntoIterator<Item = &'a Event>) -> Vec<FsChangeEvent> {
    let mut batch: Vec<FsChangeEvent> = Vec::new();
    for event in events {
        if let Some(event_type) = classify_event(&event.kind) {
            for event_path in &event.paths {
                if should_emit(root, event_path) {
                    batch.push(FsChangeEvent {
                        event_type: event_type.to_string(),
                        path: event_path.to_string_lossy().into_owned(),
                    });
                }
            }
        }
    }
    batch
}

pub struct WatcherState {
    // the debouncer owns (and keeps alive) the underlying notify watcher — dropping it
    // stops watching. It coalesces the raw event stream over a short window AND correlates
    // renames (remove+create → one rename), so the frontend receives ready-to-apply
    // batches instead of raw per-event noise (which the old JS createBatcher handled).
    debouncer: Option<Debouncer<notify::RecommendedWatcher, RecommendedCache>>,
}

impl WatcherState {
    pub fn new() -> Self {
        WatcherState { debouncer: None }
    }
}

/// watch a folder at or inside a listed vault (src/vault/bounds.rs); a refused path
/// rejects the command and leaves the current watcher running
#[tauri::command]
pub fn watch_dir<R: tauri::Runtime>(
    path: String,
    state: tauri::State<'_, Mutex<WatcherState>>,
    registry: tauri::State<'_, Mutex<VaultRegistry>>,
    app: tauri::AppHandle<R>,
) -> Result<(), String> {
    listed_bounds(&registry)?.resolve(&path).map_err(|u| u.message(|e| format!("cannot watch {path}: {e}")))?;
    let mut guard: std::sync::MutexGuard<'_, WatcherState> = state.lock().map_err(|e| e.to_string())?;

    // stop existing watcher if any
    guard.debouncer = None;

    let watch_path: String = path.clone();
    // debounced watcher: coalesce the raw notify stream over ~200ms + correlate renames,
    // then hand the frontend ONE already-filtered/classified batch. The `fs-change` payload
    // is now an ARRAY (was a single event). Replaces the old per-event emit + JS createBatcher.
    let mut debouncer: Debouncer<notify::RecommendedWatcher, RecommendedCache> = new_debouncer(
        Duration::from_millis(200),
        None,
        move |result: DebounceEventResult| {
            if let Ok(events) = result {
                let batch: Vec<FsChangeEvent> = events_to_batch(&watch_path, events.iter().map(|d| &**d));
                if !batch.is_empty() {
                    let _ = app.emit("fs-change", batch);
                }
            }
        },
    )
    .map_err(|e| e.to_string())?;

    debouncer
        .watch(Path::new(&path), RecursiveMode::Recursive)
        .map_err(|e| e.to_string())?;

    guard.debouncer = Some(debouncer);
    Ok(())
}

#[tauri::command]
pub fn unwatch_dir(state: tauri::State<'_, Mutex<WatcherState>>) -> Result<(), String> {
    let mut guard: std::sync::MutexGuard<'_, WatcherState> = state.lock().map_err(|e| e.to_string())?;
    guard.debouncer = None;
    Ok(())
}

#[cfg(test)]
#[path = "../test/watcher.rs"]
mod tests;
