// The docs name what is on the screen in **bold**, and the app's words change. This finds each bold name in site/docs
// that the app's source no longer holds. Bold that isn't a fixed name in the app is written __like this__ in the page:
// it looks the same and is left alone. docs-names.test.mjs runs it.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const SOURCE = /\.(?:[cm]?[jt]sx?|rs|html|json)$/;
const TEST = /\.(?:test|spec)\.[^.]+$/;
const NOT_SOURCE = new Set(["node_modules", "dist", "target", "gen", "test", "tests", "__tests__", "__snapshots__", "fixtures"]);

/** The bold names of a docs page, in order. Code is not prose, so `**` in it is not bold. */
export function boldNames(markdown) {
  const prose = markdown.replace(/^(```|~~~)[\s\S]*?^\1/gm, "").replace(/`[^`\n]*`/g, "`code`");
  // One paragraph at a time, so a stray ** can't pair with one further down the page.
  return prose.split(/\n\s*\n/).flatMap((p) => [...p.matchAll(/\*\*(?=\S)([\s\S]*?\S)\*\*/g)].map((m) => m[1].replace(/\s+/g, " ")));
}

/** Source as the screen's words are looked for in it: no comment lines, and a sentence broken over lines made whole. */
export function searchable(source) {
  return source.replace(/^[ \t]*(?:\/\/|\/\*|\{\/\*|\*).*$/gm, "").replace(/\s+/g, " ");
}

/** Whether `text` holds `name` as words of its own: "Edit" is not found in "Editor". */
export function holds(text, name) {
  const word = /[\p{L}\p{N}]/u;
  for (let at = text.indexOf(name); at >= 0; at = text.indexOf(name, at + 1)) {
    const cut = (inside, outside) => word.test(inside) && word.test(outside);
    if (!cut(name[0], text[at - 1] ?? "") && !cut(name.at(-1), text[at + name.length] ?? "")) return true;
  }
  return false;
}

function sourceFiles(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const path = join(dir, e.name);
    if (e.isDirectory()) return NOT_SOURCE.has(e.name) ? [] : sourceFiles(path);
    return SOURCE.test(e.name) && !TEST.test(e.name) ? [path] : [];
  });
}

/** The app's source under `root`: every package's `src` and the desktop app. */
export function appSource(root) {
  const packages = readdirSync(join(root, "packages"), { withFileTypes: true }).filter((e) => e.isDirectory());
  const dirs = [...packages.map((e) => join(root, "packages", e.name)), join(root, "apps", "desktop")];
  const files = dirs.flatMap((dir) => sourceFiles(dir).filter((f) => dir.endsWith("desktop") || f.startsWith(join(dir, "src"))));
  return searchable(files.map((f) => readFileSync(f, "utf8")).join("\n"));
}

/** `{ page, name }` for every bold name of the docs under `root` that `source` doesn't hold. */
export function missingNames(root, source = appSource(root)) {
  const docs = join(root, "site", "docs");
  return readdirSync(docs)
    .filter((f) => f.endsWith(".md"))
    .sort()
    .flatMap((f) =>
      [...new Set(boldNames(readFileSync(join(docs, f), "utf8")))].filter((name) => !holds(source, name)).map((name) => ({ page: `site/docs/${f}`, name })),
    );
}
