/**
 * Tailwind classes that a component puts together in code, changed without an agent: every place the element's classes are
 * always written is looked at, and the one that sets the property is the one that changes.
 *
 *   twMerge(clsx("rounded px-3", className))            the string inside both calls
 *   `btn ${size} text-sm`                               the words of the template
 *   cn(buttonVariants({ variant, size, className }))    the `cva` base, or the variant the picked use has
 *
 * Where none sets it, the class goes beside them. Where a class can't be seen from here that may set it too, the new one is
 * marked important, so it is sure to show.
 */
import ts = require("typescript");
import { important, planChange, rewriteClassList, type ClassChange } from "../tailwind/classes.js";
import type { TailwindTheme } from "../tailwind/theme.js";
import { attrNamed, componentAround, openAt, valueOf, withClass } from "./class-path.js";
import { scriptKind } from "./style-values.js";

const JOINERS = /^(?:cn|clsx|cx|classnames|classNames|twMerge|twJoin)$/;
const MERGERS = /^(?:cn|twMerge)$/;

interface Piece {
  /** The words, without their quotes. */
  start: number;
  end: number;
  /** Half a class next to `${`, which is no class of its own. */
  glued: { head: boolean; tail: boolean };
  quote: string;
  /** Part of a `cva`: every use with the same variant has it. */
  variant: boolean;
}

interface Written {
  pieces: Piece[];
  /** Something else gives it classes too: a condition, a prop, another file. */
  unseen: boolean;
  /** Of two classes for one property, the later one is kept. */
  merges: boolean;
}

export interface PieceOptions {
  /** The prop that holds the classes. */
  attr?: string;
  width?: number;
  inside?: string;
  /** The props of the picked use (`variant: "outline"`): which of a component's variants it is. */
  variants?: Readonly<Record<string, string>>;
  /** The project has tailwind-merge, so `cn()` settles two classes of one kind. */
  twMerge: boolean;
}

export interface PiecesRewrite {
  code: string;
  tag: string;
  before: string;
  after: string;
  added: string[];
  removed: string[];
  offSystem: string[];
}

