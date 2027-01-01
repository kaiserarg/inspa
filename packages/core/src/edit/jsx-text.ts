/** Reading and writing JSX as text: lines, indents, and where an element sits. */
import ts = require("typescript");
import { scriptKind } from "./move.js";

export type JsxNode = ts.JsxElement | ts.JsxSelfClosingElement;
export const isJsx = (n: ts.Node): n is JsxNode => ts.isJsxElement(n) || ts.isJsxSelfClosingElement(n);

export const parse = (code: string, file: string) => ts.createSourceFile(file, code, ts.ScriptTarget.Latest, true, scriptKind(file));
/** Whether the text `sf` was read from isn't valid code. */
export const isBroken = (sf: ts.SourceFile): boolean => !!(sf as unknown as { parseDiagnostics?: unknown[] }).parseDiagnostics?.length;

/** The JSX element `jsx` is, parsed on its own; null when it isn't exactly one. */
export function onlyElement(jsx: string): { el: JsxNode; sf: ts.SourceFile } | null {
  const sf = parse(`(${jsx})`, "clip.tsx");
  const st = sf.statements[0];
  const e = st && ts.isExpressionStatement(st) && ts.isParenthesizedExpression(st.expression) ? st.expression.expression : undefined;
  return e && isJsx(e) && sf.statements.length === 1 && !isBroken(sf) ? { el: e, sf } : null;
}

/** Host elements that hold nothing. */
export const VOID_TAGS = new Set(["area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "source", "track", "wbr", "textarea", "select"]);

export function lineStart(code: string, pos: number): number {
  return code.lastIndexOf("\n", pos - 1) + 1;
}

export function lineEndAfterBreak(code: string, pos: number): number {
  const nl = code.indexOf("\n", pos);
  return nl < 0 ? code.length : nl + 1;
}

export function ownLines(code: string, start: number, end: number): boolean {
  const before = code.slice(lineStart(code, start), start);
  const nl = code.indexOf("\n", end);
  const after = code.slice(end, nl < 0 ? code.length : nl);
  return /^[ \t]*$/.test(before) && /^[ \t]*\r?$/.test(after);
}

export function indentOf(code: string, pos: number): string {
  return /^[ \t]*/.exec(code.slice(lineStart(code, pos)))![0];
}

export function eolOf(code: string): string {
  return code.includes("\r\n") ? "\r\n" : "\n";
}

/** One indent step, guessed from the file: a tab, or the smallest leading run of spaces (2 by default). */
export function indentUnit(code: string): string {
  if (/^\t/m.test(code)) return "\t";
  let min = 0;
  for (const m of code.matchAll(/^( +)\S/gm)) if (!min || m[1]!.length < min) min = m[1]!.length;
  return " ".repeat(min || 2);
}

const LIST_METHODS = new Set(["map", "flatMap"]);

/** Rendered by a list callback (`items.map(i => <li/>)`), looking up to the nearest JSX parent. */
export function inList(node: ts.Node): boolean {
  for (let n: ts.Node | undefined = node.parent; n && !ts.isSourceFile(n); n = n.parent) {
    if (ts.isJsxElement(n) || ts.isJsxFragment(n)) return false;
    if (ts.isCallExpression(n) && ts.isPropertyAccessExpression(n.expression) && LIST_METHODS.has(n.expression.name.text)) return true;
    if (ts.isCallExpression(n) && /^(Array\.from|Children\.map|React\.Children\.map)$/.test(n.expression.getText())) return true;
  }
  return false;
}
