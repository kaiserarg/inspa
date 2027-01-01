/**
 * The two first-run hints, one at a time: how to change words by hand (beside Edit) until the first change by hand, then
 * where to ask (above the message box) until the first message. Each goes when that is done or when it is closed, and
 * stays gone across starts (keptView carries the key); Help's "Show the hints again" brings both back. Both wait while
 * the note about the open page is above the message box, so only one box asks to be read there.
 */
import { useSyncExternalStore } from "react";
import { can } from "../people/roles.js";
import { useRole } from "../people/useRole.js";
import { useOverlayCommands } from "../overlay/commands.js";

export type Hint = "edit" | "chat";

export const HINTS_KEY = "inspa.editor.hints";
/** Set by the greeting the hints replace: whoever had that one isn't new. */
const GREETED_KEY = "inspa.editor.welcomed";

const ALL: readonly Hint[] = ["edit", "chat"];

/** The hints already gone. With no storage to remember in, there are none to show: they would come back every time. */
export function readDone(storage: Pick<Storage, "getItem"> | undefined = globalThis.localStorage): readonly Hint[] {
  try {
    if (!storage) return ALL;
    const kept = storage.getItem(HINTS_KEY);
    if (kept === null) return storage.getItem(GREETED_KEY) ? ALL : [];
    return ALL.filter((h) => kept.split(",").includes(h));
  } catch {
    return ALL;
  }
}

// Read when first asked for, not when this file loads: the kept view is put into storage before the editor renders.
let held: readonly Hint[] | null = null;
const listeners = new Set<() => void>();
const doneNow = (): readonly Hint[] => held ?? readDone();
const subscribe = (on: () => void) => {
  listeners.add(on);
  return () => void listeners.delete(on);
};

function keep(done: readonly Hint[]): void {
  held = done;
  try {
    globalThis.localStorage?.setItem(HINTS_KEY, done.join(","));
  } catch {
    // Storage is off or full: gone until the next start.
  }
  for (const on of listeners) on();
}

/** The thing is done, or the hint was closed. */
export function hintDone(hint: Hint): void {
  const done = doneNow();
  if (!done.includes(hint)) keep([...done, hint]);
}

export const showHintsAgain = (): void => keep([]);

let noted = false;
const noteUp = (): boolean => noted;

/** The note about the open page is up, or gone: the hints wait for it. */
export function setPageNote(up: boolean): void {
  noted = up;
  for (const on of listeners) on();
}

/** The one to show now, given what this person can do here. */
export const currentHint = (done: readonly Hint[], able: Record<Hint, boolean>): Hint | null => ALL.find((h) => able[h] && !done.includes(h)) ?? null;

export function useHint(): Hint | null {
  const role = useRole();
  const { editText } = useOverlayCommands();
  const done = useSyncExternalStore(subscribe, () => doneNow().join());
  const waiting = useSyncExternalStore(subscribe, noteUp);
  return waiting ? null : currentHint(done.split(",") as Hint[], { edit: can(role, "edit") && !!editText, chat: can(role, "prompt") });
}
