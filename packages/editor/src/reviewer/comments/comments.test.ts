/** Comments in reviewer mode, without a browser: which page and place a pin has, what of a page's answer counts, and that no words get lost. */
import type { PinDraft, PinnedComments, PinnedRemark, PinPlace } from "@inspa/protocol";
import { describe, expect, it, vi } from "vitest";
import { parseBox, parseFound, parseSeen, talkTo } from "./pageTalk.js";
import { numbered, pageOf, spotOf } from "./places.js";
import { type CommentsHost, CommentsProblem, createComments } from "./store.js";

const pages = [
  { id: "p1", name: "Shop", src: "app/index.html" },
  { id: "p2", name: "Shop, signed in", src: "app/index.html" },
  { id: "p3", name: "Cart", src: "app/cart.html" },
];
const part = { steps: "main:1", tag: "main", text: "Pay" };
const place: PinPlace = { page: "Cart", src: "app/cart.html", part, x: 0.5, y: 0.5 };

describe("the page of a comment", () => {
  it.each([
    ["Shop, signed in", "app/index.html", "p2"],
    ["Renamed", "app/cart.html", "p3"],
    ["Cart", "app/moved.html", "p3"],
    ["Gone", "app/gone.html", undefined],
  ])("%s in %s", (page, src, id) => expect(pageOf({ ...place, page, src }, pages)?.id).toBe(id));
  it("has one row of numbers: what is on GitHub, then the drafts", () => {
    const remark = { id: "comment-1", author: "bo", text: "x", at: "", url: "", version: 1 } satisfies PinnedRemark;
    const draft = { id: "draft-0001", place, version: 1, text: "" };
    expect(numbered([remark, { ...remark, id: "comment-2", place }], [draft], pages).map((c) => [c.n, c.id])).toEqual([
      [1, "comment-2"],
      [2, "draft-0001"],
    ]);
  });
});

describe("the place of a pin", () => {
  const size = { w: 1000, h: 800 };
  const at = (box: object | null, page = "/cart", p = place) => spotOf({ id: "c", place: p }, { at: page, spots: { c: box as never } }, "/cart", size);
  it("is at its point of the part, wherever that is now", () => {
    expect(at({ x: 100, y: 200, w: 50, h: 20 })).toEqual({ x: 125, y: 210 });
    expect(at({ x: 100, y: -200, w: 50, h: 20 })).toBeNull();
  });
  it("is the page's corner when the part isn't there, or the page shows another address", () => {
    expect(at(null)).toBe("gone");
    expect(at({ x: 0, y: 0, w: 1, h: 1 }, "/thanks")).toBe("gone");
    expect(at({ x: 0, y: 0, w: 2, h: 2 }, "/thanks", { ...place, at: "/thanks" })).toEqual({ x: 1, y: 1 });
  });
  it("isn't known before the page has said", () => expect(spotOf({ id: "c", place }, undefined, undefined, size)).toBeNull());
  it("needs no part", () => {
    const { part: _, ...whole } = place;
    expect(at(null, "/cart", whole)).toEqual({ x: 500, y: 400 });
  });
});

