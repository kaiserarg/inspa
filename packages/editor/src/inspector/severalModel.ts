/** Several things picked at once: which of them have words, the colors they use, and what a change to them reaches. */
import type { ElementRef } from "../overlay/selection.js";
import { hasStroke } from "./designModel.js";
import { normColour } from "./fieldModel.js";

type Picked = Pick<ElementRef, "name" | "isComponent" | "src" | "sites">;

const NO_WORDS = /^(img|svg|video|audio|canvas|iframe|hr|picture|path|circle|rect|line|polyline|polygon|ellipse|g)$/i;
/** Boxes: the text color they have is there for what is inside them. */
const BOX = /^(div|section|main|article|aside|header|footer|nav|form|fieldset|figure|ul|ol|dl|table|thead|tbody|tfoot|tr)$/i;

/** Whether text styles mean anything on it. */
export const hasWords = (e: Pick<ElementRef, "name" | "isComponent">): boolean => e.isComponent || !NO_WORDS.test(e.name);

/** One color of the selection, and each place it is used: which element, by its place in the selection, and for what. */
export interface ColourOf {
  color: string;
  at: Array<{ i: number; of: "fill" | "text" | "stroke" }>;
}

/**
 * The colors in a selection, each once, in the order they come up. None when every fill, text and stroke is the same:
 * the sections for those say it all.
 */
export function selectionColours(all: ReadonlyArray<Record<string, string>>, els: readonly Picked[]): ColourOf[] {
  const found = new Map<string, ColourOf>();
  const kinds = { fill: new Set<string>(), text: new Set<string>(), stroke: new Set<string>() };
  for (const [i, s] of all.entries()) {
    const e = els[i];
    if (!e) continue;
    const add = (of: keyof typeof kinds, color: string | undefined) => {
      if (!color || /^(transparent|rgba\(0, 0, 0, 0\))$/.test(color)) return;
      const key = normColour(color);
      kinds[of].add(key);
      const c = found.get(key) ?? { color, at: [] };
      found.set(key, c);
      c.at.push({ i, of });
    };
    add("fill", s["background-color"]);
    if (hasWords(e) && (e.isComponent || !BOX.test(e.name))) add("text", s.color);
    if (hasStroke(s)) add("stroke", s["border-top-color"]);
  }
  return Object.values(kinds).some((k) => k.size > 1) ? [...found.values()] : [];
}

/** The place in the code each is written at; two of one list are one place. */
export const placeOfEach = (e: Pick<Picked, "src" | "sites">) => (e.sites?.length ? `${e.src}|${e.sites.join("|")}` : e.src);

/** What a change to them reaches, where that isn't plain from the picking. */
export function severalNote(els: readonly Picked[]): string | null {
  const places = new Set(els.map(placeOfEach));
  if (places.size < els.length) return "Some of these are drawn by one line of code, so the whole list changes.";
  const one = els.some((e) => e.sites?.length && (e.isComponent || els.some((o) => o !== e && o.src === e.src)));
  return one ? "Changes only the ones you picked, not the component." : null;
}
