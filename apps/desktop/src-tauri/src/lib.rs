//! The Inspa desktop shell (#1462, #1466; design in the desktop-shell decision record).
//!
//! The shell does four things and nothing else:
//! 1. starts `inspa desktop --json --no-open` with the bundled Node (launcher.rs), off the main thread, and reads
//!    `{url, token, pid}`;
//! 2. opens one window on that loopback URL. The page comes from the Node server, so the server's own
//!    Host/Origin guard (packages/cli/src/guard.ts) works exactly as in a browser and the token stays in Rust;
//! 3. keeps the window on loopback: other http(s) links, and every `target="_blank"` link, go to the
//!    default browser instead;
//! 4. owns every process the app starts (procs.rs, lifecycle.rs): quitting stops the launcher off the main thread
//!    with a deadline, a launcher that dies is noticed and what it started is swept, and the next start sweeps
//!    what a crashed run left behind.
//!
//! The page gets four native permissions, the folder dialog (`dialog:allow-open`), Check in Chrome
//! (`open_in_chrome`, chrome.rs, #224), system notifications (`notify`, notify.rs, #961) and updates (`update_check`,
//! `update_install`), and only on the launcher's own origin (a capability added at run time with the exact port).
//!
//! A release built with an updater key also checks for updates (updater.rs, #129); without one it never does.

pub mod chrome;
pub mod cli_shim;
pub mod deep_link;
pub mod launcher;
pub mod lifecycle;
pub mod notify;
pub mod page_recovery;
pub mod procs;
#[cfg(target_os = "macos")]
mod quit_hook;
#[cfg(feature = "smoke")]
mod smoke;
pub mod system;
pub mod update_config;
pub mod update_state;
mod updater;
pub mod window_place;
#[cfg(windows)]
mod winjob;

use lifecycle::{Action, Event, Lifecycle, State};
use std::process::Stdio;
use std::sync::atomic::{AtomicBool, AtomicI32, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use tauri::ipc::CapabilityBuilder;
use tauri::webview::{NewWindowResponse, WebviewWindowBuilder};
use tauri::window::Color;
use tauri::{AppHandle, LogicalPosition, LogicalSize, Manager, PhysicalPosition, Position, RunEvent, Theme, WebviewUrl, WebviewWindow};
use tauri_plugin_deep_link::DeepLinkExt;
use tauri_plugin_dialog::{DialogExt, MessageDialogButtons, MessageDialogKind};
use tauri_plugin_notification::NotificationExt;
use tauri_plugin_opener::OpenerExt;
use tauri_plugin_window_state::{AppHandleExt, StateFlags};

const START_TIMEOUT: Duration = Duration::from_secs(30);

/// What is kept of the window (tauri-plugin-window-state); window_place.rs says where it opens.
const KEPT: StateFlags = StateFlags::SIZE.union(StateFlags::POSITION).union(StateFlags::MAXIMIZED);

struct Shell {
    life: Mutex<Lifecycle>,
    launcher: Mutex<Option<Arc<launcher::Launcher>>>,
    run: Option<procs::RunDir>,
    exit_code: AtomicI32,
    started_at: Instant,
    /// An `inspa://` link that arrived before the window was there (#1669): the window opens on it.
    pending_link: Mutex<Option<deep_link::PullLink>>,
    link_limit: Mutex<deep_link::RateLimit>,
    /// Set when an installed update asked to restart: the next exit starts the app again instead (#129).
    relaunch: AtomicBool,
    /// Set while the Windows installer is about to open: the launcher is stopped on purpose, so its exit is no crash.
    updating: AtomicBool,
    /// The tags of the notifications shown (#961), so a click finds its place in the editor again.
    shown: Mutex<notify::Shown>,
    /// The web view's process ending (page_recovery.rs), and the page that was open last.
    deaths: Mutex<page_recovery::Deaths>,
    page: Mutex<Option<url::Url>>,
    /// Set while a window whose web view is gone is being replaced: closing it is no quit.
    replacing: AtomicBool,
    /// The launcher's origin has its capability: a replaced window needs no second one.
    granted: AtomicBool,
}

/// An `inspa://` link (#1669), from a launch or while running. It is checked (deep_link.rs) and only then turned into
/// the launcher page's address, where the confirmation is shown; nothing is cloned or run from here.
fn on_link(app: &AppHandle, raw: &str) {
    let shell = app.state::<Shell>();
    if !shell.link_limit.lock().unwrap().allow(raw, Instant::now()) {
        eprintln!("[shell] inspa:// link dropped: too many links at once");
        return;
    }
    let link = match deep_link::parse(raw) {
        Ok(link) => link,
        Err(refusal) => {
            eprintln!("[shell] inspa:// link refused: {refusal}");
            #[cfg(feature = "smoke")]
            smoke::refused(&refusal.0);
            app.dialog().message(refusal.0).title("Inspa").kind(MessageDialogKind::Warning).show(|_| {});
            return;
        }
    };
    eprintln!("[shell] inspa:// link for {}/{} accepted; the confirmation decides", link.owner, link.repo);
    let launcher_url = shell.launcher.lock().unwrap().as_ref().and_then(|l| l.info.url.parse::<url::Url>().ok());
    match (app.get_webview_window("main"), launcher_url) {
        (Some(w), Some(base)) => {
            let to = link.launcher_url(&base);
            let _ = w.show();
            let _ = w.unminimize();
            let _ = w.set_focus();
            if let Err(e) = w.navigate(to) {
                eprintln!("[shell] could not show the link's pull request: {e}");
            }
        }
        // Not started yet: the window opens on it.
        _ => *shell.pending_link.lock().unwrap() = Some(link),
    }
}

/// Open a non-loopback http(s) URL in the default browser. Anything else (file:, javascript:, custom
/// schemes) is dropped.
fn open_outside(app: &AppHandle, url: &url::Url) {
    if matches!(url.scheme(), "http" | "https") {
        #[cfg(feature = "smoke")]
        if smoke::outside(app, url) {
            return;
        }
        if let Err(e) = app.opener().open_url(url.as_str(), None::<&str>) {
            eprintln!("[shell] could not open {url} in the browser: {e}");
        }
    }
}

/// Check in Chrome (#224): open frame addresses in the person's Chrome (else Chromium, else the default browser).
/// chrome.rs decides which addresses may go; nothing reaches a shell. Answers
/// `{ opened: "chrome" | "chromium" | "default-browser" | null, refused: [{ url, reason }] }`; `opened` is null when
/// nothing was opened. Granted only on the launcher's origin (`open_window`).
#[tauri::command(async)]
fn open_in_chrome(app: AppHandle, urls: Vec<String>) -> serde_json::Value {
    let launcher_port = app.state::<Shell>().launcher.lock().unwrap().as_ref().and_then(|l| l.info.url.parse::<url::Url>().ok()).and_then(|u| u.port_or_known_default());
    let checked = chrome::check(&urls, launcher_port);
    let mut refused: Vec<serde_json::Value> = checked.refused.iter().map(|r| serde_json::json!({ "url": r.url, "reason": r.reason })).collect();
    let mut opened = None;
    if !checked.accepted.is_empty() {
        let os = chrome::Os::current();
        if let Some(found) = chrome::find(os, &|k: &str| std::env::var(k).ok(), &|p: &std::path::Path| p.exists()) {
            let mut cmd = chrome::command(os, &found, &checked.accepted);
            cmd.stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null());
            match cmd.spawn() {
                Ok(mut child) => {
                    eprintln!("[shell] opened {} frame(s) in {}", checked.accepted.len(), found.browser.as_str());
                    // Reaped off this thread: `open` returns at once, but a browser started here may run for hours.
                    std::thread::spawn(move || {
                        let _ = child.wait();
                    });
                    opened = Some(found.browser.as_str());
                }
                Err(e) => eprintln!("[shell] could not start {}: {e}; using the default browser", found.path.display()),
            }
        }
        if opened.is_none() {
            for url in &checked.accepted {
                match app.opener().open_url(url.as_str(), None::<&str>) {
                    Ok(()) => opened = Some("default-browser"),
                    Err(e) => {
                        eprintln!("[shell] could not open {url} in the browser: {e}");
                        refused.push(serde_json::json!({ "url": url.as_str(), "reason": "the default browser could not open it" }));
                    }
                }
            }
        }
    }
    serde_json::json!({ "opened": opened, "refused": refused })
}

