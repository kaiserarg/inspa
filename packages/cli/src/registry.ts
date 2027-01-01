/**
 * Reads any library published in shadcn's registry format (https://ui.shadcn.com/docs/registry): what parts it has, and
 * for one part a plan of what adding it takes, with the parts it builds on. Nothing is written here.
 *
 * Whoever made the registry is a stranger, so:
 * - only https, never to an address on this computer or its network (link-fetch.ts), with limits on size, number and time;
 * - files go in the project's component, lib and hook folders and nowhere else, and never over one that is there;
 * - a part that needs environment variables or a look for the whole app, or whose styles reach further than the part
 *   (registry-styles.ts), is refused with the reason in plain words.
 *
 * The code of a part is a stranger's code all the same, like a package's: nothing here says that it is safe to run.
 */
import { existsSync, readdirSync, readFileSync, realpathSync, statSync } from "node:fs";
import { builtinModules } from "node:module";
import path from "node:path";
import { draftImportResolver, moduleImports, readRegistryEntry } from "@inspa/core";
import { partColors, tailwindCss } from "./library-add.js";
import { readCapped, requestPinned, resolveHop } from "./link-fetch.js";
import { covers, KEY_REMOVED, keyAddress, shownAddress } from "./registry-keys.js";
import {
  checkCss,
  codeWords,
  type CssNode,
  cssFromJson,
  cssFromVars,
  learnStyles,
  parseCss,
  printCss,
  type ProjectStyles,
  StyleRefused,
} from "./registry-styles.js";

export const REGISTRY_LIMITS = {
  /** One answer: the largest public registries list their parts in about 0.6 MB. */
  bytes: 4 * 1024 * 1024,
  /** Everything one call reads. */
  totalBytes: 12 * 1024 * 1024,
  requests: 60,
  redirects: 3,
  /** One call, with all it reads. */
  timeoutMs: 30_000,
  /** Parts in a list. */
  listed: 5000,
  /** Files in a plan, and the characters in one. */
  files: 100,
  fileChars: 1024 * 1024,
  /** Characters of CSS that a part brings outside its files. */
  styleChars: 100_000,
};

export type RegistryProblem =
  /** The link isn't one to a registry. */
  | "link"
  /** No answer, or an error. */
  | "unreachable"
  /** A web page came back instead of data. */
  | "web-page"
  /** It wants a key, or another one: {@link KeyWanted}. */
  | "key"
  /** The library has no such part. */
  | "missing"
  /** The answer isn't in the format. */
  | "format"
  /** Over one of {@link REGISTRY_LIMITS}. */
  | "too-big"
  /** It asks for something Inspa doesn't do to a project. */
  | "refused";

/** The message is for people, as it is. */
export class RegistryError extends Error {
  constructor(
    readonly problem: RegistryProblem,
    message: string,
  ) {
    super(message);
  }
}

/** The library answers only with a key (registry-keys.ts). */
export class KeyWanted extends RegistryError {
  /** The site and folder the key would be for. */
  address: string | null;
  constructor(
    /** What was asked for. */
    readonly url: string,
    readonly status: number,
  ) {
    super("key", `${new URL(url).hostname} asks for a key. Paste its address in Add a library to give yours.`);
    this.address = keyAddress(url);
  }
}

export interface RegistryPart {
  /** What {@link planPart} takes. */
  name: string;
  title: string;
  description: string;
  /** `ui`, `component`, `block`, `hook`, `example`, … (the format's type, without `registry:`). */
  kind: string;
  /** Why it can't be added, when the list says so already. A part without one can still be refused once it is read. */
  refused?: string;
}

export interface RegistryListing {
  name: string;
  /** Its website, or empty. */
  homepage: string;
  parts: RegistryPart[];
  /** The library has more parts than it listed. */
  more: boolean;
}

export interface PlannedFile {
  /** Where it goes, from the project's root, with `/`. Nothing is there yet. */
  path: string;
  /** Its code, with imports that work in this project. */
  content: string;
  /** The part it belongs to. */
  part: string;
}

export interface RegistryPlan {
  name: string;
  title: string;
  /** The parts that get added, the ones it builds on first. */
  parts: string[];
  /** Parts, and single files, that the project has already. They stay as they are. */
  reused: string[];
  files: PlannedFile[];
  /** The address each file came from, by its path; the helper Inspa writes itself has none. */
  origins: Record<string, string>;
  /** Packages to install (`motion`, `cobe@^0.6.4`), without those in package.json. */
  packages: string[];
  devPackages: string[];
  /** CSS for the end of the project's own stylesheet, or null. */
  styles: { file: string; css: string } | null;
  /** Names the part has a value for and the project or Tailwind too (`--primary`): the project's counts. */
  kept: string[];
}

/** One answer from a server; redirects aren't followed. */
export interface RegistryAnswer {
  status: number;
  type: string;
  location?: string;
  body: string;
}
/**
 * Asks for one address, reading at most `max` bytes, or answers null when that address isn't on the public internet.
 * `headers`: a key, for this address alone.
 */
export type RegistryGet = (url: URL, max: number, signal: AbortSignal, headers?: Readonly<Record<string, string>>) => Promise<RegistryAnswer | null>;

export interface RegistryOptions {
  /** Tests pass their own. */
  get?: RegistryGet;
  timeoutMs?: number;
}

