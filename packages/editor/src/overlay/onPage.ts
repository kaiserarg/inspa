/**
 * What of an element its page shows. A page is a window on the app: a card taller than the page goes on under its edge,
 * and the marks round it (hover, selection, handles, spacing) stop where the page does.
 */
export interface PageBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** The part of `box` inside a page of `w` by `h`, all in the page's px. Out of sight, it has no size, at the nearest edge. */
export function onPage(box: PageBox, page: { w: number; h: number }): PageBox {
  const x = Math.min(Math.max(box.x, 0), page.w);
  const y = Math.min(Math.max(box.y, 0), page.h);
  return {
    x,
    y,
    width: Math.max(0, Math.min(box.x + box.width, page.w) - x),
    height: Math.max(0, Math.min(box.y + box.height, page.h) - y),
  };
}

/** None of `box` shows on the page: a mark round it would be a speck on the page's edge. */
export function offPage(box: PageBox, page: { w: number; h: number }): boolean {
  return box.x >= page.w || box.y >= page.h || (box.x < 0 && box.x + box.width <= 0) || (box.y < 0 && box.y + box.height <= 0);
}
