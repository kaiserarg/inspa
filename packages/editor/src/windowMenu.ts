/**
 * The desktop app's menu bar as this editor answers it: each item does what its key or button here does. The host
 * (`commands.windowMenu`) carries the asks in, and out what the menu needs to know to grey its items. Without it, a
 * browser or a Windows window, nothing here runs.
 */
import { useEffect } from "react";
import { idleField, isTextField } from "./keys.js";
import type { EditorCommands } from "./stores.js";
import type { ViewStore } from "./view.js";

export type MenuAsk = "settings" | "shortcuts" | "help" | "report" | "undo" | "redo";

export interface MenuCan {
  undo: boolean;
  redo: boolean;
  /** A text field has the focus: Undo and Redo are its own, and the menu leaves them to the system. */
  text: boolean;
}

export interface WindowMenu {
  say(can: MenuCan): void;
  on(hear: (ask: MenuAsk) => void): () => void;
}

/** Whether ⌘Z at `el` is the text's own. A frame with the focus runs an app someone may be typing in. */
export const textHasUndo = (el: Element | null): boolean => el?.tagName === "IFRAME" || (isTextField(el) && !idleField(el));

/** Calls `changed` whenever the focus, or whether a field is being edited, may have changed. */
export function watchTextFocus(changed: () => void, doc: Document = document): () => void {
  // After the event: on focusout the next element doesn't have the focus yet.
  const later = () => void setTimeout(changed, 0);
  const events = ["focusin", "focusout", "input", "keyup"] as const;
  for (const name of events) doc.addEventListener(name, later, true);
  // The focus going into a frame fires nothing in this document but the window's blur.
  doc.defaultView?.addEventListener("blur", later);
  return () => {
    for (const name of events) doc.removeEventListener(name, later, true);
    doc.defaultView?.removeEventListener("blur", later);
  };
}

export function useWindowMenu(view: ViewStore, commands: EditorCommands): void {
  useEffect(() => {
    const menu = commands.windowMenu;
    if (!menu) return;
    let said = "";
    const say = () => {
      const can = { undo: !!commands.undo, redo: !!commands.redo, text: textHasUndo(document.activeElement) };
      const now = JSON.stringify(can);
      if (now !== said) menu.say(can);
      said = now;
    };
    const off = menu.on((ask) => {
      if (ask === "undo") void commands.undo?.();
      else if (ask === "redo") void commands.redo?.();
      else view.getState().openSheet(ask === "report" ? "help" : ask, ask === "report" ? "report" : ask === "help" ? "general" : undefined);
    });
    const unwatch = watchTextFocus(say);
    say();
    return () => {
      off();
      unwatch();
    };
  }, [view, commands]);
}
