import { describe, expect, it } from "vitest";
import { PACKAGES_PUBLISHED, PLUGIN_NOT_PUBLISHED, runInspaCommand } from "./published.js";

describe("while the packages aren't on npm", () => {
  it("names the CLI of a copy built from source, never the registry", () => {
    expect(PACKAGES_PUBLISHED).toBe(false);
    expect(runInspaCommand("--url http://a.test")).toBe("node <inspa folder>/packages/cli/bin/inspa.js --url http://a.test");
    expect(PLUGIN_NOT_PUBLISHED).not.toMatch(/npx|npm i/);
  });

  it("is npx again once they are", () => {
    expect(runInspaCommand("--url http://a.test", true)).toBe("npx inspa --url http://a.test");
  });
});
