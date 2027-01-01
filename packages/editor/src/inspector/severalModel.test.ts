import { describe, expect, it } from "vitest";
import { hasWords, selectionColours, severalNote } from "./severalModel.js";

const el = (name: string, src: string, usage?: string) => ({ name, src, isComponent: !!usage, ...(usage ? { usage, sites: [usage] } : {}) });
const RED = "rgb(255, 0, 0)";
const BLUE = "rgb(0, 0, 255)";
const INK = "rgb(20, 20, 20)";
const NONE = "rgba(0, 0, 0, 0)";

describe("the colors of a selection", () => {
  it("lists each once, with every place it is used", () => {
    const all: Array<Record<string, string>> = [
      { "background-color": RED, color: INK },
      { "background-color": BLUE, color: RED, "border-top-width": "1px", "border-top-style": "solid", "border-top-color": RED },
    ];
    expect(selectionColours(all, [el("Badge", "a", "u1"), el("button", "b")])).toEqual([
      {
        color: RED,
        at: [
          { i: 0, of: "fill" },
          { i: 1, of: "text" },
          { i: 1, of: "stroke" },
        ],
      },
      { color: INK, at: [{ i: 0, of: "text" }] },
      { color: BLUE, at: [{ i: 1, of: "fill" }] },
    ]);
  });

  it("is empty when they all have the same ones, and leaves out no color, a picture's and a box's text", () => {
    const same = { "background-color": RED, color: INK };
    expect(selectionColours([same, same], [el("p", "a"), el("p", "b")])).toEqual([]);
    const all = [
      { "background-color": NONE, color: INK },
      { "background-color": NONE, color: RED },
      { "background-color": NONE, color: BLUE },
    ];
    expect(selectionColours(all, [el("p", "a"), el("img", "b"), el("div", "c")])).toEqual([]);
  });
});

it("a picture has no words; a component can", () => {
  expect([hasWords(el("img", "a")), hasWords(el("h1", "a")), hasWords(el("Img", "a", "u"))]).toEqual([false, true, true]);
});

it("says what a change reaches", () => {
  expect(severalNote([el("Badge", "a", "u1"), el("Badge", "a", "u2")])).toMatch(/not the component/);
  expect(severalNote([el("li", "a"), el("li", "a")])).toMatch(/whole list/);
  expect(severalNote([el("h1", "a"), el("p", "b")])).toBeNull();
});
