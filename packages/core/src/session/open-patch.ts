/**
 * Opening a patch another person saved (`export/project.ts` `exportPatch`, or plain git) as a new design:
 *
 *   const { files } = await planPatch(root, patch);              // what it changes; writes nothing in the project
 *   const design = await openPatch(root, { file: "shop-header.patch", patch });
 *
 * The patch comes from somebody else, so git applies it to a temporary index first, with its new objects in a temporary
 * folder, and what came out is checked, not what the patch says about itself. Nothing of it runs or is written to the
 * project until `openPatch`, which the person is asked about.
 */
import { spawn } from "node:child_process";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { PATCH_MAX_BYTES } from "@inspa/protocol";
import { repoPaths } from "../edit/git.js";
import { isSecretFile, projectFileName } from "../export/project.js";
import { SCRATCH_DIR } from "../scratch.js";
import type { AppFile } from "./contents.js";
import { createDesign, designsUnavailable, originalApp, removeDesign } from "./designs.js";
import { applyStep, type Session } from "./session.js";

/** The largest file a patch may leave in the project. */
const FILE_MAX_BYTES = 20_000_000;
/** The most git may take for one file or for the patch: a few bytes of a patch can unpack to gigabytes. */
const GIT_ALLOC_LIMIT = "96m";
const GIT_TIMEOUT_MS = 60_000;

export type PatchProblem = "unreadable" | "refused" | "no-fit" | "no-change";

/** The patch can't be opened, and nothing was changed. The message is for the person. */
export class PatchError extends Error {
  override name = "PatchError";
  constructor(
    readonly reason: PatchProblem,
    message: string,
    /** The files it is about, from the top of the repo. */
    readonly files: string[] = [],
  ) {
    super(message);
  }
}

export interface PatchPlan {
  /** The commit the design will start from. */
  base: string;
  /** That is the commit the patch was made on, and not the project's current one. */
  older: boolean;
  files: AppFile[];
}

interface Ran {
  code: number;
  out: Buffer;
  err: string;
}

function git(cwd: string, args: string[], env: Record<string, string> = {}, input?: Buffer | string): Promise<Ran> {
  return new Promise((done, fail) => {
    const child = spawn("git", ["--no-optional-locks", "-c", "core.quotepath=off", "-c", "core.splitIndex=false", ...args], {
      cwd,
      // Its messages are read below.
      env: { ...process.env, LC_ALL: "C", ...env },
      windowsHide: true,
      timeout: GIT_TIMEOUT_MS,
    });
    const out: Buffer[] = [];
    const err: Buffer[] = [];
    child.stdout.on("data", (d: Buffer) => out.push(d));
    child.stderr.on("data", (d: Buffer) => err.push(d));
    child.on("error", fail);
    child.on("close", (code) => done({ code: code ?? -1, out: Buffer.concat(out), err: Buffer.concat(err).toString() }));
    child.stdin.on("error", () => undefined);
    child.stdin.end(input);
  });
}

async function must(...a: Parameters<typeof git>): Promise<string> {
  const r = await git(...a);
  if (r.code !== 0) throw new Error(`git ${a[1][0]} failed: ${r.err.trim()}`);
  return r.out.toString();
}

const list = (text: string) => text.split("\0").filter(Boolean);

/** A path's part as Windows and macOS read it: `.GIT`, `.git.`, `.git::$DATA` and one with an invisible character are all `.git`. */
const plainPart = (part: string) =>
  part
    .replace(/[\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff]/g, "")
    .replace(/:.*$/s, "")
    .replace(/[. ]+$/, "")
    .toLowerCase();
const isInternal = (file: string) => file.split(/[/\\]/).some((p) => [".git", SCRATCH_DIR].includes(plainPart(p)) || /^(git|inspa)~\d+$/.test(plainPart(p)));