/// SF-9 (#961): the editor's `notify` host command. Shows a native notification; notify.rs checks the note first.
/// A click on it is reported by [`on_notification_click`]. Granted only on the launcher's origin (`open_window`).
#[tauri::command]
fn notify(app: AppHandle, title: String, body: String, tag: String) -> Result<(), String> {
    let note = notify::check(&title, &body, &tag).map_err(str::to_string)?;
    let id = app.state::<Shell>().shown.lock().unwrap().id_for(&note.tag);
    let mut builder = app.notification().builder().id(id).title(&note.title);
    if !note.body.is_empty() {
        builder = builder.body(&note.body);
    }
    builder.show().map_err(|e| {
        eprintln!("[shell] could not show a notification: {e}");
        "the system could not show the notification".to_string()
    })
}

/// A click on a notification this run showed: the window comes forward, then the page is told which one
/// (`window.__inspaNotificationClick(tag)`, notify.rs), so the editor returns to its place.
fn on_notification_click(app: &AppHandle, id: i32) {
    let tag = app.state::<Shell>().shown.lock().unwrap().tag_of(id).map(str::to_string);
    let Some(w) = app.get_webview_window("main") else { return };
    let _ = w.show();
    let _ = w.unminimize();
    let _ = w.set_focus();
    if let Some(tag) = tag {
        if let Err(e) = w.eval(notify::click_script(&tag)) {
            eprintln!("[shell] could not hand a notification click to the page: {e}");
        }
    }
}

/// The page asks whether there is a newer Inspa (updater.rs). What comes of it reaches the page as it happens.
#[tauri::command]
fn update_check(app: AppHandle) {
    std::thread::spawn(move || updater::check(&app));
}

/// The person pressed "Restart and update".
#[tauri::command]
fn update_install(app: AppHandle) {
    std::thread::spawn(move || updater::install(&app));
}

