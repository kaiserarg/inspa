/**
 * Packages that came with a part of somebody else's library. A registry decides what its parts need, so these never run
 * their install scripts, also when something else is the reason for an install.
 *
 * Inspa writes down their names before it lists them in package.json, whatever else the part brings. The list is the
 * project's, in `.inspa/`, and holds for everything Inspa keeps under it: designs and the copies agents work in. It only
 * grows: an undo changes nothing in it, and a package that package.json doesn't list is ignored.
 *
 * Git ignores `.inspa/`, so the names are in `inspa/library.json` too, which travels with the part: a project that was
 * set up on another computer is installed the same way there. A project with copied parts and neither list had them
 * from a version that wrote no names there. That counts as not knowing, so no scripts run, and so does a list that can't
 * be read. Adding a part starts a list, or makes one longer, that would then look complete. So while it isn't known, `*`
 * goes into both lists with the part's own names: any package here may have come with a part.
 *
 * Version 0.2.29 wrote the project's list and no names in `inspa/library.json`. So where both lists could differ (copied
 * parts, no names there, and a list here), a part may have been pulled that was added on another computer. Git has its
 * packages: the ones that package.json got in the commit that brought the part. For a part added here they are in the
 * list already, so its owner notices nothing. gap: a part committed apart from its package.json isn't recognised.
 */
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { ensureScratchDir, LIBRARY_FILE, projectOf, readLibrarySettings, SCRATCH_DIR, writeFileAtomicSync } from "@inspa/core";
import { detectPackageManager } from "./launcher/package-manager.js";
import { installPackages } from "./library-add.js";
import { findWorkspace, nodeWorkspaceFs } from "./workspace/index.js";

const fileOf = (root: string): string => path.join(projectOf(root), SCRATCH_DIR, "part-packages.json");

/** In a list: others may be missing from it. No package can have this name. */
const ANY = "*";

/** The names written down for the project of `root`; null when they can't be read. */
function partPackages(root: string): string[] | null {
  const file = fileOf(root);
  if (!existsSync(file)) return [];
  try {
    const names: unknown = JSON.parse(readFileSync(file, "utf8"));
    return Array.isArray(names) ? names.filter((n) => typeof n === "string") : null;
  } catch {
    return null;
  }
}

const FIELDS = ["dependencies", "devDependencies", "optionalDependencies", "peerDependencies"];

/** A JSON file's object; none for anything else. Throws when it isn't JSON. */
const parse = (text: string): Record<string, unknown> => Object(JSON.parse(text)) as Record<string, unknown>;
const keysOf = (value: unknown): string[] => (value && typeof value === "object" ? Object.keys(value) : []);

/** The packages that package.json in `dir` got in the commits that brought a copied part; null when git can't tell. `own`: this computer's list. */
function committedWithParts(dir: string, own: readonly string[]): string[] | null {
  const git = (...args: string[]) =>
    spawnSync("git", args, {
      cwd: dir,
      env: { ...process.env, LC_ALL: "C" },
      encoding: "utf8",
      timeout: 10_000,
      maxBuffer: 64 * 1024 * 1024,
      windowsHide: true,
    });
  /** The commits that changed `file`; null when git can't tell. */
  const commits = (file: string): string[] | null => {
    const log = git("log", "--full-history", "--no-show-signature", "--format=%H", "--", file);
    if (log.status === 0) return log.stdout.split("\n").filter(Boolean);
    // Nothing was pulled into a folder without git or without a commit.
    return /not a git repository|does not have any commits/.test(log.stderr ?? "") ? [] : null;
  };
  const withPart = commits(LIBRARY_FILE);
  const withPackages = withPart?.length ? commits("package.json") : [];
  if (!withPart || !withPackages) return null;
  /** What `read` finds in `file` at `rev`; null when it isn't there or isn't JSON. */
  const at = (rev: string, file: string, read: (json: Record<string, unknown>) => string[]): string[] | null => {
    const show = git("show", `${rev}:./${file}`);
    if (show.error) throw show.error;
    if (show.status !== 0) return null;
    try {
      return read(parse(show.stdout));
    } catch {
      return null;
    }
  };
  const without = (now: string[] | null, before: string[] | null) => (now ?? []).filter((name) => !before?.includes(name));
  const parts = (json: Record<string, unknown>) => keysOf(json.copied);
  const listed = (json: Record<string, unknown>) => FIELDS.flatMap((f) => keysOf(json[f]));
  const both = new Set(withPackages);
  const names: string[] = [];
  try {
    for (const c of withPart) {
      if (!both.has(c) || !without(at(c, LIBRARY_FILE, parts), at(`${c}^`, LIBRARY_FILE, parts)).length) continue;
      const [now, before] = [at(c, "package.json", listed), at(`${c}^`, "package.json", listed)];
      if (before) names.push(...without(now, before));
      // The commit that the app starts with has all its packages, so they say nothing about the part. Only a package from
      // this computer's list shows that the part was added here.
      else if (!now?.some((name) => own.includes(name))) return null;
    }
  } catch {
    return null;
  }
  return names;
}