/** What {@link planPart} and {@link listRegistry} ask with. */
export const getPublic: RegistryGet = async (url, max, signal, headers) => {
  const addrs = await resolveHop(url);
  if (!addrs) return null;
  const res = await requestPinned(url, addrs, signal, { accept: "application/json", "user-agent": "inspa", ...headers });
  const status = res.statusCode ?? 0;
  const { location } = res.headers;
  return { status, type: String(res.headers["content-type"] ?? ""), ...(location ? { location } : {}), body: await readCapped(res, max) };
};

type Json = Record<string, unknown>;
const isObject = (v: unknown): v is Json => !!v && typeof v === "object" && !Array.isArray(v);
/** A stranger's words for the screen: one line, of a length that fits. */
const words = (v: unknown, max: number) =>
  typeof v === "string"
    ? v
        .replace(/[\p{C}\s]+/gu, " ")
        .trim()
        .slice(0, max)
    : "";
const PART_NAME = /^[A-Za-z0-9][\w.-]{0,99}$/;

/** Reads JSON from a registry; one reader for everything a call needs, so the limits hold for all of it. */
class Reader {
  private requests = 0;
  private bytes = 0;
  private readonly signal: AbortSignal;
  private readonly get: RegistryGet;

  constructor(options: RegistryOptions) {
    this.signal = AbortSignal.timeout(options.timeoutMs ?? REGISTRY_LIMITS.timeoutMs);
    this.get = options.get ?? getPublic;
  }

  async json(link: string, what: string): Promise<Json> {
    const data = await this.read(link, what);
    if (!isObject(data)) throw new RegistryError("format", `What ${httpsUrl(link).hostname} answered isn't a library Inspa can read.`);
    return data;
  }

  /** What is at a link, whatever shape it has; null when it isn't JSON. */
  async read(link: string, what: string): Promise<unknown> {
    let url = httpsUrl(link);
    const site = url.hostname;
    const start = url.href;
    for (let hop = 0; ; hop++) {
      const answer = await this.ask(url);
      if (answer.status >= 300 && answer.status < 400 && answer.location) {
        if (hop >= REGISTRY_LIMITS.redirects) throw new RegistryError("unreachable", `${site} keeps sending Inspa on to another address.`);
        url = httpsUrl(answer.location, url);
        continue;
      }
      if (answer.status === 404 || answer.status === 410) throw new RegistryError("missing", `${site} has no ${what}.`);
      // Some sites answer with a page now and then: a check for robots, or their front page.
      if (/text\/html|application\/xhtml/i.test(answer.type) || /^\s*</.test(answer.body))
        throw new RegistryError("web-page", `${site} answered with a web page instead of the library's data. Try again in a minute.`);
      if ((answer.status === 401 || answer.status === 403) && url.origin !== new URL(SHADCN).origin) {
        // Nobody is asked for a key to an address they didn't give: the person has to name the other one themselves.
        const [from, to] = [keyAddress(start), keyAddress(url.href)];
        if (url.href !== start && !(from && covers(from, url.href)))
          throw new RegistryError(
            "unreachable",
            `${site} sends Inspa on to ${shownAddress(to ?? url.origin)}, which asks for a key. Paste that address instead.`,
          );
        throw new KeyWanted(start, answer.status);
      }
      if (answer.status < 200 || answer.status >= 300)
        throw new RegistryError("unreachable", `${site} answered with an error (${answer.status}). Try again later.`);
      try {
        return JSON.parse(answer.body.replace(/^\uFEFF/, ""));
      } catch {
        return null;
      }
    }
  }

  private async ask(url: URL): Promise<RegistryAnswer> {
    const site = url.hostname;
    const tooBig = () => new RegistryError("too-big", `${site} sends more than Inspa reads for one part or list.`);
    if (++this.requests > REGISTRY_LIMITS.requests) throw tooBig();
    const max = Math.min(REGISTRY_LIMITS.bytes, REGISTRY_LIMITS.totalBytes - this.bytes);
    const late = new Promise<never>((_, reject) => {
      const stop = () => reject(new Error("timeout"));
      if (this.signal.aborted) stop();
      else this.signal.addEventListener("abort", stop, { once: true });
    });
    let answer: RegistryAnswer | null;
    try {
      answer = await Promise.race([this.get(url, max + 1, this.signal), late]);
    } catch {
      throw new RegistryError("unreachable", this.signal.aborted ? `${site} took too long to answer.` : `Inspa couldn't reach ${site}.`);
    }
    if (!answer) throw new RegistryError("link", `${site} isn't an address on the public internet.`);
    const size = Buffer.byteLength(answer.body);
    this.bytes += size;
    if (size > max) throw tooBig();
    return answer;
  }
}

function httpsUrl(link: string, from?: URL): URL {
  let url: URL;
  try {
    url = new URL(link, from);
  } catch {
    throw new RegistryError("link", "That isn't a link to a library.");
  }
  if (url.protocol !== "https:") throw new RegistryError("link", "Inspa only reads libraries over https.");
  if (url.username || url.password) throw new RegistryError("link", "Inspa can't use a link with a password in it.");
  url.hash = "";
  return url;
}

/**
 * What a link to a registry stands for: `https://spell.sh/r/{name}.json`, its list (`…/r/registry.json`) or one of its
 * parts (`…/r/badge.json`, which also gives `part`). `template` has `{name}` where the name goes, and may have `{style}`.
 */