/// Feed one event to the lifecycle and perform what it says. Returns true when an exit request must be prevented.
/// Safe from any thread; nothing here blocks.
fn dispatch(app: &AppHandle, event: Event) -> bool {
    let shell = app.state::<Shell>();
    let actions = {
        let mut life = shell.life.lock().unwrap();
        let from = life.state();
        let label = format!("{event:?}");
        let actions = life.on(event);
        if !actions.is_empty() || from != life.state() {
            eprintln!("[shell] {label}: {from:?} -> {:?} {actions:?}", life.state());
        }
        actions
    };
    let mut prevent = false;
    for action in actions {
        match action {
            Action::PreventExit => prevent = true,
            Action::OpenWindow => {
                let h = app.clone();
                let _ = app.run_on_main_thread(move || {
                    if let Err(e) = open_window(&h) {
                        eprintln!("[shell] could not open the window: {e}");
                        let _ = h.exit(1);
                    }
                });
            }
            Action::HideWindow => {
                remember_window(app);
                if let Some(w) = app.get_webview_window("main") {
                    let _ = w.hide();
                }
            }
            Action::Terminate => {
                if let Some(l) = shell.launcher.lock().unwrap().as_ref() {
                    eprintln!("[shell] stopping launcher pid {}", l.pid());
                    l.terminate();
                }
            }
            Action::ArmDeadline => {
                let h = app.clone();
                std::thread::spawn(move || {
                    std::thread::sleep(Duration::from_millis(lifecycle::STOP_GRACE_MS));
                    dispatch(&h, Event::StopDeadline);
                });
            }
            Action::KillLauncher => {
                if let Some(l) = shell.launcher.lock().unwrap().as_ref() {
                    eprintln!("[shell] killing launcher pid {} and its process group", l.pid());
                    l.kill();
                }
            }
            Action::Sweep(grace_ms) => {
                let h = app.clone();
                let dir = shell.run.clone();
                std::thread::spawn(move || {
                    if let Some(dir) = dir {
                        let t = Instant::now();
                        let r = dir.sweep(Duration::from_millis(grace_ms));
                        eprintln!("[shell] swept in {} ms: signalled {:?}, killed {:?}, unproven {:?}", t.elapsed().as_millis(), r.signalled, r.killed, r.unproven);
                        if !r.unproven.is_empty() {
                            // Not proven to be the app's, so not stopped: say so where the person is looking.
                            if let Some(w) = h.get_webview_window("main") {
                                let list = serde_json::to_string(&r.unproven.join(", ")).unwrap_or_default();
                                let _ = w.eval(format!("(() => {{ const p = document.createElement('p'); p.setAttribute('role','status'); p.textContent = 'These may still be running: ' + {list} + '. Inspa could not confirm they are its own, so it left them alone.'; (document.querySelector('[role=alert]') || document.body).append(p); }})();"));
                            }
                        }
                    }
                    dispatch(&h, Event::Swept);
                });
            }
            Action::ShowStartError(msg) => {
                shell.exit_code.store(1, Ordering::SeqCst);
                let h = app.clone();
                app.dialog()
                    .message(format!("Inspa could not start.\n\n{msg}"))
                    .title("Inspa")
                    .kind(MessageDialogKind::Error)
                    .show(move |_| h.exit(1));
            }
            Action::ShowDied(how) => {
                #[cfg(feature = "smoke")]
                smoke::died(app);
                match app.get_webview_window("main") {
                    // In the window, not a modal dialog: Cmd-Q and an AppleEvent quit keep working.
                    Some(w) => {
                        let _ = w.show();
                        let _ = w.eval(died_page(&how));
                    }
                    None => {
                        let h = app.clone();
                        app.dialog()
                            .message(format!("Inspa stopped unexpectedly: {how}."))
                            .title("Inspa stopped")
                            .kind(MessageDialogKind::Error)
                            .buttons(MessageDialogButtons::OkCancelCustom("Restart".into(), "Quit".into()))
                            .show(move |restart| if restart { dispatch(&h, Event::Restart); } else { h.exit(0); });
                    }
                }
            }
            Action::Relaunch => {
                eprintln!("[shell] restarting");
                if let Some(dir) = &shell.run {
                    dir.remove();
                }
                tauri_plugin_single_instance::destroy(app);
                app.restart();
            }
            Action::Exit => {
                if let Some(dir) = &shell.run {
                    if procs::read_records(&dir.path).is_empty() {
                        dir.remove();
                    }
                }
                if shell.relaunch.load(Ordering::SeqCst) {
                    eprintln!("[shell] restarting on the installed update");
                    tauri_plugin_single_instance::destroy(app);
                    app.restart();
                }
                eprintln!("[shell] exiting {} ms after start", shell.started_at.elapsed().as_millis());
                // A system quit (Cmd-Q, AppleEvent, logout) is waiting for our answer: let it go ahead, so AppKit
                // terminates the app and the quit (or the logout) succeeds. Otherwise exit by ourselves.
                #[cfg(target_os = "macos")]
                if quit_hook::reply() {
                    eprintln!("[shell] answered the pending terminate: go ahead");
                    return prevent;
                }
                app.exit(shell.exit_code.load(Ordering::SeqCst));
            }
        }
    }
    prevent
}

/// The web view's process ended: load the page again, once, or ask (page_recovery.rs). The launcher and everything it
/// runs go on.
fn page_died(app: &AppHandle, replace_window: bool) {
    let shell = app.state::<Shell>();
    let state = shell.life.lock().unwrap().state();
    if state != State::Running {
        eprintln!("[shell] the window's page process ended while {state:?}");
        return;
    }
    let (next, count) = {
        let mut deaths = shell.deaths.lock().unwrap();
        (deaths.died(Instant::now()), deaths.count())
    };
    eprintln!("[shell] the window's page process ended ({count} so far): {next:?}");
    // For the report the page writes (packages/cli, the setup `about`).
    if let Some(run) = &shell.run {
        if let Err(e) = std::fs::write(run.path.join("page-stops"), count.to_string()) {
            eprintln!("[shell] could not note that the page stopped: {e}");
        }
    }
    let plain = page_recovery::address(cfg!(windows)).parse::<url::Url>().ok();
    let launcher_url = shell.launcher.lock().unwrap().as_ref().and_then(|l| l.info.url.parse::<url::Url>().ok());
    let open = shell.page.lock().unwrap().clone().or(launcher_url);
    let to = match next {
        page_recovery::Next::Reload => open,
        page_recovery::Next::Ask => plain,
    };
    let Some(to) = to else { return };
    if replace_window {
        replace_dead_window(app, to);
    } else if let Some(w) = app.get_webview_window("main") {
        if let Err(e) = w.navigate(to) {
            eprintln!("[shell] could not load the page again: {e}");
        }
        let _ = w.set_focus();
    }
}