describe("what a page of the design answers", () => {
  it("counts only when it is what was asked for", () => {
    expect(parseBox([1, 2, 3, 4])).toEqual({ x: 1, y: 2, w: 3, h: 4 });
    for (const no of [null, [1, 2, 3], [1, 2, -3, 4], [1, 2, 3, "4"], [1, 2, 3, Number.NaN], [1, 2, 3, 1e9], { 0: 1 }]) expect(parseBox(no)).toBeNull();
    expect(parseFound({ part, box: [1, 2, 3, 4], at: 5 })).toEqual({ at: "/", part, box: { x: 1, y: 2, w: 3, h: 4 } });
    for (const no of [{ ...part, steps: "a > b" }, { ...part, text: "x".repeat(81) }, { ...part, tag: "<b>" }, null])
      expect(parseFound({ part: no, box: [1, 2, 3, 4] })).toBeNull();
    expect(parseSeen({ at: "/", spots: { a: [1, 2, 3, 4], other: [1, 2, 3, 4] } }, ["a", "toString"])).toEqual({
      at: "/",
      spots: { a: { x: 1, y: 2, w: 3, h: 4 }, toString: null },
    });
  });
  it("is heard from that frame alone, on the design's address", () => {
    const listeners: ((e: unknown) => void)[] = [];
    const win = { addEventListener: (_: string, f: (e: unknown) => void) => listeners.push(f), removeEventListener: () => undefined } as unknown as Window;
    const inside = { postMessage: vi.fn() };
    const onHome = vi.fn();
    talkTo({ src: "http://abc.localhost:1/x", contentWindow: inside } as unknown as HTMLIFrameElement, { onHome, onSeen: vi.fn() }, win);
    const say = (source: unknown, origin: string, data: unknown) => listeners[0]!({ source, origin, data });
    const ready = { from: "inspa-review", ready: 1, at: "/cart" };
    say({}, "http://abc.localhost:1", ready);
    say(inside, "http://other.localhost:1", ready);
    say(inside, "http://abc.localhost:1", { ready: 1 });
    say(inside, "http://abc.localhost:1", "x");
    expect(onHome).not.toHaveBeenCalled();
    say(inside, "http://abc.localhost:1", ready);
    say(inside, "http://abc.localhost:1", { ...ready, at: "/elsewhere" });
    expect(onHome.mock.calls).toEqual([["/cart"]]);
  });
});

describe("drafts", () => {
  function start(more: Partial<CommentsHost> = {}) {
    const kept = new Map<string, PinDraft>();
    const host: CommentsHost = {
      load: async () => ({ repo: "a/b", number: 1, url: "", signedIn: true, remarks: [], drafts: [...kept.values()], verdict: null }) satisfies PinnedComments,
      save: async (d) => void kept.set(d.id, d),
      remove: async (id) => void kept.delete(id),
      verdict: async () => undefined,
      outgoing: async () => Promise.reject(new CommentsProblem("Sign in", true)),
      send: async () => undefined,
      ...more,
    };
    return { kept, c: createComments(host) };
  }
  const texts = (c: ReturnType<typeof createComments>) => c.store.getState().drafts.map((d) => d.text);

  it("are kept as they are typed, the newest words last, and not before there are any", async () => {
    const { kept, c } = start();
    c.add(place, 2);
    await c.flush();
    expect(kept.size).toBe(0);
    const id = c.store.getState().current!;
    for (const text of ["C", "Ca", "Calm"]) c.write(id, text);
    await c.flush();
    expect([...kept.values()]).toEqual([{ id, place, version: 2, text: "Calm" }]);
    c.write(id, " ");
    await c.flush();
    expect([kept.size, texts(c)]).toEqual([0, [" "]]);
  });
  it("that are being written outlast an answer that is older", async () => {
    let answer = (_: PinnedComments) => undefined as void;
    let slow = true;
    const { kept, c } = start();
    const { c: d } = start({
      load: () =>
        slow
          ? new Promise((ok) => (answer = ok))
          : Promise.resolve({ repo: "", number: 1, url: "", signedIn: true, remarks: [], drafts: [...kept.values()], verdict: null }),
      save: async (x) => void kept.set(x.id, x),
    });
    void c;
    const loading = d.load();
    await Promise.resolve();
    d.add(place, 1);
    d.write(d.store.getState().current!, "New");
    await d.flush();
    slow = false;
    answer({ repo: "", number: 1, url: "", signedIn: true, remarks: [], drafts: [], verdict: null });
    await loading;
    expect(texts(d)).toEqual(["New"]);
  });
  it("that couldn't be kept say so, keep their words, and are tried again before sending", async () => {
    let full = true;
    const saved: string[] = [];
    const { c } = start({ save: async (d) => (full ? Promise.reject(new CommentsProblem("The disk is full")) : void saved.push(d.text)) });
    c.add(place, 1);
    c.write(c.store.getState().current!, "Calm");
    await c.flush();
    c.judge("good");
    await c.flush();
    expect([c.store.getState().unsaved, texts(c)]).toEqual(["The disk is full", ["Calm"]]);
    await c.look();
    expect(c.store.getState()).toMatchObject({ send: null, problem: null, unsaved: "The disk is full" });
    full = false;
    await c.look();
    expect(saved).toEqual(["Calm"]);
    expect(c.store.getState()).toMatchObject({ unsaved: null, problem: { signIn: true } });
  });
});