function checkPaths(files: readonly string[], prefix: string): void {
  const internal = files.filter(isInternal);
  if (internal.length) throw new PatchError("refused", "This patch changes files that belong to Git or Inspa, so it wasn't opened.", internal);
  const outside = files.filter((f) => !f.startsWith(prefix) || path.posix.isAbsolute(f) || /^[a-z]:/i.test(f) || f.split(/[/\\]/).includes(".."));
  if (outside.length) throw new PatchError("refused", "This patch changes files outside this project, so it wasn't opened.", outside);
}

const tooBig = (files: string[] = []) => new PatchError("refused", `This patch has a file over ${FILE_MAX_BYTES / 1_000_000} MB, so it wasn't opened.`, files);

const noChange = () => new PatchError("no-change", "This project already has everything in this patch.");

/** Where the patch starts: the commit it names, when this repo has it with the app in it, else the current one. */
async function startOf(root: string, top: string, prefix: string, patch: Buffer): Promise<{ base: string; older: boolean }> {
  const { commit } = await originalApp(root);
  // No line of a diff starts like this: they start with a space, a sign, or a word of git's.
  const named = /^base-commit: ([0-9a-f]{40}|[0-9a-f]{64})\s*$/m.exec(patch.toString("latin1"))?.[1];
  if (!named || named === commit) return { base: commit, older: false };
  const [type, folder] = await Promise.all([git(top, ["cat-file", "-t", named]), git(top, ["cat-file", "-t", `${named}:${prefix.replace(/\/$/, "")}`])]);
  const here = type.out.toString().trim() === "commit" && folder.out.toString().trim() === "tree";
  return here ? { base: named, older: true } : { base: commit, older: false };
}

