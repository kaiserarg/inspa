// The docs' search (site/src/search.js). It runs as a unit test in scripts/, so it needs no built website.
import { describe, expect, it } from "vitest";
import { score, terms } from "../site/src/search.js";

describe("what is typed into the docs' search", () => {
  it.each([
    ["undo", ["undo"]],
    ["How do I undo?", ["undo"]],
    ["dark mode", ["dark"]],
    ["pricing", ["cost"]],
    ["uninstall", ["remove"]],
    ["add a component", ["add", "component"]],
    ["where is my history", ["history"]],
    ["next.js", ["next.js"]],
    ["sign in", ["sign", "in"]],
    ["  ", []],
  ])("%j", (typed, words) => {
    expect(terms(typed)).toEqual(words);
  });
});

describe("how well a part answers", () => {
  const part = (p, h, x) => ({ p, h, x });
  it.each([
    ["a heading over a mention", "undo", part("Designs", "Undo", ""), part("Chat", "Afterwards", "Undo takes it back")],
    ["more mentions over fewer", "password", part("Share", "Make a link", "With a password. Add the password"), part("Chat", "Context", "a password")],
  ])("%s", (_, typed, better, worse) => {
    expect(score(better, terms(typed))).toBeGreaterThan(score(worse, terms(typed)));
  });

  it("finds nothing when one word is nowhere", () => {
    expect(score(part("Share", "", "a link"), ["link", "vue"])).toBe(0);
  });
});