export function registryLink(link: string): { template: string; part?: string } {
  const text = link.trim();
  if (text.includes("{name}")) {
    httpsUrl(text.replaceAll("{name}", "name").replaceAll("{style}", "style"));
    return { template: text };
  }
  const url = httpsUrl(text);
  const at = url.pathname.lastIndexOf("/") + 1;
  const [, name = "", ext = ""] = /^(.*?)(\.json)?$/.exec(url.pathname.slice(at)) ?? [];
  if (!PART_NAME.test(name)) throw new RegistryError("link", "That link doesn't lead to a library's list or to one of its parts.");
  const template = `${url.origin}${url.pathname.slice(0, at)}{name}${ext}${url.search}`;
  return name === "registry" ? { template } : { template, part: name };
}

const DEFAULT_STYLE = "new-york-v4";
export const SHADCN = "https://ui.shadcn.com/r/styles/{style}/{name}.json";
/** Where registries sign up with a short name (`@magicui`). */
const DIRECTORY = "https://ui.shadcn.com/r/registries.json";
const addressOf = (template: string, name: string, style: string) => template.replaceAll("{style}", style).replaceAll("{name}", encodeURIComponent(name));

/** Whether an address answers, whatever it says. Throws {@link KeyWanted} when it still wants a key. */
export async function tryAddress(link: string, options: RegistryOptions): Promise<void> {
  try {
    await new Reader(options).read(link, "such address");
  } catch (e) {
    // Past the key, and nothing is there any more.
    if (!(e instanceof RegistryError) || e.problem !== "missing") throw e;
  }
}

