// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { createOverlayStore, type ElementRef, OverlayContext } from "../overlay/selection.js";
import { EditorContext } from "../stores.js";
import { createViewStore } from "../view.js";
import type { VariantGroupLite, VariantRow } from "./propsCommands.js";
import { SharedVariants } from "./SharedVariants.js";

afterEach(cleanup);

const overlay = createOverlayStore(createViewStore({}));
const settle = () => act(async () => new Promise((r) => setTimeout(r, 0)));
const badge = (n: number, name = "Badge") =>
  ({ frameId: "f", src: "src/Badge.tsx:4:3", usage: `src/App.tsx:${n}:5`, nth: n, name, isComponent: true }) as ElementRef;
const tone: VariantRow = { name: "tone", kind: "choice", values: ["neutral", "good", "late"], default: "neutral" };

function show(els: ElementRef[], tones: Record<string, string | undefined>, setVariants = vi.fn(async (_: unknown) => undefined)) {
  const getVariants = vi.fn(async (src: string): Promise<VariantGroupLite[]> => {
    const value = tones[src];
    return [{ component: "Badge", src, spreads: false, props: [{ ...tone, ...(value ? { current: { kind: "string", value } } : {}) }] }];
  });
  render(
    <EditorContext value={{ commands: { getVariants, setVariants } } as never}>
      <OverlayContext value={overlay}>
        <SharedVariants els={els} route="/" />
      </OverlayContext>
    </EditorContext>,
  );
  return setVariants;
}
const menu = () => screen.getByRole<HTMLSelectElement>("combobox", { name: "Tone" });

it("says Mixed where they differ, and writes a pick to those that don't have it yet, together", async () => {
  const set = show([badge(1), badge(2), badge(3)], { "src/App.tsx:1:5": "good", "src/App.tsx:2:5": "late" });
  await settle();
  expect(menu().selectedOptions[0]!.textContent).toBe("Mixed");
  fireEvent.change(menu(), { target: { value: "late" } });
  expect(menu().value).toBe("late");
  await settle();
  expect(set).toHaveBeenCalledOnce();
  expect(set).toHaveBeenCalledWith({
    writes: [
      { src: "src/App.tsx:1:5", name: "tone", value: { kind: "string", value: "late" }, expect: "good" },
      { src: "src/App.tsx:3:5", name: "tone", value: { kind: "string", value: "late" }, expect: null },
    ],
    title: "Badge ×3 · Tone · Mixed → late",
    route: "/",
  });
});

it("goes back and says why when it can't be saved", async () => {
  show(
    [badge(1), badge(2)],
    {},
    vi.fn(async () => {
      throw new Error("1 of 2 couldn't be changed.");
    }),
  );
  await settle();
  fireEvent.change(menu(), { target: { value: "good" } });
  await settle();
  expect(menu().value).toBe("neutral");
  expect(screen.getByRole("status").textContent).toBe("1 of 2 couldn't be changed.");
});

it("isn't there for two different components", async () => {
  show([badge(1), badge(2, "Button")], {});
  await settle();
  expect(screen.queryByTestId("editor-variants")).toBeNull();
});
