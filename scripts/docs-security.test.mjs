// SECURITY.md, the README and the docs against the source, for what has been untrue there before. In scripts/, so CI
// runs it whatever changed: a file that moves breaks SECURITY.md as much as an edit to it does.
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const ROOT = new URL("..", import.meta.url);
const read = (file) => readFileSync(new URL(file, ROOT), "utf8");
const security = read("SECURITY.md");

/** The repository's files a text names: `packages/…` and the like in code, and links that aren't to the web. */
const pathsIn = (text) => [
  ...new Set([
    ...[...text.matchAll(/`((?:packages|apps|scripts|site|e2e|docs)\/[^`\s]+)`/g)].map((m) => m[1]),
    ...[...text.matchAll(/\]\((?!https?:|#|mailto:)([^)#\s]+)/g)].map((m) => m[1]),
  ]),
];

describe("SECURITY.md", () => {
  it("names only files that exist", () => {
    const paths = pathsIn(security);
    expect(paths).toContain("packages/cli/src/server.ts");
    expect(paths).toContain("site/docs/mcp-servers.md");
    expect(paths.filter((p) => !existsSync(fileURLToPath(new URL(p, ROOT))))).toEqual([]);
  });

  it("says that a pasted AI key is kept, in which file, and who gets it", () => {
    const file = /MODEL_KEYS_FILE = "([^"]+)"/.exec(read("packages/core/src/model-keys.ts"))?.[1];
    expect(file).toBeTruthy();
    expect(security).not.toMatch(/holds no API key/i);
    const line = security.split("\n").find((l) => l.startsWith("- **Keys of AI services:**"));
    expect(line).toContain(`\`${file}\``);
    expect(line).toContain("to the service it is for");
    const row = security.split("\n").find((l) => l.startsWith("| The agent's own traffic"));
    expect(row).toContain("the key pasted there, which Inspa keeps on this computer and sends to that service");
  });
});

it("the README says where a pasted AI key is kept and who gets it", () => {
  expect(read("README.md")).toMatch(/A key you paste is kept on your computer.*sent only to the service it is for/);
});

it("the docs don't list the Changes apply at menu as opening below the window", () => {
  const [, missing] = read("site/docs/sizes-and-themes.md").split("## What doesn't work yet");
  expect(missing).toBeTruthy();
  expect(missing).not.toContain("Changes apply at menu");
});
