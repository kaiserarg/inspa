/**
 * What is pasted into Add a library when it isn't a package name: a registry's address, a site's address, a short name
 * such as `@acme` that the project's settings know, or the `shadcn add` command from a library's page. A command is
 * only read, never run. What it finds is a library in shadcn's registry format (registry.ts). Nothing is written here.
 */
import { componentsJsonState, namedRegistries, readLibrarySettings, type RegistryKeyUse } from "@inspa/core";
import type { SeenPlans } from "./library-add-from.js";
import { KeyWanted, listRegistry, type RegistryGet, type RegistryListing, registryLink, RegistryError, type RegistryPlan, SHADCN } from "./registry.js";
import { covers, keyAddress, type RegistryKeys, type RegistryKeyView, shownAddress } from "./registry-keys.js";

export type LinkInput =
  /** An address: a registry's, or a site's. */
  | { kind: "address"; url: string }
  /** A registry by its short name, with a part of it when one is named. */
  | { kind: "name"; name: string; part?: string }
  /** The one thing a command adds: an address of a part, a part of a named registry, or (no `name`) one of shadcn/ui's. */
  | { kind: "command"; url?: string; name?: string; part?: string };

const COMMAND = /^(?:npx|pnpm|yarn|bunx|bun|npm)\s+(?:(?:dlx|exec|x|-y|--yes|--bun|--)\s+)*shadcn(?:-ui)?(?:@[\w.-]+)?(?:\s+--)?\s+add(?=\s|$)/;
/** Flags of `shadcn add` that take the next word. */
const TAKES_VALUE = new Set(["-c", "--cwd", "-p", "--path"]);
const NAME = /^@[A-Za-z0-9][\w-]{0,63}$/;

const no = (message: string) => new RegistryError("link", message);

