//! fs scope tests. The static capability in capabilities/default.json scopes
//! tauri-plugin-fs to no path; the webview reaches a vault only through the rows a
//! runtime vault grant adds (src/vault/grants.rs): the vault and every file inside
//! it, dotfiles included, with the vault list's files denied by their exact paths and
//! each webview profile folder denied with everything inside it. Rows run through the
//! glob matcher with the separator and leading-dot options plugin-fs checks a path with,
//! case sensitive so a row must spell both cases itself, and plugin-fs itself is
//! asked through a mock app built from this app's own config and capabilities, in a
//! stand-in home. The static capability grants no plugin-fs write, mkdir, remove or
//! rename: a write, a new folder, a delete, a move and the rename an atomic write lands
//! with ride the app's write_text_path, write_binary_path, create_dir_path, remove_path and
//! rename_path (src/fs_ops/), which the mock app serves from its registry state once a
//! test serves the vault. A save dialog grant is stood in by adding the file to plugin-fs's
//! own scope, as the dialog does. The asset protocol scope in tauri.conf.json allows no path; a vault
//! grant forbids the vault list files and the webview profile folders in it and adds
//! the vault, and the mock app's asset scope is asked the same way. The stand-in's
//! profile folders come from webview_profile and its cookie store from cookie_store, both
//! resolved in the stand-in home; its grants and its registry state take the protected
//! list from webview_data, as the app's registry does. An atomic
//! write lands through `.<name>.<uuid>.tmp` beside its file (synth-core file-ops). A
//! new vault's init writes the files test/fixtures/new-vault-files.json lists, which
//! src/test/unit/host/new-vault-files.spec.ts checks against synth-core's real init.
//! Windows cases resolve the leading-dot option with Windows' default; the paths stay
//! unix-style, since the leading-dot rule reads path components.
#![cfg(unix)]

use std::ffi::OsString;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, MutexGuard};

use tauri::ipc::{InvokeBody, InvokeResponseBody};
use tauri::test::MockRuntime;
use tauri::Manager;
use tauri_plugin_fs::FsExt;

use app_lib::vault::grants::{cookie_store, deny_rows, grant_vault, profile_rows, vault_rows, webview_data, webview_profile};
use app_lib::vault::registry::{VaultEntry, VaultRegistry, REGISTRY_FILE, REGISTRY_NEXT};

const HOME: &str = "/Users/u";
const APPDATA: &str = "/Users/u/Library/Application Support/io.wikibonsai.tendr";
/// macOS keeps app config and app data in one folder
const APPCONFIG: &str = APPDATA;
const UUID: &str = "0b9f2c1e-7a3d-4e5f-9c8b-1a2b3c4d5e6f";

fn read_json(file: &str) -> serde_json::Value {
    let path: PathBuf = Path::new(env!("CARGO_MANIFEST_DIR")).join(file);
    let text: String = fs::read_to_string(&path).expect("read the json file");
    serde_json::from_str(&text).expect("parse the json file")
}

/// a scope path's leading `$HOME` / `$APPDATA` resolved, as tauri's PathResolver::parse does
fn resolve(raw: &str) -> String {
    if let Some(rest) = raw.strip_prefix("$HOME/") {
        return format!("{HOME}/{rest}");
    }
    if let Some(rest) = raw.strip_prefix("$APPDATA/") {
        return format!("{APPDATA}/{rest}");
    }
    panic!("scope path with a base directory these tests do not resolve: {raw}");
}

/// every fs:scope allow row capabilities/default.json grants the webview
fn static_rows() -> Vec<String> {
    let capability: serde_json::Value = read_json("capabilities/default.json");
    capability["permissions"]
        .as_array()
        .expect("a permissions array")
        .iter()
        .filter(|p| p["identifier"] == "fs:scope")
        .flat_map(|p| p["allow"].as_array().cloned().unwrap_or_default())
        .map(|entry| entry["path"].as_str().expect("an allow entry path").to_string())
        .collect()
}

/// the leading-dot default tauri-plugin-fs falls back to on unix
const UNIX: bool = true;
/// the leading-dot default tauri-plugin-fs falls back to on Windows
const WINDOWS: bool = false;

/// tauri-plugin-fs reads `plugins.fs.requireLiteralLeadingDot`; absent = the platform default
fn require_literal_leading_dot(platform_default: bool) -> bool {
    let conf: serde_json::Value = read_json("tauri.conf.json");
    match conf.pointer("/plugins/fs/requireLiteralLeadingDot") {
        None => platform_default,
        Some(v) => v.as_bool().expect("requireLiteralLeadingDot is a bool"),
    }
}

/// the separator and leading-dot options tauri-plugin-fs matches capability rows with, and
/// case sensitive, so a row must spell both cases itself (plugin-fs matches with glob's
/// default options, which fold the case of ASCII letters)
fn match_options(platform_default: bool) -> glob::MatchOptions {
    glob::MatchOptions {
        case_sensitive: true,
        require_literal_separator: true,
        require_literal_leading_dot: require_literal_leading_dot(platform_default),
    }
}

/// whether the rows a runtime grant adds admit `path` on the platform whose leading-dot default is given
fn granted_on(rows: &[String], path: &str, platform_default: bool) -> bool {
    let options: glob::MatchOptions = match_options(platform_default);
    let path: PathBuf = Path::new(path).components().collect();
    rows.iter()
        .any(|row| glob::Pattern::new(row).expect("a glob pattern").matches_path_with(&path, options))
}

/// the asset protocol scope in tauri.conf.json: its allow rows resolved, and the
/// leading-dot option tauri matches them with (absent = the platform default)
fn asset_scope(platform_default: bool) -> (Vec<String>, bool) {
    let conf: serde_json::Value = read_json("tauri.conf.json");
    let scope: &serde_json::Value = &conf["app"]["security"]["assetProtocol"]["scope"];
    let (rows, literal_dot): (&Vec<serde_json::Value>, bool) = match scope {
        serde_json::Value::Array(rows) => (rows, platform_default),
        serde_json::Value::Object(_) => (
            scope["allow"].as_array().expect("an asset scope allow list"),
            scope["requireLiteralLeadingDot"].as_bool().unwrap_or(platform_default),
        ),
        _ => panic!("the asset protocol scope is a list or an object"),
    };
    let resolved: Vec<String> = rows.iter().map(|r| resolve(r.as_str().expect("an asset scope row"))).collect();
    (resolved, literal_dot)
}

/// whether `rows`, matched with the asset protocol scope's options, admit `path`
fn asset_rows_admit(rows: &[String], path: &str, platform_default: bool) -> bool {
    let (_, literal_dot): (Vec<String>, bool) = asset_scope(platform_default);
    let options: glob::MatchOptions = glob::MatchOptions {
        case_sensitive: true,
        require_literal_separator: true,
        require_literal_leading_dot: literal_dot,
    };
    let path: PathBuf = Path::new(path).components().collect();
    rows.iter()
        .any(|row| glob::Pattern::new(row).expect("a glob pattern").matches_path_with(&path, options))
}

/// the rows a vault's asset grant adds, as tauri's Scope::allow_directory(vault, true) adds them
fn asset_grant_rows(vault: &str) -> Vec<String> {
    let root: String = glob::Pattern::escape(vault);
    vec![root.clone(), format!("{root}/**")]
}

/// the permission identifiers capabilities/default.json grants the webview
fn permission_ids() -> Vec<String> {
    let capability: serde_json::Value = read_json("capabilities/default.json");
    capability["permissions"]
        .as_array()
        .expect("a permissions array")
        .iter()
        .map(|p| p.as_str().or(p["identifier"].as_str()).expect("a permission identifier").to_string())
        .collect()
}

// plugin-fs as the webview asks it: a mock app built from this app's own config and
// capabilities, in a stand-in home. `$HOME` and `$APPDATA` resolve from the HOME
// variable, so they resolve into the stand-in home as they would into the user's

/// HOME is one variable for the whole test process: one stand-in home at a time
static HOME_VAR: Mutex<()> = Mutex::new(());

/// HOME points at a stand-in home while this lives, then goes back
struct HomeVar {
    old: Option<OsString>,
    _lock: MutexGuard<'static, ()>,
}

impl HomeVar {
    fn set(home: &Path) -> HomeVar {
        // a test that panicked while holding the lock leaves nothing to repair: Drop put HOME back
        let lock: MutexGuard<'static, ()> = HOME_VAR.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
        let old: Option<OsString> = std::env::var_os("HOME");
        std::env::set_var("HOME", home);
        HomeVar { old, _lock: lock }
    }
}

impl Drop for HomeVar {
    fn drop(&mut self) {
        match &self.old {
            Some(old) => std::env::set_var("HOME", old),
            None => std::env::remove_var("HOME"),
        }
    }
}

/// a stand-in home holding a vault (`notes`, not listed until a test grants it), a
/// document beside it, the app's own config and data folders with the vault list, the
/// webview's profile folders, each with a storage file and a dot file, and on macOS the
/// cookie store: the cookie file and the folder beside it with a database inside
struct StandIn {
    home: PathBuf,
    vault: PathBuf,
    config: PathBuf,
    data: PathBuf,
    profile: Vec<PathBuf>,
    cookies: Vec<PathBuf>,
    /// every path a grant denies and the registry state protects: the profile and the cookie store
    webview_data: Vec<PathBuf>,
    webview: tauri::WebviewWindow<MockRuntime>,
    app: tauri::App<MockRuntime>,
    _home_var: HomeVar,
    _dir: tempfile::TempDir,
}

impl StandIn {
    fn vault_path(&self, rel: &str) -> String {
        format!("{}/{rel}", self.vault.display())
    }

    fn home_path(&self, rel: &str) -> String {
        format!("{}/{rel}", self.home.display())
    }

    /// grant the vault as the registry grants a listed one
    fn list_vault(&self) {
        self.grant(&self.vault);
    }

    /// grant `folder` as the registry grants a listed vault: the stand-in's vault list and
    /// webview profile denied
    fn grant(&self, folder: &Path) {
        let registry: VaultRegistry =
            VaultRegistry::load(self.config.join(REGISTRY_FILE), self.home.clone(), self.webview_data.clone());
        let path: &str = folder.to_str().expect("a unicode path");
        grant_vault(self.app.handle(), path, &registry.files(), &registry.profile()).expect("grant the folder");
    }

    /// list the vault as a picked one is: granted, saved in the vault list, and served by the
    /// custom commands through the registry state
    fn serve_vault(&self) {
        self.serve(&self.vault);
    }

    /// list `folder` as a picked vault is: granted, saved in the vault list, and served by the
    /// custom commands through the registry state
    fn serve(&self, folder: &Path) {
        self.grant(folder);
        let file: PathBuf = self.config.join(REGISTRY_FILE);
        let path: String = folder.to_str().expect("a unicode path").to_string();
        let entries: Vec<VaultEntry> = vec![VaultEntry { path, name: "notes".to_string() }];
        fs::write(&file, serde_json::to_string(&entries).unwrap()).unwrap();
        let registry: VaultRegistry = VaultRegistry::load(file, self.home.clone(), self.webview_data.clone());
        *self.app.state::<Mutex<VaultRegistry>>().lock().unwrap() = registry;
    }
}

#[cfg(target_os = "macos")]
impl StandIn {
    /// the cookie file, `~/Library/HTTPStorages/<identifier>.binarycookies`
    fn cookie_file(&self) -> &Path {
        &self.cookies[0]
    }

    /// the cookie folder beside the file, `~/Library/HTTPStorages/<identifier>`
    fn cookie_folder(&self) -> &Path {
        &self.cookies[1]
    }

