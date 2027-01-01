/**
 * Tailwind class edits (#732), no agent: write the Inspector's changes into the `className`
 * of the selected JSX element as Tailwind utilities.
 *
 *   rewriteTailwindClassName(code, "src/Card.tsx", 12, 5, [{ prop: "padding", value: "24px" }], theme)
 *     → { code: <new file text>, before: "p-4 rounded", after: "p-6 rounded", … }
 *
 * The class list may be:
 * - a string literal: `className="p-4 flex"`, `className={"p-4"}`, ``className={`p-4`}``;
 * - a `cn(…)` / `clsx(…)` / `cx(…)` / `classNames(…)` / `twMerge(…)` / `twJoin(…)` call: every
 *   string-literal argument loses the utilities a change replaces, and the new utilities go
 *   in the last one (later classes win in `twMerge`). Conditional parts (`on && "…"`) are
 *   left as they are;
 * - missing on a plain DOM element (`<div>`): a `className="…"` is added.
 *
 * - anything else that puts classes together (a template with `${…}`, a variable, a `cva`): class-pieces.ts.
 *
 * One use of a component (`definition`) is written where it is used, and its component is made to take the class when it
 * doesn't yet (instance.ts). What is left (a component without a className that isn't being edited as one use) refuses.
 * Only the literal's text changes; its quotes and the rest of the file stay byte for byte.
 */
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import ts = require("typescript");
import { appBreakpoints } from "../app-viewports.js";
import { rewriteClassList, type ClassChange } from "../tailwind/classes.js";
import type { TailwindTheme } from "../tailwind/theme.js";
import { buildFileDiff, type FileDiff } from "./diff.js";
import { attrNamed } from "./class-path.js";
import { givenProps, rewritePieces, type PieceOptions } from "./class-pieces.js";
import { EditedFiles, hasTailwindMerge, instanceClasses, instanceStyle, type Place, styledInline, onlyUse } from "./instance.js";
import { inlineStyleEdit, setInline } from "./inline-style.js";
import { parseSites } from "./sites.js";
import { findJsxElement } from "./text.js";

export type TailwindEditRefusal = "not-found" | "expression" | "no-classname" | "unsupported" | "unchanged" | "invalid" | "not-tailwind";

export class TailwindEditError extends Error {
  readonly reason: TailwindEditRefusal;
  constructor(reason: TailwindEditRefusal, message: string) {
    super(message);
    this.name = "TailwindEditError";
    this.reason = reason;
  }
}

/** Class-merging helpers whose string arguments are class lists. */
const CLASS_FNS = /^(cn|clsx|cx|classnames|classNames|twMerge|twJoin|cva)$/;

export interface ClassNameRewrite {
  code: string;
  tag: string;
  /** The class list before and after (for a `cn()` call, its string arguments joined). */
  before: string;
  after: string;
  added: string[];
  removed: string[];
  offSystem: string[];
}

function scriptKind(file: string): ts.ScriptKind {
  if (/\.tsx$/i.test(file)) return ts.ScriptKind.TSX;
  if (/\.ts$/i.test(file)) return ts.ScriptKind.TS;
  return ts.ScriptKind.JSX;
}

type Lit = ts.StringLiteral | ts.NoSubstitutionTemplateLiteral;
const isLit = (n: ts.Node): n is Lit => ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n);

/** The literal re-written with the same quote; `"` gets JSON escaping, `'` and `` ` `` the minimal one. */
function quoteLike(code: string, lit: Lit, sf: ts.SourceFile, text: string, inJsxAttr: boolean): string {
  const q = code[lit.getStart(sf)]!;
  if (inJsxAttr) return `${q}${text}${q}`; // JSX attribute strings have no escapes; class lists have no quotes
  if (q === "`") return `\`${text.replace(/[`\\]/g, "\\$&").replace(/\$\{/g, "\\${")}\``;
  if (q === "'") return `'${text.replace(/['\\]/g, "\\$&")}'`;
  return JSON.stringify(text);
}

/** Where an element's class list is written: nowhere yet (a DOM tag takes a new `className`), one literal, the literals of a `cn()` call, or a place in one that has none. */
type ClassTarget =
  | { kind: "missing"; tag: string; at: number }
  | { kind: "literal"; tag: string; lit: Lit; inJsxAttr: boolean }
  | { kind: "call"; tag: string; lits: Lit[] }
  | { kind: "add"; tag: string; before: string; after: string; from: number; to: number };

