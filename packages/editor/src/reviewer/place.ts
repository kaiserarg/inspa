/** Where the pages of a design lie on the reviewer's canvas, and which of them run. Pure, so it is tested without a page. */
import type { Box } from "../doc.js";
import { PAGE_GAP_X, PAGE_GAP_Y } from "../flow/routes.js";

type Size = Pick<Box, "w" | "h">;

/** Rows of `cols` pages, in their order; a row is as tall as its tallest page. */
function rows(sizes: readonly Size[], cols: number): { at: { x: number; y: number }[]; w: number; h: number } {
  const at: { x: number; y: number }[] = [];
  let [x, y, tall, w] = [0, 0, 0, 0];
  sizes.forEach((s, i) => {
    if (i && i % cols === 0) [x, y, tall] = [0, y + tall + PAGE_GAP_Y, 0];
    at.push({ x, y });
    w = Math.max(w, x + s.w);
    x += s.w + PAGE_GAP_X;
    tall = Math.max(tall, s.h);
  });
  return { at, w, h: y + tall };
}

/** The places that show every page as large as `area` allows. */
export function placePages(sizes: readonly Size[], area: Size): { x: number; y: number }[] {
  let best: { x: number; y: number }[] = [];
  let bestZoom = 0;
  for (let cols = 1; cols <= sizes.length; cols++) {
    const r = rows(sizes, cols);
    const zoom = Math.min(area.w / r.w, area.h / r.h);
    if (zoom > bestZoom) [best, bestZoom] = [r.at, zoom];
  }
  return best;
}

/** Each page is a whole app that runs; more than this at once is too much for a small computer. */
export const MAX_RUNNING = 40;

/**
 * The pages that run now: the open one, those in `sight` from its middle outwards, then the ones that ran before, so
 * that a page looked at again is as it was left. The same array when nothing changes.
 */
export function runningPages(
  pages: readonly (Box & { id: string })[],
  sight: Box,
  open: string | null,
  before: readonly string[],
  max = MAX_RUNNING,
): readonly string[] {
  const middle = { x: sight.x + sight.w / 2, y: sight.y + sight.h / 2 };
  const away = (b: Box) => Math.hypot(b.x + b.w / 2 - middle.x, b.y + b.h / 2 - middle.y);
  const seen = pages
    .filter((p) => p.x < sight.x + sight.w && p.x + p.w > sight.x && p.y < sight.y + sight.h && p.y + p.h > sight.y)
    .sort((a, b) => away(a) - away(b))
    .map((p) => p.id);
  const now = [...new Set([...(open ? [open] : []), ...(open ? [] : seen), ...before])].slice(0, max);
  return now.length === before.length && now.every((id) => before.includes(id)) ? before : now;
}
