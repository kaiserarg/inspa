/**
 * The top-right bar: light or dark for the app, the zoom (its menu has fit, 100% and the map), Compare, Share, and the one primary button: Export
 * with how many changes are ready, or Make it real on a draft.
 */
import { useEffect, useRef, useState } from "react";
import { useStore } from "zustand";
import { newsStore, newsText, watchNews, type LinkNews } from "./share/news.js";
import { shareStore, show } from "./share/store.js";
import { toast } from "./surfaces/toasts.js";
import { tip } from "./surfaces/tips.js";
import { makeItReal } from "./drafts/makeItReal.js";
import { RollingCount } from "./ProjectIsland.js";
import { useCanvasTheme, useFrameCommands, useHasThemes } from "./frames/facts.js";
import { useCommands, useSession, useView, useViewApi } from "./stores.js";
import { inLibrary } from "./system/libraryView.js";

export function PeopleIsland() {
  const hidden = useView((s) => s.chromeHidden);
  const draft = useView((s) => s.depth === "draft");
  const library = useView(inLibrary);
  return (
    <div
      className="e-isl e-tr ed-isl ed-isl--top"
      role="group"
      aria-label="View and send"
      data-testid="people-island"
      data-state={hidden ? "closed" : "open"}
      data-hidden={hidden ? "" : undefined}
      inert={hidden}
    >
      {!library && (
        <>
          <ThemeButton />
          <ZoomButton />
          <span className="ed-div" aria-hidden="true" />
        </>
      )}
      <CompareButton />
      {draft ? null : <ShareButton />}
      {draft ? <MakeReal /> : <ExportButton />}
    </div>
  );
}

/** How long the zoom figure must hold still before it is announced (it changes on every camera frame). */
const ANNOUNCE_MS = 400;

/**
 * The zoom % (V3-05 › Share island): mono 12, tabular figures, updated on every camera frame (MO-ISL-14); it opens the
 * zoom menu (Navigator.tsx). The new value is announced politely once the camera settles.
 */
function ZoomButton() {
  const view = useViewApi();
  const pct = useView((s) => Math.round(s.camera.zoom * 100));
  const open = useView((s) => s.popover === "zoom");
  const [spoken, setSpoken] = useState(pct);
  useEffect(() => {
    const t = setTimeout(() => setSpoken(pct), ANNOUNCE_MS);
    return () => clearTimeout(t);
  }, [pct]);
  return (
    <>
      <button
        type="button"
        className="ed-tb ed-press ed-zoom"
        aria-label={`Zoom ${pct}%, open zoom menu`}
        aria-haspopup="menu"
        aria-expanded={open}
        {...tip("Zoom")}
        data-testid="editor-zoom-pct"
        onClick={() => view.getState().toggle("zoom")}
      >
        {pct}%
      </button>
      <span className="ed-sr" aria-live="polite" data-testid="editor-zoom-said">
        Zoom {spoken}%
      </span>
    </>
  );
}

/** Light or dark, for every page of the person's app at once: how they look at it, as the zoom is. Only for an app that has both. */
function ThemeButton() {
  const { setAppTheme } = useFrameCommands();
  const both = useHasThemes();
  const opened = useView((s) => s.focusedFrame ?? s.selected);
  const now = useCanvasTheme(opened);
  if (!both || !setAppTheme) return null;
  const other = now === "dark" ? "light" : "dark";
  const label = `Show your app in ${other}`;
  return (
    <button
      type="button"
      className="ed-tb ed-press ed-tb-icon"
      aria-label={label}
      {...tip(label)}
      data-testid="editor-app-theme"
      data-theme-shown={now}
      onClick={() => setAppTheme(other)}
    >
      <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        {/* Half light, half dark. A sun or a moon is Inspa's own theme, in the left panel. */}
        <circle cx="8" cy="8" r="5.5" />
        <path d={now === "dark" ? "M8 2.5a5.5 5.5 0 0 0 0 11z" : "M8 2.5a5.5 5.5 0 0 1 0 11z"} fill="currentColor" />
      </svg>
    </button>
  );
}

