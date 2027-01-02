// @vitest-environment jsdom
// Pastes pressed quickly wait for each other. When one is refused, those behind it were to go to the same place.
import { cleanup, render } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { createViewStore } from "../view.js";
import { type ElementClip, holdElements } from "./clipboard.js";
import type { OverlayCommands } from "./commands.js";
import { createOverlayStore } from "./selection.js";
import { type CopyPaste, useCopyPaste } from "./useCopyPaste.js";

afterEach(cleanup);

const at = (src: string) => ({ frameId: "home", src, nth: 0, box: { x: 0, y: 0, width: 1, height: 1 }, name: "p", isComponent: false });

function setup() {
  const view = createViewStore({});
  const store = createOverlayStore(view);
  const targets: string[] = [];
  const answers: { refuse: () => void }[] = [];
  const paste: OverlayCommands["paste"] = (_frame, target) => {
    targets.push(target);
    return new Promise((_, no) => answers.push({ refuse: () => no(new Error("The page has just changed.")) }));
  };
  let keys!: CopyPaste;
  const Host = () => {
    // The page never answers: the command is asked all the same, as the place counts from the press.
    const bridge = () => ({ request: () => new Promise(() => {}) }) as never;
    keys = useCopyPaste({ view, store, commands: { paste }, bridge, pageRoot: () => null, structure: () => {}, notify: () => {} });
    return null;
  };
  holdElements({ items: [{}] } as unknown as ElementClip);
  render(<Host />);
  return { store, targets, answers, paste: () => keys.paste() };
}

it("drops the ones waiting behind a refused one, and takes the next press", async () => {
  const { store, targets, answers, paste } = setup();
  store.getState().select(at("A.tsx:6:3"));
  paste();
  paste();
  await vi.waitFor(() => expect(answers).toHaveLength(1));
  answers[0]!.refuse();
  await new Promise((r) => setTimeout(r, 20));
  expect(targets).toEqual(["A.tsx:6:3"]);
  paste();
  await vi.waitFor(() => expect(targets).toEqual(["A.tsx:6:3", "A.tsx:6:3"]));
});

it("keeps one waiting for something picked since", async () => {
  const { store, targets, answers, paste } = setup();
  store.getState().select(at("A.tsx:6:3"));
  paste();
  await vi.waitFor(() => expect(answers).toHaveLength(1));
  store.getState().select(at("A.tsx:2:3"));
  paste();
  answers[0]!.refuse();
  await vi.waitFor(() => expect(targets).toEqual(["A.tsx:6:3", "A.tsx:2:3"]));
});
