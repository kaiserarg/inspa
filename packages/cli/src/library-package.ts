/**
 * A React library asked for by its package name: what the registry says about it, and adding it. The registry is asked
 * with npm from the project's folder, so a company's own `.npmrc` (its registry and its token) is the one used.
 */
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { DESIGN_LIBRARIES, installedAt, packageComponents, parsePackageInput, readLibrarySettings } from "@inspa/core";
import { ensurePackageManager, spawnLines } from "./launcher/package-manager.js";

export interface FoundPackage {
  name: string;
  /** What the registry calls this one, when Inspa knows the library. */
  known?: string;
  version: string;
  description: string;
  license: string;
  /** What it asks of the project, one plain line each. */
  needs: string[];
  /** Already added or installed. */
  inUse: boolean;
  /** Why it can't be added here. */
  blocked?: string;
}

export class PackageLookupError extends Error {}

interface Manifest {
  name?: string;
  version?: string;
  description?: string;
  license?: unknown;
  peerDependencies?: Record<string, string>;
  peerDependenciesMeta?: Record<string, { optional?: boolean }>;
  dependencies?: Record<string, string>;
}

/** `npm view`, as JSON. */
async function view(root: string, spec: string, name: string): Promise<Manifest> {
  const npm = await ensurePackageManager("npm");
  if (!npm.ok) throw new PackageLookupError("npm isn't on this computer, and Inspa couldn't download it.");
  const lines: string[] = [];
  const fields = ["name", "version", "description", "license", "peerDependencies", "peerDependenciesMeta", "dependencies"];
  const done = await spawnLines(npm.bin, ["view", spec, ...fields, "--json", "--loglevel=silent", "--no-update-notifier"], {
    cwd: root,
    env: { ...process.env, ...npm.env },
    timeoutMs: 30_000,
    onLine: (line) => void lines.push(line),
  }).done;
  const text = lines.filter((l) => !/^npm /i.test(l)).join("\n");
  let answer: unknown;
  try {
    answer = JSON.parse(text.slice(Math.max(0, text.search(/[[{]/))));
  } catch {
    answer = undefined;
  }
  // A range that several versions fit gets one answer each, the newest last.
  const one = (Array.isArray(answer) ? answer.at(-1) : answer) as (Manifest & { error?: { code?: string } }) | undefined;
  if (done.code !== 0 || !one || one.error) {
    const code = one?.error?.code;
    if (code === "E404" || (done.code === 0 && !one))
      throw new PackageLookupError(`There is no package called ${name}, or this computer isn't allowed to see it.`);
    if (code === "E401" || code === "E403") throw new PackageLookupError(`The registry didn't let this computer see ${name}. Check the project's .npmrc.`);
    throw new PackageLookupError(`Couldn't ask the registry about ${name}. Check the network and try again.`);
  }
  return one;
}

/** The newest version of a package, as the project's own registry has it. Throws {@link PackageLookupError}. */
export async function latestVersion(root: string, name: string): Promise<string> {
  const { version } = await view(root, name, name);
  if (!version) throw new PackageLookupError(`The registry names no version of ${name}.`);
  return version;
}

/** Whether React `major` is one a declared range accepts (`^18.0.0 || ^19.0.0`, `>=17`). A range it can't read does. */
export function reactFits(range: string, major: number): boolean {
  return range.split("||").some((part) => {
    const from = /^\s*(>=|>|\^|~|=|v)?\s*(\d+)/.exec(part);
    if (!from) return true;
    const low = Number(from[2]);
    if (!from[1]?.startsWith(">")) {
      // `16.8.0 - 19` and `18 <20` are ranges too.
      const high = /(?:-\s*|<=?\s*)(\d+)/.exec(part)?.[1];
      return high ? major >= low && major <= Number(high) : major === low;
    }
    const below = /<\s*(\d+)/.exec(part)?.[1];
    return major >= low && (!below || major < Number(below));
  });
}

const majorOf = (range: string | undefined): number | undefined => {
  const m = /(\d+)/.exec(range ?? "");
  return m ? Number(m[1]) : undefined;
};

function dependenciesOf(root: string): Record<string, string> {
  try {
    const p = JSON.parse(readFileSync(path.join(root, "package.json"), "utf8")) as Record<string, Record<string, string> | undefined>;
    return { ...p.peerDependencies, ...p.devDependencies, ...p.dependencies };
  } catch {
    return {};
  }
}

/** Why it can't go into this project, in the words `libraryStatuses` uses. */
function blockedBy(name: string, manifest: Manifest, project: Readonly<Record<string, string>>): string | undefined {
  const react = manifest.peerDependencies?.react ?? manifest.dependencies?.react;
  if (!react) return `${name} isn't a React library.`;
  if (!project.react) return `${name} needs a React project.`;
  const have = majorOf(project.react);
  if (have !== undefined && !reactFits(react, have)) return `${name} needs React ${react}. This project has ${have}.`;
  const tailwind = manifest.peerDependencies?.tailwindcss;
  if (tailwind && !manifest.peerDependenciesMeta?.tailwindcss?.optional) {
    const own = majorOf(project.tailwindcss);
    if (own === undefined) return `${name} needs Tailwind, which this project doesn't use.`;
    if (!reactFits(tailwind, own)) return `${name} needs Tailwind ${tailwind}. This project has ${own}.`;
  }
  return undefined;
}

/** What `input` (a name, an install command or an npm link) names, against this project. */
export async function findPackage(root: string, input: string): Promise<FoundPackage> {
  const asked = parsePackageInput(input);
  if (!asked) throw new PackageLookupError("That isn't a package name, an install command or an npm link.");
  const manifest = await view(root, asked.spec, asked.name);
  const name = asked.name;
  const project = dependenciesOf(root);
  const known = DESIGN_LIBRARIES.find((l) => l.marker === name);
  const inUse = !!readLibrarySettings(root).added?.includes(name);
  const license = typeof manifest.license === "string" ? manifest.license : ((manifest.license as { type?: string } | undefined)?.type ?? "");
  const needs = Object.entries(manifest.peerDependencies ?? {})
    .filter(([p]) => !manifest.peerDependenciesMeta?.[p]?.optional)
    .map(([p, range]) => `${p} ${range}`);
  const blocked = inUse ? undefined : blockedBy(name, manifest, project);
  return {
    name,
    ...(known ? { known: known.id } : {}),
    version: manifest.version ?? "",
    description: manifest.description ?? "",
    license,
    needs,
    inUse,
    ...(blocked ? { blocked } : {}),
  };
}

/** The peers of `name` the project doesn't have yet, which its package manager may not install by itself. */
export function missingPeers(root: string, name: string): string[] {
  const dir = installedAt(root, name);
  if (!dir || !existsSync(path.join(dir, "package.json"))) return [];
  const m = JSON.parse(readFileSync(path.join(dir, "package.json"), "utf8")) as Manifest;
  return Object.entries(m.peerDependencies ?? {})
    .filter(([p]) => !m.peerDependenciesMeta?.[p]?.optional && !installedAt(root, p))
    .map(([p, range]) => `${p}@${range}`);
}

/** Whether what was installed gives the project anything to use. */
export const hasComponents = (root: string, name: string): boolean => packageComponents(root, name).length > 0;
