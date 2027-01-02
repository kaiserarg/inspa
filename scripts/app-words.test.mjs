// The words the app shows: a page is a "page", never a "screen", and the AI goes by the name of the one that is connected.
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { describe, expect, it } from "vitest";

const root = fileURLToPath(new URL("..", import.meta.url));
const SHOWN = ["packages/editor/src", "packages/ui/src"];

/** "screen" that is the glass, and text no person reads: a prompt's first words, a line for the agent, an address, a pattern. */
const SCREEN_IS_RIGHT = [/\bon screen now\b/, /\bscreen recording\b/, /^New screen: $/, /^Screen: $/, /^\/api\//, /\(\?:/];

/** The texts in `source` that say it wrong, as "line: text". Words by themselves are ids, unless a condition picks between them. */
export function wrongWords(source, name = "a.tsx") {
  const file = ts.createSourceFile(name, source, ts.ScriptTarget.Latest, true);
  const found = [];
  const visit = (node) => {
    if (ts.isImportDeclaration(node)) return;
    const template = ts.isTemplateHead(node) || ts.isTemplateMiddleOrTemplateTail(node);
    if (ts.isStringLiteralLike(node) || ts.isJsxText(node) || template) {
      const text = node.text.replace(/\s+/g, " ");
      const word = text.trim();
      const id = !template && !ts.isJsxText(node) && /^[a-z]+$/.test(word) && !ts.isConditionalExpression(node.parent);
      const screen = /\bscreens?\b/i.test(text) && !id && !/^[a-z]+-|-[a-z.]+$/.test(word) && !SCREEN_IS_RIGHT.some((ok) => ok.test(text));
      const claude = /\bClaude\b(?! Code)/.test(text) && word !== "Claude";
      if (screen || claude) found.push(`${file.getLineAndCharacterOfPosition(node.getStart()).line + 1}: ${word}`);
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return found;
}

const files = (dir) =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory()
      ? e.name === "test"
        ? []
        : files(join(dir, e.name))
      : /\.tsx?$/.test(e.name) && !/\.test\.|^test-/.test(e.name)
        ? [join(dir, e.name)]
        : [],
  );

describe("the app's words", () => {
  it.each([
    ['const a = n === 1 ? "screen" : "pages";', 1],
    ["const a = `Changes ${n} screens`;", 1],
    ["const a = <b>Ask Claude</b>;", 1],
    ['const a = "Claude is writing";', 1],
    ['const a = { kind: "screen" };', 0],
    ['const a = <p data-testid="library-new-screen">Save what\'s on screen now</p>;', 0],
    ['const a = "Your Claude Code or Codex plan";', 0],
  ])("finds the wrong ones: %s", (source, n) => {
    expect(wrongWords(source)).toHaveLength(n);
  });

  it("says page for a page, and names no AI that may not be the connected one", () => {
    const wrong = SHOWN.flatMap((dir) => files(join(root, dir))).flatMap((f) => wrongWords(readFileSync(f, "utf8"), f).map((w) => `${relative(root, f)}:${w}`));
    expect(wrong, 'Say "page", and take the AI\'s name from namedAgent(facts.agent)').toEqual([]);
  });
});
