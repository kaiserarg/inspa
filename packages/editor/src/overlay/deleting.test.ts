import type { MarkBox } from "@inspa/protocol";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createViewStore } from "../view.js";
import { createDeletes, deleteSelection, isGoing, stillGoing, type Followed } from "./deleting.js";
import { afterDelete, buildTree, type BoxTree } from "./hit.js";
import { createOverlayStore, type ElementRef } from "./selection.js";

const el = (src: string): ElementRef => ({ frameId: "f", src, nth: 0, box: { x: 0, y: 0, width: 1, height: 1 }, name: "p", isComponent: false }) as ElementRef;

function picked() {
  const store = createOverlayStore(createViewStore());
  store.getState().select(el("A.tsx:2:3"));
  return { store, sel: store.getState().selection };
}

it("what is being deleted stays picked, marked, until it is written; then nothing is", async () => {
  const { store, sel } = picked();
  let wrote = (_: string) => {};
  const done = deleteSelection(store, sel, () => new Promise((r) => (wrote = r)));
  expect(store.getState().selection).toBe(sel);
  expect(isGoing(sel)).toBe(true);
  wrote("Deleted");
  expect(await done).toBe("Deleted");
  expect(store.getState().selection).toEqual([]);
  expect(isGoing(sel)).toBe(false);
});

it.each([
  ["left for the chat", async () => null],
  ["refused", async () => Promise.reject(new Error("busy"))],
])("one %s stays picked, and can be deleted again", async (_, run) => {
  const { store, sel } = picked();
  await deleteSelection(store, sel, run).catch(() => undefined);
  expect(store.getState().selection).toBe(sel);
  expect(isGoing(sel)).toBe(false);
});

it("what was picked meanwhile stays picked", async () => {
  const { store, sel } = picked();
  const other = el("A.tsx:9:3");
  await deleteSelection(store, sel, async () => (store.getState().select(other), "Deleted"));
  expect(store.getState().selection).toEqual([other]);
});

it("one that another delete moves is still being deleted, and nothing is picked once it is written", async () => {
  const { store, sel } = picked();
  const moved = [el("A.tsx:1:3")];
  await deleteSelection(store, sel, async () => {
    stillGoing(sel, moved);
    store.setState({ selection: moved });
    expect(isGoing(moved)).toBe(true);
    return "Deleted";
  });
  expect(store.getState().selection).toEqual([]);
  expect(isGoing(moved)).toBe(false);
});

/** A page's <section> with a <p> of one line each at `lines`, 20 px high. */
const page = (...lines: number[]): BoxTree =>
  buildTree([
    { src: "Home.tsx:3:5", tag: "section", component: "Home", x: 0, y: 0, width: 400, height: 1000 },
    ...lines.map((line, i): MarkBox => ({ src: `Home.tsx:${line}:7`, tag: "p", component: "Home", x: 0, y: i * 20, width: 400, height: 20 })),
  ]);
const p = (line: number) => ({ src: `Home.tsx:${line}:7`, nth: 0 });
const at = (line: number) => [`Home.tsx:${line}:7`];

/** A page with a Card used at each of `lines`, and a <b> in every Card. */
const cards = (...lines: number[]): BoxTree =>
  buildTree(
    lines.flatMap((line, i): MarkBox[] => [
      { src: "Card.tsx:2:3", usage: `Home.tsx:${line}:7`, tag: "div", component: "Card", x: 0, y: i * 20, width: 400, height: 20 },
      { src: "Card.tsx:3:5", tag: "b", component: "Card", x: 5, y: i * 20 + 5, width: 40, height: 10 },
    ]),
  );

describe("where everything is after a delete", () => {
  const went = (was: BoxTree, now: BoxTree, sites: string[]) => {
    const to = afterDelete(was, now, sites);
    return typeof to === "function" ? was.nodes.map((n) => to(n.i)) : to;
  };
  it.each([
    ["one of five", page(4, 5, 6, 7, 8), page(4, 5, 6, 7), at(5), [0, 1, null, 2, 3, 4]],
    ["the first", page(4, 5, 6), page(4, 5), at(4), [0, null, 1, 2]],
    ["two at once", page(4, 5, 6, 7), page(4, 5), [...at(4), ...at(6)], [0, null, 1, null, 2]],
    ["one of many lines, and another came into view", page(4, 5, 9, 10), page(4, 5, 6, 7), at(5), [0, 1, null, 2, 3]],
    ["a component, by its use", cards(4, 5, 6), cards(4, 5), at(5), [0, 1, null, null, 2, 3]],
    ["what was in it goes too", page(4, 5), buildTree([]), ["Home.tsx:3:5"], [null, null, null]],
  ])("%s", (_, was, now, sites, want) => {
    expect(went(was, now, sites)).toEqual(want);
  });
  it.each([
    ["nothing changed", page(4, 5, 6), page(4, 5, 6), at(5), "same"],
    ["a row came in", page(4, 5, 6), page(4, 5, 6, 7), at(5), "same"],
    ["it isn't on this page", page(4, 5, 6), page(4, 5), at(9), "same"],
    ["more went than was deleted", page(4, 5, 6, 7), page(4, 5), at(5), null],
    ["lines went down", page(4, 5, 6, 7), page(5, 6, 7, 8), at(5), null],
    ["the page is between two renders", page(4, 5, 6), buildTree([]), at(5), null],
  ])("%s", (_, was, now, sites, want) => {
    expect(went(was, now, sites)).toBe(want);
  });
});

