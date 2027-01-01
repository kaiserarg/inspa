//! Where the window opens: where it was left. tauri-plugin-window-state keeps size, place and maximized state in
//! `.window-state.json` (lib.rs saves with it); restoring is done here, because the plugin puts a window back without
//! looking at how big the screen is now. Plain data and pure functions; lib.rs applies the result while the window is
//! still hidden.
//!
//! Units. "Global units" are the ones screens are laid out in: logical px on macOS, physical px elsewhere. The plugin
//! saves physical px everywhere, which on macOS means logical px times the scale of the screen the window was on.

/// A screen's work area (the screen less the menu bar or taskbar), in global units.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Screen {
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
    /// Saved numbers per global unit: the scale factor on macOS, 1 elsewhere.
    pub saved_per_unit: f64,
    /// Global units per logical px: 1 on macOS, the scale factor elsewhere.
    pub per_logical: f64,
}

/// What the last run left, as the plugin wrote it.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Saved {
    /// The window's top left, and its content's size, when it was not maximized.
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
    /// When it was maximized: the top left it had then, which says on which screen.
    pub maximized_at: Option<(f64, f64)>,
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Placement {
    /// The window's top left, frame included, in global units.
    pub x: f64,
    pub y: f64,
    /// The content's size, logical px.
    pub width: f64,
    pub height: f64,
    pub maximized: bool,
}

/// The "main" window's entry in the plugin's file. None for no file, another shape, or a window never measured: the
/// app then opens as the first time.
pub fn parse(json: &str) -> Option<Saved> {
    let all: serde_json::Value = serde_json::from_str(json).ok()?;
    let main = all.get("main")?;
    // Far beyond any desk of screens: a damaged file, not a place.
    let number = |key: &str| main.get(key)?.as_f64().filter(|n| n.abs() < 1e7);
    let (width, height) = (number("width")?, number("height")?);
    if width <= 0.0 || height <= 0.0 {
        return None;
    }
    let (x, y) = (number("x")?, number("y")?);
    if main.get("maximized")?.as_bool()? {
        Some(Saved { x: number("prev_x")?, y: number("prev_y")?, width, height, maximized_at: Some((x, y)) })
    } else {
        Some(Saved { x, y, width, height, maximized_at: None })
    }
}

#[derive(Clone, Copy)]
struct Rect {
    x: f64,
    y: f64,
    width: f64,
    height: f64,
}

impl Rect {
    fn overlap(&self, other: &Rect) -> f64 {
        let w = (self.x + self.width).min(other.x + other.width) - self.x.max(other.x);
        let h = (self.y + self.height).min(other.y + other.height) - self.y.max(other.y);
        w.max(0.0) * h.max(0.0)
    }
}