/// WebView2's browser process is gone, and the window's web view with it: only a new window helps.
fn replace_dead_window(app: &AppHandle, to: url::Url) {
    let Some(window) = app.get_webview_window("main") else { return };
    app.state::<Shell>().replacing.store(true, Ordering::SeqCst);
    remember_window(app);
    if let Err(e) = window.destroy() {
        app.state::<Shell>().replacing.store(false, Ordering::SeqCst);
        eprintln!("[shell] could not close the dead window: {e}");
        return;
    }
    let app = app.clone();
    std::thread::spawn(move || {
        // The label is free once the old window is gone.
        for _ in 0..200 {
            if app.get_webview_window("main").is_none() {
                break;
            }
            std::thread::sleep(Duration::from_millis(25));
        }
        let h = app.clone();
        let _ = app.run_on_main_thread(move || {
            let opened = open_window(&h).and_then(|()| match h.get_webview_window("main") {
                Some(w) => w.navigate(to).and_then(|()| w.set_focus()),
                None => Ok(()),
            });
            h.state::<Shell>().replacing.store(false, Ordering::SeqCst);
            if let Err(e) = opened {
                eprintln!("[shell] could not open a new window: {e}");
                h.exit(1);
            }
        });
    });
}

/// A button of the plain page.
fn plain_page_pressed(app: &AppHandle, press: page_recovery::Press) {
    let shell = app.state::<Shell>();
    match press {
        page_recovery::Press::Reload => {
            let launcher_url = shell.launcher.lock().unwrap().as_ref().and_then(|l| l.info.url.parse::<url::Url>().ok());
            let open = shell.page.lock().unwrap().clone().or(launcher_url);
            let h = app.clone();
            // Off the navigation handler, which is still answering.
            std::thread::spawn(move || {
                if let (Some(to), Some(w)) = (open, h.get_webview_window("main")) {
                    if let Err(e) = w.navigate(to) {
                        eprintln!("[shell] could not load the page again: {e}");
                    }
                }
            });
        }
        page_recovery::Press::Report => {
            let count = shell.deaths.lock().unwrap().count();
            let system = format!("{} ({})", std::env::consts::OS, std::env::consts::ARCH);
            let url = page_recovery::report_url(&app.package_info().version.to_string(), &system, count);
            if let Ok(url) = url.parse() {
                open_outside(app, &url);
            }
        }
    }
}

/// Windows: WebView2 says when one of its processes ends. A page's process: load it again. The browser process: the
/// whole web view is gone. The others (GPU, utility) it restarts by itself.
#[cfg(windows)]
fn watch_page_process(window: &WebviewWindow) -> tauri::Result<()> {
    use webview2_com::Microsoft::Web::WebView2::Win32::{COREWEBVIEW2_PROCESS_FAILED_KIND, COREWEBVIEW2_PROCESS_FAILED_KIND_BROWSER_PROCESS_EXITED, COREWEBVIEW2_PROCESS_FAILED_KIND_RENDER_PROCESS_EXITED};
    let app = window.app_handle().clone();
    window.with_webview(move |webview| {
        let handler = webview2_com::ProcessFailedEventHandler::create(Box::new(move |_, args| {
            let Some(args) = args else { return Ok(()) };
            let mut kind = COREWEBVIEW2_PROCESS_FAILED_KIND::default();
            unsafe { args.ProcessFailedKind(&mut kind) }?;
            let gone = kind == COREWEBVIEW2_PROCESS_FAILED_KIND_BROWSER_PROCESS_EXITED;
            if gone || kind == COREWEBVIEW2_PROCESS_FAILED_KIND_RENDER_PROCESS_EXITED {
                let app = app.clone();
                // Not from inside WebView2's own callback.
                std::thread::spawn(move || {
                    let h = app.clone();
                    let _ = app.run_on_main_thread(move || page_died(&h, gone));
                });
            }
            Ok(())
        }));
        let mut token = 0;
        let added = unsafe { webview.controller().CoreWebView2().and_then(|core| core.add_ProcessFailed(&handler, &mut token)) };
        if let Err(e) = added {
            eprintln!("[shell] a dead page will not be loaded again: {e}");
        }
    })
}

/// Write the window's place now: the plugin also does on exit, which the Windows installer and a system that ends the
/// app don't always wait for.
fn remember_window(app: &AppHandle) {
    let h = app.clone();
    // On the main thread, where the plugin's own window events run.
    let _ = app.run_on_main_thread(move || {
        if let Err(e) = h.save_window_state(KEPT) {
            eprintln!("[shell] could not save where the window is: {e}");
        }
    });
}

