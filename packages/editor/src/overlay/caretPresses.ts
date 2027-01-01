/**
 * The pointer on text being edited in place. The canvas has the pointer, not the page under it, so each press on the text
 * is sent to the page as where its caret goes: a click moves it, a drag or Shift selects up to there, a double-click takes
 * the word and a triple-click all of it. The page keeps the keyboard, so typing goes on. A press anywhere else,
 * on the canvas or a side panel, ends the edit and does what it always does.
 */
import { THRESHOLD } from "./ElementMarquee.js";

/** Presses closer together than this are a double-click. */
const DOUBLE_MS = 500;

export interface CaretPress {
  x: number;
  y: number;
  extend?: true;
  unit?: "word" | "all";
}

export interface CaretPressDeps {
  /** The canvas. */
  root: HTMLElement;
  /** The text's box on the screen, as it is now. */
  box: () => Pick<DOMRect, "left" | "top" | "right" | "bottom"> | null;
  /** Where the pointer is on the page, in the page's px. */
  point: (e: MouseEvent) => { x: number; y: number } | null;
  send: (press: CaretPress) => void;
  /** A press off the text. The empty canvas and a panel's blank parts would not take the keyboard from the page. */
  away: () => void;
}

/** Listens until the returned function is called. */
export function caretPresses({ root, box, point, send, away }: CaretPressDeps): () => void {
  let dragging = false;
  /** The press under way began on the text: the mouse events that come of it are its own, wherever it ends. */
  let ours = false;
  /** The last press, to count the next one as its double or triple. The double-click that opened the text is not counted. */
  let last = { at: -Infinity, x: 0, y: 0, count: 0 };
  const onText = (e: MouseEvent): boolean => {
    const t = e.target as Element | null;
    if (!t?.closest?.(".ed-frame, .ed-resize, .ed-spacing") || !root.contains(t) || root.dataset.space !== undefined) return false;
    const b = box();
    return !!b && e.clientX >= b.left && e.clientX <= b.right && e.clientY >= b.top && e.clientY <= b.bottom;
  };
  const take = (e: Event) => {
    e.preventDefault();
    e.stopImmediatePropagation();
  };
  // The canvas picks and drags on `pointerdown`; the keyboard leaves the page on `mousedown`. Neither may see the press.
  const onDown = (e: PointerEvent) => {
    ours = e.button === 0 && onText(e);
    if (!ours) {
      const t = e.target as Element | null;
      if (e.button === 0 && !t?.closest("[data-testid=editor-selbar]")) away();
      return;
    }
    take(e);
    dragging = true;
    const near = e.timeStamp - last.at < DOUBLE_MS && Math.hypot(e.clientX - last.x, e.clientY - last.y) < THRESHOLD;
    last = { at: e.timeStamp, x: e.clientX, y: e.clientY, count: near ? last.count + 1 : 1 };
    const p = point(e);
    if (!p) return;
    send({ ...p, ...(e.shiftKey ? { extend: true } : last.count === 2 ? { unit: "word" } : last.count > 2 ? { unit: "all" } : {}) });
  };
  const onMove = (e: PointerEvent) => {
    const over = dragging || onText(e);
    if (over) root.dataset.caret = "";
    else delete root.dataset.caret;
    if (!dragging) return;
    take(e);
    if (Math.hypot(e.clientX - last.x, e.clientY - last.y) < THRESHOLD) return;
    const p = point(e);
    if (p) send({ ...p, extend: true });
  };
  const onUp = (e: PointerEvent) => {
    if (!dragging) return;
    dragging = false;
    take(e);
  };
  const onCancel = () => {
    dragging = false;
  };
  const onMouse = (e: MouseEvent) => {
    if (ours && e.button === 0) take(e);
  };
  const on = [
    ["pointerdown", onDown],
    ["pointermove", onMove],
    ["pointerup", onUp],
    ["pointercancel", onCancel],
    ["mousedown", onMouse],
    ["click", onMouse],
    ["dblclick", onMouse],
  ] as [string, EventListener][];
  for (const [type, fn] of on) window.addEventListener(type, fn, true);
  return () => {
    for (const [type, fn] of on) window.removeEventListener(type, fn, true);
    delete root.dataset.caret;
  };
}
