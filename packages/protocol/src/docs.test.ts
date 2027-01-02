import { describe, expect, it } from "vitest";
import { docsUrl } from "./docs.js";

describe("docsUrl", () => {
  it.each([
    [docsUrl(), "https://inspa.app/docs/index.html"],
    [docsUrl("cli"), "https://inspa.app/docs/cli.html"],
    [docsUrl("designs", "undo"), "https://inspa.app/docs/designs.html#undo"],
  ])("gives %s", (got, address) => {
    expect(got).toBe(address);
  });
});
