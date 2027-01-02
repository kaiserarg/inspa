/**
 * Draw on the page (#734): the visible stamped elements and their viewport rects, so the UI
 * can tell which element each drawn mark is on. Pure DOM reading, so it is unit tested directly.
 */
import { boxMarks } from "./box-marks.js";
import type { MarkBox } from "./protocol.js";

/** At most this many boxes are sent (document order); the rest is cut and `truncated` set. */
export const MAX_MARK_BOXES = 3000;

const OVERLAY_ATTRIBUTE = "data-inspa-overlay";

/**
 * Every stamped element that is at least partly inside the viewport and has a size, with its rect, in document order:
 * the elements `inspa:boxes` lists, so an editor's `nth` (OV-8's `inspa:reorder-room`) counts the same ones.
 */
export function* visibleStamped(doc: Document): Generator<{ el: Element; r: DOMRect; copy: number }> {
  const copies = new Map<string, number>();
  const win = doc.defaultView;
  const vw = win?.innerWidth ?? 0;
  const vh = win?.innerHeight ?? 0;
  for (const el of Array.from(doc.querySelectorAll("[data-inspa-src]"))) {
    if (el.closest(`[${OVERLAY_ATTRIBUTE}]`)) continue;
    const src = el.getAttribute("data-inspa-src") ?? "";
    const copy = copies.get(src) ?? 0;
    copies.set(src, copy + 1);
    const r = el.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) continue;
    if (vw && vh && (r.right <= 0 || r.bottom <= 0 || r.left >= vw || r.top >= vh)) continue;
    yield { el, r, copy };
  }
}

/** Every stamped element that is at least partly inside the viewport and has a size. */
export function collectMarkBoxes(doc: Document, max = MAX_MARK_BOXES): { boxes: MarkBox[]; truncated: boolean } {
  const boxes: MarkBox[] = [];
  let truncated = false;
  const marksOf = boxMarks(doc.defaultView);
  for (const { el, r, copy } of visibleStamped(doc)) {
    if (boxes.length >= max) {
      truncated = true;
      break;
    }
    const component = el.getAttribute("data-inspa-component");
    const usage = el.getAttribute("data-inspa-usage");
    const src = el.getAttribute("data-inspa-src") ?? "";
    const { mark, usageMark } = marksOf(el, src, usage);
    const round = (n: number) => Math.round(n * 100) / 100;
    // Filled in, not spread together: there can be thousands, several times a second.
    const box: MarkBox = { src, tag: el.tagName.toLowerCase(), x: round(r.left), y: round(r.top), width: round(r.width), height: round(r.height) };
    if (component) box.component = component;
    if (usage) box.usage = usage;
    if (copy) box.copy = copy;
    if (mark) box.mark = mark;
    if (usageMark) box.usageMark = usageMark;
    boxes.push(box);
  }
  return { boxes, truncated };
}

/** Whether two looks at the page saw the same. On a page that scrolls the first box tells, so this costs nothing there. */
export function sameBoxes(a: readonly MarkBox[], b: readonly MarkBox[]): boolean {
  return (
    a.length === b.length &&
    a.every((x, i) => {
      const y = b[i]!;
      return (
        x.x === y.x &&
        x.y === y.y &&
        x.width === y.width &&
        x.height === y.height &&
        x.src === y.src &&
        x.mark === y.mark &&
        x.usage === y.usage &&
        x.usageMark === y.usageMark &&
        x.copy === y.copy &&
        x.tag === y.tag &&
        x.component === y.component
      );
    })
  );
}
