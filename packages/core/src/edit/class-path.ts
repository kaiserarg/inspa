/**
 * How one use of a component gives an element inside it a class or a style of its own, with no agent.
 *
 *   <h3 className="text-sm">{title}</h3>     in StatCard, which takes no class
 *     → <h3 className={`text-sm ${titleClassName ?? ""}`}>, and `titleClassName?: string` among StatCard's props
 *
 * A component that already hands one on (`cn("…", className)`, `{...props}`, `{ …, ...style }`) is left as it is. Every other
 * use looks the same afterwards: the new prop is optional, and nothing passes it yet.
 */
import ts = require("typescript");
import type { ResolvedSource } from "../source-resolve.js";
import { scriptKind } from "./style-values.js";
import { findJsxElement } from "./text.js";

export type PassKind = "class" | "style";

/** The prop that reaches the element. `merges`: of two Tailwind classes for one property, the one passed in wins. */
export interface PassedOn {
  prop: string;
  merges: boolean;
}

/** A file being edited: places named in the text it was read with still lead to the same code after each change. */
export class EditedFile {
  code: string;
  private readonly moves: Array<{ start: number; end: number; delta: number }> = [];
  constructor(
    readonly source: ResolvedSource,
    readonly before: string,
  ) {
    this.code = before;
  }

  parse(): ts.SourceFile {
    return ts.createSourceFile(this.source.file, this.code, ts.ScriptTarget.Latest, true, scriptKind(this.source.file));
  }

  /** Where `line:column` of the text as it was read is now. */
  now(line: number, column: number): { line: number; column: number } {
    let at = -1;
    for (let n = 1; n < line; n++) at = this.before.indexOf("\n", at + 1);
    at += column;
    for (const m of this.moves) if (at >= m.end) at += m.delta;
    const head = this.code.slice(0, at);
    return { line: head.split("\n").length, column: at - head.lastIndexOf("\n") };
  }

  splice(all: ReadonlyArray<{ start: number; end: number; text: string }>): void {
    for (const s of [...all].sort((a, b) => b.start - a.start || b.end - a.end)) {
      this.code = this.code.slice(0, s.start) + s.text + this.code.slice(s.end);
      this.moves.push({ start: s.start, end: s.end, delta: s.text.length - (s.end - s.start) });
    }
  }

  /** The whole text after an edit that changed one stretch of it. */
  replace(next: string): void {
    const was = this.code;
    let a = 0;
    while (a < was.length && a < next.length && was[a] === next[a]) a++;
    let b = 0;
    while (b < was.length - a && b < next.length - a && was[was.length - 1 - b] === next[next.length - 1 - b]) b++;
    this.splice([{ start: a, end: was.length - b, text: next.slice(a, next.length - b) }]);
  }
}

type Fn = ts.FunctionDeclaration | ts.FunctionExpression | ts.ArrowFunction;
type Open = ts.JsxOpeningElement | ts.JsxSelfClosingElement;
type Splice = { start: number; end: number; text: string };

const isFn = (n: ts.Node): n is Fn => ts.isFunctionDeclaration(n) || ts.isFunctionExpression(n) || ts.isArrowFunction(n);

/** What a component's function is declared as: the `const` it is given to, through `memo()` and `forwardRef()`. */
function declared(fn: Fn): { name: string; wrap?: ts.CallExpression; decl?: ts.VariableDeclaration } | null {
  if (ts.isFunctionDeclaration(fn)) {
    const main = fn.modifiers?.some((m) => m.kind === ts.SyntaxKind.DefaultKeyword);
    return fn.name || main ? { name: fn.name?.text ?? "Default" } : null;
  }
  let up: ts.Node = fn.parent;
  let wrap: ts.CallExpression | undefined;
  while (ts.isParenthesizedExpression(up) || (ts.isCallExpression(up) && /(?:^|\.)(?:memo|forwardRef|observer)$/.test(up.expression.getText()))) {
    if (ts.isCallExpression(up)) wrap ??= up;
    up = up.parent;
  }
  if (ts.isVariableDeclaration(up) && ts.isIdentifier(up.name)) return { name: up.name.text, decl: up, ...(wrap ? { wrap } : {}) };
  if (ts.isExportAssignment(up)) return { name: fn.name?.text ?? "Default", ...(wrap ? { wrap } : {}) };
  return null;
}

