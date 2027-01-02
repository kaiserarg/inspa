/**
 * Adding one part of somebody else's library (registry.ts) to the project: exactly what the person was shown.
 *
 * A plan stays here, with the answers it was made from, and the browser only names it. So the files that are written are
 * the ones that were shown and passed the checks, whatever the library serves by then. Just before writing, the same
 * answers are planned again, without the network: when that gives something else, the project has changed since (a part
 * it builds on is gone, a style name is taken), and the person has to look again.
 */
import { randomUUID } from "node:crypto";
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, rmdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { LIBRARY_FILE, readLibrarySettings, type RunWriter, writeLibrarySettings } from "@inspa/core";
import { LibraryAddError, restartBundler, type Runner, runTool } from "./library-add.js";
import { detectPackageManager } from "./launcher/package-manager.js";
import { knownPartPackages, notePartPackages } from "./part-packages.js";
import { filesInTheWay, getPublic, planPart, type RegistryAnswer, type RegistryGet, registryLink, type RegistryPlan } from "./registry.js";
import type { RegistryKeys } from "./registry-keys.js";

/** Plans kept, the newest: each may hold some megabytes of answers. */
const KEPT_PLANS = 10;
/** What a package manager may write beside package.json. */
const LOCKFILES = ["package-lock.json", "npm-shrinkwrap.json", "pnpm-lock.yaml", "pnpm-workspace.yaml", "yarn.lock", "bun.lock", "bun.lockb"];

export interface AddFromOptions {
  /** Tests pass their own. */
  get?: RegistryGet;
  runner?: Runner;
  /** The newest version of a package, for one that an agent's part needs (library-run-part.ts). */
  latest?: (root: string, name: string) => Promise<string>;
  /** The keys of libraries; default the person's own. */
  keys?: RegistryKeys;
}

export interface SeenPlan {
  plan: RegistryPlan;
  /** The library's site, for messages. */
  site: string;
  /** Plans the same again, for the project at `root`, from the answers of the first time. */
  again: (root: string) => Promise<RegistryPlan>;
}

/**
 * Shown plans, by a random id, for every project in this process. Not for one folder: a plan may be looked at in the
 * project and added from its design copy, which Inspa makes at the first write and serves by routes of its own.
 */
const SHOWN = new Map<string, SeenPlan>();

/** The plans that were shown, by an id. */
export class SeenPlans {
  constructor(
    private readonly root: string,
    private readonly ask: RegistryGet = getPublic,
  ) {}

  /** Reads a part and plans it. Throws `RegistryError`; writes nothing. */
  async look(link: string, name?: string): Promise<{ id: string; plan: RegistryPlan }> {
    const answers = new Map<string, RegistryAnswer | null>();
    const plan = await planPart(this.root, link, name, {
      get: async (url, max, signal) => {
        const answer = await this.ask(url, max, signal);
        answers.set(url.href, answer);
        return answer;
      },
    });
    const replay: RegistryGet = async (url) => {
      const answer = answers.get(url.href);
      if (answer === undefined) throw new Error("It wasn't asked for the first time.");
      return answer;
    };
    const id = randomUUID();
    SHOWN.set(id, { plan, site: new URL(registryLink(link).template).hostname, again: (root) => planPart(root, link, name, { get: replay }) });
    for (const old of SHOWN.keys()) if (SHOWN.size > KEPT_PLANS) SHOWN.delete(old);
    return { id, plan };
  }

  find(id: string): SeenPlan | undefined {
    return SHOWN.get(id);
  }

  forget(id: string): void {
    SHOWN.delete(id);
  }
}

/** The name in `name@range`, as a plan lists packages. */
export const packageName = (spec: string): string => spec.replace(/(?<=.)@.*$/s, "");

/** More to write once the part is there; `keep` is told of every file before it changes. Resolves with those files. */
export type More = (keep: (file: string) => void) => Promise<string[]>;

/** `run`: for an agent at work, whose files they are then. `more`: for a person, as part of the same write. Never both: `more` doesn't ask whether a run was stopped. */
export type AddFor = { run?: RunWriter; more?: undefined } | { more: More; run?: undefined };

