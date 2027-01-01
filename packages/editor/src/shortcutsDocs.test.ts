/** The docs' Shortcuts page and keys.ts name the same keys. A new key goes in both. */
import { describe, expect, it } from "vitest";
import { SHORTCUTS, SHORTCUT_GROUPS } from "./keys.js";

// The editor compiles against the DOM only (tsconfig types: []), so node:fs is loaded by name and typed by hand here.
const fsModule = "node:fs";
const { readFileSync } = (await import(/* @vite-ignore */ fsModule)) as { readFileSync(file: URL, encoding: "utf8"): string };
const page = readFileSync(new URL("../../../site/docs/shortcuts.md", import.meta.url), "utf8");

/** ⇧⌘G and ⌘⇧G are one key. */
const one = (key: string) => {
  const mods = /^[⌃⌥⇧⌘]*(?=.)/u.exec(key)![0];
  return [...mods].sort().join("") + key.slice(mods.length);
};

const inApp = new Set(
  [...SHORTCUT_GROUPS.flatMap((g) => g.rows.flatMap((r) => r.keys)), ...SHORTCUTS.flatMap((s) => s.keys.split(" / "))]
    // "to" is the word between the ends of a range, as in 1 to 0.
    .filter((k) => k !== "to")
    .map(one),
);
// A key may end in "]", as ⌘] does.
const onPage = new Set([...page.matchAll(/\[\[(.+?)\]\](?!\])/gu)].map((m) => one(m[1]!)));

/** Keys only the page names, each with why. */
const PAGE_ONLY: Readonly<Record<string, string>> = {
  Ctrl: "the name of ⌘ on Windows and Linux",
  Alt: "the name of ⌥ on Windows and Linux",
};

describe("the Shortcuts page of the docs", () => {
  it("names every key the app lists", () => {
    expect([...inApp].filter((k) => !onPage.has(k))).toEqual([]);
  });

  it("names no key the app doesn't list, beyond those with a reason", () => {
    expect([...onPage].filter((k) => !inApp.has(k) && !(k in PAGE_ONLY))).toEqual([]);
  });

  it("keeps no reason for a key it no longer needs one for", () => {
    expect(Object.keys(PAGE_ONLY).filter((k) => inApp.has(k) || !onPage.has(k))).toEqual([]);
  });
});
