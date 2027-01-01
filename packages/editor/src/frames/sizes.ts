/**
 * The size and theme chips' rules (FR-5, FR-6; master doc › E04 Frames, anatomy callouts 3 and 4 and the "Every part,
 * specified" rows), pure so they test without a DOM.
 *
 * FR-5: the chip reads "Desktop · 1280" for a page at exactly a device's size, "Custom · 1500" for any other
 * size. Its menu lists the app's breakpoints (read from Tailwind or its CSS, `app.viewports`), then Phone 390,
 * Tablet 834, Desktop 1280 and Custom. A breakpoint with no name is labelled by its width. Simple: Phone, Tablet and
 * Desktop only.
 *
 * FR-6: the theme chip is a sun or moon and the word, with Light, Dark and System; it shows only when the app has a
 * dark mode. The frame's theme is the app's, never inspa's own (SY-4).
 */
import type { Frame } from "../doc.js";
import type { AppViewports, FrameTheme } from "./facts.js";
import { PAGE_GAP_X, PAGE_GAP_Y } from "../flow/routes.js";

/** A device preset's height: Phone 390 × 844, Tablet 834 × 1112, Desktop 1280 × 800 (a new page's size). They never change with a page. */
const PRESET_HEIGHTS: Readonly<Record<string, number>> = { Phone: 844, Tablet: 1112, Desktop: 800 };

/** "1440 × 900": width and height with the × sign (never an x). */
export const sizeText = (w: number, h: number): string => `${w} × ${h}`;

export interface SizeRow {
  id: string;
  /** "sm", "Phone", or the width for a breakpoint with no name. */
  label: string;
  /** "1440 × 900" in mono on the right. */
  hint: string | null;
  width: number;
  /** What the frame is resized to: a preset's own height, else the frame's. */
  height: number;
  group: "breakpoints" | "presets";
}

type Box = Pick<Frame, "id" | "x" | "y" | "w" | "h">;

/** Where the pages right of and below `page` go so that it can be `w` × `h` without covering them. */
export function makeRoom(page: Box, w: number, h: number, frames: readonly Box[]): { id: string; x: number; y: number }[] {
  const right = page.x + page.w;
  const bottom = page.y + page.h;
  const beside = frames.filter((f) => f.id !== page.id && f.x >= right && f.y < page.y + Math.max(h, page.h) && f.y + f.h > page.y);
  const under = frames.filter((f) => f.id !== page.id && f.y >= bottom && !beside.includes(f));
  const nearX = Math.min(...beside.map((f) => f.x));
  const nearY = Math.min(...under.filter((f) => f.x < page.x + Math.max(w, page.w) && f.x + f.w > page.x).map((f) => f.y));
  const dx = beside.length ? page.x + w + Math.min(nearX - right, PAGE_GAP_X) - nearX : 0;
  const dy = Number.isFinite(nearY) ? page.y + h + Math.min(nearY - bottom, PAGE_GAP_Y) - nearY : 0;
  return [...(dx > 0 ? beside.map((f) => ({ id: f.id, x: f.x + dx, y: f.y })) : []), ...(dy > 0 ? under.map((f) => ({ id: f.id, x: f.x, y: f.y + dy })) : [])];
}

/** The size menu's rows: the app's breakpoints (Pro only), then the presets. Custom is drawn after them. */
export function sizeRows(v: AppViewports, simple: boolean, frameHeight = 800): SizeRow[] {
  const rows: SizeRow[] = [];
  if (!simple) {
    for (const b of [...v.breakpoints].sort((a, c) => a.width - c.width)) {
      rows.push({
        id: `bp:${b.name ?? b.width}`,
        label: b.name ?? String(b.width),
        hint: sizeText(b.width, frameHeight),
        width: b.width,
        height: frameHeight,
        group: "breakpoints",
      });
    }
  }
  for (const p of v.presets) {
    const height = PRESET_HEIGHTS[p.name] ?? frameHeight;
    rows.push({ id: `preset:${p.name}`, label: p.name, hint: sizeText(p.width, height), width: p.width, height, group: "presets" });
  }
  return rows;
}

/** The kind of device any width is. */
export const deviceName = (w: number) => (w < 600 ? "Phone" : w < 1100 ? "Tablet" : "Desktop");

/** The device a `w` × `h` page is exactly the size of; null for any other size, which is Custom. */
export const presetName = (w: number, h: number, v: AppViewports): string | null =>
  v.presets.find((p) => p.width === w && (PRESET_HEIGHTS[p.name] ?? h) === h)?.name ?? null;

/**
 * The size chip's words (V3-02 › Header chips, AU-4 #1193): the device and the width, "Desktop · 1280", or
 * "Custom · 1500" for a page that isn't exactly a device's size. Simple: the name only.
 */
export function sizeChipText(w: number, h: number, v: AppViewports, simple: boolean): { name: string; width: string | null } {
  return { name: presetName(w, h, v) ?? "Custom", width: simple ? null : String(w) };
}

/** The size chip as one line: "Desktop · 1280" (Simple: "Desktop"). */
export function sizeChipLine(w: number, h: number, v: AppViewports, simple: boolean): string {
  const t = sizeChipText(w, h, v, simple);
  return t.width ? `${t.name} · ${t.width}` : t.name;
}

/**
 * The widths Spread sizes fans a frame out to (FR-7: "sizes (every breakpoint)"): each breakpoint the menu lists,
 * narrowest first; with none (an app without breakpoints, or Simple), the device presets. Each width once.
 */
export function spreadSizeWidths(rows: readonly SizeRow[]): number[] {
  const bps = rows.filter((r) => r.group === "breakpoints");
  return [...new Set((bps.length ? bps : rows.filter((r) => r.group === "presets")).map((r) => r.width))].sort((a, b) => a - b);
}

/** The row a `w` × `h` page is on now, to mark it in the menu: a device at exactly its size, else a breakpoint at its width. */
export function currentRow(rows: readonly SizeRow[], w: number, h: number): string | null {
  const at = rows.filter((r) => r.width === w && r.height === h);
  return (at.find((r) => r.group === "presets") ?? at[0])?.id ?? null;
}

/** The narrowest and widest a Custom width may be, in CSS px. */
export const CUSTOM_MIN = 240;
export const CUSTOM_MAX = 3840;

/** A typed side of the open page, held to the range; null when it isn't a number. */
export function parseSide(text: string): number | null {
  const m = /^\s*(\d+)\s*(px)?\s*$/i.exec(text);
  return m && Math.min(CUSTOM_MAX, Math.max(CUSTOM_MIN, Number(m[1])));
}

/** A typed Custom width, or null when it isn't a whole number of px in range. */
export function parseCustomWidth(text: string): number | null {
  const m = /^\s*(\d{2,4})\s*(px)?\s*$/i.exec(text);
  if (!m) return null;
  const w = Number(m[1]);
  return w >= CUSTOM_MIN && w <= CUSTOM_MAX ? w : null;
}

// ---- FR-6 ----

export const THEMES: readonly { id: FrameTheme; label: string }[] = [
  { id: "light", label: "Light" },
  { id: "dark", label: "Dark" },
  { id: "system", label: "Same as canvas" },
];

export const themeLabel = (t: FrameTheme) => THEMES.find((x) => x.id === t)?.label ?? "Same as canvas";

/** Whether the theme chip shows: only when the app has a dark mode. */
export const hasThemeChip = (v: AppViewports) => v.darkMode.has === true;
