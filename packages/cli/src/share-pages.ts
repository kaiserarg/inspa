/**
 * Which pages the person chose for a link, by version, kept on this computer so that an update holds the same ones. A
 * version made elsewhere has no entry: the editor then asks, unless Inspa Cloud says which pages it has.
 */
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { SharedPagesSchema, type SharedLinkDetail, type SharedPages } from "@inspa/protocol";
import { configDir, type Env } from "./config-dir.js";

type Kept = Record<string, Record<string, unknown> | undefined>;

const fileOf = (env?: Env) => join(configDir(env), "share-pages.json");

function readKept(env?: Env): Kept {
  try {
    const kept: unknown = JSON.parse(readFileSync(fileOf(env), "utf8"));
    return kept && typeof kept === "object" ? (kept as Kept) : {};
  } catch {
    return {};
  }
}

/** A choice that can't be written is asked for again: it never fails what the person did. */
function writeKept(env: Env | undefined, kept: Kept): void {
  const file = fileOf(env);
  try {
    mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
    writeFileSync(`${file}.${process.pid}.tmp`, JSON.stringify(kept), { mode: 0o600 });
    renameSync(`${file}.${process.pid}.tmp`, file);
  } catch (e) {
    console.error("Couldn't keep the pages of a link:", (e as Error).message);
  }
}

export function keepPages(env: Env | undefined, link: SharedLinkDetail, pages: SharedPages): void {
  const kept = readKept(env);
  kept[link.id] = { ...kept[link.id], [link.version]: pages.map(({ name, route }) => ({ name, route })) };
  writeKept(env, kept);
}

export function forgetPages(env: Env | undefined, id: string): void {
  const kept = readKept(env);
  if (!kept[id]) return;
  delete kept[id];
  writeKept(env, kept);
}

/** The link with the pages of the version people see, when either this computer or Cloud knows them. */
export function withPages(env: Env | undefined, link: SharedLinkDetail): SharedLinkDetail {
  const { pages: theirs, ...rest } = link;
  const known = [readKept(env)[link.id]?.[link.version], theirs].map((p) => SharedPagesSchema.safeParse(p)).find((p) => p.success);
  return known ? { ...rest, pages: known.data } : rest;
}
