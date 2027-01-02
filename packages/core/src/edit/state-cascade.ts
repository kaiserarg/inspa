/**
 * Which CSS rule decides a look while an element is hovered, pressed or focused (./motion.ts), so a change made for a
 * state goes where the browser will show it. `.btn--primary:hover` after `.btn:hover` wins over it, and so on.
 */
import type { MotionState, StyleDecl } from "./motion-values.js";
import { appendDeclaration, declarationsOf, mediaBlocks, normalizeMedia, topLevelRules, type TopRule } from "./style-rule.js";
import { valueParts } from "./style-values.js";

/** The element as it is on the page. */
export interface OnPage {
  tag?: string;
  classes: string[];
  /** Its ancestors, each as `tag.class.class`, with `[data-theme=dark]` when one has it. */
  above?: string[];
  /** The width its frame is drawn at, px. */
  width?: number;
}

const words = (v: unknown, max: number): string[] =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && x.length > 0 && x.length <= 200).slice(0, max) : [];

/** The `on` of a request, kept to what is read from it; undefined when it says nothing usable. */
export function parseOnPage(raw: unknown): OnPage | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const o = raw as Record<string, unknown>;
  const classes = words(o.classes, 100);
  if (!classes.length) return undefined;
  const above = words(o.above, 100);
  return {
    classes,
    ...(above.length ? { above } : {}),
    ...(typeof o.tag === "string" && /^[a-z][a-z0-9-]{0,40}$/.test(o.tag) ? { tag: o.tag } : {}),
    ...(typeof o.width === "number" && o.width > 0 ? { width: o.width } : {}),
  };
}

export interface CascadeSheet {
  text: string;
  /** The classes the element has, as this sheet writes them (a CSS module writes its keys). */
  classes: readonly string[];
}

const PSEUDO: Record<MotionState, string> = { hover: ":hover", active: ":active", focusVisible: ":focus-visible" };
/** The pseudo-classes that hold along with each state: a pressed element is hovered, a keyboard-focused one focused. */
const ALONG: Record<MotionState, readonly string[]> = {
  hover: [":hover"],
  active: [":active", ":hover"],
  focusVisible: [":focus-visible", ":focus"],
};

const CORNER = /^border-(?:top|bottom|start|end)-(?:left|right|start|end)-radius$/;

/** Whether declaring `name` changes what `prop` is: itself, a shorthand that holds it, or a side of it. */
export function covers(name: string, prop: string): boolean {
  if (name === prop || name === "all") return true;
  if (prop === "background-color") return name === "background";
  if (prop === "background") return name === "background-color";
  if (prop === "border-radius") return CORNER.test(name);
  const b = /^border(?:-(width|style|color))?$/.exec(prop);
  if (!b) return false;
  const n = /^border(?:-(?:top|right|bottom|left))?(?:-(width|style|color))?$/.exec(name);
  return !!n && (!b[1] || !n[1] || n[1] === b[1]);
}

type Spec = [number, number, number];

const compare = (a: Spec, b: Spec) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2];

/** Splits on `sep` characters that are not inside brackets or parentheses. */
function split(text: string, sep: RegExp): string[] {
  const out: string[] = [];
  let depth = 0;
  let cur = "";
  for (const c of text) {
    if (c === "(" || c === "[") depth++;
    else if (c === ")" || c === "]") depth--;
    if (!depth && sep.test(c)) {
      out.push(cur);
      cur = "";
    } else cur += c;
  }
  out.push(cur);
  return out.map((s) => s.trim()).filter(Boolean);
}

