import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { auditSystem, importSpecs, maskVars, rawInLine, resolveImport, tokenUsesInLine } from "./system-audit.js";
import { applySystemFix, parseSystemFix, planSystemFix, snapLine, SystemFixError } from "./edit/system-fix.js";

let dir = "";
afterEach(() => {
  if (dir) rmSync(dir, { recursive: true, force: true });
  dir = "";
});
function project(files: Record<string, string>): string {
  dir = mkdtempSync(path.join(tmpdir(), "inspa-system-audit-"));
  for (const [f, text] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(dir, f)), { recursive: true });
    writeFileSync(path.join(dir, f), text);
  }
  return dir;
}
const read = (f: string) => readFileSync(path.join(dir, f), "utf8");

const TOKENS = `:root {
  --color-ink: #111827;
  --color-ink-2: #1e293b;
  --color-text: var(--color-ink);
  --space-2: 8px;
  --space-3: 12px;
  --unused: 3px;
}
[data-theme="dark"] {
  --color-ink-2: #f8fafc;
}
`;

describe("raw values", () => {
  it("reads colours and lengths from CSS declarations, not from var() or custom properties", () => {
    expect(rawInLine("  padding: 13px 8px;", true)).toEqual([
      { kind: "spacing", value: "13px", prop: "padding" },
      { kind: "spacing", value: "8px", prop: "padding" },
    ]);
    expect(rawInLine(".a { color: #1F2937; border: 1px solid rgb(0 0 0 / 0.1) }", true)).toEqual([
      { kind: "color", value: "#1F2937", prop: "color" },
      { kind: "color", value: "rgb(0 0 0 / 0.1)", prop: "border" },
    ]);
    expect(rawInLine("  color: var(--ink, #000);", true)).toEqual([]);
    expect(rawInLine("  --space-9: 36px;", true)).toEqual([]);
    expect(rawInLine("  margin: 0;", true)).toEqual([]);
    expect(rawInLine("a:hover {", true)).toEqual([]);
    expect(rawInLine("  width: 13px;", true)).toEqual([]);
    expect(rawInLine("  color: #fff; /* inspa-ignore */", true)).toEqual([]);
  });
  it("reads JS style objects by their camelCase property", () => {
    expect(rawInLine(`<div style={{ backgroundColor: "#fafafa", borderRadius: '6px', padding: 12 }} />`, false)).toEqual([
      { kind: "color", value: "#fafafa", prop: "background-color" },
      { kind: "radius", value: "6px", prop: "border-radius" },
    ]);
  });
  it("blanks nested var()", () => {
    expect(maskVars("var(--a, var(--b, #fff)) #000").trim()).toBe("#000");
  });
});

describe("token uses", () => {
  it("counts uses, not declarations", () => {
    expect(tokenUsesInLine("  --color-text: var(--color-ink);")).toEqual(["--color-ink"]);
    expect(tokenUsesInLine(`  "--a": "1px",`)).toEqual([]);
  });
});

describe("imports", () => {
  it("finds local imports in TS, CSS and HTML and resolves them", () => {
    expect(importSpecs(`import { A } from "./A";\nimport "./a.css";\nimport x from "react";`, "src/x.tsx")).toEqual(["./A", "./a.css"]);
    expect(importSpecs(`@import "./tokens.css";`, "src/a.css")).toEqual(["./tokens.css"]);
    expect(importSpecs(`<link rel="stylesheet" href="tokens.css"><script src="https://x/y.js"></script>`, "index.html")).toEqual(["tokens.css"]);
    const known = new Set(["src/A.tsx", "src/a.css", "tokens.css", "src/c/index.ts"]);
    expect(resolveImport("src/x.tsx", "./A", known)).toBe("src/A.tsx");
    expect(resolveImport("src/x.tsx", "./c", known)).toBe("src/c/index.ts");
    expect(resolveImport("index.html", "tokens.css", known)).toBe("tokens.css");
    expect(resolveImport("src/x.tsx", "./nope", known)).toBeNull();
    expect(resolveImport("src/x.tsx", "./A.js", known)).toBe("src/A.tsx");
  });
});

