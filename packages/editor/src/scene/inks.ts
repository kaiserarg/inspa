/**
 * The colors to draw in, one set for light and one for dark. A drawing keeps a color of the set by its light value and
 * shows the one that reads on what is behind it, so it stays visible when the theme changes or it goes over a light page
 * on a dark canvas. A color of one's own is shown as picked.
 */
import { type Layer, type Scene, type ValueRef } from "@inspa/protocol";
import { GROUP_NAME, type Rect } from "./draw.js";

export type Theme = "light" | "dark";
/** What is behind a drawing; "both" when it goes over something light and something dark. */
export type Ground = Theme | "both";

// `was`: what the color was kept as before there were two sets.
export const INKS = [
  { name: "Black", inDark: "White", light: "#1c1b18", dark: "#f5f4f0", both: "#7d7a70", was: "#3a3932" }, // allow-raw-hex: an ink
  { name: "Grey", light: "#5c5a52", dark: "#a8a59b", both: "#7d7a70" }, // allow-raw-hex: an ink
  { name: "Red", light: "#b91c1c", dark: "#f87171", both: "#dc2626", was: "#c2410c" }, // allow-raw-hex: an ink
  { name: "Orange", light: "#a34a00", dark: "#fb923c", both: "#ea580c" }, // allow-raw-hex: an ink
  { name: "Green", light: "#166534", dark: "#4ade80", both: "#16a34a", was: "#15803d" }, // allow-raw-hex: an ink
  { name: "Blue", light: "#1d4ed8", dark: "#60a5fa", both: "#3b82f6" }, // allow-raw-hex: an ink
  { name: "Violet", light: "#6d28d9", dark: "#a78bfa", both: "#8b5cf6" }, // allow-raw-hex: an ink
  { name: "Pink", light: "#be185d", dark: "#f472b6", both: "#db2777" }, // allow-raw-hex: an ink
] as const;
type Ink = (typeof INKS)[number];

/** Black on light, white on dark. */
export const DEFAULT_INK = INKS[0].light;

const BY_HEX = new Map<string, Ink>(INKS.flatMap((k) => [k.light, k.dark, ...("was" in k ? [k.was] : [])].map((hex): [string, Ink] => [hex, k])));

/** The set's color a value is, with how see-through it is; none for a color of one's own. */
function inkOf(value: string): { ink: Ink; alpha: string } | null {
  const v = value.toLowerCase();
  const ink = /^#[0-9a-f]{6}([0-9a-f]{2})?$/.test(v) ? BY_HEX.get(v.slice(0, 7)) : undefined;
  return ink ? { ink, alpha: v.slice(7) } : null;
}

/** A drawing's color as it shows on `ground`. */
export function shownOn(value: string, ground: Ground): string {
  const of = inkOf(value);
  return of ? of.ink[ground] + of.alpha : value;
}

/** A fill's: a solid one is shown as picked, for it is what others are drawn on. */
export const fillOn = (value: string, ground: Ground): string => (inkOf(value)?.alpha ? shownOn(value, ground) : value);

export const sameInk = (a: string, b: string): boolean => shownOn(a, "light") === shownOn(b, "light");
export const isInk = (value: string): boolean => !!inkOf(value);

export function inkName(value: string, theme: Theme): string {
  const ink = inkOf(value)?.ink;
  return !ink ? "Custom" : theme === "dark" && "inDark" in ink ? ink.inDark : ink.name;
}

