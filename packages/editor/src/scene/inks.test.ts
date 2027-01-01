import type { Layer, Scene } from "@inspa/protocol";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_INK, fillOn, groundOf, INKS, inkName, savedInk, saveInk, shownOn, toneOf, type Behind } from "./inks.js";

const lum = (hex: string) => {
  const [r, g, b] = hex
    .slice(1)
    .match(/../g)!
    .map((c) => Number.parseInt(c, 16) / 255)
    .map((s) => (s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
};
const contrast = (a: string, b: string) => {
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi! + 0.05) / (lo! + 0.05);
};
/** The canvas and the panels of each theme (packages/kit/tokens.css), and a white page. */
const ON = { light: ["#e6e6e4", "#ffffff"], dark: ["#141311", "#211f1c"] } as const;

let n = 0;
const layer = (over: Record<string, unknown> = {}): Layer =>
  ({
    id: `l${n++}`,
    kind: "pencil",
    name: "Pencil",
    parent: null,
    box: { x: 0, y: 0, w: 10, h: 10 },
    points: [],
    style: { stroke: { value: DEFAULT_INK } },
    ...over,
  }) as unknown as Layer;
const scene = (...layers: Layer[]): Scene => {
  const children: Record<string, string[]> = {};
  for (const l of layers) (children[l.parent ?? ""] ??= []).push(l.id);
  return { layers: Object.fromEntries(layers.map((l) => [l.id, l])), children } as unknown as Scene;
};
const behind = (theme: "light" | "dark", ...pages: Behind["pages"]): Behind => ({ theme, pages });

describe("the colors to draw in", () => {
  it.each(INKS.map((k) => [k.name, k] as const))("%s reads in light, in dark and over both", (_, k) => {
    for (const bg of ON.light) expect(contrast(k.light, bg)).toBeGreaterThanOrEqual(4.5);
    for (const bg of ON.dark) expect(contrast(k.dark, bg)).toBeGreaterThanOrEqual(4.5);
    for (const bg of ["#ffffff", "#141311"]) expect(contrast(k.both, bg)).toBeGreaterThanOrEqual(3);
  });

  it("is black in light and white in dark, and leaves a color of one's own alone", () => {
    expect(shownOn(DEFAULT_INK, "light")).toBe(INKS[0].light);
    expect(shownOn(DEFAULT_INK, "dark")).toBe(INKS[0].dark);
    expect([inkName(DEFAULT_INK, "light"), inkName(DEFAULT_INK, "dark"), inkName("#123456", "dark")]).toEqual(["Black", "White", "Custom"]);
    expect(shownOn("#123456", "dark")).toBe("#123456");
  });

  it("knows the colors drawings had before, and a see-through fill", () => {
    expect(shownOn("#3a3932", "dark")).toBe(INKS[0].dark);
    expect(shownOn(`${INKS[5].light}2e`, "dark")).toBe(`${INKS[5].dark}2e`);
    expect(fillOn(INKS[5].light, "dark")).toBe(INKS[5].light);
    expect(fillOn(`${INKS[5].light}2e`, "dark")).toBe(`${INKS[5].dark}2e`);
  });

  it("tells light from dark, and nothing for what can be seen through", () => {
    expect([toneOf("#fff"), toneOf("#141311"), toneOf("#ffffff2e"), toneOf("var(--x)")]).toEqual(["light", "dark", null, null]);
  });
});

describe("what a drawing is over", () => {
  it("is the canvas, or the page under it, or both", () => {
    const at = (x: number) => layer({ box: { x, y: 0, w: 10, h: 10 } });
    const page = { x: 0, y: -50, w: 100, h: 100, ground: "light" as const };
    const [on, off, across] = [at(20), at(200), at(95)];
    const s = scene(on, off, across);
    expect([on, off, across].map((l) => groundOf(s, l, behind("dark", page)))).toEqual(["light", "dark", "both"]);
    expect([on, off, across].map((l) => groundOf(s, l, behind("light", page)))).toEqual(["light", "light", "light"]);
  });

  it("is the shape or note under it, but not one over it", () => {
    const under = layer({ kind: "rect", box: { x: -5, y: -5, w: 50, h: 50 }, style: { fill: { value: "#ffffff" } } });
    const line = layer();
    expect(groundOf(scene(under, line), line, behind("dark"))).toBe("light");
    expect(groundOf(scene(line, under), line, behind("dark"))).toBe("dark");
    const note = layer({ kind: "note", box: { x: -5, y: -5, w: 50, h: 50 }, style: {} });
    expect(groundOf(scene(note, line), line, behind("dark"))).toBe("light");
  });

  it("is a drawn screen's paper, and a dark card in it", () => {
    const page = layer({ kind: "frame", name: "Screen 1", box: { x: 500, y: 0, w: 300, h: 300 }, style: {} });
    const inside = layer({ parent: page.id });
    const card = layer({ kind: "rect", parent: page.id, box: { x: 100, y: 100, w: 100, h: 100 }, style: { fill: { value: "#111111" } } });
    const onCard = layer({ parent: page.id, box: { x: 120, y: 120, w: 10, h: 10 } });
    const s = scene(page, inside, card, onCard);
    expect(groundOf(s, inside, behind("dark"))).toBe("light");
    expect(groundOf(s, onCard, behind("dark"))).toBe("dark");
  });
});

describe("the color picked last", () => {
  afterEach(() => vi.unstubAllGlobals());
  it("is black until one is picked, and kept after", () => {
    const kept = new Map<string, string>();
    vi.stubGlobal("localStorage", { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => kept.set(k, v) });
    expect(savedInk()).toBe(DEFAULT_INK);
    saveInk("#123456");
    expect(savedInk()).toBe("#123456");
    kept.forEach((_, k) => kept.set(k, "nonsense"));
    expect(savedInk()).toBe(DEFAULT_INK);
  });
});