describe("auditSystem", () => {
  it("reads uses, raw values and imports in one pass (a plain tokens.css project too)", () => {
    const root = project({
      "tokens.css": TOKENS,
      "index.html": `<link rel="stylesheet" href="tokens.css"><link rel="stylesheet" href="site.css">`,
      "site.css": `.card { padding: var(--space-3); color: var(--color-text); }\n.x { padding: 13px; color: #1f2937; }\n`,
    });
    const a = auditSystem(root, ["--color-ink", "--color-ink-2", "--color-text", "--space-2", "--space-3", "--unused", "flat"]);
    expect(a.uses["--color-ink"]).toEqual({ n: 1, files: ["tokens.css"] });
    expect(a.uses["--space-3"]).toEqual({ n: 1, files: ["site.css"] });
    expect(a.uses["--unused"]!.n).toBe(0);
    expect(a.uses.flat).toBeUndefined();
    expect(a.raw).toEqual([
      { kind: "spacing", value: "13px", prop: "padding", file: "site.css", line: 2 },
      { kind: "color", value: "#1f2937", prop: "color", file: "site.css", line: 2 },
    ]);
    expect(a.imports["index.html"]).toEqual(["tokens.css", "site.css"]);
  });
});

describe("auditSystem counts Tailwind classes", () => {
  const n = (a: ReturnType<typeof auditSystem>, name: string) => a.uses[name]?.n;
  const V4 = `@import "tailwindcss";
@theme {
  --text-title: 32px;
  --text-title--line-height: 1.1;
  --text-unused: 11px;
  --color-accent: #2b59ff;
  --color-link: var(--color-accent);
  --spacing: 0.25rem;
  --spacing-gutter: 1.5rem;
  --leading-poster: 0.9;
}
.card {
  @apply bg-accent
    p-gutter;
}
`;

  it("v4: a token used through its class, in markup and in @apply", () => {
    const root = project({
      "src/app.css": V4,
      "src/App.tsx": [
        `export const App = () => (`,
        `  <main className="p-4 hover:bg-accent/50">`,
        `    <h1 className="text-title leading-poster">Hi</h1>`,
        `    <a className="text-link" style={{ color: "var(--color-link)" }}>Go</a>`,
        `    <i className="w-1/2 text-title-extra" />`,
        `  </main>`,
        `);`,
      ].join("\n"),
    });
    const names = ["--text-title", "--text-unused", "--color-accent", "--color-link", "--spacing", "--spacing-gutter", "--leading-poster"];
    const a = auditSystem(root, [...names, "--spacing-1", "--spacing-4", "--text-sm"]);
    expect(a.uses["--text-title"]).toEqual({ n: 1, files: ["src/App.tsx"] });
    expect(n(a, "--text-unused")).toBe(0);
    // The alias's line, the @apply and the class with a variant and an opacity.
    expect(a.uses["--color-accent"]).toEqual({ n: 3, files: ["src/App.tsx", "src/app.css"] });
    // Its class and its var() are on one line: one use.
    expect(n(a, "--color-link")).toBe(1);
    expect(n(a, "--spacing-gutter")).toBe(1);
    expect(n(a, "--leading-poster")).toBe(1);
    // Tailwind's own steps are in the picker too. `w-1/2` is half the width, not step 1.
    expect(n(a, "--spacing-4")).toBe(1);
    expect(n(a, "--spacing")).toBe(1);
    expect(n(a, "--spacing-1")).toBe(0);
    expect(n(a, "--text-sm")).toBe(0);
  });

  it("v3: the steps and colours of the config", () => {
    const root = project({
      "tailwind.config.js": `module.exports = { theme: { extend: { colors: { brand: "#2b59ff" } } } };`,
      "src/App.jsx": `export const App = () => <p className="text-sm bg-brand gap-1.5">Hi</p>;`,
    });
    const a = auditSystem(root, ["--text-sm", "--color-brand", "--spacing-1_5", "--spacing-1"]);
    expect([n(a, "--text-sm"), n(a, "--color-brand"), n(a, "--spacing-1_5"), n(a, "--spacing-1")]).toEqual([1, 1, 1, 0]);
  });

  it("without Tailwind, a class with a token's name is not a use", () => {
    const root = project({
      "tokens.css": `:root { --color-accent: #2b59ff; }`,
      "src/App.jsx": `export const App = () => <p className="bg-accent">Hi</p>;`,
    });
    expect(n(auditSystem(root, ["--color-accent"]), "--color-accent")).toBe(0);
  });
});

