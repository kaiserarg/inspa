//! The E14 system rules that live in the native window, not in the editor (#723; master doc › Canvas screens ›
//! E14-System): the window sizes (SY-5), the keyboard map the native menu must leave to the editor (SY-1) and the
//! ground the window paints before the page does (SY-4). Plain data and pure functions, no Tauri, so `cargo test` (and
//! `rustc --test` on this file alone) checks them on any machine; lib.rs applies them to the window.

/// SY-5: "Under 1024: not supported. The window's minimum is 1024 × 640." Logical px.
pub const WINDOW_MIN: (f64, f64) = (1024.0, 640.0);
/// The window's size on first open, logical px (unchanged since the shell's first version).
pub const WINDOW_DEFAULT: (f64, f64) = (1280.0, 820.0);

/// The first size on a screen whose work area (logical px) is `work_area`: the default, clamped to the screen, never
/// under the minimum. Unknown screen: the default.
pub fn initial_size(work_area: Option<(f64, f64)>) -> (f64, f64) {
    let Some((w, h)) = work_area.filter(|(w, h)| w.is_finite() && h.is_finite() && *w > 0.0 && *h > 0.0) else { return WINDOW_DEFAULT };
    (WINDOW_DEFAULT.0.min(w).max(WINDOW_MIN.0), WINDOW_DEFAULT.1.min(h).max(WINDOW_MIN.1))
}

/// SY-4: the window's ground before the first paint, as RGBA. It is `--paper` of @inspa/kit/tokens.css, what the
/// first page's body paints (`--ip-bg`): Neutral light's in light, DS-Dark's in dark, so opening the app in dark never
/// flashes white. Written as numbers, never a colour literal; apps/desktop/test/system-tokens.test.ts fails when the
/// tokens change and these don't.
pub const LIGHT_BACKGROUND: [u8; 4] = [250, 250, 250, 255];
pub const DARK_BACKGROUND: [u8; 4] = [33, 31, 28, 255];

pub fn background(dark: bool) -> [u8; 4] {
    if dark {
        DARK_BACKGROUND
    } else {
        LIGHT_BACKGROUND
    }
}

/// One native menu item and the key it binds. Keys are written `Ctrl+Alt+Shift+Cmd+<key>`, modifiers in that order
/// (`Cmd` is ⌘ on macOS and Ctrl on Windows and Linux, as in SY-1).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct MenuKey {
    pub menu: &'static str,
    pub item: &'static str,
    pub key: Option<&'static str>,
}

const fn k(menu: &'static str, item: &'static str, key: Option<&'static str>) -> MenuKey {
    MenuKey { menu, item, key }
}

/// A line between two groups of a menu.
pub const SEPARATOR: &str = "-";

