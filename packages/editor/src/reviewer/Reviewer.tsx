/**
 * Reviewer mode: looking around a design that came as one file, without its project. The canvas with the design's pages,
 * all of them at a glance or one open to click through at any size, and nothing that changes anything.
 *
 * It is a page of its own (ui, reviewer.html) and not the editor with parts left out: it has no commands to ask a host
 * for. What it shares with the editor is the camera, the zoom menu, the minimap and the look. A design that is kept
 * beside a pull request can be commented on (comments/).
 */
import { type ReactNode, useContext, useEffect, useMemo, useState } from "react";
import "@inspa/kit/tokens.css";
import "@inspa/kit/canvas.css";
import "@inspa/kit/islands.css";
import "@inspa/kit/surfaces.css";
import "@inspa/kit/frames.css";
import "@inspa/kit/sheets.css";
import "../editor.css";
import "../toolbar.css";
import "../surfaces/surfaces.css";
import "../frames/frame-parts.css";
import "../frames/pages.css";
import "@inspa/kit/people.css";
import "./reviewer.css";
import { createDocStore, type Frame } from "../doc.js";
import { DEFAULT_VIEWPORTS } from "../frames/facts.js";
import { SizeFields } from "../frames/SizeFields.js";
import { makeRoom, sizeRows } from "../frames/sizes.js";
import { isTextField } from "../keys.js";
import { createSessionStore } from "../session.js";
import { chromeWindow } from "../settings/interfaceSize.js";
import { useSingleKeyGate } from "../singleKeys.js";
import { EditorContext, useDoc, useDocApi, useView, useViewApi } from "../stores.js";
import { tip } from "../surfaces/tips.js";
import { Tooltips } from "../surfaces/Tooltips.js";
import { createViewStore } from "../view.js";
import { CommentsPanel, type SignIn } from "./comments/CommentsPanel.js";
import { type Comments, CommentsContext, PageFiles, useComments, useCommentsApi } from "./comments/store.js";
import { placePages } from "./place.js";
import { ReviewCanvas } from "./ReviewCanvas.js";

export interface ReviewedDesign {
  title: string;
  by: string;
  version: number;
  /** `src` is its file in the package, and `url` is on a host of the design's own. */
  pages: readonly { name: string; width: number; height: number; src: string; url: string }[];
}

/** Somebody sent a newer version: it is opened on a press. */
export interface NewerVersion {
  getting: boolean;
  /** Why it didn't open. */
  problem?: string | undefined;
  onOpen: () => void;
}

/** The pages as the canvas has them. A page has no route here: it may be one only its app knows. */
function framesOf({ pages }: ReviewedDesign): Frame[] {
  const sizes = pages.map((p) => ({ w: p.width, h: p.height }));
  const { width, height } = chromeWindow();
  const at = placePages(sizes, { w: width, h: height - 100 });
  return pages.map((p, i) => ({ id: `p${i + 1}`, name: p.name, route: "", ...at[i]!, ...sizes[i]!, src: p.url }));
}

/** Comments go to the design's pull request, with the GitHub account that `signIn` is for. */
export interface ReviewerComments {
  comments: Comments;
  signIn: SignIn;
}

interface ReviewerProps {
  design: ReviewedDesign;
  newer?: NewerVersion | undefined;
  /** Without them there is nowhere to send a comment, so none can be written. */
  talk?: ReviewerComments | undefined;
}

