/**
 * The hard-coded values on the lines a design changed, for the designer to see before the pull request does: the same
 * check the pull request gets ({@link checkBranch}), each with what "Use it" would write.
 */
import { snapLine } from "./edit/system-fix.js";
import { openRunContext } from "./open-run-context.js";
import type { FindingKind } from "./guardrails/offSystem.js";
import { checkBranch, defaultRunner, findingId, type CommandRunner } from "./handoff.js";

export interface DesignValue {
  /** What the hand-off is told to keep ({@link findingId}). */
  id: string;
  /** Relative to the app's root. */
  file: string;
  line: number;
  kind: FindingKind;
  value: string;
  /** The nearest token, or the shared component for a rebuilt element. */
  token?: string;
  /** The token can be written there with one click. */
  usable: boolean;
  /** A page that draws the file, when one is known: where "Show on the page" looks first. */
  route?: string;
}

export interface DesignValuesInput {
  /** The app's folder. */
  root: string;
  /** The commit the design started from, and the one it is at. */
  base: string;
  head: string;
  run?: CommandRunner;
}

/** A page per file that draws one: a page's own file, and a shell's for the first page it is on. */
function routeOfFile(root: string): Map<string, string> {
  const out = new Map<string, string>();
  try {
    const { screens, shells } = openRunContext(root).openRun;
    for (const s of screens) if (s.file && !out.has(s.file)) out.set(s.file, s.route);
    for (const s of shells ?? []) if (s.screens[0] && !out.has(s.file)) out.set(s.file, s.screens[0]);
  } catch {
    // The app's pages can't be read: the values are listed all the same.
  }
  return out;
}

export async function designValues({ root, base, head, run = defaultRunner }: DesignValuesInput): Promise<DesignValue[]> {
  const check = await checkBranch({ root, branch: head, baseRef: base, base, remote: "origin", run });
  if ("error" in check) throw new Error(check.error);
  const git = async (...args: string[]) => (await run("git", args, { cwd: root })).stdout;
  // The check names files from the repository's top, which is above an app in a monorepo.
  const prefix = (await git("rev-parse", "--show-prefix")).trim();
  const texts = new Map<string, string[]>();
  const routes = routeOfFile(root);
  const out: DesignValue[] = [];
  for (const f of check.findings) {
    if (!f.file.startsWith(prefix)) continue;
    const file = f.file.slice(prefix.length);
    if (file.startsWith("inspa/drafts/")) continue; // drafts stay out of the pull request
    let lines = texts.get(file);
    if (!lines) texts.set(file, (lines = (await git("show", `${head}:./${file}`)).split("\n")));
    const text = lines[f.line - 1] ?? "";
    const usable = !!f.suggestion && f.kind !== "rebuilt-component" && f.suggestion.startsWith("--") && snapLine(text, f.value, f.suggestion, file) !== null;
    const route = routes.get(file);
    out.push({
      id: findingId(f, text),
      file,
      line: f.line,
      kind: f.kind,
      value: f.value,
      ...(f.suggestion ? { token: f.suggestion } : {}),
      usable,
      ...(route ? { route } : {}),
    });
  }
  return out;
}
