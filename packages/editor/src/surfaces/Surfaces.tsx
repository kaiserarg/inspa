/**
 * The transient surfaces of the new editor (master doc › E12 Surfaces), drawn with the kit's classes
 * (@inspa/kit/surfaces.css, menu.css):
 *
 * - **Banner** (SF-6): the one banner that is true right now, top centre between the islands, from the session's
 *   `banners` signals by priority (banners.ts). V3-11 SF-8 (#1432): the app stopped ("! The app stopped responding on
 *   /invoices · Restart app") and inspa gone (Disconnected) are errors: a 1.5 px danger ring, a "!" mark and words,
 *   never colour alone, and `role="alert"` (a warn or quiet banner keeps `role="status"`).
 * - **Toasts** (SF-4): a column above the tools, newest last, three at most; the pointer on one pauses every timer.
 * - **Context menu** (SF-3): opened by `openMenu` at the pointer with a registered target's items; type to filter,
 *   arrows walk, ↵ runs, Esc closes it alone (it stops there, so an open island popover stays) and focus goes back.
 *
 * Motion (master doc › V3-01 Motion): a toast and the banner arrive on their own, so they enter on liquid's soft spring
 * (`useLiquid`, data-state/data-motion), except the Viewing banner, which comes down from the top edge on glide
 * (V3-10 MO-HI-5); reduced motion makes that the 120 ms fade. Both leave on the 120 ms fade
 * (useLeaving), reduced motion included. The menu scales .97 → 1 and fades
 * from the pointer corner in 80 ms, with no animation when a second menu replaces the first.
 */
import { shownKeys } from "../singleKeys.js";
import "@inspa/kit/surfaces.css";
import "@inspa/kit/menu.css";
import "./surfaces.css";
import { flipTo, liquid, springs } from "@inspa/kit/motion";
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type CSSProperties, type KeyboardEvent, type ReactNode } from "react";
import { useCommands, useDoc, useSession, useView, useViewApi } from "../stores.js";
import { useLiquid } from "../useLiquid.js";
import { useGlideHighlighted } from "./useGlidePill.js";
import { useLeaving } from "./useLeaving.js";
import { useGoBack } from "../history/goBack.js";
import { keyText } from "../keyText.js";
import { escEndsViewing } from "../history/viewingKeys.js";
import { BUILD_SIMPLE_TEXT, buildLine, fixBuildText, pickBanner, sessionSignals } from "./banners.js";
import { useBuildFact } from "../frames/facts.js";
import { attachToComposer, useComposerListening } from "../composer/attach.js";
import { bannerMove } from "./bannerMorph.js";
import { filterItems, menuItems, stepIndex, submenuItems, withSeparators, type MenuItem, type MenuTarget } from "./menu.js";
import { createSurfaceStack } from "./stack.js";
import { pauseUnder, toasts } from "./toasts.js";
import { tip } from "./tips.js";
import { ConfirmDialog, DropOverlay, SystemNotifications } from "./Overlays.js";
import { Tooltips } from "./Tooltips.js";
import { chromeRect, chromeWindow, toChrome } from "../settings/interfaceSize.js";

/** The open surfaces of this page (one of each kind; Esc closes the top one). */
export const surfaces = createSurfaceStack();

interface OpenMenu {
  target: MenuTarget;
  x: number;
  y: number;
  context?: unknown;
}

/** Opens `target`'s menu at a point in the window; it replaces any open menu. Nothing opens when it has no items. */
export function openMenu(target: MenuTarget, x: number, y: number, context?: unknown): boolean {
  if (!menuItems(target, context).length) return false;
  const opener = document.activeElement instanceof HTMLElement && document.activeElement !== document.body ? document.activeElement : null;
  surfaces.open<OpenMenu>("menu", { target, x, y, context }, opener);
  return true;
}

function useOpen<T>(kind: "menu"): T | null {
  const get = () => (surfaces.get(kind)?.value as T | undefined) ?? null;
  return useSyncExternalStore(surfaces.subscribe, get, get);
}

export function Surfaces() {
  return (
    <>
      <BannerSlot />
      <Toasts />
      <ContextMenu />
      <ConfirmDialog />
      <DropOverlay />
      <SystemNotifications />
      <Tooltips />
    </>
  );
}