/** The function of the component whose JSX `node` is: past the callbacks and helpers inside it. */
export function componentAround(node: ts.Node): { fn: Fn; name: string; wrap?: ts.CallExpression; decl?: ts.VariableDeclaration } | null {
  for (let p: ts.Node | undefined = node.parent; p; p = p.parent) {
    if (!isFn(p)) continue;
    const d = declared(p);
    if (d && /^[A-Z]/.test(d.name)) return { fn: p, ...d };
  }
  return null;
}

export function openAt(sf: ts.SourceFile, line: number, column: number): Open | null {
  const el = findJsxElement(sf, line, column);
  return el ? (ts.isJsxElement(el) ? el.openingElement : el) : null;
}

const PLAIN = { class: "className", style: "style" } as const;

export const attrNamed = (open: Open, name: string): ts.JsxAttribute | null =>
  open.attributes.properties.find(
    (p): p is ts.JsxAttribute => ts.isJsxAttribute(p) && (p.name.getText() === name || (name === "className" && p.name.getText() === "class")),
  ) ?? null;
export const valueOf = (attr: ts.JsxAttribute): ts.Expression | undefined =>
  attr.initializer && ts.isJsxExpression(attr.initializer) ? attr.initializer.expression : (attr.initializer as ts.Expression | undefined);

/** What names a prop inside the component: `className` taken out of the props, or `props.className`. */
function propNamed(fn: Fn, n: ts.Node): string | null {
  const first = fn.parameters[0]?.name;
  if (!first) return null;
  if (ts.isIdentifier(first)) return ts.isPropertyAccessExpression(n) && n.expression.getText() === first.text ? n.name.text : null;
  if (!ts.isIdentifier(n) || !ts.isObjectBindingPattern(first)) return null;
  const el = first.elements.find((e) => !e.dotDotDotToken && ts.isIdentifier(e.name) && e.name.text === n.text);
  return el ? (el.propertyName ?? el.name).getText() : null;
}

/** The prop of the component round it that `n` is, if it is one. */
export function propAt(n: ts.Node): string | null {
  const around = componentAround(n);
  return around && propNamed(around.fn, n);
}

/** `{...props}`, or the `{...rest}` that still holds `prop`. */
function handsOnAll(fn: Fn, e: ts.Expression, prop: string): boolean {
  const first = fn.parameters[0]?.name;
  if (!first || !ts.isIdentifier(e)) return false;
  if (ts.isIdentifier(first)) return first.text === e.text;
  if (!ts.isObjectBindingPattern(first)) return false;
  const rest = first.elements.find((x) => x.dotDotDotToken);
  return rest?.name.getText() === e.text && !first.elements.some((x) => !x.dotDotDotToken && (x.propertyName ?? x.name).getText() === prop);
}

/** The initializer of a `const` of the component's body. */
function constIn(fn: Fn, name: string): ts.Expression | undefined {
  let found: ts.Expression | undefined;
  const visit = (n: ts.Node): void => {
    if (found || (n !== fn && isFn(n))) return;
    if (ts.isVariableDeclaration(n) && ts.isIdentifier(n.name) && n.name.text === name) found = n.initializer;
    else ts.forEachChild(n, visit);
  };
  if (fn.body) visit(fn.body);
  return found;
}

const MERGERS = /^(?:cn|twMerge)$/;

/** The prop a class or style expression takes in on its way to the element, wherever it always does. */
function passedIn(fn: Fn, e: ts.Expression | undefined, kind: PassKind, merges: boolean, twMerge: boolean): PassedOn | null {
  if (!e) return null;
  const go = (x: ts.Expression | undefined, m = merges) => passedIn(fn, x, kind, m, twMerge);
  const some = (xs: readonly (ts.Expression | undefined)[], m = merges) => {
    for (const x of xs) {
      const r = go(x, m);
      if (r) return r;
    }
    return null;
  };
  const prop = propNamed(fn, e);
  if (prop) return (kind === "class" ? /class(?:name)?$/i : /style$/i).test(prop) ? { prop, merges } : null;
  if (ts.isIdentifier(e)) return go(constIn(fn, e.text));
  if (ts.isParenthesizedExpression(e) || ts.isAsExpression(e) || ts.isNonNullExpression(e)) return go(e.expression);
  if (ts.isObjectLiteralExpression(e))
    return some(
      e.properties.map((p) =>
        ts.isSpreadAssignment(p)
          ? p.expression
          : kind === "class" && ts.isShorthandPropertyAssignment(p) && /^class(?:Name)?$/.test(p.name.text)
            ? p.name
            : undefined,
      ),
    );
  if (kind === "style") return null;
  if (ts.isBinaryExpression(e) && /^(?:\?\?|\|\|)$/.test(e.operatorToken.getText())) return go(e.left);
  if (ts.isTemplateExpression(e))
    return some(
      e.templateSpans.map((s) => s.expression),
      false,
    );
  if (ts.isArrayLiteralExpression(e)) return some(e.elements);
  if (ts.isCallExpression(e)) {
    const f = e.expression;
    // `[…].filter(Boolean).join(" ")`
    if (ts.isPropertyAccessExpression(f) && /^(?:join|filter|trim|concat)$/.test(f.name.text))
      return some([f.expression, ...(f.name.text === "concat" ? e.arguments : [])]);
    return some(e.arguments, merges || (twMerge && MERGERS.test(f.getText())));
  }
  return null;
}

