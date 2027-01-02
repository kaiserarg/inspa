/**
 * Where each project's designs are kept for other people, and what this computer put in a project's own GitHub
 * (share-github.ts). Kept with the settings, so that every design of a project has the same answer.
 */
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { GithubShareSchema, type GithubShare, type SharePlace } from "@inspa/protocol";
import { configDir, type Env } from "./config-dir.js";
import { projectKey } from "./project-key.js";
import { githubOnly } from "./share-policy.js";

export type KeptOnGithub = NonNullable<GithubShare["link"]>;

interface Kept {
  /** By project. */
  places: Record<string, unknown>;
  /** By pull request, `owner/name#12`. */
  github: Record<string, unknown>;
}

const fileOf = (env?: Env) => join(configDir(env), "share-places.json");

function read(env?: Env): Kept {
  try {
    const kept = JSON.parse(readFileSync(fileOf(env), "utf8")) as Partial<Kept> | null;
    return { places: kept?.places ?? {}, github: kept?.github ?? {} };
  } catch {
    return { places: {}, github: {} };
  }
}

/** Throws when it can't be written: a choice that is lost would send the next design to the wrong place. */
function write(env: Env | undefined, kept: Kept): void {
  const file = fileOf(env);
  mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
  writeFileSync(`${file}.${process.pid}.tmp`, JSON.stringify(kept), { mode: 0o600 });
  renameSync(`${file}.${process.pid}.tmp`, file);
}

/**
 * What the person chose for this project, also before it got its address on GitHub; undefined until then. A project that
 * allows GitHub only leaves no choice.
 */
export async function sharePlace(env: Env | undefined, root: string): Promise<SharePlace | undefined> {
  if (githubOnly(root)) return "github";
  const { places } = read(env);
  // Looking at a project writes nothing in it: its key is made for the first choice.
  if (!Object.keys(places).length) return undefined;
  const { key, earlier } = await projectKey(root);
  const place = [key, ...[...earlier].reverse()].map((k) => places[k]).find((p) => p !== undefined);
  return place === "cloud" || place === "github" ? place : undefined;
}

export async function choosePlace(env: Env | undefined, root: string, place: SharePlace): Promise<void> {
  const { key } = await projectKey(root);
  const kept = read(env);
  kept.places[key] = place;
  write(env, kept);
}

/** GitHub's names are the same in capitals and small letters. */
const nameOf = (repo: string, pullRequest: number) => `${repo.toLowerCase()}#${pullRequest}`;

export function keptOnGithub(env: Env | undefined, repo: string, pullRequest: number): KeptOnGithub | null {
  const found = GithubShareSchema.shape.link.safeParse(read(env).github[nameOf(repo, pullRequest)]);
  return found.success ? found.data : null;
}

/** Null: nothing is there any more. What can't be written is lost, never what the person did on GitHub. */
export function keepOnGithub(env: Env | undefined, repo: string, pullRequest: number, link: KeptOnGithub | null): void {
  const kept = read(env);
  if (link) kept.github[nameOf(repo, pullRequest)] = link;
  else delete kept.github[nameOf(repo, pullRequest)];
  try {
    write(env, kept);
  } catch (e) {
    console.error("Couldn't keep what was sent to GitHub:", (e as Error).message);
  }
}
