//! Auto-update (#129), for a build where update_config.rs says the updater is on.
//!
//! It looks shortly after launch, every few hours while Inspa runs, and when the person asks. What it finds is
//! downloaded in the background and its signature verified against the build's public key (the plugin refuses a bundle
//! that does not verify). Nothing is installed until the person presses "Restart and update".
//!
//! The page shows all of it (packages/ui/src/launcher/Update.tsx): it is told each change ([`tell_page`],
//! update_state.rs) and may ask for two things, `update_check` and `update_install`, on the launcher's origin only. It
//! never says what to install or from where.

use crate::update_config::Settings;
use crate::update_state::{self, State, Step};
use std::sync::Mutex;
use std::time::Duration;
use tauri::{AppHandle, Manager};
use tauri_plugin_updater::{Update, UpdaterExt};

/// The app menu item's id (macOS).
pub const MENU_ID: &str = "inspa-check-for-updates";
/// How long after launch the first check waits, so it never competes with the launcher starting.
pub const LAUNCH_DELAY: Duration = Duration::from_secs(8);
/// Inspa can stay open for days.
pub const EVERY: Duration = Duration::from_secs(4 * 60 * 60);

/// What the shell provides: how to stop everything Inspa runs before the Windows installer takes over, what to do when
/// that installer then doesn't open, and how to quit and start again once an update is installed.
#[derive(Clone, Copy)]
pub struct Hooks {
    pub before_install: fn(&AppHandle),
    pub install_failed: fn(&AppHandle),
    pub restart: fn(&AppHandle),
}

/// Managed as state when the updater is on.
pub struct On {
    settings: Settings,
    hooks: Hooks,
    state: Mutex<State>,
    /// The one that is downloaded and waits.
    ready: Mutex<Option<(Update, Vec<u8>)>>,
}

impl On {
    pub fn new(settings: Settings, hooks: Hooks) -> Self {
        On { settings, hooks, state: Mutex::new(State::Idle), ready: Mutex::new(None) }
    }
}

/// The plugin, built with the key this build carries (the config's, or the compile-time one).
pub fn plugin(s: &Settings) -> tauri::plugin::TauriPlugin<tauri::Wry, tauri_plugin_updater::Config> {
    tauri_plugin_updater::Builder::new().pubkey(s.pubkey.clone()).build()
}

/// Adds "Check for Updates…" under "About Inspa" in the app menu.
#[cfg(target_os = "macos")]
pub fn add_menu_item(app: &AppHandle) -> tauri::Result<()> {
    use tauri::menu::{Menu, MenuItem};
    let menu = Menu::default(app)?;
    let item = MenuItem::with_id(app, MENU_ID, "Check for Updates…", true, None::<&str>)?;
    if let Some(app_menu) = menu.items()?.first().and_then(|i| i.as_submenu()) {
        app_menu.insert(&item, 1)?;
    }
    app.set_menu(menu)?;
    Ok(())
}

/// The menu's "Check for Updates…": the page's dialog, which checks when it opens.
pub fn show(app: &AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.show();
        let _ = w.unminimize();
        let _ = w.set_focus();
        if let Err(e) = w.eval(update_state::SHOW_SCRIPT) {
            eprintln!("[shell] could not open the update dialog: {e}");
        }
    }
}

/// Looks now and then for as long as Inspa runs.
pub fn watch(app: &AppHandle) {
    let app = app.clone();
    std::thread::spawn(move || {
        std::thread::sleep(LAUNCH_DELAY);
        loop {
            check(&app);
            std::thread::sleep(EVERY);
        }
    });
}

/// Checks and downloads what it finds. Blocks until that is done, so never on the main thread. Does nothing while an
/// update is on its way or waits already.
pub fn check(app: &AppHandle) {
    let Some(on) = app.try_state::<On>() else { return };
    {
        let mut state = on.state.lock().unwrap();
        if state.busy() {
            return;
        }
        *state = State::Checking;
    }
    tell_page(app);
    let next = find(app, &on).unwrap_or_else(|(step, error)| {
        eprintln!("[shell] update {step:?} failed: {error}");
        State::Failed { step, error }
    });
    set(app, &on, next);
}

fn find(app: &AppHandle, on: &On) -> Result<State, (Step, String)> {
    let at = |step: Step| move |e: tauri_plugin_updater::Error| (step, e.to_string());
    let (stop, handle) = (on.hooks.before_install, app.clone());
    let updater = app
        .updater_builder()
        .pubkey(on.settings.pubkey.clone())
        .endpoints(on.settings.endpoints.clone())
        .map_err(at(Step::Check))?
        // Windows only: once the installer is unpacked, just before it opens and this process ends.
        .on_before_exit(move || stop(&handle))
        .build()
        .map_err(at(Step::Check))?;
    let Some(update) = tauri::async_runtime::block_on(updater.check()).map_err(at(Step::Check))? else {
        eprintln!("[shell] update check: up to date");
        return Ok(State::Latest);
    };
    let version = update.version.clone();
    eprintln!("[shell] update check: {version} is available (running {})", update.current_version);
    set(app, on, State::Downloading { version: version.clone(), percent: None });
    let (mut have, mut said) = (0u64, None);
    // Verified against the public key before it is returned; a bad signature is an error here.
    let bytes = tauri::async_runtime::block_on(update.download(
        |chunk, total| {
            have += chunk as u64;
            let percent = update_state::percent(have, total);
            if percent != said {
                said = percent;
                set(app, on, State::Downloading { version: version.clone(), percent });
            }
        },
        || {},
    ))
    .map_err(at(Step::Download))?;
    eprintln!("[shell] update {version} downloaded and verified ({} bytes)", bytes.len());
    *on.ready.lock().unwrap() = Some((update, bytes));
    Ok(State::Ready { version })
}

/// Installs the update that waits and starts Inspa again. Blocks; does nothing when none waits.
pub fn install(app: &AppHandle) {
    let Some(on) = app.try_state::<On>() else { return };
    let Some((update, bytes)) = on.ready.lock().unwrap().take() else { return };
    set(app, &on, State::Installing { version: update.version.clone() });
    // Windows: opens the installer and ends this process; the installer opens Inspa again.
    match update.install(bytes) {
        Ok(()) => {
            eprintln!("[shell] update {} installed", update.version);
            (on.hooks.restart)(app);
        }
        Err(e) => {
            eprintln!("[shell] update {} not installed: {e}", update.version);
            set(app, &on, State::Failed { step: Step::Install, error: e.to_string() });
            (on.hooks.install_failed)(app);
        }
    }
}

fn set(app: &AppHandle, on: &On, state: State) {
    *on.state.lock().unwrap() = state;
    tell_page(app);
}

/// Tells the window's page how things stand: after each change and each page load (a new page starts without it).
pub fn tell_page(app: &AppHandle) {
    let (Some(on), Some(w)) = (app.try_state::<On>(), app.get_webview_window("main")) else { return };
    let js = update_state::script(&app.package_info().version.to_string(), &on.state.lock().unwrap());
    if let Err(e) = w.eval(js) {
        eprintln!("[shell] could not tell the page about updates: {e}");
    }
}
