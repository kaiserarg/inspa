import { expect, it } from "vitest";
import { offBar } from "./place.js";

it("the comment box keeps off the selection bar, so its Comment button can close it", () => {
  const host = { w: 1440, h: 900 };
  const bar = { x: 600, y: 400, w: 140, h: 36 };
  const box = { x: 700, y: 380, w: 272, h: 120 };
  expect(offBar(box, bar, host, 900)).toEqual({ x: 748, y: 380 });
  // No room beside it: under it, or over it at the bottom of the window.
  expect(offBar(box, bar, host, 700)).toEqual({ x: 700, y: 444 });
  expect(offBar({ ...box, y: 780 }, { ...bar, y: 800 }, host, 700)).toEqual({ x: 700, y: 672 });
  expect(offBar({ ...box, x: 900 }, bar, host, 900)).toEqual({ x: 900, y: 380 });
  expect(offBar(box, null, host, 900)).toEqual({ x: 700, y: 380 });
});
