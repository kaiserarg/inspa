/**
 * A design whose pull request got commits from someone else. {@link pullNews} asks the remote, and {@link takePull}
 * brings them under the design's own changes, as `updateDesign` does for the base branch: every step is merged with
 * them and the design's base moves. When both changed the same lines nothing changes.
 *
 * Part of the design is in the pull request already, and the others may have built on it. So what is merged into each
 * step is only what came after the newest commit the design knows, never the whole pull request. `DesignInfo.took`
 * remembers how far that went: the next send goes on top of it (`handoffSession`).
 */
import { spawn } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { threeWay } from "../agent/scheduler.js";
import { repoPaths } from "../edit/git.js";
import { defaultRunner, type CommandRunner } from "../handoff.js";
import { withEntries } from "./contents.js";
import { rebaseDesign, SessionConflictError, type Session, type TookIn } from "./session.js";

/** Where a pull request's branch is, and what this computer knows of it. */
export interface PullBranch {
  /** A remote's name, or an https address. */
  remote: string;
  /** The ref there, e.g. `refs/heads/bolder`. */
  ref: string;
  /** The pull request the project was opened from; else one the design made, on `branch`. */
  opened?: {
    /** The ref here with the commits GitHub had of it: it moves along with {@link takePull}. */
    head?: string;
  };
  /** The branch the design sent its own pull request from. */
  branch?: string;
}

export type PullNews =
  /** Nothing the design doesn't have. */
  | { state: "current" }
  /** `tip`: the pull request's newest commit, `from`: the newest one the design has. */
  | { state: "newer"; commits: number; tip: string; from: string }
  /** It changed in a way that can't be brought in: commits the design builds on are gone from it, or this is no design. */
  | { state: "apart" };

/** What `handoffSession` added to the pull request the project was opened from. */
export const pullSentRef = (s: Pick<Session, "id">) => `refs/inspa/pull-sent/${s.id}`;
const seenRef = (s: Session) => `refs/inspa/pull-seen/${s.id}`;

const IDENTITY = ["-c", "user.name=Inspa", "-c", "user.email=inspa@localhost", "-c", "commit.gpgsign=false"];

function gitIn(root: string, run: CommandRunner) {
  const ask = (...args: string[]) => run("git", args, { cwd: root });
  const must = async (...args: string[]) => {
    const r = await ask(...args);
    if (r.code !== 0) throw new Error(`git ${args.find((a) => /^[a-z]+-?[a-z]*$/.test(a))} failed: ${r.stderr.trim()}`);
    return r.stdout.trim();
  };
  return {
    ask,
    must,
    tip: async (ref: string) => {
      const r = await ask("rev-parse", "--verify", "--quiet", `${ref}^{commit}`);
      return r.code === 0 ? r.stdout.trim() : "";
    },
    isIn: async (a: string, b: string) => (await ask("merge-base", "--is-ancestor", a, b)).code === 0,
    fork: async (a: string, b: string) => {
      const r = await ask("merge-base", a, b);
      return r.code === 0 ? r.stdout.trim() : "";
    },
  };
}

/**
 * The newest commit of `branch` on `remote` that Inspa itself put there. The remote-tracking ref says what is there, and
 * any `git fetch` moves it to other people's commits; the local branch has what Inspa built last, on top of what it sent.
 */
export async function sentTip(root: string, remote: string, branch: string, run: CommandRunner = defaultRunner): Promise<string> {
  const { tip, fork } = gitIn(root, run);
  const [there, here] = await Promise.all([tip(`refs/remotes/${remote}/${branch}`), tip(`refs/heads/${branch}`)]);
  return there && here ? fork(there, here) : there;
}