function piecesOf(sf: ts.SourceFile, from: ts.Expression, options: PieceOptions): Written {
  const out: Written = { pieces: [], unseen: false, merges: false };
  const around = componentAround(from);
  const consts = (name: string): ts.Expression | undefined => {
    let found: ts.Expression | undefined;
    const visit = (n: ts.Node): void => {
      if (found) return;
      if (ts.isVariableDeclaration(n) && ts.isIdentifier(n.name) && n.name.text === name) found = n.initializer;
      else if (ts.isFunctionLike(n) && n !== around?.fn) return;
      else ts.forEachChild(n, visit);
    };
    if (around?.fn.body) visit(around.fn.body);
    if (!found) sf.statements.forEach((s) => ts.isVariableStatement(s) && visit(s));
    return found;
  };
  const text = (n: ts.StringLiteral | ts.NoSubstitutionTemplateLiteral, variant = false) =>
    out.pieces.push({ start: n.getStart(sf) + 1, end: n.end - 1, glued: { head: false, tail: false }, quote: sf.text[n.getStart(sf)]!, variant });
  const seen = new Set<ts.Node>();
  const visit = (e: ts.Expression | undefined, variant = false): void => {
    if (!e || seen.has(e)) return;
    seen.add(e);
    if (ts.isStringLiteral(e) || ts.isNoSubstitutionTemplateLiteral(e)) return void text(e, variant);
    if (ts.isParenthesizedExpression(e) || ts.isAsExpression(e)) return visit(e.expression, variant);
    if (ts.isArrayLiteralExpression(e)) return e.elements.forEach((x) => visit(x, variant));
    if (ts.isTemplateExpression(e)) {
      const chunks = [e.head, ...e.templateSpans.map((s) => s.literal)];
      chunks.forEach((c, i) => {
        const start = c.getStart(sf) + 1;
        const end = c.end - (i === chunks.length - 1 ? 1 : 2);
        const words = sf.text.slice(start, end);
        out.pieces.push({ start, end, glued: { head: i > 0 && /^\S/.test(words), tail: i < chunks.length - 1 && /\S$/.test(words) }, quote: "`", variant });
      });
      return e.templateSpans.forEach((s) => visit(s.expression, variant));
    }
    // What each use passes in is that use's own: it is meant to win.
    if (/(?:^|\.)\w*[cC]lass(?:Name)?$/.test(e.getText(sf)) && !(ts.isIdentifier(e) && consts(e.text))) return;
    if (ts.isBinaryExpression(e) && /^(?:\?\?|\|\|)$/.test(e.operatorToken.getText(sf))) {
      visit(e.left, variant);
      return visit(e.right, variant);
    }
    if (ts.isIdentifier(e)) {
      const value = consts(e.text);
      return value ? visit(value, variant) : void (out.unseen = true);
    }
    if (ts.isCallExpression(e)) {
      const f = e.expression;
      if (ts.isPropertyAccessExpression(f) && /^(?:join|filter|trim)$/.test(f.name.text)) return visit(f.expression, variant);
      const name = f.getText(sf);
      if (JOINERS.test(name)) {
        if (options.twMerge && MERGERS.test(name)) out.merges = true;
        return e.arguments.forEach((x) => visit(x, variant));
      }
      const made = ts.isIdentifier(f) ? consts(f.text) : undefined;
      if (made && ts.isCallExpression(made) && /^(?:cva|tv)$/.test(made.expression.getText(sf))) return variantsOf(made, e);
    }
    out.unseen = true;
  };
  /** The base of a `cva`, and the classes of each variant the use has. */
  const variantsOf = (made: ts.CallExpression, call: ts.CallExpression): void => {
    const object = (n: ts.Node | undefined) => (n && ts.isObjectLiteralExpression(n) ? n : undefined);
    const member = (o: ts.ObjectLiteralExpression | undefined, key: string) => {
      const p = o?.properties.find((x) => ts.isPropertyAssignment(x) && x.name.getText(sf).replace(/["']/g, "") === key);
      return p && ts.isPropertyAssignment(p) ? p.initializer : undefined;
    };
    const slots = made.expression.getText(sf) === "tv";
    const config = object(slots ? made.arguments[0] : made.arguments[1]);
    visit(slots ? member(config, "base") : made.arguments[0], true);
    const passed = object(call.arguments[0]);
    const defaults = object(member(config, "defaultVariants"));
    for (const group of object(member(config, "variants"))?.properties ?? []) {
      if (!ts.isPropertyAssignment(group)) continue;
      const key = group.name.getText(sf).replace(/["']/g, "");
      const fixed = member(passed, key);
      const own = defaults && member(defaults, key);
      const value = fixed && ts.isStringLiteral(fixed) ? fixed.text : (options.variants?.[key] ?? (own && ts.isStringLiteral(own) ? own.text : undefined));
      if (value === undefined) out.unseen = true;
      else visit(member(object(group.initializer), value), true);
    }
  };
  visit(from);
  return out;
}

/** A piece's whole words. */
function wordsOf(code: string, p: Piece): { list: string; lead: string; trail: string } {
  let text = code.slice(p.start, p.end);
  let lead = /^\s*/.exec(text)![0];
  let trail = /\s*$/.exec(text)![0];
  if (p.glued.head) lead = /^\S+\s*/.exec(text)?.[0] ?? "";
  if (p.glued.tail) trail = /(?:^|\s+)\S+$/.exec(text)?.[0] ?? "";
  if (lead.length + trail.length > text.length) trail = "";
  text = text.slice(lead.length, text.length - trail.length);
  return { list: text, lead, trail };
}

/** The words always written for the element, wherever its classes come from in its file. */
export function classWords(sf: ts.SourceFile, e: ts.Expression | undefined, options: PieceOptions): { words: string[]; unseen: boolean; merges: boolean } {
  if (!e) return { words: [], unseen: false, merges: false };
  const { pieces, unseen, merges } = piecesOf(sf, e, options);
  return { words: pieces.flatMap((p) => wordsOf(sf.text, p).list.split(/\s+/).filter(Boolean)), unseen, merges };
}

/** The file with `changes` made where the element's classes are written; null when it has none here. */
export function rewritePieces(
  code: string,
  file: string,
  line: number,
  column: number,
  changes: readonly ClassChange[],
  theme: TailwindTheme,
  options: PieceOptions,
): PiecesRewrite | { error: string } | null {
  const sf = ts.createSourceFile(file, code, ts.ScriptTarget.Latest, true, scriptKind(file));
  const open = openAt(sf, line, column);
  if (!open) return null;
  const name = options.attr ?? "className";
  const attr = open.attributes.properties.find(
    (p): p is ts.JsxAttribute => ts.isJsxAttribute(p) && (p.name.getText(sf) === name || (name === "className" && p.name.getText(sf) === "class")),
  );
  const init = attr?.initializer;
  const expr = init && ts.isJsxExpression(init) ? init.expression : (init as ts.Expression | undefined);
  if (!attr || !expr) return null;
  const { pieces, unseen, merges } = piecesOf(sf, expr, options);
  const texts = pieces.map((p) => wordsOf(code, p));
  const before = texts
    .map((t) => t.list)
    .filter(Boolean)
    .join(" ");
  const added: string[] = [];
  const removed: string[] = [];
  const offSystem: string[] = [];
  const beside: string[] = [];
  for (const change of changes) {
    const plan = planChange(change, theme);
    if (!plan) return { error: `Tailwind has no utility for \`${change.prop}: ${change.value}\` that Inspa can write.` };
    let done = false;
    for (let i = pieces.length - 1; i >= 0 && !done; i--) {
      const r = rewriteClassList(texts[i]!.list, [change], theme, options.width, options.inside);
      if (!r.ok || !r.removed.length) continue;
      texts[i]!.list = r.classes;
      added.push(...r.added);
      removed.push(...r.removed);
      offSystem.push(...r.offSystem);
      done = true;
    }
    if (
      done ||
      texts.some((t) =>
        plan.add.every((c) => `${change.state ? `${change.state}:` : ""}${c}` && t.list.split(/\s+/).includes(change.state ? `${change.state}:${c}` : c)),
      )
    )
      continue;
    const r = rewriteClassList("", [change], theme, options.width, options.inside);
    if (!r.ok) return { error: r.error };
    const fresh = unseen && !merges ? r.added.map((c) => important(c, theme.version)) : r.added;
    beside.push(...fresh);
    added.push(...fresh);
    offSystem.push(...r.offSystem);
  }
  if (!added.length && !removed.length) return { code, tag: open.tagName.getText(sf), before, after: before, added, removed, offSystem };
  // Beside the last of the element's own words, else added to what the code works out.
  const own = beside.length ? pieces.map((p) => !p.variant && p.quote !== "`" && p.end > expr.getStart(sf) && p.start < expr.end).lastIndexOf(true) : -1;
  if (own >= 0) texts[own]!.list = [texts[own]!.list, ...beside].filter(Boolean).join(" ");
  const quote = code.includes("className='") ? "'" : '"';
  let out = code;
  const splices = pieces.map((p, i) => ({ start: p.start, end: p.end, text: `${texts[i]!.lead}${texts[i]!.list}${texts[i]!.trail}` }));
  if (beside.length && own < 0) {
    const classes = beside.join(" ");
    if (ts.isTemplateExpression(expr)) {
      const last = splices.findIndex((s) => s.end === expr.end - 1);
      splices[last]!.text += `${/\s$/.test(splices[last]!.text) ? "" : " "}${classes}`;
    } else {
      // The pieces are changed first: `withClass` writes the expression as it is after them.
      for (const s of splices.sort((a, b) => b.start - a.start)) out = out.slice(0, s.start) + s.text + out.slice(s.end);
      const grown = splices.reduce((n, s) => (s.end <= expr.getStart(sf) ? n + s.text.length - (s.end - s.start) : n), 0);
      const at = expr.getStart(sf) + grown;
      const again = ts.createSourceFile(file, out, ts.ScriptTarget.Latest, true, scriptKind(file));
      const now = findExpression(again, at);
      if (!now) return null;
      out = out.slice(0, now.getStart(again)) + withClass(again, now, `${quote}${classes}${quote}`, false) + out.slice(now.end);
      return { code: out, tag: open.tagName.getText(sf), before, after: [before, classes].filter(Boolean).join(" "), added, removed, offSystem };
    }
  }
  for (const s of splices.sort((a, b) => b.start - a.start)) out = out.slice(0, s.start) + s.text + out.slice(s.end);
  return {
    code: out,
    tag: open.tagName.getText(sf),
    before,
    after: texts
      .map((t) => t.list)
      .filter(Boolean)
      .join(" "),
    added,
    removed,
    offSystem,
  };
}

/** The value of the JSX attribute that starts at `at`. */
function findExpression(sf: ts.SourceFile, at: number): ts.Expression | undefined {
  let found: ts.Expression | undefined;
  const visit = (n: ts.Node): void => {
    if (found || at < n.getStart(sf) || at >= n.end) return;
    if (ts.isJsxExpression(n) && n.expression?.getStart(sf) === at) found = n.expression;
    else ts.forEachChild(n, visit);
  };
  visit(sf);
  return found;
}

/** The static values a use gives its component's props: `<Button variant="outline">`. */
export function givenProps(sf: ts.SourceFile, line: number, column: number): Record<string, string> {
  const out: Record<string, string> = {};
  for (const p of openAt(sf, line, column)?.attributes.properties ?? []) {
    if (!ts.isJsxAttribute(p) || !p.initializer) continue;
    const v = ts.isJsxExpression(p.initializer) ? p.initializer.expression : p.initializer;
    if (v && (ts.isStringLiteral(v) || ts.isNoSubstitutionTemplateLiteral(v))) out[p.name.getText(sf)] = v.text;
  }
  return out;
}

/**
 * The classes the element has whatever the code works out, and those the picked use's props decide: `btn--${variant}` is
 * `btn--primary` on `<Button variant="primary">`, or on one that leaves it to the component's default.
 */
export function classesFor(code: string, file: string, line: number, column: number, given: Readonly<Record<string, string>>): string[] {
  const sf = ts.createSourceFile(file, code, ts.ScriptTarget.Latest, true, scriptKind(file));
  const open = openAt(sf, line, column);
  const attr = open && attrNamed(open, "className");
  const around = open && componentAround(open);
  const value = attr ? valueOf(attr) : undefined;
  if (!value || !around) return [];
  const { words } = classWords(sf, value, { twMerge: false, variants: given });
  const props = around.fn.parameters[0]?.name;
  const valueNamed = (e: ts.Expression): string | undefined => {
    if (ts.isPropertyAccessExpression(e)) return given[e.name.text];
    if (!ts.isIdentifier(e)) return undefined;
    // Among the parameters, or taken out of `props` in the body.
    const bindings: ts.BindingElement[] = [];
    const visit = (n: ts.Node): void => {
      if (ts.isBindingElement(n) && ts.isIdentifier(n.name) && n.name.text === e.text) bindings.push(n);
      ts.forEachChild(n, visit);
    };
    if (props) visit(props);
    if (around.fn.body) visit(around.fn.body);
    const el = bindings[0];
    if (!el) return undefined;
    const init = el.initializer && ts.isStringLiteral(el.initializer) ? el.initializer.text : undefined;
    return given[(el.propertyName ?? el.name).getText(sf)] ?? init;
  };
  const visit = (n: ts.Node): void => {
    if (ts.isTemplateExpression(n)) {
      let text: string | undefined = n.head.text;
      for (const s of n.templateSpans) {
        const v = valueNamed(s.expression);
        text += `${v ?? "\u0000"}${s.literal.text}`;
      }
      words.push(...text.split(/\s+/).filter((w) => w && !w.includes("\u0000")));
    }
    ts.forEachChild(n, visit);
  };
  visit(value);
  if (ts.isIdentifier(value) || !words.length) {
    const consts = (n: ts.Node): void => {
      if (ts.isVariableDeclaration(n) && ts.isIdentifier(n.name) && n.name.text === value.getText(sf) && n.initializer) visit(n.initializer);
      ts.forEachChild(n, consts);
    };
    if (around.fn.body) consts(around.fn.body);
  }
  return [...new Set(words)].filter((w) => /^-?[_a-zA-Z][\w-]*$/.test(w));
}