/** The prop with which one use already reaches the element at `line:column`; null when none does. */
export function passedOn(file: EditedFile, line: number, column: number, kind: PassKind, twMerge: boolean, attrName: string = PLAIN[kind]): PassedOn | null {
  const open = openAt(file.parse(), line, column);
  const around = open && componentAround(open);
  if (!open || !around) return null;
  const name = attrName;
  const attr = attrNamed(open, name);
  const after = open.attributes.properties.slice(attr ? open.attributes.properties.indexOf(attr) + 1 : 0);
  // Given after the element's own, it takes that one's place whole: only without one of its own is it added.
  const all = after.some((p) => ts.isJsxSpreadAttribute(p) && handsOnAll(around.fn, p.expression, name));
  if (all) return attr ? null : { prop: name, merges: false };
  return attr ? passedIn(around.fn, valueOf(attr), kind, false, twMerge) : null;
}

const TAG_WORDS: Readonly<Record<string, string>> = {
  p: "text",
  span: "label",
  a: "link",
  img: "image",
  svg: "icon",
  li: "item",
  ul: "list",
  ol: "list",
  td: "cell",
  th: "cell",
  tr: "row",
  div: "box",
  section: "box",
};

/** What the element is called among the props: `title` for `<h3>{title}</h3>`, else by its tag. */
function partWord(open: Open, fn: Fn): string {
  const el = open.parent;
  if (ts.isJsxElement(el)) {
    const inside = el.children.filter((c) => !(ts.isJsxText(c) && !c.text.trim()));
    const e = inside.length === 1 && ts.isJsxExpression(inside[0]!) ? inside[0].expression : undefined;
    const prop = e && propNamed(fn, e);
    if (prop && prop !== "children") return prop;
  }
  const tag = open.tagName.getText().split(".").pop()!;
  const word = /^h[1-6]$/.test(tag) ? "title" : (TAG_WORDS[tag] ?? tag);
  return (word[0]!.toLowerCase() + word.slice(1)).replace(/[^\w$]/g, "");
}

/** The first element the component draws: what a `className` given to the component is about. */
function isRoot(open: Open, fn: Fn): boolean {
  for (let p: ts.Node = ts.isJsxElement(open.parent) ? open.parent.parent : open.parent; p !== fn; p = p.parent) {
    if (ts.isJsxElement(p) || ts.isJsxFragment(p) || ts.isJsxAttribute(p) || (isFn(p) && p !== fn)) return false;
  }
  return true;
}

