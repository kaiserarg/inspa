/**
 * The styles of a part from somebody else's library (registry.ts), checked before they are planned: they may only add.
 * A rule has to start from a class that the project doesn't use, and a name the project or Tailwind has already stays
 * as it is, so no page that is there looks different afterwards.
 *
 * What is checked is what is written: a part's `css` is turned into text, read by {@link parseCss}, and printed again
 * from what was read. What the reader doesn't understand is refused.
 */

/** Why styles can't be added, as the end of "Inspa can't add Marquee. …". */
export class StyleRefused extends Error {}

export type CssDeclaration = { prop: string; value: string };
/** A rule or an at-rule; `body` is null for one that ends in `;`. */
export type CssRule = { head: string; body: CssNode[] | null };
export type CssNode = CssDeclaration | CssRule;

/** What the project has already, with what was planned so far. */
export interface ProjectStyles {
  /** Each custom property with the values it is given. */
  names: Map<string, Set<string>>;
  /** Each `@keyframes` with its steps. */
  motions: Map<string, Set<string>>;
  /** Every word in the project's files: a class name that isn't among them isn't used. */
  words: ReadonlySet<string>;
}

const MAX_DEPTH = 12;
const isRule = (n: CssNode): n is CssRule => "head" in n;
const unreadable = () => new StyleRefused("Its styles are written in a way that Inspa can't check.");

