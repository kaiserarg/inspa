//! macOS's menu bar, built from system.rs's MACOS_MENU. An item asks the window's page for what the app already does
//! (`window.__inspaMenu`, packages/ui/src/launcher/macMenu.ts), and the page says what can be used now (`menu_state`).

use crate::system::{self, MenuState};
use std::sync::Mutex;
use tauri::menu::{AboutMetadata, IsMenuItem, Menu, MenuItem, MenuItemKind, PredefinedMenuItem, Submenu, HELP_SUBMENU_ID, WINDOW_SUBMENU_ID};
use tauri::{AppHandle, Manager, Wry};

const DOCS: &str = "https://github.com/kaiserarg/inspa/blob/main/site/docs/index.md";
const RECENT: &str = "recent:";

#[derive(serde::Deserialize)]
struct Project {
    path: String,
    name: String,
}

#[derive(serde::Deserialize)]
struct Said {
    tab: bool,
    editor: bool,
    undo: bool,
    redo: bool,
    text: bool,
    recent: Vec<Project>,
}

struct Bar {
    items: Vec<(&'static system::MenuKey, MenuItem<Wry>)>,
    recent: Submenu<Wry>,
    /// What the page said last, and the folders under Open Recent.
    now: Mutex<(Option<MenuState>, Vec<String>)>,
}

/// Build the menu and set it, gray where a page has to answer. `updates`: this build can update itself.
pub fn install(app: &AppHandle, updates: bool) -> tauri::Result<()> {
    let info = app.package_info();
    let about = AboutMetadata {
        name: Some(info.name.clone()),
        version: Some(info.version.to_string()),
        copyright: app.config().bundle.copyright.clone(),
        authors: app.config().bundle.publisher.clone().map(|p| vec![p]),
        ..Default::default()
    };
    let mut items = Vec::new();
    let mut recent = None;
    let mut menus: Vec<(&str, Submenu<Wry>)> = Vec::new();
    for entry in system::MACOS_MENU {
        if entry.item == "Check for Updates…" && !updates {
            continue;
        }
        if menus.last().map(|(name, _)| *name) != Some(entry.menu) {
            let sub = match entry.menu {
                "Window" => Submenu::with_id(app, WINDOW_SUBMENU_ID, entry.menu, true)?,
                "Help" => Submenu::with_id(app, HELP_SUBMENU_ID, entry.menu, true)?,
                name => Submenu::new(app, name, true)?,
            };
            menus.push((entry.menu, sub));
        }
        let sub = &menus.last().expect("pushed above").1;
        let system_item = match entry.item {
            system::SEPARATOR => Some(PredefinedMenuItem::separator(app)?),
            "About Inspa" => Some(PredefinedMenuItem::about(app, None, Some(about.clone()))?),
            "Services" => Some(PredefinedMenuItem::services(app, None)?),
            "Hide Inspa" => Some(PredefinedMenuItem::hide(app, None)?),
            "Hide Others" => Some(PredefinedMenuItem::hide_others(app, None)?),
            "Quit Inspa" => Some(PredefinedMenuItem::quit(app, None)?),
            "Cut" => Some(PredefinedMenuItem::cut(app, None)?),
            "Copy" => Some(PredefinedMenuItem::copy(app, None)?),
            "Paste" => Some(PredefinedMenuItem::paste(app, None)?),
            "Select All" => Some(PredefinedMenuItem::select_all(app, None)?),
            "Enter Full Screen" => Some(PredefinedMenuItem::fullscreen(app, None)?),
            "Minimize" => Some(PredefinedMenuItem::minimize(app, None)?),
            "Zoom" => Some(PredefinedMenuItem::maximize(app, None)?),
            _ => None,
        };
        if let Some(item) = system_item {
            sub.append(&item)?;
        } else if entry.item == "Open Recent" {
            let list = Submenu::new(app, entry.item, system::enabled(entry.item, None))?;
            sub.append(&list)?;
            recent = Some(list);
        } else {
            let item = MenuItem::with_id(app, entry.item, entry.item, system::enabled(entry.item, None), system::menu_key(entry, None))?;
            sub.append(&item)?;
            items.push((entry, item));
        }
    }
    let all: Vec<&dyn IsMenuItem<Wry>> = menus.iter().map(|(_, m)| m as &dyn IsMenuItem<Wry>).collect();
    app.set_menu(Menu::with_items(app, &all)?)?;
    app.manage(Bar { items, recent: recent.expect("File has Open Recent"), now: Mutex::new((None, Vec::new())) });
    Ok(())
}

/// The page's `menu_state`.
pub fn said(app: &AppHandle, state: serde_json::Value) -> Result<(), String> {
    let said: Said = serde_json::from_value(state).map_err(|e| e.to_string())?;
    let state = MenuState { tab: said.tab, editor: said.editor, undo: said.undo, redo: said.redo, text: said.text, recent: !said.recent.is_empty() };
    apply(app, Some(state), &said.recent).map_err(|e| e.to_string())
}

/// A page that is loading, or gone, answers nothing.
pub fn reset(app: &AppHandle) {
    let h = app.clone();
    // From any thread, and never waiting for the main one, which is where the menu is changed.
    let _ = app.run_on_main_thread(move || {
        if let Err(e) = apply(&h, None, &[]) {
            eprintln!("[shell] could not gray the menu: {e}");
        }
    });
}

fn apply(app: &AppHandle, state: Option<MenuState>, recent: &[Project]) -> tauri::Result<()> {
    let Some(bar) = app.try_state::<Bar>() else { return Ok(()) };
    for (entry, item) in &bar.items {
        item.set_enabled(system::enabled(entry.item, state))?;
        // Only the two Close items ever move their key; the system is not asked to set the others again.
        if entry.item.starts_with("Close ") {
            item.set_accelerator(system::menu_key(entry, state))?;
        }
    }
    // Not held while the menu changes: a click reads it.
    *bar.now.lock().unwrap() = (state, recent.iter().map(|p| p.path.clone()).collect());
    for old in bar.recent.items()? {
        if let MenuItemKind::MenuItem(item) = old {
            bar.recent.remove(&item)?;
        }
    }
    for (i, project) in recent.iter().enumerate() {
        let item = MenuItem::with_id(app, format!("{RECENT}{i}"), &project.name, true, None::<&str>)?;
        bar.recent.append(&item)?;
    }
    bar.recent.set_enabled(system::enabled("Open Recent", state))
}

/// Bring the window forward and tell its page which item was chosen.
fn ask(app: &AppHandle, what: &str, path: Option<&str>) {
    let Some(w) = app.get_webview_window("main") else { return };
    let _ = w.show();
    let _ = w.unminimize();
    let _ = w.set_focus();
    let args = serde_json::json!([what, path]);
    if let Err(e) = w.eval(format!("window.__inspaMenu && window.__inspaMenu(...{args})")) {
        eprintln!("[shell] could not hand a menu item to the page: {e}");
    }
}

/// A click on one of the shell's own items, or its key when the page didn't take it.
pub fn chosen(app: &AppHandle, id: &str) {
    let Some(bar) = app.try_state::<Bar>() else { return };
    let (state, paths) = {
        let now = bar.now.lock().unwrap();
        (now.0, now.1.clone())
    };
    if let Some(path) = id.strip_prefix(RECENT).and_then(|i| i.parse::<usize>().ok()).and_then(|i| paths.get(i)) {
        return ask(app, "recent", Some(path));
    }
    // In a text field, or in a system panel over the window (the folder dialog), Undo is the system's own.
    let text = state.is_none_or(|s| s.text) || !app.get_webview_window("main").is_some_and(|w| w.is_focused().unwrap_or(false));
    match id {
        "Check for Updates…" => crate::updater::show(app),
        "Install the inspa command" => crate::cli_command(app, true),
        "Remove the inspa command" => crate::cli_command(app, false),
        "Settings…" => ask(app, "settings", None),
        "Open…" => ask(app, "open", None),
        "Close Tab" => ask(app, "close-tab", None),
        // The system's own closing of the window in front, which this item used to be.
        "Close Window" => crate::quit_hook::send_action(c"performClose:"),
        "Undo" if text => crate::quit_hook::send_action(c"undo:"),
        "Redo" if text => crate::quit_hook::send_action(c"redo:"),
        "Undo" => ask(app, "undo", None),
        "Redo" => ask(app, "redo", None),
        "Home" => ask(app, "home", None),
        "Inspa Help" => ask(app, "help", None),
        "Documentation" => {
            if let Ok(url) = DOCS.parse() {
                crate::open_outside(app, &url);
            }
        }
        "Keyboard Shortcuts" => ask(app, "shortcuts", None),
        "Report a Problem…" => ask(app, "report", None),
        _ => {}
    }
}
