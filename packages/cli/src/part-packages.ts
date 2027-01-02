/**
 * Packages that came with a part of somebody else's library. A registry decides what its parts need, so these never run
 * their install scripts, also when something else is the reason for an install.
 *
 * Inspa writes down their names before it lists them in package.json, whatever else the part brings. The list is the
 * project's, in `.inspa/`, and holds for everything Inspa keeps under it: designs and the copies agents work in. It only
 * grows: an undo changes nothing in it, and a package that package.json doesn't list is ignored.
 */
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { ensureScratchDir, projectOf, SCRATCH_DIR, writeFileAtomicSync } from "@inspa/core";
import { installPackages } from "./library-add.js";

const fileOf = (root: string): string => path.join(projectOf(root), SCRATCH_DIR, "part-packages.json");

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

/** Writes `names` down. Call it before package.json lists them. */
export async function notePartPackages(root: string, names: readonly string[]): Promise<void> {
  await ensureScratchDir(projectOf(root));
  const known = partPackages(root);
  // One that can't be read turns scripts off for every install, and stays that way.
  if (known) writeFileAtomicSync(fileOf(root), `${JSON.stringify([...new Set([...known, ...names])].sort(), null, 2)}\n`, "utf8");
}

/** Whether `root`'s package.json lists a package that came with a part. What can't be read counts as a yes. */
function listsPartPackage(root: string): boolean {
  const names = partPackages(root);
  if (!names?.length) return !names;
  try {
    const pkg = JSON.parse(readFileSync(path.join(root, "package.json"), "utf8")) as Record<string, Record<string, string> | undefined>;
    const fields = ["dependencies", "devDependencies", "optionalDependencies", "peerDependencies"];
    return names.some((name) => fields.some((f) => Object.hasOwn(pkg[f] ?? {}, name)));
  } catch {
    return true;
  }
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
  return install(root, listsPartPackage(root));
}