    /// `~/Library/HTTPStorages`, which holds the cookie file and folder
    fn storages(&self) -> &Path {
        self.cookie_file().parent().expect("the folder holding the cookie store")
    }
}

/// the storage file inside a webview profile folder
fn storage(folder: &Path) -> String {
    format!("{}/LocalStorage/localhost.sqlite3", folder.display())
}

/// the database inside the cookie folder
#[cfg(target_os = "macos")]
fn cookie_db(folder: &Path) -> String {
    format!("{}/httpstorages.sqlite", folder.display())
}

/// the folder `up` levels above `folder`
fn above(folder: &Path, up: usize) -> PathBuf {
    folder.ancestors().nth(up).expect("a folder above the webview profile").to_path_buf()
}

fn stand_in() -> StandIn {
    // canonical: plugin-fs matches the path as asked
    let dir: tempfile::TempDir = tempfile::Builder::new().prefix("tendr-fs-scope").tempdir().unwrap();
    let home: PathBuf = dir.path().canonicalize().unwrap().join("home");
    let vault: PathBuf = home.join("notes");
    fs::create_dir_all(vault.join(".tendr")).unwrap();
    fs::create_dir_all(home.join("Documents")).unwrap();
    fs::write(vault.join("a.md"), "a").unwrap();
    fs::write(vault.join(".tendr/settings.json"), "{}").unwrap();
    fs::write(home.join("Documents/secret.md"), "secret").unwrap();
    let home_var: HomeVar = HomeVar::set(&home);
    let app: tauri::App<MockRuntime> = tauri::test::mock_builder()
        .plugin(tauri_plugin_fs::init())
        .invoke_handler(tauri::generate_handler![
            app_lib::fs_ops::write_text_path,
            app_lib::fs_ops::write_binary_path,
            app_lib::fs_ops::create_dir_path,
            app_lib::fs_ops::remove_path,
            app_lib::fs_ops::rename_path,
            app_lib::vault::registry::rename_vault
        ])
        .build(tauri::generate_context!(test = true))
        .unwrap();
    let config: PathBuf = app.path().app_config_dir().unwrap();
    let data: PathBuf = app.path().app_data_dir().unwrap();
    assert!(config.starts_with(&home) && data.starts_with(&home), "the app folders resolve into the stand-in home");
    fs::create_dir_all(&config).unwrap();
    fs::create_dir_all(&data).unwrap();
    fs::write(config.join(REGISTRY_FILE), "[]").unwrap();
    fs::write(data.join("state.json"), "{}").unwrap();
    let profile: Vec<PathBuf> = webview_profile(app.handle()).unwrap();
    assert!(profile.iter().all(|folder| folder.starts_with(&home)), "the webview profile resolves into the stand-in home");
    let cookies: Vec<PathBuf> = cookie_store(app.handle()).unwrap();
    assert!(cookies.iter().all(|path| path.starts_with(&home)), "the cookie store resolves into the stand-in home");
    let webview_data: Vec<PathBuf> = webview_data(app.handle()).unwrap();
    // the registry state the custom commands read: no vault is served until serve_vault
    app.manage(Mutex::new(VaultRegistry::load(config.join(REGISTRY_FILE), home.clone(), webview_data.clone())));
    for folder in &profile {
        fs::create_dir_all(folder.join("LocalStorage")).unwrap();
        fs::write(storage(folder), "storage").unwrap();
        fs::write(folder.join(".salt"), "salt").unwrap();
    }
    match cookies.as_slice() {
        [file, folder] => {
            fs::create_dir_all(folder).unwrap();
            fs::write(file, "cookies").unwrap();
            fs::write(folder.join("httpstorages.sqlite"), "storage").unwrap();
        }
        [] => {}
        other => panic!("the cookie store is a file and a folder, or nothing: {other:?}"),
    }
    let webview: tauri::WebviewWindow<MockRuntime> =
        tauri::WebviewWindowBuilder::new(&app, "main", Default::default()).build().unwrap();
    StandIn { home, vault, config, data, profile, cookies, webview_data, webview, app, _home_var: home_var, _dir: dir }
}

/// ask plugin-fs `cmd` as the main window's webview; Err is the rejection
fn ask_fs(s: &StandIn, cmd: &str, body: InvokeBody, headers: tauri::http::HeaderMap) -> Result<InvokeResponseBody, serde_json::Value> {
    tauri::test::get_ipc_response(
        &s.webview,
        tauri::webview::InvokeRequest {
            cmd: format!("plugin:fs|{cmd}"),
            callback: tauri::ipc::CallbackFn(0),
            error: tauri::ipc::CallbackFn(1),
            url: "tauri://localhost".parse().unwrap(),
            body,
            headers,
            invoke_key: tauri::test::INVOKE_KEY.to_string(),
        },
    )
}

/// plugin-fs readTextFile
fn read_text(s: &StandIn, path: &str) -> Result<String, serde_json::Value> {
    let body: InvokeBody = InvokeBody::Json(serde_json::json!({ "path": path }));
    match ask_fs(s, "read_text_file", body, Default::default())? {
        InvokeResponseBody::Raw(bytes) => Ok(String::from_utf8(bytes).expect("utf-8 text")),
        InvokeResponseBody::Json(json) => panic!("read_text_file answered json: {json}"),
    }
}

/// plugin-fs writeTextFile: the text is the body and the path rides a header, as the JS api sends them
fn write_text(s: &StandIn, path: &str, text: &str) -> Result<(), serde_json::Value> {
    let mut headers: tauri::http::HeaderMap = tauri::http::HeaderMap::new();
    headers.insert("path", tauri::http::HeaderValue::from_str(path).expect("a header-safe path"));
    ask_fs(s, "write_text_file", InvokeBody::Raw(text.as_bytes().to_vec()), headers).map(|_| ())
}

/// plugin-fs rename
fn rename(s: &StandIn, from: &str, to: &str) -> Result<(), serde_json::Value> {
    let body: InvokeBody = InvokeBody::Json(serde_json::json!({ "oldPath": from, "newPath": to }));
    ask_fs(s, "rename", body, Default::default()).map(|_| ())
}

/// plugin-fs remove
fn remove(s: &StandIn, path: &str, recursive: bool) -> Result<(), serde_json::Value> {
    let body: InvokeBody = InvokeBody::Json(serde_json::json!({ "path": path, "options": { "recursive": recursive } }));
    ask_fs(s, "remove", body, Default::default()).map(|_| ())
}

/// ask the app's own command `cmd` as the main window's webview; Err is the rejection
fn ask_app(s: &StandIn, cmd: &str, args: serde_json::Value) -> Result<(), serde_json::Value> {
    ask_app_with(s, cmd, InvokeBody::Json(args), Default::default())
}

/// ask the app's own command `cmd` with `body` and `headers`; Err is the rejection
fn ask_app_with(s: &StandIn, cmd: &str, body: InvokeBody, headers: tauri::http::HeaderMap) -> Result<(), serde_json::Value> {
    tauri::test::get_ipc_response(
        &s.webview,
        tauri::webview::InvokeRequest {
            cmd: cmd.to_string(),
            callback: tauri::ipc::CallbackFn(0),
            error: tauri::ipc::CallbackFn(1),
            url: "tauri://localhost".parse().unwrap(),
            body,
            headers,
            invoke_key: tauri::test::INVOKE_KEY.to_string(),
        },
    )
    .map(|_| ())
}

/// the app's rename_path, which every move, rename and atomic write lands through; an atomic
/// write replaces its file, a move never replaces
fn rename_path(s: &StandIn, from: &str, to: &str, replace: bool) -> Result<(), serde_json::Value> {
    ask_app(s, "rename_path", serde_json::json!({ "from": from, "to": to, "replace": replace }))
}

/// the app's write_text_path, which every save, app state file and new note lands through
fn write_text_path(s: &StandIn, path: &str, text: &str) -> Result<(), serde_json::Value> {
    ask_app(s, "write_text_path", serde_json::json!({ "path": path, "contents": text }))
}

/// the app's write_binary_path, which a media file lands through: the bytes are the body and
/// the path rides a header, percent encoded, as tauri-env sends them
fn write_binary_path(s: &StandIn, path: &str, bytes: &[u8]) -> Result<(), serde_json::Value> {
    let mut headers: tauri::http::HeaderMap = tauri::http::HeaderMap::new();
    let encoded: String = percent_encoding::utf8_percent_encode(path, percent_encoding::NON_ALPHANUMERIC).to_string();
    headers.insert("path", tauri::http::HeaderValue::from_str(&encoded).expect("a percent encoded path"));
    ask_app_with(s, "write_binary_path", InvokeBody::Raw(bytes.to_vec()), headers)
}

/// the app's create_dir_path, recursive as synth-core's writeFiles asks it
fn create_dir_path(s: &StandIn, path: &str) -> Result<(), serde_json::Value> {
    ask_app(s, "create_dir_path", serde_json::json!({ "path": path, "recursive": true }))
}

/// plugin-fs mkdir, recursive
fn mkdir(s: &StandIn, path: &str) -> Result<(), serde_json::Value> {
    let body: InvokeBody = InvokeBody::Json(serde_json::json!({ "path": path, "options": { "recursive": true } }));
    ask_fs(s, "mkdir", body, Default::default()).map(|_| ())
}

/// plugin-fs exists
fn exists(s: &StandIn, path: &str) -> Result<(), serde_json::Value> {
    let body: InvokeBody = InvokeBody::Json(serde_json::json!({ "path": path }));
    ask_fs(s, "exists", body, Default::default()).map(|_| ())
}

/// plugin-fs stat
fn stat(s: &StandIn, path: &str) -> Result<(), serde_json::Value> {
    let body: InvokeBody = InvokeBody::Json(serde_json::json!({ "path": path }));
    ask_fs(s, "stat", body, Default::default()).map(|_| ())
}

/// plugin-fs readDir
fn read_dir(s: &StandIn, path: &str) -> Result<(), serde_json::Value> {
    let body: InvokeBody = InvokeBody::Json(serde_json::json!({ "path": path }));
    ask_fs(s, "read_dir", body, Default::default()).map(|_| ())
}

/// the app's remove_path, which every delete with the rm setting lands through
fn remove_path(s: &StandIn, path: &str, recursive: bool) -> Result<(), serde_json::Value> {
    ask_app(s, "remove_path", serde_json::json!({ "path": path, "recursive": recursive }))
}

/// each protected file with the vault a link to it sits in: the vault list in a vault holding
/// the app config folder, a storage file in a vault holding each profile folder, and a
/// document outside every vault in the stand-in's vault
fn protected_files(s: &StandIn) -> Vec<(PathBuf, PathBuf)> {
    let mut cases: Vec<(PathBuf, PathBuf)> = vec![(above(&s.config, 1), s.config.join(REGISTRY_FILE))];
    for folder in &s.profile {
        cases.push((above(folder, 1), PathBuf::from(storage(folder))));
    }
    cases.push((s.vault.clone(), s.home.join("Documents/secret.md")));
    cases
}

/// each protected folder, a file inside it, and the vault a link to the folder sits in: the
/// app config folder with the vault list, each profile folder with its storage file, and a
/// folder outside every vault with a document
fn protected_folders(s: &StandIn) -> Vec<(PathBuf, PathBuf, String)> {
    let mut cases: Vec<(PathBuf, PathBuf, String)> = vec![(above(&s.config, 1), s.config.clone(), REGISTRY_FILE.to_string())];
    for folder in &s.profile {
        cases.push((above(folder, 1), folder.clone(), "LocalStorage/localhost.sqlite3".to_string()));
    }
    cases.push((s.vault.clone(), s.home.join("Documents"), "secret.md".to_string()));
    cases
}