const SIMPLE = /\*|[.#]?-?[_a-zA-Z][\w-]*|\[[^\]]*\]|::?[\w-]+(?:\((?:[^()]|\([^()]*\))*\))?/g;

function specificity(part: string): Spec {
  const out: Spec = [0, 0, 0];
  for (const compound of split(part, /[\s>+~]/)) {
    for (const s of compound.match(SIMPLE) ?? []) {
      const fn = /^:(not|is|has|where)\(([\s\S]*)\)$/.exec(s);
      if (fn) {
        if (fn[1] === "where") continue;
        const inner = split(fn[2]!, /,/).map(specificity).sort(compare).at(-1) ?? [0, 0, 0];
        inner.forEach((n, i) => (out[i] = out[i]! + n));
      } else if (s.startsWith("#")) out[0]++;
      else if (s.startsWith("::")) out[2]++;
      else if (/^[.[:]/.test(s)) out[1]++;
      else if (s !== "*") out[2]++;
    }
  }
  return out;
}

const DARK = /^\[data-theme=(["']?)dark\1\]$/;

/** Whether an ancestor written as `compound` can be among `above`. */
function mayBeAbove(compound: string, above: readonly string[]): boolean {
  const need = (compound.match(SIMPLE) ?? []).filter((s) => /^[.a-zA-Z_-]/.test(s) || DARK.test(s)).map((s) => (DARK.test(s) ? "[data-theme=dark]" : s));
  return above.some((a) => {
    const has: string[] = a.match(SIMPLE) ?? [];
    return need.every((n) => has.includes(n));
  });
}

/** One selector of a list, against the element in `state`: the state pseudo-classes it asks for, or null when it can't match. */
function matches(part: string, on: OnPage, classes: readonly string[], state: MotionState): string[] | null {
  const pieces = part.replace(/\s*([>+~])\s*/g, " $1 ").trim();
  const tokens = split(pieces, /\s/);
  const subject = tokens.at(-1)!;
  const pseudos: string[] = [];
  let named = false;
  for (const s of subject.match(SIMPLE) ?? []) {
    if (s.startsWith("::") || /^:(?:before|after|first-line|first-letter)$/.test(s)) return null;
    if (s.startsWith(".")) {
      if (!classes.includes(s.slice(1))) return null;
      named = true;
    } else if (s.startsWith(":not(")) {
      const no = s.slice(5, -1).trim();
      if (/^\.[\w-]+$/.test(no) && classes.includes(no.slice(1))) return null;
      if (ALONG[state].includes(no)) return null;
    } else if (s.startsWith(":")) {
      // Another state or condition (`:disabled`, `:first-child`): not the look that is being changed.
      if (!ALONG[state].includes(s)) return null;
      pseudos.push(s);
    } else if (s.startsWith("[") || s.startsWith("#")) return null;
    else if (s !== "*") {
      if (on.tag && s.toLowerCase() !== on.tag) return null;
      named = true;
    }
  }
  if (!named && !pseudos.length) return null;
  for (let i = 0; i < tokens.length - 1; i++) {
    const t = tokens[i]!;
    const next = tokens[i + 1]!;
    if (/^[>+~]$/.test(t) || next === "+" || next === "~") continue;
    if (on.above && !mayBeAbove(t, on.above)) return null;
  }
  return pseudos;
}

export interface StateRule {
  sheet: number;
  rule: TopRule;
  selector: string;
  pseudos: string[];
  spec: Spec;
  /** One selector on its own, at the top or in `@media (hover: hover)`: a change to it changes nothing else it lists. */
  single: boolean;
  /** The classes of a selector made of classes and one state pseudo-class alone (`.btn.btn-new:hover`). */
  compound: string[] | null;
  decls: Array<{ prop: string; value: string }>;
}

const ALWAYS = new Set(["(hover: hover)", "(prefers-reduced-motion: no-preference)"]);

/** Whether a `@media` condition can hold in the frame. */
function mayHold(condition: string, width: number | undefined): boolean {
  if (/\bprint\b/.test(condition)) return false;
  if (width === undefined) return true;
  for (const m of condition.matchAll(/\((min|max)-width: (\d+(?:\.\d+)?)(px|em|rem)\)/g)) {
    const px = Number(m[2]) * (m[3] === "px" ? 1 : 16);
    if (m[1] === "min" ? width < px : width > px) return false;
  }
  return true;
}

/** Every rule that styles the element while it is in `state`, in the order the sheets have them. */
export function stateRules(sheets: readonly CascadeSheet[], on: OnPage, state: MotionState): StateRule[] {
  const out: StateRule[] = [];
  sheets.forEach((sheet, index) => {
    const add = (rule: TopRule, selector: string, plain: boolean) => {
      const parts = split(selector, /,/);
      const body = sheet.text.slice(rule.bodyStart, rule.close);
      for (const part of parts) {
        const pseudos = matches(part, on, sheet.classes, state);
        if (!pseudos) continue;
        const compound = /^((?:\.[\w-]+)+)(:[\w-]+)?$/.exec(part);
        out.push({
          sheet: index,
          rule,
          selector: part,
          pseudos,
          spec: specificity(part),
          single: plain && parts.length === 1,
          compound: compound && (!compound[2] || compound[2] === PSEUDO[state]) ? compound[1]!.slice(1).split(".") : null,
          decls: declarationsOf(body),
        });
      }
    };
    const visit = (rule: TopRule, plain: boolean) => {
      if (!rule.nested) return add(rule, rule.selector, plain);
      // `.btn { …; &:hover { … } }`: read as the selector it stands for, and left as it is.
      const body = sheet.text.slice(rule.bodyStart, rule.close);
      const inner = topLevelRules(body);
      add({ ...rule, close: rule.bodyStart + Math.max(0, body.lastIndexOf(";", body.indexOf("{")) + 1) }, rule.selector, false);
      for (const r of inner) {
        const selector = r.selector.includes("&") ? r.selector.replaceAll("&", rule.selector) : `${rule.selector} ${r.selector}`;
        add({ ...r, bodyStart: r.bodyStart + rule.bodyStart, close: r.close + rule.bodyStart }, selector, false);
      }
    };
    const blocks = mediaBlocks(sheet.text).filter((b) => mayHold(normalizeMedia(b.raw), on.width));
    const rules = [
      ...topLevelRules(sheet.text).map((r) => ({ r, plain: true })),
      ...blocks.flatMap((b) => b.rules.map((r) => ({ r, plain: ALWAYS.has(b.condition) }))),
    ].sort((a, b) => a.r.bodyStart - b.r.bodyStart);
    for (const { r, plain } of rules) visit(r, plain);
  });
  return out;
}

const important = (value: string) => /!\s*important\s*$/i.test(value);

/** Where a declaration would be written. */
export interface Place {
  sheet: number;
  /** An offset in the sheet's text: of the rule it is in, or where the new rule goes. */
  at: number;
  spec: Spec;
}

export const placeOf = (selector: string, sheet: number, at: number): Place => ({ sheet, at, spec: specificity(selector) });

export const setters = (rules: readonly StateRule[], prop: string): StateRule[] => rules.filter((r) => r.decls.some((d) => covers(d.prop, prop)));

/** The first rule that sets `prop` and would win over a declaration at `place`; null when that one shows. */
export function beatenBy(rules: readonly StateRule[], prop: string, place: Place): StateRule | null {
  return (
    setters(rules, prop).find((r) => {
      if (r.sheet === place.sheet && r.rule.bodyStart === place.at) return false;
      if (r.decls.some((d) => covers(d.prop, prop) && important(d.value))) return true;
      const by = compare(r.spec, place.spec);
      // Between two files the order they load in isn't known.
      return by > 0 || (by === 0 && (r.sheet !== place.sheet || r.rule.bodyStart > place.at));
    }) ?? null
  );
}

/** `body` with `prop: value` set so that it is what the rule says, whatever shorthand or side it had for it. */
export function setInBody(body: string, prop: string, value: string): string {
  const decls = declarationsOf(body);
  const covering = decls.filter((d) => covers(d.prop, prop));
  const last = covering.at(-1);
  const put = (d: (typeof decls)[number]) => (d.value === value ? body : body.slice(0, d.start) + value + body.slice(d.end));
  if (!last) return appendDeclaration(body, prop, value);
  if (important(last.value)) return appendDeclaration(body, prop, `${value} !important`);
  if (last.prop === prop) return put(last);
  // A `background` that is only a colour takes the new colour itself.
  if (prop === "background-color" && last.prop === "background" && valueParts(last.value).length === 1 && !/gradient\(|url\(/i.test(last.value))
    return put(last);
  return appendDeclaration(removeFromBody(body, [prop]), prop, value);
}

/** `body` without the declarations of `props`. */
export function removeFromBody(body: string, props: readonly string[]): string {
  let out = body;
  for (;;) {
    const d = declarationsOf(out).find((x) => props.includes(x.prop));
    if (!d) return out;
    const end = out[d.end] === ";" ? d.end + 1 : d.end;
    const start = out.lastIndexOf(d.prop, d.start);
    const lineStart = out.lastIndexOf("\n", start) + 1;
    const nl = out.indexOf("\n", end);
    out =
      !out.slice(lineStart, start).trim() && !out.slice(end, nl < 0 ? undefined : nl).trim()
        ? out.slice(0, lineStart) + (nl < 0 ? "" : out.slice(nl + 1))
        : out.slice(0, start) + out.slice(end).replace(/^ /, "");
  }
}

/** What the state's own rules say, in cascade order, for the looks marked in the Design tab. */
export function stateDecls(rules: readonly StateRule[], state: MotionState): StyleDecl[] {
  return rules
    .filter((r) => r.pseudos.includes(PSEUDO[state]))
    .sort((a, b) => compare(a.spec, b.spec))
    .flatMap((r) => r.decls.map(({ prop, value }) => ({ prop, value })));
}
