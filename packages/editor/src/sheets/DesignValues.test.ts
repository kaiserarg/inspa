import { describe, expect, it } from "vitest";
import { elementAt, valuesLine } from "./DesignValues.js";

const value = { kind: "color" };
const element = { kind: "rebuilt-component" };

describe("the line about values off the design system", () => {
  it.each([
    [[value], "1 value isn't from your design system"],
    [[value, value, value], "3 values aren't from your design system"],
    [[element], "1 element isn't from your design system"],
    [[value, element], "1 value and 1 element aren't from your design system"],
    [[], "You kept every value as it is"],
  ])("%j", (left, line) => {
    expect(valuesLine(left)).toBe(line);
  });
});

describe("elementAt", () => {
  const srcs = { a: ["src/Page.tsx:4:3", "src/Page.tsx:9:5", "src/Other.tsx:12:1"], b: ["app/src/Page.tsx:11:7"] };

  it("takes the element written nearest above the line, in that file only", () => {
    expect(elementAt(srcs, "src/Page.tsx", 10)).toEqual({ frameId: "a", src: "src/Page.tsx:9:5" });
    expect(elementAt(srcs, "src/Page.tsx", 14)).toEqual({ frameId: "b", src: "app/src/Page.tsx:11:7" });
  });

  it("finds nothing above the first element, or in a file no page drew", () => {
    expect(elementAt(srcs, "src/Page.tsx", 2)).toBeNull();
    expect(elementAt(srcs, "src/Card.tsx", 50)).toBeNull();
  });
});