/// the files a new vault's init writes, relative to the vault, at `pointer` in
/// test/fixtures/new-vault-files.json (src/test/unit/host/new-vault-files.spec.ts checks
/// each list against synth-core's init)
fn new_vault_files(pointer: &str) -> Vec<String> {
    let fixture: serde_json::Value = read_json("test/fixtures/new-vault-files.json");
    let files: Vec<String> = fixture
        .pointer(pointer)
        .and_then(|list| list.as_array())
        .unwrap_or_else(|| panic!("new-vault-files.json has no file list at {pointer}"))
        .iter()
        .map(|file| file.as_str().expect("a relative file path").to_string())
        .collect();
    assert!(!files.is_empty(), "new-vault-files.json lists no file at {pointer}");
    files
}

/// write one file of a new vault as the app's init does (synth-core writeFiles over its
/// atomic writes): make its folder with create_dir_path, probe it, land its text in a temp
/// sibling through write_text_path that rename_path moves over it, then read it back. A
/// binary file rides write_binary_path, guarded the same way
fn init_write(s: &StandIn, rel: &str) -> Result<String, serde_json::Value> {
    init_write_at(s, &s.vault, rel)
}

/// `init_write` into the vault at `vault`, which may not be on disk yet: the create flow
/// lists the new vault inside the picked location before its init writes
fn init_write_at(s: &StandIn, vault: &Path, rel: &str) -> Result<String, serde_json::Value> {
    let path: String = format!("{}/{rel}", vault.display());
    let (folder, name): (&str, &str) = path.rsplit_once('/').expect("a path inside the vault");
    let temp: String = format!("{folder}/.{name}.{UUID}.tmp");
    create_dir_path(s, folder)?;
    exists(s, &path)?;
    write_text_path(s, &temp, rel)?;
    rename_path(s, &temp, &path, true)?;
    read_text(s, &path)
}

// the static capability

#[test]
fn the_static_capability_scopes_plugin_fs_to_no_path() {
    assert_eq!(static_rows(), Vec::<String>::new());
}

#[test]
fn the_webview_cannot_open_the_folder_dialog() {
    // a folder picked through the dialog plugin's own command lands in the runtime fs scope
    let ids: Vec<String> = permission_ids();
    assert!(!ids.iter().any(|id| id == "dialog:allow-open" || id == "dialog:default"), "{ids:?}");
}

#[test]
fn error_the_static_capability_grants_plugin_fs_no_write_and_no_mkdir() {
    // a new path through a symlinked folder misses every deny row: writes and new folders ride
    // the app's write_text_path, write_binary_path and create_dir_path
    let ids: Vec<String> = permission_ids();
    let writes: [&str; 3] = ["fs:allow-write-text-file", "fs:allow-write-file", "fs:allow-mkdir"];
    assert!(!ids.iter().any(|id| writes.contains(&id.as_str()) || id == "fs:default" || id == "fs:write-all"), "{ids:?}");
}

#[test]
fn error_the_static_capability_grants_plugin_fs_no_remove_and_no_rename() {
    // a recursive remove and a folder rename reach past the path the scope checks: both ride
    // the app's remove_path and rename_path
    let ids: Vec<String> = permission_ids();
    assert!(!ids.iter().any(|id| id == "fs:allow-remove" || id == "fs:allow-rename"), "{ids:?}");
}

// write and mkdir: plugin-fs matches a path that does not exist yet as spelled, so a new
// path through a symlinked folder would miss every deny row; it refuses both

#[test]
fn error_plugin_fs_writes_no_file_and_makes_no_folder_through_a_symlinked_folder_into_the_webview_profile() {
    let s: StandIn = stand_in();
    s.list_vault();
    for (i, folder) in s.profile.iter().enumerate() {
        let link: PathBuf = s.vault.join(format!("web{i}"));
        std::os::unix::fs::symlink(folder, &link).unwrap();
        let new: String = format!("{}/planted.db", link.display());
        let sub: String = format!("{}/IndexedDB", link.display());
        assert!(write_text(&s, &new, "planted").is_err(), "wrote {new}");
        assert!(mkdir(&s, &sub).is_err(), "made {sub}");
        assert!(!folder.join("planted.db").exists(), "planted.db landed in {}", folder.display());
        assert!(!folder.join("IndexedDB").exists(), "IndexedDB landed in {}", folder.display());
    }
}

#[test]
fn error_plugin_fs_writes_no_file_and_makes_no_folder_through_a_symlinked_folder_that_leads_outside() {
    let s: StandIn = stand_in();
    s.list_vault();
    std::os::unix::fs::symlink(s.home.join("Documents"), s.vault.join("docs")).unwrap();
    assert!(write_text(&s, &s.vault_path("docs/planted.md"), "planted").is_err(), "wrote through the link");
    assert!(mkdir(&s, &s.vault_path("docs/planted")).is_err(), "made a folder through the link");
    assert!(!s.home.join("Documents/planted.md").exists(), "a file landed outside the vault");
    assert!(!s.home.join("Documents/planted").exists(), "a folder landed outside the vault");
}

// write_text_path, write_binary_path and create_dir_path: the folders on a new path's way
// are resolved, so a symlinked folder never leads it past the vault bounds

#[test]
fn error_the_write_commands_refuse_a_new_path_through_a_symlinked_folder_into_the_webview_profile() {
    let s: StandIn = stand_in();
    // the profile sits outside the served vault, so the link leads outside it
    s.serve_vault();
    for (i, folder) in s.profile.iter().enumerate() {
        let link: PathBuf = s.vault.join(format!("web{i}"));
        std::os::unix::fs::symlink(folder, &link).unwrap();
        let new: String = format!("{}/planted.db", link.display());
        let err: serde_json::Value = write_text_path(&s, &new, "planted").expect_err("wrote through the link");
        assert!(err.to_string().contains("leads outside every listed vault"), "{new} got: {err}");
        let err: serde_json::Value = write_binary_path(&s, &new, &[1, 2]).expect_err("wrote bytes through the link");
        assert!(err.to_string().contains("leads outside every listed vault"), "{new} got: {err}");
        let sub: String = format!("{}/IndexedDB", link.display());
        let err: serde_json::Value = create_dir_path(&s, &sub).expect_err("made a folder through the link");
        assert!(err.to_string().contains("leads outside every listed vault"), "{sub} got: {err}");
        assert!(!folder.join("planted.db").exists() && !folder.join("IndexedDB").exists(), "{}", folder.display());
    }
}

#[test]
fn error_the_write_commands_refuse_a_new_path_through_a_symlinked_folder_that_leads_outside() {
    let s: StandIn = stand_in();
    s.serve_vault();
    std::os::unix::fs::symlink(s.home.join("Documents"), s.vault.join("docs")).unwrap();
    let err: serde_json::Value = write_text_path(&s, &s.vault_path("docs/planted.md"), "planted").expect_err("wrote through the link");
    assert!(err.to_string().contains("leads outside every listed vault"), "got: {err}");
    let err: serde_json::Value = create_dir_path(&s, &s.vault_path("docs/planted")).expect_err("made a folder through the link");
    assert!(err.to_string().contains("leads outside every listed vault"), "got: {err}");
    assert!(!s.home.join("Documents/planted.md").exists() && !s.home.join("Documents/planted").exists());
}

#[test]
fn happy_path_create_dir_path_makes_a_nested_folder_in_a_served_vault() {
    let s: StandIn = stand_in();
    s.serve_vault();
    assert_eq!(create_dir_path(&s, &s.vault_path("box/inner")), Ok(()));
    assert!(s.vault.join("box/inner").is_dir());
}

#[test]
fn happy_path_write_binary_path_writes_a_media_file_in_a_served_vault() {
    let s: StandIn = stand_in();
    s.serve_vault();
    assert_eq!(write_binary_path(&s, &s.vault_path("pic.png"), &[0, 159, 146, 150]), Ok(()));
    assert_eq!(fs::read(s.vault.join("pic.png")).unwrap(), vec![0, 159, 146, 150]);
}

// save a copy outside the vault: the save dialog adds the file it picks to plugin-fs's own
// scope; the test adds it as the dialog does

#[test]
fn happy_path_write_text_path_saves_a_copy_the_save_dialog_granted_outside_every_vault() {
    let s: StandIn = stand_in();
    s.serve_vault();
    let copy: PathBuf = s.home.join("Documents/copy.md");
    s.app.fs_scope().allow_file(&copy).unwrap();
    assert_eq!(write_text_path(&s, &copy.display().to_string(), "copy"), Ok(()));
    assert_eq!(fs::read_to_string(&copy).unwrap(), "copy");
}

#[test]
fn error_write_text_path_refuses_a_path_outside_every_vault_the_save_dialog_never_granted() {
    let s: StandIn = stand_in();
    s.serve_vault();
    s.app.fs_scope().allow_file(s.home.join("Documents/copy.md")).unwrap();
    let secret: String = s.home_path("Documents/secret.md");
    let err: serde_json::Value = write_text_path(&s, &secret, "overwritten").expect_err("wrote an unpicked file");
    assert!(err.to_string().contains("is not inside a listed vault"), "got: {err}");
    assert_eq!(fs::read_to_string(&secret).unwrap(), "secret");
}

#[test]
fn error_write_text_path_never_writes_a_vault_list_or_profile_file_the_save_dialog_granted() {
    let s: StandIn = stand_in();
    let registry: PathBuf = s.config.join(REGISTRY_FILE);
    let files: Vec<PathBuf> = [vec![registry.clone()], s.profile.iter().map(|folder| PathBuf::from(storage(folder))).collect()].concat();
    for file in &files {
        s.app.fs_scope().allow_file(file).unwrap();
        let err: serde_json::Value = write_text_path(&s, &file.display().to_string(), "planted").expect_err("wrote a protected file");
        assert!(err.to_string().contains("is the vault list") || err.to_string().contains("is in the webview profile"), "{file:?} got: {err}");
    }
    assert_eq!(fs::read_to_string(&registry).unwrap(), "[]");
    assert!(s.profile.iter().all(|folder| fs::read_to_string(storage(folder)).unwrap() == "storage"));
}

// remove and rename: plugin-fs refuses both, so no remove or rename reaches what the scope denies

#[test]
fn error_plugin_fs_refuses_to_remove_a_note_in_a_listed_vault() {
    let s: StandIn = stand_in();
    s.list_vault();
    assert!(remove(&s, &s.vault_path("a.md"), false).is_err(), "removed a.md");
    assert!(s.vault.join("a.md").exists());
}

#[test]
fn error_plugin_fs_refuses_to_remove_the_vault_root() {
    let s: StandIn = stand_in();
    s.list_vault();
    assert!(remove(&s, &s.vault.display().to_string(), true).is_err(), "removed the vault");
    assert!(s.vault.join("a.md").exists());
}

#[test]
fn error_plugin_fs_refuses_to_remove_a_folder_holding_the_vault_list() {
    // macOS: a vault at Library/Application Support removes the app config folder
    let s: StandIn = stand_in();
    let support: &Path = s.config.parent().expect("a folder above the app config folder");
    s.grant(support);
    assert!(remove(&s, &s.config.display().to_string(), true).is_err(), "removed {}", s.config.display());
    assert_eq!(fs::read_to_string(s.config.join(REGISTRY_FILE)).unwrap(), "[]");
}

#[test]
fn error_plugin_fs_refuses_to_remove_a_folder_two_above_the_vault_list() {
    // macOS: a vault at Library removes Library/Application Support
    let s: StandIn = stand_in();
    let support: &Path = s.config.parent().expect("a folder above the app config folder");
    s.grant(support.parent().expect("two folders above the app config folder"));
    assert!(remove(&s, &support.display().to_string(), true).is_err(), "removed {}", support.display());
    assert_eq!(fs::read_to_string(s.config.join(REGISTRY_FILE)).unwrap(), "[]");
}

