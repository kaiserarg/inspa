/**
 * Whether an app writes Tailwind's `dark:` classes. An app that leaves the dark variant at its default says nowhere
 * else that it has a dark theme: no stylesheet and no config mentions it.
 *
 * A class counts where an app writes one: in a string of a script (a `className`, a `cn(…)` call, a template), in the
 * markup of a page, or in a stylesheet's `@apply` or `@variant dark`. A comment, a line of text in JSX and an object
 * key (`{ light: a, dark: b }`) don't.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import ts = require("typescript");
import { walkProjectFiles } from "../context.js";
import { FileCache } from "../file-cache.js";

/** `dark:bg-black`, `md:dark:-mt-2`, `tw:dark:hover:[color:red]`; not `theme-dark:x` or `dark: x`. */
const DARK_CLASS = /(?:^|[\s"'`:])dark:[a-z[*@!-]/;
const SCRIPT = /\.[cm]?[jt]sx?$/;
const MARKUP = /\.(?:vue|svelte|astro|html|mdx)$/;
const STYLE = /\.css$/;
/** Not the app: its tests, stories and type declarations, and the `inspa/` design workspace. */
const NOT_APP = /(?:\.(?:test|spec|stories)|\.d)\.[^./]+$|(?:^|\/)__tests__\/|^inspa\//;
/** A longer file is generated or bundled, not written by hand. */
const MAX_LENGTH = 512 * 1024;

function inScript(text: string, name: string): boolean {
  if (!DARK_CLASS.test(text)) return false;
  const visit = (node: ts.Node): boolean => {
    if (ts.isStringLiteralLike(node) || ts.isTemplateHead(node) || ts.isTemplateMiddleOrTemplateTail(node)) return DARK_CLASS.test(node.text);
    return ts.forEachChild(node, visit) ?? false;
  };
  return visit(ts.createSourceFile(name, text, ts.ScriptTarget.Latest));
}

function inStyles(text: string): boolean {
  const css = text.replace(/\/\*[\s\S]*?\*\//g, "");
  return /@variant\s+dark\b/.test(css) || [...css.matchAll(/@apply\b[^;}]*/g)].some(([apply]) => DARK_CLASS.test(apply));
}

function inMarkup(text: string): boolean {
  let found = false;
  const rest = text.replace(/<!--[\s\S]*?-->/g, "").replace(/<(script|style)\b[^>]*>([\s\S]*?)<\/\1\s*>/gi, (_block, tag: string, body: string) => {
    found ||= tag.toLowerCase() === "script" ? inScript(body, "script.ts") : inStyles(body);
    return "";
  });
  return found || DARK_CLASS.test(rest);
}

/** Whether `text`, the source of `file`, writes a `dark:` class. */
export function writesDarkClass(text: string, file: string): boolean {
  if (text.length > MAX_LENGTH) return false;
  if (SCRIPT.test(file)) return inScript(text, file);
  if (MARKUP.test(file)) return inMarkup(text);
  return STYLE.test(file) && inStyles(text);
}

const caches = new Map<string, FileCache<boolean>>();

/** The first file of the app (root-relative, posix) that writes a `dark:` class. A file is read again only once it changed. */
export function findDarkClass(root: string): string | undefined {
  const top = path.resolve(root);
  const cache = caches.get(top) ?? new FileCache<boolean>();
  caches.set(top, cache);
  const files = walkProjectFiles(top);
  cache.prune(new Set(files));
  for (const abs of files) {
    const file = path.relative(top, abs).split(path.sep).join("/");
    if (NOT_APP.test(file) || !(SCRIPT.test(file) || MARKUP.test(file) || STYLE.test(file))) continue;
    try {
      if (cache.get(abs, () => writesDarkClass(readFileSync(abs, "utf8"), file))) return file;
    } catch {
      /* listed a moment ago; gone or unreadable now */
    }
  }
  return undefined;
}
