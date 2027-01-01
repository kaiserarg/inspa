// A unit test in scripts/, so CI runs it whatever changed: the docs or only the app's words (e2e/affected.mjs).
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { appSource, boldNames, holds, missingNames, searchable } from "./docs-names.mjs";

const ROOT = fileURLToPath(new URL("..", import.meta.url));

describe("the bold names of a docs page", () => {
  it.each([
    ["a name", "Press **Share**.", ["Share"]],
    ["several, one broken over two lines", "**Export**, then **Pull\nrequest**.", ["Export", "Pull request"]],
    ["__bold that is no name__", "__One thing:__ press **Keep**.", ["Keep"]],
    ["code is not prose", "`src/**/*.ts` and **Edit**\n\n```sh\nls **/*\n```", ["Edit"]],
    ["a stray ** stays in its paragraph", "2 ** 3\n\nPress **Share**.", ["Share"]],
  ])("%s", (_, markdown, names) => {
    expect(boldNames(markdown)).toEqual(names);
  });
});

describe("looking a name up in the app's source", () => {
  it.each([
    ["a button's words", "<button>Put in app</button>", "Put in app", true],
    ["words broken over lines", "<p>Add before\n    and after</p>", "before and after", true],
    ["part of a longer word", "const Editor = 1;", "Edit", false],
    ["a later whole word", 'Editor; label: "Edit"', "Edit", true],
    ["a name that ends in punctuation", 'title: "Share link…"', "Share link…", true],
    ["only in a comment", "// Press Publish\n/**\n * Publish\n */\n  {/* Publish */}", "Publish", false],
  ])("%s", (_, source, name, found) => {
    expect(holds(searchable(source), name)).toBe(found);
  });
});

describe("the docs use the names on the screen", () => {
  it("says which page names what the app no longer says", () => {
    expect(missingNames(ROOT, "Share")).toContainEqual({ page: "site/docs/export.md", name: "Export" });
  });

  it("has no bold name that is missing from the app's source", () => {
    const source = appSource(ROOT);
    const missing = missingNames(ROOT, source).map(({ page, name }) => `${page}: **${name}**`);
    expect(
      missing,
      "Not in packages/*/src or apps/desktop. Use the words on the screen, or, for bold that is no fixed name there, write __like this__.",
    ).toEqual([]);
  });
});
