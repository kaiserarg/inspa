import { describe, expect, it } from "vitest";
import { designAddress } from "./DesignFrame.js";
import { placePages, runningPages } from "./place.js";

const desktop = { w: 1280, h: 800 };
const phone = { w: 390, h: 844 };

describe("where the pages go", () => {
  it.each([
    ["one page", [desktop], 1],
    ["a wide window takes a row", [desktop, desktop], 2],
    ["many pages take a grid", Array(12).fill(desktop), 4],
  ])("%s", (_, sizes, cols) => {
    const at = placePages(sizes, { w: 1600, h: 900 });
    expect(at).toHaveLength(sizes.length);
    expect(new Set(at.map((p) => p.x)).size).toBe(cols);
  });

  it("never lays one page over another, whatever their sizes", () => {
    const sizes = Array.from({ length: 23 }, (_, i) => (i % 3 ? desktop : i % 2 ? phone : { w: 1920, h: 3000 }));
    const boxes = placePages(sizes, { w: 1280, h: 720 }).map((p, i) => ({ ...p, ...sizes[i]! }));
    for (const [i, a] of boxes.entries())
      for (const b of boxes.slice(i + 1)) expect(a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y).toBe(true);
  });

  it("has a place for each of the most pages a file can hold", () => expect(placePages(Array(500).fill(phone), { w: 1280, h: 720 })).toHaveLength(500));
});

describe("which pages run", () => {
  const pages = Array.from({ length: 6 }, (_, i) => ({ id: `p${i}`, x: i * 100, y: 0, w: 80, h: 80 }));
  const all = { x: -10, y: -10, w: 700, h: 100 };
  const near = (i: number) => ({ x: i * 100, y: 0, w: 80, h: 80 });

  it("all in sight, when there is room", () => expect([...runningPages(pages, all, null, [])].sort()).toEqual(pages.map((p) => p.id)));
  it("the middle first when there isn't", () => expect([...runningPages(pages, all, null, [], 2)].sort()).toEqual(["p2", "p3"]));
  it("one that left the window goes on, until others need its place", () => {
    expect(runningPages(pages, near(1), null, ["p0"], 2)).toEqual(["p1", "p0"]);
    expect(runningPages(pages, near(2), null, ["p1", "p0"], 2)).toEqual(["p2", "p1"]);
  });
  it("the open page always runs, and starts no others", () => expect(runningPages(pages, all, "p5", ["p0", "p1"], 2)).toEqual(["p5", "p0"]));
  it("the same answer when nothing changes", () => {
    const before = ["p0", "p1"];
    expect(runningPages(pages, near(1), null, before)).toBe(before);
  });
});

describe("the address a design may run on", () => {
  const here = { hostname: "127.0.0.1", href: "http://127.0.0.1:4400/" };
  it.each(["http://abc.localhost:4400/s/x-1/app/", "https://files.example/s/x-1/app/"])("%s", (url) => expect(designAddress(url, here)).toBe(url));
  it.each(["http://127.0.0.1:4400/s/x-1/app/", "http://127.0.0.1:4401/", "/s/x-1/app/", "javascript:alert(1)", "data:text/html,x", "http://"])(
    "never %s",
    (url) => expect(designAddress(url, here)).toBeUndefined(),
  );
});