#[test]
fn error_plugin_fs_refuses_to_remove_a_folder_holding_the_webview_profile() {
    let s: StandIn = stand_in();
    for folder in &s.profile {
        s.grant(&above(folder, 2));
        let holder: PathBuf = above(folder, 1);
        assert!(remove(&s, &holder.display().to_string(), true).is_err(), "removed {}", holder.display());
        assert_eq!(fs::read_to_string(storage(folder)).unwrap(), "storage");
    }
}

#[test]
fn error_plugin_fs_refuses_to_rename_a_note_in_a_listed_vault() {
    let s: StandIn = stand_in();
    s.list_vault();
    assert!(rename(&s, &s.vault_path("a.md"), &s.vault_path("b.md")).is_err(), "renamed a.md");
    assert!(s.vault.join("a.md").exists());
}

#[test]
fn error_plugin_fs_refuses_to_move_a_folder_holding_the_vault_list() {
    let s: StandIn = stand_in();
    let support: &Path = s.config.parent().expect("a folder above the app config folder");
    s.grant(support);
    let moved: String = format!("{}/moved", support.display());
    assert!(rename(&s, &s.config.display().to_string(), &moved).is_err(), "moved {}", s.config.display());
    assert_eq!(fs::read_to_string(s.config.join(REGISTRY_FILE)).unwrap(), "[]");
}

#[test]
fn error_plugin_fs_refuses_to_move_a_folder_holding_the_webview_profile() {
    let s: StandIn = stand_in();
    for folder in &s.profile {
        let vault: PathBuf = above(folder, 2);
        s.grant(&vault);
        let holder: PathBuf = above(folder, 1);
        let moved: String = format!("{}/moved", vault.display());
        assert!(rename(&s, &holder.display().to_string(), &moved).is_err(), "moved {}", holder.display());
        assert_eq!(fs::read_to_string(storage(folder)).unwrap(), "storage");
    }
}

#[test]
fn error_plugin_fs_refuses_to_move_a_note_through_a_symlinked_folder_that_leads_outside() {
    let s: StandIn = stand_in();
    s.list_vault();
    std::os::unix::fs::symlink(s.home.join("Documents"), s.vault.join("docs")).unwrap();
    assert!(rename(&s, &s.vault_path("a.md"), &s.vault_path("docs/a.md")).is_err(), "moved a.md out");
    assert!(s.vault.join("a.md").exists());
    assert!(!s.home.join("Documents/a.md").exists(), "a.md landed outside the vault");
}

// outside every vault: refused for read and write

#[test]
fn plugin_fs_refuses_to_read_a_path_under_home_outside_every_vault() {
    let s: StandIn = stand_in();
    s.list_vault();
    let secret: String = s.home_path("Documents/secret.md");
    assert!(read_text(&s, &secret).is_err(), "read {secret}");
}

#[test]
fn plugin_fs_refuses_to_write_a_path_under_home_outside_every_vault() {
    let s: StandIn = stand_in();
    s.list_vault();
    let secret: String = s.home_path("Documents/secret.md");
    let new: String = s.home_path("new.md");
    assert!(write_text(&s, &secret, "overwritten").is_err(), "wrote {secret}");
    assert!(write_text(&s, &new, "new").is_err(), "wrote {new}");
    assert_eq!(fs::read_to_string(&secret).unwrap(), "secret");
    assert!(!Path::new(&new).exists(), "{new} was created");
}

#[test]
fn plugin_fs_refuses_a_vault_before_it_is_listed() {
    let s: StandIn = stand_in();
    assert!(read_text(&s, &s.vault_path("a.md")).is_err());
    assert!(write_text(&s, &s.vault_path("b.md"), "b").is_err());
}

#[test]
fn plugin_fs_refuses_the_app_folders() {
    // the webview keeps no file there: its state files live in each vault's .tendr folder
    let s: StandIn = stand_in();
    s.list_vault();
    let state: String = format!("{}/state.json", s.data.display());
    let config: String = format!("{}/settings.json", s.config.display());
    assert!(read_text(&s, &state).is_err(), "read {state}");
    assert!(write_text(&s, &state, "[]").is_err(), "wrote {state}");
    assert!(write_text(&s, &config, "{}").is_err(), "wrote {config}");
}

// links, `..` and letter case: every op the webview reaches refuses a protected file however
// the path spells it

#[test]
fn edge_case_plugin_fs_refuses_a_dot_dot_path_to_read_list_probe_and_stat() {
    let s: StandIn = stand_in();
    s.list_vault();
    assert_eq!(read_text(&s, &s.vault_path("a.md")), Ok("a".to_string()), "the vault is granted");
    for path in [s.vault_path("../Documents/secret.md"), s.vault_path("../notes/a.md")] {
        assert!(read_text(&s, &path).is_err(), "read {path}");
        assert!(exists(&s, &path).is_err(), "probed {path}");
        assert!(stat(&s, &path).is_err(), "stat {path}");
    }
    let climb: String = s.vault_path("../Documents");
    assert!(read_dir(&s, &climb).is_err(), "listed {climb}");
}

#[test]
fn error_plugin_fs_refuses_to_read_probe_or_stat_a_link_to_the_vault_list_the_profile_or_outside() {
    let s: StandIn = stand_in();
    for (i, (vault, target)) in protected_files(&s).iter().enumerate() {
        s.serve(vault);
        let link: String = format!("{}/link{i}", vault.display());
        std::os::unix::fs::symlink(target, &link).unwrap();
        assert!(read_text(&s, &link).is_err(), "read {link}");
        assert!(exists(&s, &link).is_err(), "probed {link}");
        assert!(stat(&s, &link).is_err(), "stat {link}");
    }
}

#[test]
fn error_plugin_fs_refuses_an_existing_file_through_a_symlinked_folder_to_the_vault_list_the_profile_or_outside() {
    let s: StandIn = stand_in();
    for (i, (vault, folder, file)) in protected_folders(&s).iter().enumerate() {
        s.serve(vault);
        let link: String = format!("{}/link{i}", vault.display());
        std::os::unix::fs::symlink(folder, &link).unwrap();
        let path: String = format!("{link}/{file}");
        assert!(read_text(&s, &path).is_err(), "read {path}");
        assert!(exists(&s, &path).is_err(), "probed {path}");
        assert!(stat(&s, &path).is_err(), "stat {path}");
    }
}

#[test]
fn error_the_write_commands_refuse_a_link_to_the_vault_list_the_profile_or_outside() {
    let s: StandIn = stand_in();
    for (i, (vault, target)) in protected_files(&s).iter().enumerate() {
        s.serve(vault);
        let link: String = format!("{}/link{i}", vault.display());
        std::os::unix::fs::symlink(target, &link).unwrap();
        let before: Vec<u8> = fs::read(target).unwrap();
        assert!(write_text_path(&s, &link, "planted").is_err(), "wrote text through {link}");
        assert!(write_binary_path(&s, &link, &[1, 2]).is_err(), "wrote bytes through {link}");
        assert_eq!(fs::read(target).unwrap(), before, "{} changed", target.display());
    }
}

#[test]
fn error_the_write_commands_refuse_an_existing_file_through_a_symlinked_folder_to_the_vault_list_the_profile_or_outside() {
    let s: StandIn = stand_in();
    for (i, (vault, folder, file)) in protected_folders(&s).iter().enumerate() {
        s.serve(vault);
        let link: String = format!("{}/link{i}", vault.display());
        std::os::unix::fs::symlink(folder, &link).unwrap();
        let path: String = format!("{link}/{file}");
        let before: Vec<u8> = fs::read(folder.join(file)).unwrap();
        assert!(write_text_path(&s, &path, "planted").is_err(), "wrote text to {path}");
        assert!(write_binary_path(&s, &path, &[1, 2]).is_err(), "wrote bytes to {path}");
        assert_eq!(fs::read(folder.join(file)).unwrap(), before, "{path} changed");
    }
}

#[test]
fn error_write_binary_path_refuses_a_new_file_through_a_symlinked_folder_that_leads_outside() {
    let s: StandIn = stand_in();
    s.serve_vault();
    std::os::unix::fs::symlink(s.home.join("Documents"), s.vault.join("docs")).unwrap();
    let err: serde_json::Value = write_binary_path(&s, &s.vault_path("docs/planted.png"), &[1, 2]).expect_err("wrote bytes through the link");
    assert!(err.to_string().contains("leads outside every listed vault"), "got: {err}");
    assert!(!s.home.join("Documents/planted.png").exists());
}

#[test]
fn error_rename_path_and_remove_path_refuse_a_link_to_the_vault_list_the_profile_or_outside() {
    let s: StandIn = stand_in();
    for (i, (vault, target)) in protected_files(&s).iter().enumerate() {
        s.serve(vault);
        let link: String = format!("{}/link{i}", vault.display());
        let moved: String = format!("{}/moved{i}", vault.display());
        std::os::unix::fs::symlink(target, &link).unwrap();
        assert!(rename_path(&s, &link, &moved, false).is_err(), "moved {link}");
        assert!(remove_path(&s, &link, false).is_err(), "deleted {link}");
        assert!(fs::symlink_metadata(&link).is_ok() && target.exists(), "{link} or its target went");
    }
}

#[test]
fn edge_case_rename_path_refuses_a_folder_destination_outside_every_listed_vault() {
    let s: StandIn = stand_in();
    s.serve_vault();
    fs::create_dir(s.vault.join("box")).unwrap();
    fs::write(s.vault.join("box/in.md"), "in").unwrap();
    let to: String = s.home_path("box");
    let err: serde_json::Value = rename_path(&s, &s.vault_path("box"), &to, false).expect_err("moved the folder out");
    assert!(err.to_string().contains("is not inside a listed vault"), "got: {err}");
    assert_eq!(fs::read_to_string(s.vault.join("box/in.md")).unwrap(), "in");
    assert!(!Path::new(&to).exists(), "{to} was created");
}

#[cfg(target_os = "macos")]
#[test]
fn error_plugin_fs_refuses_the_vault_list_and_a_profile_file_spelled_in_another_case() {
    // the disk ignores case, so an existing path resolves to the spelling on disk
    let s: StandIn = stand_in();
    s.grant(&above(&s.config, 1));
    fs::write(above(&s.config, 1).join("plain.md"), "plain").unwrap();
    let plain: String = format!("{}/PLAIN.MD", above(&s.config, 1).display());
    assert_eq!(read_text(&s, &plain), Ok("plain".to_string()), "the disk ignores case");
    let mut paths: Vec<String> = vec![format!("{}/.VAULTS.JSON", s.config.display())];
    for folder in &s.profile {
        s.grant(&above(folder, 1));
        let name: String = folder.file_name().expect("a folder name").to_str().expect("a unicode name").to_uppercase();
        paths.push(format!("{}/{name}/LocalStorage/localhost.sqlite3", above(folder, 1).display()));
    }
    for path in &paths {
        assert!(read_text(&s, path).is_err(), "read {path}");
        assert!(exists(&s, path).is_err(), "probed {path}");
        assert!(stat(&s, path).is_err(), "stat {path}");
    }
}

