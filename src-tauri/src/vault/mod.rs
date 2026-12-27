//! The vaults: the list the app keeps (registry), what each listed vault opens to the
//! webview (grants), and the bounds the custom commands hold a path to (bounds).

pub(crate) mod bounds;
pub mod grants;
pub mod registry;

use std::path::Path;

/// a folder path as the registry and the webview spell it
fn path_text(path: &Path) -> Result<String, String> {
    path.to_str()
        .map(str::to_string)
        .ok_or_else(|| format!("the folder path {} is not valid unicode", path.display()))
}
