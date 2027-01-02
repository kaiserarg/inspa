/**
 * Motion in source, no agent: read and write how an element appears, leaves, reacts to the pointer and changes, in the
 * styling it already uses.
 *
 *   readMotion(root, { src: "src/Hero.tsx:5:7" })
 *     → { enter: { preset: "slide-up", duration: 400, … }, exit: { supported: false, reason }, hover, transition, … }
 *   editMotion(root, { src, patch: { enter: { preset: "fade", duration: 400, easing: "ease-out" } } })
 *
 * - Tailwind apps get classes on the element (./motion-tailwind.ts), with tw-animate-css's own when the app has it;
 * - everything else gets CSS (./motion-css.ts) on the element's own class. A class other elements share is left alone:
 *   the element gets one of its own (`button-motion`), unless the change is for every use (`all`);
 * - an element driven by an animation library in code (`<motion.div>`, GSAP) is read, never written.
 *
 * A write that changes nothing the source says leaves the files byte for byte.
 */
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path, { join } from "node:path";
import ts = require("typescript");
import { writeFileAtomic } from "../atomic-write.js";
import { assertInDesignerScope } from "../designer-scope.js";
import { commitSource, readResolved, resolveSource, type ResolvedSource } from "../source-resolve.js";
import { rewriteClassList } from "../tailwind/classes.js";
import { detectTailwind, type TailwindInfo } from "../tailwind/theme.js";
import { tokenSourceFiles } from "../token-refs.js";
import { buildFileDiff, type FileDiff } from "./diff.js";
import {
  block,
  editRule,
  removeRule,
  STATE_PSEUDO,
  type CssFacets,
  type HiddenState,
  hoverProperty,
  readCssFacets,
  writeCssEnter,
  writeCssExit,
  writeCssHover,
  writeCssTransition,
} from "./motion-css.js";
import {
  coversHover,
  readTailwindEnter,
  readTailwindExit,
  readTailwindHover,
  readTailwindStates,
  readTailwindTransition,
  stateExitPrefix,
  type TailwindExitVia,
  type TailwindSetup,
  writeTailwindEnter,
  writeTailwindExit,
  writeTailwindHover,
  writeTailwindTransition,
} from "./motion-tailwind.js";
import { beatenBy, type OnPage, placeOf, removeFromBody, setInBody, setters, type StateRule, stateDecls, stateRules } from "./state-cascade.js";
import {
  dropUnusedKeyframes,
  HOVER_PRESETS,
  type HoverPreset,
  isEasing,
  keyframesBlock,
  type MotionAnimPatch,
  type MotionEnter,
  MotionError,
  type MotionExit,
  type MotionFrom,
  type MotionHover,
  MOTION_PRESETS,
  MOTION_SPRINGS,
  MOTION_STATES,
  type MotionState,
  type MotionTransition,
  NO_ANIM,
  parseTransition,
  readKeyframes,
  type StyleDecl,
} from "./motion-values.js";
import { statePropsOfClasses, statePropsOfDecls, type StateProp, withoutStateClasses } from "./state-props.js";
import { declarationsOf, forwardedClassName, importedSheet, mediaBlocks, topLevelRules } from "./style-rule.js";
import { findJsxElement } from "./text.js";

export {
  HOVER_PRESETS,
  type HoverPreset,
  type MotionAnimPatch,
  type MotionEnter,
  MotionError,
  type MotionExit,
  type MotionFrom,
  type MotionHover,
  MOTION_PRESETS,
  type MotionPreset,
  type MotionRefusal,
  type MotionState,
  type MotionTransition,
  type StyleDecl,
} from "./motion-values.js";

export { type OnPage, parseOnPage } from "./state-cascade.js";

export type MotionSystem = "css" | "css-module" | "tailwind" | "library" | "none";

export interface MotionRead {
  transition: MotionTransition[];
  states: Partial<Record<MotionState, StyleDecl[]>>;
  /** What each state sets by itself, of the looks the Design tab changes per state (./state-props.ts). */
  stateProps?: Partial<Record<MotionState, StateProp[]>>;
  hover: MotionHover;
  enter: MotionEnter;
  exit: MotionExit;
  /** Where the motion is written, `file:line`. */
  source: string;
  system: MotionSystem;
  writable: boolean;
  /** Why it can't be written, in plain words. */
  why?: string;
}

export interface MotionPatch {
  /** The whole transition list; `[]` removes it. Left out: unchanged. */
  transition?: MotionTransition[];
  /** Declarations to set in each state (a value of `""` removes that declaration). */
  states?: Partial<Record<MotionState, StyleDecl[]>>;
  /** How it appears; null for no entrance. */
  enter?: MotionAnimPatch | null;
  /** How it leaves; null for no exit. */
  exit?: MotionAnimPatch | null;
  /** What it does under the pointer; null for nothing. Its change is made smooth when nothing else does. */
  hover?: HoverPreset | null;
}

export interface MotionTarget {
  /** The element, `file:line:col`. For one use of a component, the call site. */
  src: string;
  /** `src` is a call site: the element inside the component, which has to pass its class on. */
  definition?: string;
  /** The change is for every use, so a shared class may take it. */
  all?: boolean;
  /** The element on the page: its classes decide which rules a hover, pressed or focus look comes from. */
  on?: OnPage;
}

export interface MotionEditRequest extends MotionTarget {
  patch: MotionPatch;
}

export interface MotionEditResult {
  files: string[];
  diffs: FileDiff[];
  system: MotionSystem;
  tag: string;
  /** What the element's motion reads as after the write. `movedTo`: where the element starts now, when its lines moved. */
  after: MotionRead & { movedTo?: string };
}

// ---------------------------------------------------------------------------------------------
// Validation

