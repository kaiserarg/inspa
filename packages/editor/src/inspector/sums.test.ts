// Sums in the Design panel's number fields: what is worked out, from where, and what can't be read.
import { describe, expect, it } from "vitest";
import { parseTyped, type FieldValue, type Token } from "./fieldModel.js";
import { parseMs } from "./motionModel.js";
import { typedNumber } from "./propsModel.js";
import { readSum, WRONG } from "./sums.js";

const TOKENS: Token[] = [
  { name: "--space-2", value: "0.5rem", px: 8 },
  { name: "--space-4", value: "1rem" },
];
const there: FieldValue = { raw: "24px" };
const typed = (text: string, from: FieldValue = there, unit?: string) => {
  const v = parseTyped(text, TOKENS, from, unit);
  return v && typeof v === "object" && "raw" in v ? v.raw : v;
};

describe("sums in number fields", () => {
  it.each([
    ["24+8", "32px"],
    ["24 - 8", "16px"],
    ["24 -8", "16px"],
    ["50%/2", "25%"],
    ["1.5rem*2", "3rem"],
    ["2*(3+4)", "14px"],
    ["2+3*4", "14px"],
    ["-(2+3)", "-5px"],
    ["-8+2", "-6px"],
    ["1.5rem+1", "2.5rem"],
    ["100vh - 20vh", "80vh"],
    ["10/3", "3.3333px"],
    ["0.1+0.2", "0.3px"],
    // From the value there.
    ["+8", "32px"],
    ["*2", "48px"],
    ["/2", "12px"],
    ["+8*2", "40px"],
    ["+-8", "16px"],
    // Not subtractions.
    ["-8", "-8px"],
    ["8", "8px"],
    // Left as CSS.
    ["calc(100% - 8px)", "calc(100% - 8px)"],
    ["8px 4px", "8px 4px"],
    ["0 -4px 8px", "0 -4px 8px"],
    ["50px / 20px", "50px / 20px"],
    ["#ff0000", "#ff0000"],
    ["auto", "auto"],
  ])("%s is %s", (text, want) => expect(typed(text)).toBe(want));

  it.each(["24+", "24++", "(24", "24)", "*", "+abc", "1rem+8px", "10%+2px", "2px*3px", "8/0", "8/2px", "*2px"])("%s can't be read", (text) =>
    expect(typed(text)).toBe(WRONG),
  );

  it("starts from a token's size, a variable's value or the raw value, and needs a number there", () => {
    expect(typed("+2", { token: TOKENS[0]! })).toBe("10px");
    expect(typed("*2", { token: TOKENS[1]! })).toBe("32px");
    expect(typed("*2", { raw: "0.5em" })).toBe("1em");
    expect(typed("+2", { variable: "gap", computed: "4px" })).toBe("6px");
    expect(typed("+8", { raw: "auto" })).toBe(WRONG);
    expect(typed("+8", { raw: "8px 4px" })).toBe(WRONG);
    expect(parseTyped("+8", TOKENS)).toBe(WRONG);
  });

  it("keeps a token name with a dash a token", () => {
    expect(parseTyped("space-2", TOKENS, there)).toEqual({ token: TOKENS[0] });
    expect(parseTyped("--space-4", TOKENS, there)).toEqual({ token: TOKENS[1] });
    expect(readSum("space-2")).toBeNull();
  });

  it("takes only numbers where only a number goes, in that field's unit", () => {
    const full: FieldValue = { raw: "100px" };
    expect(typed("50%/2", full, "%")).toBe("25px");
    expect(typed("-20", full, "%")).toBe("-20px");
    expect(typed("+45deg", { raw: "45px" }, "°")).toBe("90px");
    expect(typed("abc", full, "%")).toBe(WRONG);
    expect(typed("2rem*2", full, "")).toBe(WRONG);
  });

  it("works in times and number props too", () => {
    expect(parseMs("200+50")).toBe(250);
    expect(parseMs("*2", 150)).toBe(300);
    expect(parseMs("1s+200ms")).toBe(1200);
    expect(parseMs("100-200")).toBeNull();
    expect(parseMs("2px+1")).toBeNull();
    expect(typedNumber("+8", "4")).toBe("12");
    expect(typedNumber("3*4", "")).toBe("12");
    expect(typedNumber("-8", "4")).toBe("-8");
    expect(typedNumber("", "4")).toBe("");
    expect(typedNumber("12px+1", "4")).toBeNull();
    expect(typedNumber("twelve", "4")).toBeNull();
  });
});
