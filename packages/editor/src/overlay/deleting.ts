/**
 * Deleting what is picked (Delete, the bars' and menus' Delete, Cut). Until the code is written the elements stay picked,
 * so a question about them can be answered; then nothing is, as the next element can now be written at their place in the
 * code, where looking for them again would pick it.
 */
import type { ElementRef, OverlayStore } from "./selection.js";

/** The selections being deleted now. One is known by its array: picking anything, the same elements too, makes another. */
const going = new WeakSet<readonly ElementRef[]>();

/** `sel` is being deleted: nothing else is done to it, and it isn't looked for in what the page draws meanwhile. */
export const isGoing = (sel: readonly ElementRef[]): boolean => going.has(sel);

/** Deletes `sel` with `run`, which answers null when it was left for the chat. What was picked meanwhile stays picked. */
export async function deleteSelection(store: OverlayStore, sel: readonly ElementRef[], run: () => Promise<string | null>): Promise<string | null> {
  going.add(sel);
  try {
    const message = await run();
    if (message !== null && store.getState().selection === sel) store.getState().select(null);
    return message;
  } finally {
    going.delete(sel);
  }
}