/** `name?: type` among the component's props, wherever its type is written; null when there is no place for it. */
function typeSplices(sf: ts.SourceFile, around: NonNullable<ReturnType<typeof componentAround>>, name: string, type: string): Splice[] | null {
  if (!/\.[cm]?tsx?$/.test(sf.fileName)) return [];
  const { fn, wrap, decl } = around;
  const param = fn.parameters[0];
  const given = param?.type ?? wrap?.typeArguments?.[1] ?? (decl?.type && ts.isTypeReferenceNode(decl.type) ? decl.type.typeArguments?.[0] : undefined);
  const member = `${name}?: ${type}`;
  if (!given) {
    // `FC` with no props of its own, or a parameter nobody gave a type.
    if (decl?.type && ts.isTypeReferenceNode(decl.type)) return [{ start: decl.type.end, end: decl.type.end, text: `<{ ${member} }>` }];
    return param ? [] : null;
  }
  const into = (members: ts.NodeArray<ts.TypeElement>, end: number): Splice[] => {
    if (members.some((m) => m.name?.getText() === name)) return [];
    const last = members.at(-1);
    if (!last) return [{ start: end - 1, end: end - 1, text: ` ${member} ` }];
    const text = last.getText();
    const lines = sf.text.slice(last.getFullStart(), last.getStart()).includes("\n");
    const mark = /[;,]$/.exec(text)?.[0];
    if (lines) {
      const indent = /[^\S\n]*$/.exec(sf.text.slice(0, last.getStart()))![0];
      return [{ start: last.end, end: last.end, text: `\n${indent}${member}${mark ?? ""}` }];
    }
    return [{ start: last.end, end: last.end, text: `${mark ? "" : ";"} ${member}${mark ?? ""}` }];
  };
  const own = (t: ts.TypeNode): Splice[] | null => {
    if (ts.isTypeLiteralNode(t)) return into(t.members, t.end);
    if (ts.isIntersectionTypeNode(t)) {
      for (const x of t.types) {
        const r = own(x);
        if (r) return r;
      }
    }
    if (ts.isTypeReferenceNode(t) && ts.isIdentifier(t.typeName)) {
      const id = t.typeName.text;
      for (const s of sf.statements) {
        if (ts.isInterfaceDeclaration(s) && s.name.text === id) return into(s.members, s.end);
        if (ts.isTypeAliasDeclaration(s) && s.name.text === id) return own(s.type);
      }
    }
    return null;
  };
  // React's own props of a tag have both already.
  if (/^(?:className|style)$/.test(name) && /ComponentProps|HTMLAttributes|HTMLProps|SVGProps|SVGAttributes/.test(given.getText())) return [];
  const found = own(given);
  if (found) return found;
  const simple = ts.isTypeReferenceNode(given) || ts.isTypeLiteralNode(given) || ts.isIntersectionTypeNode(given);
  return [{ start: given.getStart(), end: given.end, text: `${simple ? given.getText() : `(${given.getText()})`} & { ${member} }` }];
}

/** Takes `name` out of the component's props. How the body says it afterwards, or null where it can't. */
function paramSplices(sf: ts.SourceFile, fn: Fn, name: string, type: string): { says: string; splices: Splice[] } | null {
  const param = fn.parameters[0];
  const typed = /\.[cm]?tsx?$/.test(sf.fileName);
  if (!param) {
    const open = fn.getChildren().find((c) => c.kind === ts.SyntaxKind.OpenParenToken);
    return open ? { says: name, splices: [{ start: open.end, end: open.end, text: `{ ${name} }${typed ? `: { ${name}?: ${type} }` : ""}` }] } : null;
  }
  if (param.dotDotDotToken) return null;
  if (ts.isIdentifier(param.name)) return { says: `${param.name.text}.${name}`, splices: [] };
  if (!ts.isObjectBindingPattern(param.name)) return null;
  const { elements } = param.name;
  const had = elements.find((e) => !e.dotDotDotToken && (e.propertyName ?? e.name).getText() === name);
  if (had) return ts.isIdentifier(had.name) ? { says: had.name.text, splices: [] } : null;
  const rest = elements.find((e) => e.dotDotDotToken);
  if (!elements.length) return { says: name, splices: [{ start: param.name.getStart(), end: param.name.end, text: `{ ${name} }` }] };
  const lines = /\n/.test(sf.text.slice(elements[0]!.getFullStart(), elements[0]!.getStart()));
  if (rest) {
    const gap = lines ? (/\n[^\S\n]*$/.exec(sf.text.slice(0, rest.getStart()))?.[0] ?? " ") : " ";
    return { says: name, splices: [{ start: rest.getStart(), end: rest.getStart(), text: `${name},${gap}` }] };
  }
  const last = elements.at(-1)!;
  const gap = lines ? (/\n[^\S\n]*$/.exec(sf.text.slice(0, last.getStart()))?.[0] ?? " ") : " ";
  return { says: name, splices: [{ start: last.end, end: last.end, text: `,${gap}${name}` }] };
}

/** The element's class expression with one more class in it, given as code. */
export function withClass(sf: ts.SourceFile, e: ts.Expression | undefined, says: string, optional: boolean): string {
  if (!e) return says;
  const more = optional ? `\${${says} ?? ""}` : `\${${says}}`;
  if (ts.isStringLiteral(e) || ts.isNoSubstitutionTemplateLiteral(e)) return e.text.trim() ? `\`${e.text.replace(/[`\\]|\$\{/g, "\\$&")} ${more}\`` : says;
  if (ts.isTemplateExpression(e)) return `${e.getText(sf).slice(0, -1)} ${more}\``;
  if (ts.isCallExpression(e) && /^(?:cn|clsx|cx|classnames|classNames|twMerge|twJoin)$/.test(e.expression.getText(sf)))
    return `${sf.text.slice(e.getStart(sf), e.arguments.end)}${e.arguments.length && !e.arguments.hasTrailingComma ? ", " : ""}${says}${sf.text.slice(e.arguments.end, e.end)}`;
  return `[${e.getText(sf)}, ${says}].filter(Boolean).join(" ")`;
}