/** Reads CSS into rules. Throws {@link StyleRefused} for anything out of the ordinary: no guess may hide a rule from the check. */
export function parseCss(text: string): CssNode[] {
  const top: CssNode[] = [];
  const open: CssNode[][] = [top];
  let buf = "";
  let depth = 0;
  const flush = () => {
    const s = buf.trim();
    buf = "";
    if (!s) return;
    const into = open[open.length - 1]!;
    if (s.startsWith("@")) return void into.push({ head: s, body: null });
    const m = /^(-{0,2}[A-Za-z_][\w-]*)\s*:\s*([\s\S]*)$/.exec(s);
    if (!m) throw unreadable();
    into.push({ prop: m[1]!, value: m[2]! });
  };
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    if (c === "/" && text[i + 1] === "*") {
      const end = text.indexOf("*/", i + 2);
      if (end < 0) throw unreadable();
      i = end + 1;
      buf += " ";
    } else if (c === '"' || c === "'") {
      let end = i + 1;
      for (; end < text.length && text[end] !== c; end++) {
        if (/[\n\r\f]/.test(text[end]!)) throw unreadable();
        if (text[end] === "\\") end++;
      }
      if (end >= text.length) throw unreadable();
      buf += text.slice(i, end + 1);
      i = end;
    } else if (c === "\\" || (c < " " && !/[\t\n\r\f]/.test(c))) {
      throw unreadable();
    } else if (c === "(" && /(^|[^\w-])url$/i.test(text.slice(Math.max(0, i - 4), i)) && !/^\s*["']/.test(text.slice(i + 1, i + 50))) {
      const end = text.indexOf(")", i);
      if (end < 0 || /["'(\\]|\S\s+\S/.test(text.slice(i + 1, end))) throw unreadable();
      buf += text.slice(i, end + 1);
      i = end;
    } else if (c === "(" || c === "[") {
      depth++;
      buf += c;
    } else if (c === ")" || c === "]") {
      if (--depth < 0) throw unreadable();
      buf += c;
    } else if (c === "{" || c === "}" || c === ";") {
      if (depth) throw unreadable();
      if (c === ";") flush();
      else if (c === "{") {
        const head = buf.trim().replace(/\s+/g, " ");
        buf = "";
        if (!head || /^--[\w-]+\s*:/.test(head) || open.length > MAX_DEPTH) throw unreadable();
        const body: CssNode[] = [];
        open[open.length - 1]!.push({ head, body });
        open.push(body);
      } else {
        flush();
        if (open.length === 1) throw unreadable();
        open.pop();
      }
    } else buf += c;
  }
  flush();
  if (open.length !== 1 || depth) throw unreadable();
  return top;
}

/** Rules as text, two spaces a level. */
export function printCss(nodes: readonly CssNode[], pad = ""): string {
  return nodes
    .map((n) => {
      if (!isRule(n)) return `${pad}${n.prop}: ${n.value};\n`;
      return n.body ? `${pad}${n.head} {\n${printCss(n.body, `${pad}  `)}${pad}}\n` : `${pad}${n.head};\n`;
    })
    .join("");
}

/** A part's `css` (nested objects, as its JSON has them) as text. */
export function cssFromJson(css: unknown, depth = 0): string {
  if (!css || typeof css !== "object" || Array.isArray(css) || depth > MAX_DEPTH) throw unreadable();
  return Object.entries(css)
    .map(([key, value]) => {
      if (typeof value === "string" || typeof value === "number") return key.startsWith("@") ? `${key} ${value};\n` : `${key}: ${value};\n`;
      const body = cssFromJson(value, depth + 1);
      if (!body) return key.startsWith("@") ? `${key};\n` : "";
      return `${key} {\n${body}}\n`;
    })
    .join("");
}

/** The names Tailwind's own classes read (its theme.css). `--radius` is one only inside `@theme`. */
const SIZE = "(?:[2-9]?xs|sm|base|md|lg|[2-9]?xl|inner|none|full)";
const TAILWIND_NAME = new RegExp(
  `^--(?:tw-.*|default-.*|spacing|blur|shadow|drop-shadow|max-width-prose|aspect-video|font-(?:sans|serif|mono|weight-.*)|(?:breakpoint|container|text|radius|shadow|inset-shadow|drop-shadow|text-shadow|blur)-${SIZE}(?:--.*)?|tracking-(?:tight|wid|normal).*|leading-(?:tight|snug|normal|relaxed|loose)|ease-(?:in|out|in-out)|perspective-(?:dramatic|near|normal|midrange|distant)|color-(?:black|white|[a-z]+-(?:50|950|[1-9]00))|animate-(?:spin|ping|pulse|bounce))$`,
);
const TAILWIND_MOTION = /^(?:spin|ping|pulse|bounce)$/;

const sorted = new WeakMap<ReadonlySet<string>, string[]>();
/** Whether one of the words starts with this. They are put in order once, since a stranger's styles may ask very often. */
function startsOne(words: ReadonlySet<string>, start: string): boolean {
  let list = sorted.get(words);
  if (!list) sorted.set(words, (list = [...words].sort()));
  let low = 0;
  for (let high = list.length; low < high; ) {
    const mid = (low + high) >> 1;
    if (list[mid]! < start) low = mid + 1;
    else high = mid;
  }
  return !!list[low]?.startsWith(start);
}

/** What may be a class name in code, for {@link CheckOptions.code}. */
export const codeWords = (code: string): ReadonlySet<string> => new Set(code.match(/[\w\u0080-\uffff-]+/g));

const plain = (s: string) => s.replace(/[\s;"']+/g, "").toLowerCase();
/** Adds the names that a stylesheet defines to what the project has. Reads any CSS, also what {@link parseCss} refuses. */
export function learnStyles(project: ProjectStyles, css: string): void {
  const add = (into: Map<string, Set<string>>, name: string, value: string) => {
    const values = into.get(name) ?? new Set();
    into.set(name, values.add(plain(value)));
  };
  for (const m of css.matchAll(/(?:^|[\s{;])(--[\w-]+)\s*:([^;}]*)/g)) add(project.names, m[1]!, m[2]!);
  for (const m of css.matchAll(/@property\s+(--[\w-]+)/g)) add(project.names, m[1]!, "");
  for (const m of css.matchAll(/@(?:-webkit-)?keyframes\s+["']?([\w-]+)["']?\s*\{/g)) {
    const start = m.index + m[0].length;
    let end = start;
    // Steps have no `@`: one is the next rule, after a brace that a comment or a text left open.
    for (let depth = 1; end < css.length && css[end] !== "@"; end++) {
      if (css[end] === "{") depth++;
      else if (css[end] === "}" && !--depth) break;
    }
    add(project.motions, m[1]!, css.slice(start, end));
  }
}

/** Splits a selector list on its own commas, not those inside brackets. */
function selectors(head: string): string[] {
  const out = [""];
  let depth = 0;
  for (const c of head.replace(/"[^"]*"|'[^']*'/g, '""')) {
    if (c === "(" || c === "[") depth++;
    if (c === ")" || c === "]") depth--;
    if (c === "," && !depth) out.push("");
    else out[out.length - 1] += c;
  }
  return out.map((s) => s.trim());
}

/** A selector without what is inside its brackets: `:not(.a)` and `:has(.a)` say nothing about where `.a` is. */
function outside(selector: string): string {
  let out = "";
  let depth = 0;
  for (const c of selector) {
    if (c === "(" || c === "[") depth++;
    else if (c === ")" || c === "]") depth--;
    else if (!depth) out += c;
  }
  return out;
}

const ROOT = /^(?::root|html|:host|\.dark|\.light|:root\.dark|html\.dark|:root\.light|html\.light)$/;
const AT = /^@([a-z-]+)\s*([\s\S]*)$/i;
const WRAPPERS = new Set(["media", "supports", "container", "variant", "starting-style"]);

export interface CheckOptions {
  /** A CSS module: its class names and animations are its own, whatever the project calls its own. */
  scoped?: boolean;
  /** The text is kept as it is (a file), so a name that is there already can't be left out. */
  whole?: boolean;
  /** The words of the code the styles came with: a class that starts none belongs to something else, such as a package's own parts. */
  code?: ReadonlySet<string>;
  /** Called with each name that the project keeps its own value for. */
  kept?: (name: string) => void;
}

/** The rules to add, without those the project has already. Throws {@link StyleRefused} when one reaches further than the part. */
export function checkCss(nodes: readonly CssNode[], project: ProjectStyles, options: CheckOptions = {}): CssNode[] {
  const { scoped = false, whole = false, code, kept } = options;

  /** The declarations of names that are new; a value for a name in use would change what uses it. */
  const fresh = (decls: readonly CssNode[], theme: boolean): CssNode[] =>
    decls.filter((d) => {
      if (isRule(d) || !/^--[\w-]+$/.test(d.prop)) throw new StyleRefused("Its styles change the whole page, not only the part.");
      const values = project.names.get(d.prop);
      const tailwind = TAILWIND_NAME.test(d.prop) || (theme && d.prop === "--radius");
      if (!values && !tailwind) return true;
      if (values?.has(plain(d.value))) return false;
      if (d.prop.startsWith("--animate-")) throw motionTaken(d.prop.slice("--animate-".length));
      if (whole) throw new StyleRefused(`Its styles give ${d.prop} another value, and your pages may use it already.`);
      kept?.(d.prop);
      return false;
    });

  const atRule = (n: CssRule, inside: boolean, walk: (b: CssNode[]) => CssNode[]): CssRule[] => {
    const [, word = "", rest = ""] = AT.exec(n.head) ?? [];
    const name = word.toLowerCase();
    const { body } = n;
    const wrap = (b: CssNode[]) => (b.length ? [{ head: n.head, body: b }] : []);
    if (name === "layer" && !/^(components|utilities)$/.test(rest)) throw new StyleRefused("Its styles change the base styles of every page.");
    if (body && (WRAPPERS.has(name) || name === "layer")) return wrap(walk(body));
    if (inside && name === "apply" && !body) return [n];
    if (!inside && body && /^(-webkit-)?keyframes$/.test(name)) {
      const motion = /^["']?([A-Za-z_-][\w-]*)["']?$/.exec(rest)?.[1];
      const steps = body.every((s) => isRule(s) && s.body?.every((d) => !isRule(d)) && /^(?:(?:from|to|[\d.]+%)(?:\s*,\s*|$))+$/i.test(s.head));
      if (!motion || !steps) throw unreadable();
      if (scoped) return [n];
      const had = project.motions.get(motion);
      if (had?.has(plain(printCss(body)))) return [];
      if (had || TAILWIND_MOTION.test(motion)) throw motionTaken(motion);
      return [n];
    }
    if (!inside && body && !scoped && name === "theme" && /^(?:inline|static|)$/.test(rest)) return wrap(fresh(body, true));
    if (!inside && body && name === "property" && /^--[\w-]+$/.test(rest) && body.every((d) => !isRule(d))) {
      if (TAILWIND_NAME.test(rest) || project.names.has(rest)) throw new StyleRefused(`Its styles redefine ${rest}, and your pages may use it already.`);
      return [n];
    }
    if (!inside && body && name === "utility") {
      const utility = /^([a-z][\w-]*?)(-\*)?$/i.exec(rest);
      if (!utility) throw unreadable();
      const used = utility[2] ? startsOne(project.words, `${utility[1]}-`) : project.words.has(utility[1]!);
      if (used) throw new StyleRefused(`Its styles change the class ${utility[1]}, which your pages use already.`);
      return wrap(nested(body));
    }
    throw new StyleRefused(`Its styles use @${name || "…"}, which can reach past the part.`);
  };

  const nested = (body: readonly CssNode[]): CssNode[] =>
    body.flatMap((n): CssNode[] => {
      if (!isRule(n)) return [n];
      if (n.head.startsWith("@")) return atRule(n, true, nested);
      // `:root:not(&)` is every page; a selector with no `&` is one inside the part.
      for (const s of selectors(n.head))
        if (!s || /:global/i.test(s) || (s.includes("&") && !outside(s).includes("&")))
          throw new StyleRefused("Its styles change the whole page, not only the part.");
      return n.body ? [{ head: n.head, body: nested(n.body) }] : [];
    });

  const outer = (body: readonly CssNode[]): CssNode[] =>
    body.flatMap((n): CssNode[] => {
      if (!isRule(n)) throw unreadable();
      if (n.head.startsWith("@")) return atRule(n, false, outer);
      if (!n.body) return [];
      const list = selectors(n.head);
      if (!scoped && list.every((s) => ROOT.test(s))) {
        const names = fresh(n.body, false);
        return names.length ? [{ head: n.head, body: names }] : [];
      }
      for (const s of list) {
        const classes = [...outside(s).matchAll(/\.(-?[A-Za-z_\u0080-\uffff][\w\u0080-\uffff-]*)/g)]
          .map((m) => m[1]!)
          .filter((c) => c !== "dark" && c !== "light");
        if (!classes.length || /:global/i.test(s)) throw new StyleRefused(`Its styles change ${s.slice(0, 60) || "everything"} on every page.`);
        if (!scoped && classes.every((c) => project.words.has(c)))
          throw new StyleRefused(`Its styles change the class ${classes[0]}, which your pages use already.`);
        if (code !== undefined && !classes.some((c) => !project.words.has(c) && startsOne(code, c)))
          throw new StyleRefused(`Its styles change the class ${classes[0]}, which the part doesn't use itself.`);
      }
      return [{ head: n.head, body: nested(n.body) }];
    });

  return outer(nodes);
}

const motionTaken = (name: string) => new StyleRefused(`It brings an animation called ${name}, and your project or Tailwind has another one with that name.`);

type Values = Record<string, unknown>;
const isObject = (v: unknown): v is Values => !!v && typeof v === "object" && !Array.isArray(v);

/** Colors as older parts write them: `240 5.9% 10%`. */
const BARE_HSL = /^-?[\d.]+(?:deg)?\s+[\d.]+%\s+[\d.]+%(?:\s*\/\s*[\d.]+%?)?$/;
const COLOR = /^(?:#[\da-f]{3,8}$|(?:rgba?|hsla?|hwb|oklch|oklab|lch|lab|color|color-mix)\()/i;

/**
 * A part's `cssVars`, and what an older part keeps in its Tailwind settings, as the CSS that shadcn/ui's tool writes for
 * them: names on `:root` and `.dark`, and for each color the one that `bg-…` reads.
 */
export function cssFromVars(cssVars: unknown, tailwind: unknown): string {
  const theme = new Map<string, string>();
  const sides: Record<"light" | "dark", Map<string, string>> = { light: new Map(), dark: new Map() };
  const set = (into: Map<string, string>, name: string, value: unknown) => {
    if (typeof value !== "string" && typeof value !== "number") throw unreadable();
    const v = String(value).trim();
    if (!/^[\w-]+$/.test(name) || !v) throw new StyleRefused("Its styles have a name that Inspa can't add.");
    const read = parseCss(`--${name}: ${v};`);
    if (read.length !== 1 || isRule(read[0]!)) throw unreadable();
    into.set(name, BARE_HSL.test(v) ? `hsl(${v})` : v);
  };
  if (cssVars !== undefined) {
    if (!isObject(cssVars)) throw unreadable();
    for (const [side, values] of Object.entries(cssVars)) {
      const into = side === "theme" ? theme : side === "light" || side === "dark" ? sides[side] : null;
      if (!into || !isObject(values)) throw unreadable();
      for (const [key, value] of Object.entries(values)) {
        const name = key.replace(/^--/, "");
        // Its name before Tailwind 4, and since.
        set(into, name === "sidebar-background" && into !== theme ? "sidebar" : name, value);
      }
    }
  }
  for (const side of [sides.light, sides.dark])
    for (const [name, value] of side) if (COLOR.test(value) && !theme.has(`color-${name}`)) theme.set(`color-${name}`, `var(--${name})`);

  let motions = "";
  const config = isObject(tailwind) ? tailwind.config : tailwind;
  if (config !== undefined) {
    const settings = new StyleRefused("It changes your Tailwind settings, which every page uses.");
    if (!isObject(config) || Object.entries(config).some(([k, v]) => k !== "theme" && !(Array.isArray(v) && !v.length))) throw settings;
    const { extend = {}, ...rest } = isObject(config.theme) ? config.theme : {};
    if (Object.keys(rest).length || !isObject(extend)) throw settings;
    for (const [kind, values] of Object.entries(extend)) {
      if (!isObject(values) || !["colors", "keyframes", "animation"].includes(kind)) throw settings;
      for (const [name, value] of Object.entries(values)) {
        if (kind === "keyframes") motions += cssFromJson({ [`@keyframes ${name}`]: kebab(value) });
        else if (kind === "animation") set(theme, `animate-${name}`, value);
        else
          for (const [shade, color] of Object.entries(isObject(value) ? value : { DEFAULT: value })) {
            const full = `color-${name}${shade === "DEFAULT" ? "" : `-${shade}`}`;
            // `hsl(var(--x))` was for bare values, and those are whole colors here.
            if (!theme.has(full)) set(theme, full, typeof color === "string" ? color.replace(/^hsl\((var\(--[\w-]+\))\)$/, "$1") : color);
          }
      }
    }
  }
  const block = (head: string, names: ReadonlyMap<string, string>) =>
    names.size ? `${head} {\n${[...names].map(([n, v]) => `  --${n}: ${v};\n`).join("")}}\n` : "";
  return block("@theme inline", theme) + block(":root", sides.light) + block(".dark", sides.dark) + motions;
}

/** `backgroundPosition` as `background-position`, in the steps of an animation. */
function kebab(steps: unknown): Values {
  if (!isObject(steps)) throw unreadable();
  return Object.fromEntries(
    Object.entries(steps).map(([step, values]) => {
      if (!isObject(values)) throw unreadable();
      return [
        step,
        Object.fromEntries(Object.entries(values).map(([k, v]) => [k.startsWith("--") ? k : k.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`), v])),
      ];
    }),
  );
}