/** Compare, once there is a design to hold against the original app. */
function CompareButton() {
  const view = useViewApi();
  const some = useSession((s) => !!s.designs?.designs.length);
  if (!some) return null;
  return (
    <button
      type="button"
      className="ed-tb ed-press ed-tb-icon"
      aria-label="Compare"
      {...tip("Compare")}
      data-testid="editor-compare"
      onClick={() => view.getState().openSheet("compare")}
    >
      <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth={1.5} aria-hidden="true">
        <rect x="2" y="3" width="12" height="10" rx="1.5" />
        <path d="M8 3v10" />
      </svg>
    </button>
  );
}

export { makeItReal };

/** Decisions › Words: in a draft file the primary button links the draft to a repo, never the hand-off. */
function MakeReal() {
  return (
    <button
      type="button"
      className="ed-tb ed-press ed-handoff"
      data-on=""
      {...tip("Link this draft to a repo")}
      data-testid="editor-make-real"
      onClick={(e) => makeItReal(e.currentTarget)}
    >
      Make it real
    </button>
  );
}

/** Share: a link to the design, with a dot and one message when someone has commented on one. */
function ShareButton() {
  const { share } = useCommands();
  const view = useViewApi();
  const open = useView((s) => s.popover === "share");
  const news = useStore(newsStore, (s) => Object.values(s.fresh).reduce((n, l) => n + l.comments.length, 0));
  useEffect(() => {
    if (!share) return;
    /** Opens the comments the message is about: one link's, or the list, which marks the links with news. */
    const open = (told: LinkNews[]) => {
      const one = told.length === 1 ? told[0]!.link : null;
      const { view: at } = shareStore.getState();
      // Already on screen: reading it anew would empty it until the next read.
      if (!(view.getState().popover === "share" && at.is === "link" && at.id === one)) show(one ? { is: "link", id: one } : { is: "links" });
      view.getState().open("share");
    };
    return watchNews(share, (told) => toast(newsText(told), { action: { label: "Show", run: () => open(told) } }));
  }, [share, view]);
  if (!share) return null;
  const label = news ? `Share, ${news === 1 ? "1 new comment" : `${news} new comments`}` : "Share";
  return (
    <button
      type="button"
      className="ed-tb ed-press ed-share"
      aria-haspopup="dialog"
      aria-expanded={open}
      aria-label={label}
      {...tip(label)}
      data-testid="editor-share"
      onClick={() => view.getState().toggle("share")}
    >
      Share
      {news ? <span className="ed-share-dot" aria-hidden="true" /> : null}
    </button>
  );
}

/**
 * Export: every way to take the work out, with how many changes there are. It always opens, as a picture and the code
 * need no change. It pulses once when the first change is ready.
 */
function ExportButton() {
  const ready = useSession((s) => s.handoff.ready);
  const behaviour = useSession((s) => !!s.handoff.behaviour) && ready > 0;
  const open = useView((s) => s.popover === "export");
  const view = useViewApi();
  const count = ready === 1 ? "1 change" : `${ready} changes`;
  const pulse = usePulse(ready > 0);
  const first = useRef(ready);
  return (
    <button
      type="button"
      className="ed-tb ed-press ed-handoff"
      data-on=""
      data-pulse={pulse ? "" : undefined}
      data-count={ready > 0 ? ready : undefined}
      aria-haspopup="dialog"
      aria-expanded={open}
      aria-label={ready > 0 ? `Export, ${count}${behaviour ? ", one changes behaviour" : ""}` : "Export"}
      {...tip(ready > 0 ? `Export: ${count}` : "Export")}
      data-testid="editor-handoff"
      onClick={() => view.getState().toggle("export")}
    >
      Export
      {ready > 0 ? <RollingCount value={ready} testId="editor-handoff-count" className="ed-mono ed-handoff-n" arrived={first.current !== ready} /> : null}
      {behaviour ? <span className="ed-amber" aria-hidden="true" data-testid="editor-handoff-behaviour" /> : null}
    </button>
  );
}

/** True for one soft spring's time after `on` turns true (never on mount, never when it turns false). */
function usePulse(on: boolean): boolean {
  const was = useRef(on);
  const [pulse, setPulse] = useState(false);
  useEffect(() => {
    const rose = on && !was.current;
    was.current = on;
    if (!rose) return setPulse(false);
    setPulse(true);
    const t = setTimeout(() => setPulse(false), 600);
    return () => clearTimeout(t);
  }, [on]);
  return pulse;
}
