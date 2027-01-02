/** Gets the design this page is for, and checks that the browser finds the address its pages are on before showing any. */
import { type ReviewedDesign, Reviewer } from "@inspa/editor/reviewer";
import { type ReactNode, useCallback, useEffect, useState } from "react";
import { getAppearance, setAppearance } from "../kit/appearance.js";
import { tabKeyOf, tabLink } from "../shell/tabLink.js";

/** `updates`: a newer version can come from where this one came from. */
type Served = ReviewedDesign & { updates?: boolean };
type Shown = { is: "opening" } | { is: "design"; design: Served } | { is: "gone" } | { is: "unreachable" };

async function open(): Promise<Shown> {
  let design: Served;
  try {
    const r = await fetch("/design.json");
    if (!r.ok) return { is: "gone" };
    design = (await r.json()) as Served;
  } catch {
    return { is: "gone" };
  }
  // The pages are on a name of their own under `localhost`, which not every browser looks for on this computer. On this
  // page's own name they would be too close to Inspa, so there is no second way.
  try {
    await fetch(design.pages[0]!.url, { mode: "no-cors", credentials: "omit" });
  } catch {
    return { is: "unreachable" };
  }
  return { is: "design", design };
}

const NEWEST = "/newest";
const LOOK_MS = 5 * 60_000;

/** Is there a newer version? Looked up when the person comes back to this page, and now and then. */
function useNewer(design: Served | null) {
  const [newer, setNewer] = useState(false);
  const [getting, setGetting] = useState(false);
  const [problem, setProblem] = useState<string>();
  useEffect(() => {
    if (!design?.updates || newer) return;
    const at = `${NEWEST}?shown=${new URL(design.pages[0]!.url).host}`;
    const look = () => {
      if (document.visibilityState !== "visible") return;
      fetch(at)
        .then((r) => r.json())
        .then((a: { newer?: boolean }) => a.newer && setNewer(true))
        .catch(() => undefined); // it looks again later
    };
    look();
    const timer = setInterval(look, LOOK_MS);
    window.addEventListener("focus", look);
    document.addEventListener("visibilitychange", look);
    return () => {
      clearInterval(timer);
      window.removeEventListener("focus", look);
      document.removeEventListener("visibilitychange", look);
    };
  }, [design, newer]);
  const get = useCallback(async () => {
    setGetting(true);
    setProblem(undefined);
    try {
      const r = await fetch(NEWEST, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
      // Its pages are on another address, which this page may only show after it is loaded again.
      if (r.ok) return location.reload();
      setProblem(((await r.json()) as { error: string }).error);
    } catch {
      setProblem("Inspa isn't answering. Open the design's link again.");
    }
    setGetting(false);
  }, []);
  return newer ? { getting, problem, onOpen: () => void get() } : undefined;
}

/** In a tab of Inspa's window: its name, its theme, its keys, and nothing to save when it closes. */
const tab = tabLink();
function useTab(name: string | null) {
  useEffect(() => {
    if (name) tab?.send({ type: "inspa:tab-about", about: { project: null, slug: null, name, working: false } });
  }, [name]);
  useEffect(() => {
    if (!tab) return;
    const onKey = (e: KeyboardEvent) => {
      const key = tabKeyOf(e);
      if (!key) return;
      e.preventDefault();
      e.stopPropagation();
      tab!.send({ type: "inspa:tab-key", key });
    };
    window.addEventListener("keydown", onKey, true);
    const off = tab.on((m) => {
      if (m.type === "inspa:window-close") tab!.send({ type: "inspa:tab-ready-to-close" });
      if (m.type === "inspa:window-theme" && m.theme !== getAppearance()) setAppearance(m.theme);
    });
    return () => {
      off();
      window.removeEventListener("keydown", onKey, true);
    };
  }, []);
}

export function ReviewerPage() {
  const [shown, setShown] = useState<Shown>({ is: "opening" });
  useEffect(() => {
    let here = true;
    void open().then((s) => here && setShown(s));
    return () => {
      here = false;
    };
  }, []);
  const title = shown.is === "design" ? shown.design.title : null;
  useEffect(() => {
    if (title) document.title = `${title} · Inspa`;
  }, [title]);

  useTab(title);
  const newer = useNewer(shown.is === "design" ? shown.design : null);

  if (shown.is === "opening") return null;
  if (shown.is === "design") return <Reviewer design={shown.design} newer={newer} />;
  if (shown.is === "gone")
    return (
      <Note title="This design isn't open any more">{tab ? "Close this tab, then open the design's link again." : "Open its file again with Inspa."}</Note>
    );
  return tab ? (
    <Note title="The design can't be shown in this window">
      Look at it in Chrome, Edge or Firefox instead. Keep this tab open while you do.{" "}
      <a href={location.origin} target="_blank" rel="noreferrer">
        Open in your browser
      </a>
    </Note>
  ) : (
    <Note title="This browser can't show the design">Open this page's address in Chrome, Edge or Firefox instead.</Note>
  );
}

const Note = ({ title, children }: { title: string; children: ReactNode }) => (
  <main className="rv-note" role="alert">
    <h1>{title}</h1>
    <p>{children}</p>
  </main>
);
