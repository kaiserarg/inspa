/** The patch that is being opened: picked from the designs menu or dropped on the window, then shown by `OpenPatch`. */
import { createStore } from "zustand/vanilla";
import type { ViewStore } from "../view.js";

export const patchStore = createStore<{ file: File | null; opening: boolean }>(() => ({ file: null, opening: false }));

export const isPatch = (name: string): boolean => /\.(patch|diff)$/i.test(name);

export function openPatchSheet(view: ViewStore, file: File): void {
  // One that is opening already goes on.
  if (patchStore.getState().opening) return;
  patchStore.setState({ file });
  view.getState().openSheet("open-patch");
}

/** Asks for the file with the computer's own dialog. */
export function pickPatch(view: ViewStore): void {
  const input = document.createElement("input");
  input.type = "file";
  input.accept = ".patch,.diff";
  input.hidden = true;
  const done = () => input.remove();
  input.addEventListener("cancel", done);
  input.addEventListener("change", () => {
    done();
    const file = input.files?.[0];
    if (!file) return;
    // Focus comes back to the crumb when the sheet closes: the menu it was asked from is gone.
    document.querySelector<HTMLElement>('[data-testid="editor-session"]')?.focus();
    openPatchSheet(view, file);
  });
  // In the page, as Safari forgets one that isn't.
  document.body.append(input);
  input.click();
}
