//! What the window does when the system ends its web view's process (memory, sleep, a driver): load the page again,
//! by itself, once; if it dies again within a minute, show a plain page with Reload and Report a problem. The
//! launcher, its dev servers and agents are not touched. lib.rs hears of the death and does what this says.
//!
//! What was seen when the processes were ended on GitHub's runners, without this: on Windows a window that stayed
//! empty, both for the page's process and for WebView2's browser process; on macOS Tauri reloads the page, every time,
//! so a page that kills its process would do so for ever.

use std::time::{Duration, Instant};

/// A second death this soon after the last one asks the person instead.
pub const AGAIN_WITHIN: Duration = Duration::from_secs(60);

/// The scheme of the plain page (lib.rs serves it; no file and no server behind it).
pub const SCHEME: &str = "inspa-shell";

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Next {
    /// Load the page that was open again.
    Reload,
    /// Show the plain page.
    Ask,
}

#[derive(Debug, Default)]
pub struct Deaths {
    last: Option<Instant>,
    count: u32,
}

impl Deaths {
    pub fn died(&mut self, now: Instant) -> Next {
        let again = self.last.is_some_and(|last| now.saturating_duration_since(last) < AGAIN_WITHIN);
        self.last = Some(now);
        self.count += 1;
        if again {
            Next::Ask
        } else {
            Next::Reload
        }
    }

    /// How often since the app started.
    pub fn count(&self) -> u32 {
        self.count
    }
}

/// A button of the plain page.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Press {
    Reload,
    Report,
}

/// Windows and Android serve a custom scheme as `http://<scheme>.localhost`, the others as `<scheme>://localhost`.
pub fn address(windows: bool) -> String {
    if windows {
        format!("http://{SCHEME}.localhost/stopped")
    } else {
        format!("{SCHEME}://localhost/stopped")
    }
}

/// `Some` for an address of the plain page's: the button pressed, or `None` for the page itself.
pub fn pressed(url: &url::Url) -> Option<Option<Press>> {
    let ours = url.scheme() == SCHEME || url.host_str() == Some("inspa-shell.localhost");
    ours.then(|| match url.path() {
        "/reload" => Some(Press::Reload),
        "/report" => Some(Press::Report),
        _ => None,
    })
}

/// Where Report a problem goes: a new issue with what the shell knows, for the person to read and post. Nothing of
/// their projects is in it.
pub fn report_url(version: &str, system: &str, times: u32) -> String {
    let body = format!("The app window's page stopped {times} times and did not stay loaded.\n\nWhat were you doing when it happened?\n\n\nAbout this computer:\nInspa {version}, desktop app\n{system}");
    let mut url = url::Url::parse("https://github.com/kaiserarg/inspa/issues/new").expect("a fixed address");
    url.query_pairs_mut().append_pair("title", "The app window's page keeps stopping").append_pair("body", &body);
    url.into()
}

/// The plain page: the design system's tokens (`@inspa/kit`, light and dark by the system's setting), no script.
pub fn page() -> String {
    // The fonts' import is a package's address, which nothing here resolves.
    let tokens: String = include_str!("../../../../packages/kit/tokens.css").lines().filter(|l| !l.starts_with("@import")).collect::<Vec<_>>().join("\n");
    format!(
        r#"<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>Inspa</title><style>
{tokens}
body {{ margin: 0; min-height: 100vh; display: flex; align-items: center; justify-content: center; background: var(--paper); color: var(--ink); font: 14px/1.5 var(--sans); }}
main {{ max-width: 420px; padding: 24px; }}
h1 {{ font-size: 20px; margin: 0 0 8px; }}
p {{ color: var(--ink-2); margin: 0; }}
nav {{ display: flex; gap: 8px; margin-top: 16px; }}
a {{ display: inline-flex; align-items: center; height: 32px; padding: 0 12px; border-radius: var(--r-3); color: var(--ink); background: var(--fill); font-weight: 500; text-decoration: none; }}
a.primary {{ background: var(--ink); color: var(--on-ink); font-weight: 600; }}
a:focus-visible {{ outline: 0; box-shadow: var(--focus-ring); }}
</style></head><body><main role="alert">
<h1>This page keeps stopping</h1>
<p>The system ended it twice within a minute. Your projects are still running and your files are as you left them.</p>
<nav><a class="primary" href="/reload" autofocus>Reload</a><a href="/report">Report a problem</a></nav>
</main></body></html>"#
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn once_by_itself_and_then_it_asks() {
        let start = Instant::now();
        let at = |seconds| start + Duration::from_secs(seconds);
        let cases: [(&str, &[(u64, Next)]); 4] = [
            ("the first death", &[(0, Next::Reload)]),
            ("again within a minute", &[(0, Next::Reload), (59, Next::Ask)]),
            ("a minute later it is by itself again", &[(0, Next::Reload), (60, Next::Reload), (70, Next::Ask)]),
            ("every quick death asks, counted from the last", &[(0, Next::Reload), (50, Next::Ask), (100, Next::Ask), (160, Next::Reload)]),
        ];
        for (what, deaths) in cases {
            let mut seen = Deaths::default();
            for (seconds, next) in deaths {
                assert_eq!(seen.died(at(*seconds)), *next, "{what}, at {seconds} s");
            }
            assert_eq!(seen.count() as usize, deaths.len(), "{what}");
        }
    }

    #[test]
    fn the_plain_pages_addresses_are_told_apart_from_every_other() {
        let of = |s: &str| pressed(&url::Url::parse(s).unwrap());
        for windows in [false, true] {
            let page = address(windows);
            assert_eq!(of(&page), Some(None), "{page}");
            assert_eq!(of(&page.replace("stopped", "reload")), Some(Some(Press::Reload)));
            assert_eq!(of(&page.replace("stopped", "report")), Some(Some(Press::Report)));
        }
        for other in ["http://127.0.0.1:5000/reload", "http://localhost/report", "https://example.com/reload", "about:blank"] {
            assert_eq!(of(other), None, "{other}");
        }
    }

    #[test]
    fn the_report_says_it_happened() {
        let url = url::Url::parse(&report_url("1.2.3", "macOS (aarch64)", 2)).unwrap();
        assert_eq!((url.host_str(), url.path()), (Some("github.com"), "/kaiserarg/inspa/issues/new"));
        let body = url.query_pairs().find(|(k, _)| k == "body").unwrap().1.into_owned();
        for part in ["stopped 2 times", "Inspa 1.2.3, desktop app", "macOS (aarch64)"] {
            assert!(body.contains(part), "{body}");
        }
    }

    #[test]
    fn the_plain_page_has_both_buttons_and_the_tokens_and_no_script() {
        let page = page();
        for part in [r#"href="/reload""#, r#"href="/report""#, "Report a problem", "--paper:", "prefers-color-scheme: dark"] {
            assert!(page.contains(part), "{part}");
        }
        assert!(!page.contains("<script") && !page.contains("@import"));
    }
}
