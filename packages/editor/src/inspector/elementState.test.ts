import { describe, expect, it } from "vitest";
import { hasNoBorder, insideLine, stateGroup, takeBack } from "./elementState.js";

const border = (width: string, style: string) =>
  Object.fromEntries(
    ["top", "right", "bottom", "left"].flatMap((s) => [
      [`border-${s}-width`, width],
      [`border-${s}-style`, style],
    ]),
  );

describe("what a state can be given by hand", () => {
  it.each([
    ["border-top-left-radius", "border-radius"],
    ["border-color", "border"],
    ["background-color", "background-color"],
    ["background-image", undefined],
    ["width", undefined],
  ])("%s", (prop, group) => {
    expect(stateGroup(prop)).toBe(group);
  });

  it("takes back every name the code may use", () => {
    expect(takeBack("border-color").map((d) => d.prop)).toEqual(["border", "border-width", "border-style", "border-color"]);
    expect(takeBack("width")).toEqual([]);
  });

  it.each([
    ["no width", border("0px", "solid"), true],
    ["no style", border("3px", "none"), true],
    ["a border", border("1px", "solid"), false],
  ])("a border added to an element with %s moves things: %#", (_, rest, moves) => {
    expect(hasNoBorder(rest)).toBe(moves);
  });

  it("draws an inside line in front of the shadow there is", () => {
    expect(insideLine("red", "none")).toBe("inset 0 0 0 1px red");
    expect(insideLine("red", "0 1px 2px black")).toBe("inset 0 0 0 1px red, 0 1px 2px black");
  });
});
