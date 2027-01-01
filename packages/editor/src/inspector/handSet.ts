/**
 * The set of hand edits the bar is about: what was changed by hand since the last Keep (or since this window opened), and
 * the edits Inspa couldn't write, which wait here until the person sends the set to the chat. History has the older ones.
 */
import { useMemo } from "react";
import { createStore } from "zustand/vanilla";
import { useStore } from "zustand";
import { useDoc, useSession, useView } from "../stores.js";
import { undoRouter } from "../undo/undoRouter.js";
import type { ViewState } from "../view.js";
import { type EditGroup, editsForChat, handEdits, type HandEdit, type WaitingEdit } from "./edits.js";

interface HandSetState {
  /** Edits up to here are not in the set (ms since the epoch). */
  since: number;
  waiting: readonly WaitingEdit[];
  /** The set is in the message box, to go with the next message. */
  inChat: boolean;
}

/** Outlives a reload of this window, and nothing longer: what is in the code is in History. */
const KEPT = "inspa:hand-edits";
function stored(): Pick<HandSetState, "since" | "waiting"> {
  try {
    const s = JSON.parse(globalThis.sessionStorage?.getItem(KEPT) ?? "null") as Partial<HandSetState> | null;
    if (typeof s?.since === "number" && Array.isArray(s.waiting)) return { since: s.since, waiting: s.waiting };
  } catch {
    // Nothing kept, or storage is off.
  }
  return { since: Date.now(), waiting: [] };
}

export const handSet = createStore<HandSetState>(() => ({ ...stored(), inChat: false }));
const store = () => {
  const { since, waiting } = handSet.getState();
  try {
    globalThis.sessionStorage?.setItem(KEPT, JSON.stringify({ since, waiting }));
  } catch {
    // Storage is off or full: the set lasts until a reload.
  }
};
store();
handSet.subscribe(store);

let last = Math.max(0, ...handSet.getState().waiting.map((w) => w.id));

/**
 * A hand edit Inspa can't write. No agent starts: it joins the set, until the person sends that to the
 * chat. The bar says so. */
export function leaveForChat(edit: Omit<WaitingEdit, "id">): void {
  const w: WaitingEdit = { ...edit, id: ++last };
  const add = () => handSet.setState((s) => ({ waiting: [...s.waiting, w] }));
  add();
  undoRouter.add({ undo: () => dropWaiting([w.id]), redo: add });
}

export const dropWaiting = (ids: readonly number[]): void => handSet.setState((s) => ({ waiting: s.waiting.filter((w) => !ids.includes(w.id)) }));

/** The set is dealt with: the edits in the code stay there, and the next one starts a new set. */
export const keepEdits = (): void => handSet.setState({ since: Date.now(), inChat: false });
/** The set went with a message: the chat has it now. */
export const editsSent = (): void => handSet.setState({ since: Date.now(), waiting: [], inChat: false });

const CHECK = "Check my edits and fix anything that looks off.";
const MAKE = "Make these edits.";
const BOTH = "Make the edits that aren't in the code yet, and check the rest.";
/** What the message says until the person writes their own words. */
export const reviewWords = (written: number, waiting: number): string => (!waiting ? CHECK : written ? BOTH : MAKE);

/** Takes the set out of the message, and the words that came with it when nothing was added. Returns what the message holds then. */
export function takeOutEdits(text: string): string {
  handSet.setState({ inChat: false });
  return [CHECK, MAKE, BOTH].includes(text.trim()) ? "" : text;
}

export interface HandSet {
  since: number;
  groups: EditGroup[];
  edits: HandEdit[];
  waiting: readonly WaitingEdit[];
  /** It is in the message box. */
  inChat: boolean;
}

export function useHandSet(): HandSet {
  const steps = useSession((s) => s.steps);
  const cur = useSession((s) => s.cur);
  const frames = useDoc((s) => s.frames);
  const { since, waiting, inChat } = useStore(handSet);
  return useMemo(() => {
    const groups = handEdits(steps, cur, (r) => frames.find((f) => f.route === r)?.name, { since, waiting });
    const edits = groups.flatMap((g) => g.edits);
    return { since, groups, edits, waiting, inChat: inChat && edits.length > 0 };
  }, [steps, cur, frames, since, waiting, inChat]);
}

/** The set as a message carries it. `at`: the one place in the code all of it is about, when there is one. */
export interface HandEditsSent {
  said: string;
  at?: { src: string; route?: string };
}

export function setForChat({ groups, edits, waiting }: HandSet): HandEditsSent {
  const said = editsForChat(groups, waiting);
  const [first] = edits;
  if (!first?.src || edits.some((e) => e.src !== first.src)) return { said };
  return { said, at: { src: first.src, ...(first.route ? { route: first.route } : {}) } };
}

/** On the pages as they are now, with no drawing in hand: the bar's place is free. */
const hasRoom = (s: Pick<ViewState, "draw" | "drawSelection" | "historyViewing" | "sheet">) =>
  s.draw === null && !s.drawSelection.length && s.historyViewing === null && s.sheet !== "compare";

/** The bar shows: there is something in the set, and it is not in the message box. */
export function useHandBar(): boolean {
  const room = useView(hasRoom);
  const { edits, inChat } = useHandSet();
  return room && edits.length > 0 && !inChat;
}
