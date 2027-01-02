/**
 * No agent may read the files Inspa keeps keys in (core agent/index.ts). This reads the source for every file kept in the
 * person's settings folder, so that a new one has to be told apart here: a file with a key, or one without.
 */
import { readdirSync, readFileSync } from "node:fs";
import { basename, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { getAgent } from "@inspa/core";

const PACKAGES = fileURLToPath(new URL("../../", import.meta.url));

/** Files with a sign-in, a token or a key. What is added here belongs in core's `signInFiles` too. */
const KEYS = ["credentials.json", "figma.json", "github.json", "mcp-servers.json", "model-keys.json", "registry-keys.json"];

/** Files named in the same modules that hold none. */
const NO_KEYS = [
  "agent-models.json",
  "design.json", // what was read from Figma
  "git-askpass.sh", // gets the token from its environment
  "launcher.json", // an address, no token
  "package.json",
  "project.json",
  "recents.json",
  "settings.json", // the name of a key's variable, never the key
  "share-designs.json",
  "share-pages.json",
  "share-places.json",
  "trusted-repos.json",
  "workspace-apps.json",
];

/** The file names in every module that asks for the settings folder. */
function namedFiles(): string[] {
  const out = new Set<string>();
  for (const pkg of ["agents", "cli", "core"]) {
    const src = join(PACKAGES, pkg, "src");
    for (const file of readdirSync(src, { recursive: true, encoding: "utf8" })) {
      if (!file.endsWith(".ts") || file.endsWith(".test.ts")) continue;
      const text = readFileSync(join(src, file), "utf8");
      if (!/\b(?:c|userC)onfigDir\(/.test(text)) continue;
      for (const m of text.matchAll(/"([A-Za-z][\w-]*\.(?:json|sh|txt|key|pem|token))"/g)) out.add(m[1]!);
    }
  }
  return [...out].sort();
}

describe("the files Inspa keeps keys in", () => {
  it("are all kept from Codex", () => {
    const { privateFiles } = (getAgent("openai") as unknown as { options: { privateFiles: () => string[] } }).options;
    expect(
      privateFiles()
        .map((f) => basename(f))
        .sort(),
    ).toEqual(KEYS);
  });

  it("are told apart from every other file in the settings folder", () => {
    expect(namedFiles()).toEqual([...KEYS, ...NO_KEYS].sort());
  });
});