/** Whether a solid color is light or dark; null for one that shows what is behind it, or that isn't a plain hex. */
export function toneOf(value: string): Theme | null {
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(value)?.[1];
  if (!hex) return value === "white" ? "light" : value === "black" ? "dark" : null;
  const [r, g, b] = (hex.length === 3 ? [...hex].map((c) => c + c) : hex.match(/../g)!).map((c) => {
    const s = Number.parseInt(c, 16) / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  // Where black and white read equally well.
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.179 ? "light" : "dark";
}

const plain = (v: ValueRef | undefined): string | undefined => (v && "value" in v ? v.value : undefined);

/** A frame drawn on the canvas itself is a screen; one inside it, or a group, is not. */
export const isScreen = (l: Layer): boolean => l.kind === "frame" && l.parent === null && l.name !== GROUP_NAME;

/** What a layer puts behind the ones over it. */
function coverOf(l: Layer): Theme | null {
  if (l.hidden || (l.style?.opacity ?? 1) < 0.5) return null;
  if (l.kind === "note") return "light";
  if (l.kind !== "frame" && l.kind !== "rect" && l.kind !== "ellipse") return null;
  const fill = plain(l.style?.fill);
  if (fill) return toneOf(fill);
  // A drawn screen is on light paper in both themes.
  return isScreen(l) ? "light" : null;
}

const usesInk = (l: Layer): boolean => [l.style?.stroke, l.style?.fill, l.kind === "text" ? l.color : undefined].some((v) => isInk(plain(v) ?? ""));

export interface Behind {
  theme: Theme;
  /** The pages on the canvas, and whether each is light or dark. */
  pages: readonly (Rect & { ground: Theme })[];
}

const covers = new WeakMap<Scene, Map<string, { id: string; at: number; box: Rect; ground: Theme }[]>>();
const places = new WeakMap<Scene, Map<string, number>>();

/** The layers in `parent` that hide what is behind them, topmost first. */
function coversIn(scene: Scene, parent: string) {
  let all = covers.get(scene);
  if (!all) covers.set(scene, (all = new Map()));
  let own = all.get(parent);
  if (!own) {
    own = (scene.children[parent] ?? [])
      .flatMap((id, at) => {
        const l = scene.layers[id];
        const ground = l && coverOf(l);
        return ground ? [{ id, at, box: l.box, ground }] : [];
      })
      .reverse();
    all.set(parent, own);
  }
  return own;
}
function placeOf(scene: Scene, id: string): number {
  let all = places.get(scene);
  if (!all) places.set(scene, (all = new Map(Object.values(scene.children).flatMap((ids) => (ids ?? []).map((k, i): [string, number] => [k, i])))));
  return all.get(id) ?? Number.POSITIVE_INFINITY;
}

const meets = (a: Rect, b: Rect) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
const holds = (a: Rect, b: Rect) => b.x >= a.x && b.y >= a.y && b.x + b.w <= a.x + a.w && b.y + b.h <= a.y + a.h;

/** What `l` is drawn over: the shapes under it, then what it is in, then the page, then the canvas. */
export function groundOf(scene: Scene, l: Layer, behind: Behind): Ground {
  if (!usesInk(l)) return behind.theme;
  const seen = new Set<Theme>();
  const over = (box: Rect, under: Rect & { ground?: Theme }, ground: Theme): boolean => {
    if (meets(under, box)) seen.add(ground);
    return holds(under, box);
  };
  const done = (): Ground => (seen.size > 1 ? "both" : [...seen][0]!);
  let at: Layer = l;
  let box: Rect = { ...l.box, w: Math.max(l.box.w, 1), h: Math.max(l.box.h, 1) };
  for (;;) {
    const parent = at.parent ?? "";
    const from = coversIn(scene, parent).length ? placeOf(scene, at.id) : 0;
    for (const c of coversIn(scene, parent)) if (c.at < from && over(box, c.box, c.ground)) return done();
    const up = scene.layers[parent];
    if (!up) break;
    box = { ...box, x: box.x + up.box.x, y: box.y + up.box.y };
    const inside = coverOf(up);
    if (inside) {
      seen.add(inside);
      return done();
    }
    at = up;
  }
  for (const p of behind.pages) if (over(box, p, p.ground)) return done();
  seen.add(behind.theme);
  return done();
}

const KEY = "inspa:draw-ink";
/** The color picked last, kept for this person. */
export function savedInk(): string {
  try {
    const v = localStorage.getItem(KEY);
    return v && /^#[0-9a-f]{6}$/i.test(v) ? shownOn(v, "light") : DEFAULT_INK;
  } catch {
    return DEFAULT_INK;
  }
}
export function saveInk(value: string): void {
  try {
    localStorage.setItem(KEY, value);
  } catch {
    // Blocked storage: it holds until the page reloads.
  }
}
