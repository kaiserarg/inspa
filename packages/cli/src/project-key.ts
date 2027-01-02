/**
 * What a project's links and context are kept under in Inspa Cloud. A folder's name alone is not enough: two folders
 * called `app` are two projects. So the name gets a tag, kept in the project's `.inspa/`, where it moves with the folder
 * and serves every design's copy. The tag is made from where the project's code is hosted, so that a second computer
 * comes to the same one; with no such address it is a random one. A project that gains an address, or changes it, gets a
 * new tag and keeps reading what is under the earlier ones.
 */
import { execFile } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import { ensureScratchDir, SCRATCH_DIR } from "@inspa/core";

export interface ProjectKey {
  /** The `project` Cloud is given for what is made now. */
  key: string;
  /** What this project was given before: read, never added to. */
  earlier: string[];
  /** The bare folder name, which links and context made before were kept under. Every folder called that shows them. */
  name: string;
}

const FILE = "cloud-project.json";
/** Cloud keeps this much of a project's name. */
const MAX = 100;
const KEPT = 5;

interface Kept {
  name: string;
  /** The newest last. */
  keys: string[];
}

/** The project's folder, also when `root` is a design's own copy of it. */
export function projectFolder(root: string): string {
  const at = path.resolve(root);
  const copy = at.lastIndexOf(`${path.sep}${SCRATCH_DIR}${path.sep}worktrees${path.sep}`);
  return copy < 0 ? at : at.slice(0, copy);
}

export const projectName = (root: string): string => path.basename(projectFolder(root)).slice(0, MAX) || "project";

/** One spelling for the ways to write a repository's address, without any sign-in that is in it. */
export const plainRemote = (url: string): string =>
  url
    .trim()
    .replace(/^[a-z][a-z0-9+.-]*:\/\//i, "")
    .replace(/^[^/]*@/, "")
    // `host:owner/repo`, as ssh writes it.
    .replace(/^([^/:]{2,}):(?!\d+\/)/, "$1/")
    .replace(/^([^/]+?)(:\d+)?\//, (_, host: string) => `${host.toLowerCase()}/`)
    .replace(/\/+$/, "")
    .replace(/\.git$/, "");

const git = (cwd: string, ...args: string[]): Promise<string> =>
  promisify(execFile)("git", args, { cwd, timeout: 5000 }).then(
    (r) => r.stdout.trim(),
    () => "",
  );

function read(file: string): Kept | undefined {
  try {
    const { name, keys } = JSON.parse(readFileSync(file, "utf8")) as Partial<Kept>;
    return typeof name === "string" && name && Array.isArray(keys) && keys.length && keys.every((k) => typeof k === "string" && k) ? { name, keys } : undefined;
  } catch {
    return undefined;
  }
}

const tagged = (name: string, tag: string) => `${name.slice(0, MAX - tag.length - 2).trim()} #${tag}`;

export async function projectKey(root: string): Promise<ProjectKey> {
  const folder = projectFolder(root);
  const file = path.join(folder, SCRATCH_DIR, FILE);
  const kept = read(file);
  const name = kept?.name ?? projectName(root);
  const remote = await git(folder, "config", "--get", "remote.origin.url");
  const address = remote && `${plainRemote(remote)}\n${await git(folder, "rev-parse", "--show-prefix")}`;
  const now = address ? tagged(name, createHash("sha256").update(address).digest("hex").slice(0, 10)) : undefined;
  const as = (keys: string[]): ProjectKey => ({ key: keys.at(-1)!, earlier: keys.slice(0, -1), name });
  if (kept && (!now || kept.keys.at(-1) === now)) return as(kept.keys);
  const keys = [...(kept?.keys ?? []).filter((k) => k !== now), now ?? tagged(name, randomBytes(5).toString("hex"))].slice(-KEPT);
  try {
    await ensureScratchDir(folder);
    // The first one wins when two looks make it at once: a random tag differs each time.
    writeFileSync(file, `${JSON.stringify({ name, keys })}\n`, { flag: kept ? "w" : "wx" });
    return as(keys);
  } catch {
    const first = read(file);
    if (first) return as(first.keys);
    // It can't be written: a random tag would differ at every look, so the name stays.
    return as(now ? keys : [name]);
  }
}
