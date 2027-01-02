import { useLayoutEffect } from "react";

/**
 * Marks the editor's root with `data-<name>` while `on`, for a surface that changes how everything beside it is drawn.
 * Not `.ed:has(> .surface) > *`: with a rule like that in the sheet, each element added or removed anywhere in the
 * editor restyles all of it (packages/kit/test/has-rules.test.ts).
 */
export function useEditorMark(name: "comparing" | "playing", on = true): void {
  useLayoutEffect(() => {
    const root = document.querySelector<HTMLElement>(".ed");
    if (!on || !root) return;
    root.dataset[name] = "";
    return () => {
      delete root.dataset[name];
    };
  }, [name, on]);
}