/** Asks the remote for the pull request's commits. Undefined when it can't be reached or the branch is gone. */
export async function pullNews(s: Session, from: PullBranch, run: CommandRunner = defaultRunner): Promise<PullNews | undefined> {
  const { ask, must, tip: tipOf, isIn, fork } = gitIn(s.root, run);
  // Into a ref of its own: the remote-tracking refs are the user's, and stay as they are (--refmap).
  const got = await ask("fetch", "--quiet", "--no-tags", "--refmap=", from.remote, `+${from.ref}:${seenRef(s)}`);
  if (got.code !== 0) return undefined;
  const tip = await tipOf(seenRef(s));
  if (!tip) return undefined;
  const sent = from.opened ? await tipOf(pullSentRef(s)) : from.branch ? await sentTip(s.root, from.remote, from.branch, run) : "";
  if ((await isIn(tip, s.base)) || (sent && (await isIn(tip, sent)))) return { state: "current" };
  const shared = await fork(s.base, tip);
  const took = s.design?.took;
  // The design has commits this pull request no longer has: taking the rest would take those changes away.
  if (!shared || (sent && !(await isIn(sent, tip)))) return { state: "apart" };
  if (!sent && shared !== s.base && !(took && (await isIn(took.tip, tip)))) {
    // Commits of the user's own under the design are fine, but only when it is sure that they never were the pull request's.
    const had = from.opened?.head ? await tipOf(from.opened.head) : "";
    if (!had || had === tip || !(await isIn(had, tip))) return { state: "apart" };
  }
  if (!s.design || s.handoff?.others?.length) return { state: "apart" };
  let known = sent && !(await isIn(sent, shared)) ? sent : shared;
  // After an update from the user's branch the two can share several commits: what was brought in last is the newest here.
  if (took && !took.copied && (await isIn(known, took.tip)) && (await isIn(took.tip, tip))) known = took.tip;
  return { state: "newer", commits: Number(await must("rev-list", "--count", `${known}..${tip}`)), tip, from: known };
}

/** Both changed the same lines; nothing was changed. */
export class PullConflictError extends SessionConflictError {
  override name = "PullConflictError";
}

/**
 * Bring the pull request's newer commits into the design: the files that changed. Throws {@link PullConflictError}, with
 * nothing changed, when the design and they changed the same lines.
 */
export async function takePull(
  s: Session,
  news: Extract<PullNews, { state: "newer" }>,
  from: Pick<PullBranch, "opened">,
  run: CommandRunner = defaultRunner,
): Promise<string[]> {
  const was = s.design!.took;
  const took: TookIn = { tip: news.tip, local: was && !was.copied ? was.local : s.base, ...(from.opened ? { opened: true as const } : {}) };
  const files = await take(s, news.from, news.tip, took, true);
  if (from.opened?.head) await gitIn(s.root, run).must("update-ref", from.opened.head, news.tip);
  return files;
}

/**
 * `updateDesign` for a design that took commits in: `tip` is newer on the user's branch, which may not have them. They
 * stay in the design.
 */
export async function updateTaken(s: Session, tip: string): Promise<string[]> {
  const { must, isIn, tip: tipOf } = gitIn(s.root, defaultRunner);
  const { top } = await repoPaths(s.root);
  const was = s.design!.took!;
  const took = { ...was, local: tip };
  const sent = was.opened ? await tipOf(pullSentRef(s)) : s.handoff ? await sentTip(s.root, "origin", s.handoff.branch) : "";
  const known = sent && !(await isIn(sent, was.tip)) ? sent : was.tip;
  // The user's branch got the pull request too: it was merged, or opened again.
  if ((await isIn(known, tip)) && (await isIn(was.local, tip))) return take(s, known, tip, took, false);
  const merged = await merge(top, was.local, s.base, tip);
  if ("conflict" in merged) throw conflict(merged.conflict, (await repoPaths(s.root)).prefix, SessionConflictError);
  const base = await must(...IDENTITY, "commit-tree", merged.tree, "-p", s.base, "-p", tip, "-m", "Inspa");
  return rebaseDesign(s, base, { saving: () => void (s.design!.took = took) });
}

/** Merge what came between `from` and `tip` into every step. `inPull`: what the design sent stands for what the pull request has. */
async function take(s: Session, from: string, tip: string, took: TookIn, inPull: boolean): Promise<string[]> {
  const { must } = gitIn(s.root, defaultRunner);
  const { top, prefix } = await repoPaths(s.root);
  const h = s.handoff;
  const sentAt = h ? s.checkpoints.findIndex((c) => c.sha === h.sha) : -1;
  // Before the design was sent it lacks lines the others may have changed since. Those come in with the step that made the lines.
  const before = (n: number) => !!h && n !== s.cur && n < (sentAt < 0 ? s.cur : sentAt);
  let base = tip;
  if (from !== s.base) {
    const under = await merge(top, from, s.base, tip, !!h);
    if ("conflict" in under) throw conflict(under.conflict, prefix, PullConflictError);
    base = await must(...IDENTITY, "commit-tree", under.tree, "-p", s.base, "-p", tip, "-m", "Inspa");
  }
  let clash: string[] | undefined;
  try {
    return await rebaseDesign(s, base, {
      merge: async (n, sha) => {
        const r = await merge(top, from, sha, tip, before(n));
        clash = "conflict" in r && n <= s.cur ? r.conflict : undefined;
        return r;
      },
      saving: (rebuilt) => {
        s.design!.took = took;
        if (inPull && h && sentAt >= 0 && rebuilt[sentAt]) h.sha = rebuilt[sentAt]!.sha;
      },
    });
  } catch (e) {
    // Files changed by hand are a conflict of another kind, and say so themselves.
    throw e instanceof SessionConflictError && clash ? conflict(clash, prefix, PullConflictError) : e;
  }
}