#[cfg(target_os = "macos")]
#[test]
fn error_rename_path_and_remove_path_refuse_the_webview_profile_spelled_in_another_case() {
    let s: StandIn = stand_in();
    for folder in &s.profile {
        let vault: PathBuf = above(folder, 1);
        s.serve(&vault);
        let name: String = folder.file_name().expect("a folder name").to_str().expect("a unicode name").to_uppercase();
        let moved: String = format!("{}/moved", vault.display());
        for path in [format!("{}/{name}", vault.display()), format!("{}/{name}/LocalStorage/localhost.sqlite3", vault.display())] {
            let err: serde_json::Value = rename_path(&s, &path, &moved, false).expect_err("moved the profile");
            assert!(err.to_string().contains("webview profile"), "{path} got: {err}");
            let err: serde_json::Value = remove_path(&s, &path, true).expect_err("deleted the profile");
            assert!(err.to_string().contains("webview profile"), "{path} got: {err}");
        }
        assert_eq!(fs::read_to_string(storage(folder)).unwrap(), "storage");
    }
}

// the vault list: rust alone writes it, so the webview can never grant itself a folder

#[test]
fn plugin_fs_refuses_the_vault_list() {
    let s: StandIn = stand_in();
    s.list_vault();
    let registry: String = format!("{}/{REGISTRY_FILE}", s.config.display());
    let next: String = format!("{}/{REGISTRY_NEXT}", s.config.display());
    assert!(read_text(&s, &registry).is_err(), "read {registry}");
    assert!(write_text(&s, &registry, "[{\"path\":\"/\",\"name\":\"root\"}]").is_err(), "wrote {registry}");
    assert!(write_text(&s, &next, "[]").is_err(), "wrote {next}");
    assert_eq!(fs::read_to_string(&registry).unwrap(), "[]");
}

#[test]
fn error_plugin_fs_refuses_to_probe_or_stat_the_vault_list() {
    let s: StandIn = stand_in();
    // a vault at the app config folder, and one holding it
    for vault in [s.config.clone(), above(&s.config, 1)] {
        s.grant(&vault);
        for file in [REGISTRY_FILE, REGISTRY_NEXT] {
            let path: String = format!("{}/{file}", s.config.display());
            assert!(exists(&s, &path).is_err(), "probed {path}");
            assert!(stat(&s, &path).is_err(), "stat {path}");
        }
    }
}

#[test]
fn a_vault_granted_at_the_app_config_folder_leaves_the_registry_out_of_scope() {
    // the vault's rows admit the whole folder, so the deny rows keep the vault list out
    let list: Vec<PathBuf> = vec![Path::new(APPCONFIG).join(REGISTRY_FILE), Path::new(APPCONFIG).join(REGISTRY_NEXT)];
    let deny: Vec<String> = deny_rows(&list).expect("unicode paths");
    for file in [REGISTRY_FILE, REGISTRY_NEXT] {
        assert!(granted_on(&deny, &format!("{APPCONFIG}/{file}"), UNIX), "{file} not denied on unix");
        assert!(granted_on(&deny, &format!("{APPCONFIG}/{file}"), WINDOWS), "{file} not denied on windows");
    }
}

#[test]
fn a_vault_at_the_app_config_folder_leaves_the_vault_list_to_rust() {
    let s: StandIn = stand_in();
    s.grant(&s.config);
    let registry: String = format!("{}/{REGISTRY_FILE}", s.config.display());
    let next: String = format!("{}/{REGISTRY_NEXT}", s.config.display());
    assert!(read_text(&s, &registry).is_err(), "read {registry}");
    assert!(write_text(&s, &registry, "[{\"path\":\"/\",\"name\":\"root\"}]").is_err(), "wrote {registry}");
    assert!(write_text(&s, &next, "[]").is_err(), "wrote {next}");
    assert_eq!(fs::read_to_string(&registry).unwrap(), "[]");
    assert!(!Path::new(&next).exists(), "{next} was created");
}

#[test]
fn a_vault_holding_the_app_config_folder_leaves_the_vault_list_to_rust() {
    // macOS: Library/Application Support
    let s: StandIn = stand_in();
    s.grant(s.config.parent().expect("a folder above the app config folder"));
    let registry: String = format!("{}/{REGISTRY_FILE}", s.config.display());
    let next: String = format!("{}/{REGISTRY_NEXT}", s.config.display());
    assert!(read_text(&s, &registry).is_err(), "read {registry}");
    assert!(write_text(&s, &registry, "[{\"path\":\"/\",\"name\":\"root\"}]").is_err(), "wrote {registry}");
    assert!(write_text(&s, &next, "[]").is_err(), "wrote {next}");
    assert_eq!(fs::read_to_string(&registry).unwrap(), "[]");
    assert!(!Path::new(&next).exists(), "{next} was created");
}

#[test]
fn a_vault_two_folders_above_the_app_config_folder_leaves_the_vault_list_to_rust() {
    // macOS: Library
    let s: StandIn = stand_in();
    s.grant(s.config.parent().and_then(Path::parent).expect("two folders above the app config folder"));
    let registry: String = format!("{}/{REGISTRY_FILE}", s.config.display());
    let next: String = format!("{}/{REGISTRY_NEXT}", s.config.display());
    assert!(read_text(&s, &registry).is_err(), "read {registry}");
    assert!(write_text(&s, &registry, "[{\"path\":\"/\",\"name\":\"root\"}]").is_err(), "wrote {registry}");
    assert!(write_text(&s, &next, "[]").is_err(), "wrote {next}");
    assert_eq!(fs::read_to_string(&registry).unwrap(), "[]");
    assert!(!Path::new(&next).exists(), "{next} was created");
}

#[test]
fn edge_case_the_deny_rows_cover_the_vault_list_in_any_letter_case() {
    let list: Vec<PathBuf> = vec![Path::new(APPCONFIG).join(REGISTRY_FILE), Path::new(APPCONFIG).join(REGISTRY_NEXT)];
    let deny: Vec<String> = deny_rows(&list).expect("unicode paths");
    let other_case: String = format!("{HOME}/library/application support/IO.WIKIBONSAI.TENDR/.Vaults.Json.Next");
    for path in [format!("{APPCONFIG}/.VAULTS.JSON"), format!("{APPCONFIG}/.VAULTS.JSON.NEXT"), other_case] {
        assert!(granted_on(&deny, &path, UNIX), "{path} not denied on unix");
        assert!(granted_on(&deny, &path, WINDOWS), "{path} not denied on windows");
    }
    assert!(!granted_on(&deny, &format!("{APPCONFIG}/.VAULTS.JSON.BAK"), UNIX), "a sibling denied");
}

#[cfg(target_os = "macos")]
#[test]
fn error_a_folder_in_another_case_cannot_squat_the_vault_list_save_path() {
    // the disk ignores case, so a folder at .VAULTS.JSON.NEXT sits where every save lands first
    let s: StandIn = stand_in();
    s.serve_vault();
    s.grant(s.config.parent().expect("a folder above the app config folder"));
    let squat: String = format!("{}/.VAULTS.JSON.NEXT", s.config.display());
    assert!(mkdir(&s, &squat).is_err(), "made {squat}");
    assert!(!Path::new(&squat).exists(), "{squat} was created");
    let args: serde_json::Value = serde_json::json!({ "path": s.vault.display().to_string(), "name": "renamed" });
    assert_eq!(ask_app(&s, "rename_vault", args), Ok(()), "the vault list no longer saves");
    assert!(fs::read_to_string(s.config.join(REGISTRY_FILE)).unwrap().contains("renamed"));
}

#[test]
fn a_vault_at_the_app_config_folder_admits_a_sibling_dotfile() {
    // the vault list is denied by its exact paths, not by a dot rule
    let s: StandIn = stand_in();
    s.serve(&s.config);
    let sibling: String = format!("{}/.window-state.json", s.config.display());
    assert_eq!(write_text_path(&s, &sibling, "{}"), Ok(()));
    assert_eq!(read_text(&s, &sibling), Ok("{}".to_string()));
}

// the webview profile: its cookies, storage and caches stay the webview's own, so a vault
// at or above a profile folder still leaves the folder out

#[cfg(target_os = "macos")]
#[test]
fn happy_path_the_webview_profile_on_macos_is_the_webkit_data_store_and_the_app_cache_folder() {
    let s: StandIn = stand_in();
    let webkit: PathBuf = s.home.join("Library/WebKit/io.wikibonsai.tendr");
    let caches: PathBuf = s.home.join("Library/Caches/io.wikibonsai.tendr");
    assert_eq!(s.profile, vec![webkit, caches]);
}

#[cfg(target_os = "linux")]
#[test]
fn happy_path_the_webview_profile_on_linux_is_the_app_local_data_folder() {
    let s: StandIn = stand_in();
    assert_eq!(s.profile, vec![s.home.join(".local/share/io.wikibonsai.tendr")]);
}

#[test]
fn error_the_profile_rows_cover_a_webview_profile_folder_and_everything_inside_it() {
    let folder: String = format!("{HOME}/Library/WebKit/io.wikibonsai.tendr");
    let deny: Vec<String> = profile_rows(&[PathBuf::from(&folder)]).expect("a unicode path");
    for path in [folder.clone(), format!("{folder}/WebsiteData/LocalStorage/localhost.sqlite3")] {
        assert!(granted_on(&deny, &path, UNIX), "{path} not denied on unix");
        assert!(granted_on(&deny, &path, WINDOWS), "{path} not denied on windows");
    }
    assert!(!granted_on(&deny, &format!("{HOME}/Library/WebKit/other/a.md"), UNIX), "a sibling folder denied");
}

#[test]
fn edge_case_the_profile_rows_cover_a_webview_profile_folder_in_any_letter_case() {
    let folder: String = format!("{HOME}/Library/WebKit/io.wikibonsai.tendr");
    let deny: Vec<String> = profile_rows(&[PathBuf::from(&folder)]).expect("a unicode path");
    for path in [format!("{HOME}/Library/WebKit/IO.WIKIBONSAI.TENDR"), format!("{HOME}/library/webkit/Io.Wikibonsai.Tendr/new.db")] {
        assert!(granted_on(&deny, &path, UNIX), "{path} not denied on unix");
        assert!(granted_on(&deny, &path, WINDOWS), "{path} not denied on windows");
    }
    assert!(!granted_on(&deny, &format!("{HOME}/Library/WebKit/IO.WIKIBONSAI.OTHER/a.md"), UNIX), "a sibling folder denied");
}

#[cfg(target_os = "macos")]
#[test]
fn error_plugin_fs_refuses_a_new_file_in_a_webview_profile_folder_spelled_in_another_case() {
    // the disk ignores case, so a new path spelled IO.WIKIBONSAI.TENDR lands in io.wikibonsai.tendr
    let s: StandIn = stand_in();
    for folder in s.profile.iter().chain(std::iter::once(&s.cookies[1])) {
        s.grant(&above(folder, 1));
        let name: String = folder.file_name().expect("a folder name").to_str().expect("a unicode name").to_uppercase();
        let other_case: PathBuf = above(folder, 1).join(name);
        let new: String = format!("{}/new.db", other_case.display());
        let sub: String = format!("{}/IndexedDB", other_case.display());
        assert!(write_text(&s, &new, "planted").is_err(), "wrote {new}");
        assert!(mkdir(&s, &sub).is_err(), "made {sub}");
        assert!(!folder.join("new.db").exists(), "new.db landed in {}", folder.display());
        assert!(!folder.join("IndexedDB").exists(), "IndexedDB landed in {}", folder.display());
    }
}

#[test]
fn edge_case_the_profile_rows_cover_a_dot_name_inside_a_webview_profile_folder() {
    let folder: String = format!("{HOME}/Library/WebKit/io.wikibonsai.tendr");
    let deny: Vec<String> = profile_rows(&[PathBuf::from(&folder)]).expect("a unicode path");
    for path in [format!("{folder}/.salt"), format!("{folder}/.cache/a.db")] {
        assert!(granted_on(&deny, &path, UNIX), "{path} not denied on unix");
        assert!(granted_on(&deny, &path, WINDOWS), "{path} not denied on windows");
    }
}

