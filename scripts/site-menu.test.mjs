import { describe, expect, it } from "vitest";
import { menuOf, UNLISTED } from "../site/menu.mjs";

const SECTIONS = ["Start here", "Design"];
const page = (file, section, order) => ({ file, section, order });

describe("the docs menu", () => {
  it("is in the order of the sections, then each page's place, then its file name", () => {
    const pages = [page("draw", "Design", "20"), page("chat", "Design", "20"), page("canvas", "Design", "100"), page("index", "Start here", "10")];
    expect(menuOf(SECTIONS, [...pages, page("gone", UNLISTED)])).toEqual([
      { title: "Start here", pages: ["index"] },
      { title: "Design", pages: ["chat", "draw", "canvas"] },
    ]);
  });

  it("leaves out a section that has no page yet", () => {
    expect(menuOf(SECTIONS, [page("index", "Start here", "10")])).toEqual([{ title: "Start here", pages: ["index"] }]);
  });

  it.each([
    ["no section", page("a", undefined, "10"), /docs\/a\.md has no "section:"/],
    ["an unknown section", page("a", "Desing", "10"), /names the section "Desing"/],
    ["no place", page("a", "Design", undefined), /needs a number as "order:"/],
    ["a place that is no number", page("a", "Design", "first"), /needs a number as "order:"/],
  ])("refuses a page with %s", (_, wrong, message) => {
    expect(() => menuOf(SECTIONS, [wrong])).toThrow(message);
  });
});