/// Where to put the window on the screens there are now (the primary one first). `frame` is what the system draws
/// around the content, both sides together, in logical px; `min` is the content's smallest size, logical px.
///
/// A window that is still wholly on the screens keeps its place, across two of them too. Else it lands whole on the
/// screen that holds most of it, made smaller if that screen is, but never under `min`; one whose screen is gone is
/// centred on the primary.
pub fn place(saved: &Saved, screens: &[Screen], frame: (f64, f64), min: (f64, f64)) -> Option<Placement> {
    // The window as it would be on a screen's scale: outer rect in global units.
    let rect_on = |s: &Screen| Rect {
        x: saved.x / s.saved_per_unit,
        y: saved.y / s.saved_per_unit,
        width: saved.width / s.saved_per_unit + frame.0 * s.per_logical,
        height: saved.height / s.saved_per_unit + frame.1 * s.per_logical,
    };
    // Windows' frame has an unseen resize border left, right and below: a window snapped to an edge hangs over it.
    let border = |s: &Screen| frame.0 * s.per_logical / 2.0;
    let area = |s: &Screen| Rect { x: s.x, y: s.y, width: s.width, height: s.height };

    // The screen a maximized window filled, and else the one that holds most of the window.
    let maximized_on = saved.maximized_at.and_then(|(x, y)| {
        screens.iter().find(|s| {
            // A point inside the window: the saved corner itself may be a border's width outside.
            let (x, y) = (x / s.saved_per_unit + 50.0 * s.per_logical, y / s.saved_per_unit + 50.0 * s.per_logical);
            x >= s.x && x < s.x + s.width && y >= s.y && y < s.y + s.height
        })
    });
    // macOS doesn't say which scale the numbers are in, so each screen is tried with its own: a size under `min` is
    // one the window can't have had, and then the larger share of the window on the screen wins.
    let mut most: Option<(&Screen, (bool, f64))> = None;
    for s in screens {
        let r = rect_on(s);
        let share = r.overlap(&area(s)) / (r.width * r.height);
        let real = saved.width / s.saved_per_unit / s.per_logical >= min.0 - 1.0 && saved.height / s.saved_per_unit / s.per_logical >= min.1 - 1.0;
        if share > 0.0 && most.is_none_or(|(_, best)| (real, share) > best) {
            most = Some((s, (real, share)));
        }
    }
    let home = maximized_on.or(most.map(|(s, _)| s));
    let screen = home.or(screens.first())?;
    let rect = rect_on(screen);

    let logical = |global: f64| global / screen.per_logical;
    let (width, height) = (logical(saved.width / screen.saved_per_unit), logical(saved.height / screen.saved_per_unit));
    let maximized = saved.maximized_at.is_some();

    let here = home.is_some() && rect.overlap(&area(screen)) > 0.0;
    let covered: f64 = screens
        .iter()
        .map(|s| {
            let b = border(s);
            rect.overlap(&Rect { x: s.x - b, y: s.y, width: s.width + 2.0 * b, height: s.height + b })
        })
        .sum();
    // Half a unit of rounding on each side.
    if here && covered >= rect.width * rect.height - (rect.width + rect.height) {
        return Some(Placement { x: rect.x, y: rect.y, width: width.max(min.0), height: height.max(min.1), maximized });
    }

    let b = border(screen);
    // The largest content whose visible frame fits the work area, and never under the smallest size.
    let width = width.min(logical(screen.width + 2.0 * b) - frame.0).max(min.0);
    let height = height.min(logical(screen.height + b) - frame.1).max(min.1);
    let (outer_w, outer_h) = ((width + frame.0) * screen.per_logical, (height + frame.1) * screen.per_logical);
    // Inside the screen; where it can't be, the top left stays, so the title bar can be reached.
    let inside = |at: f64, low: f64, high: f64| at.min(high).max(low);
    let (x, y) = if here {
        (inside(rect.x, screen.x - b, screen.x + screen.width + b - outer_w), inside(rect.y, screen.y, screen.y + screen.height + b - outer_h))
    } else {
        (screen.x + ((screen.width - outer_w) / 2.0).max(-b), screen.y + ((screen.height - outer_h) / 2.0).max(0.0))
    };
    Some(Placement { x, y, width, height, maximized })
}

#[cfg(test)]
mod tests {
    use super::*;

    const MIN: (f64, f64) = (1024.0, 640.0);
    /// Windows at 100%: an 8 px border each side and below, and the title bar.
    const WINDOWS: (f64, f64) = (16.0, 39.0);
    const MAC: (f64, f64) = (0.0, 28.0);

    fn screen(x: f64, y: f64, width: f64, height: f64) -> Screen {
        Screen { x, y, width, height, saved_per_unit: 1.0, per_logical: 1.0 }
    }

    fn saved(x: f64, y: f64, width: f64, height: f64) -> Saved {
        Saved { x, y, width, height, maximized_at: None }
    }

    fn at(x: f64, y: f64, width: f64, height: f64) -> Option<Placement> {
        Some(Placement { x, y, width, height, maximized: false })
    }

