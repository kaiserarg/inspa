// The page script the compat harness puts in the Inspa page: which messages count as the editor's pick.
import { afterEach, describe, expect, it, vi } from "vitest";
import { recordEditorPage } from "./compat/lib/measure.mjs";

describe("recordEditorPage", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("never reads an inspa:select as a pick: without the plugin those are proofs, the usages around the element last", () => {
    const listeners = [];
    const window = { addEventListener: (_type, listener) => listeners.push(listener) };
    window.top = window;
    vi.stubGlobal("window", window);
    recordEditorPage();
    const send = (data) => listeners.forEach((listener) => listener({ data }));
    send({ type: "inspa:select", src: "src/List.tsx:14:7", tag: "h2" });
    send({ type: "inspa:select", src: "src/App.tsx:14:5", tag: "main" });
    send({ type: "inspa:text-commit", src: "src/List.tsx:14:7", text: "Work", before: "Projects" });
    // Only the harness's own presses add to the list; the text messages are still traced.
    expect(window.__compatSelects).toEqual([]);
    expect(window.__compatEditTrace).toMatchObject([{ message: "inspa:text-commit", text: "Work", before: "Projects" }]);
  });
});
