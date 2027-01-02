// What a `:has()` rule draws has to be named. The browser keeps one list, for all `:has()` rules of a page, of what an
// added or removed element can change: `.ed:has(> .x) > *` puts every element in it, and `.ed:has(> .x) [data-testid="y"]`
// every one with a test id. Then each new selection, which redraws the inspector, restyled the whole editor.
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";

const packages = join(dirname(fileURLToPath(import.meta.url)), "../..");

/** `text` cut at each character `at` names, outside brackets and quotes. */
function cut(text: string, at: RegExp): string[] {
  const parts = [""];
  let depth = 0;
  let quote = "";
  for (const c of text) {
    if (quote) quote = c === quote ? "" : quote;
    else if (c === '"' || c === "'") quote = c;
    else if ("([".includes(c)) depth++;
    else if (")]".includes(c)) depth--;
    else if (!depth && at.test(c)) {
      parts.push("");
      continue;
    }
    parts[parts.length - 1] += c;
  }
  return parts.map((p) => p.trim()).filter(Boolean);
}
const compounds = (selector: string) => cut(selector, /[\s>~+]/);

/** Whether a compound says by a class, an id, a tag or an attribute of its own which elements it can be. */
function named(compound: string): boolean {
  const any = /:(?:is|where)\((.*)\)/.exec(compound);
  const own = compound.replace(/:[\w-]+\(.*\)/, "").replace(/\[data-testid[^\]]*\]/g, "");
  if (/^[a-z]|[.#[]/i.test(own)) return true;
  return !!any && cut(any[1]!, /,/).every((s) => named(compounds(s).at(-1)!));
}

/** The selectors of `css` with something not named after their `:has()`. */
function unnamed(css: string): string[] {
  const selectors = [...css.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/([^{};]+)\{/g)].map((m) => m[1]!.trim()).filter((s) => !s.startsWith("@"));
  return selectors
    .flatMap((s) => cut(s, /,/))
    .filter((s) => {
      const parts = compounds(s);
      const at = parts.findIndex((p) => p.includes(":has("));
      return at >= 0 && !parts.slice(at + 1).every(named);
    });
}

it("tells a named subject from any element", () => {
  const bad = [".a:has(> .b) > *", ".a:has(> .b) > :not(.b)", ".a:has(.b) .c ~ *", '.a:has(.b) :is(.c, [data-testid="d"])', '.a:has(.b) [data-testid="d"]'];
  const good = [
    ".a:has(> .b)",
    ".a:has(> :not(.b)) .c",
    ".a:has(.b) > .c:not(.d)",
    ".a:has(.b) :is(.c, button.d)",
    ".a > :not(.b)",
    '.a:has([data-testid="d"]) .c',
  ];
  expect(unnamed(bad.map((s) => `${s} { top: 0 }`).join("\n"))).toEqual(bad);
  expect(unnamed(good.map((s) => `${s} { top: 0 }`).join("\n"))).toEqual([]);
});

it("names what each :has() rule of the editor's page draws", () => {
  const files = ["editor/src", "ui/src", "kit"].flatMap((dir) =>
    readdirSync(join(packages, dir), { recursive: true, encoding: "utf8" })
      .filter((f) => f.endsWith(".css") && !/node_modules|dist/.test(f))
      .map((f) => join(dir, f)),
  );
  expect(files.length).toBeGreaterThan(20);
  expect(files.flatMap((f) => unnamed(readFileSync(join(packages, f), "utf8")).map((s) => `${f}: ${s}`))).toEqual([]);
});
