/**
 * Unsent messages, in Inspa's own config folder beside how the canvas was left (`view-state.ts`): a file for each chat,
 * and one for each picture or file it holds, so that typing doesn't write the pictures again.
 */
import { createHash } from "node:crypto";
import { mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { configDir, type Env } from "./config-dir.js";

export type Draft = { attachments: Array<{ id: string; data?: string } & Record<string, unknown>> } & Record<string, unknown>;

export const draftsDir = (env: Env, project: string) => join(configDir(env), "view", `${project}.drafts`);

const hash = (s: string) => createHash("sha256").update(s).digest("hex").slice(0, 32);

function put(file: string, text: string): void {
  writeFileSync(`${file}.${process.pid}.tmp`, text, { mode: 0o600 });
  renameSync(`${file}.${process.pid}.tmp`, file);
}

const read = (file: string): string | undefined => {
  try {
    return readFileSync(file, "utf8");
  } catch {
    return undefined;
  }
};

const names = (dir: string): string[] => {
  try {
    return readdirSync(dir);
  } catch {
    return [];
  }
};

/** Every chat's draft with its pictures. One that can't be read is left out; a lost picture leaves its name. */
export function readDrafts(dir: string): Record<string, Draft> {
  const out: Record<string, Draft> = {};
  for (const name of names(dir)) {
    if (!name.endsWith(".json")) continue;
    try {
      const { key, draft } = JSON.parse(read(join(dir, name)) ?? "") as { key: string; draft: Draft };
      const chat = name.slice(0, -".json".length);
      const attachments = draft.attachments.map((a) => {
        const data = read(join(dir, `${chat}.${hash(a.id)}.data`));
        return data === undefined ? a : { ...a, data };
      });
      out[key] = { ...draft, attachments };
    } catch {
      // Half written or not ours.
    }
  }
  return out;
}

export function saveDraft(dir: string, key: string, draft: Draft | null): void {
  const chat = hash(key);
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const keep = new Set<string>();
  if (draft) {
    const attachments = draft.attachments.map(({ data, ...a }) => {
      const file = `${chat}.${hash(a.id)}.data`;
      keep.add(file);
      if (data !== undefined) put(join(dir, file), data);
      return a;
    });
    put(join(dir, `${chat}.json`), JSON.stringify({ key, draft: { ...draft, attachments } }));
    keep.add(`${chat}.json`);
  }
  for (const name of names(dir)) if (name.startsWith(`${chat}.`) && !keep.has(name)) rmSync(join(dir, name), { force: true });
}
