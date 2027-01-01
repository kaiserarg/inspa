/**
 * Libraries in shadcn's registry format that a project has added: kept in the library settings (library.ts) and, when
 * the project has a components.json, under its `registries` too, where shadcn's own tool looks. Inspa never makes a
 * components.json for this: its being there says that the project uses shadcn/ui.
 */
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { writeFileAtomicSync } from "./atomic-write.js";
import { LIBRARY_FILE, type LinkedRegistry, readLibrarySettings, REGISTRY_NAME, type RegistryKeyUse, writeLibrarySettings } from "./library.js";

export const COMPONENTS_JSON = "components.json";

export interface NamedRegistry {
  /** Its address with `{name}`; none when the entry is in a shape Inspa can't read. */
  url?: string;
  /** The one key it wants. */
  key?: RegistryKeyUse;
  /** It wants more than one key, or something else Inspa can't send. */
  signIn: boolean;
}

type Json = Record<string, unknown>;
const isObject = (v: unknown): v is Json => !!v && typeof v === "object" && !Array.isArray(v);

const VARIABLE = /^((?:[\w-]+ )?)\$\{([A-Za-z_]\w*)\}$/;

/**
 * One of components.json's `registries` (https://ui.shadcn.com/docs/registry/authentication). A variable in it is only a
 * name here: Inspa asks the person for the key and never looks the variable up, since a project could name any other.
 */
export function readRegistryEntry(value: unknown): NamedRegistry {
  const text = typeof value === "string" ? value : isObject(value) && typeof value.url === "string" ? value.url : undefined;
  if (!text) return { signIn: false };
  const keys: RegistryKeyUse[] = [];
  let other = false;
  const take = (where: RegistryKeyUse["in"], name: string, v: unknown): boolean => {
    const [, before = "", variable = ""] = (typeof v === "string" && VARIABLE.exec(v)) || [];
    if (variable && /^[\w-]{1,100}$/.test(name)) keys.push({ in: where, name, before, variable });
    return !!variable;
  };
  const [address = "", query = ""] = text.split(/\?(.*)/s);
  const pairs = query.split("&").filter((pair) => {
    const [, name = "", v = ""] = /^([^=]*)=?(.*)$/s.exec(pair) ?? [];
    return pair && !take("param", name, v);
  });
  const { headers, params } = isObject(value) ? value : ({} as Json);
  for (const [name, v] of Object.entries(isObject(params) ? params : {}))
    if (!take("param", name, v)) {
      // Not a key, such as a version: part of the address.
      if (typeof v === "string" && !v.includes("${")) pairs.push(`${encodeURIComponent(name)}=${encodeURIComponent(v)}`);
      else other = true;
    }
  for (const [name, v] of Object.entries(isObject(headers) ? headers : {})) if (!take("header", name, v)) other = true;
  const url = pairs.length ? `${address}?${pairs.join("&")}` : address;
  return { url, ...(keys.length === 1 ? { key: keys[0]! } : {}), signIn: other || keys.length > 1 || url.includes("${") };
}

/** What components.json says for a library: its address, with the key's variable when it wants one. */
function entryFor({ url, key }: Pick<LinkedRegistry, "url" | "key">): unknown {
  return key ? { url, [key.in === "header" ? "headers" : "params"]: { [key.name]: `${key.before}\${${key.variable}}` } } : url;
}
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** components.json as it is: null when there is none, `"broken"` when it can't be read. */
function componentsJson(root: string): { data: Json; text: string } | "broken" | null {
  const file = path.join(root, COMPONENTS_JSON);
  if (!existsSync(file)) return null;
  try {
    const text = readFileSync(file, "utf8");
    const data: unknown = JSON.parse(text);
    return isObject(data) ? { data, text } : "broken";
  } catch {
    return "broken";
  }
}

/** Whether the project's components.json can take a registry: `"none"` when there is no such file. */
export function componentsJsonState(root: string): "ok" | "none" | "broken" {
  const found = componentsJson(root);
  return found === null ? "none" : found === "broken" ? "broken" : "ok";
}

/** Every registry the project names: its components.json first, then what Inspa keeps without one. */
export function namedRegistries(root: string): Record<string, NamedRegistry> {
  const out: Record<string, NamedRegistry> = {};
  for (const [name, r] of Object.entries(readLibrarySettings(root).registries ?? {}))
    if (r.url) out[name] = { url: r.url, ...(r.key ? { key: r.key } : {}), signIn: false };
  const found = componentsJson(root);
  const own = found && found !== "broken" && isObject(found.data.registries) ? found.data.registries : {};
  for (const [name, value] of Object.entries(own)) {
    if (!REGISTRY_NAME.test(name)) continue;
    out[name] = readRegistryEntry(value);
  }
  return out;
}

/** Writes `registries` back with the file's own indent and line ends. */
function writeRegistries(root: string, { data, text }: { data: Json; text: string }, registries: Json): void {
  const indent = /\n([ \t]+)"/.exec(text)?.[1] ?? "  ";
  const next = { ...data, registries };
  if (!Object.keys(registries).length) delete (next as Json).registries;
  const out = `${JSON.stringify(next, null, indent)}\n`;
  writeFileAtomicSync(path.join(root, COMPONENTS_JSON), text.includes("\r\n") ? out.replace(/\n/g, "\r\n") : out, "utf8");
}

/** Keeps a library under `name`. Returns the files it changed, from the project's root. */
export function keepRegistry(root: string, name: string, entry: Omit<LinkedRegistry, "wrote">): string[] {
  const files = [LIBRARY_FILE];
  const found = componentsJson(root);
  const settings = readLibrarySettings(root);
  const was = settings.registries?.[name];
  let wrote = false;
  if (found && found !== "broken" && entry.url) {
    const own = isObject(found.data.registries) ? found.data.registries : {};
    // Or Inspa's own entry from before the library wanted a key.
    const mine = was?.wrote && same(own[name], entryFor(was)) && !same(own[name], entryFor(entry));
    if (!Object.hasOwn(own, name) || mine) {
      writeRegistries(root, found, { ...own, [name]: entryFor(entry) });
      files.push(COMPONENTS_JSON);
      wrote = true;
    }
  }
  writeLibrarySettings(root, {
    ...settings,
    registries: {
      ...settings.registries,
      [name]: { ...(was?.list ? { list: was.list } : {}), ...entry, ...(wrote || was?.wrote ? { wrote: true as const } : {}) },
    },
  });
  return files;
}

/** Takes a library out again; parts copied from it stay. An entry in components.json goes only when Inspa wrote it and nobody changed it. */
export function removeRegistry(root: string, name: string): string[] {
  const settings = readLibrarySettings(root);
  const entry = settings.registries?.[name];
  if (!entry) return [];
  const { [name]: _, ...rest } = settings.registries!;
  const { registries: __, newScreens, ...rest0 } = settings;
  const others = { ...rest0, ...(newScreens && newScreens !== name ? { newScreens } : {}) };
  const files = [LIBRARY_FILE];
  const found = componentsJson(root);
  if (entry.wrote && found && found !== "broken" && isObject(found.data.registries) && same(found.data.registries[name], entryFor(entry))) {
    const { [name]: ___, ...kept } = found.data.registries;
    writeRegistries(root, found, kept);
    files.push(COMPONENTS_JSON);
  }
  writeLibrarySettings(root, { ...others, ...(Object.keys(rest).length ? { registries: rest } : {}) });
  return files;
}
