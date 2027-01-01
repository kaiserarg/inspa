/**
 * How each project's canvas was left, in Inspa's own config folder (never in the person's code): one file per project
 * folder, so two with the same name don't share it, and one for the person.
 */
import { createHash, randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, realpathSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { configDir, type Env } from "./config-dir.js";

export interface Kept {
  rev: string;
  values: Record<string, string>;
}

/** Names the project by where it is. */
export function projectId(root: string): string {
  let at = resolve(root);
  try {
    at = realpathSync(at);
  } catch {
    // Gone or unreadable: its path still names it.
  }
  return createHash("sha256").update(at).digest("hex").slice(0, 32);
}

export const viewFile = (env: Env, name: string) => join(configDir(env), "view", `${name}.json`);

/** Null when nothing was kept yet, or the file can't be read. */
export function readKeptView(file: string): Kept | null {
  try {
    const kept = JSON.parse(readFileSync(file, "utf8")) as Partial<Kept> | null;
    if (!kept || typeof kept.rev !== "string" || !kept.values || typeof kept.values !== "object") return null;
    const values = Object.fromEntries(Object.entries(kept.values).filter(([, v]) => typeof v === "string"));
    return { rev: kept.rev, values };
  } catch {
    return null;
  }
}

/** Takes the changes into the file. `was`: what it was before, so a page knows whether it missed a save. */
export function saveKeptView(file: string, changes: Record<string, string | null>): { was: string | null; rev: string } {
  const before = readKeptView(file);
  const values = new Map(Object.entries(before?.values ?? {}));
  for (const [key, value] of Object.entries(changes)) {
    if (value === null) values.delete(key);
    else values.set(key, value);
  }
  const rev = randomUUID();
  mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
  const tmp = `${file}.${process.pid}.tmp`;
  writeFileSync(tmp, JSON.stringify({ rev, values: Object.fromEntries(values) }), { mode: 0o600 });
  renameSync(tmp, file);
  return { was: before?.rev ?? null, rev };
}
