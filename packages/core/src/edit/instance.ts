/**
 * One use of a component, edited by hand: the property that changes is the use's own from then on, and everything else
 * stays the component's. It is written where the component is used, which wins over the component:
 *
 *   <StatCard title="Orders" />   →   <StatCard title="Orders" titleClassName="text-lg" />
 *
 * A component that takes no class or style for the element is made to take one (class-path.ts). Where a use is itself
 * inside a component that several places use, the way goes on through that one, so one place on one page changes.
 */
import { existsSync } from "node:fs";
import path from "node:path";
import ts = require("typescript");
import { assertInDesignerScope } from "../designer-scope.js";
import type { FileDiff } from "./diff.js";
import { partAt } from "../guardrails/shared-parts.js";
import { commitSource, readResolved, resolveSource, writeInPlace } from "../source-resolve.js";
import { planChange, splitVariants, type ClassChange } from "../tailwind/classes.js";
import type { TailwindTheme } from "../tailwind/theme.js";
import { tokenSourceFiles } from "../token-refs.js";
import { attrNamed, componentAround, EditedFile, openAt, openFor, passedOn, valueOf, type PassKind } from "./class-path.js";
import { classWords } from "./class-pieces.js";
import { inlineStyleEdit, setInline } from "./inline-style.js";
import { declarationsOf, diffsOf, plainSheets, subjectOf, topLevelRules } from "./style-rule.js";
import { namesFor } from "./style-values.js";

/** tailwind-merge is installed, which `cn()` is made with: of two classes for one property the later is kept. */
export function hasTailwindMerge(root: string): boolean {
  for (let dir = path.resolve(root); ; dir = path.dirname(dir)) {
    if (existsSync(path.join(dir, "node_modules", "tailwind-merge", "package.json"))) return true;
    if (dir === path.dirname(dir)) return false;
  }
}

/** The files of one change, each read once. */
export class EditedFiles {
  private readonly files = new Map<string, EditedFile>();
  constructor(readonly root: string) {}

  /** The file `src` is in, and where that place is now. */
  async at(src: string): Promise<Place> {
    const loc = resolveSource(this.root, src);
    let file = this.files.get(loc.file);
    if (!file) this.files.set(loc.file, (file = new EditedFile(loc, await readResolved(loc))));
    return { file, line: loc.line, column: loc.column ?? 1 };
  }

  changed(): EditedFile[] {
    return [...this.files.values()].filter((f) => f.code !== f.before);
  }

  save(): void {
    for (const f of this.changed()) commitSource(f.source, f.code, (line, column) => f.now(line, column));
  }
}

export interface Place {
  file: EditedFile;
  /** As the page names it, in the text that was read. */
  line: number;
  column: number;
}

/** Whether the code at `place` shows in more than one place of the app, so a change there is a change to all of them. */
export const shared = (root: string, p: Place) => (partAt(root, p.file.source.file, p.line)?.places ?? 1) > 1;

/**
 * The use an edit is for, when that is all there is of the component: nothing else shows it, so the change is made to the
 * element itself, as when it is picked alone. Null when other places show it too.
 */
export function onlyUse(root: string, src: string, sites: readonly string[] | undefined): string | null {
  if (!sites?.length) return null;
  const alone = [src, ...sites].every((at) => {
    const { file, line } = resolveSource(root, at);
    return (partAt(root, file, line)?.places ?? 1) <= 1;
  });
  return alone ? sites[0]! : null;
}

/** Some use in the project gives `component` the prop already. */
function givenIn(root: string): (component: string, prop: string) => boolean {
  return (component, prop) => {
    const use = new RegExp(`<${component}\\b(?:[^>"'{]|"[^"]*"|'[^']*'|\\{(?:[^{}]|\\{[^{}]*\\})*\\})*?\\s${prop}=`);
    return [...tokenSourceFiles(root)].some((f) => /\.[cm]?[jt]sx?$/.test(f.rel) && f.text.includes(prop) && use.test(f.text));
  };
}

