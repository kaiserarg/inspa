/**
 * Copy an element from the canvas: its code, and what that code needs wherever it is pasted. No agent.
 *
 * An element's code is only half of what someone copies. `<Badge onClick={remove}>{item.name}</Badge>` in a list means
 * something in that list alone. So a copy holds the code as it is written, for places where every name in it still
 * means the same, and a second one with the values the picked element was drawn with (`<Badge>Paid</Badge>`), for
 * everywhere else. The page says those values (`inspa:drawn`), and nothing is guessed: what can't be known is refused
 * when it is pasted.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import ts = require("typescript");
import type { DrawnAs } from "@inspa/protocol";
import { importsOf, outsideNames } from "../library.js";
import { readResolved, resolveSource } from "../source-resolve.js";
import { MAX_SELECTED } from "./events.js";
import { indentOf, isJsx, type JsxNode, onlyElement, parse } from "./jsx-text.js";
import { declaredBy, declares } from "./names.js";
import { findJsxElement } from "./text.js";

export type CopyRefusal = "not-found" | "empty" | "too-many" | "alone";

/** Thrown when an element can't be copied. */
export class CopyError extends Error {
  readonly reason: CopyRefusal;
  constructor(reason: CopyRefusal, message: string) {
    super(message);
    this.name = "CopyError";
    this.reason = reason;
  }
}

/** A name a copy uses from the top of its file. */
export interface ClipName {
  name: string;
  /** What the file imports it as: "default", "*", or the export's name. Absent: the file declares it itself. */
  imported?: string;
  /** The import's path, as written in the copy's file. */
  from?: string;
}

/** Code that can be pasted, and the names it needs. */
export interface ClipCode {
  /** Its later lines are indented from the margin. */
  jsx: string;
  names: ClipName[];
}

export interface ClipItem extends ClipCode {
  /** The tag as written: `Badge`. */
  tag: string;
  /** Where it was: root-relative, forward slashes. */
  file: string;
  /** The names it uses from the component it is in, each with what declares it: the code as written needs them all. */
  uses: Record<string, string>;
  /** The same element with the values it was drawn with. Null: they aren't all known. Absent: not needed. */
  still?: (ClipCode & { lost: string[] }) | null;
  /** Stylesheets its file imports that style a class it has. */
  css: string[];
}

export interface Clip {
  items: ClipItem[];
}

type Drawn = Record<string, unknown>;

const opening = (el: JsxNode) => (ts.isJsxElement(el) ? el.openingElement : el);
// ── names ──

/** The names in `node` that only its component knows, or null when it can't be taken out at all (`await`, `this`). */
function componentNames(node: ts.Node, sf: ts.SourceFile): string[] | null {
  const names = outsideNames(node, sf);
  return names && [...names].filter((n) => declaredBy(node, n) !== null);
}

/** What the code of `el`, on its own, needs from the top of `origin`. */
function namesFrom(el: ts.Node, sf: ts.SourceFile, origin: ts.SourceFile): ClipName[] {
  const imports = importsOf(origin);
  const out: ClipName[] = [];
  for (const name of outsideNames(el, sf) ?? []) {
    const i = imports.get(name);
    if (i) out.push({ name, imported: i.imported, from: i.spec });
    else if (declares(origin, name)) out.push({ name });
  }
  return out;
}

// ── the element with the values it was drawn with ──

/** Something about the element isn't known. */
class Unknown extends Error {}

const has = (v: unknown, key: "$el" | "$fn" | "$no"): boolean => typeof v === "object" && v !== null && key in v;
const elementOf = (v: unknown): Drawn | undefined => (has(v, "$el") ? (v as { $el: Drawn }).$el : undefined);

