import { describe, expect, it } from "vitest";
import { DEFAULT_VIEWPORTS, type AppViewports } from "./facts.js";
import { makeRoom, parseSide, currentRow, presetName, sizeChipLine, hasThemeChip, parseCustomWidth, sizeRows, spreadSizeWidths, themeLabel } from "./sizes.js";

const V: AppViewports = {
  breakpoints: [
    { name: "lg", width: 1024, source: "tailwind-theme", file: "src/index.css" },
    { name: "sm", width: 640, source: "tailwind-theme", file: "src/index.css" },
    { width: 900, source: "css-media", file: "src/app.css" },
    { name: "md", width: 768, source: "tailwind-theme", file: "src/index.css" },
  ],
  presets: DEFAULT_VIEWPORTS.presets,
  darkMode: { has: true, mechanism: "attribute", selector: "data-theme" },
};

describe("the devices' sizes", () => {
  const presets = (h: number) => sizeRows(V, true, h).map((r) => r.hint);

  it("are fixed, whatever size the page was dragged or typed to", () => {
    expect(presets(800)).toEqual(["390 × 844", "834 × 1112", "1280 × 800"]);
    expect(presets(2000)).toEqual(presets(800));
  });

  it("name a page only at exactly their size; any other is Custom", () => {
    expect(presetName(1280, 800, V)).toBe("Desktop");
    expect(presetName(1281, 800, V)).toBeNull();
    expect(presetName(1280, 900, V)).toBeNull();
  });
});

describe("a size typed for a page", () => {
  const box = (id: string, x: number, y: number, w = 1280, h = 800) => ({ id, x, y, w, h });
  it("is held to the range, and nothing but a number is taken", () => {
    expect([parseSide("1920"), parseSide(" 800px "), parseSide("9"), parseSide("99999"), parseSide("wide"), parseSide("")]).toEqual([
      1920,
      800,
      240,
      3840,
      null,
      null,
    ]);
  });
  it("moves the pages beside and below out of the way, and only when they would be covered", () => {
    const all = [box("a", 0, 0), box("b", 1400, 0), box("c", 0, 1000), box("d", 1400, 1000)];
    expect(makeRoom(all[0]!, 390, 844, all)).toEqual([
      { id: "c", x: 0, y: 1044 },
      { id: "d", x: 1400, y: 1044 },
    ]);
    expect(makeRoom(all[0]!, 1920, 800, all)).toEqual([{ id: "b", x: 2040, y: 0 }]);
    expect(makeRoom(all[0]!, 834, 800, all)).toEqual([]);
  });
});

describe("FR-7 Spread sizes", () => {
  it("fans out to every breakpoint, narrowest first; with none, or in Simple, to the devices", () => {
    expect(spreadSizeWidths(sizeRows(V, false))).toEqual([640, 768, 900, 1024]);
    expect(spreadSizeWidths(sizeRows(V, true))).toEqual(DEFAULT_VIEWPORTS.presets.map((p) => p.width).sort((a, b) => a - b));
    expect(spreadSizeWidths(sizeRows({ ...V, breakpoints: [] }, false))).toEqual(DEFAULT_VIEWPORTS.presets.map((p) => p.width).sort((a, b) => a - b));
  });
});

describe("FR-5 size menu rows", () => {
  it("lists the breakpoints by width, an unnamed one by its width, then the presets", () => {
    const rows = sizeRows(V, false);
    expect(rows.map((r) => r.label)).toEqual(["sm", "md", "900", "lg", "Phone", "Tablet", "Desktop"]);
    // Each row says its size as width × height: a preset its own height, a breakpoint the frame's.
    expect(rows.map((r) => r.hint)).toEqual(["640 × 800", "768 × 800", "900 × 800", "1024 × 800", "390 × 844", "834 × 1112", "1280 × 800"]);
    expect(rows.slice(0, 4).every((r) => r.group === "breakpoints")).toBe(true);
  });
  it("has Phone, Tablet and Desktop only in Simple", () => {
    expect(sizeRows(V, true).map((r) => r.label)).toEqual(["Phone", "Tablet", "Desktop"]);
  });
  it("marks the row the frame is on, or none for a custom width", () => {
    const rows = sizeRows(V, false);
    expect(currentRow(rows, 768, 800)).toBe("bp:md");
    expect(currentRow(rows, 900, 800)).toBe("bp:900");
    expect(currentRow(rows, 1280, 800)).toBe("preset:Desktop");
    expect(currentRow(rows, 1500, 800)).toBeNull();
    // An app whose own breakpoint is as wide as Desktop.
    const xl = sizeRows({ ...V, breakpoints: [{ name: "xl", width: 1280, source: "tailwind-theme", file: "src/index.css" }] }, false, 900);
    expect(currentRow(xl, 1280, 900)).toBe("bp:xl");
  });
  it("takes a Custom width in range only", () => {
    expect(parseCustomWidth("1180")).toBe(1180);
    expect(parseCustomWidth(" 375px ")).toBe(375);
    expect(parseCustomWidth("100")).toBeNull();
    expect(parseCustomWidth("5000")).toBeNull();
    expect(parseCustomWidth("12.5")).toBeNull();
    expect(parseCustomWidth("")).toBeNull();
  });
});

describe("FR-6 theme chip", () => {
  it("shows only when the app has a dark mode", () => {
    expect(hasThemeChip(V)).toBe(true);
    expect(hasThemeChip(DEFAULT_VIEWPORTS)).toBe(false);
  });
  it("says the word", () => {
    expect(themeLabel("dark")).toBe("Dark");
    expect(themeLabel("system")).toBe("Same as canvas");
  });
});

describe("size chip words (AU-4 #1193)", () => {
  it("reads the device and the width, never W × H or a breakpoint code", () => {
    expect(sizeChipLine(1280, 800, V, false)).toBe("Desktop · 1280");
    expect(sizeChipLine(1440, 800, V, false)).toBe("Custom · 1440");
    expect(sizeChipLine(834, 1112, V, false)).toBe("Tablet · 834");
    expect(sizeChipLine(390, 844, V, false)).toBe("Phone · 390");
    expect(sizeChipLine(1280, 800, V, true)).toBe("Desktop");
    expect(sizeChipLine(1280, 820, V, true)).toBe("Custom");
  });
});