/** The library's parts, from its `registry.json`. Throws {@link RegistryError}. */
export async function listRegistry(link: string, options: RegistryOptions = {}): Promise<RegistryListing> {
  const reader = new Reader(options);
  const first = addressOf(registryLink(link).template, "registry", DEFAULT_STYLE);
  const parts = new Map<string, RegistryPart>();
  const seen = new Set<string>();
  let top: Json | undefined;
  let more = false;
  // A list may be cut up in several (`include`), beside each other on the same site.
  const todo = [first];
  for (let at = todo.shift(); at; at = todo.shift()) {
    if (seen.has(at)) continue;
    seen.add(at);
    const data = await reader.json(at, "list of parts");
    const { items = [], include = [] } = data;
    if (!Array.isArray(items) || !Array.isArray(include) || (!("items" in data) && !("include" in data)))
      throw new RegistryError("format", `What ${new URL(at).hostname} answered isn't a library Inspa can read.`);
    top ??= data;
    more ||= isObject(data.pagination) && data.pagination.hasMore === true;
    for (const next of include) {
      const url = typeof next === "string" ? httpsUrl(next, new URL(at)) : null;
      if (url?.origin !== new URL(first).origin) throw new RegistryError("refused", "This library's list refers to another site.");
      todo.push(url.href);
    }
    for (const item of items) {
      if (!isObject(item) || typeof item.name !== "string" || !PART_NAME.test(item.name) || parts.has(item.name)) continue;
      if (parts.size >= REGISTRY_LIMITS.listed) {
        more = true;
        break;
      }
      const refused = whyNot(item);
      parts.set(item.name, {
        name: item.name,
        title: titleOf(item, item.name),
        description: words(item.description, 300),
        kind: words(item.type, 40).replace(/^registry:/, ""),
        ...(refused ? { refused } : {}),
      });
    }
  }
  const homepage = typeof top?.homepage === "string" && /^https:\/\/[^\s"'<>]+$/.test(top.homepage) ? top.homepage : "";
  return { name: words(top?.name, 80) || new URL(first).hostname, homepage, parts: [...parts.values()], more };
}

const titleOf = (item: Json, name: string) => words(item.title, 80) || name;

/** What is wrong with a part whatever the project, as far as its list or its own data says. */
function whyNot(item: Json): string | null {
  switch (item.type) {
    case "registry:base":
    case "registry:style":
    case "registry:theme":
      return "It is a look for the whole app, so it would change your existing pages.";
    case "registry:font":
      return "It is a font for the whole app, so it would change your existing pages.";
  }
  if (item.envVars !== undefined && !(isObject(item.envVars) && !Object.keys(item.envVars).length))
    return "It needs environment variables, and Inspa doesn't write those.";
  return null;
}

type Kind = "ui" | "components" | "lib" | "hooks";
const KINDS: readonly Kind[] = ["ui", "components", "lib", "hooks"];
const KIND_OF_TYPE: Record<string, Kind> = {
  "registry:ui": "ui",
  "registry:component": "components",
  "registry:block": "components",
  "registry:example": "components",
  "registry:lib": "lib",
  "registry:hook": "hooks",
};
const CODE = /\.(?:tsx|ts|jsx|js)$/;
/** What an import without an ending may find, depending on the project's tools. */
const MODULE = /\.(?:[cm]?[jt]s|[jt]sx|json)$/;
const FILE = /\.(?:tsx|ts|jsx|js|css|json|svg|glsl|frag|vert|wgsl)$/;
const SETTINGS = /^(?:package(?:-lock)?|components|[jt]sconfig.*|biome|vercel|turbo|nx|lerna|deno|bunfig|inspa.*)\.json$|\.config\.\w+$/i;
/** Names that make a page or an address of their own in Next.js's `app` folder. */
const NEXT_PAGE =
  /^(?:page|route|layout|template|loading|error|global-error|not-found|default|middleware|proxy|instrumentation(?:-client)?|(?:sitemap|robots|manifest|icon|apple-icon|opengraph-image|twitter-image)\d*)\.\w+$/i;
/** Characters of a path in a registry, or of what a file imports: real ones are far shorter, and each is taken apart many times. */
const MAX_PATH = 500;
const PACKAGE = /^((?:@[a-z0-9][\w.~-]*\/)?[a-z0-9][\w.~-]*)(?:@([\w.^~*+-]+))?$/;

/** The project, as far as a plan needs it. Each thing is read once. */
class Project {
  readonly root: string;
  readonly style: string;
  private readonly settings: Json;
  private readonly packages: ReadonlySet<string>;
  private readonly folders: Record<Kind, string>;
  private readonly utils: string;
  private known: ProjectStyles | undefined;
  readonly resolve: (specifier: string) => string | null;

  constructor(root: string) {
    this.root = path.resolve(root);
    this.settings = this.read("components.json");
    const style = this.settings.style;
    this.style = typeof style === "string" && /^[\w-]+$/.test(style) && style !== "default" && style !== "new-york" ? style : DEFAULT_STYLE;
    const pkg = this.read("package.json");
    this.packages = new Set(["dependencies", "devDependencies", "peerDependencies"].flatMap((f) => (isObject(pkg[f]) ? Object.keys(pkg[f]) : [])));
    const at = draftImportResolver(this.root);
    // Each answer is kept: it takes many looks at the disk, and a file can import the same thing tens of thousands of times.
    const answers = new Map<string, string | null>();
    this.resolve = (specifier) => {
      const known = answers.get(specifier);
      if (known !== undefined) return known;
      const to = at(specifier, this.root);
      const rel = to && path.relative(this.root, to).split(path.sep).join("/").replace(CODE, "");
      const answer = rel && !rel.startsWith("..") && !path.isAbsolute(rel) ? rel : null;
      answers.set(specifier, answer);
      return answer;
    };
    const src = existsSync(path.join(this.root, "src")) ? "src/" : "";
    const aliases = isObject(this.settings.aliases) ? this.settings.aliases : {};
    const alias = (name: string) => {
      const value = aliases[name];
      const to = typeof value === "string" ? this.resolve(value) : null;
      return to === "src" ? null : to;
    };
    const components = alias("components") ?? `${src}components`;
    const lib = alias("lib") ?? `${src}lib`;
    this.folders = { components, ui: alias("ui") ?? `${components}/ui`, lib, hooks: alias("hooks") ?? `${src}hooks` };
    this.utils = alias("utils") ?? `${lib}/utils`;
  }

  private read(file: string): Json {
    try {
      const data: unknown = JSON.parse(readFileSync(path.join(this.root, file), "utf8"));
      return isObject(data) ? data : {};
    } catch {
      return {};
    }
  }

  has(name: string): boolean {
    return this.packages.has(name);
  }

  /** Where a path inside one of the folders is, from the root: `ui`, `button.tsx` is `src/components/ui/button.tsx`. */
  place(kind: Kind, rest: string): string {
    if (kind === "components" && rest.startsWith("ui/")) return `${this.folders.ui}/${rest.slice(3)}`;
    if (kind === "lib" && /^utils(\.[jt]sx?)?$/.test(rest)) return `${this.utils}${rest.slice(5)}`;
    return `${this.folders[kind]}/${rest}`;
  }

  /**
   * The file that is there for this path, or null. For code and data any file that an import of it could find
   * counts (`button.jsx`, `button.json`, `button/index.tsx`), since a new file beside it would take its place on pages that
   * use it. Capitals don't count: on a Mac `Button.tsx` is `button.tsx`.
   */
  existing(file: string): string | null {
    const list = (dir: string) => {
      try {
        return readdirSync(path.join(this.root, dir));
      } catch {
        return [];
      }
    };
    const dir = path.posix.dirname(file);
    const name = path.posix.basename(file).toLowerCase();
    const stem = name.replace(MODULE, "");
    for (const entry of list(dir)) {
      const other = entry.toLowerCase();
      if (other === name || (MODULE.test(other) && other.replace(MODULE, "") === stem && (MODULE.test(name) || name === stem))) return `${dir}/${entry}`;
      if (other === stem && (MODULE.test(name) || name === stem)) {
        const index = list(`${dir}/${entry}`).find((f) => /^index\./i.test(f) && MODULE.test(f.toLowerCase()));
        if (index) return `${dir}/${entry}/${index}`;
      }
    }
    return /\/index(\.\w+)?$/.test(file) ? this.existing(dir) : null;
  }

  /** Whether writing there stays in the project, also when a folder on the way is a link to somewhere else. */
  inside(file: string): boolean {
    let at = path.join(this.root, file);
    while (!existsSync(at)) at = path.dirname(at);
    const rel = path.relative(realpathSync(this.root), realpathSync(at));
    return !rel.startsWith("..") && !path.isAbsolute(rel);
  }

  /** A registry's address by its short name, from the project's own settings. */
  registry(name: string): unknown {
    const own = this.settings.registries;
    return isObject(own) && Object.hasOwn(own, name) ? own[name] : undefined;
  }

  /** What its stylesheets define and the words its files use. */
  styles(): ProjectStyles {
    if (this.known) return this.known;
    const wordsUsed = new Set<string>();
    const known: ProjectStyles = { names: new Map(), motions: new Map(), words: wordsUsed };
    const walk = (dir: string) => {
      for (const e of readdirSync(dir, { withFileTypes: true })) {
        if (e.name.startsWith(".") || ["node_modules", "dist", "build", "out", "coverage"].includes(e.name)) continue;
        const file = path.join(dir, e.name);
        if (e.isDirectory()) walk(file);
        else if (/\.(?:[cm]?[jt]sx?|css|s[ac]ss|less|html|mdx?|vue|svelte)$/.test(e.name) && e.isFile() && statSync(file).size < 2 * 1024 * 1024) {
          const text = readFileSync(file, "utf8");
          for (const word of text.split(/[\s"'`<>{}()=,;[\]&!]+/)) {
            wordsUsed.add(word.replace(/^\./, ""));
            const last = word.slice(word.lastIndexOf(":") + 1);
            if (last !== word) wordsUsed.add(last);
          }
          if (!/\.(?:css|s[ac]ss|less)$/.test(e.name)) continue;
          // A sheet may define its class as `.card:hover`.
          for (const [, name] of text.matchAll(/\.(-?[A-Za-z_][\w-]*)/g)) wordsUsed.add(name!);
          learnStyles(known, text);
          for (const [, spec] of text.matchAll(/@import\s+["']([^"'.][^"']*)["']/g)) learnStyles(known, this.packageSheet(spec!));
        }
      }
    };
    walk(this.root);
    return (this.known = known);
  }

  /** A stylesheet that a package brings (`@import "tw-animate-css"`), or nothing. */
  private packageSheet(spec: string): string {
    const [, name = "", sub = ""] = /^((?:@[^/]+\/)?[^/]+)(\/.*)?$/.exec(spec) ?? [];
    // Its names are in the checker already.
    if (!name || name === "tailwindcss") return "";
    for (let dir = this.root; ; dir = path.dirname(dir)) {
      const at = path.join(dir, "node_modules", name);
      if (existsSync(at)) {
        try {
          const pkg = JSON.parse(readFileSync(path.join(at, "package.json"), "utf8")) as { style?: string; exports?: Json };
          const entry = pkg.exports?.[`.${sub}`];
          const file = typeof entry === "string" ? entry : isObject(entry) ? (entry.style ?? entry.default) : sub ? `.${sub}` : pkg.style;
          return typeof file === "string" ? readFileSync(path.join(at, file), "utf8") : "";
        } catch {
          return "";
        }
      }
      if (dir === path.dirname(dir)) return "";
    }
  }
}

/** The files that are in the way of these paths, as {@link PlannedFile.path} means "nothing is there". */
export function filesInTheWay(root: string, files: readonly string[]): string[] {
  const project = new Project(root);
  return files.flatMap((f) => project.existing(f) ?? []);
}

/** Whether the project has a part of this name already, in any folder a part goes to. */
export function hasParts(root: string): (name: string) => boolean {
  const project = new Project(root);
  return (name) => (["ui", "components"] as const).some((kind) => !!project.existing(project.place(kind, name)));
}

interface Source {
  file: PlannedFile;
  /** The address of its part; none for the helper Inspa writes itself. */
  address?: string;
  /** Its path in the registry, without the ending: what the library's own imports name. */
  from: string;
}

/**
 * What adding one part takes, with the parts it builds on. `link` is the library's (see {@link registryLink}); without
 * `name` it is the part's own. Throws {@link RegistryError}; writes nothing.
 */
export async function planPart(root: string, link: string, name?: string, options: RegistryOptions = {}): Promise<RegistryPlan> {
  const { template, part = "" } = registryLink(link);
  const wanted = name ?? part;
  if (!PART_NAME.test(wanted)) throw new RegistryError("link", "Name the part to add.");
  return new Planner(new Project(root), new Reader(options), template).plan(wanted);
}

class Planner {
  private readonly sources: Source[] = [];
  private readonly parts: string[] = [];
  private readonly reused = new Set<string>();
  private readonly kept = new Set<string>();
  private readonly packages = new Map<string, string>();
  private readonly devPackages = new Map<string, string>();
  private readonly seen = new Set<string>();
  private css = "";
  private directory: unknown;

  constructor(
    private readonly project: Project,
    private readonly reader: Reader,
    private readonly template: string,
  ) {}

  async plan(name: string): Promise<RegistryPlan> {
    const { project } = this;
    const item = await this.item(this.template, name);
    const title = titleOf(item, name);
    await this.add(item, name, addressOf(this.template, name, project.style));
    if (!this.sources.length && !this.css && !this.reused.size) throw refuse(title, "It has no files.");
    for (const source of [...this.sources]) this.wire(source, title);
    this.colors();
    const sheet = this.css ? tailwindCss(project.root) : null;
    if (this.css && !sheet) throw refuse(title, "It needs the stylesheet that loads Tailwind, and this project has none.");
    if (JSON.stringify([this.sources.map((s) => s.file), this.css, [...this.packages], [...this.devPackages]]).includes(KEY_REMOVED))
      throw refuse(title, "Its code has your key in it, which would end up in your project.");
    const list = (of: Map<string, string>) => [...of].map(([n, range]) => (range ? `${n}@${range}` : n));
    for (const n of this.packages.keys()) this.devPackages.delete(n);
    return {
      name,
      title,
      parts: this.parts,
      reused: [...this.reused],
      files: this.sources.map((s) => s.file),
      origins: Object.fromEntries(this.sources.flatMap((s) => (s.address ? [[s.file.path, s.address]] : []))),
      packages: list(this.packages),
      devPackages: list(this.devPackages),
      styles: sheet ? { file: sheet, css: this.css } : null,
      kept: [...this.kept],
    };
  }

  private async item(template: string, name: string): Promise<Json> {
    return this.reader.json(addressOf(template, name, this.project.style), `part called ${name}`);
  }

  /** Plans one part, after those it builds on. */
  private async add(item: Json, name: string, address: string): Promise<void> {
    const { project } = this;
    this.seen.add(address);
    const title = titleOf(item, name);
    const why = whyNot(item);
    if (why) throw refuse(title, why);
    const list = (field: string): unknown[] => {
      const value = item[field] ?? [];
      if (!Array.isArray(value)) throw new RegistryError("format", `${title} isn't in a form Inspa can read.`);
      return value;
    };
    const tooMany = () => new RegistryError("too-big", `${title} brings more files than Inspa adds at once.`);
    const listed = list("files");
    // Before any is looked at: placing and comparing tens of thousands takes many seconds.
    if (listed.length > REGISTRY_LIMITS.files) throw tooMany();
    const files = listed.map((f) => this.file(f, name, title));
    const there = files.map((f) => project.existing(f.file.path));
    if (files.length && there.every(Boolean)) return void this.reused.add(name);
    for (const at of there) if (at) this.reused.add(at);

    for (const dependency of list("registryDependencies")) await this.dependency(dependency, title);

    for (const [field, into] of [
      ["dependencies", this.packages],
      ["devDependencies", this.devPackages],
    ] as const)
      for (const dependency of list(field)) {
        const [, pkg = "", range = ""] = (typeof dependency === "string" && PACKAGE.exec(dependency)) || [];
        if (!pkg) throw refuse(title, `It needs ${words(dependency, 60) || "a package"}, which isn't a package from npm.`);
        this.package(pkg, range, into, title);
      }

    const fresh = files.filter((_, i) => !there[i]);
    const code = files.map((f) => f.file.content).join("\n");
    this.styles(item, title, fresh, code);
    for (const source of fresh) {
      const clash = this.sources.find((s) => s.file.path.toLowerCase() === source.file.path.toLowerCase());
      if (clash && clash.file.content !== source.file.content) throw refuse(title, `Two of its parts bring a different ${source.file.path}.`);
      if (!clash) this.sources.push({ ...source, address });
    }
    if (this.sources.length > REGISTRY_LIMITS.files) throw tooMany();
    this.parts.push(name);
  }

  private package(name: string, range: string, into: Map<string, string>, title: string): void {
    if (this.project.has(name)) return;
    if (name === "next") throw refuse(title, "It is made for Next.js, and this project doesn't use it.");
    if (!into.get(name)) into.set(name, range);
  }

  private async dependency(value: unknown, title: string): Promise<void> {
    const text = typeof value === "string" ? value.trim() : "";
    const { project } = this;
    if (/^https?:/i.test(text)) return this.follow(text, registryLink(text).part ?? "", title);
    const [, registry, name = ""] = /^(?:(@[A-Za-z0-9][\w-]*)\/)?([^/@#]+)$/.exec(text) ?? [];
    if (!PART_NAME.test(name)) throw refuse(title, `It builds on ${words(value, 80) || "a part"}, and Inspa can't tell where that is.`);
    if (registry && registry !== "@shadcn") return this.follow(addressOf(await this.named(registry, title), name, project.style), name, title);

    // A bare name is one of shadcn/ui's parts. The project's own copy is the one to use.
    for (const kind of ["ui", "hooks", "lib"] as const) if (project.existing(project.place(kind, name))) return void this.reused.add(name);
    try {
      await this.follow(addressOf(SHADCN, name, project.style), name, title);
    } catch (e) {
      // Some libraries name their own parts like that.
      if (registry || !(e instanceof RegistryError) || e.problem !== "missing" || this.seen.has(addressOf(SHADCN, name, project.style))) throw e;
      await this.follow(addressOf(this.template, name, project.style), name, title);
    }
  }

  private async follow(address: string, name: string, title: string): Promise<void> {
    if (this.seen.has(address)) return;
    let item: Json;
    try {
      item = await this.reader.json(address, `part called ${name}`);
    } catch (e) {
      if (e instanceof RegistryError && e.problem === "missing") throw new RegistryError("missing", `${title} builds on ${name}, and ${e.message}`);
      throw e;
    }
    await this.add(item, name, address);
  }

  /** The address behind a short name: the project's own settings first, then the list that registries sign up to. */
  private async named(registry: string, title: string): Promise<string> {
    const own = this.project.registry(registry);
    const entry = own === undefined ? undefined : readRegistryEntry(own);
    let url: unknown = entry?.signIn ? undefined : entry?.url;
    if (own === undefined) {
      this.directory ??= await this.reader.read(DIRECTORY, "list of libraries");
      url = Array.isArray(this.directory) ? this.directory.find((r: unknown): r is Json => isObject(r) && r.name === registry)?.url : undefined;
    }
    if (typeof url !== "string")
      throw refuse(title, `It builds on a part of ${registry}, and Inspa ${own ? "can't sign in there" : "doesn't know that library"}.`);
    if (!url.includes("{name}")) throw refuse(title, `It builds on a part of ${registry}, and Inspa can't sign in there.`);
    return url;
  }

  /** One of a part's files and where it goes, or the reason why not. */
  private file(value: unknown, part: string, title: string): Source {
    const broken = new RegistryError("format", `${title} isn't in a form Inspa can read.`);
    if (!isObject(value) || typeof value.path !== "string") throw broken;
    const { path: from, content, target, type } = value;
    if (target !== undefined && typeof target !== "string") throw broken;
    if (typeof content !== "string" || content.includes("\0")) throw refuse(title, `The library left out the code of ${words(from, 80)}.`);
    if (content.length > REGISTRY_LIMITS.fileChars) throw new RegistryError("too-big", `${title} has a file that is too large.`);
    const outside = (at: string) => refuse(title, `It would write ${words(at, 80)}, which is outside your component, lib and hook folders.`);

    let kind: Kind | undefined;
    let rest: string;
    if (target) {
      const [, folder, inFolder = ""] = /^@(ui|components|lib|hooks)\/(.*)$/s.exec(target) ?? [];
      const plain = folder ? "" : target.replace(/^~\//, "").replace(/^src\//, "");
      const [first = "", ...more] = plain.split("/");
      kind = (folder ?? KINDS.find((k) => k === first && k !== "ui")) as Kind | undefined;
      rest = folder ? inFolder : more.join("/");
    } else {
      kind = typeof type === "string" && Object.hasOwn(KIND_OF_TYPE, type) ? KIND_OF_TYPE[type] : undefined;
      // What comes after the folder of that name in the registry, else the file's name: the same as shadcn/ui's tool.
      const steps = from.split("/");
      const at = kind ? steps.indexOf(kind) : -1;
      rest = at >= 0 && at < steps.length - 1 ? steps.slice(at + 1).join("/") : steps[steps.length - 1]!;
    }
    const shown = target || from;
    if (!kind) throw outside(shown);
    // A package there would take the place of the project's own for the files around it.
    if ([target ?? "", from].some((p) => /(?:^|[\\/])node_modules(?:[\\/]|$)/i.test(p)))
      throw refuse(title, `It would write ${words(shown, 80)}, in a folder for installed packages.`);
    for (const p of [rest, target ? "" : from]) if (/(^|\/)\.\.?(\/|$)|\\/.test(p)) throw outside(shown);
    const names = rest.split("/");
    const name = names[names.length - 1]!;
    if (names.some((n) => n.startsWith(".")) || SETTINGS.test(name)) throw refuse(title, `It would write ${words(shown, 80)}, a settings file.`);
    // Plain names only, and none that Windows keeps for itself.
    if (
      rest.length > 200 ||
      from.length > MAX_PATH ||
      names.some((n) => !/^[\w$@()[\]+-](?:[\w.$@()[\] +-]*[\w$@()[\]+-])?$/.test(n) || /^(?:con|prn|aux|nul|com\d|lpt\d)(?:\.|$)/i.test(n))
    )
      throw refuse(title, `It has a file with a name Inspa can't use: ${words(shown, 80)}.`);
    if (!FILE.test(name)) throw refuse(title, `It has a file that isn't code or styles: ${words(shown, 80)}.`);
    const at = this.project.place(kind, rest);
    if (/^(?:src\/)?pages\//.test(at) || (/^(?:src\/)?app\//.test(at) && NEXT_PAGE.test(name))) throw refuse(title, `It would add a page of its own, ${at}.`);
    if (!this.project.inside(at)) throw outside(at);
    return { file: { path: at, content: content.replace(/\r\n?/g, "\n"), part }, from: from.replace(CODE, "") };
  }

  /** Checks a part's styles and its stylesheets, and keeps what it adds to the project's own. */
  private styles(item: Json, title: string, fresh: readonly Source[], text: string): void {
    const { project } = this;
    const code = codeWords(text);
    try {
      const own = cssFromVars(item.cssVars, item.tailwind) + (item.css === undefined ? "" : cssFromJson(item.css));
      if (own.length > REGISTRY_LIMITS.styleChars) throw new StyleRefused("It brings more styles than Inspa can check.");
      const nodes: CssNode[] = own ? checkCss(parseCss(own), project.styles(), { code, kept: (n) => this.kept.add(n) }) : [];
      for (const { file } of fresh) {
        if (!file.path.endsWith(".css")) continue;
        const scoped = file.path.endsWith(".module.css");
        checkCss(parseCss(file.content), project.styles(), { whole: true, scoped, code });
        if (!scoped) learnStyles(project.styles(), file.content);
      }
      if (!nodes.length) return;
      this.addCss(printCss(nodes));
    } catch (e) {
      throw e instanceof StyleRefused ? refuse(title, e.message) : e;
    }
  }

  private addCss(css: string): void {
    learnStyles(this.project.styles(), css);
    this.css += `${this.css ? "\n" : ""}${css}`;
  }

  /** The colors of shadcn/ui that the code is drawn with and the project doesn't have: libraries count on them and don't say so. */
  private colors(): void {
    if (!tailwindCss(this.project.root)) return;
    const { names } = this.project.styles();
    const css = partColors(this.sources.map((s) => s.file.content).join("\n"), (name) => names.has(`--${name}`));
    if (css) this.addCss(css);
  }

  /** Makes a file's imports work here: the library's own names for its folders become the project's, and nothing is left open. */
  private wire(source: Source, title: string): void {
    const { file } = source;
    if (!CODE.test(file.path)) return;
    file.content = this.icons(file.content);
    const edits: Array<{ start: number; end: number; to: string }> = [];
    for (const { specifier, start, end } of moduleImports(file.content)) {
      if (file.content.slice(start, end) !== specifier) throw refuse(title, "Its code is written in a way that Inspa can't check.");
      if (/^(?:https?:|data:|\/)/i.test(specifier)) throw refuse(title, `Its code loads ${words(specifier, 80)}, which the library doesn't bring.`);
      if (specifier.length > MAX_PATH) throw refuse(title, `It needs ${words(specifier, 80)}, which the library doesn't bring.`);
      const relative = specifier.startsWith(".");
      if (!relative && !/^[@~#]\//.test(specifier)) {
        const pkg = specifier
          .split("/")
          .slice(0, specifier.startsWith("@") ? 2 : 1)
          .join("/");
        if (specifier.startsWith("node:") || builtinModules.includes(pkg) || this.devPackages.has(pkg)) continue;
        if (!PACKAGE.test(pkg)) throw refuse(title, `It needs ${words(specifier, 80)}, which the library doesn't bring.`);
        // Libraries leave out what their setup installs, such as class-variance-authority.
        this.package(pkg, "", this.packages, title);
        continue;
      }
      const to = relative ? this.beside(specifier, source) : this.target(specifier.slice(2));
      if (!to) throw refuse(title, `It needs ${words(specifier, 80)}, which the library doesn't bring.`);
      // With `?raw` and the like as they were.
      const query = /\?.*$/s.exec(specifier)?.[0] ?? "";
      const stem = to.replace(CODE, "").replace(/\/index$/, "");
      if (!relative && !query && this.project.resolve(specifier)?.replace(/\/index$/, "") === stem) continue;
      const short = `@/${stem.replace(/^src\//, "")}`;
      const rel = path.posix.relative(path.posix.dirname(file.path), stem);
      const next = (!relative && this.project.resolve(short) === stem ? short : rel.startsWith(".") ? rel : `./${rel}`) + query;
      if (
        relative &&
        path.posix
          .join(path.posix.dirname(file.path), specifier.replace(/\?.*$/s, ""))
          .replace(CODE, "")
          .replace(/\/index$/, "") === stem
      )
        continue;
      if (next !== specifier) edits.push({ start, end, to: next });
    }
    let text = "";
    let done = 0;
    // Names in `declare module "…"` come after the imports, wherever they stand.
    for (const e of edits.sort((a, b) => a.start - b.start)) {
      text += file.content.slice(done, e.start) + e.to;
      done = e.end;
    }
    file.content = text + file.content.slice(done);
  }

  /** The file, planned or there, for a path without its ending. */
  private at(file: string): string | null {
    const stem = file.replace(CODE, "").toLowerCase();
    const planned = this.sources.find((s) => {
      const p = s.file.path.replace(CODE, "").toLowerCase();
      return p === stem || p === `${stem}/index`;
    });
    return planned?.file.path ?? this.project.existing(file);
  }

  /** What `./x` in a file means: beside it where it goes, else beside it where it came from. */
  private beside(specifier: string, source: Source): string | null {
    const clean = specifier.replace(/\?.*$/s, "");
    const here = path.posix.join(path.posix.dirname(source.file.path), clean);
    const found = here.startsWith("..") ? null : this.at(here);
    return found ?? this.from(path.posix.join(path.posix.dirname(source.from), clean));
  }

  /** A planned file by its path in the registry. */
  private from(registryPath: string): string | null {
    const stem = registryPath.replace(CODE, "");
    return this.sources.find((s) => s.from === stem || s.from === `${stem}/index`)?.file.path ?? null;
  }

  /** What `@/…` in a library's code means here. */
  private target(rest: string): string | null {
    const clean = rest.replace(/\?.*$/s, "");
    if (/(^|\/)\.\.?(\/|$)/.test(clean)) return null;
    const own = this.from(clean) ?? this.from(`src/${clean}`);
    if (own) return own;
    const steps = clean.split("/");
    const at = steps.findIndex((s) => (KINDS as readonly string[]).includes(s));
    const inside = at >= 0 ? this.project.place(steps[at] as Kind, steps.slice(at + 1).join("/")) : null;
    const found = inside && this.at(inside);
    if (found) return found;
    if (inside === this.project.place("lib", "utils")) {
      // Every library expects shadcn/ui's helper, and few say so.
      const file = { path: `${inside}.ts`, content: 'export { cn } from "cn";\n', part: "utils" };
      if (!this.project.has("cn")) this.packages.set("cn", "");
      this.sources.push({ file, from: "lib/utils" });
      this.parts.unshift("utils");
      return file.path;
    }
    // `@/registry/magicui/marquee`: the library's own folder, which says nothing about where the part goes.
    const name = steps[steps.length - 1]!.toLowerCase();
    const named = this.sources.filter((s) => path.posix.basename(s.file.path).replace(CODE, "").toLowerCase() === name);
    if (named.length === 1) return named[0]!.file.path;
    return steps[0] === "registry" && at < 0
      ? (this.project.existing(this.project.place("ui", name)) ?? this.project.existing(this.project.place("components", name)))
      : null;
  }

  /** shadcn/ui publishes its parts with a stand-in for each icon, which its own tool swaps for the project's set. */
  private icons(code: string): string {
    if (!code.includes("<IconPlaceholder")) return code;
    const used = new Set<string>();
    const swapped = code
      .replace(/<IconPlaceholder\b([^<>]*?)\/>/g, (all, attributes: string) => {
        const name = /\blucide="([A-Z]\w*)"/.exec(attributes)?.[1];
        if (!name) return all;
        used.add(name);
        return `<${name}${attributes.replace(/(?<!\s)\s*\b(?:lucide|tabler|hugeicons|phosphor|remixicon)="[^"]*"/g, "")}/>`;
      })
      .replace(/^import \{ IconPlaceholder \} from "[^"]*";?$/m, used.size ? `import { ${[...used].sort().join(", ")} } from "lucide-react"` : "$&");
    return swapped.includes("<IconPlaceholder") ? code : swapped;
  }
}

const refuse = (title: string, why: string) => new RegistryError("refused", `Inspa can't add ${title}. ${why}`);