const PROP = /^-{0,2}[a-z][a-z0-9-]{0,60}$/;
const BAD_VALUE = /[;{}<>\n\r\\"'`[\]]|\/\*|!important/i;

function checkTiming(times: number[], easing: string): void {
  for (const n of times) if (!Number.isFinite(n) || n < 0 || n > 60_000) throw new MotionError("invalid", `Not a time this edit writes: ${n}`);
  if (!MOTION_SPRINGS[easing] && (!isEasing(easing.trim()) || BAD_VALUE.test(easing) || easing.length > 300))
    throw new MotionError("invalid", `Not an easing this edit writes: ${easing}`);
}

export function validateMotionPatch(patch: MotionPatch): void {
  if (Object.values(patch).every((v) => v === undefined))
    throw new MotionError("invalid", "Nothing to change: send `transition`, `states`, `enter`, `exit` or `hover`.");
  for (const a of [patch.enter, patch.exit]) {
    if (!a) continue;
    if (a.preset !== undefined && a.preset !== "custom" && !Object.hasOwn(MOTION_PRESETS, a.preset))
      throw new MotionError("invalid", `Not a preset: ${a.preset}`);
    checkTiming([a.duration, a.delay ?? 0], a.easing);
  }
  if (patch.hover && !HOVER_PRESETS.includes(patch.hover)) throw new MotionError("invalid", `Not a hover preset: ${patch.hover}`);
  for (const t of patch.transition ?? []) {
    if (t.property !== "all" && !PROP.test(t.property)) throw new MotionError("invalid", `Not a property to transition: ${t.property}`);
    checkTiming([t.durationMs, t.delayMs], t.easing);
  }
  for (const [state, decls] of Object.entries(patch.states ?? {})) {
    if (!MOTION_STATES.includes(state as MotionState)) throw new MotionError("invalid", `Not a state this edit writes: ${state}`);
    for (const d of decls ?? []) {
      if (!PROP.test(d.prop)) throw new MotionError("invalid", `Not a property this edit writes: ${d.prop}`);
      if (d.value.length > 300 || BAD_VALUE.test(d.value)) throw new MotionError("invalid", `Not a value this edit writes: ${d.value}`);
    }
  }
}

/** The POST body's `patch`; throws `invalid`. */
export function parseMotionPatch(raw: unknown): MotionPatch {
  if (!raw || typeof raw !== "object") throw new MotionError("invalid", "`patch` must be an object.");
  const r = raw as Record<string, unknown>;
  const patch: MotionPatch = {};
  const text = (v: unknown, or: string) => (typeof v === "string" ? v.trim() : or);
  if (r.transition !== undefined) {
    if (!Array.isArray(r.transition) || r.transition.length > 12) throw new MotionError("invalid", "`transition` must be a list.");
    patch.transition = r.transition.map((t) => {
      const o = (t ?? {}) as Record<string, unknown>;
      return { property: text(o.property, "all"), durationMs: Number(o.durationMs ?? 0), easing: text(o.easing, "ease"), delayMs: Number(o.delayMs ?? 0) };
    });
  }
  if (r.states !== undefined) {
    if (!r.states || typeof r.states !== "object") throw new MotionError("invalid", "`states` must be an object.");
    patch.states = {};
    for (const [k, v] of Object.entries(r.states as Record<string, unknown>)) {
      if (!Array.isArray(v) || v.length > 40) throw new MotionError("invalid", `\`states.${k}\` must be a list.`);
      patch.states[k as MotionState] = v.map((d) => {
        const o = (d ?? {}) as Record<string, unknown>;
        return { prop: String(o.prop ?? "").trim(), value: String(o.value ?? "").trim() };
      });
    }
  }
  for (const which of ["enter", "exit"] as const) {
    const v = r[which];
    if (v === undefined) continue;
    if (v === null) {
      patch[which] = null;
      continue;
    }
    if (typeof v !== "object") throw new MotionError("invalid", `\`${which}\` must be an object.`);
    const o = v as Record<string, unknown>;
    patch[which] = {
      ...(typeof o.preset === "string" ? { preset: o.preset as MotionAnimPatch["preset"] } : {}),
      duration: Number(o.duration ?? 0),
      easing: text(o.easing, "ease"),
      delay: Number(o.delay ?? 0),
    };
  }
  if (r.hover !== undefined) patch.hover = r.hover as HoverPreset | null;
  validateMotionPatch(patch);
  return patch;
}

// ---------------------------------------------------------------------------------------------
// The element

const LIBRARY_PROPS = new Set(["whileHover", "whileTap", "whileFocus", "whileInView", "animate", "initial", "exit", "variants", "layout"]);
const CLASS_FNS = /^(cn|clsx|cx|classnames|classNames|twMerge|twJoin)$/;
/** Markup files: their opening tags are close enough to JSX to be read as it. */
const MARKUP = /\.(?:html?|astro|vue|svelte)$/i;

interface Span {
  start: number;
  end: number;
}

interface Place {
  loc: ResolvedSource;
  code: string;
  sf: ts.SourceFile;
  markup: boolean;
  tag: string;
  open: ts.JsxOpeningElement | ts.JsxSelfClosingElement;
  attrs: Map<string, ts.JsxAttribute>;
  /** The classes written as plain text, and where. */
  classes: string;
  spans: Span[];
  /** The class text is a template: new classes go in its first piece. */
  template: boolean;
  /** Where a class list goes when the element has none, and how it is written. */
  insert?: { at: number; text: (classes: string) => string };
  module?: { from: string; key: string };
}

const isLit = (n: ts.Node): n is ts.StringLiteral | ts.NoSubstitutionTemplateLiteral => ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n);

function exprOf(attr: ts.JsxAttribute | undefined): ts.Expression | undefined {
  const init = attr?.initializer;
  return init && ts.isJsxExpression(init) ? init.expression : (init as ts.Expression | undefined);
}

/** `code` with everything but the opening tag at `line:column` blanked, so a markup file parses as one JSX element. */
function onlyTag(code: string, line: number, column: number): string {
  const lines = code.split("\n");
  const at = lines.slice(0, line - 1).reduce((n, l) => n + l.length + 1, 0) + column - 1;
  let quote = "";
  let end = at;
  for (; end < code.length; end++) {
    const c = code[end]!;
    if (quote) quote = c === quote ? "" : quote;
    else if (c === '"' || c === "'") quote = c;
    else if (c === ">") break;
  }
  const tag = code.slice(at, end).replace(/\/$/, " ");
  return `${code.slice(0, at).replace(/[^\n]/g, " ")}${tag}/>`;
}

/** The places already resolved in this edit, and what their files say now: a second look reads the new text. */
type Seen = Map<string, { loc: ResolvedSource; code: string }>;

async function locate(root: string, src: string, seen: Seen): Promise<Place> {
  let at = seen.get(src);
  if (!at) {
    try {
      const loc = resolveSource(root, src);
      at = { loc, code: await readResolved(loc) };
    } catch (e) {
      throw new MotionError("invalid", (e as Error).message);
    }
    seen.set(src, at);
  }
  return placeAt(at.loc, at.code);
}

function placeAt(loc: ResolvedSource, code: string): Place {
  const markup = MARKUP.test(loc.file);
  const kind = markup || /\.tsx$/i.test(loc.file) ? ts.ScriptKind.TSX : /\.ts$/i.test(loc.file) ? ts.ScriptKind.TS : ts.ScriptKind.JSX;
  const sf = ts.createSourceFile(loc.file, markup ? onlyTag(code, loc.line, loc.column ?? 1) : code, ts.ScriptTarget.Latest, true, kind);
  const el = findJsxElement(sf, loc.line, loc.column ?? 1);
  if (!el) throw new MotionError("not-found", "This part of the page moved in the code. Reload the page and pick it again.");
  const open = ts.isJsxElement(el) ? el.openingElement : el;
  const attrs = new Map<string, ts.JsxAttribute>();
  for (const p of open.attributes.properties) if (ts.isJsxAttribute(p)) attrs.set(p.name.getText(sf), p);
  return { loc, code, sf, markup, tag: open.tagName.getText(sf), open, attrs, ...classesOf(sf, code, open, attrs, markup) };
}