/**
 * Makes the element at `line:column` take a class or a style from each use of its component, when nothing does yet. Null
 * when its component is written in a way that can't be changed for certain (a class component, props made elsewhere).
 */
export function openFor(
  file: EditedFile,
  line: number,
  column: number,
  kind: PassKind,
  twMerge: boolean,
  givenAlready: (component: string, prop: string) => boolean,
  attrName: string = PLAIN[kind],
): PassedOn | null {
  const has = passedOn(file, line, column, kind, twMerge, attrName);
  if (has) return has;
  const sf = file.parse();
  const open = openAt(sf, line, column);
  const around = open && componentAround(open);
  if (!open || !around) return null;
  const { fn } = around;
  const suffix = kind === "class" ? "ClassName" : "Style";
  const plain = PLAIN[kind];
  const names = new Set<string>();
  const visit = (n: ts.Node): void => {
    if (ts.isIdentifier(n)) names.add(n.text);
    ts.forEachChild(n, visit);
  };
  visit(fn);
  const attr = attrNamed(open, attrName);
  const spreadAfter = open.attributes.properties.some(
    (p, i) => ts.isJsxSpreadAttribute(p) && handsOnAll(fn, p.expression, attrName) && (!attr || i > open.attributes.properties.indexOf(attr)),
  );
  let name: string = plain;
  // Some use gives the component a class already, and it goes nowhere or takes the element's own away: that use must stay as it is.
  if (attrName !== plain || !isRoot(open, fn) || (names.has(plain) && !spreadAfter && propsTake(fn, plain)) || givenAlready(around.name, plain)) {
    const inner = attrName === plain ? "" : attrName.replace(/(?:Class(?:Name)?|Style)$/, "");
    const word = partWord(open, fn) + inner.slice(0, 1).toUpperCase() + inner.slice(1);
    name = `${word}${suffix}`;
    for (let i = 2; names.has(name) || givenAlready(around.name, name); i++) name = `${word}${i}${suffix}`;
  }
  const type = kind === "class" ? "string" : "React.CSSProperties";
  const param = paramSplices(sf, fn, name, type);
  const types = fn.parameters.length ? typeSplices(sf, around, name, type) : [];
  if (!param || !types) return null;
  const value = attr ? valueOf(attr) : undefined;
  let text: string;
  if (kind === "class") text = `${attrName}={${withClass(sf, value, param.says, true)}}`;
  else if (!value) text = `${attrName}={${param.says}}`;
  else if (ts.isObjectLiteralExpression(value)) {
    const last = value.properties.at(-1);
    const multi = last && sf.text.slice(last.getFullStart(), last.getStart()).includes("\n");
    const gap = multi ? (/\n[^\S\n]*$/.exec(sf.text.slice(0, last.getStart()))?.[0] ?? " ") : " ";
    text = last
      ? `${attrName}={${sf.text.slice(value.getStart(sf), last.end)},${gap}...${param.says}${sf.text.slice(last.end, value.end).replace(/^,/, "")}}`
      : `${attrName}={${param.says}}`;
  } else text = `${attrName}={{ ...${value.getText(sf)}, ...${param.says} }}`;
  const element: Splice[] =
    attr && !spreadAfter
      ? [{ start: attr.getStart(sf), end: attr.end, text }]
      : [
          ...(attr ? [{ start: attr.getFullStart(), end: attr.end, text: "" }] : []),
          spreadAfter || open.attributes.properties.some(ts.isJsxSpreadAttribute)
            ? { start: open.attributes.end, end: open.attributes.end, text: ` ${text}` }
            : { start: (open.typeArguments ?? open.tagName).end, end: (open.typeArguments ?? open.tagName).end, text: ` ${text}` },
        ];
  file.splice([...param.splices, ...types, ...element]);
  const at = value && ts.isCallExpression(value) ? value.expression.getText(sf) : "";
  return { prop: name, merges: twMerge && MERGERS.test(at) };
}

/** The component takes a prop of this name already. */
function propsTake(fn: Fn, name: string): boolean {
  const first = fn.parameters[0]?.name;
  return !!first && (ts.isIdentifier(first) ? new RegExp(`\\b${first.text}\\.${name}\\b`).test(fn.getText()) : first.getText().includes(name));
}
