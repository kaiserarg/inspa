/**
 * Settings › Interface size: how large Inspa's own text and controls are, per person. It is CSS `zoom` on Inspa's <html>,
 * taken back on the canvas (interfaceSize.css), so the pages there, their sizes and measured distances are as at 100%.
 *
 * Two kinds of px follow. A rect, a pointer position and window.innerWidth are screen px; offsetWidth, clientWidth and
 * every length written to the style of an element of Inspa's are chrome px, `uiScale()` screen px each. Code that
 * places chrome from what it measured goes through `toChrome`, `chromeRect` and `chromeWindow`.
 *
 * Stored like the theme (theme.ts), and read before first paint by packages/ui/public/appearance-boot.js: localStorage,
 * and a cookie because Home and each project are on ports of their own.
 */
import "./interfaceSize.css";

export const INTERFACE_SIZES = [90, 100, 110, 125, 150] as const;
export type InterfaceSize = (typeof INTERFACE_SIZES)[number];

const KEY = "inspa:interface-size";
const PROPERTY = "--ui-zoom";

const isSize = (n: number): n is InterfaceSize => (INTERFACE_SIZES as readonly number[]).includes(n);

/** The size a stored value or a message means: 100 for anything that is not one of the sizes. */
export function asSize(value: unknown): InterfaceSize {
  const n = Number(value);
  return isSize(n) ? n : 100;
}

/** How many screen px one chrome px is. */
export function uiScale(doc: Document | undefined = globalThis.document): number {
  return Number(doc?.documentElement.style.getPropertyValue(PROPERTY)) || 1;
}

/** Screen px as chrome px. */
export const toChrome = (px: number): number => px / uiScale();

/** `el`'s bounding box in chrome px. */
export function chromeRect(el: Element): { left: number; top: number; right: number; bottom: number; width: number; height: number; x: number; y: number } {
  const r = el.getBoundingClientRect();
  const s = uiScale();
  return { left: r.left / s, top: r.top / s, right: r.right / s, bottom: r.bottom / s, width: r.width / s, height: r.height / s, x: r.left / s, y: r.top / s };
}

/** The window's size in chrome px. */
export function chromeWindow(): { width: number; height: number } {
  const s = uiScale();
  return { width: window.innerWidth / s, height: window.innerHeight / s };
}

export function readSize(doc: Document = document): InterfaceSize {
  const shown = doc.documentElement.dataset.uiSize;
  if (shown) return asSize(shown);
  try {
    return asSize(localStorage.getItem(KEY));
  } catch {
    return 100;
  }
}

/** Puts `size` on <html>. At 100 nothing is there, and Inspa is drawn as without this setting. */
export function showSize(size: InterfaceSize, doc: Document = document): void {
  const root = doc.documentElement;
  if (size === readShown(doc)) return;
  if (size === 100) {
    delete root.dataset.uiSize;
    root.style.removeProperty(PROPERTY);
  } else {
    root.dataset.uiSize = String(size);
    root.style.setProperty(PROPERTY, String(size / 100));
  }
  // What was placed by hand, and the size classes, are worked out again.
  doc.defaultView?.dispatchEvent(new Event("resize"));
}

const readShown = (doc: Document): InterfaceSize => asSize(doc.documentElement.dataset.uiSize ?? 100);

/** The person picked a size: it is kept and shown. */
export function writeSize(size: InterfaceSize, doc: Document = document): void {
  try {
    doc.cookie = `inspa-size=${size}; path=/; max-age=31536000; samesite=strict`;
    if (size === 100) localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, String(size));
  } catch {
    // Blocked storage: the size holds until the page reloads.
  }
  showSize(size, doc);
}