/// Put the built, still hidden window where it was left, on the screens there are now (window_place.rs). True when it
/// did. The page has no part in this: no capability names the window-state plugin.
fn restore_window(app: &AppHandle, window: &WebviewWindow) -> bool {
    let Ok(folder) = app.path().app_config_dir() else { return false };
    let Some(saved) = std::fs::read_to_string(folder.join(app.filename())).ok().and_then(|json| window_place::parse(&json)) else {
        return false;
    };
    let primary = window.primary_monitor().ok().flatten();
    let mut monitors = window.available_monitors().unwrap_or_default();
    monitors.sort_by_key(|m| Some(m.position()) != primary.as_ref().map(|p| p.position()));
    let screens: Vec<window_place::Screen> = monitors
        .iter()
        .map(|m| {
            let (area, scale) = (m.work_area(), m.scale_factor());
            // Global units: macOS lays screens out in logical px, the others in physical px.
            let (saved_per_unit, per_logical) = if cfg!(target_os = "macos") { (scale, 1.0) } else { (1.0, scale) };
            window_place::Screen {
                x: f64::from(area.position.x) / saved_per_unit,
                y: f64::from(area.position.y) / saved_per_unit,
                width: f64::from(area.size.width) / saved_per_unit,
                height: f64::from(area.size.height) / saved_per_unit,
                saved_per_unit,
                per_logical,
            }
        })
        .collect();
    let frame = match (window.outer_size(), window.inner_size(), window.scale_factor()) {
        (Ok(outer), Ok(inner), Ok(scale)) => (f64::from(outer.width.saturating_sub(inner.width)) / scale, f64::from(outer.height.saturating_sub(inner.height)) / scale),
        _ => (0.0, 0.0),
    };
    let Some(to) = window_place::place(&saved, &screens, frame, system::WINDOW_MIN) else { return false };
    eprintln!("[shell] window back at {to:?}");
    let position: Position = if cfg!(target_os = "macos") { LogicalPosition::new(to.x, to.y).into() } else { PhysicalPosition::new(to.x, to.y).into() };
    // The place twice: Windows rescales a window that moves to a screen of another scale, macOS may move one it resizes.
    let moved = window
        .set_position(position)
        .and_then(|()| window.set_size(LogicalSize::new(to.width, to.height)))
        .and_then(|()| window.set_position(position))
        .and_then(|()| if to.maximized { window.maximize() } else { Ok(()) });
    if let Err(e) = moved {
        eprintln!("[shell] could not put the window back: {e}");
    }
    true
}

/// Paths the "Inspa stopped" panel navigates to; the navigation handler acts on them (only in that state) and cancels.
const SHELL_PATH: &str = "/__inspa-shell__/";

/// Replaces the dead page with "Inspa stopped" and Restart / Quit. The page's server is gone, but its document is
/// still loaded, so a script can redraw it; the buttons navigate to `SHELL_PATH`, which never leaves the window.
fn died_page(how: &str) -> String {
    let how = serde_json::to_string(how).unwrap_or_else(|_| "\"\"".into());
    format!(
        r#"(() => {{
  document.title = "Inspa stopped";
  const go = (what) => {{ location.href = location.origin + "{SHELL_PATH}" + what; }};
  document.documentElement.innerHTML = "<head><meta charset='utf-8'></head><body></body>";
  const b = document.body;
  b.style.cssText = "margin:0;height:100vh;display:flex;align-items:center;justify-content:center;font:15px/1.5 -apple-system,system-ui,sans-serif;background:Canvas;color:CanvasText";
  const box = document.createElement("div");
  box.setAttribute("role", "alert");
  box.style.cssText = "max-width:420px;padding:24px;text-align:left";
  const h = document.createElement("h1"); h.textContent = "Inspa stopped"; h.style.cssText = "font-size:20px;margin:0 0 8px";
  const p = document.createElement("p"); p.textContent = "Inspa stopped unexpectedly (" + {how} + "). The projects that were open have been closed; your files are as you left them.";
  const row = document.createElement("div"); row.style.cssText = "display:flex;gap:8px;margin-top:16px";
  const btn = (label, what, primary) => {{ const x = document.createElement("button"); x.textContent = label; x.onclick = () => go(what);
    x.style.cssText = "font:inherit;padding:6px 14px;border-radius:6px;border:1px solid #888;cursor:pointer;" + (primary ? "background:#2563eb;color:#fff;border-color:#2563eb" : "background:transparent;color:inherit"); return x; }};
  const restart = btn("Restart", "restart", true);
  row.append(restart, btn("Quit", "quit", false));
  box.append(h, p, row); b.append(box); restart.focus();
}})();"#
    )
}

/// A click on the "Inspa stopped" panel. True when the navigation was one of its buttons (and is cancelled).
fn shell_link(app: &AppHandle, url: &url::Url) -> bool {
    let Some(what) = url.path().strip_prefix(SHELL_PATH) else { return false };
    if !launcher::is_loopback(url) || app.state::<Shell>().life.lock().unwrap().state() != State::Died {
        return true;
    }
    let h = app.clone();
    match what {
        "restart" => {
            std::thread::spawn(move || dispatch(&h, Event::Restart));
        }
        "quit" => h.exit(0),
        _ => {}
    }
    true
}