function classesOf(
  sf: ts.SourceFile,
  code: string,
  open: Place["open"],
  attrs: Place["attrs"],
  markup: boolean,
): Pick<Place, "classes" | "spans" | "template" | "insert" | "module"> {
  const none = { classes: "", spans: [], template: false };
  const attr = attrs.get("className") ?? attrs.get("class");
  if (!attr) {
    const name = markup ? "class" : "className";
    return {
      ...none,
      insert: { at: (open.typeArguments ? code.indexOf(">", open.typeArguments.end) + 1 : 0) || open.tagName.end, text: (c) => ` ${name}="${c}"` },
    };
  }
  const e = exprOf(attr);
  const of = (spans: Span[], template = false) => ({ classes: spans.map((s) => code.slice(s.start, s.end)).join(" "), spans, template });
  const inside = (n: ts.Node, tail = 1): Span => ({ start: n.getStart(sf) + 1, end: n.getEnd() - tail });
  if (!e) return none;
  if (isLit(e)) return of([inside(e)]);
  if (ts.isTemplateExpression(e)) return of([inside(e.head, 2), ...e.templateSpans.map((s) => inside(s.literal, ts.isTemplateTail(s.literal) ? 1 : 2))], true);
  if (ts.isCallExpression(e) && CLASS_FNS.test(e.expression.getText(sf))) {
    const lits = e.arguments.filter(isLit);
    if (lits.length) return of(lits.map((l) => inside(l)));
    const last = e.arguments.filter((a) => a.getText(sf) !== "className").at(-1);
    return last ? { ...none, insert: { at: last.getEnd(), text: (c) => `, "${c}"` } } : none;
  }
  const access =
    ts.isPropertyAccessExpression(e) && ts.isIdentifier(e.expression)
      ? { obj: e.expression.text, key: e.name.text }
      : ts.isElementAccessExpression(e) && ts.isIdentifier(e.expression) && isLit(e.argumentExpression)
        ? { obj: e.expression.text, key: e.argumentExpression.text }
        : null;
  for (const d of access ? sf.statements : []) {
    if (!ts.isImportDeclaration(d) || !ts.isStringLiteral(d.moduleSpecifier)) continue;
    if (d.importClause?.name?.text === access!.obj && /\.module\.css$/i.test(d.moduleSpecifier.text))
      return { ...none, module: { from: d.moduleSpecifier.text, key: access!.key } };
  }
  return none;
}

const words = (s: string) => s.split(/\s+/).filter(Boolean);

/** The element's file with its class list as `next`: only the classes that differ are touched. */
function withClasses(p: Place, next: string): string {
  if (!p.spans.length) return p.insert && next ? p.code.slice(0, p.insert.at) + p.insert.text(next) + p.code.slice(p.insert.at) : p.code;
  let out = p.code;
  const want = words(next);
  if (p.spans.length === 1 && !p.template) {
    const { start, end } = p.spans[0]!;
    const attr = p.attrs.get("className") ?? p.attrs.get("class");
    // A class list Inspa made and emptied again goes with its attribute.
    if (!want.length && attr && isLit(exprOf(attr)!)) {
      const from = attr.getStart(p.sf);
      return out.slice(0, from).replace(/\s$/, "") + out.slice(attr.getEnd());
    }
    return out.slice(0, start) + next + out.slice(end);
  }
  const had = words(p.classes);
  const added = want.filter((c) => !had.includes(c));
  const into = p.template ? 0 : p.spans.length - 1;
  for (let i = p.spans.length - 1; i >= 0; i--) {
    const { start, end } = p.spans[i]!;
    const text = out.slice(start, end);
    const list = words(text).filter((c) => want.includes(c));
    if (i === into) list.push(...added);
    const pre = p.template && i > 0 ? (/^\s*/.exec(text)?.[0] ?? "") : "";
    const post = p.template && i < p.spans.length - 1 ? /\s*$/.exec(text)?.[0] || (i === into && added.length ? " " : "") : "";
    out = out.slice(0, start) + pre + list.join(" ") + post + out.slice(end);
  }
  return out;
}

/** An animation library in code moves the element: which one. */
function libraryOf(p: Place): string | null {
  const imports = p.sf.statements.filter(ts.isImportDeclaration).map((d) => (ts.isStringLiteral(d.moduleSpecifier) ? d.moduleSpecifier.text : ""));
  const framer = imports.some((m) => m === "framer-motion" || m === "motion/react" || m.startsWith("motion/"));
  if (/^(?:motion|m)\.[a-z]/.test(p.tag) || (framer && [...p.attrs.keys()].some((k) => LIBRARY_PROPS.has(k)))) return "Framer Motion";
  return imports.some((m) => m === "gsap" || m.startsWith("gsap/") || m === "@gsap/react") ? "GSAP" : null;
}

function inlineTransition(p: Place): MotionTransition[] | undefined {
  const e = exprOf(p.attrs.get("style"));
  const value =
    e && ts.isObjectLiteralExpression(e)
      ? e.properties
          .filter(ts.isPropertyAssignment)
          .filter((x) => x.name.getText(p.sf) === "transition" && isLit(x.initializer))
          .map((x) => (x.initializer as ts.StringLiteral).text)[0]
      : e && isLit(e)
        ? declarationsOf(e.text).find((d) => d.prop === "transition")?.value
        : undefined;
  return value === undefined ? undefined : parseTransition(value);
}

/** It is rendered only under a JSX `&&` or a ternary: React takes it away at once, so CSS never sees it leave. */
function unmounts(p: Place): boolean {
  if (p.markup) return false;
  let n: ts.Node | undefined = (ts.isJsxSelfClosingElement(p.open) ? p.open : p.open.parent).parent;
  while (n && ts.isParenthesizedExpression(n)) n = n.parent;
  if (!n) return false;
  return (
    ts.isConditionalExpression(n) ||
    (ts.isBinaryExpression(n) &&
      [ts.SyntaxKind.AmpersandAmpersandToken, ts.SyntaxKind.BarBarToken, ts.SyntaxKind.QuestionQuestionToken].includes(n.operatorToken.kind as never))
  );
}

const VANISHES = "The app takes this away the moment it closes, so there is no time to animate it. Ask in chat to keep it on screen while it leaves.";
const STAYS = "Nothing on this page hides this, so it never leaves.";
const EVERY_USE = "This comes with every use of it. Choose All uses above to change it.";
const LOOPS = "This already has an animation that never stops, so it can't have another.";

// ---------------------------------------------------------------------------------------------
// Plain CSS: the rules about the element

interface Sheet {
  rel: string;
  abs: string;
  text: string;
  /** Where the CSS sits in the file, for a `<style>` in a page. */
  at?: Span;
}

/** One class (or two together) that styles the element, and what it says about motion. */
interface Spot {
  sheet: Sheet;
  cls: string;
  /** Other elements have it too. */
  shared: boolean;
  hidden: HiddenState | { reason: string };
  facets: CssFacets;
}

