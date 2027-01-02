import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { discoverTokens } from "./context.js";
import {
  addTokenToCss,
  checkNewToken,
  newTokenStepPrompt,
  parseNewToken,
  tokenNameProblem,
  tokensWriteFile,
  TokenWriteError,
  writeToken,
} from "./tokens-write.js";

const CSS = `/* Tokens */
:root {
  /* Colors */
  --color-accent: #2b59ff;
  --color-ink: #0e0f12; /* body text */

  /* Spacing */
  --space-1: 4px;
  --space-2: 8px;

  /* Typography */
  --font-sans: "Geist", ui-sans-serif, system-ui;
  --font-size-sm: 13px;
}

:root[data-theme="dark"] {
  --color-accent: #5b7cff;
}
`;

const dirs: string[] = [];
function project(files: Record<string, string>): string {
  const root = mkdtempSync(path.join(tmpdir(), "inspa-tokens-write-"));
  dirs.push(root);
  for (const [rel, text] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
    writeFileSync(path.join(root, rel), text);
  }
  return root;
}
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

describe("addTokenToCss: placement by kind", () => {
  it("puts a colour after the last colour token (keeping its trailing comment)", () => {
    const out = addTokenToCss(CSS, { name: "--color-brand-2", value: "#ff3366", kind: "color" });
    expect(out).toContain("  --color-ink: #0e0f12; /* body text */\n  --color-brand-2: #ff3366;\n\n  /* Spacing */");
    // Only the first :root block changes.
    expect(out.match(/--color-brand-2/g)).toHaveLength(1);
  });

  it("puts a spacing step after the last spacing token", () => {
    const out = addTokenToCss(CSS, { name: "--space-2-5", value: "10px", kind: "spacing" });
    expect(out).toContain("  --space-2: 8px;\n  --space-2-5: 10px;\n\n  /* Typography */");
  });

  it("matches the longest prefix (--font-size- before --font-)", () => {
    const out = addTokenToCss(CSS, { name: "--font-size-xxl", value: "40px", kind: "font-size" });
    expect(out).toContain("  --font-size-sm: 13px;\n  --font-size-xxl: 40px;\n}");
  });

  it("falls back to the kind's usual prefixes when the name's prefix is new", () => {
    const out = addTokenToCss(CSS, { name: "--brand-pink", value: "#f0f", kind: "color" });
    expect(out).toContain("  --color-ink: #0e0f12; /* body text */\n  --brand-pink: #f0f;\n");
  });

  it("goes at the end of :root when nothing of its kind exists", () => {
    const out = addTokenToCss(CSS, { name: "--radius-md", value: "8px", kind: "radius" });
    expect(out).toContain("  --font-size-sm: 13px;\n  --radius-md: 8px;\n}\n\n:root[data-theme");
  });

  it("adds a :root block when the file has none", () => {
    expect(addTokenToCss("body { margin: 0; }\n", { name: "--space-9", value: "72px" })).toBe("body { margin: 0; }\n\n:root {\n  --space-9: 72px;\n}\n");
  });

  it("is not fooled by semicolons inside strings or parentheses", () => {
    const css = `:root {\n  --font-x: "a;b", serif;\n  --color-a: rgb(1 2 3);\n}\n`;
    const out = addTokenToCss(css, { name: "--font-y", value: "serif" });
    expect(out).toBe(`:root {\n  --font-x: "a;b", serif;\n  --font-y: serif;\n  --color-a: rgb(1 2 3);\n}\n`);
  });
});

