/**
 * The keys of libraries that want one (registry.ts): kept in `registry-keys.json` in the person's own Inspa settings
 * folder (0600), as mcp-servers.ts keeps its own, and never in a project, a message or an answer to the browser.
 *
 * A key belongs to one address, a site and a folder on it. {@link withKeys} sends it there and nowhere else: whoever reads
 * a library only ever holds addresses and answers without it, so it can't reach a plan, a file or an error either.
 */
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { mkdir } from "node:fs/promises";
import path from "node:path";
import { type RegistryKeyUse, userConfigDir, writeFileAtomic } from "@inspa/core";
import type { RegistryGet } from "./registry.js";

const FILE = "registry-keys.json";
/** A shorter one could be a word of the library's code, and couldn't be told from it ({@link withKeys}). */
const SHORTEST = 8;
const LONGEST = 4000;
/** Stands where a library's answer had the key in it. */
export const KEY_REMOVED = "INSPA_KEY_REMOVED";
/** Headers that say how a request is made, not who makes it. */
const NOT_A_KEY =
  /^(?:host|connection|content-.*|transfer-encoding|accept(?:-.*)?|user-agent|upgrade|te|trailer|expect|keep-alive|proxy-.*|sec-.*|__proto__)$/i;

/** Said to the person as it is. */
export class KeyRefused extends Error {}

type Use = Omit<RegistryKeyUse, "variable">;

export interface RegistryKey extends Use {
  /** Where it goes: everything under this. */
  address: string;
  key: string;
}
interface Saved extends RegistryKey {
  id: string;
  /** What asked for it, to try another key on. */
  asked: string;
}

/** One, as the browser sees it. */
export interface RegistryKeyView {
  id: string;
  /** Where it goes, without the `https://`. */
  address: string;
  in: Use["in"];
  name: string;
}