const STYLE_TAG = /<style\b(?![^>]*\btype=["'](?!text\/css))[^>]*>([\s\S]*?)<\/style>/gi;

function pageSheets(file: Pick<ResolvedSource, "file" | "abs">, code: string): Sheet[] {
  return [...code.matchAll(STYLE_TAG)].map((m) => {
    const start = m.index + m[0].indexOf(">") + 1;
    return { rel: file.file, abs: file.abs, text: m[1]!, at: { start, end: start + m[1]!.length } };
  });
}

function sheetsOf(root: string, p: Place): Sheet[] {
  const sheets: Sheet[] = [];
  for (const f of tokenSourceFiles(root)) if (/\.css$/i.test(f.rel) && !/\.module\.css$/i.test(f.rel)) sheets.push(f);
  if (!p.markup) return sheets;
  // A plain page is styled by its own `<style>` and the files it links to.
  const linked = [...p.code.matchAll(/<link\b[^>]*\bhref=["']([^"']+\.css)[^"']*["']/gi)].map((m) => m[1]!.replace(/^\.?\//, ""));
  const mine = linked.length ? sheets.filter((s) => linked.some((l) => s.rel === l || s.rel.endsWith(`/${l.replace(/^(?:\.\.\/)+/, "")}`))) : sheets;
  return [...(linked.length ? mine : /\.html?$/i.test(p.loc.file) ? [] : sheets), ...pageSheets(p.loc, p.code)];
}

const rulesIn = (css: string) => [
  ...topLevelRules(css),
  ...mediaBlocks(css).flatMap((b) => (b.condition === "(prefers-reduced-motion: no-preference)" ? b.rules : [])),
];

function hiddenOf(p: Place, css: string, cls: string): HiddenState | { reason: string } {
  if (unmounts(p)) return { reason: VANISHES };
  if (p.tag === "dialog") return { selector: `.${cls}:not([open])`, overlay: true };
  if (p.attrs.has("popover")) return { selector: `.${cls}:not(:popover-open)`, overlay: true };
  if (p.attrs.has("hidden")) return { selector: `.${cls}[hidden]`, overlay: false };
  for (const r of topLevelRules(css))
    if (r.selector.startsWith(`.${cls}`) && /^[.:[][^\s,>+~]*$/.test(r.selector.slice(cls.length + 1)) && hides(css.slice(r.bodyStart, r.close)))
      return { selector: r.selector, overlay: false };
  return { reason: STAYS };
}

const hides = (body: string) => declarationsOf(body).some((d) => d.prop === "display" && d.value === "none");

const STRING = /(["'`])(?:\\.|(?!\1)[^\\\n])*\1/g;
const CLASS_ATTR = /\bclass=(["'])([^"']*)\1/g;

/** How many elements are given `cls` in the code: a mapped row counts once. */
function usesOf(root: string, cls: string, outside?: string): number {
  const word = new RegExp(`(?<=^|[\\s"'\`])${cls.replace(/[^\w-]/g, "\\$&")}(?=$|[\\s"'\`])`, "g");
  let n = 0;
  for (const f of tokenSourceFiles(root)) {
    if (f.rel === outside || /\.(?:css|scss|less|json|md)$/i.test(f.rel) || !f.text.includes(cls)) continue;
    for (const [text] of f.text.matchAll(MARKUP.test(f.rel) ? CLASS_ATTR : STRING)) n += text.match(word)?.length ?? 0;
  }
  return n;
}

/** The classes with rules that style the element, the most specific last. */
function spotsOf(root: string, p: Place, sheets: Sheet[], classes: string[], all: boolean): Spot[] {
  const uses = new Map(classes.map((c) => [c, all ? 1 : usesOf(root, c)]));
  const out: Spot[] = [];
  for (const sheet of sheets) {
    const seen = new Set<string>();
    for (const r of rulesIn(sheet.text)) {
      const cls = /^\.([\w-]+(?:\.[\w-]+)*)(?::hover)?$/.exec(r.selector)?.[1];
      if (!cls || seen.has(cls) || !cls.split(".").every((c) => classes.includes(c))) continue;
      seen.add(cls);
      const hidden = hiddenOf(p, sheet.text, cls);
      out.push({
        sheet,
        cls,
        shared: cls.split(".").every((c) => uses.get(c)! > 1) || (!all && out.some((s) => s.cls === cls)),
        hidden,
        facets: readCssFacets(sheet.text, cls, "reason" in hidden ? null : hidden),
      });
    }
  }
  const at = (s: Spot) => s.cls.split(".").length * 1000 + classes.indexOf(s.cls.split(".").at(-1)!);
  return out.sort((a, b) => at(a) - at(b));
}

// ---------------------------------------------------------------------------------------------
// The plan: what is there, and how each part would be written

type Plan =
  | { system: "library" | "none"; read: MotionRead; p: Place }
  | { system: "css" | "css-module"; read: MotionRead; p: Place; spots: Spot[]; sheets: Sheet[]; base: string[]; all: boolean; cascade: Cascade }
  | {
      system: "tailwind";
      read: MotionRead;
      p: Place;
      info: TailwindInfo;
      setup: TailwindSetup;
      via: TailwindExitVia | null;
      inherited: string;
      entry: Sheet | null;
    };

const closed = (reason: string): MotionExit => ({ ...NO_ANIM, writable: false, supported: false, reason });
const animOf = (a: (Omit<MotionEnter, "writable" | "reason"> & { loops?: boolean }) | undefined): MotionEnter => {
  if (!a) return { ...NO_ANIM, writable: true };
  const { loops, ...rest } = a;
  return loops ? { ...rest, writable: false, reason: LOOPS } : { ...rest, writable: true };
};

async function plan(root: string, t: MotionTarget, seen: Seen = new Map()): Promise<Plan> {
  const p = await locate(root, t.src, seen);
  const source = `${p.loc.file}:${p.loc.line}`;
  const cannot = (system: "library" | "none", why: string): Plan => ({
    system,
    p,
    read: {
      transition: [],
      states: {},
      hover: { preset: "none", others: false },
      enter: { ...NO_ANIM, writable: false, reason: why },
      exit: closed(why),
      source,
      system,
      writable: false,
      why,
    },
  });
  const lib = libraryOf(p);
  if (lib) return cannot("library", `This already moves with the app's own animation code (${lib}). Describe the change in chat.`);

  const def = t.definition ? await locate(root, t.definition, seen).catch(() => null) : null;
  const passed = def ? forwardedClassName(def.code, def.loc.file, def.loc.line, def.loc.column ?? 1) : null;
  if (t.definition && !passed && !p.spans.length && drawnOnce(root, p.tag)) return plan(root, { src: t.definition, all: true }, seen);
  if (t.definition && !passed && !p.spans.length)
    return cannot("none", "One use of this can't have motion of its own. Choose All uses above, or describe it in chat.");
  // `<Card>` picked by its call site alone: whether it takes a class is up to it.
  if (!t.definition && /^[A-Z]/.test(p.tag) && !p.spans.length) return cannot("none", "Inspa can't add motion to this one by hand. Describe it in chat.");
  if (!p.spans.length && !p.insert && !p.module && !t.all) return cannot("none", "Inspa can't add motion to this one by hand. Describe it in chat.");

  const inline = inlineTransition(p);
  const css = await cssPlan(root, p, t, passed?.classes ?? [], source, inline);
  const own = css && (css.system === "css-module" || css.spots.some((s) => !s.shared));
  const info = own ? null : detectTailwind(root);
  if (info && (p.spans.length || p.insert)) return tailwindPlan(root, p, def?.classes ?? "", info, source, inline);
  return css ?? cannot("none", "Inspa can't add motion to this one by hand. Describe it in chat.");
}

/** A component used in one place only: a change to that use is a change to the component. */
function drawnOnce(root: string, tag: string): boolean {
  const use = new RegExp(`<${tag.replace(/\W/g, "\\$&")}(?=[\\s/>])`, "g");
  let n = 0;
  for (const f of tokenSourceFiles(root)) if (/\.[jt]sx?$/i.test(f.rel)) n += f.text.match(use)?.length ?? 0;
  return n === 1;
}

/** The sheets that can style the element in a state, and which of their rules are its own to change. */
interface Cascade {
  on: OnPage;
  sheets: Sheet[];
  /** The element's classes as that sheet writes them. */
  classes: (sheet: Sheet) => string[];
  /** Whether a change to a rule of these classes changes only what was picked. */
  writable: (compound: readonly string[], sheet: Sheet, own: string | null) => boolean;
}

function cascadeOf(root: string, p: Place, sheets: Sheet[], base: string[], t: MotionTarget): Cascade {
  const written = words(p.classes);
  const page = t.on?.classes.length ? t.on.classes : [...new Set([...base, ...written])];
  const key = p.module?.key;
  const tag = t.on?.tag ?? (/^[a-z][a-z0-9]*$/.test(p.tag) ? p.tag : undefined);
  const globals = p.module ? sheetsOf(root, p) : [];
  return {
    on: { ...t.on, ...(tag ? { tag } : {}), classes: page },
    sheets: [...sheets, ...globals],
    classes: (sheet) => (key && /\.module\.css$/i.test(sheet.rel) ? [key] : page),
    writable: (compound, sheet, own) => {
      if (key && /\.module\.css$/i.test(sheet.rel)) return true;
      // Every use: the classes the component writes, and its variants' (`btn--primary`), which no other file says.
      if (t.all) return compound.every((c) => base.includes(c) || written.includes(c) || usesOf(root, c, p.loc.file) === 0);
      return compound.some((c) => c === own || (written.includes(c) && usesOf(root, c) <= 1));
    },
  };
}

async function cssPlan(
  root: string,
  p: Place,
  t: MotionTarget,
  passed: string[],
  source: string,
  inline: MotionTransition[] | undefined,
): Promise<Extract<Plan, { system: "css" | "css-module" }> | null> {
  let sheets: Sheet[];
  let spots: Spot[];
  let base = passed;
  if (p.module) {
    const abs = path.resolve(path.dirname(p.loc.abs), p.module.from);
    const text = await readFile(abs, "utf8").catch(() => null);
    if (text === null) return null;
    sheets = [{ rel: path.relative(path.resolve(root), abs).split(path.sep).join("/"), abs, text }];
    spots = spotsOf(root, p, sheets, [p.module.key], true);
    if (!spots.length) return null;
  } else {
    sheets = sheetsOf(root, p);
    if (!p.spans.length && t.all) base = forwardedClassName(p.code, p.loc.file, p.loc.line, p.loc.column ?? 1)?.classes ?? base;
    const mine = words(p.classes);
    // The component's own classes come under the ones the call site adds.
    spots = [
      ...spotsOf(root, p, sheets, base, !!t.all && !passed.length).map((s) => (passed.length ? { ...s, shared: true } : s)),
      ...spotsOf(root, p, sheets, [...new Set([...base, ...mine])], !!t.all).filter((s) => s.cls.split(".").some((c) => mine.includes(c))),
    ];
  }
  if (!spots.length && !p.spans.length && !p.insert) return null;
  const found = <K extends keyof CssFacets>(k: K) => [...spots].reverse().find((s) => s.facets[k] !== undefined);
  const top = spots.at(-1);
  const hidden =
    [...spots]
      .reverse()
      .map((s) => s.hidden)
      .find((h) => !("reason" in h)) ??
    top?.hidden ??
    hiddenOf(p, "", "x");
  const exit = found("exit")?.facets.exit;
  const cascade = cascadeOf(root, p, sheets, base, t);
  const states: MotionRead["states"] = {};
  for (const s of MOTION_STATES) {
    const decls = stateDecls(
      stateRules(
        cascade.sheets.map((x) => ({ text: x.text, classes: cascade.classes(x) })),
        cascade.on,
        s,
      ),
      s,
    );
    if (decls.length) states[s] = decls;
  }
  const stateProps: MotionRead["stateProps"] = {};
  for (const [k, decls] of Object.entries(states)) stateProps[k as MotionState] = statePropsOfDecls(decls.map((d) => d.prop));
  const enterAt = found("enter");
  const rule = top && topLevelRules(top.sheet.text).find((r) => r.selector === `.${top.cls}`);
  const hiddenClass = "selector" in hidden ? /\.([\w-]+)$/.exec(hidden.selector.replace(/^\.[\w-]+(?=[.])/, ""))?.[1] : undefined;
  return {
    system: p.module ? "css-module" : "css",
    p,
    spots,
    sheets,
    base,
    all: !!t.all,
    cascade,
    read: {
      transition: inline ?? found("transition")?.facets.transition ?? [],
      states,
      stateProps,
      hover: found("hover")?.facets.hover ?? { preset: "none", others: false },
      enter: animOf(enterAt?.facets.enter),
      exit:
        "reason" in hidden
          ? closed(hidden.reason)
          : { ...(exit ?? NO_ANIM), writable: true, supported: true, ...(hiddenClass && !p.module ? { hiddenClass } : {}) },
      source: top && rule ? `${top.sheet.rel}:${lineOf(top, rule.bodyStart)}` : source,
      system: p.module ? "css-module" : "css",
      writable: true,
    },
  };
}

function lineOf(s: Spot, offset: number): number {
  return s.sheet.at ? 1 : s.sheet.text.slice(0, offset).split("\n").length;
}

async function tailwindPlan(
  root: string,
  p: Place,
  inherited: string,
  info: TailwindInfo,
  source: string,
  inline: MotionTransition[] | undefined,
): Promise<Plan> {
  const files = [...tokenSourceFiles(root)].filter((f) => /\.css$/i.test(f.rel));
  const entry = files.find((f) => f.rel === info.file) ?? files.find((f) => /@tailwind\s+(?:base|utilities)/.test(f.text)) ?? null;
  const setup: TailwindSetup = { version: info.version, library: files.some((f) => /@import\s+(?:url\()?["']tw-animate-css/.test(f.text)) };
  const keyframes = (name: string) => files.map((f) => readKeyframes(f.text, name)).find(Boolean) ?? null;
  const c = p.classes;
  const state = stateExitPrefix(c) ?? stateExitPrefix(inherited);
  const v4 = info.version === 4;
  const via: TailwindExitVia | { reason: string } =
    state !== null
      ? { kind: "state", prefix: state }
      : unmounts(p)
        ? { reason: VANISHES }
        : p.tag === "dialog"
          ? { kind: "hidden", prefix: v4 ? "not-open:" : "[&:not([open])]:" }
          : p.attrs.has("popover")
            ? { kind: "hidden", prefix: v4 ? "not-open:" : "[&:not(:popover-open)]:" }
            : p.attrs.has("hidden")
              ? { kind: "hidden", prefix: "[&[hidden]]:" }
              : { reason: STAYS };
  const theirs = readTailwindEnter(inherited, keyframes);
  const mine = readTailwindEnter(c, keyframes);
  const enter: MotionEnter = !mine && theirs && theirs.preset !== "none" ? { ...animOf(theirs), writable: false, reason: EVERY_USE } : animOf(mine);
  let exit: MotionExit;
  if ("reason" in via) exit = closed(via.reason);
  else {
    const own = readTailwindExit(c, via, keyframes);
    const from = own ? undefined : readTailwindExit(inherited, via, keyframes);
    exit = from ? { ...from, writable: false, supported: true, reason: EVERY_USE } : { ...(own ?? NO_ANIM), writable: true, supported: true };
  }
  return {
    system: "tailwind",
    p,
    info,
    setup,
    via: "reason" in via ? null : via,
    inherited,
    entry,
    read: {
      transition: inline ?? readTailwindTransition(c) ?? readTailwindTransition(inherited) ?? [],
      states: readTailwindStates(c),
      stateProps: Object.fromEntries(MOTION_STATES.map((s) => [s, statePropsOfClasses(c, `${VARIANT[s]}:`, info.theme)])),
      hover: readTailwindHover(c) ?? { preset: "none", others: !!readTailwindHover(inherited) },
      enter,
      exit,
      source,
      system: "tailwind",
      writable: true,
    },
  };
}

/** The Tailwind variant each state is written under. */
const VARIANT: Record<MotionState, string> = { hover: "hover", active: "active", focusVisible: "focus-visible" };

/** A value set in the element's own `style` wins over any state's rule, so such a change would do nothing. */
function inlineSets(p: Place, prop: string): boolean {
  const e = exprOf(p.attrs.get("style"));
  const names =
    e && ts.isObjectLiteralExpression(e)
      ? e.properties.flatMap((x) => (x.name ? [kebab(x.name.getText(p.sf))] : []))
      : e && isLit(e)
        ? declarationsOf(e.text).map((d) => d.prop)
        : [];
  return statePropsOfDecls(names).some((s) => statePropsOfDecls([prop]).includes(s));
}

/** The element's motion as its source says (GET /api/motion). */
export async function readMotion(root: string, target: MotionTarget | string): Promise<MotionRead> {
  return (await plan(root, typeof target === "string" ? { src: target } : target)).read;
}

// ---------------------------------------------------------------------------------------------
// Writing

interface Write {
  file: string;
  abs: string;
  before: string;
  after: string;
}

async function diffsOf(writes: readonly Write[]): Promise<FileDiff[]> {
  const diffs: FileDiff[] = [];
  const dir = await mkdtemp(join(tmpdir(), "inspa-motion-diff-"));
  try {
    for (const w of writes) {
      try {
        diffs.push(await buildFileDiff(dir, w.file, Buffer.from(w.before), Buffer.from(w.after)));
      } catch {
        diffs.push({ file: w.file, status: "modified", diff: "", added: 0, removed: 0 });
      }
    }
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => undefined);
  }
  return diffs;
}

/** What a hover effect with nothing to smooth it gets. */
const SMOOTH = { durationMs: 200, easing: "ease-out", delayMs: 0 };

/** Write the patch into the element's own styling (POST /api/motion). Throws {@link MotionError}; a refusal writes nothing. */
export async function editMotion(root: string, req: MotionEditRequest): Promise<MotionEditResult> {
  validateMotionPatch(req.patch);
  const seen: Seen = new Map();
  const pl = await plan(root, req, seen);
  if (pl.system === "library") throw new MotionError("library", pl.read.why!);
  if (pl.system === "none") throw new MotionError("no-rule", pl.read.why!);
  const { read, p } = pl;
  const patch = { ...req.patch };
  if (Object.values(patch.states ?? {}).some((decls) => decls?.some((d) => d.value && inlineSets(p, d.prop))))
    throw new MotionError("unsupported", "That is set on the element itself, which wins over a state. Describe it in chat.");
  if (patch.enter !== undefined && !read.enter.writable) throw new MotionError("unsupported", read.enter.reason!);
  if (patch.exit !== undefined && !read.exit.writable) throw new MotionError("unsupported", read.exit.reason!);
  if (patch.transition && inlineTransition(p))
    throw new MotionError("unsupported", "How this changes is set on the element itself, so it can't be changed by hand.");
  if (patch.hover && !patch.transition && !inlineTransition(p)) {
    const covered = read.transition.some((t) => coversHover(t.property, patch.hover!) || t.property === hoverProperty(patch.hover!));
    const first = read.transition[0];
    if (pl.system === "tailwind") {
      if (!covered) patch.transition = [{ ...(first ?? SMOOTH), property: "default" }];
    } else if (!read.transition.length) patch.transition = [{ property: "all", ...SMOOTH }];
    // `transform` doesn't cover `translate` and `scale` in plain CSS.
    else if (!read.transition.some((t) => t.property === "all" || t.property === hoverProperty(patch.hover!)))
      patch.transition = [...read.transition, { ...first!, property: hoverProperty(patch.hover) }];
  }

  const { writes, moved } =
    pl.system === "tailwind"
      ? { writes: tailwindWrites(root, pl as Extract<Plan, { system: "tailwind" }>, patch), moved: 0 }
      : cssWrites(root, pl as Extract<Plan, { system: "css" }>, patch);
  const changed = writes.filter((w) => w.before !== w.after).map(sameLineEnds);
  if (!changed.length) throw new MotionError("unchanged", "It already moves like that.");
  assertInDesignerScope(
    root,
    changed.map((w) => w.abs),
  );
  const own = changed.find((w) => w.abs === p.loc.abs);
  if (own) commitSource(p.loc, own.after, true);
  for (const w of changed) if (w !== own) await writeFileAtomic(w.abs, w.after, "utf8");
  // A page's own style sits above the element: more of it moves the element down.
  let movedTo: string | undefined;
  if (own && moved) {
    const start = p.open.getStart(p.sf) + moved;
    const above = writes
      .find((w) => w.abs === own.abs)!
      .after.slice(0, start)
      .split("\n");
    seen.get(req.src)!.loc = Object.create(p.loc, { line: { value: above.length }, column: { value: above.at(-1)!.length + 1 } }) as ResolvedSource;
    movedTo = `${p.loc.file}:${above.length}:${above.at(-1)!.length + 1}`;
  }
  for (const at of seen.values()) at.code = changed.find((w) => w.abs === at.loc.abs)?.after ?? at.code;
  return {
    files: changed.map((w) => w.file),
    diffs: await diffsOf(changed),
    system: pl.system,
    tag: p.tag,
    after: { ...(await plan(root, req, seen)).read, ...(movedTo ? { movedTo } : {}) },
  };
}

/** A file whose lines end the Windows way keeps them. */
const sameLineEnds = (w: Write): Write => (/\r\n/.test(w.before) && !/(^|[^\r])\n/.test(w.before) ? { ...w, after: w.after.replace(/\r?\n/g, "\r\n") } : w);

function tailwindWrites(root: string, pl: Extract<Plan, { system: "tailwind" }>, patch: MotionPatch): Write[] {
  const { p, setup, entry } = pl;
  let classes = p.classes;
  const frames: Array<{ name: string; kind: "enter" | "exit"; from: MotionFrom }> = [];
  if (patch.enter !== undefined) {
    const w = writeTailwindEnter(classes, patch.enter, setup);
    classes = w.classes;
    if (w.keyframes) frames.push({ ...w.keyframes, kind: "enter" });
  }
  if (patch.exit !== undefined) {
    const w = writeTailwindExit(classes, patch.exit, pl.via!, setup);
    classes = w.classes;
    if (w.keyframes) frames.push({ ...w.keyframes, kind: "exit" });
  }
  if (patch.hover !== undefined) classes = writeTailwindHover(classes, patch.hover);
  if (patch.transition) classes = writeTailwindTransition(classes, patch.transition, !!readTailwindTransition(pl.inherited)?.length);
  const states = Object.entries(patch.states ?? {}).flatMap(([s, decls]) => (decls ?? []).map((d) => ({ ...d, state: VARIANT[s as MotionState] })));
  // An empty value takes back what the state says about that property.
  for (const d of states) if (!d.value) classes = withoutStateClasses(classes, `${d.state}:`, d.prop, pl.info.theme);
  if (states.some((d) => d.value)) {
    const r = rewriteClassList(
      classes,
      states.filter((d) => d.value),
      pl.info.theme,
    );
    if (!r.ok) throw new MotionError("unsupported", r.error);
    classes = r.classes;
  }
  const out: Write[] = [
    { file: p.loc.file, abs: p.loc.abs, before: p.code, after: words(classes).join(" ") === words(p.classes).join(" ") ? p.code : withClasses(p, classes) },
  ];
  if (!entry) {
    if (frames.length) throw new MotionError("unsupported", "Inspa can't find the app's main styles, so it can't add this by hand.");
    return out;
  }
  let sheet = entry.text;
  for (const f of frames)
    if (!readKeyframes(sheet, f.name))
      sheet = `${sheet.replace(/\s*$/, "")}\n\n${keyframesBlock(f.name, f.kind, f.from, setup.version === 4 ? "transform" : "translate")}\n`;
  // Keyframes nothing plays any more go too.
  const gone = [...p.classes.matchAll(/animate-\[((?:appear|leave)-[a-z0-9-]+)_/g)].map((m) => m[1]!).filter((n) => !out[0]!.after.includes(n));
  for (const name of new Set(gone))
    if (![...tokenSourceFiles(root)].some((f) => f.abs !== entry.abs && f.abs !== p.loc.abs && f.text.includes(name))) sheet = dropUnusedKeyframes(sheet, name);
  if (sheet !== entry.text) out.push({ file: entry.rel, abs: entry.abs, before: entry.text, after: sheet });
  return out;
}

const kebab = (s: string) =>
  s
    .replace(/([a-z0-9])([A-Z])/g, "$1-$2")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-");

function cssWrites(root: string, pl: Extract<Plan, { system: "css" | "css-module" }>, patch: MotionPatch): { writes: Write[]; moved: number } {
  const { p, spots, sheets } = pl;
  const texts = new Map<Sheet, string>();
  const textOf = (s: Sheet) => texts.get(s) ?? s.text;
  const top = spots.at(-1);
  const mine = [...spots].reverse().find((s) => !s.shared);
  let own: { sheet: Sheet; cls: string; name: string } | null = null;

  /** Where a part of the motion is written: where it is now, else the element's own class, else a new one. */
  const spotFor = (k: keyof CssFacets): { sheet: Sheet; cls: string; over: boolean } => {
    const now = [...spots].reverse().find((s) => s.facets[k] !== undefined);
    if (now && !now.shared) return { sheet: now.sheet, cls: now.cls, over: false };
    if (mine) return { sheet: mine.sheet, cls: mine.cls, over: !!now };
    if (!own) {
      if (!p.spans.length && !p.insert)
        throw new MotionError("unsupported", "One use of this can't have motion of its own. Choose All uses above, or describe it in chat.");
      const sheet = top?.sheet ?? homeSheet(p, sheets);
      if (!sheet) throw new MotionError("no-rule", "Inspa can't find this app's styles, so it can't add motion by hand.");
      const stem = `${kebab(p.tag)}-motion`;
      let name = stem;
      const taken = (c: string) => usesOf(root, c) > 0 || sheets.some((s) => s.text.includes(`.${c}`));
      for (let i = 2; taken(name); i++) name = `${stem}-${i}`;
      // With the shared class in front it wins over that one, wherever the two load.
      own = { sheet, name, cls: top ? `${top.cls}.${name}` : name };
    }
    return { sheet: own.sheet, cls: own.cls, over: !!now };
  };
  const write = (at: { sheet: Sheet; cls: string }, fn: (css: string, cls: string) => string) =>
    texts.set(
      at.sheet,
      withBase(textOf(at.sheet), at.cls, (css) => fn(css, at.cls)),
    );

  if (patch.enter !== undefined) {
    const at = spotFor("enter");
    write(at, (css, cls) => writeCssEnter(css, cls, patch.enter!, at.over));
  }
  if (patch.exit !== undefined) {
    const at = spotFor("exit");
    write(at, (css, cls) => {
      const h = hiddenOf(p, css, cls);
      // A class that hides it (`.toast--hidden`) belongs to the rule it is written with.
      const known = spots.find((s) => !("reason" in s.hidden))?.hidden;
      const hidden = !("reason" in h) ? h : known && !("reason" in known) ? { ...known, selector: `.${cls}${known.selector.replace(/^\.[\w-]+/, "")}` } : null;
      if (!hidden) throw new MotionError("unsupported", STAYS);
      return writeCssExit(css, cls, hidden, patch.exit!);
    });
  }
  if (patch.hover !== undefined) {
    const at = spotFor("hover");
    if (at.over && patch.hover === null)
      throw new MotionError("unsupported", "Other parts of the app share this hover effect, so it can't be taken off here alone.");
    write(at, (css, cls) => writeCssHover(css, cls, patch.hover!));
  }
  if (patch.states)
    writeStates(
      pl.cascade,
      patch.states,
      texts,
      () => spotFor("hover"),
      () => (own as { name: string } | null)?.name ?? null,
    );
  if (patch.transition) {
    const at = spotFor("transition");
    write(at, (css, cls) => writeCssTransition(css, cls, patch.transition!, at.over));
  }

  let code = p.code;
  const made = own as { name: string } | null;
  let classes = made ? `${p.classes} ${made.name}`.trim() : p.classes;
  // A class Inspa added for motion that is all gone again goes too.
  const all = sheets.map(textOf).join("\n");
  classes = words(classes)
    .filter((c) => !/-motion(?:-\d+)?$/.test(c) || new RegExp(`\\.${c}(?![\\w-])`).test(all))
    .join(" ");
  const writes: Write[] = [];
  // The page's own `<style>` and the element are in one file: the later change first, so the other's place holds.
  const inPage = sheets.filter((s) => s.at && texts.has(s)).sort((a, b) => b.at!.start - a.at!.start);
  const place = p.spans[0]?.start ?? p.insert?.at ?? 0;
  const reclass = () => {
    if (classes !== words(p.classes).join(" ")) code = withClasses({ ...p, code }, classes);
  };
  for (const s of inPage.filter((x) => x.at!.start > place)) code = splice(code, s.at!, textOf(s));
  reclass();
  const placed = code.length;
  for (const s of inPage.filter((x) => x.at!.start < place)) code = splice(code, s.at!, textOf(s));
  writes.push({ file: p.loc.file, abs: p.loc.abs, before: p.code, after: code });
  for (const [s, text] of texts) if (!s.at) writes.push({ file: s.rel, abs: s.abs, before: s.text, after: text });
  return { writes, moved: code.length - placed };
}

/**
 * Each declaration of a state goes where the page will show it: into the rule that sets that look in that state
 * when it is the element's to change, else the element's own state rule, placed to win. When neither can, nothing
 * is written. An empty value takes back what the state's rules say about the property.
 */
function writeStates(
  cascade: Cascade,
  states: NonNullable<MotionPatch["states"]>,
  texts: Map<Sheet, string>,
  spot: () => { sheet: Sheet; cls: string },
  ownName: () => string | null,
): void {
  const textOf = (s: Sheet) => texts.get(s) ?? s.text;
  const at = (s: Sheet) => cascade.sheets.findIndex((x) => x === s);
  // `also`: classes the rule being tried is for, which the page may not have on just now (`.tab.is-open`).
  const rulesFor = (state: MotionState, sheet?: Sheet, text?: string, also: string[] = []) => {
    const name = ownName();
    const more = name ? [...also, name] : also;
    return stateRules(
      cascade.sheets.map((s) => ({ text: s === sheet ? text! : textOf(s), classes: [...cascade.classes(s), ...more] })),
      cascade.on,
      state,
    );
  };
  const mayChange = (r: StateRule) => r.single && !!r.compound && cascade.writable(r.compound, cascade.sheets[r.sheet]!, ownName());
  const shadowed = (r: StateRule | null) =>
    new MotionError(
      "hidden",
      r ? `${r.selector} sets this here and wins, so the change wouldn't show. Describe it in chat.` : "The change wouldn't show. Describe it in chat.",
    );

  for (const state of MOTION_STATES) {
    const pseudo = STATE_PSEUDO[state];
    for (const d of states[state] ?? []) {
      if (!d.value) {
        let kept: StateRule | null;
        let removed = false;
        // One rule at a time: what is taken out moves what comes after it.
        for (;;) {
          const saying = rulesFor(state).filter((r) => r.pseudos.includes(pseudo) && r.decls.some((x) => x.prop === d.prop));
          kept = saying.find((r) => !mayChange(r)) ?? null;
          const r = saying.find(mayChange);
          if (!r) break;
          const sheet = cascade.sheets[r.sheet]!;
          let out = editRule(textOf(sheet), r.rule, (body) => removeFromBody(body, [d.prop]));
          const left = topLevelRules(out).find((x) => x.bodyStart === r.rule.bodyStart);
          if (left && !out.slice(left.bodyStart, left.close).trim()) out = removeRule(out, left);
          texts.set(sheet, out);
          removed = true;
        }
        if (kept && !removed) throw shadowed(kept);
        continue;
      }

      const now = rulesFor(state);
      const setting = setters(now, d.prop);
      const wins = (r: StateRule) => !beatenBy(now, d.prop, placeOf(r.selector, r.sheet, r.rule.bodyStart));
      const winner = setting.find((r) => r.pseudos.includes(pseudo) && wins(r));
      if (winner && mayChange(winner)) {
        const sheet = cascade.sheets[winner.sheet]!;
        texts.set(
          sheet,
          editRule(textOf(sheet), winner.rule, (body) => setInBody(body, d.prop, d.value)),
        );
        continue;
      }

      const { sheet, cls } = spot();
      // A page with no style yet gets one made for it here.
      if (at(sheet) < 0) cascade.sheets.push(sheet);
      const selector = `.${cls}${pseudo}`;
      const text = textOf(sheet);
      const has = topLevelRules(text).some((r) => r.selector === selector);
      const added = (css: string, end: number) => `${css.slice(0, end)}\n\n${block(selector, [d])}${css.slice(end)}`;
      const tries = [
        () =>
          withBase(text, cls, (css) => {
            const own = topLevelRules(css).find((r) => r.selector === selector);
            if (own) return editRule(css, own, (body) => setInBody(body, d.prop, d.value));
            return added(css, topLevelRules(css).find((r) => r.selector === `.${cls}`)!.close + 1);
          }),
        // Nothing of its own yet: after the last rule that sets it in this file, which wins a tie.
        () => {
          const ends = setters(rulesFor(state), d.prop)
            .filter((r) => r.sheet === at(sheet))
            .map((r) => mediaBlocks(text).find((b) => r.rule.bodyStart >= b.bodyStart && r.rule.close <= b.close)?.close ?? r.rule.close);
          return has || !ends.length ? null : added(text, Math.max(...ends) + 1);
        },
      ];
      let lost: StateRule | null = winner ?? null;
      let next: string | null = null;
      for (const attempt of tries) {
        const out = attempt();
        if (out === null) continue;
        const rules = rulesFor(state, sheet, out, cls.split("."));
        const mine = rules.filter((r) => r.sheet === at(sheet) && r.selector === selector).at(-1);
        const beat = mine ? beatenBy(rules, d.prop, placeOf(selector, mine.sheet, mine.rule.bodyStart)) : null;
        if (mine && !beat) {
          next = out;
          break;
        }
        lost = beat ?? lost;
      }
      if (next === null) throw shadowed(lost);
      texts.set(sheet, next);
    }
  }
}

/** A new `<style>` in the head has an empty span: its tags are written with its first rule. */
const splice = (code: string, at: Span, css: string) =>
  at.start === at.end && !/<style\b[^>]*>$/i.test(code.slice(0, at.start))
    ? `${code.slice(0, at.start)}<style>\n${css.trim()}\n</style>\n${code.slice(at.end)}`
    : code.slice(0, at.start) + css + code.slice(at.end);

/** The stylesheet a new class goes in. */
function homeSheet(p: Place, sheets: Sheet[]): Sheet | null {
  if (p.markup) {
    const last = sheets.at(-1);
    if (last) return last;
    const head = p.code.search(/<\/head>/i);
    if (head < 0) return null;
    const made = { rel: p.loc.file, abs: p.loc.abs, text: "", at: { start: head, end: head } };
    sheets.push(made);
    return made;
  }
  return (
    (importedSheet(p.code, p.loc.file, sheets as never) as Sheet | undefined) ??
    (sheets.length === 1 ? sheets[0]! : (sheets.find((s) => /(?:^|\/)(?:globals?|index|styles?|main|app)\.css$/i.test(s.rel)) ?? null))
  );
}

/** Runs `fn` with a `.cls` rule for it to write in, and takes that rule away again when nothing went in it. */
function withBase(css: string, cls: string, fn: (css: string) => string): string {
  const base = (text: string) => topLevelRules(text).find((r) => r.selector === `.${cls}`);
  const had = !!base(css);
  const guard = mediaBlocks(css).find((b) => b.rules.some((r) => r.selector.startsWith(`.${cls}`)));
  const rule = topLevelRules(css).find((r) => r.selector.startsWith(`.${cls}`));
  const at = rule ? css.lastIndexOf(`.${cls}`, rule.bodyStart) : guard ? css.lastIndexOf("@media", guard.bodyStart) : -1;
  const body = css.trimEnd();
  let out = fn(
    had ? css : at < 0 ? `${body}${body ? "\n\n" : ""}.${cls} {\n}${css.slice(body.length) || "\n"}` : `${css.slice(0, at)}.${cls} {\n}\n\n${css.slice(at)}`,
  );
  const left = base(out);
  if (left && (!had || /-motion(?:-\d+)?$/.test(cls)) && !out.slice(left.bodyStart, left.close).trim())
    out = `${out.slice(0, out.lastIndexOf(`.${cls}`, left.bodyStart))}${out.slice(left.close + 1).trimStart()}`.replace(/\s*$/, /\s*$/.exec(css)![0]);
  return out;
}

/** The step's own line when the editor sent no title: "Motion on <button>". */
export function motionEditSummary(result: Pick<MotionEditResult, "tag">, patch: MotionPatch): string {
  const parts = [
    patch.enter !== undefined ? (patch.enter ? "appears" : "no entrance") : "",
    patch.exit !== undefined ? (patch.exit ? "leaves" : "no exit") : "",
    patch.hover !== undefined || patch.states ? "on hover" : "",
    patch.transition ? (patch.transition.length ? "changes smoothly" : "changes at once") : "",
  ].filter(Boolean);
  return `Motion on <${result.tag}>: ${parts.join(", ")}`;
}
