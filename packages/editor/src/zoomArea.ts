/** Zoom to an area (hold Z): the key and the two camera moves, pure so they can be tested without a browser. */
import { CAMERA_MAX_ZOOM, fitBox, readoutStep, toCanvas, type Camera, type Insets } from "./camera.js";

/**
 * Z alone, as the person's layout types it; on a layout with no Latin letters, the key where Z is. With ⌘ or Ctrl it is
 * undo, and with Shift it is some other shortcut. ⌥ is let through: it turns the click into a zoom out.
 */
export function isZoomKey(e: { key: string; code: string; metaKey: boolean; ctrlKey: boolean; shiftKey: boolean; altKey: boolean }): boolean {
  if (e.metaKey || e.ctrlKey || e.shiftKey) return false;
  const key = e.key.toLowerCase();
  if (key === "z") return true;
  // ⌥Z types Ω on a Mac, and a Cyrillic or Greek layout types its own letter there.
  return e.code === "KeyZ" && !/^[a-y]$/.test(key);
}

/** The camera that fits the box dragged from screen point `a` to `b` between the panels (`insets`). */
export function areaCamera(cam: Camera, a: { x: number; y: number }, b: { x: number; y: number }, vw: number, vh: number, insets: Insets): Camera {
  const p = toCanvas(cam, Math.min(a.x, b.x), Math.min(a.y, b.y));
  const q = toCanvas(cam, Math.max(a.x, b.x), Math.max(a.y, b.y));
  return fitBox({ x: p.x, y: p.y, w: q.x - p.x, h: q.y - p.y }, vw, vh, insets, CAMERA_MAX_ZOOM);
}

/**
 * One zoom step in (`dir` 1) or out (-1), keeping the canvas point under screen point `at` where it is. `from` is the
 * zoom the step counts from: where a running move is going, so that two quick clicks are two steps.
 */
export function clickCamera(cam: Camera, from: number, dir: 1 | -1, at: { x: number; y: number }): Camera {
  const zoom = readoutStep(from, dir);
  const p = toCanvas(cam, at.x, at.y);
  return { zoom, x: at.x - p.x * zoom, y: at.y - p.y * zoom };
}