export function Reviewer({ design, newer, talk }: ReviewerProps) {
  const value = useMemo(
    () => ({
      session: createSessionStore(),
      doc: createDocStore({ frames: framesOf(design), loaded: true }),
      view: createViewStore({ minimap: false }),
      commands: {},
    }),
    [design],
  );
  /** Counted up to start a page again from its beginning. */
  const [starts, setStarts] = useState<Readonly<Record<string, number>>>({});
  useSingleKeyGate();
  const files = useMemo(() => Object.fromEntries(design.pages.map((p, i) => [`p${i + 1}`, p.src])), [design]);
  const body = (
    <>
      {/* Before the canvas, so that Tab goes from the open page's bar into the page. */}
      <TitleIsland design={design} />
      <ZoomIsland />
      <OpenBar design={design} onRestart={(id) => setStarts((s) => ({ ...s, [id]: (s[id] ?? 0) + 1 }))} />
      <ReviewCanvas starts={starts} version={design.version} />
      {newer ? <NewerIsland {...newer} /> : null}
      <Tooltips />
    </>
  );
  return (
    <EditorContext.Provider value={value}>
      {talk ? (
        <CommentsContext.Provider value={talk.comments}>
          <PageFiles.Provider value={files}>
            <WithComments version={design.version} signIn={talk.signIn}>
              {body}
            </WithComments>
          </PageFiles.Provider>
        </CommentsContext.Provider>
      ) : (
        <div className="ed rv" data-testid="reviewer">
          {body}
        </div>
      )}
    </EditorContext.Provider>
  );
}

function WithComments({ version, signIn, children }: { version: number; signIn: SignIn; children: ReactNode }) {
  const api = useCommentsApi();
  const open = useComments((s) => s.open);
  const picking = useComments((s) => s.picking);
  useEffect(() => {
    // Before the canvas, where Esc closes the open page.
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === "Escape" && api.store.getState().picking) api.pick(false);
      else if (e.key.toLowerCase() === "c" && !e.shiftKey && !isTextField(e.target)) api.pick(!api.store.getState().picking);
      else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [api]);
  return (
    <div className="ed rv" data-testid="reviewer" data-comments={open ? "" : undefined} data-picking={picking ? "" : undefined}>
      {children}
      {open && <CommentsPanel version={version} signIn={signIn} />}
    </div>
  );
}

function TitleIsland({ design: { title, by, version } }: { design: ReviewedDesign }) {
  return (
    <header className="e-isl e-tl ed-isl ed-isl--top rv-title" data-testid="reviewer-title">
      <h1 title={title}>{title}</h1>
      <span className="ed-quiet" title={`Version ${version} by ${by}`}>
        Version {version} by {by}
      </span>
      <PagePicker />
    </header>
  );
}

function NewerIsland({ getting, problem, onOpen }: NewerVersion) {
  return (
    <div className="e-isl ed-isl rv-newer" data-testid="reviewer-newer">
      <span role={problem ? "alert" : "status"}>{problem ?? (getting ? "Getting the newer version" : "There is a newer version of this design")}</span>
      <button type="button" className="st-btn st-btn--primary st-btn--sm" disabled={getting} onClick={onOpen}>
        {problem ? "Try again" : "Open it"}
      </button>
    </div>
  );
}

/** Goes to any page, from all of them or from an open one. */
function PagePicker() {
  const pages = useDoc((s) => s.frames);
  const open = useView((s) => s.focusedFrame);
  const view = useViewApi();
  return (
    <select
      className="pg-crumb"
      aria-label="Page"
      data-testid="reviewer-pages"
      value={open ?? ""}
      onChange={(e) => view.getState().focusFrame(e.target.value || null)}
    >
      <option value="">{pages.length === 1 ? "1 page" : `All ${pages.length} pages`}</option>
      {pages.map((p) => (
        <option key={p.id} value={p.id}>
          {p.name}
        </option>
      ))}
    </select>
  );
}

/** The ids are what the zoom menu (Navigator.tsx) hangs itself on. */
function ZoomIsland() {
  const view = useViewApi();
  const pct = useView((s) => Math.round(s.camera.zoom * 100));
  const open = useView((s) => s.popover === "zoom");
  const comments = useContext(CommentsContext);
  return (
    <div className="e-isl e-tr ed-isl ed-isl--top" data-testid="people-island">
      {comments && <CommentButtons />}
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
    </div>
  );
}