describe("addTokenToCss: the block that sets the value in every mode", () => {
  const token = { name: "--color-sale", value: "#ff3366", kind: "color" };
  const DARK = "@media (prefers-color-scheme: dark) {\n  :root {\n    --color-bg: #000;\n  }\n}\n";
  const ADDED = "  --color-sale: #ff3366;\n";

  // `|` marks where the new declaration goes.
  const cases: Array<[string, string]> = [
    ["@theme, with a :root only for dark before it", `@import "tailwindcss";\n\n${DARK}\n@theme {\n  --color-bg: #fff;\n|}\n`],
    ["@theme, with a :root only for dark after it", `@import "tailwindcss";\n\n@theme {\n  --color-bg: #fff;\n|}\n\n${DARK}`],
    ["the base :root, with the dark one before it", `${DARK}\n:root {\n  --color-bg: #fff;\n|}\n`],
    ["the base :root inside @layer", `${DARK}\n@layer base {\n:root {\n  --color-bg: #fff;\n|}\n}\n`],
    ["a :root that shares its block with the light theme", `${DARK}\n:root,\n[data-theme="light"] {\n  --color-bg: #fff;\n|}\n`],
    ["a new :root, when the only one is for dark", `${DARK}\n:root {\n|}\n`],
    ["not a :root for some screens", `@media (min-width: 600px) {\n  :root {\n    --color-bg: #eee;\n  }\n}\n\n:root {\n  --color-bg: #fff;\n|}\n`],
    ["not a :root for some browsers", `@supports (color: oklch(0 0 0)) {\n  :root {\n    --color-bg: #eee;\n  }\n}\n\n:root {\n  --color-bg: #fff;\n|}\n`],
    ["not a :root with the dark class", `.dark:root {\n  --color-bg: #000;\n}\n\n:root {\n  --color-bg: #fff;\n|}\n`],
    ["not a :root in a comment", `/* :root { --color-bg: red; } */\n:root {\n  --color-bg: #fff;\n|}\n`],
    ["a :root after a comment with quotes and braces", `/* <html data-theme="dark"> { it's } */\n:root {\n  --color-bg: #fff;\n|}\n`],
    ["not a dark block nested in the base one", `:root {\n  --color-bg: #fff;\n|  @variant dark {\n    --color-bg: #000;\n  }\n}\n`],
    ["not next to a declaration in a comment", `:root {\n  --color-bg: #fff;\n|  /*\n  --color-old: #000;\n  */\n}\n`],
  ];
  it.each(cases)("%s", (_, marked) => {
    const before = marked.includes(":root {\n|}") ? DARK : marked.replace("|", "");
    expect(addTokenToCss(before, token)).toBe(marked.replace("|", ADDED));
  });

  it.each([
    ["the same kind", ":root {\n  --color-a: #fff\n}\n", ":root {\n  --color-a: #fff;\n  --color-sale: #ff3366;\n}\n"],
    ["another kind", ":root {\n  --space-1: 4px\n}\n", ":root {\n  --space-1: 4px;\n  --color-sale: #ff3366;\n}\n"],
    ["a property that is no token", ":root {\n  color-scheme: light\n}\n", ":root {\n  color-scheme: light;\n  --color-sale: #ff3366;\n}\n"],
    ["a string", ':root {\n  --font-a: "A;"\n}\n', ':root {\n  --font-a: "A;";\n  --color-sale: #ff3366;\n}\n'],
    ["a comment after it", ":root {\n  --color-a: #fff /* a; */\n}\n", ":root {\n  --color-a: #fff; /* a; */\n  --color-sale: #ff3366;\n}\n"],
    ["one line", ":root { --color-a: #fff }\n", ":root { --color-a: #fff;\n  --color-sale: #ff3366;\n}\n"],
    [
      "the new token goes above it, so it stays as it was",
      ":root {\n  --color-a: #fff;\n  --space-1: 4px\n}\n",
      ":root {\n  --color-a: #fff;\n  --color-sale: #ff3366;\n  --space-1: 4px\n}\n",
    ],
  ])("ends a last declaration that has no ; first: %s", (_, before, after) => {
    expect(addTokenToCss(before, token)).toBe(after);
  });

  it("refuses a file whose :root never ends", () => {
    expect(() => addTokenToCss(":root {\n  --color-bg: #fff;\n", token)).toThrow(/end of a block/);
  });
});

describe("duplicates and validation", () => {
  it("refuses a name the file already declares", () => {
    expect(() => addTokenToCss(CSS, { name: "--color-accent", value: "#000" })).toThrowError(/already has --color-accent/);
    try {
      addTokenToCss(CSS, { name: "--space-1", value: "1px" });
    } catch (e) {
      expect((e as TokenWriteError).reason).toBe("exists");
    }
  });

  it("does not treat a longer name as a duplicate", () => {
    expect(addTokenToCss(CSS, { name: "--color-accent-2", value: "#000" })).toContain("--color-accent-2: #000;");
  });

  it("validates names and values", () => {
    expect(tokenNameProblem("color-x")).toMatch(/starts with --/);
    expect(tokenNameProblem("--color x")).toMatch(/letters, digits/);
    expect(tokenNameProblem("--color-brand-2")).toBeNull();
    expect(parseNewToken({ name: " --space-9 ", value: " 72px ", kind: "spacing" })).toEqual({ name: "--space-9", value: "72px", kind: "spacing" });
    expect(() => parseNewToken({ name: "--x", value: "red; } body { color: blue" })).toThrow(TokenWriteError);
    expect(() => parseNewToken({ name: "--x", value: "" })).toThrow(/needs a value/);
    expect(() => parseNewToken({ name: "--x", value: "var(--x)" })).toThrow(/itself/);
  });
});

