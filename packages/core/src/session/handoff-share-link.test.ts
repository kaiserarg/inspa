import { describe, expect, it } from "vitest";
import { sessionPrBody, shareLinkLine, type SessionPrBodyInput } from "./handoff.js";

const link = { url: "https://example.invalid/p/abc", version: 3, note: null, password: false };
const base: SessionPrBodyInput = {
  name: "Blue",
  steps: [{ n: 1, kind: "prompt", text: "louder pill", files: ["src/B.tsx"] }],
  excluded: [],
  shots: [],
  screenshots: [],
  designCheck: { error: "not run" },
  branch: "inspa/blue",
};

describe("the share link in a pull request's text", () => {
  it("is one line above the pictures, with the version and its note", () => {
    const body = sessionPrBody({ ...base, shareLink: { ...link, note: "Calmer header" } });
    const line = "**Try it:** <https://example.invalid/p/abc> (version 3: Calmer header)";
    expect(body).toContain(line);
    expect(body.indexOf(line)).toBeLessThan(body.indexOf("## Before / after"));
    expect(sessionPrBody(base)).not.toContain("Try it");
  });

  it("says a password is asked for, and keeps a note from breaking the text or naming people", () => {
    const line = shareLinkLine({ ...link, password: true, note: "one\ntwo @acme <img src=x>" });
    expect(line).toContain("it asks for a password");
    expect(line).not.toContain("\n");
    expect(line).not.toContain("<img");
    expect(line).not.toMatch(/(^|\s)@acme/);
    expect(shareLinkLine({ ...link, url: "https://example.invalid/p/a> b" })).toContain("<https://example.invalid/p/a%3E%20b>");
  });
});
