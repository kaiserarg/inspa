//! What the window's page is told about updates (updater.rs), and how.
//!
//! The page has no event permission, so the shell evaluates [`script`] in the main window: it sets
//! `window.__INSPA_UPDATE__` and fires `inspa:update` (packages/ui/src/launcher/update.ts reads both). The value covers
//! a page that loads later, since every page load gets the script again; the event covers one already open. A build
//! that can't update never sets it.
//!
//! No Tauri here, so its tests run without a window.

use serde::Serialize;

/// The window value and the window event update.ts reads.
pub const VALUE: &str = "__INSPA_UPDATE__";
pub const EVENT: &str = "inspa:update";
/// Opens the page's update dialog: the macOS app menu's "Check for Updates…".
pub const SHOW_SCRIPT: &str = "window.dispatchEvent(new Event(\"inspa:update-show\"));";

/// What could not be done.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Step {
    Check,
    Download,
    Install,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(tag = "state", rename_all = "lowercase")]
pub enum State {
    /// Not looked yet.
    Idle,
    Checking,
    /// This is the newest version.
    Latest,
    /// `percent` is null when the server doesn't say how much there is.
    Downloading { version: String, percent: Option<u8> },
    /// Downloaded and its signature checked: it waits for the person.
    Ready { version: String },
    Installing { version: String },
    Failed { step: Step, error: String },
}

impl State {
    /// A check would get in the way of what is going on, or find what is already here.
    pub fn busy(&self) -> bool {
        matches!(self, State::Checking | State::Downloading { .. } | State::Ready { .. } | State::Installing { .. })
    }
}

/// How much is here, 0 to 100.
pub fn percent(have: u64, total: Option<u64>) -> Option<u8> {
    total.filter(|t| *t > 0).map(|t| (have.min(t) * 100 / t) as u8)
}

/// What the shell evaluates in the window. A version or an error comes from outside, so it goes in as JSON.
pub fn script(current: &str, state: &State) -> String {
    #[derive(Serialize)]
    struct Word<'a> {
        current: &'a str,
        #[serde(flatten)]
        state: &'a State,
    }
    let word = serde_json::to_string(&Word { current, state }).unwrap_or_else(|_| "undefined".into());
    format!("window.{VALUE} = {word}; window.dispatchEvent(new Event(\"{EVENT}\"));")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_script_is_what_update_ts_reads() {
        assert_eq!(script("0.2.1", &State::Idle), r#"window.__INSPA_UPDATE__ = {"current":"0.2.1","state":"idle"}; window.dispatchEvent(new Event("inspa:update"));"#);
        let word = |s: State| script("0.2.1", &s).split_once(" = ").unwrap().1.split_once("; window.").unwrap().0.to_owned();
        assert_eq!(word(State::Downloading { version: "0.3.0".into(), percent: Some(40) }), r#"{"current":"0.2.1","state":"downloading","version":"0.3.0","percent":40}"#);
        assert_eq!(word(State::Ready { version: "0.3.0".into() }), r#"{"current":"0.2.1","state":"ready","version":"0.3.0"}"#);
        assert_eq!(word(State::Failed { step: Step::Check, error: "no \"net\"".into() }), r#"{"current":"0.2.1","state":"failed","step":"check","error":"no \"net\""}"#);
    }

    #[test]
    fn percent_is_whole_and_never_over_100() {
        assert_eq!(percent(0, Some(200)), Some(0));
        assert_eq!(percent(199, Some(200)), Some(99));
        assert_eq!(percent(300, Some(200)), Some(100));
        assert_eq!(percent(5, None), None);
        assert_eq!(percent(5, Some(0)), None);
    }

    #[test]
    fn a_new_check_waits_while_an_update_is_on_its_way_or_here() {
        assert!(State::Checking.busy() && State::Ready { version: "1.0.0".into() }.busy());
        assert!(!State::Idle.busy() && !State::Latest.busy());
        assert!(!State::Failed { step: Step::Install, error: String::new() }.busy(), "a failed one can be tried again");
    }
}
