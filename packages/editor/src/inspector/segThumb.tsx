/**
 * One gliding thumb per segmented control and tab list (master doc › V3-01 Motion › M7, glide; V3-07 Inspector ›
 * Tabs, Applies to; MO-INS-4, MO-INS-5): `[data-glide="seg-thumb"]` carries the paper chip and travels between the
 * items on snap. The items have no chip of their own.
 *
 * The chip is laid out at the item's own size (`layThumb`), so its corners and shadow stay true on a control of any
 * width, and only a transform moves it there. The first placement, a resize and reduced motion place it at once.
 * `placeThumb` is for small markers that are the same size everywhere (a tick, a swatch's ring): it moves and scales
 * the marker's own laid-out box (`liquid.glide`).
 */
import { liquid, prefersReducedMotion, settleMs, springLinear, springs } from "@inspa/kit/motion";
import { type RefObject, useLayoutEffect, useRef } from "react";

type Box = { left: number; top: number; width: number; height: number };
const bases = new WeakMap<HTMLElement, Box>();

function baseOf(node: HTMLElement): Box {
  let b = bases.get(node);
  if (!b) {
    const saved = node.style.transform;
    node.style.transform = "";
    const r = node.getBoundingClientRect();
    node.style.transform = saved;
    b = { left: r.left, top: r.top, width: r.width || 1, height: r.height || 1 };
    bases.set(node, b);
  }
  return b;
}

/** Moves `thumb` onto `on` in their shared track: on snap when `animate`, else at once. */
export function placeThumb(thumb: HTMLElement, on: HTMLElement, animate: boolean, reduced = false): void {
  const b = baseOf(thumb);
  const w = thumb.offsetWidth || 1;
  const h = thumb.offsetHeight || 1;
  const target = {
    left: b.left + (on.offsetLeft - thumb.offsetLeft),
    top: b.top + (on.offsetTop - thumb.offsetTop),
    width: (b.width * on.offsetWidth) / w,
    height: (b.height * on.offsetHeight) / h,
  };
  void liquid.glide(thumb, target, animate ? { spring: "snap", reduce: false } : { reduce: true });
  if (animate) return;
  // An instant placement still names the token it moves with (V3-01's contract), unless reduced motion said fade.
  if (!reduced) thumb.dataset.motion = "snap";
}

/** Measures where the chip goes on `on`, and gives back the writes that lay it there; `animate`: it glides from where it is seen now. */
function layThumb(track: HTMLElement, thumb: HTMLElement, on: HTMLElement, animate: boolean, reduced: boolean): () => void {
  // Where it is seen now, mid-glide too, in the track's own px (a sheet that is still growing scales the track).
  const t = track.getBoundingClientRect();
  const was = thumb.getBoundingClientRect();
  const scale = t.width / (track.offsetWidth || 1) || 1;
  const from = { left: (was.left - t.left) / scale, top: (was.top - t.top) / scale, width: was.width / scale, height: was.height / scale };
  const to = { left: on.offsetLeft, top: on.offsetTop, width: on.offsetWidth, height: on.offsetHeight };
  // Asked for here, with the reads: it brings the page's styles up to date too.
  const running = thumb.getAnimations?.() ?? [];
  return () => {
    for (const a of running) a.cancel();
    for (const side of ["left", "top", "width", "height"] as const) thumb.style[side] = `${to[side]}px`;
    thumb.dataset.motion = reduced ? "fade" : "snap";
    if (!animate || typeof thumb.animate !== "function" || !to.width || !to.height) return;
    thumb.animate(
      [
        { transform: `translate(${from.left - to.left}px, ${from.top - to.top}px) scale(${from.width / to.width}, ${from.height / to.height})` },
        { transform: "none" },
      ],
      { duration: settleMs(springs.snap), easing: springLinear(springs.snap) },
    );
  };
}

/** Reads the page and gives back what to write, if anything. */
type Measure = () => (() => void) | undefined;
const waiting = new Map<HTMLElement, Measure>();

/**
 * Every thumb a commit drew is placed in one go, before the page is painted: first all are measured, then all are
 * written. A new selection draws a dozen of them, and measuring one after writing another lays the editor out again
 * each time. A track drawn twice keeps its last `measure`.
 */
function placeTogether(track: HTMLElement, measure: Measure): void {
  if (!waiting.size)
    queueMicrotask(() => {
      const all = [...waiting.values()];
      waiting.clear();
      const writes = all.map((m) => m());
      for (const write of writes) write?.();
    });
  waiting.set(track, measure);
}

/**
 * Keeps the track's thumb on its current item (`[aria-checked=true]` but not a switch, `[aria-selected=true]` or `[aria-pressed=true]`): it glides when the
 * current item changes, and follows a resize of the track at once.
 */
export function useSegThumb(track: RefObject<HTMLElement | null>, current: string | null, glide = "seg-thumb"): void {
  const reduced = prefersReducedMotion();
  const last = useRef<string | null | undefined>(undefined);
  const seen = useRef("");
  useLayoutEffect(() => {
    const t = track.current;
    const thumb = t?.querySelector<HTMLElement>(`:scope > [data-glide="${glide}"]`);
    if (!t || !thumb) return;
    placeTogether(t, () => {
      // Not laid out (a hidden segment, or gone again): nothing to measure until it shows again.
      if (!t.offsetParent) return;
      const on = t.querySelector<HTMLElement>(
        ':scope > [aria-checked="true"]:not([role="switch"]), :scope > [aria-selected="true"], :scope > [aria-pressed="true"]',
      );
      if (!on) {
        last.current = null;
        return () => {
          if (!thumb.hidden) thumb.hidden = true;
        };
      }
      // A render that changed nothing leaves a glide in flight alone; the same item at a new size (a count arrived) is
      // followed at once.
      const geo = `${on.offsetLeft},${on.offsetWidth},${on.offsetTop},${on.offsetHeight}`;
      const same = last.current === current && seen.current === geo;
      const animate = last.current !== undefined && last.current !== null && last.current !== current && !reduced;
      last.current = current;
      seen.current = geo;
      const lay = same ? undefined : layThumb(t, thumb, on, animate, reduced);
      return () => {
        if (thumb.hidden) thumb.hidden = false;
        lay?.();
      };
    });
  });
  useLayoutEffect(() => {
    const t = track.current;
    if (!t || typeof ResizeObserver === "undefined") return;
    let w = t.offsetWidth;
    const ro = new ResizeObserver(() => {
      if (t.offsetWidth === w) return;
      w = t.offsetWidth;
      const thumb = t.querySelector<HTMLElement>(`:scope > [data-glide="${glide}"]`);
      const on = t.querySelector<HTMLElement>(
        ':scope > [aria-checked="true"]:not([role="switch"]), :scope > [aria-selected="true"], :scope > [aria-pressed="true"]',
      );
      if (thumb && on) layThumb(t, thumb, on, false, reduced)();
    });
    ro.observe(t);
    return () => ro.disconnect();
  }, [track, reduced, glide]);
}

/** The thumb element: first in its track, under the items. */
export function SegThumb() {
  return <span className="ed-seg-thumb" data-glide="seg-thumb" aria-hidden="true" />;
}
