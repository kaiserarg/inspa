import type { DocStore, OverlayCommands } from "@inspa/editor";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { noteFrameMessage, resetSelection, tokenFor } from "../api/source-rev.js";
import { createHostSelection } from "./hostSelection.js";

type ElementRef = Parameters<NonNullable<OverlayCommands["selected"]>>[0][number];

const el = (src: string, more: Partial<ElementRef> = {}): ElementRef => ({
  frameId: "s1",
  src,
  nth: 0,
  box: { x: 0, y: 0, width: 1, height: 1 },
  name: "button",
  isComponent: false,
  ...more,
});
const doc = { getState: () => ({ frames: [{ id: "s1", route: "/settings" }] }) } as unknown as DocStore;
beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

it("tells the server what is selected, once it settles, and when nothing is", () => {
  const sent: unknown[] = [];
  const { selected } = createHostSelection(doc, (async (_url: string, init: RequestInit) => {
    sent.push(JSON.parse(String(init.body)));
    return new Response("{}");
  }) as unknown as typeof fetch);
  selected([el("src/A.tsx:1:1")]);
  selected([el("src/B.tsx:2:3", { name: "Card", isComponent: true, usage: "src/App.tsx:9:5" }), el("src/A.tsx:1:1"), el("src/A.tsx:1:1", { nth: 1 })]);
  vi.runAllTimers();
  expect(sent).toEqual([{ src: "src/B.tsx:2:3", component: "Card", usage: "src/App.tsx:9:5", also: ["src/A.tsx:1:1"], page: "/settings" }]);
  selected([]);
  vi.runAllTimers();
  selected([]);
  vi.runAllTimers();
  expect(sent.slice(1)).toEqual([null]);
});

it("says at once what is picked: a place only proven around the last pick is proven anew, as the page's selection", () => {
  const at = "src/App.tsx:9:5";
  const { selected } = createHostSelection(doc, (async () => new Response("{}")) as unknown as typeof fetch);
  const token = `${at}#1111111111111111.aaaaaaaaaaaaaaaa`;
  noteFrameMessage({ type: "inspa:select", version: 1, src: "src/A.tsx:1:1", tokens: { [at]: token } });
  selected([el("src/A.tsx:1:1")]);
  expect(tokenFor(at)).toBe(token);
  selected([el(at)]);
  expect(tokenFor(at)).toBeUndefined();
  resetSelection();
});