function commandInput(rest: string): LinkInput {
  const words: string[] = [];
  const all = rest.split(/\s+/).filter(Boolean);
  for (let i = 0; i < all.length; i++) {
    const word = all[i]!;
    if (["&&", "||", ";", "|", "&"].includes(word)) throw no("That is more than one command. Paste the `shadcn add` part alone.");
    if (word.startsWith("-")) {
      if (TAKES_VALUE.has(word)) i++;
      continue;
    }
    words.push(word.replace(/^(["'])(.*)\1$/, "$2"));
  }
  if (!words.length) throw no("That command names no component. Paste it with the name or address at its end.");
  if (words.length > 1) throw no(`That command names ${words.length} components. Paste it with one at a time.`);
  const [word = ""] = words;
  if (/^https?:\/\//i.test(word)) return { kind: "command", url: word };
  const [, registry, part = ""] = /^(?:(@[A-Za-z0-9][\w-]*)\/)?([A-Za-z0-9][\w.-]*)$/.exec(word) ?? [];
  if (!part) throw no(`Inspa can't tell which component \`${word.slice(0, 80)}\` is. Paste the address of the library instead.`);
  return { kind: "command", part, ...(registry && registry !== "@shadcn" ? { name: registry } : {}) };
}

/** What the text asks for, or null when it is for the package search. `known`: the registries the project names. */
export function parseLibraryInput(input: string, known: (name: string) => boolean): LinkInput | null {
  const text = input.trim().replace(/^\$\s+/, "");
  const command = COMMAND.exec(text);
  if (command) return commandInput(text.slice(command[0].length));
  if (/\s/.test(text) || /^(?:https?:\/\/)?(?:www\.)?npmjs\.(?:com|org)\//i.test(text)) return null;
  if (/^https?:\/\//i.test(text) || text.includes("{name}")) return { kind: "address", url: text };
  // `acme.design/r/registry.json`: a package name without a scope has no `/`.
  if (/^[\w-]+(?:\.[\w-]+)+\//.test(text)) return { kind: "address", url: `https://${text}` };
  if (NAME.test(text)) return { kind: "name", name: text };
  // `@acme/button` is a package name too: it is a part only when the project names `@acme`.
  const [, name, part] = /^(@[\w-]+)\/([A-Za-z0-9][\w.-]*)$/.exec(text) ?? [];
  return name && known(name) ? { kind: "name", name, part: part! } : null;
}

/** A library that was found, before anything is added. */
export interface FoundRegistry {
  title: string;
  /** What to show and open. */
  link: string;
  /** Under which short name to keep it; none for shadcn/ui, which every project knows. */
  name?: string;
  /** Its address with `{name}`, when it may be kept. */
  url?: string;
  site?: string;
  /** How it takes its key, for the project's files; and the person's own, without the key itself. */
  key?: RegistryKeyUse;
  mine?: RegistryKeyView;
  /** How many parts it lists; none when it has no list. */
  parts?: number;
  more?: boolean;
  /** The one part the text names, with what adding it does. */
  part?: { name: string; id: string; plan: RegistryPlan };
  /** Why the named part, or the library, can't be added. */
  blocked?: string;
  /** Kept in the project already, with how it takes its key. */
  kept: boolean;
}

const HELP = "Paste the address of its registry.json, or the `npx shadcn add …` command from one of its pages.";
/** A part's address that leads nowhere, as opposed to a network that failed. */
const NOT_THERE = new Set(["missing", "web-page", "format"]);
const notThere = (e: unknown): e is RegistryError => e instanceof RegistryError && NOT_THERE.has(e.problem);

async function listAt(template: string, get?: RegistryGet): Promise<RegistryListing | null> {
  try {
    return await listRegistry(template, get ? { get } : {});
  } catch (e) {
    if (notThere(e)) return null;
    throw e;
  }
}

/** Finds the list of a site: `/r/registry.json` and `/registry.json`, under the address as given and then at its root. */
async function atSite(url: URL, get?: RegistryGet): Promise<{ template: string; list: RegistryListing }> {
  const under = url.pathname.replace(/\/+$/, "");
  const bases = [...new Set([under, ""])].map((p) => `${url.origin}${p}`);
  for (const template of bases.flatMap((b) => [`${b}/r/{name}.json`, `${b}/{name}.json`])) {
    const list = await listAt(template, get);
    if (list) return { template, list };
  }
  throw no(`${url.hostname} isn't a library Inspa can read: there is no list of components at /r/registry.json or /registry.json. ${HELP}`);
}

/** An address as `URL` has it, refusing what registry.ts would refuse. */
function address(text: string): URL {
  registryLink(`${new URL("/", safe(text)).href}{name}.json`);
  return safe(text);
}
function safe(text: string): URL {
  try {
    return new URL(text);
  } catch {
    throw no("That isn't a link to a library.");
  }
}

/** A library's address with names filled in. */
const sample = (template: string) => template.replaceAll("{name}", "registry").replaceAll("{style}", "style");

const slug = (text: string) =>
  text
    .toLowerCase()
    .replace(/^@/, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40)
    .replace(/-+$/, "");

/** The short name to keep an address under: the one it has already, else one that is free. */
function nameFor(root: string, url: string | undefined, wanted: string): string {
  const named = namedRegistries(root);
  const same = url && Object.keys(named).find((n) => named[n]!.url === url);
  if (same) return same;
  const base = slug(wanted) || "library";
  for (let i = 1; ; i++) {
    const name = `@${base}${i > 1 ? `-${i}` : ""}`;
    if (name !== "@shadcn" && !named[name] && !readLibrarySettings(root).registries?.[name]) return name;
  }
}

/** A library that only answers with a key: what the person is asked. */
export interface NeededKey {
  address: string;
  /** What asked for it. */
  url: string;
  /** How components.json says it is sent. */
  use?: RegistryKeyUse;
}

export function neededKey(root: string, e: KeyWanted): NeededKey {
  const { address, url } = e;
  if (!address) throw no("That library asks for a key, and its address isn't one Inspa can keep a key for.");
  const use = Object.values(namedRegistries(root)).find((r) => {
    const at = r.key && r.url && keyAddress(r.url);
    return at && covers(at, url);
  })?.key;
  return { address, url, ...(use ? { use } : {}) };
}

/** `@acme` → `ACME_KEY`. */
const variableFor = (name: string) => `${slug(name).replaceAll("-", "_").toUpperCase()}_KEY`.replace(/^(?=\d)/, "_");

/** Reads what `input` asks for; null when it is a package name. Throws {@link RegistryError}, and {@link KeyWanted} when it takes a key. */
export async function lookUpLink(root: string, input: string, plans: SeenPlans, keys: RegistryKeys, get?: RegistryGet): Promise<FoundRegistry | null> {
  const named = namedRegistries(root);
  const asked = parseLibraryInput(input, (n) => Object.hasOwn(named, n));
  if (!asked) return null;

  let template = "";
  /** A key is for the library's whole address, which one part's own may say less of (`…/{style}/{name}.json`). */
  const whole = (e: unknown) => {
    const at = e instanceof KeyWanted && template ? keyAddress(template) : null;
    if (e instanceof KeyWanted && at && covers(at, e.url)) e.address = at;
    return e;
  };
  const tryList = (at: string) =>
    listAt(at, get).catch((e: unknown) => {
      throw whole(e);
    });
  let part: string | undefined;
  let list: RegistryListing | null = null;
  let as: string | undefined;
  const shadcn = asked.kind === "command" && !asked.url && !asked.name;

  if (shadcn) {
    template = SHADCN;
    part = asked.part;
  } else if (asked.kind !== "address" && asked.name) {
    const entry = named[asked.name];
    if (!entry) throw no(`components.json doesn't name ${asked.name} yet. Paste the library's address instead, or add ${asked.name} to "registries" there.`);
    if (entry.signIn || !entry.url?.includes("{name}"))
      throw no(`${asked.name} in components.json asks you to sign in in a way Inspa can't: it sends one key, as a header or in the address.`);
    template = entry.url;
    part = asked.part;
    as = asked.name;
    list = await tryList(template);
    if (!list && !part) throw no(`${asked.name} in components.json leads to no list of components. ${HELP}`);
  } else {
    const text = "url" in asked ? asked.url! : "";
    if (text.includes("{name}")) {
      template = registryLink(text).template;
      list = await tryList(template);
      if (!list) throw no(`${safe(sample(template)).hostname} has no list of components there. ${HELP}`);
    } else {
      const url = address(text);
      if (asked.kind === "command" || url.pathname.endsWith(".json")) {
        const link = registryLink(url.href);
        template = link.template;
        part = link.part;
        if (asked.kind === "command" && !part) throw no("That command's address is a list, not one component. Paste the address itself instead.");
        list = await tryList(template);
        if (!list && !part) throw no(`${url.hostname} isn't a library Inspa can read: that address has no list of components. ${HELP}`);
      } else ({ template, list } = await atSite(url, get));
    }
  }

  let planned: FoundRegistry["part"];
  let blocked: string | undefined;
  if (part) {
    try {
      const { id, plan } = await plans.look(template, part);
      planned = { name: part, id, plan };
    } catch (e) {
      if (!(e instanceof RegistryError)) throw e;
      // The key that works for the list is the right one, and not enough for this part.
      const mine = e instanceof KeyWanted && e.status === 403 && list ? keys.find(e.url) : undefined;
      if (e instanceof KeyWanted && !(mine && covers(mine.address, sample(template)))) throw whole(e);
      // No list and no such part: it is no library at all.
      if (!list && !shadcn && NOT_THERE.has(e.problem)) throw no(`${e.message} It doesn't look like a library. ${HELP}`);
      if (!mine && e.problem !== "refused" && e.problem !== "too-big") throw e;
      blocked = mine ? `Your key for ${shownAddress(mine.address)} doesn't include ${part}.` : e.message;
    }
  }

  const host = safe(sample(template)).hostname;
  if (shadcn)
    return {
      title: "shadcn/ui",
      link: "https://ui.shadcn.com",
      ...(planned ? { part: planned } : {}),
      ...(blocked ? { blocked } : {}),
      kept: false,
    };
  // What stands after a `?` may be a key, and the settings are committed with the project.
  const keyed = template.includes("?");
  if (keyed && !as)
    blocked ??=
      "This address has something after a ?, which may be a key, so Inspa doesn't keep it. Paste the address without it, and Inspa asks for the key when the library wants one.";
  const url = keyed ? undefined : template;
  const title = list?.name || as?.slice(1) || host;
  const name = as ?? nameFor(root, url, title === host ? host.split(".").at(-2) || host : title);
  const mine = keys.find(sample(template));
  const key = named[name]?.key ?? (mine && url ? { in: mine.in, name: mine.name, before: mine.before, variable: variableFor(name) } : undefined);
  const was = readLibrarySettings(root).registries?.[name];
  return {
    title,
    link: list?.homepage || `https://${host}`,
    name,
    ...(url ? { url } : {}),
    ...(key ? { key } : {}),
    ...(mine ? { mine: keys.view(sample(template))! } : {}),
    ...(list?.homepage ? { site: list.homepage } : {}),
    ...(list ? { parts: list.parts.length, ...(list.more ? { more: true } : {}) } : {}),
    ...(planned ? { part: planned } : {}),
    ...(blocked ? { blocked } : {}),
    kept: !!was && (!key || !!was.key),
  };
}

/** What Add does, in plain lines. */
export function linkPlan(root: string, found: FoundRegistry): string[] {
  const lines: string[] = [];
  if (found.name && !found.kept) {
    const state = componentsJsonState(root);
    const inJson = state === "ok" && found.url ? `, and as ${found.name} in components.json` : "";
    lines.push(`Keeps ${found.title} in this project's library settings${inJson}`);
    if (found.key)
      lines.push(
        `Your key stays on this computer. ${inJson ? `components.json says \${${found.key.variable}} in its place, so others use their own` : "Others are asked for their own"}`,
      );
    if (state !== "ok") lines.push(`${state === "none" ? "This project has no components.json" : "components.json can't be read"}, so only Inspa keeps it`);
  }
  const plan = found.part?.plan;
  if (!plan) lines.push("Copies no component into your project yet");
  else if (!plan.files.length && !plan.styles) lines.push(`${plan.title} is in your project already`);
  else {
    for (const f of plan.files) lines.push(`Copies ${f.path}`);
    if (plan.styles) lines.push(`Adds styles to ${plan.styles.file}`);
    const packages = [...plan.packages, ...plan.devPackages];
    if (packages.length) lines.push(`Installs ${packages.join(", ")}`);
  }
  return lines;
}