/// The shell's whole native menu on macOS, in order, and the key each item binds with no project's tab in front:
/// mac_menu.rs builds exactly this. About, Services, Hide, Quit, Cut, Copy, Paste, Select All, Full Screen, Minimize
/// and Zoom are the system's own items, with muda 0.22.3's `PredefinedMenuItemType::accelerator` for macOS (the test
/// below pins the crate versions: a bump means doing this audit again). [`menu_key`] says what a tab changes.
pub const MACOS_MENU: &[MenuKey] = &[
    k("Inspa", "About Inspa", None),
    k("Inspa", "Check for Updates…", None),
    k("Inspa", SEPARATOR, None),
    k("Inspa", "Settings…", Some("Cmd+,")),
    k("Inspa", SEPARATOR, None),
    k("Inspa", "Install the inspa command", None),
    k("Inspa", "Remove the inspa command", None),
    k("Inspa", SEPARATOR, None),
    k("Inspa", "Services", None),
    k("Inspa", SEPARATOR, None),
    k("Inspa", "Hide Inspa", Some("Cmd+H")),
    k("Inspa", "Hide Others", Some("Alt+Cmd+H")),
    k("Inspa", SEPARATOR, None),
    k("Inspa", "Quit Inspa", Some("Cmd+Q")),
    k("File", "Open…", None),
    k("File", "Open Recent", None),
    k("File", SEPARATOR, None),
    k("File", "Close Tab", None),
    k("File", "Close Window", Some("Cmd+W")),
    k("Edit", "Undo", Some("Cmd+Z")),
    k("Edit", "Redo", Some("Shift+Cmd+Z")),
    k("Edit", SEPARATOR, None),
    k("Edit", "Cut", Some("Cmd+X")),
    k("Edit", "Copy", Some("Cmd+C")),
    k("Edit", "Paste", Some("Cmd+V")),
    k("Edit", "Select All", Some("Cmd+A")),
    k("View", "Home", Some("Shift+Cmd+H")),
    k("View", SEPARATOR, None),
    k("View", "Enter Full Screen", Some("Ctrl+Cmd+F")),
    k("Window", "Minimize", Some("Cmd+M")),
    k("Window", "Zoom", None),
    k("Help", "Inspa Help", None),
    k("Help", "Documentation", None),
    k("Help", "Keyboard Shortcuts", None),
    k("Help", SEPARATOR, None),
    k("Help", "Report a Problem…", None),
];

/// What the window's page last said (`menu_state`, packages/ui/src/launcher/macMenu.ts).
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct MenuState {
    /// A project's tab is in front.
    pub tab: bool,
    /// Its editor is there to be asked.
    pub editor: bool,
    pub undo: bool,
    pub redo: bool,
    /// A text field has the focus.
    pub text: bool,
    /// There is a project under Open Recent.
    pub recent: bool,
}

/// Whether an item can be used. `None`: no page has said anything yet (still starting, or stopped), so what asks the
/// page is gray. Undo and Redo then stay the system's own.
pub fn enabled(item: &str, state: Option<MenuState>) -> bool {
    let page = matches!(item, "Settings…" | "Open…" | "Open Recent" | "Close Tab" | "Home" | "Inspa Help" | "Keyboard Shortcuts" | "Report a Problem…");
    let Some(s) = state else { return !page };
    match item {
        "Open Recent" => s.recent,
        "Close Tab" | "Home" => s.tab,
        "Settings…" | "Inspa Help" | "Report a Problem…" => !s.tab || s.editor,
        "Keyboard Shortcuts" => s.tab && s.editor,
        "Undo" => s.text || (s.tab && s.undo),
        "Redo" => s.text || (s.tab && s.redo),
        _ => true,
    }
}

/// The key an item binds now: ⌘W closes the tab while one is in front, and the window (then ⇧⌘W) when none is.
pub fn menu_key(item: &MenuKey, state: Option<MenuState>) -> Option<&'static str> {
    let tab = state.is_some_and(|s| s.tab);
    match item.item {
        "Close Tab" => tab.then_some("Cmd+W"),
        "Close Window" if tab => Some("Shift+Cmd+W"),
        _ => item.key,
    }
}

/// Windows and Linux: no native menu. Tauri sets its default menu on macOS only, and the shell sets none, so no key
/// is taken before the webview sees it.
pub const OTHER_MENU: &[MenuKey] = &[];