describe("system fixes", () => {
  it("snaps a value on its line, never inside var()", () => {
    expect(snapLine("  padding: 13px 13px;", "13px", "--space-3")).toBe("  padding: var(--space-3) var(--space-3);");
    expect(snapLine("  color: #1F2937;", "#1f2937", "--ink")).toBe("  color: var(--ink);");
    expect(snapLine("  color: var(--x, #1f2937);", "#1f2937", "--ink")).toBeNull();
    expect(snapLine("  padding: 113px;", "13px", "--s")).toBeNull();
  });

  it("validates fixes", () => {
    expect(() => parseSystemFix({ kind: "nope" })).toThrow(SystemFixError);
    expect(() => parseSystemFix({ kind: "merge", from: "--a", into: "--a" })).toThrow(/itself/);
    expect(() => parseSystemFix({ kind: "snap", items: [{ file: "a.css", line: 1, value: "1px", token: "nope" }] })).toThrow(/not a token/);
  });

  it("plans and applies a snap as one write, and reports stale lines", async () => {
    const root = project({ "tokens.css": TOKENS, "a.css": `.x {\n  padding: 13px;\n  color: #1f2937;\n}\n` });
    const fix = parseSystemFix({
      kind: "snap",
      items: [
        { file: "a.css", line: 2, value: "13px", token: "--space-3" },
        { file: "a.css", line: 3, value: "#1f2937", token: "--color-ink-2" },
        { file: "a.css", line: 1, value: "9px", token: "--space-2" },
      ],
    });
    const plan = planSystemFix(root, fix);
    expect(plan.changes).toEqual([
      { file: "a.css", line: 2, before: "padding: 13px;", after: "padding: var(--space-3);" },
      { file: "a.css", line: 3, before: "color: #1f2937;", after: "color: var(--color-ink-2);" },
    ]);
    expect(plan.stale).toBe(1);
    expect(read("a.css")).toContain("13px");
    await applySystemFix(root, fix);
    expect(read("a.css")).toBe(`.x {\n  padding: var(--space-3);\n  color: var(--color-ink-2);\n}\n`);
  });

  it("merges a near-duplicate: uses follow, every declaration of it goes", async () => {
    const root = project({ "tokens.css": TOKENS, "a.css": `.x { color: var(--color-ink-2); }\n` });
    const plan = await applySystemFix(root, parseSystemFix({ kind: "merge", from: "--color-ink-2", into: "--color-ink" }));
    expect(plan.summary).toBe("Design system: merged --color-ink-2 into --color-ink (1 use)");
    expect(read("a.css")).toBe(`.x { color: var(--color-ink); }\n`);
    expect(read("tokens.css")).not.toContain("--color-ink-2");
    expect(read("tokens.css")).toContain("--color-ink: #111827;");
  });

  it("refuses a merge into a token defined from the one merged", () => {
    const root = project({ "tokens.css": TOKENS });
    expect(() => planSystemFix(root, { kind: "merge", from: "--color-ink", into: "--color-text" })).toThrow(/defined from/);
  });

  it("removes an unused token, refuses a used one", async () => {
    const root = project({ "tokens.css": TOKENS, "a.css": `.x { padding: var(--space-2); }\n` });
    expect(() => planSystemFix(root, { kind: "remove", name: "--space-2" })).toThrow(/still used/);
    await applySystemFix(root, { kind: "remove", name: "--unused" });
    expect(read("tokens.css")).not.toContain("--unused");
  });

  describe("a token used only through a Tailwind class", () => {
    const THEME = `@import "tailwindcss";
@theme {
  --text-title: 32px;
  --text-title--line-height: 1.1;
  --text-b: 30px;
  --color-title: #111;
  --color-brand: #2b59ff;
  --spacing: 0.25rem;
  --spacing-gutter: 1.5rem;
}
`;
    const app = (cls: string) => ({ "src/app.css": THEME, "src/App.tsx": `export const App = () => (\n  <h1 className="${cls}">Hi</h1>\n);\n` });

    it.each([
      ["--text-title", "text-title"],
      ["--text-title", "text-title/tight"],
      ["--text-title", "group-hover/row:text-title"],
      ["--text-title", "[&_p]:text-title"],
      ["--text-title", "[&>p]:text-title"],
      // The class sets its line height too, and with two tokens of that name either may be the one in use.
      ["--text-title--line-height", "text-title"],
      ["--color-title", "text-title"],
      ["--color-brand", "hover:bg-brand/50"],
      ["--color-brand", "bg-brand/(--dim)"],
      ["--color-brand", "inset-ring-brand"],
      ["--spacing-gutter", "-scroll-mt-gutter!"],
      ["--spacing", "p-4"],
    ])("%s by %s: not removed, not merged", async (name, cls) => {
      const root = project(app(cls));
      await expect(applySystemFix(root, { kind: "remove", name })).rejects.toThrow(`${name} is still used on 1 line`);
      await expect(applySystemFix(root, { kind: "merge", from: name, into: "--text-b" })).rejects.toThrow(/class in src\/App\.tsx:2 is made from/);
      expect(read("src/app.css")).toBe(THEME);
    });

    it.each([
      ["@apply", { "src/app.css": `${THEME}.card {\n  @apply p-2\n    text-title;\n}\n` }],
      ["class= without quotes", { "src/app.css": THEME, "index.html": `<h1 class=text-title>Hi</h1>\n` }],
      ["Svelte's class:", { "src/app.css": THEME, "src/App.svelte": `<h1 class:text-title={big}>Hi</h1>\n` }],
    ])("in %s", (_where, files) => {
      const root = project(files);
      expect(() => planSystemFix(root, { kind: "remove", name: "--text-title" })).toThrow(/still used on 1 line/);
      expect(() => planSystemFix(root, { kind: "merge", from: "--text-title", into: "--text-b" })).toThrow(/Ask your agent/);
    });

    it("still removes and merges when no class is made from it", () => {
      const root = project(app("text-title-extra text-b w-1/2"));
      expect(planSystemFix(root, { kind: "remove", name: "--text-title" }).changes).toHaveLength(1);
      expect(planSystemFix(root, { kind: "merge", from: "--text-title", into: "--text-b" }).summary).toMatch(/\(0 uses\)/);
    });

    it("a class named like a token outside @theme is not made from it", () => {
      const root = project({ "tokens.css": `:root {\n  --color-brand: #2b59ff;\n}\n`, "a.html": `<p class="bg-brand">Hi</p>\n` });
      expect(planSystemFix(root, { kind: "remove", name: "--color-brand" }).changes).toHaveLength(1);
    });
  });

  it("makes a token from a repeated value and uses it", async () => {
    const root = project({ "tokens.css": TOKENS, "a.css": `.x { padding: 20px; }\n.y { margin: 20px; }\n` });
    const fix = parseSystemFix({
      kind: "make-token",
      name: "--space-5",
      value: "20px",
      tokenKind: "spacing",
      items: [
        { file: "a.css", line: 1, value: "20px" },
        { file: "a.css", line: 2, value: "20px" },
      ],
    });
    const plan = planSystemFix(root, fix);
    expect(plan.changes[plan.changes.length - 1]).toEqual({ file: "tokens.css", line: 0, before: "", after: "--space-5: 20px;" });
    await applySystemFix(root, fix);
    expect(read("a.css")).toBe(`.x { padding: var(--space-5); }\n.y { margin: var(--space-5); }\n`);
    expect(read("tokens.css")).toMatch(/--space-5: 20px;/);
  });
});
