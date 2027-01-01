/**
 * Copying a part of the library that new pages use into the project for an agent, while it works (its tool
 * `add_library_part`). It is planned, refused and written as for a person (library-add-from.ts), with two differences:
 *
 * - the files belong to the agent's change: they are in its diff and its one step in History, and go back with it;
 * - packages are only listed in package.json. Inspa installs them when the change lands, so "Ask before installing
 *   packages" holds here as it does for a package the agent lists itself: the change waits for a yes first.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import {
  libraryById,
  LIBRARY_FILE,
  type ListedPart,
  MAX_LISTED_PARTS,
  namedRegistries,
  quotable,
  readLibrarySettings,
  runWriter,
  writeFileAtomicSync,
} from "@inspa/core";
import { LibraryAddError, type Runner } from "./library-add.js";
import { addFrom, type AddFromOptions, packageName, SeenPlans } from "./library-add-from.js";
import { latestVersion } from "./library-package.js";
import { listRegistry, type RegistryGet, RegistryError } from "./registry.js";

/** What a page can be built with, the closest to a single component first. */
const KINDS = ["ui", "component", "block", "hook"];

/** The parts of a registry to tell agents about, and how many it has; none when it has no list. */
export async function partsToTell(template: string, get?: RegistryGet): Promise<{ parts?: number; list?: ListedPart[] }> {
  try {
    const { parts } = await listRegistry(template, get ? { get } : {});
    const list = KINDS.flatMap((kind) => parts.filter((p) => p.kind === kind && !p.refused))
      .slice(0, MAX_LISTED_PARTS)
      .map((p) => ({ name: p.name, about: quotable(p.description || p.title) }));
    return { parts: parts.length, ...(list.length ? { list } : {}) };
  } catch (e) {
    if (e instanceof RegistryError && ["missing", "web-page", "format"].includes(e.problem)) return {};
    throw e;
  }
}

/** The address of a library the project keeps by its link, or why Inspa can't read it. */
export function keptAddress(root: string, name: string): string {
  const { url, signIn } = namedRegistries(root)[name] ?? {};
  if (signIn || !url?.includes("{name}"))
    throw new LibraryAddError(`${name} in components.json asks you to sign in in a way Inspa can't: it sends one key, as a header or in the address.`);
  return url;
}

/** The ranges to list for `specs`: the newest version where the library names none. */
async function rangesOf(root: string, specs: readonly string[], latest: NonNullable<AddFromOptions["latest"]>): Promise<Map<string, string>> {
  const ranges = new Map<string, string>();
  for (const spec of specs) {
    const name = packageName(spec);
    ranges.set(name, spec === name ? `^${await latest(root, name)}` : spec.slice(name.length + 1));
  }
  return ranges;
}

/** Lists packages in package.json. Installs nothing, and waits for nothing between reading the file and writing it. */
const listOnly =
  (root: string, before: (file: string) => void, known: ReadonlyMap<string, string>): Runner =>
  async (cmd) => {
    if ("bin" in cmd) return "No command runs here.";
    const ranges = Object.fromEntries(cmd.packages.map(packageName).map((name) => [name, known.get(name)!]));
    const file = path.join(root, "package.json");
    const text = readFileSync(file, "utf8");
    const pkg = JSON.parse(text) as Record<string, Record<string, string> | undefined>;
    const field = cmd.dev ? "devDependencies" : "dependencies";
    const all = Object.entries({ ...pkg[field], ...ranges }).sort(([a], [b]) => (a < b ? -1 : 1));
    const out = `${JSON.stringify({ ...pkg, [field]: Object.fromEntries(all) }, null, /\n([ \t]+)"/.exec(text)?.[1] ?? "  ")}\n`;
    before("package.json");
    writeFileAtomicSync(file, text.includes("\r\n") ? out.replace(/\n/g, "\r\n") : out, "utf8");
    return null;
  };

export interface RunPart {
  /** The part's own files; empty when it was in the project already. */
  files: string[];
  /** What package.json lists now that it didn't. */
  packages: string[];
}

/** An agent may ask for several at once, and each plan has to see what the one before it wrote. */
let turn: Promise<unknown> = Promise.resolve();

/** Adds the part `name` for the agent that is at work in `root`. Throws `RegistryError` or {@link LibraryAddError} with nothing changed. */
export function addPartForRun(root: string, name: string, from: AddFromOptions = {}): Promise<RunPart> {
  const next = turn.then(() => add(root, name, from));
  turn = next.catch(() => undefined);
  return next;
}

async function add(root: string, name: string, { get, latest = latestVersion }: AddFromOptions): Promise<RunPart> {
  const run = runWriter(root);
  if (!run) throw new LibraryAddError("Only an agent that is at work in Inspa's chat can do this.");
  const { newScreens, registries } = readLibrarySettings(root);
  if (!newScreens || libraryById(newScreens) || !registries?.[newScreens])
    throw new LibraryAddError("New pages in this project don't use a library whose parts are copied in, so there is nothing to add from.");
  const plans = new SeenPlans(root, get);
  const { id, plan } = await plans.look(keptAddress(root, newScreens), name);
  const seen = plans.find(id)!;
  plans.forget(id);
  if (!plan.files.length && !plan.styles) return { files: [], packages: [] };
  const packages = [...plan.packages, ...plan.devPackages];
  // All of them before the first write: this asks the network, and the run may be stopped meanwhile.
  const known = await rangesOf(root, packages, latest).catch((e: unknown) => {
    throw new LibraryAddError(`Couldn't add ${plan.title}. ${(e as Error).message} Nothing was changed.`);
  });
  const files = await addFrom(root, seen, listOnly(root, run.before, known), { run });
  return { files: files.filter((f) => f !== LIBRARY_FILE && f !== "package.json"), packages };
}