#[test]
fn happy_path_a_vault_holding_the_webview_profile_reads_and_writes_its_own_notes() {
    let s: StandIn = stand_in();
    for folder in &s.profile {
        let vault: PathBuf = above(folder, 2);
        s.serve(&vault);
        let note: String = format!("{}/note.md", vault.display());
        assert_eq!(write_text_path(&s, &note, "note"), Ok(()));
        assert_eq!(read_text(&s, &note), Ok("note".to_string()));
        assert_eq!(fs::read_to_string(&note).unwrap(), "note");
    }
}

#[test]
fn error_plugin_fs_refuses_the_webview_profile_to_a_vault_at_it() {
    let s: StandIn = stand_in();
    for folder in &s.profile {
        s.grant(folder);
        let file: String = storage(folder);
        assert!(read_text(&s, &file).is_err(), "read {file}");
        assert!(write_text(&s, &file, "planted").is_err(), "wrote {file}");
        assert_eq!(fs::read_to_string(&file).unwrap(), "storage");
    }
}

#[test]
fn error_plugin_fs_refuses_the_webview_profile_to_a_vault_holding_it() {
    let s: StandIn = stand_in();
    for folder in &s.profile {
        s.grant(&above(folder, 1));
        let file: String = storage(folder);
        let new: String = format!("{}/new.db", folder.display());
        assert!(exists(&s, &folder.display().to_string()).is_err(), "probed {}", folder.display());
        assert!(read_text(&s, &file).is_err(), "read {file}");
        assert!(write_text(&s, &file, "planted").is_err(), "wrote {file}");
        assert!(write_text(&s, &new, "planted").is_err(), "wrote {new}");
        assert!(mkdir(&s, &format!("{}/IndexedDB", folder.display())).is_err(), "made a folder in {}", folder.display());
        assert_eq!(fs::read_to_string(&file).unwrap(), "storage");
        assert!(!Path::new(&new).exists(), "{new} was created");
    }
}

#[test]
fn error_plugin_fs_refuses_the_webview_profile_to_a_vault_two_folders_above_it() {
    // macOS: Library; Linux: .local
    let s: StandIn = stand_in();
    for folder in &s.profile {
        s.grant(&above(folder, 2));
        let file: String = storage(folder);
        assert!(read_text(&s, &file).is_err(), "read {file}");
        assert!(write_text(&s, &file, "planted").is_err(), "wrote {file}");
        assert_eq!(fs::read_to_string(&file).unwrap(), "storage");
    }
}

#[test]
fn edge_case_plugin_fs_refuses_a_dot_name_inside_the_webview_profile() {
    let s: StandIn = stand_in();
    for folder in &s.profile {
        s.grant(&above(folder, 1));
        let salt: String = format!("{}/.salt", folder.display());
        let new: String = format!("{}/.new", folder.display());
        assert!(read_text(&s, &salt).is_err(), "read {salt}");
        assert!(write_text(&s, &salt, "planted").is_err(), "wrote {salt}");
        assert!(write_text(&s, &new, "planted").is_err(), "wrote {new}");
        assert_eq!(fs::read_to_string(&salt).unwrap(), "salt");
        assert!(!Path::new(&new).exists(), "{new} was created");
    }
}

// the cookie store: on macOS the system keeps the webview's cookies outside the profile
// folders, in `~/Library/HTTPStorages`, so a vault at or above that folder still leaves
// the app's cookie file and cookie folder out

#[cfg(target_os = "macos")]
#[test]
fn happy_path_the_cookie_store_on_macos_is_the_binarycookies_file_and_the_folder_beside_it() {
    let s: StandIn = stand_in();
    let storages: PathBuf = s.home.join("Library/HTTPStorages");
    assert_eq!(s.cookies, vec![storages.join("io.wikibonsai.tendr.binarycookies"), storages.join("io.wikibonsai.tendr")]);
}

#[cfg(target_os = "linux")]
#[test]
fn happy_path_the_cookie_store_on_linux_is_empty() {
    // the app local data folder holds the cookies, and it is the webview profile
    let s: StandIn = stand_in();
    assert_eq!(s.cookies, Vec::<PathBuf>::new());
}

#[test]
fn happy_path_the_webview_data_is_the_profile_folders_and_the_cookie_store() {
    let s: StandIn = stand_in();
    assert_eq!(s.webview_data, [s.profile.clone(), s.cookies.clone()].concat());
}

#[test]
fn error_the_profile_rows_cover_the_cookie_file_and_the_cookie_folder_with_everything_inside_it() {
    let storages: String = format!("{HOME}/Library/HTTPStorages");
    let file: String = format!("{storages}/io.wikibonsai.tendr.binarycookies");
    let folder: String = format!("{storages}/io.wikibonsai.tendr");
    let deny: Vec<String> = profile_rows(&[PathBuf::from(&file), PathBuf::from(&folder)]).expect("unicode paths");
    for path in [file, folder.clone(), format!("{folder}/httpstorages.sqlite")] {
        assert!(granted_on(&deny, &path, UNIX), "{path} not denied on unix");
        assert!(granted_on(&deny, &path, WINDOWS), "{path} not denied on windows");
    }
    assert!(!granted_on(&deny, &format!("{storages}/other.binarycookies"), UNIX), "another app's cookie file denied");
}

#[cfg(target_os = "macos")]
#[test]
fn happy_path_a_vault_at_http_storages_reads_and_writes_beside_the_cookie_store() {
    let s: StandIn = stand_in();
    s.serve(s.storages());
    let note: String = format!("{}/note.md", s.storages().display());
    assert_eq!(write_text_path(&s, &note, "note"), Ok(()));
    assert_eq!(read_text(&s, &note), Ok("note".to_string()));
}

#[cfg(target_os = "macos")]
#[test]
fn error_plugin_fs_refuses_the_cookie_store_to_a_vault_at_http_storages() {
    let s: StandIn = stand_in();
    s.grant(s.storages());
    cookie_store_refused(&s);
}

#[cfg(target_os = "macos")]
#[test]
fn error_plugin_fs_refuses_the_cookie_store_to_a_vault_holding_http_storages() {
    // Library
    let s: StandIn = stand_in();
    s.grant(&above(s.storages(), 1));
    cookie_store_refused(&s);
}

/// plugin-fs reads, probes and writes neither the cookie file nor anything in the cookie folder
#[cfg(target_os = "macos")]
fn cookie_store_refused(s: &StandIn) {
    let file: String = s.cookie_file().display().to_string();
    let folder: String = s.cookie_folder().display().to_string();
    let db: String = cookie_db(s.cookie_folder());
    let new: String = format!("{folder}/new.db");
    let sub: String = format!("{folder}/sub");
    assert!(read_text(s, &file).is_err(), "read {file}");
    assert!(exists(s, &file).is_err(), "probed {file}");
    assert!(write_text(s, &file, "planted").is_err(), "wrote {file}");
    assert!(exists(s, &folder).is_err(), "probed {folder}");
    assert!(read_text(s, &db).is_err(), "read {db}");
    assert!(write_text(s, &db, "planted").is_err(), "wrote {db}");
    assert!(write_text(s, &new, "planted").is_err(), "wrote {new}");
    assert!(mkdir(s, &sub).is_err(), "made {sub}");
    assert_eq!(fs::read_to_string(&file).unwrap(), "cookies");
    assert_eq!(fs::read_to_string(&db).unwrap(), "storage");
    assert!(!Path::new(&new).exists(), "{new} was created");
    assert!(!Path::new(&sub).exists(), "{sub} was created");
}

#[cfg(target_os = "macos")]
#[test]
fn error_plugin_fs_refuses_to_remove_or_rename_the_cookie_store() {
    let s: StandIn = stand_in();
    s.grant(s.storages());
    let file: String = s.cookie_file().display().to_string();
    let folder: String = s.cookie_folder().display().to_string();
    let moved: String = format!("{}/moved", s.storages().display());
    assert!(remove(&s, &file, false).is_err(), "removed {file}");
    assert!(remove(&s, &folder, true).is_err(), "removed {folder}");
    assert!(rename(&s, &file, &moved).is_err(), "moved {file}");
    assert!(rename(&s, &folder, &moved).is_err(), "moved {folder}");
    assert_eq!(fs::read_to_string(&file).unwrap(), "cookies");
    assert_eq!(fs::read_to_string(cookie_db(s.cookie_folder())).unwrap(), "storage");
}

#[cfg(target_os = "macos")]
#[test]
fn error_remove_path_and_rename_path_refuse_the_cookie_store_to_a_served_vault_at_http_storages() {
    let s: StandIn = stand_in();
    s.serve(s.storages());
    let moved: String = format!("{}/moved", s.storages().display());
    for path in [s.cookie_file(), s.cookie_folder()] {
        let path: String = path.display().to_string();
        let args: serde_json::Value = serde_json::json!({ "path": path, "recursive": true });
        let err: serde_json::Value = ask_app(&s, "remove_path", args).expect_err("deleted the cookie store");
        assert!(err.to_string().contains("webview profile"), "{path} got: {err}");
        let err: serde_json::Value = rename_path(&s, &path, &moved, false).expect_err("moved the cookie store");
        assert!(err.to_string().contains("webview profile"), "{path} got: {err}");
    }
    assert_eq!(fs::read_to_string(s.cookie_file()).unwrap(), "cookies");
    assert_eq!(fs::read_to_string(cookie_db(s.cookie_folder())).unwrap(), "storage");
}

// a listed vault: every file inside it, dotfiles included

#[test]
fn a_listed_vault_opens_to_plugin_fs_reads_and_the_write_commands() {
    let s: StandIn = stand_in();
    s.serve_vault();
    assert_eq!(read_text(&s, &s.vault_path("a.md")), Ok("a".to_string()));
    assert_eq!(write_text_path(&s, &s.vault_path("a.md"), "edited"), Ok(()));
    assert_eq!(write_text_path(&s, &s.vault_path("b.md"), "b"), Ok(()));
    assert_eq!(fs::read_to_string(s.vault.join("a.md")).unwrap(), "edited");
    assert_eq!(fs::read_to_string(s.vault.join("b.md")).unwrap(), "b");
}

#[test]
fn the_app_state_files_in_a_listed_vault_still_work() {
    let s: StandIn = stand_in();
    s.serve_vault();
    let settings: String = s.vault_path(".tendr/settings.json");
    let temp: String = s.vault_path(&format!(".tendr/.settings.json.{UUID}.tmp"));
    assert_eq!(read_text(&s, &settings), Ok("{}".to_string()));
    assert_eq!(write_text_path(&s, &s.vault_path(".tendr/multiplex.json"), "{}"), Ok(()));
    // an atomic write: the temp file beside it, renamed over it
    assert_eq!(write_text_path(&s, &temp, "{\"theme\":\"dark\"}"), Ok(()));
    assert_eq!(rename_path(&s, &temp, &settings, true), Ok(()));
    assert_eq!(fs::read_to_string(s.vault.join(".tendr/settings.json")).unwrap(), "{\"theme\":\"dark\"}");
}

#[test]
fn happy_path_rename_path_moves_a_folder_in_a_served_vault() {
    let s: StandIn = stand_in();
    s.serve_vault();
    fs::create_dir_all(s.vault.join("box/inner")).unwrap();
    fs::write(s.vault.join("box/inner/b.md"), "b").unwrap();
    assert_eq!(rename_path(&s, &s.vault_path("box"), &s.vault_path("crate"), false), Ok(()));
    assert_eq!(read_text(&s, &s.vault_path("crate/inner/b.md")), Ok("b".to_string()));
    assert!(!s.vault.join("box").exists());
}

