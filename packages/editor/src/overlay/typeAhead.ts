/**
 * What is typed after a double-click on text and before the page is ready to take it (the host is still looking up where
 * the words are written). Kept in order and handed over when typing begins, so no letter is lost or read as a shortcut.
 */
import { isTextField } from "../keys.js";

export interface TypedAhead {
  /** The letters typed so far, to go in at the caret; absent when nothing was typed. */
  typed?: string;
  /** Letters before the caret to delete first (Backspace past what was typed). */
  back?: number;
  /** ⌘A came first: all the text is selected, and what was typed replaces it. */
  all?: true;
  /** ↵ came after it: keep the text and stop. */
  done?: true;
}

export interface TypeAhead {
  stop: () => TypedAhead;
}

/**
 * Listens until `stop`, or until `wanted` says the text is no longer the one being opened. `from`: typed already.
 * `cancel`: Esc after typing drops it all, and the text is not to be opened any more.
 */
let listening = 0;
/** Whether letters are being kept for a text that is opening: those are typing, not shortcuts. */
export const typingAhead = (): boolean => listening > 0;

export function typeAhead(wanted: () => boolean, from: TypedAhead = {}, cancel: () => void = () => {}): TypeAhead {
  let { typed, back = 0, all, done } = from;
  const onKey = (e: KeyboardEvent) => {
    if (!wanted()) return void stop();
    if (e.isComposing || isTextField(e.target)) return;
    const mod = e.metaKey || e.ctrlKey;
    if (mod && e.key.toLowerCase() === "a") {
      if (!done) [typed, back, all] = [undefined, 0, true];
    } else if (mod || (e.altKey && e.key.length > 1)) return;
    else if (e.key === "Enter" || e.key === "Escape") {
      if (typed === undefined && !back) return;
      if (e.key === "Escape") {
        stop();
        [typed, back, all, done] = [undefined, 0, undefined, undefined];
        cancel();
      } else done = true;
    } else if (e.key === "Backspace") {
      if (done) void 0;
      else if (typed) typed = typed.slice(0, -1);
      else if (all) typed = "";
      else back++;
    } else if (e.key.length === 1) {
      if (!done) typed = (typed ?? "") + e.key;
    } else return;
    e.preventDefault();
    e.stopImmediatePropagation();
  };
  let on = true;
  const stop = (): TypedAhead => {
    if (on) listening--;
    on = false;
    window.removeEventListener("keydown", onKey, true);
    return { ...(typed !== undefined ? { typed } : {}), ...(back ? { back } : {}), ...(all ? { all } : {}), ...(done ? { done } : {}) };
  };
  listening++;
  window.addEventListener("keydown", onKey, true);
  return { stop };
}