/** What opening the patch would change. Throws {@link PatchError} when it can't be opened. Nothing in the project or its repo is written. */
export async function planPatch(root: string, patch: Buffer): Promise<PatchPlan> {
  const unavailable = await designsUnavailable(root);
  if (unavailable) throw unavailable;
  if (patch.length > PATCH_MAX_BYTES) throw new PatchError("refused", `This patch is over ${PATCH_MAX_BYTES / 1_000_000} MB, so it wasn't opened.`);
  const { top, prefix } = await repoPaths(root);
  const { base, older } = await startOf(root, top, prefix, patch);
  const objects = path.resolve(top, (await must(top, ["rev-parse", "--git-path", "objects"])).trim());
  const dir = await mkdtemp(path.join(tmpdir(), "inspa-patch-"));
  try {
    const env = {
      GIT_INDEX_FILE: path.join(dir, "index"),
      GIT_OBJECT_DIRECTORY: path.join(dir, "objects"),
      // Quoted, as a `:` or `;` in it would end it.
      GIT_ALTERNATE_OBJECT_DIRECTORIES: `"${objects.replace(/[\\"]/g, "\\$&")}"`,
    };
    await mkdir(env.GIT_OBJECT_DIRECTORY);
    await must(top, ["read-tree", base], env);
    const limited = { ...env, GIT_ALLOC_LIMIT };
    const overLimit = (r: Ran) => r.code !== 0 && /attempting to allocate/.test(r.err);

    // Only read at first, so a refused path is called that, and not one that doesn't fit.
    const read = await git(top, ["apply", "--numstat", "-z", "-"], limited, patch);
    if (overLimit(read)) throw tooBig();
    const named = list(read.out.toString()).map((l) => l.split("\t").slice(2).join("\t"));
    if (read.code !== 0 || !named.length) throw new PatchError("unreadable", "Inspa can't read this file as a patch. Ask for it to be saved again.");
    checkPaths(named, prefix);

    const safe = ["-c", "core.protectNTFS=true", "-c", "core.protectHFS=true"];
    const applied = await git(top, [...safe, "apply", "--cached", "--3way", "-"], limited, patch);
    if (overLimit(applied)) throw tooBig();
    if (applied.code !== 0) {
      const unmerged = new Set(list((await git(top, ["ls-files", "-u", "-z"], env)).out.toString()).map((l) => l.slice(l.indexOf("\t") + 1)));
      await must(top, ["read-tree", base], env);
      // It can be taken out, so it is in: git calls a new file that is there already a clash.
      if ((await git(top, ["apply", "--cached", "--check", "-R", "-"], limited, patch)).code === 0) throw noChange();
      const said = applied.err.split("\n");
      const off = named.filter(
        (f) => unmerged.has(f) || said.some((l) => l.startsWith(`error: ${f}: `) || l.startsWith(`Applied patch to '${f}' with conflicts`)),
      );
      throw new PatchError("no-fit", "This patch doesn't fit this project, so nothing was changed. The same parts are different here.", [
        ...new Set(off.length ? off : named),
      ]);
    }

    const tree = (await must(top, ["write-tree"], env)).trim();
    const raw = (await must(top, ["diff-tree", "-r", "-z", "--no-renames", "--raw", "--no-abbrev", base, tree], env)).split("\0");
    const changed = [];
    for (let i = 0; i + 1 < raw.length; i += 2) {
      const [was, mode, , sha, status] = raw[i]!.slice(1).split(" ") as [string, string, string, string, string];
      changed.push({ file: raw[i + 1]!, was, mode, sha, status });
    }
    if (!changed.length) throw noChange();
    checkPaths(
      changed.map((c) => c.file),
      prefix,
    );

    // 120000 is a link, and 160000 another repository. A file must not be written through a link that is there, either.
    const isLink = (mode: string) => mode === "120000" || mode === "160000";
    const links = list(await must(top, ["ls-tree", "-r", "-z", "--full-tree", base], env))
      .filter((l) => isLink(l.slice(0, 6)))
      .map((l) => `${l.slice(l.indexOf("\t") + 1).toLowerCase()}/`);
    const linked = changed.filter((c) => isLink(c.was) || isLink(c.mode) || links.some((l) => c.file.toLowerCase().startsWith(l)));
    if (linked.length)
      throw new PatchError(
        "refused",
        "This patch changes links to other files or folders, so it wasn't opened.",
        linked.map((c) => c.file),
      );
    // A design gets a copy of the person's own `.env`, which must never become part of its changes.
    const secret = changed.filter((c) => c.status === "A" && isSecretFile(c.file));
    if (secret.length)
      throw new PatchError(
        "refused",
        "This patch adds files that are for passwords or keys, so it wasn't opened.",
        secret.map((c) => c.file),
      );

    const kept = changed.filter((c) => c.status !== "D");
    const sizes = (await must(top, ["cat-file", "--batch-check=%(objectsize)"], env, kept.map((c) => `${c.sha}\n`).join(""))).split("\n");
    const big = kept.filter((_, i) => !(Number(sizes[i]) <= FILE_MAX_BYTES));
    if (big.length) throw tooBig(big.map((c) => c.file));

    const files = changed.map(
      ({ file, status }): AppFile => ({
        file: file.slice(prefix.length),
        status: status === "A" ? "added" : status === "D" ? "deleted" : "changed",
      }),
    );
    return { base, older, files };
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => undefined);
  }
}

/** What to call the design of a patch: its file's name, without what Export, git and a browser put around it. "shop-calmer-header (1).patch": "Calmer header". */
export function patchName(root: string, file: string): string {
  const stem = file
    .replace(/^.*[/\\]/, "")
    .replace(/\.(patch|diff)$/i, "")
    .replace(/\s*\(\d+\)$/, "")
    .replace(/^\d{4}-/, "");
  const project = `${projectFileName(path.resolve(root))}-`;
  const words = (stem.startsWith(project) ? stem.slice(project.length) : stem).replace(/[-_\s]+/g, " ").trim();
  return words ? words.charAt(0).toUpperCase() + words.slice(1, 120) : "Opened patch";
}

/** Makes a design of the patch, as one step. The person's folder and the other designs stay as they are. Throws like {@link planPatch}. */
export async function openPatch(root: string, o: { name: string; file: string; patch: Buffer }): Promise<Session> {
  const { base } = await planPatch(root, o.patch);
  const s = await createDesign(root, { name: o.name, at: base });
  try {
    await applyStep(s, o.patch, { kind: "manual", summary: `Opened ${o.file}` });
    return s;
  } catch (e) {
    await removeDesign(root, s).catch(() => undefined);
    throw e;
  }
}