/// SY-1's keys that carry a modifier (a menu key always does), in the same notation. `⌘+` is the `=` key, with or
/// without Shift.
pub const SY1_KEYS: &[(&str, &str)] = &[
    ("Cmd+K", "Composer"),
    ("Cmd+P", "Go to"),
    ("Cmd+Enter", "Send ×3"),
    ("Shift+Enter", "Parent, new line"),
    ("Cmd+J", "Runs tray"),
    ("Cmd+.", "Stop my runs"),
    ("Shift+Cmd+.", "Stop all (host)"),
    ("Shift+Cmd+Enter", "Send to dev"),
    ("Shift+Cmd+V", "Paste as a reference"),
    ("Cmd+\\", "Hide all chrome"),
    ("Cmd+1", "Rail panel 1"),
    ("Cmd+2", "Rail panel 2"),
    ("Cmd+3", "Rail panel 3"),
    ("Cmd+4", "Rail panel 4"),
    ("Cmd+5", "Rail panel 5"),
    ("Cmd+6", "Rail panel 6"),
    ("Shift+H", "History"),
    ("Shift+Cmd+H", "Home"),
    ("Cmd+,", "Settings"),
    ("Cmd+=", "Zoom in"),
    ("Shift+Cmd+=", "Zoom in"),
    ("Cmd+-", "Zoom out"),
    ("Cmd+0", "100%"),
    ("Shift+1", "Fit all"),
    ("Shift+2", "Fit selection"),
    ("Shift+S", "Spread"),
    ("Shift+Cmd+S", "Pin current state"),
    ("Shift+C", "All connectors"),
    ("Shift+F", "Fidelity"),
    ("Cmd+R", "Reload frame (never the whole window)"),
    ("Shift+Tab", "Previous sibling"),
    ("Shift+Cmd+A", "All like this"),
    ("Cmd+Up", "Move within parent"),
    ("Cmd+Down", "Move within parent"),
    ("Cmd+D", "Duplicate"),
    ("Alt+Cmd+K", "Make component"),
    ("Cmd+Z", "Undo"),
    ("Shift+Cmd+Z", "Redo"),
    ("Cmd+O", "Open in code editor"),
];

/// Menu keys that are also SY-1 keys and stay on purpose, with why. All are the editor's own keys on an item that does
/// the same thing. They forward to the editor by AppKit's order: a key equivalent goes to the key window's views first,
/// and WKWebView hands it to the page, so the editor's handler runs first and, when it takes the key, the menu item
/// never fires. ⌘W (Close Tab) is the window page's own in the same way.
pub const FORWARDED: &[(&str, &str)] = &[
    ("Cmd+,", "Settings…: the page's own ⌘, comes first, and on Home the menu opens Settings"),
    ("Shift+Cmd+H", "View › Home: the editor's own ⇧⌘H comes first"),
    ("Cmd+Z", "Edit › Undo: the page gets the key first (AppKit sends key equivalents to the web view before the menu)"),
    ("Shift+Cmd+Z", "Edit › Redo: as Undo"),
];

