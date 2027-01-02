/**
 * Pages marked as prototypes: they work like any page of the app, and stay out of what leaves the design (the pull
 * request, an export, "put it in your app") until the mark is taken off.
 *
 *   await setPrototypePage(root, "/pricing", true);
 *   readPrototypePages(root);            // ["/pricing"]
 *   const held = heldFiles(root, changed); // which changed files stay out
 *
 * What stays out is the page's file and what only it uses. A page file that is new is still named in the app's list of
 * routes; {@link withoutPages} takes it out of there.
 *
 * The marks are the design's own (`.inspa/prototype-pages.json`): not a step of its history, and not in the repo.
 */
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import ts = require("typescript");
import { writeFileAtomic } from "../atomic-write.js";
import { walkProjectFiles } from "../context.js";
import { draftImportResolver } from "../draft-imports.js";
import { DESIGN_DIR } from "../design-workspace.js";
import { scriptKind } from "../edit/move.js";
import { FileCache } from "../file-cache.js";
import { importedFile } from "../library.js";
import { discoverRoutes, type RouteDiscovery } from "../routes.js";
import { ensureScratchDir, SCRATCH_DIR } from "../scratch.js";
import { routeMatches } from "../screen-scope.js";

const marksFile = (root: string) => path.join(root, SCRATCH_DIR, "prototype-pages.json");
export const plainRoute = (route: string) => route.split(/[?#]/)[0]!.replace(/(?<=.)\/+$/, "");

/** The routes marked as prototypes, in order. */
export function readPrototypePages(root: string): string[] {
  try {
    const list = JSON.parse(readFileSync(marksFile(root), "utf8")) as unknown;
    return Array.isArray(list) ? list.filter((r): r is string => typeof r === "string" && r.startsWith("/")) : [];
  } catch {
    return [];
  }
}

export class PrototypePageError extends Error {
  override name = "PrototypePageError";
}

/** The file page `at` is written in, or undefined when the app doesn't say. */
export function pageFile(root: string, found: RouteDiscovery, at: string): string | undefined {
  const own = found.routes.filter((r) => r.source !== "link");
  const route = own.find((r) => r.path === at) ?? own.find((r) => routeMatches(r.path, at));
  return route?.page?.file ?? (route?.source === "file" ? route.file : undefined) ?? (own.length ? undefined : switchedPage(root, found, at));
}

/** The page of an app without a router: `path === "/customers" ? <CustomersPage /> : …`, `&&` or a `case`, where its links are. */
function switchedPage(root: string, found: RouteDiscovery, at: string): string | undefined {
  const resolve = draftImportResolver(path.resolve(root));
  for (const file of new Set(found.routes.map((r) => r.file))) {
    const text = readFileSync(path.join(root, file), "utf8");
    if (!text.includes(at)) continue;
    const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, scriptKind(file));
    const saysIt = (n: ts.Node): boolean =>
      ts.isBinaryExpression(n) && /^={2,3}$/.test(n.operatorToken.getText(sf)) && [n.left, n.right].some((x) => ts.isStringLiteralLike(x) && x.text === at);
    let name: string | undefined;
    const componentIn = (n: ts.Node): void => {
      if ((ts.isJsxSelfClosingElement(n) || ts.isJsxOpeningElement(n)) && /^[A-Z]\w*$/.test(n.tagName.getText(sf))) name ??= n.tagName.getText(sf);
      else ts.forEachChild(n, componentIn);
    };
    const visit = (n: ts.Node): void => {
      if (ts.isConditionalExpression(n) && saysIt(n.condition)) componentIn(n.whenTrue);
      else if (ts.isBinaryExpression(n) && n.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken && saysIt(n.left)) componentIn(n.right);
      else if (ts.isIfStatement(n) && saysIt(n.expression)) componentIn(n.thenStatement);
      else if (ts.isCaseClause(n) && ts.isStringLiteralLike(n.expression) && n.expression.text === at) n.statements.forEach(componentIn);
      if (!name) ts.forEachChild(n, visit);
    };
    visit(sf);
    if (!name) continue;
    for (const s of sf.statements) {
      if (!ts.isImportDeclaration(s) || !ts.isStringLiteral(s.moduleSpecifier) || !s.importClause) continue;
      const { name: whole, namedBindings } = s.importClause;
      const names = [whole?.text, ...(namedBindings && ts.isNamedImports(namedBindings) ? namedBindings.elements.map((e) => e.name.text) : [])];
      if (names.includes(name)) return importedFile(path.resolve(root), resolve, s.moduleSpecifier.text, file) ?? undefined;
    }
  }
  return undefined;
}

/** Marks page `route` as a prototype, or takes the mark off. The marks after it. */
export async function setPrototypePage(root: string, route: string, on: boolean): Promise<string[]> {
  const page = plainRoute(route);
  const before = readPrototypePages(root);
  const next = before.filter((r) => r !== page);
  if (on) {
    const found = discoverRoutes(root);
    const file = pageFile(root, found, page);
    if (!file || !existsSync(path.join(root, file))) throw new PrototypePageError("Inspa can't find this page's file, so it can't be a prototype.");
    // The routes themselves, or another page, are written in the same file: they would go out of the app with it.
    if (found.routes.some((r) => r.source === "router" && r.file === file))
      throw new PrototypePageError("This page shares its code with other parts of the app, so it can't be a prototype.");
    next.push(page);
    next.sort();
  }
  if (next.join("\0") !== before.join("\0")) {
    await ensureScratchDir(root);
    await writeFileAtomic(marksFile(root), `${JSON.stringify(next, null, 2)}\n`);
  }
  return next;
}

/** A copy of a design keeps its prototypes. */
export async function copyPrototypePages(from: string, to: string): Promise<void> {
  const pages = readPrototypePages(from);
  if (!pages.length) return;
  await ensureScratchDir(to);
  await writeFileAtomic(marksFile(to), `${JSON.stringify(pages, null, 2)}\n`);
}

const CODE = /\.[cm]?[jt]sx?$/;
/** Files about a page that nothing of the app imports. */
const BESIDE = /\.(?:test|spec|stories)\.[jt]sx?$/;
/** What Next.js reads beside a page without an import. */
const NEXT_BESIDE = /^(?:loading|error|not-found|template|layout|default)\.[jt]sx?$/;

const specs = new FileCache<string[]>();
const specsOf = (abs: string): string[] =>
  specs.get(abs, () => {
    try {
      return ts.preProcessFile(readFileSync(abs, "utf8"), true, true).importedFiles.map((f) => f.fileName);
    } catch {
      return [];
    }
  }) ?? [];

/** The changed files that belong to the marked pages alone. Empty when no page is marked. */
export function heldFiles(root: string, changed: readonly string[]): Set<string> {
  const held = new Set<string>();
  const marks = readPrototypePages(root);
  if (!marks.length || !changed.length) return held;
  const found = discoverRoutes(root);
  const pages = marks.flatMap((r) => pageFile(root, found, r) ?? []);
  if (!pages.length) return held;
  const top = path.resolve(root);
  const resolve = draftImportResolver(top);
  const uses = new Map<string, Set<string>>();
  const usedBy = new Map<string, Set<string>>();
  for (const abs of walkProjectFiles(top)) {
    const file = path.relative(top, abs).split(path.sep).join("/");
    if (!CODE.test(file) || file.startsWith(`${DESIGN_DIR}/`)) continue;
    for (const spec of specsOf(abs)) {
      const to = importedFile(top, resolve, spec, file);
      if (!to || to === file) continue;
      (uses.get(file) ?? uses.set(file, new Set()).get(file)!).add(to);
      if (!BESIDE.test(file)) (usedBy.get(to) ?? usedBy.set(to, new Set()).get(to)!).add(file);
    }
  }
  // Everything the pages reach; then, until nothing changes, not what something else uses too.
  const own = new Set(pages);
  for (const page of pages) {
    const dir = path.posix.dirname(page);
    // A folder with other pages under it shares its layout with them.
    if (/^page\.[jt]sx?$/.test(path.posix.basename(page)) && !hasPagesBelow(path.join(top, dir)))
      for (const f of readdirSync(path.join(top, dir))) if (NEXT_BESIDE.test(f)) own.add(`${dir}/${f}`);
  }
  const all = new Set(own);
  for (const file of all) for (const to of uses.get(file) ?? []) all.add(to);
  for (let again = true; again; ) {
    again = false;
    for (const file of all) {
      if (own.has(file) || [...(usedBy.get(file) ?? [])].every((f) => all.has(f))) continue;
      all.delete(file);
      again = true;
    }
  }
  for (const file of changed) if (all.has(file) || (BESIDE.test(file) && [...(uses.get(file) ?? [])].some((f) => all.has(f)))) held.add(file);
  return held;
}

function hasPagesBelow(dir: string): boolean {
  return readdirSync(dir).some((n) => {
    const at = path.join(dir, n);
    if (!statSync(at, { throwIfNoEntry: false })?.isDirectory()) return false;
    return readdirSync(at).some((f) => /^page\.[jt]sx?$/.test(f)) || hasPagesBelow(at);
  });
}

type Cut = { start: number; end: number; text?: string };

const roundOf = (n: ts.Node): ts.Node => {
  let p = n.parent;
  while (p && (ts.isParenthesizedExpression(p) || ts.isAsExpression(p) || ts.isSatisfiesExpression(p))) p = p.parent;
  return p;
};
const inJsx = (n: ts.Node) => !!n.parent && (ts.isJsxElement(n.parent) || ts.isJsxFragment(n.parent));

/** What a route says it shows: `element={<Pricing />}`, `component: Pricing`. What is in it goes with its route. */
const SHOWS = /^(?:element|component|Component|render|lazy|children)$/;

/** The smallest piece round `at` that can go without breaking what is round it: a `<Route>`, an entry of a list, an `if`. */
function pieceOf(at: ts.Node, sf: ts.SourceFile): ts.Node | Cut | null {
  let found: ts.Node | Cut | null = null;
  let whole = false;
  for (let n: ts.Node = at; n && !ts.isSourceFile(n); n = n.parent) {
    if (ts.isJsxAttribute(n) && SHOWS.test(n.name.getText(sf))) [found, whole] = [null, true];
    if (ts.isPropertyAssignment(n) && SHOWS.test(n.name.getText(sf)) && ts.isArrayLiteralExpression(roundOf(n.parent))) [found, whole] = [null, true];
    if (!found) found = canGo(n, sf);
    if (ts.isIfStatement(n) || ts.isCaseClause(n)) break;
    if (ts.isStatement(n) && !ts.isBlock(n) && !ts.isReturnStatement(n)) break;
  }
  // A route with other routes in it can't go alone.
  if (whole && found && "kind" in found && hasRoutesIn(found, sf)) return null;
  return found;
}

function canGo(n: ts.Node, sf: ts.SourceFile): ts.Node | Cut | null {
  if ((ts.isJsxElement(n) || ts.isJsxSelfClosingElement(n) || ts.isJsxExpression(n)) && inJsx(n)) return n;
  if (ts.isConditionalExpression(n.parent) && n.parent.whenTrue === n)
    return { start: n.parent.getStart(sf), end: n.parent.end, text: n.parent.whenFalse.getText(sf) };
  if (ts.isArrayLiteralExpression(n.parent)) return n;
  // One route of a list of them goes whole; a map from paths to pages loses the one line.
  if ((ts.isPropertyAssignment(n) || ts.isShorthandPropertyAssignment(n)) && !ts.isArrayLiteralExpression(roundOf(n.parent))) return n;
  if ((ts.isIfStatement(n) && !n.elseStatement) || ts.isCaseClause(n)) return n;
  return null;
}

function hasRoutesIn(n: ts.Node, sf: ts.SourceFile): boolean {
  if (ts.isJsxElement(n)) return n.children.some((c) => ts.isJsxElement(c) || ts.isJsxSelfClosingElement(c));
  return ts.isObjectLiteralExpression(n) && n.properties.some((p) => p.name?.getText(sf) === "children");
}

/** `node` with the comma after it, and its whole lines when nothing else is on them. */
function cutOf(node: ts.Node, text: string, sf: ts.SourceFile): Cut {
  let start = node.getStart(sf);
  let end = node.end;
  const comma = /^\s*,/.exec(text.slice(end));
  if (comma && !ts.isStatement(node)) end += comma[0].length;
  const lineStart = text.lastIndexOf("\n", start - 1) + 1;
  const rest = /^[ \t]*(?:\r?\n|$)/.exec(text.slice(end));
  if (rest && !text.slice(lineStart, start).trim()) {
    start = lineStart;
    end += rest[0].length;
  }
  return { start, end };
}

/**
 * `text` (the code of `file`) without the parts that name the pages `gone`: their imports and their routes. Null when
 * they are used in a way that can't be taken out alone.
 */
export function withoutPages(root: string, file: string, text: string, gone: ReadonlySet<string>): string | null {
  const resolve = draftImportResolver(path.resolve(root));
  const isGone = (spec: string) => {
    const to = importedFile(path.resolve(root), resolve, spec, file);
    return !!to && gone.has(to);
  };
  const names = (code: string) => ts.preProcessFile(code, true, true).importedFiles.some((f) => isGone(f.fileName));
  if (!names(text)) return text;
  const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, scriptKind(file));
  const cuts: Cut[] = [];
  const bound = new Set<string>();
  for (const st of sf.statements) {
    if (ts.isImportDeclaration(st) && ts.isStringLiteral(st.moduleSpecifier) && isGone(st.moduleSpecifier.text)) {
      const c = st.importClause;
      if (c?.name) bound.add(c.name.text);
      if (c?.namedBindings && ts.isNamespaceImport(c.namedBindings)) bound.add(c.namedBindings.name.text);
      if (c?.namedBindings && ts.isNamedImports(c.namedBindings)) for (const e of c.namedBindings.elements) bound.add(e.name.text);
      cuts.push(cutOf(st, text, sf));
    } else if (ts.isVariableStatement(st) && names(st.getText(sf))) {
      // const Pricing = lazy(() => import("./Pricing"))
      const [d, more] = st.declarationList.declarations;
      if (!d || more || !ts.isIdentifier(d.name) || !d.initializer || !ts.isCallExpression(d.initializer)) continue;
      bound.add(d.name.text);
      cuts.push(cutOf(st, text, sf));
    }
  }
  let stuck = false;
  const visit = (n: ts.Node): void => {
    if (cuts.some((c) => n.getStart(sf) >= c.start && n.end <= c.end)) return;
    const here =
      (ts.isIdentifier(n) && bound.has(n.text) && !(ts.isPropertyAccessExpression(n.parent) && n.parent.name === n)) ||
      (ts.isStringLiteral(n) && ts.isCallExpression(n.parent) && n.parent.expression.kind === ts.SyntaxKind.ImportKeyword && isGone(n.text));
    if (here) {
      const piece = pieceOf(n, sf);
      if (!piece) stuck = true;
      else cuts.push("kind" in piece ? cutOf(piece, text, sf) : piece);
      return;
    }
    ts.forEachChild(n, visit);
  };
  visit(sf);
  if (stuck) return null;
  // The outermost pieces, from the end so the places before stay right.
  const outer = cuts.filter((c, i) => !cuts.some((o, j) => j !== i && o.start <= c.start && o.end >= c.end && (o.end - o.start > c.end - c.start || j < i)));
  let out = text;
  for (const c of outer.sort((a, b) => b.start - a.start)) out = out.slice(0, c.start) + (c.text ?? "") + out.slice(c.end);
  const after = ts.createSourceFile(file, out, ts.ScriptTarget.Latest, true, scriptKind(file)) as ts.SourceFile & { parseDiagnostics?: unknown[] };
  return after.parseDiagnostics?.length || names(out) ? null : out;
}