export interface InstancePath {
  /** The use the change belongs to. */
  site: Place;
  /** Its prop that reaches the element. */
  attr: string;
  merges: boolean;
}

/**
 * The way from one use of a component to the element at `src` inside it. `sites`: where the component is used, then where
 * the component that uses it is, and so on outwards. With `open`, what is missing on the way is added to the code.
 */
async function wayTo(files: EditedFiles, src: string, sites: readonly string[], kind: PassKind, twMerge: boolean, open: boolean): Promise<InstancePath | null> {
  let here = await files.at(src);
  let attr: string | undefined;
  let merges = true;
  const given = givenIn(files.root);
  for (const [i, one] of sites.entries()) {
    const now = here.file.now(here.line, here.column);
    const on = open ? openFor(here.file, now.line, now.column, kind, twMerge, given, attr) : passedOn(here.file, now.line, now.column, kind, twMerge, attr);
    if (!on) return null;
    const site = await files.at(one);
    merges &&= on.merges;
    attr = on.prop;
    if (i === sites.length - 1 || !shared(files.root, site)) return { site, attr, merges };
    here = site;
  }
  return null;
}

/** Which of `props` an inline style sets already for this use: the element's own, or the one the use gives it. */
export async function styledInline(files: EditedFiles, src: string, sites: readonly string[], props: readonly string[]): Promise<string[]> {
  const read = (p: Place, attr?: string) => {
    const now = p.file.now(p.line, p.column);
    return setInline(p.file.code, p.file.source.file, now.line, now.column, props, attr);
  };
  const way = await wayTo(files, src, sites, "style", false, false);
  return [...new Set([...read(await files.at(src)), ...(way ? read(way.site, way.attr) : [])])];
}

export interface InstanceClasses extends InstancePath {
  /** The changes as the use has to say them, to show over what the component says. */
  changes: ClassChange[];
}

/** Where a Tailwind change to one use goes, or that its inline style takes it; null when the component can't take one. */
export async function instanceClasses(
  files: EditedFiles,
  src: string,
  sites: readonly string[],
  changes: readonly ClassChange[],
  theme: TailwindTheme,
): Promise<InstanceClasses | null> {
  const twMerge = hasTailwindMerge(files.root);
  const def = await files.at(src);
  const now = def.file.now(def.line, def.column);
  const sf = def.file.parse();
  const open = openAt(sf, now.line, now.column);
  const attr = open && attrNamed(open, "className");
  const { words, unseen } = classWords(sf, attr ? valueOf(attr) : undefined, { twMerge });
  const way = await wayTo(files, src, sites, "class", twMerge, true);
  if (!way) return null;
  const said = changes.flatMap((c): ClassChange[] => {
    const plan = planChange(c, theme);
    if (!plan) return [c];
    const own = words.map(splitVariants).filter((w) => plan.replaces(w.base));
    const state = c.state ? `${c.state}:` : "";
    const mark = (conflict: boolean) => (!way.merges && (conflict || unseen) ? { important: true } : {});
    const sizes = c.state
      ? []
      : [...new Set(own.map((w) => w.variants))].filter((v) => /^(?:(?:min|max)-\[?[\w.]+\]?|[a-z0-9]+):$/.test(v) && isSize(v.slice(0, -1), theme));
    return [{ ...c, ...mark(own.some((w) => w.variants === state)) }, ...sizes.map((v) => ({ ...c, state: v.slice(0, -1), ...mark(true) }))];
  });
  return { ...way, changes: said };
}

const isSize = (v: string, theme: TailwindTheme) => /^(?:sm|md|lg|xl|2xl|min-.+)$/.test(v) || (!!theme.screens && v in theme.screens);

export interface InstanceStyle {
  tag: string;
  file: string;
  before: Array<string | null>;
}

