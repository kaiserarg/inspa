/**
 * The switch for shortcuts of one letter, number or sign, with or without Shift (WCAG 2.2, 2.1.4: speech input sets
 * them off by accident). On by default and kept per person. Off is held in one place: a listener stops such a key before
 * any shortcut hears it, so a new shortcut needs nothing of its own. Hints read `shownKeys` and stop naming them.
 */
import { useLayoutEffect, useSyncExternalStore } from "react";
import { isTextField } from "./keys.js";
import { typingAhead } from "./overlay/typeAhead.js";

const NAME = "inspa-single-keys";

/** A cookie, as the theme's: Home and each project are on other ports, and all of them read it. */
export function singleKeysOn(doc: Document | undefined = globalThis.document): boolean {
  return !doc?.cookie?.split("; ").includes(`${NAME}=off`);
}

const listeners = new Set<() => void>();
const subscribe = (f: () => void) => {
  listeners.add(f);
  return () => void listeners.delete(f);
};

export function setSingleKeys(on: boolean, doc: Document = document): void {
  doc.cookie = `${NAME}=${on ? "on" : "off"}; path=/; max-age=31536000; samesite=strict`;
  for (const f of listeners) f();
}

export function useSingleKeys(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => singleKeysOn(),
    () => true,
  );
}

/** A letter, number or sign: not Space, an arrow, ↵, ⌫ or a key with a name. */
const CHARACTER = /^[\p{L}\p{N}!-/:-@[-`{-~−]$/u;

/** Whether the shortcut written as `keys` ("V", "⇧H", "?", "⌘K") is one character, alone or with Shift. */
export function isSingleKey(keys: string): boolean {
  return CHARACTER.test(keys.replace(/^⇧(?=.)/u, ""));
}

/** `keys` as a hint names it: nothing for a shortcut that is switched off. */
export function shownKeys(keys: string | undefined): string | undefined {
  return keys && (singleKeysOn() || !isSingleKey(keys)) ? keys : undefined;
}

type Press = Pick<KeyboardEvent, "key" | "metaKey" | "ctrlKey" | "altKey">;

/** A press that types one character: what the switch turns off (Shift is already in `key`). */
export const isCharacterPress = (e: Press): boolean => !e.metaKey && !e.ctrlKey && !e.altKey && e.key.length === 1 && e.key !== " ";

/** In an open menu a letter only finds an item of that menu. */
const inMenu = (t: EventTarget | null) => !!(t as Element | null)?.closest?.('[role="menu"], [role="listbox"]');

/** Stops a switched-off press on its way to the shortcuts. Text being typed is left alone. */
export function installSingleKeyGate(win: Window = window): () => void {
  const off = (e: KeyboardEvent) => isCharacterPress(e) && !singleKeysOn(win.document) && !isTextField(e.target) && !typingAhead();
  const early = (e: KeyboardEvent) => {
    if (off(e) && !inMenu(e.target)) e.stopImmediatePropagation();
  };
  // A menu has to hear its letter; it stops on the way up, before the window's and the document's shortcuts.
  const late = (e: KeyboardEvent) => {
    if (off(e) && inMenu(e.target)) e.stopPropagation();
  };
  win.addEventListener("keydown", early, true);
  win.document.body.addEventListener("keydown", late);
  return () => {
    win.removeEventListener("keydown", early, true);
    win.document.body.removeEventListener("keydown", late);
  };
}

/** A layout effect, so the gate listens before any shortcut of the editor does (those use effects). */
export function useSingleKeyGate(): void {
  useLayoutEffect(() => installSingleKeyGate(), []);
}