/** The names in the project's list and of parts pulled without theirs, with `*` when others may be missing. Ask before you write to either list. */
function namesHere(root: string): string[] {
  const own = partPackages(root);
  const names = new Set(own);
  let notKnown = !own || own.includes(ANY);
  const noFile = !existsSync(fileOf(root));
  // A copy's part starts the project's list, so the project's own parts count too.
  for (const dir of new Set([root, projectOf(root)])) {
    const { copied, partPackages: shared } = readLibrarySettings(dir);
    if (shared) notKnown ||= shared.includes(ANY);
    else if (copied && !notKnown) {
      const pulled = noFile || !own ? null : committedWithParts(dir, own);
      if (pulled) for (const name of pulled) names.add(name);
      else notKnown = true;
    }
  }
  if (notKnown) names.add(ANY);
  return [...names];
}

/** Writes `names` down. Call it before package.json lists them. */
export async function notePartPackages(root: string, names: readonly string[]): Promise<void> {
  await ensureScratchDir(projectOf(root));
  // One that can't be read turns scripts off for every install, and stays that way.
  if (!partPackages(root)) return;
  const all = new Set([...namesHere(root), ...names]);
  writeFileAtomicSync(fileOf(root), `${JSON.stringify([...all].sort(), null, 2)}\n`, "utf8");
}

/** `names` with the ones written down before, for `inspa/library.json`. */
export function knownPartPackages(root: string, names: readonly string[]): string[] {
  return [...new Set([...(readLibrarySettings(root).partPackages ?? []), ...namesHere(root), ...names])].sort();
}

/** Whether `root`'s package.json lists a package that came with a part. What can't be read counts as a yes. */
function listsPartPackage(root: string): boolean {
  const names = knownPartPackages(root, []);
  if (names.includes(ANY)) return true;
  if (!names.length) return false;
  try {
    const pkg = JSON.parse(readFileSync(path.join(root, "package.json"), "utf8")) as Record<string, Record<string, string> | undefined>;
    return names.some((name) => FIELDS.some((f) => Object.hasOwn(pkg[f] ?? {}, name)));
  } catch {
    return true;
  }
}

/** Whether an install in `root` runs no scripts. In a workspace it is about every package's list, not only `root`'s. */
export function runsNoScripts(root: string): boolean {
  const top = detectPackageManager(root).root;
  const { markers, packages } = findWorkspace(top, nodeWorkspaceFs);
  const members = markers.some((m) => m === "workspaces" || m === "pnpm-workspace.yaml") ? packages.map((p) => p.dir) : [];
  return [...new Set([root, top, ...members])].some(listsPartPackage);
}

/** `installPackages`, or a test's own. */
export type InstallListed = (root: string, noScripts: boolean) => Promise<string | null>;

/**
 * Installs what `root` lists after `files` in it were written, when package.json is one of them; resolves with why it
 * failed, or null.
 *
 * An install is about all of package.json, and a design's first one does install all of it, since its node_modules starts
 * empty. So one package of a part in the list turns scripts off for the whole install: when it holds both kinds, no
 * scripts is the safe answer.
 */
export async function installListed(
  root: string,
  files: readonly string[],
  install: InstallListed = (dir, noScripts) => installPackages(dir, undefined, noScripts),
): Promise<string | null> {
  if (!files.some((f) => /(^|\/)package\.json$/.test(f))) return null;
  return install(root, runsNoScripts(root));
}
