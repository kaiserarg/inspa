import { describe, expect, it } from "vitest";
import { findRows, type PlusRow } from "./PlusMenu.js";

const row = (label: string, note?: string): PlusRow => ({ id: label, label, run: () => {}, ...(note ? { note } : {}) });

describe("searching the +", () => {
  const rows = [row("Our voice", "How we write buttons"), row("Buttons", "component"), row("Kickoff call")];

  it("finds by name or by what it is, names that start with it first", () => {
    expect(findRows(rows, "button").map((r) => r.label)).toEqual(["Buttons", "Our voice"]);
    expect(findRows(rows, "write our").map((r) => r.label)).toEqual(["Our voice"]);
    expect(findRows(rows, "nothing")).toEqual([]);
  });

  it("shows everything until something is typed", () => expect(findRows(rows, " ")).toHaveLength(3));
});
