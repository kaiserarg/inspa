/**
 * Copy, cut and paste the elements of a page, with no agent: ⌘C ⌘X ⌘V, the right-click menu and the selection bar's ⋯.
 *
 * A paste goes beside what is selected, or into it when it is a box that holds things (core `edit/paste.ts` decides from
 * the code), and is selected once the page shows it: pressing ⌘V again puts the next one after it, so one badge becomes a row.
 */
import type { DrawnElement } from "@inspa/protocol";
import { useEffect, useRef } from "react";
import { isTextField } from "../keys.js";
import { overlayLink } from "../layers/overlayLink.js";
import { type MenuItem, registerMenu } from "../surfaces/menu.js";
import type { ViewStore } from "../view.js";
import type { Bridge } from "./bridge.js";
import { copiedElements, holdElements } from "./clipboard.js";
import type { OverlayCommands } from "./commands.js";
import { deleteSelection, isGoing } from "./deleting.js";
import type { ElementRef, OverlayStore } from "./selection.js";

export interface CopyPasteDeps {
  view: ViewStore;
  store: OverlayStore;
  commands: OverlayCommands;
  bridge: (frameId: string) => Bridge | undefined;
  /** The page's own outermost element, for a paste with only the page selected. */
  pageRoot: (frameId: string) => ElementRef | null;
  structure: (op: "duplicate" | "delete") => void;
  notify: (text: string, failed?: boolean) => void;
}

export interface CopyPaste {
  copy: () => void;
  cut: () => void;
  paste: () => void;
  /** What a menu offers for the selection, each only when it can be done, with `layers` (Select layer) before Delete. */
  items: (layers?: MenuItem) => MenuItem[];
}

/** How long a paste may take to show on the page before the next one goes ahead without it. */
const SHOWS_MS = 6000;
const RETRY_MS = 120;

const reason = (e: unknown) => (e instanceof Error ? e.message : String(e));
const siteOf = (el: ElementRef) => el.usage ?? el.src;
const nameOf = (els: readonly ElementRef[]) => (els.length === 1 ? els[0]!.name : `${els.length} elements`);
const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** The one of `els` that is last in the code: what is pasted beside several goes after them all. */
export function lastOf(els: readonly ElementRef[]): ElementRef {
  const at = (el: ElementRef) => /^(.*):(\d+):(\d+)$/.exec(siteOf(el))?.slice(1) ?? ["", "0", "0"];
  return els.reduce((a, b) => {
    const [x, y] = [at(a), at(b)];
    return x[0] === y[0] && (Number(x[1]) - Number(y[1]) || Number(x[2]) - Number(y[2])) > 0 ? a : b;
  });
}

