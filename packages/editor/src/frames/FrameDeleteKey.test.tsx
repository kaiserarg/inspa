// @vitest-environment jsdom
// Delete pressed again after it deleted an element: the page that one was on is still selected, and stays on the canvas.
import { cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { createDocStore, type Frame } from "../doc.js";
import { createOverlayStore, OverlayContext } from "../overlay/selection.js";
import { createSessionStore } from "../session.js";
import { EditorContext, type EditorCommands } from "../stores.js";
import { createViewStore } from "../view.js";
import { createFramesStore, FramesProvider } from "./facts.js";
import { FrameDeleteKey } from "./FrameDeleteKey.js";

afterEach(cleanup);

const page: Frame = { id: "home", name: "Home", route: "/", x: 0, y: 0, w: 900, h: 400, src: "about:blank" };

it("takes the page only when Delete didn't just take an element on it", () => {
  const removed: string[] = [];
  const view = createViewStore({});
  const overlay = createOverlayStore(view);
  const shared = { session: createSessionStore(), doc: createDocStore({ frames: [page], loaded: true }), view };
  const store = createFramesStore();
  // Its commands are new ones each time the editor draws, as they are after an edit.
  const ui = () => (
    <EditorContext value={{ ...shared, commands: {} as EditorCommands }}>
      <FramesProvider value={{ store, commands: { remove: (id: string) => void removed.push(id) } }}>
        <OverlayContext value={overlay}>
          <FrameDeleteKey />
        </OverlayContext>
      </FramesProvider>
    </EditorContext>
  );
  const { rerender } = render(ui());
  const press = (key: string) => fireEvent.keyDown(document.body, { key });
  overlay.getState().select({ frameId: "home", src: "A.tsx:2:3", nth: 0, box: { x: 0, y: 0, width: 1, height: 1 }, name: "p", isComponent: false });
  press("Delete");
  // The element is gone; its page is what is selected now.
  overlay.getState().select(null);
  rerender(ui());
  press("Delete");
  press("Backspace");
  expect(view.getState().selected).toBe("home");
  expect(removed).toEqual([]);
  fireEvent.pointerDown(document.body);
  press("Delete");
  expect(removed).toEqual(["home"]);
});
