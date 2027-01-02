/**
 * Where a declaration goes in a tokens CSS file: the block that sets a value in every mode, and what stands around a
 * place in the file. Shared by the writers of tokens CSS (`tokens-write.ts`, `fonts.ts`, `edit/token-value.ts`).
 */
import { BASE_MODE, scanCssTokenDeclarations, type TokenBlock } from "./token-themes.js";

const COMMENT_OR_STRING = /\/\*[\s\S]*?(?:\*\/|$)|"(?:\\[\s\S]|[^"\\\n])*"|'(?:\\[\s\S]|[^'\\\n])*'/g;
const blank = (s: string) => s.replace(/[^\n]/g, " ");

/** `css` with every comment and string blanked (same length), so what is left is code. */
export function codeOnly(css: string): string {
  return css.replace(COMMENT_OR_STRING, blank);
}

/** Offsets of the `{` of every block around `at`, outermost first. `code` is {@link codeOnly}'s. */
export function blocksAround(code: string, at: number): number[] {
  const open: number[] = [];
  for (let i = 0; i < at; i++) {
    if (code[i] === "{") open.push(i);
    else if (code[i] === "}") open.pop();
  }
  return open;
}

/** What is written before the `{` at `open`: a selector list or an `@rule …`. */
export const preludeOf = (code: string, open: number) => /[^;{}]*$/.exec(code.slice(0, open))![0].trim();

const ROOT_BLOCK = /(^|,)\s*:root\s*(,|$)/;
const THEME_BLOCK = /^@theme\b/i;

/**
 * The block a new token goes in: the first `:root { … }` whose values hold in every mode, else the first Tailwind v4
 * `@theme { … }` (#1505); with `prefer: "theme"` the other way round. A `:root` for one theme
 * (`@media (prefers-color-scheme: dark)`, `.dark:root`), some screens or some browsers (`@supports`) is not one: the
 * token would be undefined everywhere else.
 */
export function newTokenBlock(css: string, code: string, prefer: "root" | "theme" = "root"): TokenBlock | undefined {
  const base = scanCssTokenDeclarations(css).blocks.filter(
    (b) => b.modes.includes(BASE_MODE) && !blocksAround(code, b.open).some((o) => /^@supports\b/i.test(preludeOf(code, o))),
  );
  base.sort((a, b) => a.open - b.open);
  const first = (kind: RegExp) => base.find((b) => kind.test(preludeOf(code, b.open)));
  return prefer === "theme" ? (first(THEME_BLOCK) ?? first(ROOT_BLOCK)) : (first(ROOT_BLOCK) ?? first(THEME_BLOCK));
}

/**
 * Where the block between `open` and `close` lacks the `;` after its last declaration (CSS lets the last one go
 * without), or -1. What is added after that declaration would become part of its value.
 */
export function missingSemicolon(css: string, { open, close }: Pick<TokenBlock, "open" | "close">): number {
  const noComments = css.replace(COMMENT_OR_STRING, (m) => (m.startsWith("/*") ? blank(m) : m));
  const end = noComments.slice(0, close).trimEnd().length;
  return end <= open + 1 || /[;}]/.test(noComments[end - 1]!) ? -1 : end;
}