export function useCopyPaste(deps: CopyPasteDeps): CopyPaste {
  const d = useRef(deps);
  d.current = deps;
  /** Pastes take their turn: each goes after the one before it, once that is on the page. */
  const turn = useRef<Promise<void>>(Promise.resolve());
  /** How many pastes were asked for. */
  const asked = useRef(0);
  /** The last paste that failed: where it was to go, and how many were asked for by then. */
  const failed = useRef({ pick: "", asked: 0 });

  const drawn = async (els: readonly ElementRef[]): Promise<(DrawnElement | null)[]> => {
    const items = els.map(({ src, usage, nth }) => ({ src, nth, ...(usage ? { usage } : {}) }));
    const m = await d.current.bridge(els[0]!.frameId)?.request({ type: "inspa:get-drawn", items }, "inspa:drawn");
    return els.map((_, i) => m?.items[i] ?? null);
  };

  const take = async (els: readonly ElementRef[], cut: boolean): Promise<readonly ElementRef[] | null> => {
    const { commands, notify } = d.current;
    if (!els.length || !commands.copy) return null;
    try {
      const as = (await drawn(els)).map((one) => one && one.as);
      holdElements(await commands.copy(els[0]!.frameId, els.map(siteOf), as, cut));
      return els;
    } catch (e) {
      notify(`Couldn't ${cut ? "cut" : "copy"}: ${reason(e)}`, true);
      return null;
    }
  };

  /** What is picked, unless it is being deleted: its place in the code can be another element's by now. */
  const picked = () => {
    const els = d.current.store.getState().selection;
    return isGoing(els) ? [] : els;
  };
  const copy = () => void take(picked(), false).then((els) => els && d.current.notify(`Copied ${nameOf(els)}`));
  const cut = () => {
    const els = picked();
    if (!els.length) return;
    void deleteSelection(d.current.store, els, async () => {
      const { structure } = d.current.commands;
      if (!(await take(els, true)) || !structure) return null;
      const { notify } = d.current;
      return structure(els[0]!.frameId, "delete", els.map(siteOf)).then(
        (message) => (notify(`Cut ${nameOf(els)}`), message),
        (e) => (notify(`Copied ${nameOf(els)}, but couldn't remove it: ${reason(e)}`, true), null),
      );
    });
  };

  /** What a page has, by where it is written: another list once it draws the change. Null while it doesn't know them all. */
  const drawnSites = async (frameId: string): Promise<string | null> => {
    const m = await d.current.bridge(frameId)?.request({ type: "inspa:get-boxes" }, "inspa:boxes");
    return m && !m.pending ? m.boxes.map((b) => `${b.src} ${b.usage ?? ""}`).join("\n") : null;
  };

  /** Selects what was pasted at `srcs` once the page shows it, which it does when it no longer has what it had `before`. */
  const show = async (frameId: string, srcs: readonly string[], before: string | null) => {
    const { view, store } = d.current;
    const { picks } = store.getState();
    for (const until = Date.now() + SHOWS_MS; Date.now() < until; await wait(RETRY_MS)) {
      // They picked something else meanwhile: it stays picked.
      const now = store.getState();
      if (now.selection.length && now.picks !== picks) return;
      const sites = await drawnSites(frameId);
      if (sites === null || sites === before) continue;
      const found = srcs.map((s) => overlayLink(view)?.resolve(frameId, s, 0) ?? null);
      if (found.every((f) => f !== null)) return store.getState().setSelection(found);
    }
  };

  const pasteNow = async (nth: number) => {
    const { view, store, commands, notify, pageRoot } = d.current;
    const clip = copiedElements();
    if (!clip || !commands.paste) return;
    const els = picked();
    const page = view.getState().selected;
    const pick = `${store.getState().picks} ${page}`;
    // It waited for one that failed, and nothing was picked since: it was to go to the same place.
    if (nth <= failed.current.asked && pick === failed.current.pick) return;
    const target = els.length ? lastOf(els) : page && pageRoot(page);
    if (!target) return notify("Pick a page, or something on it, to paste into.", true);
    const { frameId } = target;
    try {
      const onPage = Promise.all([drawn([target]), drawnSites(frameId)]);
      const hints = onPage.then(([[is]]) => (is ? { leaf: is.leaf, inline: is.inline, inlineInside: is.inlineInside } : {}));
      const done = await commands.paste(frameId, els.length ? siteOf(target) : target.src, clip, hints);
      notify(done.message);
      await show(frameId, done.srcs, (await onPage)[1]);
    } catch (e) {
      failed.current = { pick, asked: asked.current };
      notify(`Couldn't paste: ${reason(e)}`, true);
    }
  };
  const paste = () => {
    const nth = ++asked.current;
    turn.current = turn.current.then(() => pasteNow(nth));
  };

  const items = (layers?: MenuItem): MenuItem[] => {
    const { store, commands, structure } = d.current;
    const some = store.getState().selection.length > 0;
    const can = (cmd: unknown, run: () => void) => (some && cmd ? run : undefined);
    return [
      { id: "copy", label: "Copy", keys: "⌘C", run: can(commands.copy, copy) },
      { id: "cut", label: "Cut", keys: "⌘X", run: can(commands.copy && commands.structure, cut) },
      { id: "paste", label: "Paste", keys: "⌘V", run: commands.paste && copiedElements() ? paste : undefined },
      { id: "duplicate", label: "Duplicate", keys: "⌘D", run: can(commands.structure, () => structure("duplicate")) },
      ...(layers ? [layers] : []),
      { id: "delete", label: "Delete", keys: "⌫", danger: true, group: true, run: can(commands.structure, () => structure("delete")) },
    ];
  };

  const now = { copy, cut, paste, items };
  const latest = useRef(now);
  latest.current = now;
  useEffect(() => {
    const off = registerMenu("element", (layers) => latest.current.items(layers as MenuItem | undefined));
    const onKey = (e: KeyboardEvent) => {
      const { view, store, commands } = d.current;
      if (e.defaultPrevented || e.isComposing || !(e.metaKey || e.ctrlKey) || e.shiftKey || e.altKey) return;
      const key = e.key.toLowerCase();
      if (key !== "c" && key !== "x" && key !== "v") return;
      const s = store.getState();
      if (s.interact || view.getState().historyViewing || isTextField(e.target) || document.activeElement instanceof HTMLIFrameElement) return;
      if (e.target instanceof Element && e.target.closest('[role="dialog"], [role="alertdialog"]')) return;
      if (key === "v") {
        if (!commands.paste || !copiedElements()) return;
        e.preventDefault();
        return latest.current.paste();
      }
      // Words picked in a panel are what ⌘C copies then, as anywhere.
      if (!s.selection.length || !commands.copy || !(window.getSelection()?.isCollapsed ?? true)) return;
      e.preventDefault();
      if (key === "c") latest.current.copy();
      else latest.current.cut();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      off();
      window.removeEventListener("keydown", onKey);
    };
  }, []);
  return now;
}
