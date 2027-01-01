// The two first-run hints: one at a time, gone for good, and not for whoever had the greeting they replace.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { currentHint, HINTS_KEY, hintDone, readDone, showHintsAgain } from "./hints.js";

const kept = (values: Record<string, string>) => ({ getItem: (k: string) => values[k] ?? null });
const both = { edit: true, chat: true };

beforeEach(() => showHintsAgain());

describe("first-run hints", () => {
  it("shows one at a time: by hand first, then the message box", () => {
    expect(currentHint([], both)).toBe("edit");
    expect(currentHint(["edit"], both)).toBe("chat");
    expect(currentHint(["chat"], both)).toBe("edit");
    expect(currentHint(["edit", "chat"], both)).toBeNull();
  });

  it("skips what this person can't do", () => {
    expect(currentHint([], { edit: false, chat: true })).toBe("chat");
    expect(currentHint([], { edit: false, chat: false })).toBeNull();
  });

  it("remembers what is gone, until asked for again", () => {
    const store = new Map<string, string>();
    vi.stubGlobal("localStorage", { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v) });
    hintDone("edit");
    hintDone("edit");
    expect(store.get(HINTS_KEY)).toBe("edit");
    expect(readDone()).toEqual(["edit"]);
    showHintsAgain();
    expect(readDone()).toEqual([]);
    vi.unstubAllGlobals();
  });

  it("is for new people: the old greeting counts, asking again overrides it", () => {
    expect(readDone(kept({}))).toEqual([]);
    expect(readDone(kept({ "inspa.editor.welcomed": "1" }))).toEqual(["edit", "chat"]);
    expect(readDone(kept({ "inspa.editor.welcomed": "1", [HINTS_KEY]: "" }))).toEqual([]);
  });

  it("stays away where nothing can be remembered", () => {
    expect(
      readDone({
        getItem: () => {
          throw new Error("off");
        },
      }),
    ).toEqual(["edit", "chat"]);
  });
});
