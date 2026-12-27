//! The custom commands through IPC, asked as the webview asks them: a mock app that
//! manages a vault registry listing one vault, in a stand-in home that also holds a
//! key in `.ssh`. Each command serves the listed vault and refuses the key.

use crate::vault::registry::{VaultEntry, VaultRegistry, REGISTRY_FILE};
use crate::watcher::WatcherState;
use percent_encoding::{utf8_percent_encode, NON_ALPHANUMERIC};
use serde_json::{json, Value};
use std::fs;
use std::path::PathBuf;
use std::sync::Mutex;
use tauri::http::{HeaderMap, HeaderValue};
use tauri::ipc::InvokeBody;
use tauri::test::MockRuntime;

struct Fixture {
    _dir: tempfile::TempDir,
    _app: tauri::App<MockRuntime>,
    webview: tauri::WebviewWindow<MockRuntime>,
    vault: String,
    ssh: String,
}

impl Fixture {
    fn vault_file(&self, name: &str) -> String {
        format!("{}/{name}", self.vault)
    }

    fn key(&self) -> String {
        format!("{}/id_ed25519", self.ssh)
    }
}

/// the mock app: a registry listing `home/notes`, and the custom commands lib.rs wires
fn fixture() -> Fixture {
    let dir: tempfile::TempDir = tempfile::tempdir().unwrap();
    let home: PathBuf = dir.path().join("home");
    let vault: PathBuf = home.join("notes");
    let ssh: PathBuf = home.join(".ssh");
    let config: PathBuf = home.join("Library/tendr");
    fs::create_dir_all(&vault).unwrap();
    fs::create_dir_all(&ssh).unwrap();
    fs::create_dir_all(&config).unwrap();
    fs::write(vault.join("note.md"), "# note\n").unwrap();
    fs::write(vault.join("old.md"), "old\n").unwrap();
    fs::write(ssh.join("id_ed25519"), "key\n").unwrap();
    let vault_text: String = vault.to_str().unwrap().to_string();
    let entries: Vec<VaultEntry> = vec![VaultEntry { path: vault_text.clone(), name: "notes".to_string() }];
    fs::write(config.join(REGISTRY_FILE), serde_json::to_string(&entries).unwrap()).unwrap();
    let profile: Vec<PathBuf> = vec![home.join("Library/WebKit/io.wikibonsai.tendr")];
    let registry: VaultRegistry = VaultRegistry::load(config.join(REGISTRY_FILE), home, profile);
    let app: tauri::App<MockRuntime> = tauri::test::mock_builder()
        .manage(Mutex::new(registry))
        .manage(Mutex::new(WatcherState::new()))
        .invoke_handler(tauri::generate_handler![
            crate::fs_ops::file_stat,
            crate::fs_ops::list_vault_level,
            crate::fs_ops::read_vault_texts,
            crate::fs_ops::list_dir_entries,
            crate::fs_ops::write_text_path,
            crate::fs_ops::write_binary_path,
            crate::fs_ops::create_dir_path,
            crate::fs_ops::trash_path,
            crate::fs_ops::remove_path,
            crate::fs_ops::rename_path,
            crate::vault::registry::list_vaults,
            crate::watcher::watch_dir,
            crate::watcher::unwatch_dir,
        ])
        .build(tauri::test::mock_context(tauri::test::noop_assets()))
        .unwrap();
    let webview: tauri::WebviewWindow<MockRuntime> =
        tauri::WebviewWindowBuilder::new(&app, "main", Default::default()).build().unwrap();
    Fixture { _dir: dir, _app: app, webview, vault: vault_text, ssh: ssh.to_str().unwrap().to_string() }
}

/// ask the app `cmd` with `args`, as the main window's webview; Err is the rejection
fn ask(f: &Fixture, cmd: &str, args: Value) -> Result<Value, Value> {
    ask_with(f, cmd, InvokeBody::Json(args), HeaderMap::new())
}

/// ask the app `cmd` with `body` and `headers`, as the main window's webview; Err is the rejection
fn ask_with(f: &Fixture, cmd: &str, body: InvokeBody, headers: HeaderMap) -> Result<Value, Value> {
    tauri::test::get_ipc_response(
        &f.webview,
        tauri::webview::InvokeRequest {
            cmd: cmd.into(),
            callback: tauri::ipc::CallbackFn(0),
            error: tauri::ipc::CallbackFn(1),
            url: "tauri://localhost".parse().unwrap(),
            body,
            headers,
            invoke_key: tauri::test::INVOKE_KEY.to_string(),
        },
    )
    .map(|body| body.deserialize::<Value>().unwrap())
}