/// The window, on the launcher's URL, with the folder dialog, Check in Chrome and notifications for the launcher's
/// exact origin and nothing else.
fn open_window(app: &AppHandle) -> tauri::Result<()> {
    let shell = app.state::<Shell>();
    let Some(l) = shell.launcher.lock().unwrap().clone() else { return Ok(()) };
    let mut start_url: url::Url = l.info.url.parse().map_err(|e: url::ParseError| tauri::Error::AssetNotFound(e.to_string()))?;
    let origin_url = start_url.clone();
    let origin = format!("{}://{}:{}/*", origin_url.scheme(), origin_url.host_str().unwrap_or("127.0.0.1"), origin_url.port().unwrap_or(80));
    // An inspa:// link that started the app: the window opens on its pull request's confirmation.
    if let Some(link) = shell.pending_link.lock().unwrap().take() {
        start_url = link.launcher_url(&origin_url);
    }
    // A window that replaces a dead one opens on the page that was open.
    if let Some(page) = shell.page.lock().unwrap().clone() {
        start_url = page;
    }
    if !shell.granted.swap(true, Ordering::SeqCst) {
        app.add_capability(
        CapabilityBuilder::new("launcher-origin")
            .remote(origin)
            .local(false)
            .window("main")
            .permission("dialog:allow-open")
            // The app's own command: build.rs declares it, so no origin reaches it without a capability naming it.
            .permission("allow-open-in-chrome")
            .permission("allow-notify")
            .permission("allow-update-check")
            .permission("allow-update-install")
            // The notification plugin puts its own `window.Notification` in every page. These three make that one
            // work too (the web API the editor falls back to without `notify`): it shows a native notification, and a
            // click brings the window forward. Nothing else of the plugin (listeners, actions) reaches the page.
            .permission("notification:allow-is-permission-granted")
            .permission("notification:allow-request-permission")
            .permission("notification:allow-notify"),
        )?;
    }

    let started_at = shell.started_at;
    let first_load = std::sync::Once::new();
    let nav = app.clone();
    let popup = app.clone();
    // SY-5 (system.rs): 1280 × 820, clamped to a smaller screen, never under 1024 × 640.
    let work_area = app.primary_monitor().ok().flatten().map(|m| {
        let (size, scale) = (m.work_area().size, m.scale_factor());
        (f64::from(size.width) / scale, f64::from(size.height) / scale)
    });
    let (width, height) = system::initial_size(work_area);
    #[cfg_attr(not(windows), allow(unused_mut))]
    let mut builder = WebviewWindowBuilder::new(app, "main", WebviewUrl::External(start_url))
        .title("Inspa")
        .inner_size(width, height)
        .min_inner_size(system::WINDOW_MIN.0, system::WINDOW_MIN.1)
        // SY-4: follow the system appearance, and paint the theme's ground before the page does. The window opens
        // hidden so its ground is the right one (only the built window knows the system theme) before it is seen.
        .theme(None)
        .background_color(color(system::background(false)))
        .visible(false)
        .on_page_load(move |window, payload| {
            if payload.event() == tauri::webview::PageLoadEvent::Finished {
                if launcher::is_loopback(payload.url()) {
                    *window.state::<Shell>().page.lock().unwrap() = Some(payload.url().clone());
                }
                first_load.call_once(|| eprintln!("[shell] first page loaded {} ms after start", started_at.elapsed().as_millis()));
                #[cfg(feature = "smoke")]
                smoke::page_loaded(&window, payload.url());
                updater::tell_page(window.app_handle());
            }
        })
        .on_navigation(move |url| {
            #[cfg(feature = "smoke")]
            if smoke::report(url) {
                return false;
            }
            if let Some(press) = page_recovery::pressed(url) {
                // The plain page itself loads; its buttons don't.
                return match press {
                    None => true,
                    Some(press) => {
                        plain_page_pressed(&nav, press);
                        false
                    }
                };
            }
            if shell_link(&nav, url) {
                return false;
            }
            if launcher::is_loopback(url) {
                return true;
            }
            open_outside(&nav, url);
            false
        })
        .on_new_window(move |url, _features| {
            open_outside(&popup, &url);
            NewWindowResponse::Deny
        });
    // Windows: Tauri's own drag handling takes the place of WebView2's, and then nothing dragged reaches the page,
    // neither files from outside nor a row inside it (test/drag-drop/drag.ps1). The page handles every drop itself.
    #[cfg(windows)]
    {
        builder = builder.disable_drag_drop_handler();
    }
    let window = builder.build()?;
    #[cfg(windows)]
    watch_page_process(&window)?;
    if matches!(window.theme(), Ok(Theme::Dark)) {
        let _ = window.set_background_color(Some(color(system::background(true))));
    }
    if restore_window(app, &window) && cfg!(target_os = "macos") {
        // macOS moves and sizes a window only on the main queue's next turn, and shows it at once: show it after that.
        let h = app.clone();
        std::thread::spawn(move || {
            let _ = h.run_on_main_thread(move || {
                if let Err(e) = window.show() {
                    eprintln!("[shell] could not show the window: {e}");
                }
            });
        });
    } else {
        window.show()?;
    }
    Ok(())
}

fn color([r, g, b, a]: [u8; 4]) -> Color {
    Color(r, g, b, a)
}

/// Start the launcher off the main thread; the lifecycle hears `Started` or `StartFailed`, and later
/// `LauncherExited` from its watcher.
fn start_launcher(app: &AppHandle) {
    let h = app.clone();
    let resources = app.path().resource_dir().ok();
    std::thread::spawn(move || {
        let shell = h.state::<Shell>();
        // The bundled sample app (#1396): the launcher's Try it on a sample app reads it from here.
        let env = launcher::sample_dir(resources.as_deref())
            .map(|dir| vec![(launcher::SAMPLE_ENV.to_string(), dir.to_string_lossy().into_owned())])
            .unwrap_or_default();
        let opts = launcher::StartOptions { proc_dir: shell.run.as_ref().map(|r| r.path.clone()), run_id: shell.run.as_ref().map(|r| r.id.clone()), env };
        let started = launcher::Runtime::locate(resources.as_deref()).and_then(|rt| {
            eprintln!("[shell] runtime: node={} cli={} bundled={}", rt.node.display(), rt.cli.display(), rt.bundled);
            launcher::start(&rt, START_TIMEOUT, &opts)
        });
        match started {
            Ok(l) => {
                eprintln!("[shell] {} after {} ms", l.info.redacted(), shell.started_at.elapsed().as_millis());
                let l = Arc::new(l);
                *shell.launcher.lock().unwrap() = Some(l.clone());
                let w = h.clone();
                l.watch(move |how| {
                    eprintln!("[shell] launcher exited: {how}");
                    if !w.state::<Shell>().updating.load(Ordering::SeqCst) {
                        dispatch(&w, Event::LauncherExited(how));
                    }
                });
                dispatch(&h, Event::Started);
            }
            Err(msg) => {
                eprintln!("[shell] launcher failed: {msg}");
                dispatch(&h, Event::StartFailed(msg));
            }
        }
    });
}