#[test]
fn happy_path_remove_path_deletes_a_folder_in_a_served_vault() {
    let s: StandIn = stand_in();
    s.serve_vault();
    fs::create_dir_all(s.vault.join("box/inner")).unwrap();
    fs::write(s.vault.join("box/inner/b.md"), "b").unwrap();
    let args: serde_json::Value = serde_json::json!({ "path": s.vault_path("box"), "recursive": true });
    assert_eq!(ask_app(&s, "remove_path", args), Ok(()));
    assert!(!s.vault.join("box").exists());
    assert!(s.vault.join("a.md").exists(), "its sibling stays");
}

#[test]
fn a_new_vault_writes_its_tendr_gitignore_through_write_text_path() {
    // synth-core's init writes it, with a starter or without one
    let s: StandIn = stand_in();
    s.serve_vault();
    let gitignore: String = s.vault_path(".tendr/.gitignore");
    assert_eq!(write_text_path(&s, &gitignore, "*\n"), Ok(()));
    assert_eq!(read_text(&s, &gitignore), Ok("*\n".to_string()));
    assert_eq!(fs::read_to_string(s.vault.join(".tendr/.gitignore")).unwrap(), "*\n");
}

#[test]
fn a_starter_writes_a_gitkeep_into_a_vault_folder_through_write_text_path() {
    let s: StandIn = stand_in();
    s.serve_vault();
    fs::create_dir_all(s.vault.join("daily-note")).unwrap();
    assert_eq!(write_text_path(&s, &s.vault_path("daily-note/.gitkeep"), ""), Ok(()));
    assert_eq!(read_text(&s, &s.vault_path("daily-note/.gitkeep")), Ok(String::new()));
    assert!(s.vault.join("daily-note/.gitkeep").exists(), "daily-note/.gitkeep was not created");
}

#[test]
fn a_listed_vault_opens_its_dotfiles_to_plugin_fs() {
    let s: StandIn = stand_in();
    s.list_vault();
    fs::write(s.vault.join(".env"), "secret").unwrap();
    assert_eq!(read_text(&s, &s.vault_path(".env")), Ok("secret".to_string()));
}

#[test]
fn a_listed_vault_takes_a_gitignore_or_gitkeep_in_any_folder_through_write_text_path() {
    let s: StandIn = stand_in();
    s.serve_vault();
    fs::create_dir_all(s.vault.join(".git")).unwrap();
    fs::create_dir_all(s.vault.join("bonsai")).unwrap();
    assert_eq!(write_text_path(&s, &s.vault_path(".git/.gitkeep"), ""), Ok(()));
    assert_eq!(write_text_path(&s, &s.vault_path(".git/.gitignore"), "*"), Ok(()));
    assert_eq!(write_text_path(&s, &s.vault_path("bonsai/.gitignore"), "*"), Ok(()));
    assert_eq!(fs::read_to_string(s.vault.join("bonsai/.gitignore")).unwrap(), "*");
}

#[test]
fn a_listed_vault_opens_a_dotfile_in_a_folder_to_plugin_fs_reads_and_the_write_commands() {
    let s: StandIn = stand_in();
    s.serve_vault();
    fs::create_dir_all(s.vault.join("notes")).unwrap();
    assert_eq!(write_text_path(&s, &s.vault_path("notes/.env"), "KEY=1"), Ok(()));
    assert_eq!(read_text(&s, &s.vault_path("notes/.env")), Ok("KEY=1".to_string()));
    assert_eq!(fs::read_to_string(s.vault.join("notes/.env")).unwrap(), "KEY=1");
}

#[test]
fn a_listed_vault_opens_its_git_config_to_plugin_fs_reads_and_the_write_commands() {
    let s: StandIn = stand_in();
    s.serve_vault();
    fs::create_dir_all(s.vault.join(".git")).unwrap();
    assert_eq!(write_text_path(&s, &s.vault_path(".git/config"), "[core]"), Ok(()));
    assert_eq!(read_text(&s, &s.vault_path(".git/config")), Ok("[core]".to_string()));
    assert_eq!(fs::read_to_string(s.vault.join(".git/config")).unwrap(), "[core]");
}

#[test]
fn a_listed_vault_opens_a_note_under_nested_dot_folders_to_plugin_fs_reads_and_the_write_commands() {
    let s: StandIn = stand_in();
    s.serve_vault();
    fs::create_dir_all(s.vault.join(".a/.b")).unwrap();
    assert_eq!(write_text_path(&s, &s.vault_path(".a/.b/c.md"), "c"), Ok(()));
    assert_eq!(read_text(&s, &s.vault_path(".a/.b/c.md")), Ok("c".to_string()));
    assert_eq!(fs::read_to_string(s.vault.join(".a/.b/c.md")).unwrap(), "c");
}

// a new vault: every file its init writes, from the lists checked against synth-core's init

#[test]
fn a_fresh_init_writes_every_file_through_the_write_commands() {
    let s: StandIn = stand_in();
    s.serve_vault();
    for rel in new_vault_files("/fresh") {
        assert_eq!(init_write(&s, &rel), Ok(rel.clone()), "{rel}");
    }
}

#[test]
fn a_minima_init_writes_every_file_through_the_write_commands() {
    let s: StandIn = stand_in();
    s.serve_vault();
    for rel in new_vault_files("/starters/minima") {
        assert_eq!(init_write(&s, &rel), Ok(rel.clone()), "{rel}");
    }
}

#[test]
fn an_init_into_a_vault_never_granted_writes_no_file_through_the_write_commands() {
    let s: StandIn = stand_in();
    for rel in [new_vault_files("/fresh"), new_vault_files("/starters/minima")].concat() {
        assert!(init_write(&s, &rel).is_err(), "{rel} was admitted");
        assert!(!s.vault.join(&rel).exists(), "{rel} was created");
    }
}

// a new vault made in the vault picker: listed inside the picked location before its folder is
// on disk, then its init makes the folder and writes every file through the write commands

#[test]
fn happy_path_a_fresh_init_into_a_vault_listed_before_its_folder_exists_writes_every_file() {
    let s: StandIn = stand_in();
    let new: PathBuf = s.home.join("fresh-vault");
    s.serve(&new);
    assert!(!new.exists(), "the listing made the folder");
    for rel in new_vault_files("/fresh") {
        assert_eq!(init_write_at(&s, &new, &rel), Ok(rel.clone()), "{rel}");
    }
    assert!(new.join(".tendr/.gitignore").is_file());
}

#[test]
fn happy_path_a_minima_init_into_a_vault_listed_before_its_folder_exists_writes_every_file() {
    let s: StandIn = stand_in();
    let new: PathBuf = s.home.join("fresh-vault");
    s.serve(&new);
    for rel in new_vault_files("/starters/minima") {
        assert_eq!(init_write_at(&s, &new, &rel), Ok(rel.clone()), "{rel}");
    }
}

#[test]
fn edge_case_a_fresh_init_into_a_listed_vault_named_with_spaces_and_non_ascii_letters_writes_every_file() {
    let s: StandIn = stand_in();
    let new: PathBuf = s.home.join("mes notes été");
    s.serve(&new);
    for rel in new_vault_files("/fresh") {
        assert_eq!(init_write_at(&s, &new, &rel), Ok(rel.clone()), "{rel}");
    }
}

#[test]
fn error_an_init_beside_a_vault_listed_before_its_folder_exists_writes_no_file() {
    let s: StandIn = stand_in();
    s.serve(&s.home.join("fresh-vault"));
    let beside: PathBuf = s.home.join("fresh-vault-2");
    for rel in new_vault_files("/fresh") {
        assert!(init_write_at(&s, &beside, &rel).is_err(), "{rel} was admitted");
    }
    assert!(!beside.exists(), "a folder landed beside the listed vault");
}

// runtime vault grants

#[test]
fn a_granted_vault_inside_a_dot_folder_admits_its_notes() {
    let rows: Vec<String> = vault_rows(&format!("{HOME}/.notes/vault"));
    assert!(granted_on(&rows, &format!("{HOME}/.notes/vault"), UNIX));
    assert!(granted_on(&rows, &format!("{HOME}/.notes/vault/bonsai/a.md"), UNIX));
}

#[test]
fn a_granted_vault_admits_its_tendr_folder() {
    let rows: Vec<String> = vault_rows(&format!("{HOME}/.notes/vault"));
    assert!(granted_on(&rows, &format!("{HOME}/.notes/vault/.tendr"), UNIX));
    assert!(granted_on(&rows, &format!("{HOME}/.notes/vault/.tendr/settings.json"), UNIX));
    assert!(granted_on(&rows, &format!("{HOME}/.notes/vault/.tendr/.settings.json.{UUID}.tmp"), UNIX));
}

#[test]
fn a_granted_vault_admits_a_temp_file_beside_a_note() {
    let rows: Vec<String> = vault_rows(&format!("{HOME}/.notes/vault"));
    assert!(granted_on(&rows, &format!("{HOME}/.notes/vault/bonsai/.a.md.{UUID}.tmp"), UNIX));
}

#[test]
fn a_granted_vault_admits_its_tendr_gitignore() {
    let rows: Vec<String> = vault_rows(&format!("{HOME}/.notes/vault"));
    assert!(granted_on(&rows, &format!("{HOME}/.notes/vault/.tendr/.gitignore"), UNIX));
    assert!(granted_on(&rows, &format!("{HOME}/.notes/vault/.tendr/..gitignore.{UUID}.tmp"), UNIX));
    assert!(granted_on(&rows, &format!("{HOME}/.notes/vault/.tendr/.gitignore"), WINDOWS));
}

#[test]
fn a_granted_vault_admits_a_gitkeep_in_any_folder() {
    let rows: Vec<String> = vault_rows(&format!("{HOME}/.notes/vault"));
    assert!(granted_on(&rows, &format!("{HOME}/.notes/vault/.gitkeep"), UNIX));
    assert!(granted_on(&rows, &format!("{HOME}/.notes/vault/daily-note/.gitkeep"), UNIX));
    assert!(granted_on(&rows, &format!("{HOME}/.notes/vault/bonsai/daily-note/.gitkeep"), UNIX));
    assert!(granted_on(&rows, &format!("{HOME}/.notes/vault/daily-note/..gitkeep.{UUID}.tmp"), UNIX));
    assert!(granted_on(&rows, &format!("{HOME}/.notes/vault/daily-note/.gitkeep"), WINDOWS));
}

#[test]
fn a_granted_vault_outside_home_admits_its_notes() {
    let rows: Vec<String> = vault_rows("/Volumes/x/vault");
    assert!(granted_on(&rows, "/Volumes/x/vault/a.md", UNIX));
    assert!(granted_on(&rows, "/Volumes/x/vault/.tendr/settings.json", UNIX));
}

#[test]
fn a_granted_vault_admits_its_dotfiles_on_unix() {
    let rows: Vec<String> = vault_rows(&format!("{HOME}/vault"));
    assert!(granted_on(&rows, &format!("{HOME}/vault/.git/config"), UNIX));
    assert!(granted_on(&rows, &format!("{HOME}/vault/.env"), UNIX));
    assert!(granted_on(&rows, &format!("{HOME}/vault/.a/.b/c.md"), UNIX));
}

#[test]
fn a_granted_vault_admits_a_gitignore_or_gitkeep_anywhere() {
    let rows: Vec<String> = vault_rows(&format!("{HOME}/vault"));
    assert!(granted_on(&rows, &format!("{HOME}/vault/.gitignore"), UNIX));
    assert!(granted_on(&rows, &format!("{HOME}/vault/bonsai/.gitignore"), UNIX));
    assert!(granted_on(&rows, &format!("{HOME}/vault/.git/.gitignore"), UNIX));
    assert!(granted_on(&rows, &format!("{HOME}/vault/.git/.gitkeep"), UNIX));
    assert!(granted_on(&rows, &format!("{HOME}/vault/.git/hooks/.gitkeep"), UNIX));
}

