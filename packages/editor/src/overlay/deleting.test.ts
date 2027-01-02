import { expect, it } from "vitest";
import { createViewStore } from "../view.js";
import { deleteSelection, isGoing } from "./deleting.js";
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
