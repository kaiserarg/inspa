// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { copiedElements, drawingsCopied, type ElementClip, holdElements } from "./clipboard.js";
import type { ElementRef } from "./selection.js";
import { lastOf } from "./useCopyPaste.js";

const clip = (tag: string): ElementClip => ({ items: [{ jsx: `<${tag} />`, names: [], tag, file: "src/A.tsx", uses: {}, css: [] }] });
afterEach(() => vi.useRealTimers());

describe("what ⌘V pastes", () => {
  it("is what was copied last: elements, drawings, or elements from another tab", () => {
    vi.useFakeTimers({ now: 1000 });
    expect(copiedElements()).toBeNull();
    holdElements(clip("Badge"));
    expect(copiedElements()?.items[0]?.tag).toBe("Badge");
    vi.setSystemTime(2000);
    drawingsCopied();
    expect(copiedElements()).toBeNull();
    localStorage.setItem("inspa:copied", JSON.stringify({ at: 3000, clip: clip("Card") }));
    expect(copiedElements()?.items[0]?.tag).toBe("Card");
    localStorage.setItem("inspa:copied", "not JSON");
    expect(copiedElements()?.items[0]?.tag).toBe("Card");
  });
});

it("a paste beside several goes after the last of them in the code", () => {
  const el = (src: string, usage?: string) => ({ src, ...(usage ? { usage } : {}) }) as ElementRef;
  const pill = "src/Pill.tsx:3:10";
  expect(lastOf([el(pill, "src/A.tsx:12:7"), el(pill, "src/A.tsx:9:7"), el("src/A.tsx:12:3")]).usage).toBe("src/A.tsx:12:7");
});
