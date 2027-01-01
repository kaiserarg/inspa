/** The caret in text being edited in place (./text-edit.ts): where a press puts it, and typing at it. */

export interface Point {
  x: number;
  y: number;
}

interface Place {
  node: Node;
  offset: number;
}

type CaretDocument = Document & {
  caretPositionFromPoint?: (x: number, y: number) => { offsetNode: Node; offset: number } | null;
  caretRangeFromPoint?: (x: number, y: number) => Range | null;
};

const selectionOf = (el: Element) => el.ownerDocument.defaultView?.getSelection?.() ?? null;

function endOf(el: Element): Place {
  const range = el.ownerDocument.createRange();
  range.selectNodeContents(el);
  return { node: range.endContainer, offset: range.endOffset };
}

/** After `letters` letters of `el`'s text. */
function afterLetters(el: Element, letters: number): Place {
  const texts = el.ownerDocument.createTreeWalker(el, 4 /* NodeFilter.SHOW_TEXT */);
  let left = letters;
  for (let n = texts.nextNode() as Text | null; n; n = texts.nextNode() as Text | null) {
    if (left <= n.data.length) return { node: n, offset: left };
    left -= n.data.length;
  }
  return endOf(el);
}

/** The place in `el`'s text nearest to `p`. A point beside the text (a drag past its end) counts as on its edge. */
function placeAt(el: Element, p: Point): Place {
  const doc = el.ownerDocument as CaretDocument;
  const r = el.getBoundingClientRect();
  const x = Math.min(Math.max(p.x, r.left + 1), r.right - 1);
  const y = Math.min(Math.max(p.y, r.top + 1), r.bottom - 1);
  // Chrome and Safari each have one of these.
  const pos = doc.caretPositionFromPoint?.(x, y);
  if (pos && el.contains(pos.offsetNode)) return { node: pos.offsetNode, offset: pos.offset };
  const range = pos ? null : doc.caretRangeFromPoint?.(x, y);
  if (range && el.contains(range.startContainer)) return { node: range.startContainer, offset: range.startOffset };
  return endOf(el);
}

/** Puts the caret in `el` at a point, after so many letters, or (null) at the end. `extend` selects up to there instead. */
export function pointAt(el: Element, at: Point | number | null, extend = false): void {
  const { node, offset } = at === null ? endOf(el) : typeof at === "number" ? afterLetters(el, at) : placeAt(el, at);
  const sel = selectionOf(el);
  if (extend && sel?.anchorNode && el.contains(sel.anchorNode)) sel.extend(node, offset);
  else sel?.collapse(node, offset);
}

export function selectAll(el: Element): void {
  selectionOf(el)?.selectAllChildren(el);
}

/** Selects the word at a point: letters and digits together, or the run of anything else there. */
export function selectWord(el: Element, p: Point): void {
  const { node, offset } = placeAt(el, p);
  if (node.nodeType !== 3) return pointAt(el, p);
  const text = (node as Text).data;
  const kind = (i: number) => (/[\p{L}\p{N}\p{M}_'’]/u.test(text.charAt(i)) ? "word" : /\s/.test(text.charAt(i)) ? "space" : "other");
  // At a word's end the caret is past its last letter: the word is what was pressed.
  const on = offset > 0 && (offset === text.length || (kind(offset) !== "word" && kind(offset - 1) === "word")) ? offset - 1 : offset;
  let from = on;
  let to = Math.min(on + 1, text.length);
  while (from > 0 && kind(from - 1) === kind(on)) from--;
  while (to < text.length && kind(to) === kind(on)) to++;
  const sel = selectionOf(el);
  sel?.collapse(node, from);
  sel?.extend(node, to);
}

/** How many letters of `el`'s text come before the caret, or null when it is not in `el`. */
export function caretIn(el: Element): number | null {
  const sel = selectionOf(el);
  if (!sel?.focusNode || !el.contains(sel.focusNode)) return null;
  const range = el.ownerDocument.createRange();
  range.selectNodeContents(el);
  range.setEnd(sel.focusNode, sel.focusOffset);
  return range.toString().length;
}

/**
 * Types `text` at the caret in `el`, in place of what is selected or of the `back` letters before it (undoable where
 * execCommand works, a Range insert otherwise).
 */
export function insertAt(el: HTMLElement, text: string, back = 0): void {
  const doc = el.ownerDocument;
  const sel = selectionOf(el);
  const caret = caretIn(el);
  if (caret === null) pointAt(el, null);
  else if (back > 0) {
    pointAt(el, Math.max(0, caret - back));
    const { node, offset } = afterLetters(el, caret);
    sel?.extend(node, offset);
  }
  try {
    if (typeof doc.execCommand === "function" && (text ? doc.execCommand("insertText", false, text) : doc.execCommand("delete"))) return;
  } catch {
    /* fall through */
  }
  const range = sel?.rangeCount ? sel.getRangeAt(0) : null;
  if (!sel || !range) return;
  range.deleteContents();
  const { startContainer: node, startOffset: offset } = range;
  if (node.nodeType === 3) {
    (node as Text).insertData(offset, text);
    sel.collapse(node, offset + text.length);
  } else {
    const t = doc.createTextNode(text);
    range.insertNode(t);
    sel.collapse(t, text.length);
  }
}