/// Stop what runs in a bounded time, briefly blocking, so nothing outlives the app: for an exit that does not go
/// through the lifecycle (it cannot be held), and before the Windows update installer replaces the app.
fn stop_now(app: &AppHandle) {
    let shell = app.state::<Shell>();
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.hide();
    }
    if let Some(l) = shell.launcher.lock().unwrap().as_ref() {
        l.stop(Duration::from_secs(2));
    }
    if let Some(dir) = &shell.run {
        dir.sweep(Duration::from_millis(500));
    }
}

/// The Windows installer replaces the app's files, so nothing may run from them.
fn stop_for_update(app: &AppHandle) {
    remember_window(app);
    app.state::<Shell>().updating.store(true, Ordering::SeqCst);
    stop_now(app);
}

/// The installer didn't open. If the launcher was stopped for it, the window says so, with Restart.
fn update_not_installed(app: &AppHandle) {
    if app.state::<Shell>().updating.swap(false, Ordering::SeqCst) {
        dispatch(app, Event::LauncherExited("the update could not be installed".into()));
    }
}

/// An installed update: quit through the lifecycle (the launcher stops, the run is swept), then start
/// again from `Action::Exit`.
fn restart_for_update(app: &AppHandle) {
    app.state::<Shell>().relaunch.store(true, Ordering::SeqCst);
    dispatch(app, Event::QuitRequested);
}

const CLI_INSTALL_ID: &str = "inspa-install-command";
const CLI_REMOVE_ID: &str = "inspa-remove-command";

/// The app menu's Install / Remove the inspa command (#1670), under About (and Check for Updates when it is there).
#[cfg(target_os = "macos")]
fn add_cli_menu_items(app: &AppHandle) -> tauri::Result<()> {
    use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
    let menu = match app.menu() {
        Some(menu) => menu,
        None => Menu::default(app)?,
    };
    if let Some(app_menu) = menu.items()?.first().and_then(|i| i.as_submenu()) {
        let at = if app.try_state::<updater::On>().is_some() { 2 } else { 1 };
        app_menu.insert(&PredefinedMenuItem::separator(app)?, at)?;
        app_menu.insert(&MenuItem::with_id(app, CLI_INSTALL_ID, "Install the inspa command", true, None::<&str>)?, at + 1)?;
        app_menu.insert(&MenuItem::with_id(app, CLI_REMOVE_ID, "Remove the inspa command", true, None::<&str>)?, at + 2)?;
    }
    app.set_menu(menu)?;
    Ok(())
}

/// Install or remove the `inspa` shim (cli_shim.rs) off the main thread (the macOS admin prompt blocks), then say
/// plainly what happened: where it went, or why not with the line to paste.
fn cli_command(app: &AppHandle, install: bool) {
    let h = app.clone();
    std::thread::spawn(move || {
        let resources = h.path().resource_dir().ok();
        let outcome = h
            .path()
            .app_data_dir()
            .map_err(|e| e.to_string())
            .and_then(cli_shim::Env::read)
            .and_then(|env| {
                let plan = cli_shim::plan(&env);
                if install {
                    let rt = launcher::Runtime::locate(resources.as_deref())?;
                    Ok(cli_shim::install(&plan, &rt.node, &rt.cli))
                } else {
                    Ok(cli_shim::remove(&plan))
                }
            })
            .unwrap_or_else(|e| cli_shim::Outcome { ok: false, message: format!("Could not {} the inspa command: {e}", if install { "install" } else { "remove" }), manual: None });
        eprintln!("[shell] inspa command {}: {}", if install { "install" } else { "remove" }, outcome.text().replace('\n', " "));
        let kind = if outcome.ok { MessageDialogKind::Info } else { MessageDialogKind::Warning };
        h.dialog().message(outcome.text()).title("Inspa").kind(kind).show(|_| {});
    });
}

const UPDATE_HOOKS: updater::Hooks = updater::Hooks { before_install: stop_for_update, install_failed: update_not_installed, restart: restart_for_update };

