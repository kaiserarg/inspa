// @vitest-environment jsdom
import { cleanup, render, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { EditorCommands } from "./stores.js";
import { createViewStore } from "./view.js";
import { useWindowMenu, type MenuAsk, type MenuCan } from "./windowMenu.js";

afterEach(cleanup);

function Editor({ view, commands }: { view: ReturnType<typeof createViewStore>; commands: EditorCommands }) {
  useWindowMenu(view, commands);
  return (
    <>
      <input aria-label="field" />
      <div className="ed-f-wrap">
        <input aria-label="inspector" />
      </div>
    </>
  );
}

it("does what the editor's own keys do, and says when the text has Undo", async () => {
  const said: MenuCan[] = [];
  let ask: (a: MenuAsk) => void = () => {};
  const undo = vi.fn();
  const view = createViewStore();
  const commands: EditorCommands = { undo, windowMenu: { say: (c) => said.push(c), on: (hear) => ((ask = hear), () => {}) } };
  const page = render(<Editor view={view} commands={commands} />);
  expect(said).toEqual([{ undo: true, redo: false, text: false }]);

  ask("undo");
  ask("redo");
  expect(undo).toHaveBeenCalledOnce();
  ask("settings");
  expect(view.getState().sheet).toBe("settings");
  ask("shortcuts");
  expect(view.getState().sheet).toBe("shortcuts");
  ask("report");
  expect([view.getState().sheet, view.getState().settingsSection]).toEqual(["help", "report"]);
  ask("help");
  expect([view.getState().sheet, view.getState().settingsSection]).toEqual(["help", "general"]);

  page.getByLabelText("field").focus();
  await waitFor(() => expect(said.at(-1)!.text).toBe(true));
  // An inspector field that isn't mid-edit leaves ⌘Z to the session, as the key does.
  page.getByLabelText("inspector").focus();
  await waitFor(() => expect(said.at(-1)!.text).toBe(false));
});
