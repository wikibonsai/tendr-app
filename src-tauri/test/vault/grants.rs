//! vault::grants unit tests: child module of src/vault/grants.rs via #[path], so
//! private items stay testable without going pub.

use super::{any_case, deny_rows, grant_capability, grant_denies, grant_vault, profile_rows};
use crate::vault::registry::{REGISTRY_FILE, REGISTRY_NEXT};
use std::fs;
use std::path::{Path, PathBuf};

/// a webview profile folder inside a home, as macOS keeps WKWebView's data store
const PROFILE: &str = "Library/WebKit/io.wikibonsai.tendr";

// the runtime grant

#[test]
fn a_grant_is_a_main_window_capability_scoping_fs_to_the_given_rows() {
    use tauri::ipc::RuntimeCapability;
    use tauri::utils::acl::capability::CapabilityFile;
    let allow: Vec<String> = vec!["/g/a".to_string(), "/g/a/**".to_string()];
    let deny: Vec<String> = vec!["/c/.vaults.json".to_string()];
    let capability = match grant_capability("vault-grant-0", &allow, &deny).build() {
        CapabilityFile::Capability(c) => c,
        _ => panic!("a single capability"),
    };
    let json: serde_json::Value = serde_json::to_value(&capability).unwrap();
    assert_eq!(json["identifier"], "vault-grant-0");
    assert_eq!(json["windows"], serde_json::json!(["main"]));
    assert_eq!(json["permissions"][0]["identifier"], "fs:scope");
    assert_eq!(json["permissions"][0]["allow"], serde_json::json!([{ "path": "/g/a" }, { "path": "/g/a/**" }]));
    assert_eq!(json["permissions"][0]["deny"], serde_json::json!([{ "path": "/c/.vaults.json" }]));
}

#[test]
fn happy_path_a_deny_row_spells_each_letter_in_both_cases_and_escapes_glob_characters() {
    assert_eq!(any_case("/c/v[1]*/.Ab?"), "/[cC]/[vV][[]1[]][*]/.[aA][bB][?]");
    assert_eq!(any_case("/Élodie"), "/[éÉ][lL][oO][dD][iI][eE]");
    // a letter whose other case is more than one character stays as is
    assert_eq!(any_case("ß"), "ß");
}

#[test]
fn edge_case_a_grant_denies_each_vault_list_file_in_any_letter_case_with_glob_characters_escaped() {
    let list: Vec<PathBuf> = vec![PathBuf::from("/c/v[1]*/.vaults.json"), PathBuf::from("/c/v[1]*/.vaults.json.next")];
    assert_eq!(
        deny_rows(&list),
        Ok(vec![
            "/[cC]/[vV][[]1[]][*]/.[vV][aA][uU][lL][tT][sS].[jJ][sS][oO][nN]".to_string(),
            "/[cC]/[vV][[]1[]][*]/.[vV][aA][uU][lL][tT][sS].[jJ][sS][oO][nN].[nN][eE][xX][tT]".to_string(),
        ])
    );
}

#[cfg(unix)]
#[test]
fn edge_case_the_deny_rows_name_a_vault_list_file_as_spelled_and_as_the_disk_spells_it() {
    // plugin-fs matches a path that exists by its real form, so a vault list reached through
    // a symlinked folder is denied under both spellings
    let dir = tempfile::tempdir().unwrap();
    let config = dir.path().join("config");
    fs::create_dir_all(&config).unwrap();
    let link = dir.path().join("link");
    std::os::unix::fs::symlink(&config, &link).unwrap();
    let rows: Vec<String> = deny_rows(&[link.join(REGISTRY_FILE)]).unwrap();
    let real: PathBuf = fs::canonicalize(&config).unwrap().join(REGISTRY_FILE);
    let denies = |path: &Path| rows.iter().any(|row| glob::Pattern::new(row).unwrap().matches_path(path));
    assert!(denies(&link.join(REGISTRY_FILE)), "as spelled: {rows:?}");
    assert!(denies(&real), "as the disk spells it: {rows:?}");
    assert_eq!(rows.len(), 2, "{rows:?}");
}

#[test]
fn edge_case_the_deny_rows_name_a_vault_list_file_once_when_it_is_spelled_as_the_disk_spells_it() {
    let dir = tempfile::tempdir().unwrap();
    let config = dir.path().canonicalize().unwrap().join("config");
    fs::create_dir_all(&config).unwrap();
    let rows: Vec<String> = deny_rows(&[config.join(REGISTRY_FILE), config.join(REGISTRY_NEXT)]).unwrap();
    assert_eq!(rows.len(), 2, "{rows:?}");
}