#[test]
fn a_granted_vault_admits_its_dotfiles_on_windows() {
    let rows: Vec<String> = vault_rows(&format!("{HOME}/vault"));
    assert!(granted_on(&rows, &format!("{HOME}/vault/.git/config"), WINDOWS));
    assert!(granted_on(&rows, &format!("{HOME}/vault/notes/.env"), WINDOWS));
    assert!(granted_on(&rows, &format!("{HOME}/vault/.tendr/settings.json"), WINDOWS));
}

#[test]
fn a_granted_vault_admits_nothing_beside_it() {
    let rows: Vec<String> = vault_rows(&format!("{HOME}/.notes/vault"));
    assert!(!granted_on(&rows, &format!("{HOME}/.notes/other/a.md"), UNIX));
    assert!(!granted_on(&rows, &format!("{HOME}/.notes/vault2/a.md"), UNIX));
    assert!(!granted_on(&rows, &format!("{HOME}/.notes/a.md"), UNIX));
}

#[test]
fn glob_characters_in_a_vault_path_match_only_that_folder() {
    let rows: Vec<String> = vault_rows(&format!("{HOME}/.notes/v[1]*"));
    assert!(granted_on(&rows, &format!("{HOME}/.notes/v[1]*/a.md"), UNIX));
    assert!(!granted_on(&rows, &format!("{HOME}/.notes/v1/a.md"), UNIX));
    assert!(!granted_on(&rows, &format!("{HOME}/.notes/v1x/a.md"), UNIX));
}

// asset protocol: images and pdfs load through asset://, matched against its own scope

#[test]
fn the_static_asset_scope_allows_no_path() {
    let (rows, _): (Vec<String>, bool) = asset_scope(UNIX);
    assert_eq!(rows, Vec::<String>::new());
}

#[test]
fn the_asset_protocol_refuses_a_home_file_outside_every_vault() {
    let s: StandIn = stand_in();
    s.list_vault();
    let photo: String = s.home_path("Documents/photo.png");
    fs::write(&photo, "png").unwrap();
    assert!(!s.app.asset_protocol_scope().is_allowed(&photo), "served {photo}");
}

#[test]
fn the_asset_protocol_refuses_a_vault_before_it_is_listed() {
    let s: StandIn = stand_in();
    fs::write(s.vault.join("img.png"), "png").unwrap();
    assert!(!s.app.asset_protocol_scope().is_allowed(s.vault_path("img.png")));
}

#[test]
fn the_asset_protocol_serves_an_image_in_a_listed_vault() {
    let s: StandIn = stand_in();
    fs::write(s.vault.join("img.png"), "png").unwrap();
    s.list_vault();
    assert!(s.app.asset_protocol_scope().is_allowed(s.vault_path("img.png")));
}

#[test]
fn the_asset_protocol_serves_an_image_in_a_dot_folder_of_a_listed_vault() {
    let s: StandIn = stand_in();
    fs::create_dir_all(s.vault.join(".attachments")).unwrap();
    fs::write(s.vault.join(".attachments/img.png"), "png").unwrap();
    s.list_vault();
    assert!(s.app.asset_protocol_scope().is_allowed(s.vault_path(".attachments/img.png")));
}

#[test]
fn the_asset_protocol_serves_a_pdf_under_nested_dot_folders_of_a_listed_vault() {
    let s: StandIn = stand_in();
    fs::create_dir_all(s.vault.join(".a/.b")).unwrap();
    fs::write(s.vault.join(".a/.b/doc.pdf"), "pdf").unwrap();
    s.list_vault();
    assert!(s.app.asset_protocol_scope().is_allowed(s.vault_path(".a/.b/doc.pdf")));
}

#[test]
fn the_asset_protocol_leaves_the_vault_list_out_of_a_vault_at_the_app_config_folder() {
    let s: StandIn = stand_in();
    s.grant(&s.config);
    let assets: tauri::scope::fs::Scope = s.app.asset_protocol_scope();
    assert!(!assets.is_allowed(s.config.join(REGISTRY_FILE)), "served {REGISTRY_FILE}");
    assert!(!assets.is_allowed(s.config.join(REGISTRY_NEXT)), "served {REGISTRY_NEXT}");
}

#[test]
fn the_asset_protocol_leaves_the_vault_list_out_of_a_vault_holding_the_app_config_folder() {
    // macOS: Library/Application Support
    let s: StandIn = stand_in();
    s.grant(s.config.parent().expect("a folder above the app config folder"));
    let assets: tauri::scope::fs::Scope = s.app.asset_protocol_scope();
    assert!(!assets.is_allowed(s.config.join(REGISTRY_FILE)), "served {REGISTRY_FILE}");
    assert!(!assets.is_allowed(s.config.join(REGISTRY_NEXT)), "served {REGISTRY_NEXT}");
}

#[test]
fn the_asset_protocol_leaves_the_vault_list_out_of_a_vault_two_folders_above_the_app_config_folder() {
    // macOS: Library
    let s: StandIn = stand_in();
    s.grant(s.config.parent().and_then(Path::parent).expect("two folders above the app config folder"));
    let assets: tauri::scope::fs::Scope = s.app.asset_protocol_scope();
    assert!(!assets.is_allowed(s.config.join(REGISTRY_FILE)), "served {REGISTRY_FILE}");
    assert!(!assets.is_allowed(s.config.join(REGISTRY_NEXT)), "served {REGISTRY_NEXT}");
}

#[test]
fn the_asset_protocol_serves_a_sibling_dotfile_of_the_vault_list() {
    // the vault list is forbidden by its exact paths, not by a dot rule
    let s: StandIn = stand_in();
    fs::write(s.config.join(".window-state.json"), "{}").unwrap();
    s.grant(&s.config);
    assert!(s.app.asset_protocol_scope().is_allowed(s.config.join(".window-state.json")));
}

#[test]
fn happy_path_the_asset_protocol_serves_an_image_in_a_vault_holding_the_webview_profile() {
    let s: StandIn = stand_in();
    for folder in &s.profile {
        let vault: PathBuf = above(folder, 2);
        fs::write(vault.join("img.png"), "png").unwrap();
        s.grant(&vault);
        assert!(s.app.asset_protocol_scope().is_allowed(vault.join("img.png")), "refused {}", vault.display());
    }
}

#[test]
fn edge_case_the_asset_protocol_refuses_a_dot_dot_path_that_climbs_out_of_the_vault() {
    let s: StandIn = stand_in();
    s.list_vault();
    fs::write(s.home_path("Documents/photo.png"), "png").unwrap();
    let climb: String = s.vault_path("../Documents/photo.png");
    assert!(!s.app.asset_protocol_scope().is_allowed(&climb), "served {climb}");
}

#[test]
fn error_the_asset_protocol_refuses_a_link_to_the_vault_list_the_profile_or_outside() {
    let s: StandIn = stand_in();
    for (i, (vault, target)) in protected_files(&s).iter().enumerate() {
        s.grant(vault);
        let link: PathBuf = vault.join(format!("link{i}.png"));
        std::os::unix::fs::symlink(target, &link).unwrap();
        assert!(!s.app.asset_protocol_scope().is_allowed(&link), "served {}", link.display());
    }
}

#[cfg(target_os = "macos")]
#[test]
fn error_the_asset_protocol_refuses_the_vault_list_and_a_profile_file_spelled_in_another_case() {
    let s: StandIn = stand_in();
    s.grant(&above(&s.config, 1));
    let assets: tauri::scope::fs::Scope = s.app.asset_protocol_scope();
    let list: String = format!("{}/.VAULTS.JSON", s.config.display());
    assert!(!assets.is_allowed(&list), "served {list}");
    for folder in &s.profile {
        s.grant(&above(folder, 1));
        let name: String = folder.file_name().expect("a folder name").to_str().expect("a unicode name").to_uppercase();
        let file: String = format!("{}/{name}/LocalStorage/localhost.sqlite3", above(folder, 1).display());
        assert!(!s.app.asset_protocol_scope().is_allowed(&file), "served {file}");
    }
}

#[test]
fn error_the_asset_protocol_refuses_the_webview_profile_to_a_vault_at_it() {
    let s: StandIn = stand_in();
    for folder in &s.profile {
        s.grant(folder);
        assert!(!s.app.asset_protocol_scope().is_allowed(storage(folder)), "served {}", storage(folder));
    }
}

#[test]
fn error_the_asset_protocol_refuses_the_webview_profile_to_a_vault_holding_it() {
    let s: StandIn = stand_in();
    for folder in &s.profile {
        s.grant(&above(folder, 1));
        let assets: tauri::scope::fs::Scope = s.app.asset_protocol_scope();
        assert!(!assets.is_allowed(folder), "served {}", folder.display());
        assert!(!assets.is_allowed(storage(folder)), "served {}", storage(folder));
    }
}

#[test]
fn error_the_asset_protocol_refuses_the_webview_profile_to_a_vault_two_folders_above_it() {
    // macOS: Library; Linux: .local
    let s: StandIn = stand_in();
    for folder in &s.profile {
        s.grant(&above(folder, 2));
        assert!(!s.app.asset_protocol_scope().is_allowed(storage(folder)), "served {}", storage(folder));
    }
}

#[test]
fn edge_case_the_asset_protocol_refuses_a_dot_name_inside_the_webview_profile() {
    let s: StandIn = stand_in();
    for folder in &s.profile {
        s.grant(&above(folder, 1));
        let salt: PathBuf = folder.join(".salt");
        assert!(!s.app.asset_protocol_scope().is_allowed(&salt), "served {}", salt.display());
    }
}

#[cfg(target_os = "macos")]
#[test]
fn happy_path_the_asset_protocol_serves_an_image_beside_the_cookie_store() {
    let s: StandIn = stand_in();
    let image: PathBuf = s.storages().join("img.png");
    fs::write(&image, "png").unwrap();
    s.grant(s.storages());
    assert!(s.app.asset_protocol_scope().is_allowed(&image), "refused {}", image.display());
}

#[cfg(target_os = "macos")]
#[test]
fn error_the_asset_protocol_refuses_the_cookie_store_to_a_vault_at_http_storages() {
    let s: StandIn = stand_in();
    s.grant(s.storages());
    cookie_store_not_served(&s);
}

#[cfg(target_os = "macos")]
#[test]
fn error_the_asset_protocol_refuses_the_cookie_store_to_a_vault_holding_http_storages() {
    // Library
    let s: StandIn = stand_in();
    s.grant(&above(s.storages(), 1));
    cookie_store_not_served(&s);
}

/// asset:// serves neither the cookie file, nor the cookie folder, nor anything inside it
#[cfg(target_os = "macos")]
fn cookie_store_not_served(s: &StandIn) {
    let assets: tauri::scope::fs::Scope = s.app.asset_protocol_scope();
    assert!(!assets.is_allowed(s.cookie_file()), "served {}", s.cookie_file().display());
    assert!(!assets.is_allowed(s.cookie_folder()), "served {}", s.cookie_folder().display());
    assert!(!assets.is_allowed(cookie_db(s.cookie_folder())), "served {}", cookie_db(s.cookie_folder()));
}

#[test]
fn a_vault_asset_grant_admits_its_images_and_dotfiles_on_windows() {
    let rows: Vec<String> = asset_grant_rows("/Volumes/x/vault");
    assert!(asset_rows_admit(&rows, "/Volumes/x/vault/img.png", WINDOWS));
    assert!(asset_rows_admit(&rows, "/Volumes/x/vault/.git/config", WINDOWS));
}
