/** Whether a page is light or dark to look at, from what is painted at a few places on it. */
const PLACES = [0.1, 0.5, 0.9];

/** The color painted behind `el`, as [r, g, b] from 0 to 255. */
function paintAt(win: Window, el: Element | null): [number, number, number] {
  for (let e = el; e; e = e.parentElement) {
    const c = /^rgba?\(([\d.]+)[, ]+([\d.]+)[, ]+([\d.]+)(?:[,/ ]+([\d.]+))?\)$/.exec(win.getComputedStyle(e).backgroundColor);
    if (c && Number(c[4] ?? 1) >= 0.5) return [Number(c[1]), Number(c[2]), Number(c[3])];
  }
  return [255, 255, 255];
}

export function groundOf(win: Window, doc: Document): "light" | "dark" {
  let dark = 0;
  for (const x of PLACES)
    for (const y of PLACES) {
      const at = doc.elementFromPoint?.(win.innerWidth * x, win.innerHeight * y) ?? doc.body;
      const [r, g, b] = paintAt(win, at).map((v) => (v / 255) ** 2.2) as [number, number, number];
      if (0.2126 * r + 0.7152 * g + 0.0722 * b < 0.179) dark++;
    }
  return dark * 2 > PLACES.length ** 2 ? "dark" : "light";
}