/** `v` as an attribute; "" when the element is the same without it. */
function attribute(name: string, v: unknown): string {
  if (v === null || v === undefined) return "";
  if (v === true) return ` ${name}`;
  if (typeof v === "string") return /["\\{}&\r\n]/.test(v) ? ` ${name}={${JSON.stringify(v)}}` : ` ${name}="${v}"`;
  if (has(v, "$el") || has(v, "$fn") || has(v, "$no")) throw new Unknown();
  return ` ${name}={${JSON.stringify(v)}}`;
}

/** `v` as words between tags. */
function words(v: string | number): string {
  const s = String(v);
  return /[{}<>\r\n]|&\w+;|&#|^\s|\s$/.test(s) ? `{${JSON.stringify(s)}}` : s;
}

/** The one JSX element a list's callback returns. */
function returned(fn: ts.Expression | undefined): JsxNode | null {
  if (!fn || !(ts.isArrowFunction(fn) || ts.isFunctionExpression(fn))) return null;
  let body: ts.Node = fn.body;
  if (ts.isBlock(body)) {
    const all: ts.Expression[] = [];
    const visit = (n: ts.Node): void => {
      if (ts.isReturnStatement(n) && n.expression) all.push(n.expression);
      else if (!ts.isFunctionLike(n)) ts.forEachChild(n, visit);
    };
    visit(body);
    if (all.length !== 1) return null;
    body = all[0]!;
  }
  while (ts.isParenthesizedExpression(body)) body = body.expression;
  return isJsx(body) ? body : null;
}

const bare = (e: ts.Expression): ts.Expression => (ts.isParenthesizedExpression(e) ? bare(e.expression) : e);

/** The JSX an expression drew as one element: what follows `&&`, or the only branch of a condition that is one. */
function drawnBy(expr: ts.Expression): JsxNode | null {
  const e = bare(expr);
  if (isJsx(e)) return e;
  if (ts.isBinaryExpression(e) && e.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken) return drawnBy(e.right);
  if (ts.isConditionalExpression(e)) {
    const [a, b] = [drawnBy(e.whenTrue), drawnBy(e.whenFalse)];
    // Both could have been it: only the page's data says which.
    return a && b ? null : (a ?? b);
  }
  return null;
}

/** The children that count, as React numbers them. */
const childrenOf = (el: JsxNode): ts.JsxChild[] =>
  ts.isJsxElement(el) ? el.children.filter((c) => !(ts.isJsxText(c) && c.containsOnlyTriviaWhiteSpaces) && !(ts.isJsxExpression(c) && !c.expression)) : [];

/** `el` as code with everything only its component knows swapped for what `drawn` says was there. Throws {@link Unknown}. */
function stillOf(el: JsxNode, sf: ts.SourceFile, drawn: Drawn, lost: Set<string>): string {
  const start = el.getStart(sf);
  const edits: Array<{ start: number; end: number; text: string }> = [];
  const free = (n: ts.Node): boolean => {
    const names = componentNames(n, sf);
    if (!names) throw new Unknown();
    return !names.length;
  };
  for (const a of opening(el).attributes.properties) {
    if (ts.isJsxAttribute(a) && a.name.getText(sf) === "key") {
      edits.push({ start: a.getFullStart(), end: a.end, text: "" });
      continue;
    }
    if (free(a)) continue;
    if (!ts.isJsxAttribute(a)) throw new Unknown();
    const name = a.name.getText(sf);
    const value = drawn[name];
    let text = "";
    const inner = a.initializer && ts.isJsxExpression(a.initializer) && a.initializer.expression ? drawnBy(a.initializer.expression) : null;
    const props = elementOf(value);
    if (/^on[A-Z]/.test(name) || name === "ref" || has(value, "$fn")) {
      if (name !== "ref") lost.add(name);
    } else if (inner && props) text = ` ${name}={${stillOf(inner, sf, props, lost)}}`;
    else if (!(name in drawn)) throw new Unknown();
    else text = attribute(name, value);
    edits.push({ start: a.getFullStart(), end: a.end, text });
  }
  const kids = childrenOf(el);
  const shown = Array.isArray(drawn.children) ? (drawn.children as unknown[]) : [];
  kids.forEach((c, i) => {
    if (ts.isJsxText(c) || free(c)) return;
    if (shown.length !== kids.length) throw new Unknown();
    edits.push({ start: c.getStart(sf), end: c.end, text: child(c, shown[i]) });
  });

  let out = "";
  let at = start;
  for (const e of edits.sort((a, b) => a.start - b.start)) {
    out += sf.text.slice(at, e.start) + e.text;
    at = e.end;
  }
  return out + sf.text.slice(at, el.end);

  /** `jsx`, written where `from` is, as it is written where `to` is. */
  function outdent(jsx: string, from: ts.Node, to: ts.Node): string {
    const [was, now] = [indentOf(sf.text, from.getStart(sf)), indentOf(sf.text, to.getStart(sf))];
    return jsx
      .split("\n")
      .map((l, i) => (i && l.startsWith(was) ? now + l.slice(was.length) : l))
      .join("\n");
  }

  function child(c: ts.JsxChild, v: unknown): string {
    const props = elementOf(v);
    if (isJsx(c)) {
      if (!props) throw new Unknown();
      return stillOf(c, sf, props, lost);
    }
    if (!ts.isJsxExpression(c) || !c.expression) throw new Unknown();
    if (v === null || typeof v === "boolean" || v === "") return "";
    if (typeof v === "string" || typeof v === "number") return words(v);
    if (props) {
      const inner = drawnBy(c.expression);
      if (!inner) throw new Unknown();
      return outdent(stillOf(inner, sf, props, lost), inner, c);
    }
    const e = bare(c.expression);
    const row = Array.isArray(v) && ts.isCallExpression(e) && /(\.|^)map$/.test(e.expression.getText(sf)) ? returned(e.arguments[0]) : null;
    if (!row) throw new Unknown();
    return (v as unknown[])
      .map((one) => {
        const rowProps = elementOf(one);
        if (!rowProps) throw new Unknown();
        return outdent(stillOf(row, sf, rowProps, lost), row, c);
      })
      .join(`\n${indentOf(sf.text, c.getStart(sf))}`);
  }
}

/** Of the ways the element was drawn, the one its code is: named so, or taking everything the code gives it. */
function drawnFor(el: JsxNode, sf: ts.SourceFile, as: readonly DrawnAs[]): Drawn | undefined {
  const tag = opening(el).tagName.getText(sf);
  const given = opening(el).attributes.properties.flatMap((a) => (ts.isJsxAttribute(a) ? [a.name.getText(sf)] : []));
  const fits = as.filter((d) => given.every((n) => n === "key" || n === "ref" || n in d.props));
  const host = /^[a-z]/.test(tag);
  return (fits.find((d) => d.name === tag || d.name === tag.split(".").pop()) ?? (host ? undefined : fits.find((d) => /^[^a-z]/.test(d.name))))?.props;
}

// ── the copy ──

/** The later lines of `jsx` with the indent of the line it started on taken off. */
function dedent(jsx: string, indent: string): string {
  return jsx
    .replace(/\r\n/g, "\n")
    .split("\n")
    .map((l, i) => (i && l.startsWith(indent) ? l.slice(indent.length) : l))
    .join("\n");
}

/** The element at `line`:`column` as something to paste. `cut`: the original goes, so its `ref` can come along. */
export function clipItem(code: string, file: string, loc: { line: number; column: number }, as: readonly DrawnAs[] = [], cut = false): Omit<ClipItem, "css"> {
  const sf = parse(code, file);
  const el = findJsxElement(sf, loc.line, loc.column);
  if (!el) throw new CopyError("not-found", "The page changed since. Reload it and try again.");
  const tag = opening(el).tagName.getText(sf);
  const names = outsideNames(el, sf);
  if (!names) throw new CopyError("alone", `This ${tag} waits for something its page loads, so it can't be copied.`);
  const start = el.getStart(sf);
  const indent = indentOf(code, start);

  // `key` belongs to the list it was in, and two elements can't share a `ref`.
  let live = "";
  let at = start;
  const uses: Record<string, string> = {};
  const dropped = new Set<string>();
  for (const a of opening(el).attributes.properties) {
    if (!ts.isJsxAttribute(a)) continue;
    const name = a.name.getText(sf);
    if (name !== "key" && (name !== "ref" || cut)) continue;
    live += code.slice(at, a.getFullStart());
    at = a.end;
    dropped.add(name);
  }
  live = dedent(live + code.slice(at, el.end), indent);
  const kept = outsideNames(el, sf, (a) => a.parent.parent === opening(el) && dropped.has(a.name.getText(sf))) ?? new Set<string>();
  for (const n of kept) {
    const by = declaredBy(el, n);
    if (by) uses[n] = by;
  }
  const codeOf = (jsx: string): ClipCode => {
    const alone = onlyElement(jsx);
    if (!alone) throw new CopyError("alone", `Inspa can't copy this ${tag}.`);
    return { jsx, names: namesFrom(alone.el, alone.sf, sf).filter((n) => !(n.name in uses)) };
  };
  const item: Omit<ClipItem, "css"> = { ...codeOf(live), tag, file, uses };
  if (!Object.keys(uses).length) return item;

  item.still = null;
  const drawn = drawnFor(el, sf, as);
  if (drawn) {
    try {
      const lost = new Set<string>();
      const jsx = dedent(stillOf(el, sf, drawn, lost), indent);
      const alone = onlyElement(jsx);
      if (alone) item.still = { jsx, names: namesFrom(alone.el, alone.sf, sf), lost: [...lost] };
    } catch (e) {
      if (!(e instanceof Unknown)) throw e;
    }
  }
  return item;
}

/** The stylesheets `code` imports for their effect that style a class `jsx` has. */
function stylesFor(root: string, code: string, file: string, jsx: string): string[] {
  const classes = [...jsx.matchAll(/className="([^"]+)"/g)].flatMap((m) => m[1]!.split(/\s+/)).filter((c) => /^[\w-]+$/.test(c));
  if (!classes.length) return [];
  const any = new RegExp(`\\.(${classes.join("|")})(?![\\w-])`);
  return parse(code, file).statements.flatMap((st) => {
    if (!ts.isImportDeclaration(st) || st.importClause || !ts.isStringLiteral(st.moduleSpecifier)) return [];
    const spec = st.moduleSpecifier.text;
    if (!spec.startsWith(".") || !/\.(css|scss|sass|less)$/.test(spec)) return [];
    try {
      return any.test(readFileSync(path.join(root, path.dirname(file), spec), "utf8")) ? [spec] : [];
    } catch {
      return [];
    }
  });
}

/** Copies the elements at `srcs`, in the order they are in the code. `drawn` is how each was drawn, in the order of `srcs`. */
export async function copyJsxElements(
  root: string,
  opts: { srcs: readonly string[]; drawn?: ReadonlyArray<readonly DrawnAs[] | null>; cut?: boolean },
): Promise<Clip> {
  if (!opts.srcs.length) throw new CopyError("empty", "Nothing is selected.");
  if (opts.srcs.length > MAX_SELECTED) throw new CopyError("too-many", `Select at most ${MAX_SELECTED} elements at a time.`);
  const items: Array<ClipItem & { line: number; column: number }> = [];
  for (const [i, src] of opts.srcs.entries()) {
    let at;
    let code: string;
    try {
      at = resolveSource(root, src);
      code = await readResolved(at);
    } catch (e) {
      throw new CopyError("not-found", (e as Error).message);
    }
    const loc = { line: at.line, column: at.column ?? 1 };
    const item = clipItem(code, at.file, loc, opts.drawn?.[i] ?? [], opts.cut);
    items.push({ ...item, css: stylesFor(root, code, at.file, item.jsx), ...loc });
  }
  // Picked in any order, pasted as they stood. Rows of one list share a place, and keep the order they were picked in.
  if (new Set(items.map((i) => i.file)).size === 1) items.sort((a, b) => a.line - b.line || a.column - b.column);
  return { items: items.map(({ line: _l, column: _c, ...item }) => item) };
}
