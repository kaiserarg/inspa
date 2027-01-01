/**
 * Whether a change only adds pages, so that the page it was asked for on looks the same as before: three versions of the
 * home page are three new files and their routes, and Home is not one of the changed pages. Read from the diffs, never
 * from what the agent planned. In doubt the answer is no.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import type { FileDiff } from "@inspa/protocol";
import ts = require("typescript");
import type { AppRoute } from "../routes.js";
import { routeMatches } from "../screen-scope.js";

/** New files that a router puts around pages that were there before, without an import. */
const AROUND_PAGES = /(?:^|\/)(?:_?layout|template|loading|error|global-error|not-found|default|middleware|proxy|_app|_document|_error|root)\.[^/]+$/;

type PageRoute = Pick<AppRoute, "path"> & Partial<Pick<AppRoute, "file" | "line">> & { page?: { file: string } | undefined };

const words = (line: string) => line.match(/\w+/g) ?? [];

/** The lines a diff adds; undefined when it also takes something away. An import that only got more names took nothing away. */
function addedLines(diff: string): number[] | undefined {
  const all = diff.split("\n");
  const imports = all.filter((l) => /^\+\s*import\b/.test(l)).map((l) => ({ from: /["'][^"']+["']/.exec(l)?.[0], has: new Set(words(l)) }));
  const stays = (l: string) => {
    if (!l.slice(1).trim()) return true;
    const from = /^-\s*import\b.*?(["'][^"']+["'])/.exec(l)?.[1];
    return !!from && imports.some((i) => i.from === from && words(l).every((w) => i.has.has(w)));
  };
  const out: number[] = [];
  let at = 0;
  for (const l of all) {
    const h = /^@@ -\S+ \+(\d+)/.exec(l);
    if (h) at = Number(h[1]);
    else if (l.startsWith("+")) out.push(at++);
    else if (l.startsWith("-")) {
      if (!stays(l)) return undefined;
    } else if (l.startsWith(" ")) at++;
  }
  return out;
}

const isRoute = (n: ts.Node, sf: ts.SourceFile): boolean =>
  ts.isJsxElement(n)
    ? /Route$/.test(n.openingElement.tagName.getText(sf))
    : ts.isJsxSelfClosingElement(n)
      ? /Route$/.test(n.tagName.getText(sf))
      : ts.isObjectLiteralExpression(n);

/** Whether all a diff does to the file with the routes is to import new pages and give them their routes. */
function onlyNewRoutes(text: string, file: string, diff: string, fresh: readonly number[], others: readonly number[]): boolean {
  const lines = addedLines(diff);
  if (!lines) return false;
  const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const starts = sf.getLineStarts();
  const line = (pos: number) => sf.getLineAndCharacterOfPosition(pos).line + 1;
  return lines.every((n) => {
    const from = starts[n - 1];
    if (from === undefined) return true;
    const raw = text.slice(from, starts[n] ?? text.length);
    if (!raw.trim()) return true;
    const pos = from + raw.search(/\S/);
    const st = sf.statements.find((s) => pos >= s.getStart(sf) && pos < s.getEnd());
    if (!st) return false;
    // `import "./night.css"` is for every page.
    if (ts.isImportDeclaration(st)) return !!st.importClause;
    // `const Night = lazy(() => import("./pages/Night"))`
    if (ts.isVariableStatement(st) && /^(?:const|let|var)\s+\w+\s*=\s*(?:\w+\.)?lazy\(\s*\(\)\s*=>\s*import\([^()]*\)\s*\);?$/.test(st.getText(sf)))
      return true;
    let hit = false;
    const visit = (node: ts.Node): void => {
      if (hit || pos < node.getStart(sf) || pos >= node.getEnd()) return;
      const has = (l: number) => l >= line(node.getStart(sf)) && l <= line(node.getEnd());
      if (isRoute(node, sf) && fresh.some(has) && !others.some(has)) hit = true;
      else ts.forEachChild(node, visit);
    };
    visit(st);
    return hit;
  });
}

/** Whether `diffs` add pages and leave the page at `at` as it was. `routes` are the app's, with the change in it. */
export function onlyAddsPages(root: string, diffs: readonly FileDiff[], routes: readonly PageRoute[], at: string): boolean {
  const added = new Set(diffs.filter((d) => d.status === "added").map((d) => d.file));
  const fresh = routes.filter((r) => r.page && added.has(r.page.file));
  if (!fresh.length || fresh.some((r) => routeMatches(r.path, at))) return false;
  const old = routes.filter((r) => !fresh.includes(r));
  return diffs.every((d) => {
    if (d.status === "added") return !AROUND_PAGES.test(d.file);
    if (d.status !== "modified" || !d.diff || d.truncated || d.binary) return false;
    const here = (list: readonly PageRoute[]) => list.flatMap((r) => (r.file === d.file && r.line !== undefined ? [r.line] : []));
    if (!here(fresh).length) return false;
    try {
      return onlyNewRoutes(readFileSync(path.join(root, d.file), "utf8"), d.file, d.diff, here(fresh), here(old));
    } catch {
      return false;
    }
  });
}
