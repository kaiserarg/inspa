import type { ViewState } from "../view.js";

/** Several pages are picked (Move in hand): the headers have checkboxes. One page is only clicked on, and nothing round it changes. */
export function picking(s: Pick<ViewState, "tool" | "draw" | "selection" | "focusedFrame" | "historyViewing">): boolean {
  return s.tool === "move" && s.draw === null && s.selection.length > 1 && s.focusedFrame === null && s.historyViewing === null;
}
