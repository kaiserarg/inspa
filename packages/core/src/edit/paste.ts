/**
 * Paste what {@link copyJsxElements} took: the elements' code after, or at the end of, the one that is selected, with the
 * imports it needs. No agent.
 *
 * Where it goes, as Figma's auto layout and Webflow do it: into the selected box, after everything in it; after the
 * selected element when that holds nothing of its own (a badge, a heading, a button) or is the copied one again, so
 * paste after paste makes a row. Two places in the code are not a place on the page:
 *
 * - an item of a list is one piece of code drawn many times, so the copy goes after the list;
 * - an element in a condition has a place only while the condition holds, so the copy goes after the condition.
 */
import { existsSync, readFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path, { join } from "node:path";
import ts = require("typescript");
import { resolveInsideRoot } from "../context.js";
import { assertInDesignerScope } from "../designer-scope.js";
import { draftImportResolver } from "../draft-imports.js";
import { importedFile, importsOf } from "../library.js";
import { commitSource, readResolved, resolveSource } from "../source-resolve.js";
import type { Clip, ClipCode, ClipItem, ClipName } from "./copy.js";
import { buildFileDiff, type FileDiff } from "./diff.js";
import { bareSpecifier, importEdits, importSpecifier, importStatementEdit, isDefaultExport } from "./insert.js";
import { eolOf, indentOf, indentUnit, inList, isBroken, isJsx, type JsxNode, lineStart, onlyElement, ownLines, parse, VOID_TAGS } from "./jsx-text.js";
import { declaredBy, declares } from "./names.js";
import { findJsxElement } from "./text.js";

export type PasteRefusal = "empty" | "invalid" | "not-found" | "list" | "data" | "private" | "name-clash" | "missing";

/** Thrown when a paste can't be written. Nothing was. */
export class PasteError extends Error {
  readonly reason: PasteRefusal;
  constructor(reason: PasteRefusal, message: string) {
    super(message);
    this.name = "PasteError";
    this.reason = reason;
  }
}

/** What the page says of the place (`inspa:drawn`). */
export interface PasteHints {
  /** Nothing goes inside the target: it is a button, a link, a picture. */
  leaf?: boolean;
  /** The target sits in a line of text, where only a space keeps the next element off it. */
  inline?: boolean;
  /** The same for something at its end. */
  inlineInside?: boolean;
}

export interface PasteResult {
  file: string;
  /** Where each pasted element starts (`file:line:col`). */
  srcs: string[];
  tags: string[];
  where: "after" | "inside";
  targetTag: string;
  /** It went after the whole list the target is an item of. */
  afterList: boolean;
  /** It is in a list's item, so every item has it. */
  repeats: boolean;
  /** It shows what the copied one showed, and no longer follows the app's data. */
  still: boolean;
  /** Handlers left behind: what they did only the copied one's component knows. */
  lost: string[];
  diff: FileDiff;
}

/** Tags that stand beside their own kind, never in it. */
const ROWS = /^(td|th|tr|li|dt|dd|option|thead|tbody|tfoot)$/;

const tagOf = (el: JsxNode, sf: ts.SourceFile) => (ts.isJsxElement(el) ? el.openingElement : el).tagName.getText(sf);
const flat = (jsx: string) => jsx.replace(/\s+/g, " ").trim();

/** Whether a paste with `el` selected goes into it. */
function goesInside(el: JsxNode, sf: ts.SourceFile, items: readonly ClipItem[], hints: PasteHints): boolean {
  const tag = tagOf(el, sf);
  if (hints.leaf || VOID_TAGS.has(tag)) return false;
  // As a copy of it would be: without the `key` and `ref` that are its own.
  let own = el.getText(sf);
  for (const a of (ts.isJsxElement(el) ? el.openingElement : el).attributes.properties)
    if (ts.isJsxAttribute(a) && /^(key|ref)$/.test(a.name.getText(sf))) own = own.replace(a.getFullText(sf), "");
  own = flat(own);
  if (items.some((i) => (i.tag === tag && (/^[^a-z]/.test(tag) || ROWS.test(tag))) || flat(i.jsx) === own || (i.still && flat(i.still.jsx) === own)))
    return false;
  if (ts.isJsxSelfClosingElement(el)) return /^[a-z]/.test(tag);
  const kids = el.children.filter((c) => !(ts.isJsxText(c) && c.containsOnlyTriviaWhiteSpaces) && !(ts.isJsxExpression(c) && !c.expression));
  if (!kids.length) return /^[a-z]/.test(tag);
  // It holds elements, or draws them from an expression that has some.
  const holds = (n: ts.Node): boolean => isJsx(n) || ts.isJsxFragment(n) || !!ts.forEachChild(n, (c) => holds(c) || undefined);
  return kids.some(holds);
}

/**
 * The node a sibling of `el` goes after: itself, or the whole `{…}` round it when a list or a condition draws it. Null: it is
 * all its component returns, or a prop's value, and stands alone.
 */
function besideOf(el: JsxNode): ts.Node | null {
  const inJsx = (n: ts.Node) => ts.isJsxElement(n.parent) || ts.isJsxFragment(n.parent);
  if (inJsx(el)) return el;
  for (let n: ts.Node = el.parent; n && !ts.isSourceFile(n); n = n.parent) {
    if (ts.isJsxExpression(n)) return inJsx(n) ? n : null;
    // A function that is no list's callback is called from elsewhere: its result has no place here.
    if (ts.isFunctionLike(n) && !(ts.isCallExpression(n.parent) && /(\.|^)(map|flatMap|from)$/.test(n.parent.expression.getText()))) return null;
  }
  return null;
}

/** `jsx` with its later lines at `indent`. */
const at = (jsx: string, indent: string, eol: string) =>
  jsx
    .split("\n")
    .map((l, i) => (i && l.trim() ? indent + l : l))
    .join(eol);

const SPACE = '{" "}';
/** Alone on its line, but for the space that keeps the next element off it. */
const SPACED = /^[ \t]*\{" "\}[ \t]*(?=\r?\n)/;

export interface Placed {
  code: string;
  /** Where each element starts in `code`, 1-based. */
  at: Array<{ line: number; column: number }>;
  still: boolean;
  lost: string[];
  tags: string[];
  where: "after" | "inside";
  targetTag: string;
  afterList: boolean;
  repeats: boolean;
}

/**
 * Pastes `clip` at the element at `target`. `importsFor` gives the edits that make `names`, from `from`'s top, known in
 * this file.
 */
export function rewriteJsxPaste(
  code: string,
  file: string,
  target: { line: number; column: number },
  clip: Clip,
  hints: PasteHints,
  importsFor: (sf: ts.SourceFile, items: ReadonlyArray<{ item: ClipItem; code: ClipCode }>) => Array<{ at: number; text: string }>,
): Placed {
  if (!clip.items.length) throw new PasteError("empty", "Copy something first.");
  const sf = parse(code, file);
  const el = findJsxElement(sf, target.line, target.column);
  if (!el) throw new PasteError("not-found", "The page changed since. Reload it and try again.");
  const targetTag = tagOf(el, sf);
  const start = el.getStart(sf);
  const eol = eolOf(code);

  const inside = goesInside(el, sf, clip.items, hints);
  const beside = inside ? null : besideOf(el);
  if (!inside && !beside && inList(el))
    throw new PasteError("list", `${targetTag} is an item of a list that is all its component draws. Select where the list is used, then paste.`);

  // The code as written works only where every name in it means what it did.
  const node = inside && ts.isJsxElement(el) ? el.closingElement : (beside ?? el);
  let still = false;
  const lost = new Set<string>();
  const items = clip.items.map((item) => {
    if (Object.entries(item.uses).every(([n, by]) => item.file === file && declaredBy(node, n) === by)) return { item, code: item as ClipCode };
    if (!item.still) {
      const names = Object.keys(item.uses).slice(0, 3).join(", ");
      throw new PasteError("data", `This ${item.tag} needs ${names} from the component it was copied in, so it can only be pasted there.`);
    }
    still = true;
    for (const l of item.still.lost) lost.add(l);
    return { item, code: item.still };
  });
  const jsxs = items.map((i) => i.code.jsx);
  // A name of this component hides the import a copy needs.
  for (const i of items)
    for (const n of i.code.names)
      if (declaredBy(node, n.name) !== null) throw new PasteError("name-clash", `${n.name} means something else where you're pasting this ${i.item.tag}.`);

  /** The elements one after another, and where each starts in that text. */
  const block = (indent: string, spaced: boolean): { text: string; leads: number[] } => {
    let text = "";
    const leads = jsxs.map((jsx, i) => {
      if (i) text += `${spaced ? SPACE : ""}${eol}${indent}`;
      const lead = text.length;
      text += at(jsx, indent, eol);
      return lead;
    });
    return { text, leads };
  };
  /** Replaces [from, to) with `before`, the elements and `after`. */
  let put: { from: number; to: number; before: string; indent: string; spaced: boolean; after: string };

  if (inside) {
    const spaced = !!hints.inlineInside;
    if (ts.isJsxSelfClosingElement(el)) {
      const close = code.lastIndexOf("/>", el.end);
      const from = /[ \t]*$/.exec(code.slice(0, close))!.index;
      put = { from, to: el.end, before: ">", indent: indentOf(code, start) + indentUnit(code), spaced: false, after: `</${targetTag}>` };
    } else {
      const closing = el.closingElement.getStart(sf);
      const kids = el.children.filter((c) => !(ts.isJsxText(c) && c.containsOnlyTriviaWhiteSpaces));
      const last = kids.at(-1);
      const indent = last ? indentOf(code, last.getStart(sf)) : indentOf(code, start) + indentUnit(code);
      const ownLine = /^[ \t]*$/.test(code.slice(lineStart(code, closing), closing)) && lineStart(code, closing) > start;
      if (ownLine) {
        const from = lineStart(code, closing);
        put = { from, to: from, before: `${spaced && last ? `${indent}${SPACE}${eol}` : ""}${indent}`, indent, spaced, after: eol };
      } else put = { from: closing, to: closing, before: spaced && last ? SPACE : "", indent, spaced, after: "" };
    }
  } else if (beside) {
    const from = beside.getStart(sf);
    const indent = indentOf(code, from);
    const spaced = !!hints.inline;
    const had = SPACED.exec(code.slice(beside.end));
    if (ownLines(code, from, had ? beside.end + had[0].length : beside.end)) {
      put = {
        from: beside.end,
        to: beside.end + (had?.[0].length ?? 0),
        before: `${had || spaced ? SPACE : ""}${eol}${indent}`,
        indent,
        spaced: spaced || !!had,
        after: had ? SPACE : "",
      };
    } else put = { from: beside.end, to: beside.end, before: spaced ? SPACE : "", indent, spaced, after: "" };
  } else {
    // All a component returns, or a prop's value (`actions={<Button/>}`): the two go in a fragment.
    const own = ownLines(code, start, el.end);
    const indent = indentOf(code, start);
    const was = code.slice(start, el.end);
    const spaced = !!hints.inline;
    put = own
      ? { from: start, to: el.end, before: `<>${eol}${indent}${was}${spaced ? SPACE : ""}${eol}${indent}`, indent, spaced, after: `${eol}${indent}</>` }
      : { from: start, to: el.end, before: `<>${was}${spaced ? SPACE : ""}`, indent, spaced, after: "</>" };
  }

  const b = block(put.indent, put.spaced);
  let next = code.slice(0, put.from) + put.before + b.text + put.after + code.slice(put.to);
  let leads = b.leads.map((l) => put.from + put.before.length + l);
  const edits = importsFor(sf, items);
  if (edits.some((e) => e.at > put.from)) throw new PasteError("invalid", "That place is before the file's imports.");
  for (const e of edits.map((e, i) => ({ ...e, i })).sort((a, b) => b.at - a.at || b.i - a.i)) {
    next = next.slice(0, e.at) + e.text + next.slice(e.at);
    leads = leads.map((l) => l + e.text.length);
  }
  if (isBroken(parse(next, file)) && !isBroken(sf)) throw new PasteError("invalid", "Inspa can't paste that here.");
  return {
    code: next,
    at: leads.map((l) => {
      const before = next.slice(0, l);
      return { line: before.split("\n").length, column: l - before.lastIndexOf("\n") };
    }),
    still,
    lost: [...lost],
    tags: items.map((i) => i.item.tag),
    where: inside ? "inside" : "after",
    targetTag,
    afterList: !!beside && beside !== el && inList(el),
    repeats: repeated(inside ? el : (beside ?? el)),
  };
}

/** Whether a list draws `n` once for each of its items. */
function repeated(n: ts.Node): boolean {
  for (let p = n; p && !ts.isSourceFile(p); p = p.parent) if (isJsx(p) && inList(p)) return true;
  return false;
}

/** The edits that make every name the pasted code uses known in `file`. */
function clipImports(root: string, code: string, file: string, sf: ts.SourceFile, items: ReadonlyArray<{ item: ClipItem; code: ClipCode }>) {
  const resolve = draftImportResolver(root);
  const here = importsOf(sf);
  const inProject = (spec: string, from: string): string | undefined => {
    const f = importedFile(root, resolve, spec, from);
    if (f) return f;
    return spec.startsWith(".") ? path.posix.join(path.posix.dirname(from), spec) : undefined;
  };
  /** `spec`, written in `from`, as this file writes it. */
  const moved = (spec: string, from: string): string => {
    if (!spec.startsWith(".") || path.posix.dirname(from) === path.posix.dirname(file)) return spec;
    const rel = path.posix.relative(path.posix.dirname(file), path.posix.join(path.posix.dirname(from), spec));
    return rel.startsWith(".") ? rel : `./${rel}`;
  };
  const named = new Map<string, string[]>();
  const edits: Array<{ at: number; text: string }> = [];
  const done = new Set<string>();
  const css = new Set<string>();

  for (const { item, code: c } of items) {
    for (const n of c.names) {
      if (done.has(n.name)) continue;
      done.add(n.name);
      const mine = here.get(n.name);
      if (item.file === file && (mine || declares(sf, n.name))) continue;
      const clash = () =>
        new PasteError("name-clash", `${path.posix.basename(file)} already has another ${n.name}, so this ${item.tag} can't be pasted there.`);
      if (declares(sf, n.name)) {
        // The component's own file: it is the one the copy imported.
        if (n.from && inProject(n.from, item.file) === file) continue;
        throw clash();
      }
      const from = sourceOf(n, item);
      if (mine) {
        const [a, b] = [inProject(mine.spec, file), n.from ? inProject(n.from, item.file) : item.file];
        const same = a && b ? a === b || barrel(a, b) || barrel(b, a) : bareSpecifier(mine.spec) === bareSpecifier(from.spec);
        if (same && !mine.typeOnly) continue;
        throw clash();
      }
      if (from.imported === "default") edits.push(importStatementEdit(code, sf, { name: n.name, from: from.spec, default: true }));
      else if (from.imported === "*") edits.push(importStatementEdit(code, sf, { name: `* as ${n.name}`, from: from.spec, default: true }));
      else named.set(from.spec, [...(named.get(from.spec) ?? []), from.imported === n.name ? n.name : `${from.imported} as ${n.name}`]);
    }
    if (item.file !== file) for (const spec of item.css) css.add(moved(spec, item.file));
  }
  edits.push(
    ...importEdits(
      code,
      sf,
      file,
      [...named].map(([from, names]) => ({ names, from })),
    ),
  );
  const has = new Set(sf.statements.flatMap((st) => (ts.isImportDeclaration(st) && ts.isStringLiteral(st.moduleSpecifier) ? [st.moduleSpecifier.text] : [])));
  for (const spec of css) {
    if (has.has(spec)) continue;
    const e = importStatementEdit(code, sf, { name: "x", from: spec });
    edits.push({ ...e, text: e.text.replace("{ x } from ", "") });
  }
  return edits;

  function sourceOf(n: ClipName, item: ClipItem): { spec: string; imported: string } {
    if (n.from) return { spec: moved(n.from, item.file), imported: n.imported ?? n.name };
    // The copied one's file declares it: this file imports it from there, when it is shared.
    const theirs = readFileSync(resolveInsideRoot(root, item.file), "utf8");
    if (isDefaultExport(theirs, item.file, n.name)) return { spec: importSpecifier(code, file, item.file, root), imported: "default" };
    if (!exports(parse(theirs, item.file), n.name))
      throw new PasteError("private", `This ${item.tag} uses ${n.name}, which only ${path.posix.basename(item.file)} has, so it can only be pasted in there.`);
    return { spec: importSpecifier(code, file, item.file, root), imported: n.name };
  }
}

/** `a` is an index file that passes on what `b`, in its folder, has. */
const barrel = (a: string, b: string) => /(^|\/)index\.\w+$/.test(a) && b.startsWith(`${path.posix.dirname(a)}/`);

function exports(sf: ts.SourceFile, name: string): boolean {
  return sf.statements.some((st) => {
    if (ts.isExportDeclaration(st) && !st.moduleSpecifier && st.exportClause && ts.isNamedExports(st.exportClause))
      return st.exportClause.elements.some((e) => e.name.text === name && !e.propertyName);
    const mods = ts.canHaveModifiers(st) ? (ts.getModifiers(st) ?? []) : [];
    if (!mods.some((m) => m.kind === ts.SyntaxKind.ExportKeyword)) return false;
    if (ts.isVariableStatement(st)) return st.declarationList.declarations.some((d) => ts.isIdentifier(d.name) && d.name.text === name);
    return (ts.isFunctionDeclaration(st) || ts.isClassDeclaration(st) || ts.isEnumDeclaration(st)) && st.name?.text === name;
  });
}

/** Pastes `clip` at the element at `target` on disk, as one edit of its file. */
export async function pasteJsxElements(root: string, opts: { target: string; clip: Clip; hints?: PasteHints }): Promise<PasteResult> {
  for (const i of opts.clip.items)
    for (const c of [i, ...(i.still ? [i.still] : [])]) if (!onlyElement(c.jsx)) throw new PasteError("invalid", "Inspa can't paste that. Copy it again.");
  let loc;
  let code: string;
  try {
    loc = resolveSource(root, opts.target);
    code = await readResolved(loc);
  } catch (e) {
    throw new PasteError("not-found", (e as Error).message);
  }
  const { file, abs } = loc;
  for (const i of opts.clip.items)
    if (i.file !== file && !existsSync(resolveInsideRoot(root, i.file)))
      throw new PasteError("missing", `This ${i.tag} was copied from another project, so it can't be pasted here.`);
  const r = rewriteJsxPaste(code, file, { line: loc.line, column: loc.column ?? 1 }, opts.clip, opts.hints ?? {}, (sf, items) =>
    clipImports(root, code, file, sf, items),
  );
  assertInDesignerScope(root, [abs]);
  commitSource(loc, r.code);
  const dir = await mkdtemp(join(tmpdir(), "inspa-paste-diff-"));
  let diff: FileDiff;
  try {
    diff = await buildFileDiff(dir, file, Buffer.from(code), Buffer.from(r.code));
  } catch {
    diff = { file, status: "modified", diff: "", added: 0, removed: 0 };
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => undefined);
  }
  const { code: _, at: places, ...said } = r;
  return { file, srcs: places.map((p) => `${file}:${p.line}:${p.column}`), ...said, diff };
}

const plural = (tags: readonly string[]) => (tags.length === 1 ? `<${tags[0]}>` : `${tags.length} elements`);

/** The step's line in History: `Pasted <Badge> after <Badge>`. */
export function pasteStepPrompt(r: Pick<PasteResult, "tags" | "where" | "targetTag" | "afterList">): string {
  return `Pasted ${plural(r.tags)} ${r.where === "inside" ? "in" : "after"} ${r.afterList ? `the list of <${r.targetTag}>` : `<${r.targetTag}>`}`;
}

/** What happened, for the person who pasted. */
export function pasteMessage(r: PasteResult): string {
  const what = r.tags.length === 1 ? r.tags[0]! : `${r.tags.length} elements`;
  const said = [`Pasted ${what}${r.afterList ? " after the list" : ""}${r.repeats ? ", in every item of the list" : ""}.`];
  if (r.still) said.push(`${r.tags.length === 1 ? "It keeps" : "They keep"} the words you copied and won't change with your data.`);
  if (r.lost.length) said.push(`${r.lost.some((l) => /click/i.test(l)) ? "What a click did" : "What it did when used"} wasn't copied.`);
  return said.length === 1 ? said[0]!.replace(/\.$/, "") : said.join(" ");
}