/// the headers write_binary_path reads: the path percent encoded, as the webview's
/// encodeURIComponent sends it, and the mode when given
fn binary_headers(path: &str, mode: Option<&str>) -> HeaderMap {
    let mut headers: HeaderMap = HeaderMap::new();
    let encoded: String = utf8_percent_encode(path, NON_ALPHANUMERIC).to_string();
    headers.insert("path", HeaderValue::from_str(&encoded).unwrap());
    if let Some(mode) = mode {
        headers.insert("mode", HeaderValue::from_str(mode).unwrap());
    }
    headers
}

/// ask write_binary_path with `bytes` as the raw body, as tauri-env sends them
fn ask_binary(f: &Fixture, path: &str, bytes: &[u8], mode: Option<&str>) -> Result<Value, Value> {
    ask_with(f, "write_binary_path", InvokeBody::Raw(bytes.to_vec()), binary_headers(path, mode))
}

/// the rejection a command gives for a path outside every listed vault
fn assert_refused(answer: Result<Value, Value>) {
    let err: Value = answer.expect_err("served a path outside every listed vault");
    let message: &str = err.as_str().unwrap_or_default();
    assert!(message.contains("is not inside a listed vault"), "got: {err}");
}

#[test]
fn list_vaults_lists_a_vault_with_its_marker_without_an_error() {
    let f = fixture();
    fs::create_dir(f.vault_file(".tendr")).unwrap();
    let list: Value = ask(&f, "list_vaults", json!({})).unwrap();
    assert_eq!(list, json!([{ "path": f.vault, "name": "notes", "error": null }]));
}

#[test]
fn list_vaults_marks_a_deleted_vault_folder_missing_and_creates_nothing() {
    let f = fixture();
    fs::create_dir(f.vault_file(".tendr")).unwrap();
    fs::remove_dir_all(&f.vault).unwrap();
    let list: Value = ask(&f, "list_vaults", json!({})).unwrap();
    let err: &str = list[0]["error"].as_str().unwrap_or_default();
    assert!(err.contains("missing") && err.contains(&f.vault), "got: {list}");
    assert!(!PathBuf::from(&f.vault).exists(), "listing recreated the vault folder");
}

#[test]
fn list_vaults_marks_a_vault_whose_marker_was_deleted_missing_and_creates_no_marker() {
    let f = fixture();
    fs::create_dir(f.vault_file(".tendr")).unwrap();
    fs::remove_dir(f.vault_file(".tendr")).unwrap();
    let list: Value = ask(&f, "list_vaults", json!({})).unwrap();
    let err: &str = list[0]["error"].as_str().unwrap_or_default();
    assert!(err.contains("missing") && err.contains(".tendr") && err.contains(&f.vault), "got: {list}");
    assert!(!PathBuf::from(f.vault_file(".tendr")).exists(), "listing recreated the marker");
}

#[test]
fn file_stat_serves_the_vault_and_refuses_the_key() {
    let f = fixture();
    assert!(ask(&f, "file_stat", json!({ "path": f.vault_file("note.md") })).is_ok());
    assert_refused(ask(&f, "file_stat", json!({ "path": f.key() })));
}

#[test]
fn list_vault_level_serves_the_vault_and_refuses_the_ssh_folder() {
    let f = fixture();
    let level: Value = ask(&f, "list_vault_level", json!({ "root": f.vault, "folders": [f.vault] })).unwrap();
    assert!(level["files"].get(f.vault_file("note.md")).is_some(), "{level}");
    assert_refused(ask(&f, "list_vault_level", json!({ "root": f.ssh, "folders": [f.ssh] })));
}

#[test]
fn read_vault_texts_serves_the_vault_and_refuses_the_key() {
    let f = fixture();
    let texts: Value = ask(&f, "read_vault_texts", json!({ "root": f.vault, "paths": [f.vault_file("note.md")] })).unwrap();
    assert_eq!(texts[f.vault_file("note.md")], "# note\n");
    assert_refused(ask(&f, "read_vault_texts", json!({ "root": f.ssh, "paths": [f.key()] })));
}

#[test]
fn list_dir_entries_serves_the_vault_and_refuses_the_ssh_folder() {
    let f = fixture();
    let scan: Value = ask(&f, "list_dir_entries", json!({ "root": f.vault })).unwrap();
    assert_eq!(scan["entries"].as_array().unwrap().len(), 2, "{scan}");
    assert_refused(ask(&f, "list_dir_entries", json!({ "root": f.ssh })));
}

#[test]
fn trash_path_trashes_in_the_vault_and_refuses_the_key() {
    let f = fixture();
    ask(&f, "trash_path", json!({ "path": f.vault_file("old.md") })).unwrap();
    assert!(!PathBuf::from(f.vault_file("old.md")).exists());
    assert_refused(ask(&f, "trash_path", json!({ "path": f.key() })));
    assert!(PathBuf::from(f.key()).exists(), "the key stays where it was");
}

