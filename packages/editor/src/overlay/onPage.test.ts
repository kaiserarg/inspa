import { expect, test } from "vitest";
import { offPage, onPage } from "./onPage.js";

const page = { w: 1280, h: 800 };

test("a box inside the page is itself", () => {
  const box = { x: 20, y: 30, width: 100, height: 50 };
  expect(onPage(box, page)).toEqual(box);
  expect(offPage(box, page)).toBe(false);
});

test("a card taller than the page stops at the page's edges", () => {
  expect(onPage({ x: 240, y: 600, width: 400, height: 900 }, page)).toEqual({ x: 240, y: 600, width: 400, height: 200 });
  // Scrolled: its top is over the page's top.
  expect(onPage({ x: -10, y: -300, width: 2000, height: 1500 }, page)).toEqual({ x: 0, y: 0, width: 1280, height: 800 });
});

test("a box scrolled out of the page has no size and is off it", () => {
  for (const box of [
    { x: 0, y: 900, width: 100, height: 50 },
    { x: 0, y: -80, width: 100, height: 50 },
  ]) {
    expect(offPage(box, page)).toBe(true);
    expect(onPage(box, page).height).toBe(0);
  }
  expect(offPage({ x: 0, y: 0, width: 0, height: 0 }, page)).toBe(false);
});