/** Writes what the plan shows and installs its packages. Resolves with the files; throws {@link LibraryAddError} with nothing changed. */
export async function addFrom(root: string, { plan, site, again }: SeenPlan, runner: Runner = runTool, { run, more }: AddFor = {}): Promise<string[]> {
  const { title, files, styles, packages, devPackages, origins } = plan;
  const no = (why: string) => new LibraryAddError(`Couldn't add ${title}. ${why} Nothing was changed.`);
  if (!files.length && !styles && !more) throw new LibraryAddError(`${title} is already in this project.`);

  const check = async (installed: boolean) => {
    const clashes = filesInTheWay(
      root,
      files.map((f) => f.path),
    );
    if (clashes.length) throw no(`${clashes.join(", ")} ${clashes.length > 1 ? "are" : "is"} in your project already, and Inspa doesn't write over a file.`);
    const key = (p: RegistryPlan) => JSON.stringify([p.files, p.styles, ...(installed ? [] : [p.packages, p.devPackages])]);
    const now = await again(root).catch(() => null);
    if (!now || key(now) !== key(plan)) throw no("Your project has changed since you looked at it. Look at it again, then add it.");
  };
  await check(false);

  // Every file this changes, as it was (null: not there), to put back when a step fails.
  const before = new Map<string, Buffer | null>();
  const folders: string[] = [];
  const keep = (file: string) => void (before.has(file) || before.set(file, existsSync(file) ? readFileSync(file) : null));
  const folderOf = (file: string) => {
    const first = mkdirSync(path.dirname(file), { recursive: true });
    if (!first) return;
    for (let dir = path.dirname(file); dir.length >= first.length; dir = path.dirname(dir)) folders.push(dir);
  };
  const changed: string[] = [];
  const manifest = path.join(root, "package.json");
  /** package.json as this call wrote it for a run. */
  let listed: Buffer | undefined;
  const installs = [
    { packages, dev: false },
    { packages: devPackages, dev: true },
  ].filter((i) => i.packages.length);
  try {
    if (installs.length) {
      await notePartPackages(root, [...packages, ...devPackages].map(packageName));
      const pm = detectPackageManager(root);
      keep(manifest);
      // For a run nothing is installed here, so the lockfiles stay as they are.
      if (!run) for (const dir of new Set([root, pm.root])) for (const f of LOCKFILES) keep(path.join(dir, f));
      for (const install of installs) {
        const why = await runner({ pm, cwd: root, noScripts: true, ...install });
        if (why) throw no(why);
        if (run) listed = readFileSync(manifest);
      }
      changed.push("package.json");
      // That can take minutes, and the person's own editor is open.
      await check(true);
    }
    for (const { path: rel, content } of files) {
      const file = path.join(root, rel);
      run?.before(rel);
      folderOf(file);
      // `wx` fails when the file is there, and then it isn't ours to take away again. Once it is open it is ours, also
      // when the disk has no room for the rest.
      const fd = openSync(file, "wx");
      before.set(file, null);
      try {
        writeFileSync(fd, content);
      } finally {
        closeSync(fd);
      }
      changed.push(rel);
    }
    if (styles) {
      const sheet = path.join(root, styles.file);
      run?.before(styles.file);
      keep(sheet);
      const css = readFileSync(sheet, "utf8");
      const block = `\n\n/* ${plan.name}, from ${site} */\n${styles.css}`;
      writeFileSync(sheet, css.trimEnd() + (css.includes("\r\n") ? block.replace(/\n/g, "\r\n") : block));
      changed.push(styles.file);
    }
    const sources = files.flatMap((f) => {
      const from = origins[f.path];
      return from ? [[f.path, { part: f.part, from: from.replace(/\?.*$/s, "") }] as const] : [];
    });
    if (sources.length || installs.length) {
      const settings = path.join(root, LIBRARY_FILE);
      run?.before(LIBRARY_FILE);
      keep(settings);
      folderOf(settings);
      const now = readLibrarySettings(root);
      writeLibrarySettings(root, {
        ...now,
        ...(sources.length ? { copied: { ...now.copied, ...Object.fromEntries(sources) } } : {}),
        partPackages: knownPartPackages(root, [...packages, ...devPackages].map(packageName)),
      });
      changed.push(LIBRARY_FILE);
    }
    if (more) changed.push(...(await more(keep)));
  } catch (e) {
    const left: string[] = [];
    for (const [file, was] of before) {
      try {
        // The run may have been stopped meanwhile, and its files put back: what is there now belongs to whoever came next.
        if (run && file === manifest && !(listed && existsSync(file) && readFileSync(file).equals(listed))) continue;
        if (was) writeFileSync(file, was);
        else if (existsSync(file)) rmSync(file);
      } catch {
        left.push(path.relative(root, file));
      }
    }
    // The inner ones first.
    for (const dir of folders.sort((a, b) => b.length - a.length)) {
      try {
        rmdirSync(dir);
      } catch {
        /* something else is in it by now */
      }
    }
    if (left.length) throw new LibraryAddError(`Couldn't add ${title}, and Inspa couldn't put back ${left.join(", ")}.`);
    throw e instanceof LibraryAddError ? e : no("Inspa couldn't write its files.");
  }
  if (run) for (const file of changed) run.after(file);
  else if (installs.length) restartBundler(root);
  return changed;
}
