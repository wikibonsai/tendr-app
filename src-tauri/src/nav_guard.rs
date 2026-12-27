//! Navigation guard: the app window only ever shows the app. Plain links leave
//! through the host shell (`openExternal`), so any navigation to a page outside
//! the app is a missed link handler; it is blocked here and logged.
//!
//! Allowed: the app origin (`tauri://localhost`, `http(s)://tauri.localhost` on
//! Windows), the asset protocol (`asset://localhost`, `http(s)://asset.localhost`)
//! that PDF iframes load from, empty frames (`about:blank`, `about:srcdoc`), and
//! the dev server origin in debug builds. On macOS the check runs for iframes too.

use tauri::plugin::{Builder, TauriPlugin};
use tauri::{Manager, Runtime, Url, Webview};

pub fn init<R: Runtime>() -> TauriPlugin<R> {
    Builder::new("nav-guard")
        .on_navigation(|webview: &Webview<R>, url: &Url| {
            let dev_url: Option<Url> = if cfg!(debug_assertions) {
                webview.app_handle().config().build.dev_url.clone()
            } else {
                None
            };
            let allowed: bool = is_app_url(url, dev_url.as_ref());
            if !allowed {
                eprintln!("[nav-guard] blocked navigation to {url}");
            }
            allowed
        })
        .build()
}

/// true when `url` is one of the app's own pages (see the module doc)
pub fn is_app_url(url: &Url, dev_url: Option<&Url>) -> bool {
    let app_host: bool = url.port().is_none()
        && match url.scheme() {
            "tauri" | "asset" => url.host_str() == Some("localhost"),
            "http" | "https" => matches!(url.host_str(), Some("tauri.localhost" | "asset.localhost")),
            _ => false,
        };
    let empty_frame: bool = url.scheme() == "about" && matches!(url.path(), "blank" | "srcdoc");
    let dev_server: bool = dev_url.is_some_and(|dev| url.origin() == dev.origin());
    app_host || empty_frame || dev_server
}

#[cfg(test)]
mod tests {
    use super::*;

    fn url(s: &str) -> Url {
        Url::parse(s).unwrap()
    }

    fn dev() -> Url {
        url("http://localhost:1420")
    }

    const ALLOWED: &[(&str, &str)] = &[
        ("app origin",                        "tauri://localhost"),
        ("app route with query and fragment", "tauri://localhost/vaults?x=1#y"),
        ("windows app origin",                "http://tauri.localhost/"),
        ("windows app origin over https",     "https://tauri.localhost/"),
        ("asset file (pdf iframe)",           "asset://localhost/%2FUsers%2Fme%2Fvault%2Fa.pdf"),
        ("windows asset file",                "http://asset.localhost/C%3A%2Fvault%2Fa.pdf"),
        ("empty frame",                       "about:blank"),
        ("srcdoc frame",                      "about:srcdoc"),
    ];

    const BLOCKED: &[(&str, &str)] = &[
        ("web page",                       "https://wikibonsai.io"),
        ("plain http page",                "http://example.com/"),
        ("file url",                       "file:///etc/passwd"),
        ("mail link",                      "mailto:someone@example.com"),
        ("javascript url",                 "javascript:alert(1)"),
        ("data url",                       "data:text/html,<script>alert(1)</script>"),
        ("blob url",                       "blob:tauri://localhost/1234"),
        ("EDGE: app scheme, other host",   "tauri://evil.com/"),
        ("EDGE: app host as a prefix",     "http://tauri.localhost.evil.com/"),
        ("EDGE: app host as a subdomain",  "http://evil.tauri.localhost/"),
        ("EDGE: asset scheme, other host", "asset://evil.com/a.pdf"),
        ("EDGE: other about page",         "about:config"),
        ("EDGE: app host with a port",     "tauri://localhost:8080/"),
        ("EDGE: localhost on another port", "http://localhost:1421/"),
        ("EDGE: dev port on another host", "http://127.0.0.1:1420/"),
        ("EDGE: dev host over https",      "https://localhost:1420/"),
    ];

    #[test]
    fn allows_the_app_its_assets_and_empty_frames() {
        for (name, u) in ALLOWED {
            assert!(is_app_url(&url(u), None), "{name}: {u} should be allowed");
        }
    }

    #[test]
    fn allows_the_dev_server_origin_when_one_is_given() {
        assert!(is_app_url(&url("http://localhost:1420/"), Some(&dev())));
        assert!(is_app_url(&url("http://localhost:1420/vaults?x=1"), Some(&dev())));
    }

    #[test]
    fn blocks_everything_else() {
        for (name, u) in BLOCKED {
            assert!(!is_app_url(&url(u), Some(&dev())), "{name}: {u} should be blocked");
        }
    }

    #[test]
    fn blocks_the_dev_server_origin_without_a_dev_url() {
        // release builds pass no dev url: a page on that port is just a local web page
        assert!(!is_app_url(&url("http://localhost:1420/"), None));
    }
}