#[test]
fn remove_path_deletes_in_the_vault_and_refuses_the_key() {
    let f = fixture();
    ask(&f, "remove_path", json!({ "path": f.vault_file("old.md"), "recursive": false })).unwrap();
    assert!(!PathBuf::from(f.vault_file("old.md")).exists());
    assert_refused(ask(&f, "remove_path", json!({ "path": f.key(), "recursive": false })));
    assert_refused(ask(&f, "remove_path", json!({ "path": f.ssh, "recursive": true })));
    assert!(PathBuf::from(f.key()).exists(), "the key stays where it was");
}

#[test]
fn error_remove_path_refuses_the_vault_root() {
    let f = fixture();
    let err: Value = ask(&f, "remove_path", json!({ "path": f.vault, "recursive": true })).unwrap_err();
    assert!(err.as_str().unwrap_or_default().contains("is a vault root"), "got: {err}");
    assert!(PathBuf::from(f.vault_file("note.md")).exists(), "the vault stays where it was");
}

#[test]
fn write_text_path_writes_in_the_vault_and_refuses_the_key() {
    let f = fixture();
    ask(&f, "write_text_path", json!({ "path": f.vault_file("new.md"), "contents": "new\n" })).unwrap();
    assert_eq!(fs::read_to_string(f.vault_file("new.md")).unwrap(), "new\n");
    assert_refused(ask(&f, "write_text_path", json!({ "path": f.key(), "contents": "planted" })));
    assert_eq!(fs::read_to_string(f.key()).unwrap(), "key\n");
}

#[cfg(unix)]
#[test]
fn happy_path_write_text_path_gives_a_new_file_the_mode_it_asks() {
    use std::os::unix::fs::PermissionsExt;
    let f = fixture();
    ask(&f, "write_text_path", json!({ "path": f.vault_file("private.md"), "contents": "x", "mode": 0o600 })).unwrap();
    assert_eq!(fs::metadata(f.vault_file("private.md")).unwrap().permissions().mode() & 0o777, 0o600);
}

#[test]
fn write_binary_path_writes_bytes_in_the_vault_and_refuses_the_key() {
    let f = fixture();
    ask_binary(&f, &f.vault_file("pic.png"), &[0, 159, 146, 150], None).unwrap();
    assert_eq!(fs::read(f.vault_file("pic.png")).unwrap(), vec![0, 159, 146, 150]);
    assert_refused(ask_binary(&f, &f.key(), &[1], None));
    assert_eq!(fs::read_to_string(f.key()).unwrap(), "key\n");
}

#[cfg(unix)]
#[test]
fn happy_path_write_binary_path_gives_a_new_file_the_mode_its_header_asks() {
    use std::os::unix::fs::PermissionsExt;
    let f = fixture();
    ask_binary(&f, &f.vault_file("private.png"), &[1], Some("384")).unwrap();
    assert_eq!(fs::metadata(f.vault_file("private.png")).unwrap().permissions().mode() & 0o777, 0o600);
}

#[test]
fn edge_case_write_binary_path_lands_a_path_with_non_ascii_letters_and_spaces() {
    let f = fixture();
    fs::create_dir(f.vault_file("Ünïcode folder")).unwrap();
    let path: String = f.vault_file("Ünïcode folder/pïc ü.png");
    ask_binary(&f, &path, &[7, 8], None).unwrap();
    assert_eq!(fs::read(&path).unwrap(), vec![7, 8]);
}

#[test]
fn error_write_binary_path_refuses_a_json_body() {
    let f = fixture();
    let path: String = f.vault_file("pic.png");
    let body: InvokeBody = InvokeBody::Json(json!({ "path": path, "contents": [0, 159, 146, 150] }));
    let err: Value = ask_with(&f, "write_binary_path", body, binary_headers(&path, None)).expect_err("wrote a json body");
    assert!(err.as_str().unwrap_or_default().contains("the bytes must come as the raw body"), "got: {err}");
    assert!(!PathBuf::from(&path).exists());
}

#[test]
fn error_write_binary_path_refuses_a_request_with_no_path_header() {
    let f = fixture();
    let err: Value = ask_with(&f, "write_binary_path", InvokeBody::Raw(vec![1]), HeaderMap::new()).expect_err("wrote with no path");
    assert!(err.as_str().unwrap_or_default().contains("no path header"), "got: {err}");
}

#[test]
fn error_write_binary_path_refuses_a_path_header_that_does_not_decode_to_utf8() {
    let f = fixture();
    let mut headers: HeaderMap = HeaderMap::new();
    headers.insert("path", HeaderValue::from_static("%FF"));
    let err: Value = ask_with(&f, "write_binary_path", InvokeBody::Raw(vec![1]), headers).expect_err("wrote to an undecodable path");
    assert!(err.as_str().unwrap_or_default().contains("the path header is not percent encoded UTF-8: invalid utf-8"), "got: {err}");
}

