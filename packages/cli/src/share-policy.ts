/**
 * `"share": "github"` in a project's inspa.config.json: its designs are shared through its own GitHub only, and nothing of
 * it is sent to Inspa Cloud. The file is committed, so it holds for everybody who works on the project. What sends to
 * Inspa Cloud asks {@link mayUseCloud} right before it does, whatever the page or a command asked for.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { projectFolder } from "./project-key.js";

const FILE = "inspa.config.json";

export interface GithubOnly {
  /** One sentence for the person. */
  why: string;
  /** The file doesn't say it in a way Inspa knows, so the stricter reading holds until it does. */
  problem: boolean;
}

/** Its message is a sentence for the person. */
export class SharePolicyError extends Error {
  readonly status = 409;
}

const UNREADABLE = `Inspa can't read this project's ${FILE}, so its designs can be shared through GitHub only until that file is fixed.`;

type Config = Record<string, unknown>;

/** Undefined: there is no such file. Throws when it can't be read. */
function configAt(dir: string): Config | undefined {
  let text: string;
  try {
    text = readFileSync(path.join(dir, FILE), "utf8");
  } catch (e) {
    if (["ENOENT", "ENOTDIR"].includes((e as NodeJS.ErrnoException).code ?? "")) return undefined;
    throw e;
  }
  const raw: unknown = JSON.parse(text);
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error("expected an object");
  return raw as Config;
}

function saidIn(dir: string): GithubOnly | null {
  let config: Config | undefined;
  try {
    config = configAt(dir);
  } catch {
    return { why: UNREADABLE, problem: true };
  }
  if (!config || !Object.hasOwn(config, "share")) return null;
  if (config.share === "github") return { why: `${FILE} allows GitHub only.`, problem: false };
  const value = JSON.stringify(config.share).slice(0, 40);
  return {
    why: `"share" in this project's ${FILE} is ${value}, which Inspa doesn't know, so it allows GitHub only. Write "github" there, or remove it.`,
    problem: true,
  };
}

/** `dir` and the folders over it, up to the top of its repository. */
function upToRepository(dir: string): string[] {
  const dirs = [path.resolve(dir)];
  for (;;) {
    const at = dirs.at(-1)!;
    if (existsSync(path.join(at, ".git"))) return dirs;
    const up = path.dirname(at);
    if (up === at) return dirs.slice(0, 1);
    dirs.push(up);
  }
}

/**
 * Whether the project at `root` may be shared through GitHub only; null when it may use Inspa Cloud too. `root` can be a
 * design's own copy of the project, made before the file said so or changed since: the project's own file counts as well.
 */
export function githubOnly(root: string): GithubOnly | null {
  for (const dir of new Set([root, projectFolder(root)].flatMap(upToRepository))) {
    const said = saidIn(dir);
    if (said) return said;
  }
  return null;
}

/** Throws when nothing of this project may be sent to Inspa Cloud. */
export function mayUseCloud(root: string): void {
  const only = githubOnly(root);
  if (only) throw new SharePolicyError(`${only.why} Nothing was sent to Inspa Cloud.`);
}

/** The switch in Settings: writes it in the project's own file, whose other settings stay. */
export function setGithubOnly(root: string, on: boolean): void {
  let config: Config | undefined;
  try {
    config = configAt(root);
  } catch {
    throw new SharePolicyError(`Inspa can't read this project's ${FILE}, so it changed nothing. Fix that file first.`);
  }
  if (!on && upToRepository(root).slice(1).some(saidIn))
    throw new SharePolicyError(`The ${FILE} in a folder above this project sets this too. Change it there.`);
  if (on ? config?.share === "github" : !config || !Object.hasOwn(config, "share")) return;
  const { share: _, ...rest } = config ?? {};
  writeFileSync(path.join(root, FILE), `${JSON.stringify(on ? { ...rest, share: "github" } : rest, null, 2)}\n`);
}