describe("deletes on their way", () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  const start = (tree: BoxTree) => {
    const late: ((e: { src: string; nth: number }) => boolean)[] = [];
    const settled = vi.fn();
    const deletes = createDeletes({ trees: () => [["f", tree]], settled, lost: (_, moved) => late.push(moved) });
    const ask = (sites: string[]) => {
      let answer!: (v: string | null) => void;
      deletes.ask(sites, new Promise<string | null>((done) => (answer = done)));
      return async (v: string | null) => {
        answer(v);
        await vi.advanceTimersByTimeAsync(0);
      };
    };
    return { deletes, ask, late, settled };
  };
  const lineOf = (tree: BoxTree, to: ReturnType<ReturnType<typeof start>["deletes"]["drawn"]>, line: number) => {
    expect(to).toBeTypeOf("function");
    const i = (to as Followed)(p(line));
    return i === null ? null : tree.nodes[i]!.box.src;
  };

  it("what was picked meanwhile is followed, once", () => {
    const { deletes, ask } = start(page(4, 5, 6, 7, 8));
    ask(at(5));
    expect(deletes.drawn("f", page(4, 5, 6, 7, 8))).toBe("same");
    deletes.ran("f");
    const now = page(4, 5, 6, 7);
    const to = deletes.drawn("f", now);
    expect(lineOf(now, to, 7)).toBe("Home.tsx:6:7");
    expect(lineOf(now, to, 4)).toBe("Home.tsx:4:7");
    expect(lineOf(now, to, 5)).toBeNull();
    expect(deletes.waiting("f")).toBe(false);
  });

  it("the last one scrolled out of view is no delete", () => {
    const { deletes, ask } = start(page(4, 5, 6, 7, 8));
    ask(at(5));
    expect(deletes.drawn("f", page(4, 5, 6, 7))).toBe("hold");
    expect(deletes.drawn("f", page(4, 5, 6, 7, 8))).toBe("same");
  });

  it("a second delete is known by where the first one moved it", () => {
    const { deletes, ask } = start(page(4, 5, 6, 7, 8));
    ask(at(5));
    ask(at(6));
    deletes.ran("f");
    const first = page(4, 5, 6, 7);
    expect(lineOf(first, deletes.drawn("f", first), 8)).toBe("Home.tsx:7:7");
    deletes.ran("f");
    const second = page(4, 5, 6);
    const to = deletes.drawn("f", second);
    expect(lineOf(second, to, 5)).toBeNull();
    expect(lineOf(second, to, 7)).toBe("Home.tsx:6:7");
  });

  it("two deletes drawn at once", () => {
    const { deletes, ask } = start(page(4, 5, 6, 7, 8));
    ask(at(5));
    ask(at(6));
    deletes.ran("f");
    const now = page(4, 5, 6);
    expect(lineOf(now, deletes.drawn("f", now), 8)).toBe("Home.tsx:6:7");
    expect(deletes.waiting("f")).toBe(false);
  });

  it("boxes that don't tell whether it is drawn leave nothing certain", () => {
    const { deletes, ask } = start(page(4, 5, 6, 7));
    ask(at(5));
    deletes.ran("f");
    expect(deletes.drawn("f", page(4, 5))).toBe("unclear");
    expect(deletes.unclear("f")).toBe(true);
  });

  it.each(["written first", "drawn first"])("places are settled once it is both written and drawn: %s", async (order) => {
    const { deletes, ask, settled } = start(page(4, 5, 6));
    const answer = ask(at(5));
    const draw = async () => {
      deletes.ran("f");
      deletes.drawn("f", page(4, 5));
      // The caller moves what is picked first.
      expect(settled).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(0);
    };
    await (order === "written first" ? answer("Deleted") : draw());
    expect(settled).not.toHaveBeenCalled();
    await (order === "written first" ? draw() : answer("Deleted"));
    expect(settled).toHaveBeenCalledTimes(1);
  });

  it("places aren't settled while another delete is on its way", async () => {
    const { deletes, ask, settled } = start(page(4, 5, 6, 7));
    const [first, second] = [ask(at(7)), ask(at(5))];
    await first("Deleted");
    deletes.ran("f");
    deletes.drawn("f", page(4, 5, 6));
    await second("Deleted");
    expect(settled).not.toHaveBeenCalled();
    deletes.ran("f");
    deletes.drawn("f", page(4, 5));
    await vi.advanceTimersByTimeAsync(0);
    expect(settled).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["refused", (d: ReturnType<typeof start>["deletes"]) => d.ask(at(5), Promise.reject(new Error("list")))],
    ["left for later", (d: ReturnType<typeof start>["deletes"]) => d.ask(at(5), Promise.resolve(null))],
  ])("a delete that is %s is forgotten", async (_, ask) => {
    const { deletes, late, settled } = start(page(4, 5, 6));
    ask(deletes);
    await vi.advanceTimersByTimeAsync(20_000);
    expect(deletes.waiting("f")).toBe(false);
    expect(late).toEqual([]);
    expect(settled).not.toHaveBeenCalled();
  });

  // Every line has a paragraph, and the next one came into view: the boxes are the same as before.
  it("written, but never seen: only what is above it is sure to be where it was", async () => {
    const { deletes, ask, late, settled } = start(page(4, 5, 6, 7));
    const answer = ask(at(5));
    deletes.ran("f");
    expect(deletes.drawn("f", page(4, 5, 6, 7))).toBe("same");
    await answer("Deleted");
    await vi.advanceTimersByTimeAsync(5000);
    expect(late).toHaveLength(1);
    expect([4, 5, 6, 7].map((line) => late[0]!(p(line)))).toEqual([false, true, true, true]);
    expect(settled).not.toHaveBeenCalled();
    expect(deletes.waiting("f")).toBe(false);
  });
});