/**
 * `cn(buttonVariants({ variant, size, className }))` has no string to edit: where one goes, after what the component sets
 * itself and before the `className` each use passes, which still wins. Only in a call that settles two classes of one kind.
 */
function placeInCall(sf: ts.SourceFile, code: string, call: ts.CallExpression): { before: string; after: string; from: number; to: number } | null {
  if (!/^(?:cn|twMerge)$/.test(call.expression.getText(sf)) || !call.arguments.length) return null;
  const own = call.arguments.findIndex((a) => ts.isIdentifier(a) && /^(?:className|class)$/.test(a.text));
  if (own >= 0) {
    const at = call.arguments[own]!.getStart(sf);
    return { before: "", after: ", ", from: at, to: at };
  }
  const last = call.arguments.at(-1)!;
  const options = ts.isCallExpression(last) && last.arguments.length === 1 ? last.arguments[0]! : null;
  if (options && ts.isObjectLiteralExpression(options)) {
    const props = options.properties;
    const pass = props.at(-1);
    if (pass && ts.isShorthandPropertyAssignment(pass) && pass.name.text === "className") {
      const from = props.length > 1 ? props.at(-2)!.end : pass.getStart(sf);
      const rest = code.slice(options.properties.end, last.end);
      return { before: `${rest}, `, after: `, className`, from, to: last.end };
    }
  }
  return !ts.isCallExpression(last) || /\bclassName\b/.test(call.getText(sf)) ? null : { before: ", ", after: "", from: last.end, to: last.end };
}

/**
 * The class list of the JSX element starting at `file:line:column` (1-based), as something this
 * edit can rewrite. Throws `not-found`, `no-classname` or `expression`: the refusals that hold
 * whatever the change is.
 */
function classTarget(sf: ts.SourceFile, code: string, file: string, line: number, column: number, takesClass = false, name = "className"): ClassTarget {
  const el = findJsxElement(sf, line, column);
  if (!el)
    throw new TailwindEditError("not-found", `No JSX element starts at ${file}:${line}:${column}; the file may have changed. Reload the app and try again.`);
  const open = ts.isJsxElement(el) ? el.openingElement : el;
  const tag = open.tagName.getText(sf);
  const attr = attrNamed(open, name);
  if (!attr) {
    if (!/^[a-z]/.test(tag) && !takesClass) {
      throw new TailwindEditError(
        "no-classname",
        `<${tag}> has no className here; whether it takes one is up to the component, so the agent will make this change.`,
      );
    }
    return { kind: "missing", tag, at: open.typeArguments ? code.indexOf(">", open.typeArguments.end) + 1 : open.tagName.end };
  }
  const init = attr.initializer;
  const expr = init && ts.isJsxExpression(init) ? init.expression : init;
  if (expr && isLit(expr)) return { kind: "literal", tag, lit: expr, inJsxAttr: ts.isStringLiteral(expr) && expr.parent === attr };
  if (expr && ts.isCallExpression(expr) && CLASS_FNS.test(expr.expression.getText(sf))) {
    const lits = expr.arguments.filter(isLit);
    if (!lits.length) {
      const add = placeInCall(sf, code, expr);
      if (add) return { kind: "add", tag, ...add };
      throw new TailwindEditError(
        "expression",
        `The className of <${tag}> is built by \`${expr.expression.getText(sf)}(…)\` without a plain string to edit, so the agent will make this change.`,
      );
    }
    return { kind: "call", tag, lits };
  }
  const shown = expr ? expr.getText(sf) : "";
  throw new TailwindEditError(
    "expression",
    `The className of <${tag}> isn't a plain string (\`${shown.length > 60 ? shown.slice(0, 57) + "…" : shown}\`), so the agent will make this change.`,
  );
}

/**
 * Whether a Tailwind class edit could be written for the element at `file:line:column` (#1493).
 * Returns when it could; throws the `TailwindEditError` every edit of this element would
 * (`not-found`, `no-classname`, `expression`). One change can still be refused (`unsupported`).
 */
export function checkTailwindTarget(code: string, file: string, line: number, column: number): void {
  classTarget(ts.createSourceFile(file, code, ts.ScriptTarget.Latest, true, scriptKind(file)), code, file, line, column);
}

/**
 * Rewrite the class list of the JSX element starting at `file:line:column` (1-based). With `pieces`, classes the code puts
 * together are followed to where they are written (class-pieces.ts). Throws {@link TailwindEditError}.
 */