/**
 * V3-10 MO-HI-5: the Viewing banner enters from the top edge, on glide: translateY -12 → 0, scale .96 → 1, opacity
 * 0 → 1, origin top centre. Every other banner and the toasts keep soft from y 6. Reduced motion: liquid's 120 ms fade.
 */
const VIEWING_ENTER = { spring: "glide", origin: "50% 0%", y: -12 } as const;

/** V3-11 MO-SF-14: the SF-8 banners (the app stopped, inspa gone) enter the same way: from above, on glide. */
const GLIDES_IN = new Set(["viewing", "app", "disconnected"]);

/** The screen the SF-8 banner names: the focused frame, else the selected one, else the first live screen. */
function useStoppedRoute(): string | null {
  const focused = useView((s) => s.focusedFrame);
  const selected = useView((s) => s.selected);
  return useDoc((s) => {
    const live = s.frames.filter((f) => !f.draft && f.route);
    const pick = live.find((f) => f.id === focused) ?? live.find((f) => f.id === selected) ?? live[0];
    return pick?.route ?? null;
  });
}

function BannerSlot() {
  const signals = useSession((s) => s.banners);
  const app = useSession((s) => s.app.state);
  const managed = useSession((s) => s.app.managed);
  const route = useStoppedRoute();
  const commands = useCommands();
  // SF-8: Restart app turns the island to Starting at once, but the banner stays (its button says Restarting) until the
  // app answers again; it leaves when the status says running.
  const stoppedBefore = useRef(false);
  if (app === "stopped") stoppedBefore.current = true;
  else if (app !== "starting") stoppedBefore.current = false;
  const restarting = app === "starting" && stoppedBefore.current;
  const appState = restarting ? "stopped" : app;
  const following = useSession((s) => s.people.find((p) => p.id === s.following)?.name ?? null);
  const viewing = useView((s) => s.historyViewing);
  const goBack = useGoBack(viewing?.n ?? null);
  const view = useViewApi();
  // FR-8 / SF-6 (#1728): a broken build from the frames' facts is the build banner's line (after SF-8's inspa gone and app stopped).
  const build = useBuildFact();
  const depth = useView((s) => s.depth);
  const line = buildLine(build, depth);
  const banner = pickBanner({
    ...sessionSignals({ banners: signals, app: { state: appState, managed } }, following, route),
    ...(line ? { build: line } : {}),
    ...(viewing ? { viewing: viewing.at } : {}),
  });
  // Esc while viewing (SF-6): Back to now, only while the Viewing banner is the one showing (a build broken or Following
  // banner outranks it and keeps its own Esc), and unless a sheet, popover or menu is above it or you are typing. It is
  // caught before the canvas, so the same Esc doesn't also clear the selection, and focus goes back to the History button
  // (the sheet you came from closed when viewing began).
  const showsViewing = banner?.kind === "viewing";
  useEffect(() => {
    if (!showsViewing) return;
    const onKey = (e: globalThis.KeyboardEvent) => {
      const s = view.getState();
      const state = {
        viewing: s.historyViewing,
        sheet: s.sheet,
        popover: s.popover,
        surfaceOpen: surfaces.top() !== null,
      };
      if (e.defaultPrevented || !escEndsViewing(e.key, state, e.target)) return;
      e.preventDefault();
      e.stopPropagation();
      s.viewStep(null);
      document.querySelector<HTMLElement>('[data-testid="history-entry"][aria-current]')?.focus();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [showsViewing, view]);
  // The banner that stops being true leaves on the fade while the next one (if any) enters in the same place.
  const slotRef = useRef<HTMLDivElement>(null);
  const lastRect = useRef<{ kind: string; text: string; rect: DOMRect } | null>(null);
  const kind = banner?.kind ?? null;
  const text = banner?.text ?? "";
  // MO-HI-5: the same banner with new words ("2 turns ago" → "3 turns ago") morphs its width on glide while the words
  // crossfade (BannerText); another kind in its place morphs as before. The rect is measured as drawn, so a morph that
  // starts mid-morph starts from where it is.
  useLayoutEffect(() => {
    const active = slotRef.current?.querySelector<HTMLElement>('[data-testid="editor-banner"]');
    if (!kind || !active) {
      lastRect.current = null;
      return;
    }
    const prev = lastRect.current;
    const next = active.getBoundingClientRect();
    lastRect.current = { kind, text, rect: next };
    const move = bannerMove(
      prev && { kind: prev.kind, text: prev.text, width: prev.rect.width },
      { kind, text, width: next.width },
      active.dataset.state === "opening" && prev?.kind === kind,
    );
    if (prev && move !== "none") {
      void liquid.morph(
        active,
        { left: prev.rect.left, top: prev.rect.top, width: prev.rect.width, height: prev.rect.height },
        { spring: "glide", radius: 999 },
      );
    }
  }, [kind, text]);
  const shown = useLeaving(banner ? [banner] : [], (b) => b.kind);
  if (!shown.length) return null;
  return (
    <div ref={slotRef} className="ed-banner-slot">
      {shown.map(({ item: b, closing }) => (
        <Soft
          key={b.kind}
          closing={closing}
          {...(GLIDES_IN.has(b.kind) ? VIEWING_ENTER : {})}
          className={`v-banner v-banner--${b.tone}`}
          role={closing ? undefined : b.tone === "err" ? "alert" : "status"}
          data-testid={closing ? "editor-banner-leaving" : "editor-banner"}
          data-surface="banner"
          data-kind={b.kind}
        >
          {b.kind === "app" || b.kind === "disconnected" ? (
            <i className="ed-banner-mark" aria-hidden="true">
              !
            </i>
          ) : null}
          {b.kind === "viewing" ? (
            <>
              <svg
                viewBox="0 0 16 16"
                width="16"
                height="16"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.5"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M8 2.5a5.5 5.5 0 1 1 0 11 5.5 5.5 0 0 1 0-11zM8 5v3.2l2 1.3" />
              </svg>
              <span data-testid={closing ? undefined : "history-viewing"}>
                You're looking at <b>{viewing?.at}</b>
              </span>
            </>
          ) : b.kind === "build" && depth === "draft" ? (
            BUILD_SIMPLE_TEXT
          ) : (
            b.text
          )}
          {b.kind === "build" && !closing && <BuildActions build={build} depth={depth} />}
          {b.action === "restart-app" && (
            <button
              type="button"
              className="p"
              disabled={restarting || closing}
              onClick={() => void commands.restartApp?.()}
              data-testid={closing ? undefined : "editor-banner-restart"}
            >
              {restarting ? "Restarting" : "Restart app"}
            </button>
          )}
          {b.kind === "viewing" && (
            <button
              type="button"
              onClick={() => view.getState().viewStep(null)}
              aria-keyshortcuts="Escape"
              {...tip("Back to now", "Esc")}
              data-testid={closing ? undefined : "history-back-to-now"}
            >
              Back to now
            </button>
          )}
          {b.kind === "viewing" && !closing && goBack && (
            <button type="button" className="p" disabled={goBack.busy} onClick={goBack.run} {...tip(goBack.does)} data-testid="history-banner-restore">
              {goBack.busy ? "Going back…" : "Go back to this"}
            </button>
          )}
        </Soft>
      ))}
      {kind === "build" && !build.ok && depth !== "draft" && <BuildDetail build={build} />}
    </div>
  );
}

/** Whether the build banner's detail is open (Show), shared by its button and the detail itself. */
const buildDetail = { open: false, listeners: new Set<() => void>() };
const setBuildDetail = (open: boolean) => {
  buildDetail.open = open;
  buildDetail.listeners.forEach((l) => l());
};
const subscribeBuildDetail = (l: () => void) => {
  buildDetail.listeners.add(l);
  return () => void buildDetail.listeners.delete(l);
};
const useBuildDetailOpen = () =>
  useSyncExternalStore(
    subscribeBuildDetail,
    () => buildDetail.open,
    () => buildDetail.open,
  );

/**
 * The build banner's buttons (E12 SF-6: "Build broken · TypeError in useInvoices.ts:18 · Show · Fix it"). Show opens
 * the whole error under the banner (a project-level error has no frame to open a file from); Fix it puts the error and
 * its file and line into the composer for the person to send (the crashed card's seam, AU-4). Simple: Fix it only.
 */
export function BuildActions({ build, depth }: { build: ReturnType<typeof useBuildFact>; depth: "draft" | "repo" }) {
  const open = useBuildDetailOpen();
  // Fix it puts text into the composer: with none mounted (a viewer) it would do nothing, so it isn't offered.
  const canFix = useComposerListening();
  // A new error (or the build fixed and broken again) starts closed.
  const message = build.ok ? "" : build.message;
  useEffect(() => () => setBuildDetail(false), [message]);
  return (
    <>
      {depth !== "draft" && (
        <button type="button" aria-expanded={open} aria-controls="ed-build-detail" onClick={() => setBuildDetail(!open)} data-testid="editor-build-show">
          {open ? "Hide" : "Show"}
        </button>
      )}
      {canFix && (
        <button
          type="button"
          className="p"
          onClick={() => {
            setBuildDetail(false);
            attachToComposer(fixBuildText(build, depth));
          }}
          data-testid="editor-build-fix"
        >
          Fix it
        </button>
      )}
    </>
  );
}

/** The whole build error under the banner, while Show is on: the message as the dev server said it, then file:line. */
function BuildDetail({ build }: { build: ReturnType<typeof useBuildFact> }) {
  const open = useBuildDetailOpen();
  if (!open || build.ok) return null;
  return (
    <div id="ed-build-detail" className="ed-build-detail" role="region" aria-label="Build error" data-testid="editor-build-detail">
      <pre>{build.message}</pre>
      {build.source && (
        <span className="ed-build-detail-where">
          {build.source.file}:{build.source.line}
        </span>
      )}
    </div>
  );
}

/**
 * A surface that arrives on its own (V3-01 › soft: a toast, the banner): a span that enters on liquid's soft spring when
 * it mounts and, once its store drops it (the toast timer and the banner signal own its life), leaves on the 120 ms
 * fade while `closing` (useLeaving keeps it that long): inert, hidden from assistive tech, under a `-leaving` test id
 * so the one that is there stays the only `editor-toast` / `editor-banner` of its kind.
 */
function Soft({
  children,
  closing = false,
  spring = "soft",
  origin,
  y,
  ...props
}: {
  children: ReactNode;
  closing?: boolean;
  /** The enter's spring, origin and from offset (liquid.enter): soft from y 6 unless a surface's board says otherwise. */
  spring?: "soft" | "glide";
  origin?: string;
  y?: number;
  className: string;
  role?: string | undefined;
  style?: CSSProperties;
  inert?: boolean | undefined;
  onPointerDown?: (e: React.PointerEvent<HTMLSpanElement>) => void;
  onPointerMove?: (e: React.PointerEvent<HTMLSpanElement>) => void;
  onPointerUp?: (e: React.PointerEvent<HTMLSpanElement>) => void;
  onKeyDown?: (e: KeyboardEvent<HTMLSpanElement>) => void;
  "data-testid": string;
  "data-kind"?: string;
  "data-surface": "toast" | "banner";
}) {
  const ref = useRef<HTMLSpanElement>(null);
  useLiquid(ref, closing, { spring, ...(origin ? { origin } : {}), ...(y !== undefined ? { y } : {}) });
  return (
    <span ref={ref} {...props} inert={closing || props.inert || undefined} aria-hidden={closing || props.inert || undefined}>
      {children}
    </span>
  );
}

function Toasts() {
  const now = useSyncExternalStore(toasts.subscribe, toasts.list, toasts.list);
  const list = useLeaving(now, (t) => t.id);
  const ref = useRef<HTMLDivElement>(null);
  const drag = useRef<{ id: number; startY: number; dy: number; el: HTMLSpanElement } | null>(null);
  const any = list.length > 0;
  useClearOfTools(ref, any);
  useGlideUp(ref);
  useEffect(() => (any && ref.current ? pauseUnder(ref.current) : undefined), [any]);
  if (!list.length) return null;
  return (
    <div ref={ref} className="v-toasts ed-toasts" role="status" aria-live="polite" data-testid="editor-toasts">
      {list.map(({ item: t, closing }) => (
        <span key={t.id} className="ed-toast-slot">
          <Soft
            closing={closing}
            className="v-toast ed-toast"
            data-surface="toast"
            data-testid={closing ? "editor-toast-leaving" : "editor-toast"}
            onPointerDown={(e) => {
              if (closing || (e.target as HTMLElement).closest("button")) return;
              drag.current = { id: t.id, startY: e.clientY, dy: 0, el: e.currentTarget };
            }}
            onPointerMove={(e) => {
              const d = drag.current;
              if (!d || d.id !== t.id) return;
              d.dy = Math.max(0, toChrome(e.clientY - d.startY));
              d.el.style.transform = d.dy > 0 ? `translateY(${d.dy}px)` : "";
            }}
            onPointerUp={() => {
              const d = drag.current;
              if (!d || d.id !== t.id) return;
              drag.current = null;
              d.el.style.transform = "";
              if (d.dy >= 40) toasts.dismiss(t.id);
            }}
            onKeyDown={(e) => {
              if (e.key === "Escape" && !closing) {
                e.preventDefault();
                e.stopPropagation();
                toasts.dismiss(t.id);
              }
            }}
          >
            {t.text}
            {t.undo ? (
              <button type="button" onClick={() => toasts.undo(t.id)}>
                Undo
              </button>
            ) : null}
            {t.action ? (
              <button type="button" onClick={() => toasts.act(t.id)} data-testid={closing ? undefined : "editor-toast-action"}>
                {t.action.label}
              </button>
            ) : null}
          </Soft>
        </span>
      ))}
    </div>
  );
}

/**
 * When a toast arrives under the others or one goes, the rest glide to their new place. Places are read from the
 * stack's end, which stays where it is; one that is still gliding goes on from where it is drawn.
 */
function useGlideUp(ref: { current: HTMLDivElement | null }) {
  const was = useRef(new Map<Element, number>());
  useLayoutEffect(() => {
    const stack = ref.current;
    const now = new Map<Element, number>();
    for (const el of stack ? Array.from(stack.children) : []) {
      const slot = el as HTMLElement;
      const at = slot.offsetTop - stack!.offsetHeight;
      now.set(slot, at);
      const before = was.current.get(slot);
      if (before === undefined || before === at) continue;
      const r = slot.getBoundingClientRect();
      flipTo(slot, { left: r.left, top: r.top + before - at, width: r.width, height: r.height }, { spring: springs.glide });
    }
    was.current = now;
  });
}

function useClearOfTools(ref: { current: HTMLDivElement | null }, shown: boolean) {
  useLayoutEffect(() => {
    const stack = ref.current;
    if (!shown || !stack) return;
    const host = (stack.offsetParent as HTMLElement | null) ?? stack.parentElement;
    if (!host) return;
    const place = () => {
      const bar = host.querySelector('[data-testid="editor-tools"]');
      const tools = bar ? chromeRect(bar) : null;
      if (!tools?.width) return;
      const hr = chromeRect(host);
      stack.style.setProperty("--ed-toasts-x", `${tools.left + tools.width / 2 - hr.left}px`);
      // The colours a draw tool opens sit above the tools, so a message goes above those.
      const inks = host.querySelector(".ed-inks");
      const top = Math.min(tools.top, inks ? chromeRect(inks).top : tools.top);
      stack.style.setProperty("--ed-toasts-y", `${top - hr.bottom - 8}px`);
    };
    place();
    const watch = typeof ResizeObserver === "function" ? new ResizeObserver(place) : null;
    watch?.observe(stack);
    const tools = host.querySelector('[data-testid="editor-tools"]');
    if (tools) watch?.observe(tools);
    const mo = typeof MutationObserver === "function" ? new MutationObserver(place) : null;
    mo?.observe(host, { childList: true, subtree: true, attributes: true, attributeFilter: ["data-empty", "data-open", "data-state"] });
    window.addEventListener("resize", place);
    return () => {
      watch?.disconnect();
      mo?.disconnect();
      window.removeEventListener("resize", place);
    };
  }, [ref, shown]);
}

const MENU_LABEL: Record<string, string> = {
  canvas: "Canvas menu",
  "rail-row": "Screen menu",
  "layers-row": "Layer menu",
  "flows-row": "Flow menu",
  "decision-row": "Decision menu",
  "library-card": "Component menu",
  note: "Note menu",
};
const MENU_W = 248;
const MENU_ROW = 28;

function ContextMenu() {
  const open = useOpen<OpenMenu>("menu");
  const last = useRef<OpenMenu | null>(null);
  const swapped = open !== null && last.current !== null && last.current !== open;
  useEffect(() => {
    last.current = open;
  }, [open]);
  if (!open) return null;
  return <MenuBody key={`${open.target}:${open.x}:${open.y}`} open={open} animate={!swapped} />;
}

function MenuBody({ open }: { open: OpenMenu; animate: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const pill = useRef<HTMLSpanElement>(null);
  const [query, setQuery] = useState("");
  const [at, setAt] = useState(-1);
  const [sub, setSub] = useState<{ index: number; items: MenuItem[] } | null>(null);
  /** The row of the submenu that is highlighted; -1 while the keys are still in the menu itself. */
  const [subAt, setSubAt] = useState(-1);
  const subRef = useRef<HTMLDivElement>(null);
  const openSub = (next: { index: number; items: MenuItem[] } | null, first = -1) => {
    setSub(next);
    setSubAt(first);
  };
  const all = menuItems(open.target, open.context);
  const shown = filterItems(all, query);
  const rows = withSeparators(shown, all);
  // Where the press was and the window, in the menu's own px.
  const press = { x: toChrome(open.x), y: toChrome(open.y) };
  const view = chromeWindow();

  useLiquid(ref, false, {
    spring: "glide",
    origin: `${press.x + MENU_W > view.width - 8 ? "right" : "left"} ${press.y + all.length * MENU_ROW + 48 > view.height - 8 ? "bottom" : "top"}`,
  });
  useGlideHighlighted(ref, pill, ".ed-ctx-row");

  // Inside the window: flip left or up from the pointer when it would run off.
  const h = all.length * MENU_ROW + 48;
  const left = press.x + MENU_W > view.width - 8 ? Math.max(8, press.x - MENU_W) : press.x;
  const top = press.y + h > view.height - 8 ? Math.max(8, press.y - h) : press.y;
  const origin = `${left < press.x ? "right" : "left"} ${top < press.y ? "bottom" : "top"}`;
  // A flipped menu is anchored by its far edge at the pointer, so its real size (not the estimate) decides where it sits.
  const place: React.CSSProperties = top < press.y && press.y - h >= 8 ? { bottom: view.height - press.y, left } : { top, left };

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.focus();
  }, []);

  // A press anywhere else closes it, with no refocus (the press put focus where it wanted).
  useEffect(() => {
    const onDown = (e: PointerEvent) => {
      if (ref.current?.contains(e.target as Node)) return;
      surfaces.close("menu");
    };
    const onScroll = () => surfaces.close("menu");
    document.addEventListener("pointerdown", onDown, true);
    window.addEventListener("blur", onScroll);
    return () => {
      document.removeEventListener("pointerdown", onDown, true);
      window.removeEventListener("blur", onScroll);
    };
  }, []);

  // The submenu beside its row, flipped and lifted so all of it stays in the window (a long one scrolls).
  useLayoutEffect(() => {
    const menu = ref.current;
    const el = subRef.current;
    const row = sub && menu?.querySelectorAll<HTMLElement>(".ed-ctx-row")[sub.index];
    if (!menu || !el || !row) return;
    const over = menu.offsetLeft + menu.offsetWidth + 4 + el.offsetWidth > window.innerWidth - 8;
    el.style.left = over ? `${-el.offsetWidth - 4}px` : "";
    const top = Math.min(row.offsetTop - 4, window.innerHeight - 8 - menu.offsetTop - el.offsetHeight);
    el.style.top = `${Math.max(8 - menu.offsetTop, top)}px`;
  }, [sub]);

  const pointed = sub?.items[subAt];
  const pointedId = pointed?.id;
  useEffect(() => {
    if (!pointed) return;
    subRef.current?.querySelector("[data-highlighted]")?.scrollIntoView?.({ block: "nearest" });
    return pointed.point?.();
    // By id: the items are built anew on every render.
  }, [pointedId]);

  const run = (item: MenuItem | undefined, first = -1) => {
    if (!item) return;
    const kids = submenuItems(item);
    if (kids.length > 0 && !item.run) {
      openSub({ index: shown.indexOf(item), items: kids }, first);
      return;
    }
    surfaces.close("menu", true);
    item.run?.();
  };

  const hoverTimer = useRef(0);
  useEffect(() => () => window.clearTimeout(hoverTimer.current), []);

  const onKey = (e: KeyboardEvent) => {
    if (e.key === "Escape") {
      // Esc closes only the top surface: it stops here, so an island popover under it stays open.
      e.preventDefault();
      e.stopPropagation();
      if (sub) {
        openSub(null);
        return;
      }
      if (query) {
        setQuery("");
        setAt(-1);
      } else surfaces.closeTop();
      return;
    }
    if (e.key === "ArrowLeft" && sub) {
      e.preventDefault();
      e.stopPropagation();
      openSub(null);
      return;
    }
    if (e.key === "ArrowRight" && at >= 0) {
      const cur = shown[at];
      const kids = cur ? submenuItems(cur) : [];
      if (kids.length) {
        e.preventDefault();
        e.stopPropagation();
        openSub({ index: at, items: kids }, 0);
      }
      return;
    }
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      e.stopPropagation();
      const dir = e.key === "ArrowDown" ? 1 : -1;
      if (sub && subAt >= 0) return setSubAt(stepIndex(subAt, sub.items.length, dir));
      openSub(null);
      setAt((i) => stepIndex(i, shown.length, dir));
      return;
    }
    if (e.key === "Enter") {
      e.preventDefault();
      e.stopPropagation();
      run(sub && subAt >= 0 ? sub.items[subAt] : shown[at < 0 ? 0 : at], 0);
      return;
    }
    if (e.key === "Backspace") {
      e.preventDefault();
      e.stopPropagation();
      openSub(null);
      setQuery((q) => q.slice(0, -1));
      setAt(-1);
      return;
    }
    if (e.key.length === 1 && !e.metaKey && !e.ctrlKey && !e.altKey) {
      // Type to filter; the canvas's own keys never see these.
      e.preventDefault();
      e.stopPropagation();
      openSub(null);
      setQuery((q) => q + e.key);
      setAt(0);
    }
  };

  return (
    <div
      ref={ref}
      className="v-menu ed-ctx"
      role="menu"
      aria-label={MENU_LABEL[open.target] ?? "Menu"}
      tabIndex={-1}
      data-testid="editor-context-menu"
      data-surface="menu"
      data-target={open.target}
      style={{ ...place, transformOrigin: origin }}
      onKeyDown={onKey}
      onContextMenu={(e) => e.preventDefault()}
    >
      <span ref={pill} className="ed-list-hl" data-glide="menu-hover" aria-hidden="true" />
      {query ? (
        <span className="v-li v-li--dim ed-ctx-q" data-testid="editor-context-filter">
          {query}
        </span>
      ) : null}
      {rows.length ? (
        rows.map(({ item, sep }, n) => {
          const kids = submenuItems(item);
          return (
            <span key={item.id} style={{ display: "contents" }}>
              {sep ? <span className="v-sep" role="separator" /> : null}
              <button
                type="button"
                role="menuitem"
                aria-haspopup={kids.length ? "menu" : undefined}
                aria-expanded={kids.length ? sub?.index === n : undefined}
                className="v-li ed-ctx-row"
                tabIndex={-1}
                data-testid={`editor-ctx-${item.id}`}
                {...(n === at ? { "data-highlighted": "" } : {})}
                onPointerEnter={() => {
                  setAt(n);
                  window.clearTimeout(hoverTimer.current);
                  if (kids.length) {
                    if (sub?.index !== n) hoverTimer.current = window.setTimeout(() => openSub({ index: n, items: kids }), 120);
                  } else if (sub) {
                    openSub(null);
                  }
                }}
                onClick={() => run(item)}
              >
                {item.label}
                {shownKeys(item.keys) ? <span className="k2">{keyText(item.keys!)}</span> : kids.length ? <span className="k2">›</span> : null}
              </button>
            </span>
          );
        })
      ) : (
        <span className="v-none">Nothing matches</span>
      )}
      {sub && (
        <div
          ref={subRef}
          className="v-menu ed-ctx-sub"
          role="menu"
          data-testid="editor-context-submenu"
          data-surface="menu"
          data-state="open"
          data-motion="snap"
          onPointerLeave={() => setSubAt(-1)}
        >
          {sub.items.map((child, n) => (
            <button
              key={child.id}
              type="button"
              role="menuitem"
              className="v-li"
              tabIndex={-1}
              data-testid={`editor-ctx-${child.id}`}
              {...(n === subAt ? { "data-highlighted": "" } : {})}
              // A move, not an enter: a list scrolled by the keys slides under a still pointer.
              onPointerMove={() => setSubAt(n)}
              onClick={() => run(child)}
            >
              {child.label}
              {shownKeys(child.keys) ? <span className="k2">{keyText(child.keys!)}</span> : null}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