#[cfg(unix)]
#[test]
fn a_vault_list_file_that_is_not_unicode_is_an_error() {
    use std::ffi::OsStr;
    use std::os::unix::ffi::OsStrExt;
    let list: Vec<PathBuf> = vec![PathBuf::from(OsStr::from_bytes(b"/c/\xff/.vaults.json"))];
    assert!(deny_rows(&list).is_err());
}

#[test]
fn edge_case_a_grant_denies_each_webview_profile_path_in_any_letter_case_with_everything_inside_it() {
    let profile: Vec<PathBuf> = vec![PathBuf::from("/w/v[1]*")];
    assert_eq!(profile_rows(&profile), Ok(vec!["/[wW]/[vV][[]1[]][*]".to_string(), "/[wW]/[vV][[]1[]][*]/**".to_string()]));
}

#[cfg(unix)]
#[test]
fn error_a_webview_profile_folder_that_is_not_unicode_is_an_error() {
    use std::ffi::OsStr;
    use std::os::unix::ffi::OsStrExt;
    let profile: Vec<PathBuf> = vec![PathBuf::from(OsStr::from_bytes(b"/w/\xff/io.wikibonsai.tendr"))];
    assert!(profile_rows(&profile).is_err());
}

// the grant through plugin-fs: a mock app built from this app's own config and capabilities

/// ask plugin-fs, as the main window's webview, whether `path` exists; Err when the scope refuses it
fn fs_exists(webview: &tauri::WebviewWindow<tauri::test::MockRuntime>, path: &str) -> Result<bool, serde_json::Value> {
    tauri::test::get_ipc_response(
        webview,
        tauri::webview::InvokeRequest {
            cmd: "plugin:fs|exists".into(),
            callback: tauri::ipc::CallbackFn(0),
            error: tauri::ipc::CallbackFn(1),
            url: "tauri://localhost".parse().unwrap(),
            body: tauri::ipc::InvokeBody::Json(serde_json::json!({ "path": path })),
            headers: Default::default(),
            invoke_key: tauri::test::INVOKE_KEY.to_string(),
        },
    )
    .map(|body| body.deserialize::<bool>().unwrap())
}

#[cfg(unix)]
#[test]
fn a_granted_vault_opens_to_plugin_fs_dotfiles_included() {
    // plugin-fs matches the path as asked, so the vault path is canonical
    let dir = tempfile::tempdir_in("/tmp").unwrap();
    let vault: PathBuf = dir.path().canonicalize().unwrap().join("vault");
    fs::create_dir_all(vault.join(".tendr")).unwrap();
    fs::write(vault.join("a.md"), "a").unwrap();
    fs::write(vault.join(".env"), "secret").unwrap();
    let app = tauri::test::mock_builder()
        .plugin(tauri_plugin_fs::init())
        .build(tauri::generate_context!(test = true))
        .unwrap();
    let webview = tauri::WebviewWindowBuilder::new(&app, "main", Default::default()).build().unwrap();
    let root: &str = vault.to_str().unwrap();
    assert!(fs_exists(&webview, &format!("{root}/a.md")).is_err(), "admitted before the grant");
    grant_vault(app.handle(), root, &[dir.path().join(REGISTRY_FILE)], &[dir.path().join(PROFILE)]).unwrap();
    assert_eq!(fs_exists(&webview, &format!("{root}/a.md")), Ok(true));
    assert_eq!(fs_exists(&webview, &format!("{root}/.tendr")), Ok(true));
    assert_eq!(fs_exists(&webview, &format!("{root}/.a.md.0b9f2c1e.tmp")), Ok(false));
    assert_eq!(fs_exists(&webview, &format!("{root}/.env")), Ok(true));
}

#[cfg(unix)]
#[test]
fn the_vault_list_and_profile_denies_are_granted_once_per_app() {
    // every plugin-fs call compiles each granted row, so a deny repeated per vault costs every call
    let dir = tempfile::tempdir_in("/tmp").unwrap();
    let app = tauri::test::mock_builder()
        .plugin(tauri_plugin_fs::init())
        .build(tauri::generate_context!(test = true))
        .unwrap();
    let list: Vec<PathBuf> = vec![dir.path().join(REGISTRY_FILE)];
    let profile: Vec<PathBuf> = vec![dir.path().join(PROFILE)];
    assert_eq!(grant_denies(app.handle(), &list, &profile), Ok(true));
    assert_eq!(grant_denies(app.handle(), &list, &profile), Ok(false));
}

