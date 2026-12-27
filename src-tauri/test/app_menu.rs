//! app menu tests: child module of src/app_menu.rs via #[path]. The menu itself needs
//! the main thread, so the tests fire the quit event by hand over a mock app and read
//! what its event loop reports: a close request per window, then the exit. The mock
//! runtime queues a window request only while its loop runs, so each test acts on
//! the loop's ready event.

use super::{close_windows, on_event, QUIT_ID};
use std::sync::{Arc, Mutex};
use tauri::menu::{MenuEvent, MenuId};
use tauri::test::MockRuntime;
use tauri::{AppHandle, Manager, RunEvent, WindowEvent};

type OnReady = Box<dyn FnOnce(&AppHandle<MockRuntime>)>;

/// a mock app showing one window per label
fn app_with(labels: &[&str]) -> tauri::App<MockRuntime> {
    let app: tauri::App<MockRuntime> = tauri::test::mock_builder()
        .build(tauri::test::mock_context(tauri::test::noop_assets()))
        .unwrap();
    for label in labels {
        tauri::WebviewWindowBuilder::new(&app, *label, Default::default()).build().unwrap();
    }
    app
}

/// run the event loop, acting on its ready event, until it exits; the close requests,
/// exit request and exit it saw, in order
fn run_to_exit(app: tauri::App<MockRuntime>, on_ready: OnReady) -> Vec<String> {
    let seen: Arc<Mutex<Vec<String>>> = Arc::new(Mutex::new(Vec::new()));
    let sink: Arc<Mutex<Vec<String>>> = seen.clone();
    let mut on_ready: Option<OnReady> = Some(on_ready);
    app.run(move |app: &AppHandle<MockRuntime>, event: RunEvent| {
        let name: Option<String> = match event {
            RunEvent::Ready => {
                if let Some(act) = on_ready.take() {
                    act(app);
                }
                None
            }
            RunEvent::WindowEvent { label, event: WindowEvent::CloseRequested { .. }, .. } => Some(format!("close requested: {label}")),
            RunEvent::ExitRequested { .. } => Some("exit requested".to_string()),
            RunEvent::Exit => Some("exit".to_string()),
            _ => None,
        };
        if let Some(name) = name {
            sink.lock().unwrap().push(name);
        }
    });
    let result: Vec<String> = seen.lock().unwrap().clone();
    result
}

fn quit() -> MenuEvent {
    MenuEvent { id: MenuId::new(QUIT_ID) }
}

#[test]
fn quit_asks_every_window_to_close_and_the_app_exits_after_the_last_one() {
    let app: tauri::App<MockRuntime> = app_with(&["main", "second"]);
    let seen: Vec<String> = run_to_exit(app, Box::new(|app: &AppHandle<MockRuntime>| on_event(app, quit())));
    let mut closes: Vec<&str> = seen.iter().map(String::as_str).filter(|s| s.starts_with("close requested")).collect();
    closes.sort();
    assert_eq!(closes, ["close requested: main", "close requested: second"]);
    let rest: Vec<&str> = seen.iter().skip(2).map(String::as_str).collect();
    assert_eq!(rest, ["exit requested", "exit"]);
}

#[test]
fn quit_closes_the_window_instead_of_exiting_the_process() {
    // the exit request comes from the window going away, never from the quit item itself
    let app: tauri::App<MockRuntime> = app_with(&["main"]);
    let seen: Vec<String> = run_to_exit(app, Box::new(|app: &AppHandle<MockRuntime>| on_event(app, quit())));
    assert_eq!(seen, ["close requested: main", "exit requested", "exit"]);
}

#[test]
fn another_item_leaves_the_windows_open() {
    let app: tauri::App<MockRuntime> = app_with(&["main"]);
    let seen: Vec<String> = run_to_exit(app, Box::new(|app: &AppHandle<MockRuntime>| {
        on_event(app, MenuEvent { id: MenuId::new("about") });
        // a stray close request would be queued ahead of this destroy
        app.get_webview_window("main").unwrap().destroy().unwrap();
    }));
    assert_eq!(seen, ["exit requested", "exit"]);
}

#[test]
fn a_window_whose_close_request_cannot_be_sent_is_reported_by_label() {
    let app: tauri::App<MockRuntime> = app_with(&["main"]);
    let handle: AppHandle<MockRuntime> = app.handle().clone();
    // the event loop is gone with the app, so the window cannot take a request
    run_to_exit(app, Box::new(|app: &AppHandle<MockRuntime>| {
        app.get_webview_window("main").unwrap().destroy().unwrap();
    }));
    let failures: Vec<String> = close_windows(&handle);
    assert_eq!(failures.len(), 1, "{failures:?}");
    assert!(failures[0].starts_with("could not close window main: "), "{}", failures[0]);
}