function CommentButtons() {
  const api = useCommentsApi();
  const picking = useComments((s) => s.picking);
  const open = useComments((s) => s.open);
  const count = useComments((s) => (s.on?.remarks.filter((r) => r.place).length ?? 0) + s.drafts.length);
  return (
    <>
      <button
        type="button"
        className="ed-tool"
        aria-pressed={picking}
        {...tip("Comment on a part of a page", "C")}
        aria-label="Comment"
        data-testid="reviewer-pick-on"
        onClick={() => api.pick(!picking)}
      >
        <svg viewBox="0 0 16 16" aria-hidden="true">
          <path d="M3 3.5h10v7H7.5L4.5 13v-2.5H3z" />
        </svg>
        <span className="rv-wide">Comment</span>
      </button>
      <button
        type="button"
        className="ed-tb ed-press"
        aria-expanded={open}
        {...tip("The list of comments")}
        aria-label={count === 1 ? "1 comment" : `${count} comments`}
        data-testid="reviewer-comments-on"
        onClick={api.toggle}
      >
        {count}
        <span className="rv-wide">{count === 1 ? "comment" : "comments"}</span>
      </button>
      <i className="ed-div" aria-hidden="true" />
    </>
  );
}

const DEVICES = sizeRows(DEFAULT_VIEWPORTS, true).sort((a, b) => b.width - a.width);

/** Over the open page: the way back, its size, and a fresh start. */
function OpenBar({ design, onRestart }: { design: ReviewedDesign; onRestart: (id: string) => void }) {
  const view = useViewApi();
  const doc = useDocApi();
  const id = useView((s) => s.focusedFrame);
  const index = useDoc((s) => s.frames.findIndex((f) => f.id === id));
  const page = useDoc((s) => s.frames[index]);
  // The page's own button, which had the keyboard, is gone once it is open.
  useEffect(() => {
    if (id && document.activeElement?.closest("[data-frame]")) document.querySelector<HTMLElement>('[data-testid="open-page-back"]')?.focus();
  }, [id]);
  if (!page) return null;

  const shared = design.pages[index]!;
  const resize = (w: number, h: number) => {
    const { frames, mirror } = doc.getState();
    const moved = new Map(makeRoom(page, w, h, frames).map((m) => [m.id, m]));
    mirror({ frames: frames.map((f) => (f.id === page.id ? { ...f, w, h } : { ...f, ...moved.get(f.id) })) });
  };
  const sizes = DEVICES.map((d) => ({ name: d.label, w: d.width, h: d.height }));
  if (!sizes.some((s) => s.w === shared.width && s.h === shared.height)) sizes.unshift({ name: "As shared", w: shared.width, h: shared.height });
  const now = sizes.findIndex((s) => s.w === page.w && s.h === page.h);
  return (
    <div className="ed-isl pg-bar pg-open" role="toolbar" aria-label={`${page.name}, open alone`} data-testid="open-page-bar">
      <button
        type="button"
        className="ed-tool ed-back"
        aria-label="Back to every page"
        {...tip("Back to every page", "Esc")}
        data-testid="open-page-back"
        onClick={() => view.getState().focusFrame(null)}
      >
        <svg viewBox="0 0 16 16" aria-hidden="true">
          <path d="M7 3.5L2.5 8 7 12.5M3 8h10.5" />
        </svg>
      </button>
      <i aria-hidden="true" />
      <select
        className="pg-crumb"
        aria-label="Size"
        data-testid="reviewer-size"
        value={now}
        onChange={(e) => {
          const to = sizes[Number(e.target.value)];
          if (to) resize(to.w, to.h);
        }}
      >
        {sizes.map((s, i) => (
          <option key={s.name} value={i}>
            {s.name}
          </option>
        ))}
        {now < 0 && <option value={-1}>Custom</option>}
      </select>
      <SizeFields key={page.id} w={page.w} h={page.h} onSize={resize} />
      <i aria-hidden="true" />
      <button
        type="button"
        className="ed-tool ed-back"
        aria-label="Start this page again"
        {...tip("Start this page again")}
        data-testid="reviewer-restart"
        onClick={() => onRestart(page.id)}
      >
        <svg viewBox="0 0 16 16" aria-hidden="true">
          <path d="M13 8a5 5 0 1 1-1.5-3.6M13 2.5v3h-3" />
        </svg>
      </button>
    </div>
  );
}
