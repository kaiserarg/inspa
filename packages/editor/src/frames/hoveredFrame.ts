/**
 * Which frame the pointer is over, for its connectors (E05 FR-12). Read from where the pointer arrives, not from a
 * leave on the frame: what it rests on inside a frame (a loading skeleton, the page itself) can be taken away under
 * it, and then the browser sends no pointerout and React no leave, and the frame would stay hovered.
 */
import type { ViewStore } from "../view.js";

/** Follows the pointer in `win` until the function it returns is called. */
export function trackHoveredFrame(win: Window, view: ViewStore): () => void {
  const over = (e: PointerEvent) => {
    const at = e.target as Partial<Element> | null;
    view.getState().setHoveredFrame(at?.closest?.(".ed-fr")?.getAttribute("data-frame") ?? null);
  };
  // Out of the window, it arrives nowhere.
  const out = (e: PointerEvent) => {
    if (!e.relatedTarget) view.getState().setHoveredFrame(null);
  };
  win.addEventListener("pointerover", over, true);
  win.addEventListener("pointerout", out, true);
  return () => {
    win.removeEventListener("pointerover", over, true);
    win.removeEventListener("pointerout", out, true);
  };
}
