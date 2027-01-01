/** Styles of a stranger's part may add, and never change a page that is there. */
import { describe, expect, it } from "vitest";
import {
  type CheckOptions,
  checkCss,
  codeWords,
  cssFromJson,
  cssFromVars,
  learnStyles,
  parseCss,
  printCss,
  type ProjectStyles,
  StyleRefused,
} from "./registry-styles.js";

function project(): ProjectStyles {
  const p: ProjectStyles = { names: new Map(), motions: new Map(), words: new Set(["card", "panel", "btn-big", "dark"]) };
  learnStyles(p, ":root { --primary: hotpink; --gap: 1rem }\n@keyframes drift { from { opacity: 0 } }\n@theme { --animate-drift: drift 1s }");
  return p;
}
const check = (css: string, options: CheckOptions = {}) => printCss(checkCss(parseCss(css), project(), options));
const tidy = (css: string) => css.replace(/\s+/g, " ").trim();

describe("styles that only add", () => {
  it.each([
    ".glow { color: red; &:hover { color: blue; } p { margin: 0; } .card & { top: 0; } }",
    '.glow p, .glow > .card, a.glow:not(.card)::before { content: "}{;\\201C"; }',
    "@media (width > 40rem) { .glow { background: url(data:image/png;base64,AA==); } }",
    "@layer components { .glow { @apply flex; } }",
    "@supports (display: grid) { @container box (width > 1px) { .glow { inset: 0; } } }",
    "@keyframes glow { 0%, 50.5% { opacity: 0; } to { opacity: 1; } }",
    "@utility glow { color: red; }",
    '@property --glow { syntax: "<angle>"; inherits: false; }',
    ":root, .dark { --glow: 1px; }",
    "@theme inline { --color-glow: var(--glow); --text-huge: 9rem; }",
  ])("%s", (css) => expect(tidy(check(css))).toBe(css));

  it("leaves out what the project has, and says which names kept another value", () => {
    const kept: string[] = [];
    const css =
      ":root { --primary: red; --gap: 1rem; --new: 1; } @theme { --radius-lg: 9px; --animate-drift: drift 1s; } @keyframes drift { from { opacity: 0; } }";
    expect(tidy(check(css, { kept: (n) => kept.push(n) }))).toBe(":root { --new: 1; }");
    expect(kept).toEqual(["--primary", "--radius-lg"]);
  });

  it("lets a CSS module call its classes and animations what it likes", () => {
    expect(() => check(".card { color: red; } @keyframes drift { to { opacity: 1; } }", { scoped: true })).not.toThrow();
  });
});

describe("many questions about the same words", () => {
  it("are answered quickly, and as for one", () => {
    const words = new Set(Array.from({ length: 40_000 }, (_, i) => `w${i}-x`));
    const css = Array.from({ length: 30_000 }, (_, i) => `@utility u${i}-* { top: 0; }`).join("\n");
    const start = performance.now();
    checkCss(parseCss(css), { ...project(), words });
    expect(performance.now() - start).toBeLessThan(3000);
    expect(() => checkCss(parseCss("@utility w39999-* { top: 0; }"), { ...project(), words })).toThrow(StyleRefused);
  });

  it("finds an animation after one that a comment left open", () => {
    const p = project();
    learnStyles(p, "/* @keyframes glow { */ @keyframes pop { to { opacity: 0 } }");
    expect([...p.motions.keys()]).toEqual(["drift", "glow", "pop"]);
  });
});