describe("writeToken / checkNewToken on a project", () => {
  it("writes the token into the discovered tokens.css, where discovery then finds it", async () => {
    const root = project({ "src/tokens.css": CSS, "src/App.css": ".a { color: red; }" });
    expect(tokensWriteFile(root)).toBe("src/tokens.css");
    expect(checkNewToken(root, { name: "--color-brand-2", value: "#ff3366" })).toEqual({ tokensFile: "src/tokens.css" });
    const r = await writeToken(root, { name: "--color-brand-2", value: "#ff3366", kind: "color" });
    expect(r).toEqual({ name: "--color-brand-2", value: "#ff3366", kind: "color", tokensFile: "src/tokens.css" });
    expect(readFileSync(path.join(root, "src/tokens.css"), "utf8")).toContain("--color-brand-2: #ff3366;");
    expect(discoverTokens(root).tokens).toContainEqual({ name: "--color-brand-2", value: "#ff3366", file: "src/tokens.css" });
  });

  it("gives the token of a Tailwind v4 app a value in light mode too, when its dark :root comes first", async () => {
    const dark = "@media (prefers-color-scheme: dark) {\n  :root {\n    --color-bg: #000;\n  }\n}\n";
    const root = project({ "src/index.css": `@import "tailwindcss";\n\n${dark}\n@theme {\n  --color-bg: #fff;\n}\n` });
    await writeToken(root, { name: "--color-sale", value: "#ff3366", kind: "color" });
    expect(discoverTokens(root).tokens).toContainEqual({ name: "--color-sale", value: "#ff3366", file: "src/index.css" });
  });

  it("uses the tokens file named in inspa.config.json", async () => {
    const root = project({ "styles/brand.css": ":root {\n  --color-a: #000;\n}\n", "inspa.config.json": '{ "tokens": ["styles/brand.css"] }' });
    const r = await writeToken(root, { name: "--color-b", value: "#fff" });
    expect(r.tokensFile).toBe("styles/brand.css");
    expect(readFileSync(path.join(root, "styles/brand.css"), "utf8")).toBe(":root {\n  --color-a: #000;\n  --color-b: #fff;\n}\n");
  });

  it("refuses a duplicate from another tokens file (e.g. tokens.json) and writes nothing", async () => {
    const root = project({ "src/tokens.css": CSS, "src/tokens.json": '{ "--color-brand": "#123456" }' });
    await expect(writeToken(root, { name: "--color-brand", value: "#000" })).rejects.toMatchObject({ reason: "exists" });
    expect(() => checkNewToken(root, { name: "--color-brand", value: "#000" })).toThrow(/already has --color-brand/);
    expect(readFileSync(path.join(root, "src/tokens.css"), "utf8")).toBe(CSS);
  });

  it("says clearly when there is no tokens file, and writes nothing", async () => {
    const root = project({ "src/App.css": ".a { color: red; }" });
    expect(() => checkNewToken(root)).toThrow(/needs a CSS tokens file/);
    await expect(writeToken(root, { name: "--color-x", value: "#000" })).rejects.toMatchObject({ reason: "no-tokens-file" });
    expect(readFileSync(path.join(root, "src/App.css"), "utf8")).toBe(".a { color: red; }");
  });
});

describe("newTokenStepPrompt (#494)", () => {
  it("labels the Tokens tab's New token step as a design-system change", () => {
    expect(newTokenStepPrompt({ name: "--color-brand-2", value: "#7c3aed" })).toBe("Design system: new token --color-brand-2: #7c3aed");
  });

  it("a radius token from the Tokens tab goes after the last radius token", () => {
    const css = ":root {\n  --radius-sm: 4px;\n  --radius-md: 8px;\n  --space-1: 4px;\n}\n";
    expect(addTokenToCss(css, { name: "--radius-lg", value: "12px", kind: "radius" })).toBe(
      ":root {\n  --radius-sm: 4px;\n  --radius-md: 8px;\n  --radius-lg: 12px;\n  --space-1: 4px;\n}\n",
    );
  });
});
