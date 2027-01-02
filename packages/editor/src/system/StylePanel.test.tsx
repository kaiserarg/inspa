// @vitest-environment jsdom
// Undo beside a saved style: it takes back the step the save made, which the editor can hear of after the save's answer.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createDocStore } from "../doc.js";
import { createSessionStore } from "../session.js";
import { EditorContext, type EditorCommands } from "../stores.js";
import { createViewStore } from "../view.js";
import { libraryStore } from "./libraryView.js";
import { StylePanel } from "./StylePanel.js";

beforeEach(() => void vi.stubGlobal("CSS", { supports: () => true }));
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

/** The panel of one color, with `value` saved in it. The save answers with `step`. */
async function saved(step: number | undefined, at: { session: string; cur: number }) {
  const session = createSessionStore();
  session.setState(at);
  const view = createViewStore({});
  libraryStore(view).setState({ tokens: [{ name: "--color-accent", value: "#2b59ff", file: "src/tokens.css" }] });
  const revertSteps = vi.fn(async () => {});
  const commands: EditorCommands = {
    libraryEdits: {} as never,
    revertSteps,
    panels: { setTokenValue: async () => (step === undefined ? {} : { step }) },
  };
  render(
    <EditorContext.Provider value={{ session, doc: createDocStore({ frames: [], loaded: true }), view, commands }}>
      <StylePanel name="--color-accent" />
    </EditorContext.Provider>,
  );
  fireEvent.change(screen.getByTestId("library-value"), { target: { value: "#0f766e" } });
  await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Save" })));
  expect(screen.getByTestId("library-said").textContent).toContain("Saved to your code");
  const hear = (now: { session?: string; cur: number }) => act(() => session.setState(now));
  return { hear, revertSteps, undo: () => screen.queryByRole("button", { name: "Undo" }) };
}

it("offers Undo when the save started a design, which is heard of before its step", async () => {
  const { hear, undo, revertSteps } = await saved(1, { session: "Design session", cur: 0 });
  expect(undo()).toBeNull();
  hear({ session: "Library", cur: 0 });
  expect(undo()).toBeNull();
  hear({ cur: 1 });
  await act(async () => void fireEvent.click(undo()!));
  expect(revertSteps).toHaveBeenCalledWith([1], { quiet: true });
});

it("doesn't take a step of the design open before for the save's", async () => {
  const { hear, undo } = await saved(1, { session: "Design session", cur: 1 });
  expect(undo()).toBeNull();
  hear({ session: "Library", cur: 0 });
  expect(undo()).toBeNull();
  hear({ cur: 1 });
  expect(undo()).not.toBeNull();
});

it("offers Undo until another change is made", async () => {
  const { hear, undo } = await saved(3, { session: "Library", cur: 1 });
  hear({ cur: 3 });
  expect(undo()).not.toBeNull();
  hear({ cur: 4 });
  expect(undo()).toBeNull();
});

it("offers none for a save that couldn't be recorded as a step", async () => {
  const { hear, undo } = await saved(undefined, { session: "Library", cur: 1 });
  hear({ cur: 2 });
  expect(undo()).toBeNull();
});
