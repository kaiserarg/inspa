/**
 * The project's own lint and type check scripts, run before a pull request (cli `project-checks.ts` runs them): which
 * scripts those are, what their output says, which errors are new compared with the original, and the words for the
 * pull request. Nothing here runs or writes anything.
 */
import { checkEnding, type ProjectCheck, type ProjectCheckError } from "@inspa/protocol";
import { clipText, safeText } from "./pr-body.js";

/** The scripts of package.json that are run, and no others. */
const CHECK_SCRIPTS = /^(lint|typecheck|type-check|check-types|check:types|types:check|tsc)$/;

/** Errors listed for one check; the rest are counted. */
export const MAX_CHECK_ERRORS = 50;

/** The check scripts of a package.json's text, linting first; none for a broken file. */
export function checkScripts(packageJson: string): { name: string; command: string }[] {
  let scripts: unknown;
  try {
    scripts = (JSON.parse(packageJson) as { scripts?: unknown }).scripts;
  } catch {
    return [];
  }
  if (!scripts || typeof scripts !== "object") return [];
  return Object.entries(scripts)
    .flatMap(([name, command]) => (CHECK_SCRIPTS.test(name) && typeof command === "string" && command.trim() ? [{ name, command }] : []))
    .sort((a, b) => Number(b.name === "lint") - Number(a.name === "lint"));
}

interface Found extends ProjectCheckError {
  warning?: boolean;
}

const slashes = (p: string) => p.replace(/\\/g, "/").replace(/^\.\//, "");

/**
 * The errors in what `tsc`, ESLint (stylish, unix), Next's lint and Biome print. `roots` are the folder the command ran
 * in, as it may be printed: paths come out from it. Warnings count only when there is no error at all.
 */
export function parseCheckOutput(output: string, roots: readonly string[]): ProjectCheckError[] {
  let text = output.replace(/\\/g, "/");
  for (const root of [...roots].map(slashes).sort((a, b) => b.length - a.length)) text = text.split(`${root}/`).join("").split(root).join(".");
  const lines = text.split("\n").map((l) => l.trimEnd());
  const found: Found[] = [];
  const add = (file: string | undefined, line: string | undefined, message: string, rule?: string, level?: string) =>
    found.push({
      ...(file ? { file: slashes(file) } : {}),
      ...(Number(line) > 0 ? { line: Number(line) } : {}),
      message: message.trim(),
      ...(rule ? { rule } : {}),
      ...(level?.toLowerCase().startsWith("warn") ? { warning: true } : {}),
    });
  /** The file the rows of ESLint's and Next's lists are about. */
  let under: string | undefined;
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i]!;
    let m: RegExpExecArray | null;
    if ((m = /^(\S.*?)\((\d+),\d+\): (error|warning) (TS\d+): (.*)$/.exec(l))) add(m[1], m[2], m[5]!, m[4], m[3]);
    else if ((m = /^error (TS\d+): (.*)$/.exec(l))) add(undefined, undefined, m[2]!, m[1]);
    else if ((m = /^(\S.*?\.\w+):(\d+):\d+ ((?:lint\/|assist\/|parse\b|format\b)\S*)/.exec(l))) {
      const said = lines.slice(i + 1, i + 8).find((x) => /^\s*[×✖!]\s/.test(x));
      add(m[1], m[2], said?.replace(/^\s*[×✖!]\s+/, "") ?? m[3]!, m[3], said?.trim().startsWith("!") ? "warning" : "error");
    } else if ((m = /^\s*(\d+):(\d+)\s+(error|warning|Error:|Warning:)\s+(.*)$/.exec(l)) && under) {
      const row = /^(.*?)\s{2,}(\S+)$/.exec(m[4]!);
      add(under, m[1], row?.[1] ?? m[4]!, row?.[2], m[3]);
    } else if ((m = /^(\S.*?\.\w+)(?::(\d+):\d+(?: - |: | )|:(\d+): )(?:(error|warning)\b:? ?)?(.+)$/i.exec(l))) {
      const rule = /^(TS\d+): (.*)$/.exec(m[5]!);
      add(m[1], m[2] ?? m[3], rule?.[2] ?? m[5]!, rule?.[1], m[4]);
    } else if (/^[^\s:][^:]*\.[cm]?[jt]sx?$|^[^\s:][^:]*\.(vue|svelte|astro|css|json|html)$/.test(l)) under = l;
  }
  const errors = found.filter((e) => !e.warning);
  return (errors.length ? errors : found).map(({ warning: _, ...e }) => e);
}

/**
 * The errors of `after` that `before` doesn't have. An error is the same one by its file, rule and words, not its line,
 * which moves when something is written above it; of several such, those whose line of code was there are the old ones.
 * `code` answers that line of code.
 */
export function newCheckErrors(
  before: readonly ProjectCheckError[],
  after: readonly ProjectCheckError[],
  code: { before: (e: ProjectCheckError) => string; after: (e: ProjectCheckError) => string },
): ProjectCheckError[] {
  const key = (e: ProjectCheckError) => JSON.stringify([e.file ?? "", e.rule ?? "", e.message]);
  const old = before.map((e) => ({ key: key(e), code: code.before(e), used: false }));
  let left = [...after];
  for (const same of [(o: (typeof old)[number], e: ProjectCheckError) => o.code === code.after(e), () => true]) {
    left = left.filter((e) => {
      const match = old.find((o) => !o.used && o.key === key(e) && same(o, e));
      if (match) match.used = true;
      return !match;
    });
  }
  return left;
}

const oneLine = (s: string) => s.replace(/\s+/g, " ").trim();
/** Text in a code span, which nothing in it can close. */
const code = (s: string) => `\`${clipText(oneLine(s).replace(/`/g, "'"), 200)}\``;
/** Errors of one check written into the pull request. */
const LISTED = 10;

/** The pull request's "## Project checks": which scripts ran and how they ended. Nothing for a project without any. */
export function projectChecksSection(checks: readonly ProjectCheck[] | undefined): string[] {
  if (!checks?.length) return [];
  const lines = ["## Project checks", "", "Run by Inspa when this pull request was created:", ""];
  for (const c of checks) {
    lines.push(`- ${code(c.name)} (${code(c.command)}): ${safeText(checkEnding(c))}`);
    for (const e of c.errors.slice(0, LISTED)) {
      const at = e.file ? `${code(e.line ? `${e.file}:${e.line}` : e.file)} ` : "";
      lines.push(`  - ${at}${safeText(clipText(oneLine(e.message), 300))}${e.rule ? ` (${code(e.rule)})` : ""}`);
    }
    const unsaid = Math.max(0, c.errors.length - LISTED) + (c.more ?? 0);
    if (unsaid) lines.push(`  - …and ${unsaid} more`);
  }
  lines.push("");
  return lines;
}