function conflict(paths: readonly string[], prefix: string, Kind: typeof SessionConflictError): SessionConflictError {
  const files = [...new Set(paths)].map((p) => (p.startsWith(prefix) ? p.slice(prefix.length) : p)).sort();
  return new Kind(files, `The new commits and this design both changed ${files.join(", ")} in the same place. Nothing was changed.`);
}

type Merged = { tree: string } | { conflict: string[] };

/** The changes between `base` and `theirs` on `ours`, whatever commits those are. `keep`: where both changed the same lines, those of `ours` stay. */
async function merge(top: string, base: string, ours: string, theirs: string, keep = false): Promise<Merged> {
  const { must } = gitIn(top, defaultRunner);
  // Commits with no history but this: git would look for a merge base of its own.
  const loose = (tree: string, ...parents: string[]) => must(...IDENTITY, "commit-tree", `${tree}^{tree}`, ...parents.flatMap((p) => ["-p", p]), "-m", "Inspa");
  const between = async (b: string, o: string, t: string) => {
    const root = await loose(b);
    return threeWay(top, root, await loose(o, root), await loose(t, root));
  };
  const merged = await between(base, ours, theirs);
  if (!keep || !("conflict" in merged)) return merged;
  const paths = [...new Set(merged.conflict)];
  const own: Entry[] = [];
  const both: Entry[] = [];
  for (const p of paths) {
    const [b, o, t] = await Promise.all([base, ours, theirs].map((c) => entry(top, c, p)));
    own.push(o!);
    both.push(isFile(b!) && isFile(o!) && isFile(t!) ? await mergeFile(top, b!, o!, t!) : o!);
  }
  // The files in question are settled: unchanged by `ours`, and as decided in `theirs`.
  return between(await withEntries(top, `${base}^{tree}`, own), ours, await withEntries(top, `${theirs}^{tree}`, both));
}

interface Entry {
  path: string;
  mode: string;
  sha: string;
}
const isFile = (e: Entry) => e.mode.startsWith("100");

async function entry(top: string, commit: string, p: string): Promise<Entry> {
  const line = (await bytes(top, ["--literal-pathspecs", "ls-tree", "-z", commit, "--", p])).toString().split("\0")[0] ?? "";
  const [, mode, type, sha] = /^(\d+) (\w+) ([0-9a-f]+)\t/.exec(line) ?? [];
  return type === "blob" ? { path: p, mode: mode!, sha: sha! } : { path: p, mode: "000000", sha: "0".repeat(40) };
}

async function mergeFile(top: string, base: Entry, ours: Entry, theirs: Entry): Promise<Entry> {
  const dir = await mkdtemp(path.join(tmpdir(), "inspa-merge-"));
  try {
    const files = await Promise.all(
      [ours, base, theirs].map(async (e, i) => {
        const file = path.join(dir, String(i));
        await writeFile(file, await bytes(top, ["cat-file", "blob", e.sha]));
        return file;
      }),
    );
    const text = await bytes(top, ["merge-file", "-p", "--ours", ...files]).catch(() => undefined);
    // Not text: ours as it is.
    if (!text) return ours;
    return { ...ours, sha: (await bytes(top, ["hash-object", "-w", "--stdin"], text)).toString().trim() };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

function bytes(cwd: string, args: string[], input?: Buffer): Promise<Buffer> {
  return new Promise((done, fail) => {
    const child = spawn("git", args, { cwd, stdio: ["pipe", "pipe", "ignore"], windowsHide: true });
    const out: Buffer[] = [];
    child.stdout.on("data", (d: Buffer) => out.push(d));
    child.on("error", fail);
    child.on("close", (code) => (code === 0 ? done(Buffer.concat(out)) : fail(new Error(`git ${args[0]} failed`))));
    child.stdin.on("error", () => undefined);
    child.stdin.end(input ?? "");
  });
}