#[cfg(unix)]
#[test]
fn edge_case_a_vault_granted_after_another_keeps_the_vault_list_file_inside_it_denied() {
    // plugin-fs matches the path as asked, so the vault paths are canonical
    let dir = tempfile::tempdir_in("/tmp").unwrap();
    let base: PathBuf = dir.path().canonicalize().unwrap();
    let first: PathBuf = base.join("first");
    let second: PathBuf = base.join("second");
    fs::create_dir_all(&first).unwrap();
    fs::create_dir_all(&second).unwrap();
    fs::write(first.join("a.md"), "a").unwrap();
    fs::write(second.join("b.md"), "b").unwrap();
    let list_file: PathBuf = second.join(REGISTRY_FILE);
    fs::write(&list_file, "[]").unwrap();
    let app = tauri::test::mock_builder()
        .plugin(tauri_plugin_fs::init())
        .build(tauri::generate_context!(test = true))
        .unwrap();
    let webview = tauri::WebviewWindowBuilder::new(&app, "main", Default::default()).build().unwrap();
    let list: Vec<PathBuf> = vec![list_file.clone()];
    let profile: Vec<PathBuf> = vec![base.join(PROFILE)];
    grant_vault(app.handle(), first.to_str().unwrap(), &list, &profile).unwrap();
    grant_vault(app.handle(), second.to_str().unwrap(), &list, &profile).unwrap();
    assert_eq!(fs_exists(&webview, first.join("a.md").to_str().unwrap()), Ok(true));
    assert_eq!(fs_exists(&webview, second.join("b.md").to_str().unwrap()), Ok(true));
    assert!(fs_exists(&webview, list_file.to_str().unwrap()).is_err(), "the vault list file opened to the webview");
}

#[cfg(unix)]
#[test]
fn a_vault_list_file_that_is_not_unicode_grants_nothing() {
    use std::ffi::OsStr;
    use std::os::unix::ffi::OsStrExt;
    use tauri::Manager;
    let dir = tempfile::tempdir_in("/tmp").unwrap();
    let vault: PathBuf = dir.path().canonicalize().unwrap().join("vault");
    fs::create_dir_all(&vault).unwrap();
    fs::write(vault.join("a.md"), "a").unwrap();
    let app = tauri::test::mock_builder()
        .plugin(tauri_plugin_fs::init())
        .build(tauri::generate_context!(test = true))
        .unwrap();
    let webview = tauri::WebviewWindowBuilder::new(&app, "main", Default::default()).build().unwrap();
    let root: &str = vault.to_str().unwrap();
    let list: Vec<PathBuf> = vec![PathBuf::from(OsStr::from_bytes(b"/c/\xff/.vaults.json"))];
    assert!(grant_vault(app.handle(), root, &list, &[]).is_err());
    assert!(fs_exists(&webview, &format!("{root}/a.md")).is_err(), "admitted after a failed grant");
    assert!(!app.asset_protocol_scope().is_allowed(format!("{root}/a.md")), "served after a failed grant");
}

#[cfg(unix)]
#[test]
fn error_a_webview_profile_folder_that_is_not_unicode_grants_nothing() {
    use std::ffi::OsStr;
    use std::os::unix::ffi::OsStrExt;
    use tauri::Manager;
    let dir = tempfile::tempdir_in("/tmp").unwrap();
    let vault: PathBuf = dir.path().canonicalize().unwrap().join("vault");
    fs::create_dir_all(&vault).unwrap();
    fs::write(vault.join("a.md"), "a").unwrap();
    let app = tauri::test::mock_builder()
        .plugin(tauri_plugin_fs::init())
        .build(tauri::generate_context!(test = true))
        .unwrap();
    let webview = tauri::WebviewWindowBuilder::new(&app, "main", Default::default()).build().unwrap();
    let root: &str = vault.to_str().unwrap();
    let profile: Vec<PathBuf> = vec![PathBuf::from(OsStr::from_bytes(b"/w/\xff/io.wikibonsai.tendr"))];
    assert!(grant_vault(app.handle(), root, &[dir.path().join(REGISTRY_FILE)], &profile).is_err());
    assert!(fs_exists(&webview, &format!("{root}/a.md")).is_err(), "admitted after a failed grant");
    assert!(!app.asset_protocol_scope().is_allowed(format!("{root}/a.md")), "served after a failed grant");
}
