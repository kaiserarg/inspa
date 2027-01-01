// @vitest-environment jsdom
// A long History draws a screenful of rows as it opens and the rest in the frames after; the keyboard, and a step it is
// opened on, don't wait for them.
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createDocStore } from "../doc.js";
import { createSessionStore, type Step } from "../session.js";
import { EditorContext } from "../stores.js";
import { createViewStore } from "../view.js";
import { HistoryPanel } from "./HistoryPanel.js";

const steps = (n: number): Step[] =>
  Array.from({ length: n }, (_, i) => ({ n: i + 1, label: `Change ${i + 1}`, kind: "prompt", prompt: `Change ${i + 1}`, at: i }));
const design = { slug: "d", name: "D", created: "2026-12-01T10:00:00Z", baseRef: "main" };

let root: Root;
let host: HTMLElement;
const frames = new Map<number, FrameRequestCallback>();
let frame = 0;
const stores = { doc: createDocStore(), view: createViewStore(), session: createSessionStore(), commands: {} };

const ids = () => [...host.querySelectorAll<HTMLElement>("[data-entry]")].map((e) => Number(e.dataset.entry));
const focused = () => (document.activeElement as HTMLElement).dataset.entry;
/** One frame is painted, and what waited for it runs. */
const paint = () =>
  act(async () => {
    const due = [...frames.values()];
    frames.clear();
    for (const f of due) f(0);
    await new Promise((r) => setTimeout(r, 5));
  });
const open = (at?: number) =>
  act(async () => {
    stores.view.getState().openHistory(at);
    root.render(
      <EditorContext.Provider value={stores as never}>
        <HistoryPanel />
      </EditorContext.Provider>,
    );
  });

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  frames.clear();
  vi.stubGlobal("requestAnimationFrame", (f: FrameRequestCallback) => {
    frames.set(++frame, f);
    return frame;
  });
  vi.stubGlobal("cancelAnimationFrame", (n: number) => void frames.delete(n));
  stores.session.setState({ steps: steps(130), cur: 130, designs: { open: "d", designs: [design], original: { baseRef: "main" } } } as never);
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

it("draws the newest rows first, and every row in order a few frames later", async () => {
  await open();
  expect(ids()).toEqual(Array.from({ length: 30 }, (_, i) => 130 - i));
  for (let i = 0; i < 4; i++) await paint();
  expect(ids()).toEqual(Array.from({ length: 131 }, (_, i) => 130 - i));
});

it("End goes to the oldest row before it was drawn", async () => {
  await open();
  const first = host.querySelector<HTMLElement>('[data-entry="130"]')!;
  first.focus();
  await act(async () => void first.dispatchEvent(new KeyboardEvent("keydown", { key: "End", bubbles: true })));
  expect(focused()).toBe("0");
});

it("opened on an old step, its row takes focus at once", async () => {
  await open(12);
  expect(focused()).toBe("12");
});

it("a new step leaves the focused last row alone", async () => {
  stores.session.setState({ steps: steps(30), cur: 30 });
  await open();
  host.querySelector<HTMLElement>('[data-entry="0"]')!.focus();
  await act(async () => stores.session.setState({ steps: steps(31), cur: 31 }));
  expect(ids()).toHaveLength(32);
  expect(focused()).toBe("0");
});
