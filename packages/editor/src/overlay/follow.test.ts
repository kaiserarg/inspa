import { describe, expect, it } from "vitest";
import type { MarkBox } from "@inspa/protocol";
import { placeAfter, textChanged, textUnknown, whereNow } from "./follow.js";
import { buildTree, movedSource, type BoxTree } from "./hit.js";

/** A page's <section> from line 3 with the lines of `code` in it, each a <p>; a mark covers the start of the code there and of what follows it. */
function page(code: readonly string[], opts: { rev?: string; from?: number; to?: number; end?: string; marks?: boolean } = {}): BoxTree {
  const { rev = code.join(), from = 0, to = code.length, end, marks = true } = opts;
  const all = [...code, "end"];
  const boxes: MarkBox[] = [{ src: "Home.tsx:3:5", tag: "section", x: 0, y: 0, width: 400, height: 1000, mark: `${rev}.section` }];
  code.forEach((c, i) => {
    if (i < from || i >= to) return;
    const mark = c.startsWith("same") ? "same" : all.slice(i, i + 2).join("+");
    boxes.push({ src: `Home.tsx:${i + 4}:7`, tag: "p", x: 0, y: i * 20, width: 400, height: 20, mark: `${rev}.${mark}` });
  });
  if (end) boxes.push({ src: `Home.tsx:${code.length + 5}:5`, tag: "footer", x: 0, y: 1000, width: 400, height: 20, mark: `${rev}.${end}` });
  return buildTree(marks ? boxes : boxes.map(({ mark: _, ...b }) => b));
}
const line = (n: number) => `Home.tsx:${n}:7`;
const four = ["One", "Three", "Four", "Five"];
const five = ["One", "Two", "Three", "Four", "Five"];
const rows = (n: number) => Array.from({ length: n }, (_, i) => `same${i}`);