/// The menu keys that are SY-1 keys, as (item, key).
pub fn collisions(menu: &[MenuKey]) -> Vec<(&'static str, &'static str)> {
    menu.iter().filter_map(|m| m.key.filter(|key| SY1_KEYS.iter().any(|(s, _)| s == key)).map(|key| (m.item, key))).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    const MODIFIERS: [&str; 4] = ["Ctrl", "Alt", "Shift", "Cmd"];

    /// `Ctrl+Alt+Shift+Cmd+<key>`: known modifiers, each once, in that order, then one key.
    fn well_formed(key: &str) -> bool {
        let parts: Vec<&str> = key.split('+').collect();
        // `Cmd+=` and the like split cleanly; only the last part is the key.
        let (key, mods) = parts.split_last().unwrap();
        let mut at = 0;
        for m in mods {
            match MODIFIERS[at..].iter().position(|x| x == m) {
                Some(i) => at += i + 1,
                None => return false,
            }
        }
        !mods.is_empty() && !key.is_empty()
    }

    #[test]
    fn the_window_minimum_is_sy5s_1024_by_640() {
        assert_eq!(WINDOW_MIN, (1024.0, 640.0));
        assert_eq!(WINDOW_DEFAULT, (1280.0, 820.0));
    }

    #[test]
    fn the_first_size_is_the_default_clamped_to_the_screen_never_under_the_minimum() {
        assert_eq!(initial_size(None), (1280.0, 820.0));
        assert_eq!(initial_size(Some((2560.0, 1415.0))), (1280.0, 820.0));
        assert_eq!(initial_size(Some((1280.0, 800.0))), (1280.0, 800.0), "a 1280 × 800 laptop, less the menu bar");
        assert_eq!(initial_size(Some((1152.0, 700.0))), (1152.0, 700.0));
        assert_eq!(initial_size(Some((800.0, 600.0))), (1024.0, 640.0), "under the minimum: the minimum, SY-5 does not support it");
        assert_eq!(initial_size(Some((0.0, 0.0))), (1280.0, 820.0), "a monitor that reports nothing");
        assert_eq!(initial_size(Some((f64::NAN, 900.0))), (1280.0, 820.0));
    }

    #[test]
    fn the_background_is_paper_in_each_theme() {
        assert_eq!(background(false), LIGHT_BACKGROUND);
        assert_eq!(background(true), DARK_BACKGROUND);
        assert_eq!(LIGHT_BACKGROUND[3], 255);
        assert_eq!(DARK_BACKGROUND[3], 255);
        // Dark is dark and light is light, whatever the exact token (system-tokens.test.ts pins those).
        assert!(DARK_BACKGROUND[..3].iter().all(|c| *c < 64));
        assert!(LIGHT_BACKGROUND[..3].iter().all(|c| *c > 200));
    }

    #[test]
    fn every_key_is_written_one_way() {
        for m in MACOS_MENU.iter().chain(OTHER_MENU) {
            if let Some(key) = m.key {
                assert!(well_formed(key), "{}: {key}", m.item);
            }
        }
        for (key, what) in SY1_KEYS.iter().chain(FORWARDED) {
            assert!(well_formed(key), "{what}: {key}");
        }
    }

    #[test]
    fn the_native_menu_takes_no_sy1_key_except_the_forwarded_ones() {
        let found = collisions(MACOS_MENU);
        for (item, key) in &found {
            assert!(FORWARDED.iter().any(|(f, _)| f == key), "the macOS menu's {item} binds {key}, an SY-1 key: drop its key or forward it to the editor (and list it in FORWARDED)");
        }
        // And FORWARDED lists only keys the menu still binds, so it never hides a stale entry.
        for (key, why) in FORWARDED {
            assert!(found.iter().any(|(_, k)| k == key), "FORWARDED lists {key} ({why}), which no menu item binds any more");
        }
        assert_eq!(found, vec![("Settings…", "Cmd+,"), ("Undo", "Cmd+Z"), ("Redo", "Shift+Cmd+Z"), ("Home", "Shift+Cmd+H")]);
        assert!(collisions(OTHER_MENU).is_empty());
    }

    #[test]
    fn sy1s_reload_and_the_os_items_keep_their_place() {
        // ⌘R reloads the frame, never the whole window: no menu item may bind it.
        assert!(MACOS_MENU.iter().all(|m| m.key != Some("Cmd+R")));
        // The OS-standard items stay.
        for item in ["Quit Inspa", "Hide Inspa", "Close Window", "Minimize", "Cut", "Copy", "Paste", "Select All", "Enter Full Screen"] {
            assert!(MACOS_MENU.iter().any(|m| m.item == item && m.key.is_some()), "{item}");
        }
    }

    /// The table is a reading of Tauri's default menu and muda's keys at these versions; a bump redoes the audit.
    #[test]
    fn the_table_is_for_the_locked_tauri_and_muda() {
        let lock = include_str!("../Cargo.lock");
        assert!(lock.contains("name = \"tauri\"\nversion = \"2.13.1\"\n"), "tauri moved: re-read Menu::default and update MACOS_MENU");
        assert!(lock.contains("name = \"muda\"\nversion = \"0.22.3\"\n"), "muda moved: re-read PredefinedMenuItemType::accelerator and update MACOS_MENU");
    }

    /// mac_menu.rs builds the menu from MACOS_MENU alone: nothing else in the shell makes an item or binds a key.
    #[test]
    fn the_menu_is_built_from_the_table_alone() {
        for (name, src) in [("lib.rs", include_str!("lib.rs")), ("updater.rs", include_str!("updater.rs"))] {
            for what in ["MenuItem", ".accelerator(", "set_accelerator", "Submenu"] {
                assert!(!src.contains(what), "{name} has {what}: menu items belong in MACOS_MENU and mac_menu.rs");
            }
        }
        let builder = include_str!("mac_menu.rs");
        assert!(builder.contains("system::MACOS_MENU"));
        assert!(!builder.contains("Some(\"Cmd") && !builder.contains("+Cmd"), "mac_menu.rs takes its keys from the table");
        for m in MACOS_MENU.iter().filter(|m| m.item != SEPARATOR) {
            assert!(builder.contains(&format!("\"{}\"", m.item)), "mac_menu.rs says nothing of {}", m.item);
        }
    }

    const HOME: MenuState = MenuState { tab: false, editor: false, undo: false, redo: false, text: false, recent: true };
    const TAB: MenuState = MenuState { tab: true, editor: true, undo: true, redo: true, text: false, recent: true };

    #[test]
    fn no_key_does_two_things() {
        for state in [None, Some(HOME), Some(TAB)] {
            let mut keys: Vec<&str> = MACOS_MENU.iter().filter_map(|m| menu_key(m, state)).collect();
            let all = keys.len();
            keys.sort_unstable();
            keys.dedup();
            assert_eq!(keys.len(), all, "{state:?}");
        }
        let key = |item: &str, state| menu_key(MACOS_MENU.iter().find(|m| m.item == item).unwrap(), state);
        assert_eq!((key("Close Tab", Some(HOME)), key("Close Window", Some(HOME))), (None, Some("Cmd+W")));
        assert_eq!((key("Close Tab", Some(TAB)), key("Close Window", Some(TAB))), (Some("Cmd+W"), Some("Shift+Cmd+W")));
        assert_eq!(key("Close Window", None), Some("Cmd+W"));
    }

    #[test]
    fn what_cannot_be_used_is_gray() {
        let gray = |state| MACOS_MENU.iter().filter(|m| m.item != SEPARATOR && !enabled(m.item, state)).map(|m| m.item).collect::<Vec<_>>();
        assert_eq!(gray(None), ["Settings…", "Open…", "Open Recent", "Close Tab", "Home", "Inspa Help", "Keyboard Shortcuts", "Report a Problem…"]);
        assert_eq!(gray(Some(HOME)), ["Close Tab", "Undo", "Redo", "Home", "Keyboard Shortcuts"]);
        assert_eq!(gray(Some(TAB)), Vec::<&str>::new());
        assert_eq!(gray(Some(MenuState { editor: false, undo: false, redo: false, ..TAB })), ["Settings…", "Undo", "Redo", "Inspa Help", "Keyboard Shortcuts", "Report a Problem…"]);
        assert_eq!(gray(Some(MenuState { recent: false, ..TAB })), ["Open Recent"]);
        // A text field has Undo and Redo of its own, wherever it is.
        assert!(enabled("Undo", Some(MenuState { text: true, ..HOME })) && enabled("Redo", Some(MenuState { text: true, ..HOME })));
        // Every name enabled() and menu_key() know is in the table.
        for item in ["Settings…", "Open…", "Open Recent", "Close Tab", "Close Window", "Home", "Inspa Help", "Keyboard Shortcuts", "Report a Problem…", "Undo", "Redo"] {
            assert!(MACOS_MENU.iter().any(|m| m.item == item), "{item}");
        }
    }

    /// Without this call nothing dragged reaches the page in the Windows app (test/drag-drop/drag.ps1 shows it there).
    #[test]
    fn the_windows_window_leaves_dragging_to_the_page() {
        let code: String = include_str!("lib.rs").lines().map(str::trim).filter(|l| !l.starts_with("//")).collect();
        assert!(code.contains("#[cfg(windows)]{builder = builder.disable_drag_drop_handler();}let window = builder.build()?;"));
    }
}