pub fn run() {
    let started_at = Instant::now();
    let context = tauri::generate_context!();
    // Auto-update (#129): on only for a release that carries an updater public key; off quietly otherwise.
    let update = update_config::decide(context.config().version.as_deref(), context.config().plugins.0.get("updater"), option_env!("INSPA_UPDATER_PUBKEY"))
        .map_err(|off| eprintln!("[shell] updater off: {off}"))
        .ok()
        .filter(|_| !cfg!(feature = "smoke"));
    let mut builder = tauri::Builder::default()
        // First, so a second launch exits before it starts anything; it focuses this window instead.
        // With its deep-link feature, a link that starts a second copy (Windows, Linux) reaches this one's handler.
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            if let Some(w) = app.get_webview_window("main") {
                let _ = w.show();
                let _ = w.unminimize();
                let _ = w.set_focus();
            }
        }))
        .plugin(tauri_plugin_deep_link::init())
        // Keeps the window's place. It restores nothing itself: restore_window does, clamped to the screens.
        .plugin(tauri_plugin_window_state::Builder::new().with_state_flags(KEPT).skip_initial_state("main").build())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        // Notifications (#961): the app's `notify`, and the plugin's web `Notification` (see `open_window`).
        .plugin(tauri_plugin_notification::init())
        .invoke_handler(tauri::generate_handler![open_in_chrome, notify, update_check, update_install])
        .on_menu_event(|app, event| {
            if event.id() == updater::MENU_ID {
                updater::show(app);
            } else if event.id() == CLI_INSTALL_ID {
                cli_command(app, true);
            } else if event.id() == CLI_REMOVE_ID {
                cli_command(app, false);
            }
        });
    // The plain page of page_recovery.rs: served from memory, so it needs neither the launcher nor the dead page.
    builder = builder.register_uri_scheme_protocol(page_recovery::SCHEME, |_, _| {
        tauri::http::Response::builder().header("content-type", "text/html; charset=utf-8").body(page_recovery::page().into_bytes()).expect("a fixed header")
    });
    // Without a handler of our own Tauri reloads the page every time its process ends.
    #[cfg(target_os = "macos")]
    {
        builder = builder.on_web_content_process_terminate(|webview| {
            let app = webview.app_handle().clone();
            std::thread::spawn(move || {
                let h = app.clone();
                let _ = app.run_on_main_thread(move || page_died(&h, false));
            });
        });
    }
    if let Some(settings) = &update {
        builder = builder.plugin(updater::plugin(settings));
    }
    let app = builder
        .setup(move |app| {
            let base = app.path().app_data_dir().map(|d| d.join("runs"));
            let run = base.as_ref().ok().and_then(|b| procs::RunDir::create(b).map_err(|e| eprintln!("[shell] no run folder: {e}")).ok());
            if let (Ok(base), Some(run)) = (base, run.as_ref()) {
                let (base, current) = (base.clone(), run.path.clone());
                std::thread::spawn(move || {
                    let found = procs::sweep_stale(&base, &current, Duration::from_secs(2));
                    if !found.signalled.is_empty() {
                        eprintln!("[shell] stopped what an earlier run left running: {:?}", found.signalled);
                    }
                    if !found.unproven.is_empty() {
                        eprintln!("[shell] an earlier run may have left these running (not proven ours, left alone): {:?}", found.unproven);
                    }
                });
            }
            app.manage(Shell {
                life: Mutex::new(Lifecycle::default()),
                launcher: Mutex::new(None),
                run,
                exit_code: AtomicI32::new(0),
                started_at,
                pending_link: Mutex::new(None),
                link_limit: Mutex::new(deep_link::RateLimit::default()),
                relaunch: AtomicBool::new(false),
                updating: AtomicBool::new(false),
                shown: Mutex::new(notify::Shown::default()),
                deaths: Mutex::new(page_recovery::Deaths::default()),
                page: Mutex::new(None),
                replacing: AtomicBool::new(false),
                granted: AtomicBool::new(false),
            });
            // A click on one of our notifications (`tap`; an action button would have another id, and we show none).
            let h = app.handle().clone();
            let listen = app.notification().on_action(move |performed| {
                if performed.action_id() == "tap" {
                    if let Some(n) = performed.notification() {
                        on_notification_click(&h, n.id());
                    }
                }
            });
            if let Err(e) = listen {
                eprintln!("[shell] notification clicks won't return to the editor: {e}");
            }
            if let Some(settings) = update {
                eprintln!("[shell] updater on: {}", settings.endpoints.iter().map(|u| u.as_str()).collect::<Vec<_>>().join(", "));
                app.manage(updater::On::new(settings, UPDATE_HOOKS));
                #[cfg(target_os = "macos")]
                if let Err(e) = updater::add_menu_item(app.handle()) {
                    eprintln!("[shell] no Check for Updates menu item: {e}");
                }
                updater::watch(app.handle());
            }
            // inspa › Install / Remove the inspa command (#1670); after the updater's item, which sets the menu.
            #[cfg(target_os = "macos")]
            if let Err(e) = add_cli_menu_items(app.handle()) {
                eprintln!("[shell] no Install the inspa command menu items: {e}");
            }
            // inspa:// links (#1669): one that launched the app, and every one that arrives while it runs.
            // The plugin hands over URLs the `url` crate has already parsed; deep_link::parse checks them again.
            let h = app.handle().clone();
            app.deep_link().on_open_url(move |event| {
                for url in event.urls() {
                    on_link(&h, url.as_str());
                }
            });
            if let Ok(Some(urls)) = app.deep_link().get_current() {
                for url in urls {
                    on_link(app.handle(), url.as_str());
                }
            }
            // Cmd-Q, the Dock's Quit and an AppleEvent quit reach the lifecycle too, not only a closed window.
            #[cfg(target_os = "macos")]
            {
                let h = app.handle().clone();
                let last = app.handle().clone();
                quit_hook::install(
                    move || {
                        if h.state::<Shell>().life.lock().unwrap().state() == State::Done {
                            return true;
                        }
                        dispatch(&h, Event::QuitRequested);
                        false
                    },
                    // At the hard deadline, before the forced answer: nothing may outlive the app.
                    move || {
                        let shell = last.state::<Shell>();
                        if let Some(l) = shell.launcher.lock().unwrap().as_ref() {
                            l.kill();
                        }
                        if let Some(dir) = &shell.run {
                            dir.sweep(Duration::ZERO);
                        }
                    },
                );
            }
            start_launcher(app.handle());
            Ok(())
        })
        .build(context)
        .expect("error while building the Inspa shell");

    app.run(|app, event| match event {
        RunEvent::ExitRequested { api, code, .. } => {
            // A dead window closing to be replaced, not a quit (which has a code, or comes with no window closing).
            if code.is_none() && app.state::<Shell>().replacing.load(Ordering::SeqCst) {
                api.prevent_exit();
            } else if dispatch(app, Event::QuitRequested) {
                api.prevent_exit();
            }
        }
        RunEvent::Exit => {
            // Last resort, for an exit that did not go through the lifecycle (it cannot be held here): stop what
            // runs in a bounded time, briefly blocking, so nothing outlives the app.
            if app.state::<Shell>().life.lock().unwrap().state() != State::Done {
                eprintln!("[shell] exit outside the lifecycle: stopping the launcher now");
                stop_now(app);
            }
        }
        _ => {}
    });
}