    #[test]
    fn a_window_still_on_the_screens_opens_exactly_where_it_was() {
        let one = [screen(0.0, 0.0, 1920.0, 1040.0)];
        let two = [one[0], screen(1920.0, 0.0, 1920.0, 1040.0)];
        let cases: [(&str, &[Screen], Saved); 5] = [
            ("in the middle", &one, saved(200.0, 100.0, 1280.0, 820.0)),
            ("snapped to the left half, its unseen border outside", &two, saved(-8.0, 0.0, 1024.0, 1001.0)),
            ("on the second screen", &two, saved(2000.0, 60.0, 1200.0, 700.0)),
            ("across two screens", &two, saved(1400.0, 60.0, 1200.0, 700.0)),
            ("left of the primary", &[one[0], screen(-1920.0, 0.0, 1920.0, 1040.0)], saved(-1500.0, 60.0, 1200.0, 700.0)),
        ];
        for (what, screens, s) in cases {
            assert_eq!(place(&s, screens, WINDOWS, MIN), at(s.x, s.y, s.width, s.height), "{what}");
        }
    }

    #[test]
    fn a_window_whose_screen_is_gone_is_centred_on_the_primary() {
        let screens = [screen(0.0, 0.0, 1920.0, 1040.0)];
        assert_eq!(place(&saved(2500.0, 100.0, 1280.0, 820.0), &screens, MAC, MIN), at(320.0, 96.0, 1280.0, 820.0));
        // Too big for the primary as well: it shrinks to it.
        assert_eq!(place(&saved(-4000.0, 100.0, 2500.0, 1300.0), &screens, MAC, MIN), at(0.0, 0.0, 1920.0, 1012.0));
    }

    #[test]
    fn a_smaller_screen_gets_the_whole_window() {
        let small = [screen(0.0, 0.0, 1366.0, 728.0)];
        // Left on a 2560 screen at the right: pushed in and made smaller.
        assert_eq!(place(&saved(900.0, 300.0, 1600.0, 1000.0), &small, MAC, MIN), at(0.0, 0.0, 1366.0, 700.0));
        // Only partly off: moved in, its size kept.
        assert_eq!(place(&saved(600.0, 300.0, 1100.0, 650.0), &small, MAC, MIN), at(266.0, 50.0, 1100.0, 650.0));
        // With Windows' border, the content fills the screen and the border hangs over.
        assert_eq!(place(&saved(900.0, 300.0, 1600.0, 1000.0), &small, WINDOWS, MIN), at(-8.0, 0.0, 1366.0, 697.0));
        // A work area that starts below a menu bar or beside a taskbar.
        let below = [screen(60.0, 25.0, 1300.0, 700.0)];
        assert_eq!(place(&saved(0.0, 0.0, 1280.0, 800.0), &below, MAC, MIN), at(60.0, 25.0, 1280.0, 672.0));
    }

    #[test]
    fn never_under_the_smallest_size() {
        let tiny = [screen(0.0, 0.0, 800.0, 600.0)];
        // Top left stays on the screen, so the title bar can be reached.
        assert_eq!(place(&saved(100.0, 100.0, 1280.0, 820.0), &tiny, MAC, MIN), at(0.0, 0.0, 1024.0, 640.0));
        assert_eq!(place(&saved(5000.0, 100.0, 1280.0, 820.0), &tiny, MAC, MIN), at(0.0, 0.0, 1024.0, 640.0));
        // A file that says less.
        let big = [screen(0.0, 0.0, 1920.0, 1040.0)];
        assert_eq!(place(&saved(100.0, 100.0, 300.0, 200.0), &big, MAC, MIN), at(100.0, 100.0, 1024.0, 640.0));
    }