/** The changes as the use's own inline style; null when the component can't take one, or the use works its style out. */
export async function instanceStyle(
  files: EditedFiles,
  src: string,
  sites: readonly string[],
  changes: ReadonlyArray<{ prop: string; value: string }>,
): Promise<InstanceStyle | null> {
  const way = await wayTo(files, src, sites, "style", false, true);
  if (!way) return null;
  const { file, line, column } = way.site;
  const now = file.now(line, column);
  const done = inlineStyleEdit(file.code, file.source.file, now.line, now.column, changes, true, way.attr);
  if (!done || !("code" in done)) return null;
  file.replace(done.code);
  return { tag: done.tag, file: file.source.file, before: done.before };
}

/** What the Design panel changes, each with a value any project can say, to know its classes by. */
const PROPS: Readonly<Record<string, string>> = {
  "font-size": "13px",
  "font-weight": "700",
  "font-family": "var(--x)",
  "font-style": "italic",
  "line-height": "1.3",
  "letter-spacing": "1px",
  "text-align": "left",
  "text-transform": "uppercase",
  "text-decoration": "underline",
  color: "#123456", // allow-raw-hex: a sample value, never written
  "background-color": "#123456", // allow-raw-hex: a sample value, never written
  "background-image": "none",
  "border-color": "#123456", // allow-raw-hex: a sample value, never written
  "border-width": "3px",
  "border-style": "solid",
  "border-radius": "3px",
  "border-top-left-radius": "3px",
  "border-top-right-radius": "3px",
  "border-bottom-right-radius": "3px",
  "border-bottom-left-radius": "3px",
  "box-shadow": "none",
  opacity: "0.5",
  padding: "3px",
  "padding-inline": "3px",
  "padding-block": "3px",
  "padding-top": "3px",
  "padding-right": "3px",
  "padding-bottom": "3px",
  "padding-left": "3px",
  margin: "3px",
  "margin-top": "3px",
  "margin-right": "3px",
  "margin-bottom": "3px",
  "margin-left": "3px",
  gap: "3px",
  width: "3px",
  height: "3px",
  "min-width": "3px",
  "max-width": "3px",
  "min-height": "3px",
  "max-height": "3px",
  display: "flex",
  "flex-direction": "row",
  "flex-wrap": "wrap",
  "justify-content": "center",
  "align-items": "center",
  "grid-template-columns": "repeat(2, minmax(0, 1fr))",
  overflow: "hidden",
  position: "relative",
  top: "3px",
  right: "3px",
  bottom: "3px",
  left: "3px",
  "z-index": "3",
  rotate: "3deg",
  filter: "blur(3px)",
  "backdrop-filter": "blur(3px)",
  "object-fit": "cover",
  "object-position": "50% 50%",
  "aspect-ratio": "1 / 1",
};

/** The properties a Tailwind class sets, by the names the panel has for them. */
function setBy(cls: string, theme: TailwindTheme): string[] {
  const { base } = splitVariants(cls);
  return Object.entries(PROPS).flatMap(([prop, value]) => (planChange({ prop, value }, theme)?.replaces(base) ? [prop] : []));
}

export interface InstanceInfo {
  /** The component the picked element is written in. */
  component: string;
  /** How many places in the code use it, and the pages that show it. */
  places: number;
  pages: string[];
  /** The use is written once and drawn for every item of a list: a change to it changes each of them. */
  list: boolean;
  /** The properties this use sets for itself. */
  overrides: string[];
}

interface Own {
  prop: string;
  /** Takes it out of the code again. */
  drop:
    | { file: EditedFile; attr: ts.JsxAttribute; kind: "word" | "style"; name: string }
    | { sheet: { rel: string; abs: string }; selector: string; decl: string };
}

