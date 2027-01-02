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
 */
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { ensureScratchDir, projectOf, readLibrarySettings, SCRATCH_DIR, writeFileAtomicSync } from "@inspa/core";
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

/** Whether the lists leave open which packages came with a part. Ask before you write to either of them. */
function notKnown(root: string): boolean {
  const own = partPackages(root);
  if (!own || own.includes(ANY)) return true;
  const noFile = !existsSync(fileOf(root));
  // A copy's part starts the project's list, so the project's own parts count too.
  return [root, projectOf(root)].some((dir) => {
    const { copied, partPackages: shared } = readLibrarySettings(dir);
    return shared ? shared.includes(ANY) : !!copied && noFile;
  });
}

/** Writes `names` down. Call it before package.json lists them. */
export async function notePartPackages(root: string, names: readonly string[]): Promise<void> {
  await ensureScratchDir(projectOf(root));
  const known = partPackages(root);
  // One that can't be read turns scripts off for every install, and stays that way.
  if (!known) return;
  const all = new Set([...known, ...names, ...(notKnown(root) ? [ANY] : [])]);
  writeFileAtomicSync(fileOf(root), `${JSON.stringify([...all].sort(), null, 2)}\n`, "utf8");
}

/** `names` with the ones written down before, for `inspa/library.json`. */
export function knownPartPackages(root: string, names: readonly string[]): string[] {
  const any = notKnown(root) ? [ANY] : [];
  return [...new Set([...(readLibrarySettings(root).partPackages ?? []), ...(partPackages(root) ?? []), ...names, ...any])].sort();
}

/** Whether `root`'s package.json lists a package that came with a part. What can't be read counts as a yes. */
function listsPartPackage(root: string): boolean {
  if (notKnown(root)) return true;
  const names = knownPartPackages(root, []);
  if (!names.length) return false;
  try {
    const pkg = JSON.parse(readFileSync(path.join(root, "package.json"), "utf8")) as Record<string, Record<string, string> | undefined>;
    const fields = ["dependencies", "devDependencies", "optionalDependencies", "peerDependencies"];
    return names.some((name) => fields.some((f) => Object.hasOwn(pkg[f] ?? {}, name)));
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