    #[test]
    fn a_maximized_window_goes_back_to_its_screen() {
        let screens = [screen(0.0, 0.0, 1920.0, 1040.0), screen(1920.0, 0.0, 1920.0, 1040.0)];
        let on_second = |x, y| Saved { x, y, width: 1200.0, height: 700.0, maximized_at: Some((1912.0, -8.0)) };
        let there = place(&on_second(2100.0, 90.0), &screens, WINDOWS, MIN).unwrap();
        assert_eq!((there.x, there.y, there.width, there.height, there.maximized), (2100.0, 90.0, 1200.0, 700.0, true));
        // The place from before it was maximized is on the other screen: it restores down on the one it filled.
        let moved = place(&on_second(100.0, 90.0), &screens, WINDOWS, MIN).unwrap();
        assert!(moved.x >= 1920.0 && moved.x + moved.width <= 3840.0 && moved.maximized, "{moved:?}");
        // That screen gone: still maximized, on the primary.
        let gone = place(&on_second(2100.0, 90.0), &screens[..1], WINDOWS, MIN).unwrap();
        assert!(gone.x >= 0.0 && gone.x + gone.width <= 1920.0 && gone.maximized, "{gone:?}");
    }

    #[test]
    fn scaled_screens() {
        // macOS: a Retina laptop (2x) with a 1x screen to its right; saved numbers are the window's own scale's.
        let mac = [
            Screen { x: 0.0, y: 25.0, width: 1512.0, height: 920.0, saved_per_unit: 2.0, per_logical: 1.0 },
            Screen { x: 1512.0, y: 25.0, width: 1920.0, height: 1055.0, saved_per_unit: 1.0, per_logical: 1.0 },
        ];
        assert_eq!(place(&saved(200.0, 100.0, 2400.0, 1400.0), &mac, MAC, MIN), at(100.0, 50.0, 1200.0, 700.0));
        assert_eq!(place(&saved(1700.0, 100.0, 1200.0, 700.0), &mac, MAC, MIN), at(1700.0, 100.0, 1200.0, 700.0));
        // Windows at 150%: places are physical, sizes come out logical.
        let windows = [Screen { x: 0.0, y: 0.0, width: 2560.0, height: 1528.0, saved_per_unit: 1.0, per_logical: 1.5 }];
        assert_eq!(place(&saved(300.0, 150.0, 1800.0, 1050.0), &windows, WINDOWS, MIN), at(300.0, 150.0, 1200.0, 700.0));
    }

    /// The plugin brings commands of its own; a page reaches one only if a capability names it.
    #[test]
    fn no_page_gets_the_plugins_commands() {
        for (name, src) in [("lib.rs", include_str!("lib.rs")), ("tauri.conf.json", include_str!("../tauri.conf.json"))] {
            assert!(!src.contains("window-state:"), "{name} grants the window-state plugin's commands");
        }
    }

    #[test]
    fn no_screen_known_places_nothing() {
        assert_eq!(place(&saved(0.0, 0.0, 1280.0, 820.0), &[], MAC, MIN), None);
    }

    #[test]
    fn the_plugins_file_is_read_and_anything_else_is_ignored() {
        let entry = |more: &str| format!(r#"{{"main":{{"width":1200,"height":700,"x":-8,"y":-8,"prev_x":40,"prev_y":50,"visible":true,"decorated":true,"fullscreen":false,{more}}}}}"#);
        assert_eq!(parse(&entry(r#""maximized":false"#)), Some(saved(-8.0, -8.0, 1200.0, 700.0)));
        assert_eq!(parse(&entry(r#""maximized":true"#)), Some(Saved { x: 40.0, y: 50.0, width: 1200.0, height: 700.0, maximized_at: Some((-8.0, -8.0)) }));
        for bad in [
            "",
            "{",
            "[]",
            "{}",
            r#"{"other":{"width":1,"height":1,"x":0,"y":0,"maximized":false}}"#,
            r#"{"main":{"width":0,"height":0,"x":0,"y":0,"maximized":false}}"#,
            r#"{"main":{"width":"1200","height":700,"x":0,"y":0,"maximized":false}}"#,
            r#"{"main":{"width":1e300,"height":700,"x":0,"y":0,"maximized":false}}"#,
        ] {
            assert_eq!(parse(bad), None, "{bad}");
        }
    }
}