export function rewriteTailwindClassName(
  code: string,
  file: string,
  line: number,
  column: number,
  changes: readonly ClassChange[],
  theme: TailwindTheme,
  takesClass = false,
  width?: number,
  inside?: string,
  pieces?: PieceOptions,
): ClassNameRewrite {
  const plain = (c: string, some: readonly ClassChange[]) => rewritePlain(c, file, line, column, some, theme, takesClass, width, inside, pieces?.attr);
  if (!pieces) return plain(code, changes);
  const sf = ts.createSourceFile(file, code, ts.ScriptTarget.Latest, true, scriptKind(file));
  try {
    const { kind } = classTarget(sf, code, file, line, column, takesClass, pieces.attr);
    if (kind === "literal" || kind === "missing") return plain(code, changes);
  } catch (e) {
    if (!(e instanceof TailwindEditError) || e.reason !== "expression") throw e;
  }
  // One at a time: each may be written in another place.
  let out: ClassNameRewrite | null = null;
  for (const change of changes) {
    const now: string = out?.code ?? code;
    let near: ClassNameRewrite | null = null;
    let refused: unknown;
    try {
      near = plain(now, [change]);
    } catch (e) {
      if (!(e instanceof TailwindEditError)) throw e;
      if (e.reason === "unchanged") continue;
      refused = e;
    }
    const far: ReturnType<typeof rewritePieces> = near?.removed.length
      ? null
      : rewritePieces(now, file, line, column, [change], theme, { ...pieces, ...(width ? { width } : {}), ...(inside ? { inside } : {}) });
    if (far && "error" in far) throw new TailwindEditError("unsupported", far.error);
    if (far && !far.added.length && !far.removed.length) continue;
    const r: ClassNameRewrite | null = far?.removed.length || !near ? far : near;
    if (!r) throw refused;
    out = out
      ? { ...r, before: out.before, added: [...out.added, ...r.added], removed: [...out.removed, ...r.removed], offSystem: [...out.offSystem, ...r.offSystem] }
      : r;
  }
  if (!out) throw new TailwindEditError("unchanged", "The element already has those classes.");
  return out;
}

function rewritePlain(
  code: string,
  file: string,
  line: number,
  column: number,
  changes: readonly ClassChange[],
  theme: TailwindTheme,
  takesClass = false,
  width?: number,
  inside?: string,
  name = "className",
): ClassNameRewrite {
  if (!changes.length) throw new TailwindEditError("invalid", "No changes to write.");
  const sf = ts.createSourceFile(file, code, ts.ScriptTarget.Latest, true, scriptKind(file));
  const target = classTarget(sf, code, file, line, column, takesClass, name);
  const { tag } = target;

  const run = (classes: string) => {
    const r = rewriteClassList(classes, changes, theme, width, inside);
    if (!r.ok) throw new TailwindEditError("unsupported", r.error);
    return r;
  };

  if (target.kind === "missing") {
    const r = run("");
    if (!r.added.length) throw new TailwindEditError("unchanged", "Nothing to change.");
    return {
      code: code.slice(0, target.at) + ` ${name}="${r.classes}"` + code.slice(target.at),
      tag,
      before: "",
      after: r.classes,
      added: r.added,
      removed: r.removed,
      offSystem: r.offSystem,
    };
  }
  if (target.kind === "literal") {
    const expr = target.lit;
    const r = run(expr.text);
    if (r.classes === expr.text) throw new TailwindEditError("unchanged", "The element already has those classes.");
    const next = quoteLike(code, expr, sf, r.classes, target.inJsxAttr);
    return {
      code: code.slice(0, expr.getStart(sf)) + next + code.slice(expr.end),
      tag,
      before: expr.text,
      after: r.classes,
      added: r.added,
      removed: r.removed,
      offSystem: r.offSystem,
    };
  }
  if (target.kind === "add") {
    const r = run("");
    if (!r.added.length) throw new TailwindEditError("unchanged", "Nothing to change.");
    const q = code.includes("className='") ? "'" : '"';
    return {
      code: `${code.slice(0, target.from)}${target.before}${q}${r.classes}${q}${target.after}${code.slice(target.to)}`,
      tag,
      before: "",
      after: r.classes,
      added: r.added,
      removed: r.removed,
      offSystem: r.offSystem,
    };
  }
  const { lits } = target;
  const before = lits.map((l) => l.text).join(" ");
  const r = run(before);
  // Remove replaced utilities from every literal; add the new ones to the last literal.
  const gone = new Set(r.removed);
  const edits = lits.map((l, i) => {
    const kept = l.text.split(/\s+/).filter((c) => c && !gone.has(c));
    if (i === lits.length - 1) kept.push(...r.added.filter((a) => !kept.includes(a)));
    return { lit: l, text: kept.join(" ") };
  });
  let out = code;
  for (const { lit, text } of [...edits].reverse()) {
    if (text === lit.text) continue;
    out = out.slice(0, lit.getStart(sf)) + quoteLike(code, lit, sf, text, false) + out.slice(lit.end);
  }
  if (out === code) throw new TailwindEditError("unchanged", "The element already has those classes.");
  return {
    code: out,
    tag,
    before,
    after: edits
      .map((e) => e.text)
      .filter(Boolean)
      .join(" "),
    added: r.added,
    removed: r.removed,
    offSystem: r.offSystem,
  };
}

