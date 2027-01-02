/**
 * The overlay's edit commands (#561's seam for OV-6 to OV-11): what a direct edit on the canvas asks the host to do.
 * Every slot is optional; a missing one means its control shows `aria-disabled` with "Coming in the new editor", and
 * its key does nothing. The host implements each slot in its own `packages/ui/src/editor2/host*.ts` and passes them
 * all through the one optional `overlay` prop on `EditorProps`. Each part adds only its own slot's implementation.
 */
import type { DrawnAs, DrawnElement, MeasureLine } from "@inspa/protocol";
import { createContext, useContext } from "react";
import type { ElementClip } from "./clipboard.js";
import type { ElementRef } from "./selection.js";

/** What the page knows of the element a paste goes beside. */
export type PasteHints = Partial<Omit<DrawnElement, "as">>;

/** A box in a frame's own CSS px (OV-5). */
export interface OverlayRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** One measured distance (OV-5): px and the spacing token it equals, from (x1, y1) to (x2, y2) in the frame's CSS px. */
export interface OverlayRedline extends MeasureLine {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

/** The element an edit is on, by frame and source location (an `ElementRef`'s identity), and the OV-10 scope. */
export interface OverlayTarget {
  frameId: string;
  /** Its `data-inspa-src`: where it is written. */
  src: string;
  /** Which of the elements written at `src` it is. */
  nth: number;
  /** Inside a component boundary (OV-10, `boundaryOf(overlay).getState().inside`), edits go to the component file. */
  scope?: { file: string };
}

/** A read-only list the host keeps and the editor subscribes to (`useSyncExternalStore`'s shape). */
export interface OverlayFeed<T> {
  get(): T;
  subscribe(listener: () => void): () => void;
}

/** A notice's one action button (the kit's `.v-banner > button`): its words, and what it does. */
export interface NoticeOffer {
  label: string;
  /** Resolves with what happened, for the notice and the live region. */
  run: () => Promise<string>;
}

/** What a duplicate did to one file: the identity of its text before and after, and where each element and its copy are in it. */
export interface DuplicatedText {
  before: string;
  after: string;
  moved: readonly { from: string; to: string; copy: string }[];
}

export interface OverlayCommands {
  /** OV-6, OV-7: write style values (Tailwind classes or CSS) on the element; one call is one step in History. */
  setStyle?(target: OverlayTarget, values: Readonly<Record<string, string | null>>): Promise<void>;
  /** OV-8: move the element to `index` among its parent's children (the JSX order). */
  move?(target: OverlayTarget, index: number): Promise<void>;
  /** OV-9: replace the element's text. */
  text?(target: OverlayTarget, text: string): Promise<void>;
  /**
   * The selection changed (empty: nothing is selected): the host tells agents outside Inspa what "this" is. `picked` is
   * false when nobody picked anything: the same elements were found again on a page that changed.
   */
  selected?(elements: readonly ElementRef[], picked?: boolean): void;
  /** What is picked was moved by deletes that are written and drawn by now: it is where `elements` says. */
  followed?(elements: readonly ElementRef[]): void;
  /** Calls `hear` with a place (`file:line:column`) that an edit took from what was picked there. Returns the undo. */
  onLost?(hear: (place: string) => void): () => void;
  /** OV-11: lock or unlock the element written at `src` from agents (agents can never lease it; hand edits work). */
  setLock?(src: string, locked: boolean): Promise<void>;
  /** OV-11: the elements locked from agents, as the host's keys (`file:line`). */
  locks?: OverlayFeed<readonly string[]>;
  /** OV-11: the key a lock is kept under, for an element's `data-inspa-src` (the host's `lockKeyOf`). */
  lockKeyOf?(src: string): string;
  /** OV-11: where the page at `route` is written, `file:line` of its component; null when the host doesn't know. */
  pageSrc?(route: string): string | null;
  /**
   * OV-5: the distances from the selected box `from` to `to` (another element, or the selection's parent), each named
   * with the project's spacing token when it equals one. Synchronous: it runs on every hover change while ⌥ is held.
   */
  /**
   * Is this element's text a literal in the source (so it can be edited in place)? `at` is where, for the commit.
   * `text` is the element's words on the page, which lets the host find a literal passed in as a prop.
   * `offer`: when it can't be typed in place, the one thing the notice offers instead (OV-9: text that comes from
   * data "offers the fixture"); `run` resolves with what happened.
   */
  /** `where`: the text is a translation, and this names its string ("src/locales/en.json · invoices.title"; OV-9, #1005). */
  readText?(
    frameId: string,
    src: string,
    usage?: string,
    text?: string,
  ): Promise<{ editable: boolean; message?: string; at?: string; offer?: NoticeOffer; where?: string }>;
  /** Commits an in-place text edit: a deterministic code edit, no agent. Resolves with the step's description. */
  editText?(frameId: string, req: { src: string; usage?: string; text: string; before: string; at?: string }): Promise<string | null>;
  /** Duplicate or delete elements (no agent). Resolves with the step's description; `wrote` hears before that what a duplicate did to each file. */
  structure?(frameId: string, op: "duplicate" | "delete", srcs: readonly string[], wrote?: (texts: readonly DuplicatedText[]) => void): Promise<string | null>;
  /** Copy elements (no agent, no file changes): their code. `drawn` is how the page drew each; `cut`: they are deleted next. */
  copy?(frameId: string, srcs: readonly string[], drawn: readonly (readonly DrawnAs[] | null)[], cut: boolean): Promise<ElementClip>;
  /**
   * Paste copied elements beside the element at `target`, or into it (no agent). `srcs` are where they start. Called as
   * soon as the target is known, so that a change to the code from then on counts: `hints` may still be on their way.
   */
  paste?(frameId: string, target: string, clip: ElementClip, hints: PasteHints | Promise<PasteHints>): Promise<{ message: string; srcs: string[] }>;
  /** Reorder: the element at `src` goes before or after its sibling at `target` (no agent). */
  reorder?(frameId: string, src: string, target: string, where: "before" | "after"): Promise<string | null>;
  measure?(from: OverlayRect, to: OverlayRect): readonly OverlayRedline[];
}

const NONE: OverlayCommands = {};

export const OverlayCommandsContext = createContext<OverlayCommands>(NONE);

export function useOverlayCommands(): OverlayCommands {
  return useContext(OverlayCommandsContext);
}