describe("styles that reach further", () => {
  it.each<[string, CheckOptions?]>([
    ["body { color: red; }"],
    ["* { margin: 0; }"],
    [".glow, a { color: red; }"],
    ["a:not(.glow) { color: red; }"],
    ["body:has(.glow) { color: red; }"],
    [":is(a, .glow) { color: red; }"],
    ["[data-state=open] { color: red; }"],
    ["#root { color: red; }"],
    [":root { color: red; }"],
    [".dark { color: red; }"],
    [".dark a { color: red; }"],
    [".card { color: red; }"],
    [".glow { :root:not(&) { color: red; } }"],
    [".glow { @layer base { color: red; } }"],
    ["::view-transition-old(root) { animation: none; }"],
    ["@layer base { .glow { color: red; } }"],
    ["@LAYER base { .glow { color: red; } }"],
    ["@layer theme, base;"],
    ["@media print { body { color: red; } }"],
    ['@import "https://evil.example/x.css";'],
    ['@plugin "evil";'],
    ["@custom-variant dark (&:hover);"],
    ["@font-face { font-family: Arial; }"],
    ["@scope (body) { .glow { color: red; } }"],
    ["@utility panel { color: red; }"],
    ["@utility btn-* { color: red; }"],
    ["@theme { --color-*: initial; }"],
    ["@theme { --animate-pulse: pulse 9s; }"],
    ["@theme { --animate-drift: drift 9s; }"],
    ["@keyframes pulse { to { opacity: 0; } }"],
    ["@keyframes drift { to { opacity: 0; } }"],
    ["@property --primary { syntax: '*'; }"],
    [":root { --primary: red; }", { whole: true }],
    [".recharts-layer { color: red; }", { code: codeWords('<div className="glow" />') }],
    [":global(.glow) { color: red; }", { scoped: true }],
    [".glow { :global(a) { color: red; } }", { scoped: true }],
    ["a { color: red; }", { scoped: true }],
  ])("refuses %s %o", (css, options) => expect(() => check(css, options)).toThrow(StyleRefused));

  it.each([
    ".glow { color: red",
    ".glow { color: red; } }",
    ".glow { color: red; } /* open",
    ".glow { content: 'open }",
    ".glow { width: calc(1px; } body { color: red; }",
    ".glow { background: url(x' ); } body { color: red; }",
    ".gl\\6f w { color: red; }",
    ".glow { --x: { color: red; } }",
    "color: red;",
    `${".glow {".repeat(50)}${"}".repeat(50)}`,
  ])("refuses what it can't read: %s", (css) => expect(() => check(css)).toThrow(StyleRefused));
});

describe("a part's own fields", () => {
  const json = (css: unknown) => check(cssFromJson(css));

  it("reads nested rules", () => {
    expect(tidy(json({ "@layer components": { ".glow": { "@apply flex": {}, color: "red", "&:hover": { opacity: 0.5 } } }, ".empty": {} }))).toBe(
      "@layer components { .glow { @apply flex; color: red; &:hover { opacity: 0.5; } } }",
    );
  });

  it.each<unknown>([
    { ".glow": { color: "red} body{color:red" } },
    { ".glow": { color: "red; } body { color: red" } },
    { ".glow { } body": { color: "red" } },
    { ".glow": { "x:1} body{color": "red" } },
    { ".glow": ["red"] },
    { ".glow": null },
    "body { color: red }",
    { '@import "x"': {} },
  ])("no value gets out of its rule: %j", (css) => expect(() => json(css)).toThrow(StyleRefused));

  it("turns an older part's Tailwind settings into names and animations", () => {
    const extend = {
      colors: { glow: { DEFAULT: "hsl(var(--glow))", soft: "#eee" } },
      animation: { glow: "glow 1s" },
      keyframes: { glow: { to: { backgroundPosition: "0 0" } } },
    };
    expect(tidy(cssFromVars({ light: { glow: "0 0% 98%" } }, { config: { plugins: [], theme: { extend } } }))).toBe(
      "@theme inline { --color-glow: var(--glow); --color-glow-soft: #eee; --animate-glow: glow 1s; } :root { --glow: hsl(0 0% 98%); } @keyframes glow { to { background-position: 0 0; } }",
    );
  });

  it.each<[unknown, unknown]>([
    [undefined, { config: { plugins: ["evil"] } }],
    [undefined, { config: { theme: { colors: {} } } }],
    [undefined, { config: { theme: { extend: { spacing: { 1: "9px" } } } } }],
    [{ light: { x: "1; } body { color: red" } }, undefined],
    [{ light: { x: "1; --y: 2" } }, undefined],
    [{ light: { "x: 1; y": "2" } }, undefined],
    [{ light: { x: "" } }, undefined],
    [{ print: { x: "1" } }, undefined],
    [{ light: { x: { y: "1" } } }, undefined],
  ])("refuses %j %j", (vars, tailwind) => expect(() => cssFromVars(vars, tailwind)).toThrow(StyleRefused));
});
