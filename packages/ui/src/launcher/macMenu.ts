/**
 * Inspa's window and the Mac app's menu bar (apps/desktop, system.rs MACOS_MENU). The window says what can be used
 * now (`menu_state`), and the app calls `window.__inspaMenu` when an item is chosen. Each item goes to what the window
 * or the tab in front already does for its button or key.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { isTextField, watchTextFocus, type MenuAsk, type MenuCan } from "@inspa/editor/settings";
import { isMacApp } from "../shell/macApp.js";

/** What Home does for the menu, whichever tab is in front. */
export interface HomeMenu {
  /** The projects under File › Open Recent, the newest first. */
  recent: ReadonlyArray<{ path: string; name: string }>;
  open(): void;
  openRecent(path: string): void;
  show(what: "settings" | "help" | "report"): void;
}

/** What `menu_state` (apps/desktop, system.rs) is told. */
export interface MenuState {
  /** A project's tab is in front. */
  tab: boolean;
  /** Its editor is there to be asked. */
  editor: boolean;
  undo: boolean;
  redo: boolean;
  /** A text field has the focus. */
  text: boolean;
  recent: ReadonlyArray<{ path: string; name: string }>;
}

/** As many as Open Recent lists. */
export const RECENT = 10;

export type MenuClick = MenuAsk | "open" | "recent" | "home" | "close-tab";

interface MenuWindow extends Window {
  __TAURI__?: { core?: { invoke?: (cmd: string, args: object) => Promise<unknown> } };
  __inspaMenu?: (ask: MenuClick, path?: string) => void;
}

export interface MacMenuHost {
  menu: HomeMenu | undefined;
  /** The tab in front; null on Home. */
  active: string | null;
  ask(tab: string, ask: MenuAsk): void;
  home(): void;
  closeTab(): void;
}

/** Returns what to call with what a tab says of itself. */
export function useMacMenu(host: MacMenuHost): (tab: string, can: MenuCan) => void {
  const now = useRef(host);
  now.current = host;
  const cans = useRef(new Map<string, MenuCan>());
  const [said, setSaid] = useState(0);
  const heard = useCallback((tab: string, can: MenuCan) => {
    cans.current.set(tab, can);
    setSaid((n) => n + 1);
  }, []);

  const win = window as MenuWindow;
  const invoke = isMacApp("__TAURI__" in win) ? win.__TAURI__?.core?.invoke : undefined;
  const last = useRef("");
  const tell = useRef(() => {});
  tell.current = () => {
    if (!invoke) return;
    const { active, menu } = now.current;
    const can = active ? cans.current.get(active) : undefined;
    const el = document.activeElement;
    // The focus in a tab's frame is wherever the tab says it is.
    const text = el?.tagName === "IFRAME" ? !!can?.text : isTextField(el);
    const state: MenuState = {
      tab: active !== null,
      editor: !!can,
      undo: !!can?.undo,
      redo: !!can?.redo,
      text,
      recent: (menu?.recent ?? []).slice(0, RECENT),
    };
    const json = JSON.stringify(state);
    if (json === last.current) return;
    last.current = json;
    void invoke("menu_state", { state }).catch(() => {
      last.current = "";
    });
  };
  useEffect(() => tell.current(), [host.active, host.menu?.recent, said]);

  useEffect(() => {
    if (!invoke) return;
    const unwatch = watchTextFocus(() => tell.current());
    win.__inspaMenu = (ask, path) => {
      const { menu, active, home, closeTab } = now.current;
      if (ask === "open") menu?.open();
      else if (ask === "recent") {
        if (path) menu?.openRecent(path);
      } else if (ask === "home") home();
      else if (ask === "close-tab") closeTab();
      else if (active) now.current.ask(active, ask);
      else if (ask === "settings" || ask === "help" || ask === "report") menu?.show(ask);
    };
    return () => {
      unwatch();
      delete win.__inspaMenu;
    };
  }, [invoke, win]);

  return heard;
}