#[test]
fn error_write_binary_path_refuses_a_mode_header_that_is_not_a_number() {
    let f = fixture();
    let path: String = f.vault_file("private.png");
    let err: Value = ask_binary(&f, &path, &[1], Some("rw")).expect_err("wrote with an unreadable mode");
    assert!(err.as_str().unwrap_or_default().contains("the mode header rw is not a number: invalid digit"), "got: {err}");
    assert!(!PathBuf::from(&path).exists());
}

#[test]
fn create_dir_path_makes_a_folder_in_the_vault_and_refuses_the_ssh_folder() {
    let f = fixture();
    ask(&f, "create_dir_path", json!({ "path": f.vault_file("a/b"), "recursive": true })).unwrap();
    assert!(PathBuf::from(f.vault_file("a/b")).is_dir());
    assert_refused(ask(&f, "create_dir_path", json!({ "path": format!("{}/planted", f.ssh), "recursive": true })));
    assert!(!PathBuf::from(format!("{}/planted", f.ssh)).exists());
}

#[test]
fn error_write_text_path_outside_every_vault_is_refused_with_no_save_grant() {
    // the mock app has no plugin-fs, so no save dialog grant exists
    let f = fixture();
    let copy: String = format!("{}/copy.md", f.ssh);
    assert_refused(ask(&f, "write_text_path", json!({ "path": copy, "contents": "copy" })));
    assert!(!PathBuf::from(&copy).exists());
}

#[test]
fn rename_path_moves_in_the_vault_and_refuses_the_key() {
    let f = fixture();
    ask(&f, "rename_path", json!({ "from": f.vault_file("old.md"), "to": f.vault_file("new.md"), "replace": false })).unwrap();
    assert_eq!(fs::read_to_string(f.vault_file("new.md")).unwrap(), "old\n");
    assert_refused(ask(&f, "rename_path", json!({ "from": f.key(), "to": f.vault_file("key"), "replace": false })));
    assert_refused(ask(&f, "rename_path", json!({ "from": f.vault_file("note.md"), "to": format!("{}/note.md", f.ssh), "replace": false })));
    assert!(PathBuf::from(f.key()).exists(), "the key stays where it was");
    assert!(PathBuf::from(f.vault_file("note.md")).exists(), "the note stays in the vault");
}

#[test]
fn happy_path_rename_path_with_replace_lands_over_a_file() {
    let f = fixture();
    ask(&f, "rename_path", json!({ "from": f.vault_file("old.md"), "to": f.vault_file("note.md"), "replace": true })).unwrap();
    assert_eq!(fs::read_to_string(f.vault_file("note.md")).unwrap(), "old\n");
    assert!(!PathBuf::from(f.vault_file("old.md")).exists());
}

#[test]
fn error_rename_path_without_replace_refuses_a_taken_name() {
    let f = fixture();
    let err: Value = ask(&f, "rename_path", json!({ "from": f.vault_file("old.md"), "to": f.vault_file("note.md"), "replace": false })).unwrap_err();
    assert!(err.as_str().unwrap_or_default().contains("an entry already sits at the destination"), "got: {err}");
    assert_eq!(fs::read_to_string(f.vault_file("note.md")).unwrap(), "# note\n");
    assert_eq!(fs::read_to_string(f.vault_file("old.md")).unwrap(), "old\n");
}

#[test]
fn error_rename_path_without_the_replace_field_is_refused() {
    let f = fixture();
    let err: Value = ask(&f, "rename_path", json!({ "from": f.vault_file("old.md"), "to": f.vault_file("new.md") })).unwrap_err();
    assert!(err.as_str().unwrap_or_default().contains("replace"), "got: {err}");
    assert!(PathBuf::from(f.vault_file("old.md")).exists(), "the note stays where it was");
}

#[test]
fn watch_dir_watches_the_vault_and_refuses_the_ssh_folder() {
    let f = fixture();
    ask(&f, "watch_dir", json!({ "path": f.vault })).unwrap();
    assert_refused(ask(&f, "watch_dir", json!({ "path": f.ssh })));
    ask(&f, "unwatch_dir", json!({})).unwrap();
}

#[test]
fn watch_dir_refuses_a_dot_dot_escape() {
    let f = fixture();
    assert_refused(ask(&f, "watch_dir", json!({ "path": format!("{}/../.ssh", f.vault) })));
}

#[cfg(unix)]
#[test]
fn watch_dir_refuses_a_symlinked_folder_that_leads_outside() {
    let f = fixture();
    std::os::unix::fs::symlink(&f.ssh, f.vault_file("ssh")).unwrap();
    let err: Value = ask(&f, "watch_dir", json!({ "path": f.vault_file("ssh") })).unwrap_err();
    assert!(err.as_str().unwrap_or_default().contains("leads outside every listed vault"), "got: {err}");
}