/** The site and folder a library's address (with `{name}`) is in, or null when a name stands in its site. */
export function keyAddress(template: string): string | null {
  const fixed = template.split(/[{?#]/)[0]!;
  const folder = fixed.slice(0, fixed.lastIndexOf("/") + 1);
  if (!/^https:\/\/[^/\\]+\//i.test(folder)) return null;
  try {
    return new URL(folder).href;
  } catch {
    return null;
  }
}

/** Whether a link is at an address or under it. */
export function covers(address: string, link: string): boolean {
  const [at, url] = [new URL(address), new URL(link)];
  if (url.protocol !== "https:" || url.origin !== at.origin || !url.pathname.startsWith(at.pathname)) return false;
  // A server may read these as a step out of the folder.
  return !/%(?:2e|2f|5c)/i.test(url.pathname.slice(at.pathname.length));
}

export const shownAddress = (address: string): string => address.replace(/^https:\/\//, "").replace(/\/$/, "");

/** What the person typed, as it is sent. `hint`: how components.json says it goes. */
export function readKey(address: string, raw: { key: string; in: string; name: string }, hint?: Use): RegistryKey {
  const where = raw.in === "param" ? "param" : "header";
  const name = raw.name.trim();
  let key = raw.key.trim();
  if (!/^[\w-]{1,100}$/.test(name) || NOT_A_KEY.test(name))
    throw new KeyRefused(`A key can't be sent as "${name.slice(0, 40)}". Look on the library's website for its name.`);
  if (key.includes("${")) throw new KeyRefused("That is the name of a variable. Paste the key itself.");
  let before = "";
  if (hint && hint.in === where && hint.name.toLowerCase() === name.toLowerCase()) before = hint.before;
  // A key with a word in front of it (`Basic …`) says itself how it goes.
  else if (where === "header" && name.toLowerCase() === "authorization" && !/^(?!bearer )\S+ /i.test(key)) before = "Bearer ";
  if (before && key.toLowerCase().startsWith(before.toLowerCase())) key = key.slice(before.length).trim();
  if (!/^[\x20-\x7e]+$/.test(key) || key.length < SHORTEST || key.length > LONGEST)
    throw new KeyRefused(`That doesn't look like a key. It has at least ${SHORTEST} letters, digits or signs.`);
  return { address, in: where, name, before, key };
}

/** Takes the key out of an answer, in each way it may be written there. */
function without(key: string): (text: string) => string {
  const secret = key.split(" ").pop()!;
  const all = [key, ...(secret.length >= SHORTEST ? [secret] : [])].flatMap((k) => [
    k,
    encodeURIComponent(k),
    new URLSearchParams({ k }).toString().slice(2),
    JSON.stringify(k).slice(1, -1),
  ]);
  const forms = [...new Set(all)].sort((a, b) => b.length - a.length);
  return (text) => forms.reduce((t, form) => t.replaceAll(form, KEY_REMOVED), text);
}

function cleanBody(body: string, clean: (text: string) => string): string {
  try {
    // Read first: JSON can spell the same letters in several ways.
    return clean(JSON.stringify(JSON.parse(body.replace(/^\uFEFF/, ""), (_, v: unknown) => (typeof v === "string" ? clean(v) : v))));
  } catch {
    return clean(body);
  }
}

/** Asks with the key of the address, when there is one. */
export function withKeys(get: RegistryGet, find: (link: string) => RegistryKey | undefined): RegistryGet {
  return async (url, max, signal) => {
    const k = find(url.href);
    if (!k || !covers(k.address, url.href)) return get(url, max, signal);
    const asked = new URL(url);
    if (k.in === "param") asked.searchParams.set(k.name, k.before + k.key);
    const answer = await get(asked, max, signal, k.in === "header" ? { [k.name]: k.before + k.key } : undefined);
    if (!answer) return null;
    const clean = without(k.key);
    const { location, ...rest } = answer;
    const next = location === undefined ? undefined : onward(location, asked, k, clean);
    return { ...rest, ...(next ? { location: next } : {}), body: cleanBody(answer.body, clean) };
  };
}

/** Where a redirect leads, without the key that many servers copy into it; nothing when it is still in there. */
function onward(location: string, from: URL, k: RegistryKey, clean: (text: string) => string): string | undefined {
  try {
    const to = new URL(location, from);
    if (k.in === "param" && to.searchParams.has(k.name)) to.searchParams.delete(k.name);
    return clean(to.href) === to.href ? to.href : undefined;
  } catch {
    return undefined;
  }
}

export function createRegistryKeys(o: { env?: NodeJS.ProcessEnv /** The settings folder; default the person's. */; dir?: string } = {}) {
  const file = path.join(o.dir ?? userConfigDir(o.env ?? process.env), FILE);
  const all = (): Saved[] => {
    try {
      const read = JSON.parse(readFileSync(file, "utf8")) as { keys?: Saved[] };
      return Array.isArray(read.keys) ? read.keys : [];
    } catch {
      return [];
    }
  };
  let writing: Promise<unknown> = Promise.resolve();
  /** One change at a time, each on what the file says then: another project's window may have written it. */
  const change = (edit: (list: Saved[]) => Saved[]): Promise<void> => {
    const next = writing.then(async () => {
      await mkdir(path.dirname(file), { recursive: true, mode: 0o700 });
      await writeFileAtomic(file, `${JSON.stringify({ keys: edit(all()) }, null, 2)}\n`, "utf8", 0o600);
    });
    writing = next.catch(() => undefined);
    return next;
  };
  /** The one for a link: of two, the one for the smaller folder. */
  const find = (link: string): Saved | undefined =>
    all()
      .filter((k) => covers(k.address, link))
      .sort((a, b) => b.address.length - a.address.length)[0];
  return {
    find,
    byId: (id: string): Saved | undefined => all().find((k) => k.id === id),
    view(link: string): RegistryKeyView | undefined {
      const k = find(link);
      return k && { id: k.id, address: shownAddress(k.address), in: k.in, name: k.name };
    },
    /** Keeps it, in place of what that address and the folders in it had. */
    save: (key: RegistryKey, asked: string): Promise<void> =>
      change((list) => [...list.filter((k) => !covers(key.address, k.address)), { id: randomUUID(), ...key, asked }]),
    remove: (id: string): Promise<void> => change((list) => list.filter((k) => k.id !== id)),
  };
}

export type RegistryKeys = ReturnType<typeof createRegistryKeys>;
