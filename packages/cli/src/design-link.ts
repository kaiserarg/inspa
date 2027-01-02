/**
 * Which share link is the open design's own, for its pull request. Inspa Cloud keeps links by project, so this computer
 * notes what each version was made from: the design's folder, and a git tree of what was in it. The tree tells whether
 * the design has changed since. A link made on another computer has no note here and is not offered.
 */
import { execFile } from "node:child_process";
import { mkdirSync, readFileSync, realpathSync, renameSync, writeFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { promisify } from "node:util";
import type { DesignLink, SharedLink, SharedLinkDetail } from "@inspa/protocol";
import { credentialsPath, readCredentials, type CloudDeps } from "./cloud-auth.js";
import { configDir, type Env } from "./config-dir.js";
import { projectKey } from "./project-key.js";
import { onLink, readLinks, ShareError } from "./share.js";
import { sharePlace } from "./share-place.js";

const run = promisify(execFile);

/** What is in `root` now, as a git tree; undefined without git. Inspa's own folders go into no link, so they don't count. */
export async function treeOf(root: string): Promise<string | undefined> {
  const dir = await mkdtemp(join(tmpdir(), "inspa-link-"));
  const env = { ...process.env, GIT_INDEX_FILE: join(dir, "index") };
  const git = async (...args: string[]) => (await run("git", args, { cwd: root, env, maxBuffer: 16 * 1024 * 1024 })).stdout.trim();
  try {
    await git("read-tree", "HEAD");
    await git("add", "-A", "--", ".");
    await git("rm", "-r", "--cached", "--quiet", "--ignore-unmatch", "--", ".inspa", "inspa");
    return await git("write-tree");
  } catch {
    return undefined;
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

interface Kept {
  /** By link, then version. */
  made: Record<string, Record<string, { root: string; tree: string } | undefined> | undefined>;
  /** By project: whether pull requests get the link. */
  add: Record<string, boolean | undefined>;
}

const fileOf = (env?: Env) => join(configDir(env), "share-designs.json");

function read(env?: Env): Kept {
  try {
    const kept = JSON.parse(readFileSync(fileOf(env), "utf8")) as Partial<Kept> | null;
    return { made: kept?.made ?? {}, add: kept?.add ?? {} };
  } catch {
    return { made: {}, add: {} };
  }
}

/** What can't be written is lost, never what the person did. */
function write(env: Env | undefined, kept: Kept): void {
  const file = fileOf(env);
  try {
    mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
    writeFileSync(`${file}.${process.pid}.tmp`, JSON.stringify(kept), { mode: 0o600 });
    renameSync(`${file}.${process.pid}.tmp`, file);
  } catch (e) {
    console.error("Couldn't keep what a link was made from:", (e as Error).message);
  }
}

const real = (root: string) => {
  try {
    return realpathSync(root);
  } catch {
    return root;
  }
};

export function keepMade(env: Env | undefined, link: SharedLinkDetail, root: string, tree: string | undefined): void {
  if (!tree) return;
  const kept = read(env);
  kept.made[link.id] = { ...kept.made[link.id], [link.version]: { root: real(root), tree } };
  write(env, kept);
}

export async function linkChoice(deps: CloudDeps, root: string): Promise<boolean> {
  return read(deps.env).add[(await projectKey(root)).key] === true;
}

export async function chooseLink(deps: CloudDeps, root: string, add: boolean): Promise<void> {
  const { key } = await projectKey(root);
  const kept = read(deps.env);
  kept.add[key] = add;
  write(deps.env, kept);
}

const live = (l: SharedLink) => !l.off && (l.expiresAt === null || l.expiresAt > Date.now());

/** The newest live link whose version people see was made from this design; null without a sign-in or such a link. */
export async function designLink(deps: CloudDeps, root: string): Promise<DesignLink | null> {
  // Nothing to ask Cloud about: no sign-in, designs kept in GitHub instead, or no link was ever made from here.
  if (!readCredentials(credentialsPath(deps.env)) || (await sharePlace(deps.env, root)) === "github") return null;
  const here = real(root);
  const { made } = read(deps.env);
  if (!Object.values(made).some((versions) => Object.values(versions ?? {}).some((v) => v?.root === here))) return null;
  const own = (await readLinks(deps, root)).find((l) => live(l) && made[l.id]?.[l.version]?.root === here);
  if (!own) return null;
  const link = await onLink(deps, root, "GET", own.id).catch((e: unknown) => {
    // Deleted since the list was read.
    if (e instanceof ShareError && e.status === 404) return undefined;
    throw e;
  });
  const from = link && made[link.id]?.[link.version];
  if (!link || !live(link) || !from || from.root !== here) return null;
  const tree = await treeOf(root);
  return {
    id: link.id,
    url: link.url,
    version: link.version,
    note: link.versions.find((v) => v.number === link.version)?.note ?? null,
    password: link.password,
    stale: tree !== undefined && tree !== from.tree,
    ...(link.pages ? { pages: link.pages } : {}),
  };
}