export interface TailwindEditItem {
  /** The element to edit, `file:line:col` (its JSX start). */
  src: string;
  /** `src` is a call site (`<Button>`): the element inside the component that the change is for, in this use alone. */
  definition?: string;
  /** With `definition`: where the component is used, then where the one that uses it is, outwards. `src` alone when left out. */
  sites?: string[];
  /** The use that was picked, for a change to the component itself: its props say which variant it shows. */
  use?: string;
  /** How wide the page is shown: a change goes to the size's class in effect there (`md:px-6`). */
  width?: number;
  changes: ClassChange[];
}

export interface TailwindEditResult {
  files: string[];
  diffs: FileDiff[];
  items: Array<{ src: string; file: string; tag: string; before: string; after: string; added: string[]; removed: string[]; offSystem: string[] }>;
}

/**
 * Write every item's changes, all or nothing: any refusal throws before a file is written.
 * Several items in one file are applied bottom-up so earlier locations stay valid.
 */
export async function editTailwindClasses(root: string, items: readonly TailwindEditItem[], theme: TailwindTheme): Promise<TailwindEditResult> {
  if (!items.length) throw new TailwindEditError("invalid", "No elements to edit.");
  if (items.some((i) => i.width)) {
    const own = appBreakpoints(root).filter((b) => b.name && /^tailwind-/.test(b.source));
    if (own.length) theme = { ...theme, screens: Object.fromEntries(own.map((b) => [b.name!, b.width])) };
  }
  const files = new EditedFiles(root);
  const at = async (src: string): Promise<Place> => {
    try {
      return await files.at(src);
    } catch (e) {
      throw new TailwindEditError("invalid", (e as Error).message);
    }
  };
  const twMerge = hasTailwindMerge(root);
  const out: TailwindEditResult["items"] = [];
  for (const asked of items) {
    const alone = asked.definition && onlyUse(root, asked.definition, asked.sites);
    const item: TailwindEditItem = alone
      ? { src: asked.definition!, use: alone, changes: asked.changes, ...(asked.width ? { width: asked.width } : {}) }
      : asked;
    const { definition } = item;
    const sites = item.sites?.length ? item.sites : [item.src];
    const picked = await at(definition ?? item.src);
    const now = (p: Place) => p.file.now(p.line, p.column);
    // An inline style beats any class: what it sets is changed there. A hover's class can't win over it either way.
    const plain = item.changes.filter((c) => !c.state);
    const props = plain.map((c) => c.prop);
    const own = definition
      ? await styledInline(files, definition, sites, props)
      : setInline(picked.file.code, picked.file.source.file, now(picked).line, now(picked).column, props);
    const inline = plain.filter((c) => own.includes(c.prop));
    const classes = item.changes.filter((c) => !inline.includes(c));
    const done: TailwindEditResult["items"][number] = {
      src: item.src,
      file: picked.file.source.file,
      tag: "",
      before: "",
      after: "",
      added: [],
      removed: [],
      offSystem: [],
    };
    if (inline.length && definition) {
      const r = await instanceStyle(files, definition, sites, inline);
      if (!r) throw new TailwindEditError("expression", "This component sets its style in code, so the agent will make this change.");
      Object.assign(done, { tag: r.tag, file: r.file, added: inline.map((c) => `${c.prop}: ${c.value}`) });
    } else if (inline.length) {
      const { file } = picked;
      const r = inlineStyleEdit(file.code, file.source.file, now(picked).line, now(picked).column, inline)!;
      if ("reason" in r && (r.reason !== "unchanged" || !classes.length))
        throw new TailwindEditError(r.reason === "unchanged" ? "unchanged" : "expression", r.message);
      done.tag = r.tag;
      if ("code" in r) {
        file.replace(r.code);
        done.added = inline.map((c) => `${c.prop}: ${c.value}`);
      }
    }
    if (classes.length) {
      const way = definition ? await instanceClasses(files, definition, sites, classes, theme) : null;
      if (definition && !way) throw new TailwindEditError("no-classname", "This component can't take a class for one use, so the agent will make this change.");
      const place = way?.site ?? picked;
      const { file } = place;
      const { line, column } = now(place);
      const use = item.use ? await at(item.use) : null;
      const pieces: PieceOptions = {
        twMerge,
        ...(way ? { attr: way.attr } : {}),
        ...(use ? { variants: givenProps(use.file.parse(), now(use).line, now(use).column) } : {}),
      };
      const inside = definition ? picked.file.before : undefined;
      const r = rewriteTailwindClassName(
        file.code,
        file.source.file,
        line,
        column,
        way?.changes ?? classes,
        theme,
        !!way,
        way ? undefined : item.width,
        inside,
        pieces,
      );
      file.replace(r.code);
      Object.assign(done, {
        tag: r.tag,
        file: file.source.file,
        before: r.before,
        after: r.after,
        added: [...done.added, ...r.added],
        removed: r.removed,
        offSystem: r.offSystem,
      });
    }
    out.push(done);
  }
  const writes = files.changed().map((f) => ({ file: f.source.file, before: f.before, after: f.code }));
  const diffs: FileDiff[] = [];
  files.save();
  const dir = await mkdtemp(join(tmpdir(), "inspa-tw-diff-"));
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
  return { files: writes.map((w) => w.file), diffs, items: out };
}