describe("where an element is written after an edit", () => {
  it.each<[string, BoxTree, BoxTree, number, number | null]>([
    ["a delete above it undone", page(four), page(five), 6, 7],
    ["one above the edit", page(four), page(five), 4, 4],
    ["a delete above it", page(five), page(four), 7, 6],
    ["the one that was taken out", page(five), page(four), 5, null],
    ["a duplicate above it", page(five), page(["One", "Two", "Two", "Three", "Four", "Five"]), 7, 8],
    ["pushed out of view by it, as many in view", page(four, { to: 3 }), page(five, { to: 3 }), 6, 7],
    ["more came into view", page(five, { to: 3 }), page(five), 5, 5],
    ["scrolled out of view", page(five), page(five, { from: 3 }), 4, 4],
    ["its own words changed", page(five), page(["One", "Two", "Tree", "Four", "Five"]), 6, 6],
    ["rows that start alike, nothing tells which", page(rows(4), { end: "footer" }), page(rows(5), { end: "footer" }), 6, null],
    ["the last of them, with nothing after it", page(rows(4)), page(rows(5)), 7, null],
    ["they moved together", page(["One", "Two", ...rows(3)], { end: "footer" }), page(["One", "New", "Two", ...rows(3)], { end: "footer" }), 7, 8],
    ["they only came into view", page(rows(9), { to: 4 }), page(rows(9), { to: 5 }), 6, 6],
  ])("%s", (_, was, now, from, to) => {
    expect(placeAfter(was, now, line(from))).toBe(to && line(to));
  });

  describe("with duplicates, the one that is there stays picked, and its copy isn't", () => {
    /** The page after a copy of each element on `lines` of `code`, and what the one who wrote it says. */
    const duplicate = (code: readonly string[], lines: readonly number[]) => {
      const after = code.flatMap((c, i) => (lines.includes(i + 4) ? [c, c] : [c]));
      const moved = lines.map((l, k) => ({ from: line(l), to: line(l + k), copy: line(l + k + 1) }));
      return { was: page(code, { end: "footer" }), now: page(after, { end: "footer" }), wrote: [{ before: code.join(), after: after.join(), moved }] };
    };
    it.each([
      ["one", five, [5]],
      ["several", five, [4, 6, 7]],
      ["several beside each other", five, [5, 6]],
      ["rows that start alike", rows(4), [5, 6]],
    ])("%s: drawn, undone and done again", (_, code, lines) => {
      const { was, now, wrote } = duplicate(code, lines);
      lines.forEach((l, k) => {
        expect(placeAfter(was, now, line(l), { duplicated: wrote })).toBe(line(l + k));
        expect(placeAfter(now, was, line(l + k), { duplicated: wrote })).toBe(line(l));
        // The copy goes with the undo.
        expect(placeAfter(now, was, line(l + k + 1), { duplicated: wrote })).toBeNull();
      });
    });

    it("the next change isn't its undo, and something else stands there: never that one", () => {
      const { now, wrote } = duplicate(five, [6]);
      // An undone delete above puts "New" where the picked one was; then both changes at once.
      for (const code of [
        ["One", "New", "Two", "Three", "Three", "Four", "Five"],
        ["One", "New", "Two", "Three", "Four", "Five"],
        ["One", "New", "Four", "Five"],
      ]) {
        const to = placeAfter(now, page(code, { end: "footer" }), line(6), { duplicated: wrote, wentBack: true });
        expect([null, ...code.flatMap((c, i) => (c === "Three" ? [line(i + 4)] : []))]).toContain(to);
      }
    });

    it("its own words changed after it: still that one, where it is", () => {
      const { now, wrote } = duplicate(five, [6]);
      expect(placeAfter(now, page(["One", "Two", "Tree", "Three", "Four", "Five"], { end: "footer" }), line(6), { duplicated: wrote })).toBe(line(6));
    });

    it("drawn together with an earlier change, its copy isn't taken for it", () => {
      const { now, wrote } = duplicate(five, [6]);
      const before = page(four, { end: "footer" });
      expect(placeAfter(before, now, line(5), { duplicated: wrote })).not.toBe(wrote[0]!.moved[0]!.copy);
    });

    it("without word of it, the picked one is never an element that says something else", () => {
      const { was, now } = duplicate(five, [5, 6]);
      const said = (tree: BoxTree, at: string | null | undefined) =>
        tree.nodes
          .find((n) => n.box.src === at)
          ?.box.mark?.split(".")[1]
          ?.split("+")[0];
      for (const l of [4, 5, 6, 7, 8]) {
        const to = placeAfter(was, now, line(l));
        if (to) expect(said(now, to)).toBe(five[l - 4]);
      }
    });
  });

  it("says when the page is still asking what a file says", () => {
    const [was, now] = [page(five), page(four, { marks: false })];
    expect([textUnknown(was, now, line(5)), textUnknown(now, was, line(5)), textUnknown(was, was, line(5))]).toEqual([true, false, false]);
    expect([textChanged(was, page(four), line(5)), textChanged(was, page(five, { from: 2 }), line(5))]).toEqual([true, false]);
  });

  it("out of view, it isn't the one at its old place", () => {
    const was = page(four, { to: 3 });
    expect(whereNow(was, page(five, { to: 3 }), was.nodes[3]!)).toBeNull();
  });

  it("a page that doesn't say what is written: as before", () => {
    const [was, now] = [page(four, { marks: false }), page(five, { marks: false })];
    expect(placeAfter(was, now, line(6))).toBeUndefined();
    expect(whereNow(was, now, was.nodes[3]!)).toBeUndefined();
    expect(movedSource(was, now, line(6))).toBe(line(6));
  });

  it("rows with something of their own in them move with it", () => {
    const list = (words: readonly string[]) =>
      buildTree(
        words.flatMap((w, i): MarkBox[] => [
          { src: `L.tsx:${i * 3 + 1}:3`, tag: "li", x: 0, y: i * 20, width: 400, height: 20, mark: `${words.join()}.li` },
          { src: `L.tsx:${i * 3 + 2}:5`, tag: "b", x: 5, y: i * 20 + 5, width: 40, height: 10, mark: `${words.join()}.${w}` },
        ]),
      );
    expect(placeAfter(list(four), list(five), "L.tsx:4:3")).toBe("L.tsx:7:3");
    expect(placeAfter(list(four), list(five), "L.tsx:7:3")).toBe("L.tsx:10:3");
    expect(placeAfter(list(four), list(five), "L.tsx:1:3")).toBe("L.tsx:1:3");
  });
});

describe("an element of a component, written at the same place as the others", () => {
  const cards = (names: readonly string[], marks = true) =>
    buildTree(
      names.flatMap((name, i): MarkBox[] => [
        {
          src: "Card.tsx:2:3",
          usage: `Home.tsx:${i + 4}:7`,
          tag: "div",
          component: "Card",
          x: 0,
          y: i * 20,
          width: 400,
          height: 20,
          ...(marks && { mark: "c.div", usageMark: `${names.join()}.${name}` }),
        },
        { src: "Card.tsx:3:5", tag: "b", component: "Card", x: 5, y: i * 20 + 5, width: 40, height: 10, ...(marks && { mark: "c.b" }) },
      ]),
    );
  it.each([
    ["the component", 4, 6],
    ["what is in it", 5, 7],
    ["one above the edit", 0, 0],
  ])("%s", (_, from, to) => {
    const was = cards(four);
    expect(whereNow(was, cards(five), was.nodes[from]!)).toBe(to);
  });
  it("the one that was taken out", () => {
    const was = cards(five);
    expect(whereNow(was, cards(four), was.nodes[2]!)).toBeNull();
  });
});