/** Everything one use of a component says for itself about the element at `src`. */
async function ownOf(files: EditedFiles, src: string, sites: readonly string[], theme: TailwindTheme | null): Promise<{ own: Own[]; site: Place | null }> {
  const own: Own[] = [];
  let at: Place | null = null;
  for (const kind of ["class", "style"] as const) {
    const way = await wayTo(files, src, sites, kind, false, false);
    if (!way) continue;
    at = way.site;
    const { file, line, column } = way.site;
    const now = file.now(line, column);
    const sf = file.parse();
    const open = openAt(sf, now.line, now.column);
    const attr = open && attrNamed(open, way.attr);
    const value = attr ? valueOf(attr) : undefined;
    if (!attr || !value) continue;
    if (kind === "style") {
      if (!ts.isObjectLiteralExpression(value)) continue;
      for (const p of value.properties) {
        if (!p.name || !(ts.isIdentifier(p.name) || ts.isStringLiteral(p.name))) continue;
        own.push({ prop: p.name.text.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`), drop: { file, attr, kind, name: p.name.text } });
      }
      continue;
    }
    const { words } = classWords(sf, value, { twMerge: false });
    if (theme) for (const w of words) for (const prop of setBy(w, theme)) own.push({ prop, drop: { file, attr, kind: "word", name: w } });
    for (const sheet of words.length ? plainSheets(files.root) : []) {
      for (const rule of topLevelRules(sheet.text)) {
        const cls = rule.selector.includes(",") ? undefined : subjectOf(rule.selector).split(".").at(-1);
        if (!cls || !words.includes(cls)) continue;
        for (const d of declarationsOf(sheet.text.slice(rule.bodyStart, rule.close)))
          own.push({ prop: d.prop, drop: { sheet, selector: rule.selector, decl: d.prop } });
      }
    }
  }
  return { own, site: at };
}

/** Whether a call site is drawn once for each item of a list. */
function inList(p: Place): boolean {
  const open = openAt(p.file.parse(), p.line, p.column);
  const around = open && componentAround(open);
  for (let n: ts.Node | undefined = open?.parent; n && n !== around?.fn; n = n.parent) {
    if (ts.isCallExpression(n) && /\.(?:map|flatMap|from)$/.test(n.expression.getText())) return true;
  }
  return false;
}

/** What the Design panel says about the picked element's component and this use of it; null when it is in none. */
export async function instanceInfo(root: string, src: string, sites: readonly string[], theme: TailwindTheme | null): Promise<InstanceInfo | null> {
  const files = new EditedFiles(root);
  const def = await files.at(src);
  const part = partAt(root, def.file.source.file, def.line);
  if (!part) return null;
  let site: Place | null = null;
  for (const one of sites) {
    site = await files.at(one);
    if (!shared(root, site)) break;
  }
  const { own } = sites.length ? await ownOf(files, src, sites, theme) : { own: [] };
  return {
    component: part.name,
    places: part.places,
    pages: part.pages,
    list: !!site && inList(site),
    overrides: [...new Set(own.map((o) => o.prop))].sort(),
  };
}

/** `padding` covers each of its sides, and `border` its parts. */
const covers = (whole: string, prop: string) =>
  whole === prop ||
  namesFor(prop).includes(whole) ||
  namesFor(whole).includes(prop) ||
  prop.startsWith(`${whole}-`) ||
  whole.startsWith(`${prop}-`) ||
  (/^border-.*radius$/.test(whole) && /^border-.*radius$/.test(prop));

export interface InstanceReset {
  files: Array<{ file: string; abs: string; before: string; after: string }>;
  diffs: FileDiff[];
  /** What it had for itself, now the component's again. */
  props: string[];
}

/** Gives `props` of one use back to its component (every one of them when empty). Null when it has none. */
export async function resetInstance(
  root: string,
  src: string,
  sites: readonly string[],
  props: readonly string[],
  theme: TailwindTheme | null,
): Promise<InstanceReset | null> {
  const files = new EditedFiles(root);
  const { own } = await ownOf(files, src, sites, theme);
  const gone = own.filter((o) => !props.length || props.some((p) => covers(o.prop, p)));
  if (!gone.length) return null;
  const sheets = new Map<string, { abs: string; before: string; after: string }>();
  const attrs = new Map<ts.JsxAttribute, { file: EditedFile; words: Set<string>; keys: Set<string> }>();
  for (const { drop } of gone) {
    if ("sheet" in drop) {
      const before = sheets.get(drop.sheet.rel)?.before ?? plainSheets(root).find((s) => s.rel === drop.sheet.rel)!.text;
      const after = without(sheets.get(drop.sheet.rel)?.after ?? before, drop.selector, drop.decl);
      sheets.set(drop.sheet.rel, { abs: drop.sheet.abs, before, after });
    } else {
      const a = attrs.get(drop.attr) ?? { file: drop.file, words: new Set<string>(), keys: new Set<string>() };
      attrs.set(drop.attr, a);
      (drop.kind === "word" ? a.words : a.keys).add(drop.name);
    }
  }
  // From the end, so the places before stay where they are.
  for (const [attr, { file, words, keys }] of [...attrs].sort((a, b) => b[0].pos - a[0].pos)) file.splice(dropped(attr, words, keys));
  const out = [
    ...files.changed().map((f) => ({ file: f.source.file, abs: f.source.abs, before: f.before, after: f.code })),
    ...[...sheets].filter(([, s]) => s.after !== s.before).map(([file, s]) => ({ file, ...s })),
  ];
  if (!out.length) return null;
  assertInDesignerScope(
    root,
    out.map((w) => w.abs),
  );
  await writeInPlace(out);
  return { files: out, diffs: await diffsOf(out), props: [...new Set(gone.map((o) => o.prop))] };
}

/** The attribute without some of its words or style properties; gone itself when nothing is left of it. */
function dropped(attr: ts.JsxAttribute, words: ReadonlySet<string>, keys: ReadonlySet<string>): Array<{ start: number; end: number; text: string }> {
  const value = valueOf(attr)!;
  const whole = [{ start: attr.getFullStart(), end: attr.end, text: "" }];
  if (ts.isObjectLiteralExpression(value)) {
    const left = value.properties.filter((p) => !(p.name && keys.has((p.name as ts.Identifier).text)));
    if (!left.length) return whole;
    return [{ start: value.getStart(), end: value.end, text: `{ ${left.map((p) => p.getText()).join(", ")} }` }];
  }
  const out: Array<{ start: number; end: number; text: string }> = [];
  let kept = false;
  const visit = (n: ts.Node): void => {
    if (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n) || ts.isTemplateHead(n) || ts.isTemplateMiddleOrTemplateTail(n)) {
      const start = n.getStart() + 1;
      const end = n.end - (ts.isTemplateHead(n) || ts.isTemplateMiddle(n) ? 2 : 1);
      const text = n.getSourceFile().text.slice(start, end);
      const next = text.replace(/\S+\s*/g, (w) => (words.has(w.trim()) ? "" : w)).replace(/\s+$/, (s) => (/\s$/.test(text) ? s : ""));
      if (next.trim()) kept = true;
      if (next !== text) out.push({ start, end, text: next });
    } else {
      if (!ts.isTemplateSpan(n) && !ts.isCallExpression(n) && !ts.isTemplateExpression(n)) kept = true;
      ts.forEachChild(n, visit);
    }
  };
  visit(value);
  return kept ? out : whole;
}

/** The stylesheet without one declaration, and without the rule when that was all it said. */
function without(css: string, selector: string, prop: string): string {
  const rule = topLevelRules(css).find((r) => r.selector === selector);
  if (!rule) return css;
  const body = css.slice(rule.bodyStart, rule.close);
  const decls = declarationsOf(body);
  const d = decls.find((x) => x.prop === prop);
  if (!d) return css;
  if (decls.length === 1 && !/\/\*/.test(body)) {
    // Only what one use says for itself is ever dropped, so nothing else reads this rule.
    const start = css.lastIndexOf(selector, rule.bodyStart);
    return `${css.slice(0, start).replace(/\s*$/, "\n")}${css
      .slice(rule.close + 1)
      .replace(/^\s*(?=\S)/, "\n")
      .replace(/^\s*$/, "")}`;
  }
  const from = body.lastIndexOf(prop, d.start);
  const end = body[d.end] === ";" ? d.end + 1 : d.end;
  const line = /[^\S\n]*$/.exec(body.slice(0, from))![0].length;
  const cut = body.slice(0, from - line).replace(/\n$/, "") + body.slice(end);
  return css.slice(0, rule.bodyStart) + cut + css.slice(rule.close);
}