/** The History / step line: `<div> p-4 → p-6, bg-blue-600 (Tailwind)`. */
export function tailwindEditSummary(result: TailwindEditResult): string {
  const parts = result.items.map((i) => {
    const what = [...(i.removed.length ? [`${i.removed.join(" ")} →`] : []), i.added.join(" ") || "(removed)"].join(" ");
    const off = i.offSystem.length ? ` (off-system: ${i.offSystem.join(" ")})` : "";
    return `<${i.tag}> ${what}${off}`;
  });
  return `${parts.join("; ")} (Tailwind classes)`;
}

/** Parse the API body's `items` (untrusted JSON). Throws `invalid`. */
export function parseTailwindItems(v: unknown): TailwindEditItem[] {
  if (!Array.isArray(v) || !v.length || v.length > 50) throw new TailwindEditError("invalid", "`items` must be a non-empty array.");
  return v.map((raw) => {
    const o = (raw ?? {}) as Record<string, unknown>;
    if (typeof o.src !== "string" || !o.src) throw new TailwindEditError("invalid", "Each item needs a `src`.");
    if (!Array.isArray(o.changes) || !o.changes.length) throw new TailwindEditError("invalid", "Each item needs `changes`.");
    const changes = o.changes.map((c) => {
      const x = (c ?? {}) as Record<string, unknown>;
      if (typeof x.prop !== "string" || typeof x.value !== "string") throw new TailwindEditError("invalid", "Each change needs `prop` and `value` strings.");
      return {
        prop: x.prop,
        value: x.value,
        ...(typeof x.token === "string" ? { token: x.token } : {}),
        ...(typeof x.from === "string" ? { from: x.from } : {}),
        ...(typeof x.state === "string" ? { state: x.state } : {}),
      };
    });
    if (o.definition !== undefined && typeof o.definition !== "string") throw new TailwindEditError("invalid", "`definition` must be a source location.");
    if (o.use !== undefined && typeof o.use !== "string") throw new TailwindEditError("invalid", "`use` must be a source location.");
    const sites = parseSites(o.sites);
    if (sites === null) throw new TailwindEditError("invalid", "`sites` must be source locations.");
    const width = typeof o.width === "number" && o.width > 0 ? { width: o.width } : {};
    return {
      src: o.src,
      ...(o.definition ? { definition: o.definition } : {}),
      ...(sites?.length ? { sites } : {}),
      ...(o.use ? { use: o.use } : {}),
      ...width,
      changes,
    };
  });
}
