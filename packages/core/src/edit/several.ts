/**
 * One change by hand to several elements: each is written by its own writer (its CSS rule, its Tailwind classes, a prop
 * where it is used), one after another, and the whole is one change to undo.
 *
 * An edit moves what stands after it in its file, so each file is worked from the bottom up, and every place still to be
 * written is followed through the edits before it. One element that can't be written is left out and said so; the others
 * are written. If anything else goes wrong, every file is put back.
 */
import { readFileSync, rmSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileJournal, writeFileAtomicSync } from "../atomic-write.js";
import { editRequests, makeSelectionToken, resolveSource, splitSelectionToken, type ResolvedSource } from "../source-resolve.js";
import type { TailwindTheme } from "../tailwind/theme.js";
import { buildFileDiff, type FileDiff } from "./diff.js";
import { editStyleRule } from "./own-class.js";
import { editJsxProp, PropEditError, type PropValue } from "./props.js";
import { StyleRuleError, styleRuleEditSummary, type StyleRuleEditRequest } from "./style-rule.js";
import { editTailwindClasses, TailwindEditError, tailwindEditSummary, type TailwindEditItem } from "./tailwind.js";

export type SeveralEdit =
  | ({ kind: "style" } & StyleRuleEditRequest)
  | ({ kind: "tailwind" } & TailwindEditItem)
  | { kind: "prop"; src: string; name: string; value: PropValue; expect?: string | null };

export interface SeveralResult {
  files: string[];
  diffs: FileDiff[];
  /** What each edit that was written came to, in the order they were given. */
  summaries: string[];
  /** The edits left out, by their place in what was asked. */
  refused: Array<{ index: number; reason: string; error: string }>;
}

/** How long a dev server's watcher joins the changes of one file: a write in that time can go unseen. */
const WATCH_MS = 120;

type Tokens = Parameters<typeof editStyleRule>[2];

/** A place in a file, as it is after the edits so far; null once it can't be told. */
interface Place {
  at: ResolvedSource;
  offset: number | null;
}

const lineStart = (text: string, line: number): number => {
  let at = text.charCodeAt(0) === 0xfeff ? 1 : 0;
  for (let n = 1; n < line; n++) at = text.indexOf("\n", at) + 1;
  return at;
};

/** The most work comparing two texts may be; past it, a place inside what changed can't be told. */
const MAX_COMPARE = 4_000_000;
const wordsOf = (text: string): string[] => text.match(/[\w$]+|\s+|[^\w\s$]/g) ?? [];

/**
 * Where `offset` of `before` is in `after`. Outside what changed that is plain. Inside it, an edit can have changed code on
 * both sides (a component's props, then an element's class): the element there is found by its `<` and its name, null when
 * they aren't there any more.
 */
export function carryOffset(before: string, after: string, offset: number): number | null {
  const most = Math.min(before.length, after.length);
  let head = 0;
  while (head < most && before[head] === after[head]) head++;
  if (offset < head) return offset;
  let tail = 0;
  while (tail < most - head && before[before.length - 1 - tail] === after[after.length - 1 - tail]) tail++;
  if (offset >= before.length - tail) return offset + after.length - before.length;
  const start = before.lastIndexOf("\n", head) + 1;
  const a = wordsOf(before.slice(start, before.length - tail));
  const b = wordsOf(after.slice(start, after.length - tail));
  if (a.length * b.length > MAX_COMPARE) return null;
  let i = 0;
  for (let at = start; at < offset && i < a.length; i++) at += a[i]!.length;
  if (a.slice(0, i).join("").length !== offset - start) return null;
  // The longest run of words both have, in order.
  const w = b.length + 1;
  const len = new Uint32Array((a.length + 1) * w);
  for (let x = a.length - 1; x >= 0; x--)
    for (let y = b.length - 1; y >= 0; y--)
      len[x * w + y] = a[x] === b[y] ? len[(x + 1) * w + y + 1]! + 1 : Math.max(len[(x + 1) * w + y]!, len[x * w + y + 1]!);
  let x = 0;
  let y = 0;
  while (x < i && y < b.length) {
    if (a[x] === b[y]) {
      x++;
      y++;
    } else if (len[(x + 1) * w + y]! >= len[x * w + y + 1]!) x++;
    else y++;
  }
  while (y < b.length && !(a[i] === b[y] && a[i + 1] === b[y + 1])) y++;
  if (y >= b.length || a[i + 1] === undefined) return null;
  return start + b.slice(0, y).join("").length;
}

function locationOf(text: string, offset: number): { line: number; column: number } {
  const start = text.lastIndexOf("\n", offset - 1) + 1;
  const bom = start === 0 && text.charCodeAt(0) === 0xfeff ? 1 : 0;
  return { line: text.slice(0, start).split("\n").length, column: offset - start - bom + 1 };
}

/** The other places in the code an edit names, by the field each is in. */
function othersOf(e: SeveralEdit): Record<string, string | string[]> {
  if (e.kind === "prop") return {};
  return {
    ...(e.kind === "style" ? (e.usage ? { usage: e.usage } : {}) : e.definition ? { definition: e.definition } : {}),
    ...(e.sites?.length ? { sites: e.sites } : {}),
    ...(e.use ? { use: e.use } : {}),
  };
}
const fieldsOf = (e: SeveralEdit): string[] => [e.src, ...Object.values(othersOf(e)).flat()];

const REFUSALS = [StyleRuleError, TailwindEditError, PropEditError] as const;
const refusalOf = (e: unknown) => (REFUSALS.some((R) => e instanceof R) ? (e as StyleRuleError | TailwindEditError | PropEditError) : null);

export async function editSeveral(
  root: string,
  edits: readonly SeveralEdit[],
  opts: { tokens: () => Tokens; tailwind: () => TailwindTheme | null },
): Promise<SeveralResult> {
  // Every place is proven before anything is written: one that doesn't hold refuses them all.
  const places = new Map<string, Place>();
  /** The text now of each file that has a place in it. */
  const texts = new Map<string, string>();
  const first = new Map<string, string>();
  for (const given of new Set(edits.flatMap(fieldsOf))) {
    const at = resolveSource(root, given);
    if (!texts.has(at.abs)) {
      let code = "";
      try {
        code = at.code;
      } catch {
        // No such file: its own writer says so.
      }
      texts.set(at.abs, code);
      first.set(at.abs, code);
    }
    places.set(given, { at, offset: lineStart(texts.get(at.abs)!, at.line) + (at.column ?? 1) - 1 });
  }

  /** How a place is written now: as it came while its file is as it was, else where it is after the edits so far. */
  const now = (given: string): string | null => {
    const { at, offset } = places.get(given)!;
    const text = texts.get(at.abs)!;
    if (text === first.get(at.abs)) return given;
    if (offset === null) return null;
    const { line, column } = locationOf(text, offset);
    const location = `${at.file}:${line}:${column}`;
    return at.proven ? makeSelectionToken(location, text, line, column) : location;
  };

  const siteOf = (e: SeveralEdit) => places.get(e.kind === "style" ? (e.usage ?? e.src) : e.src)!;
  const order = edits
    .map((edit, index) => ({ edit, index, site: siteOf(edit) }))
    .sort((a, b) => (a.site.at.abs === b.site.at.abs ? b.site.offset! - a.site.offset! : a.site.at.abs < b.site.at.abs ? -1 : 1));

  const write = async (e: SeveralEdit): Promise<string> => {
    const src = now(e.src);
    const others = Object.entries(othersOf(e)).map(([field, given]) => [field, Array.isArray(given) ? given.map(now) : now(given)] as const);
    if (src === null || others.some(([, at]) => at === null || (Array.isArray(at) && at.includes(null))))
      throw new StyleRuleError("not-found", "An edit before this one changed the code it is in.");
    const at = Object.fromEntries(others);
    if (e.kind === "prop") {
      const { kind: _kind, ...req } = e;
      const r = await editJsxProp(root, { ...req, src });
      return `<${r.tag}> ${r.name}`;
    }
    if (e.kind === "style") {
      const { kind: _kind, ...req } = e;
      return styleRuleEditSummary(await editStyleRule(root, { ...req, src, ...at }, opts.tokens()));
    }
    const theme = opts.tailwind();
    if (!theme) throw new TailwindEditError("not-tailwind", "This project doesn't use Tailwind.");
    const { kind: _kind, ...item } = e;
    return tailwindEditSummary(await editTailwindClasses(root, [{ ...item, src, ...at }], theme));
  };

  const journal = new Map<string, string | null>();
  /** Each file written, as it is now. */
  const written = new Map<string, string>();
  /** The files written more than once: a page can have been given one of the texts in between. */
  const again = new Set<string>();
  const summaries: Array<string | undefined> = [];
  const refused: SeveralResult["refused"] = [];
  const context = editRequests.getStore();
  try {
    for (const { edit, index } of order) {
      try {
        summaries[index] = await fileJournal.run(journal, () => write(edit));
      } catch (e) {
        const no = refusalOf(e);
        if (!no || context?.refusal) throw context?.refusal ?? e;
        // The code says so already: nothing to write, and nothing went wrong.
        if (no.reason !== "unchanged") refused.push({ index, reason: no.reason, error: no.message });
        continue;
      }
      for (const abs of journal.keys()) {
        const text = readFileSync(abs, "utf8");
        if (written.has(abs) && written.get(abs) !== text) again.add(abs);
        written.set(abs, text);
      }
      for (const [abs, was] of texts) {
        if (!journal.has(abs)) continue;
        const text = written.get(abs)!;
        if (text === was) continue;
        for (const p of places.values()) if (p.at.abs === abs && p.offset !== null) p.offset = carryOffset(was, text, p.offset);
        texts.set(abs, text);
      }
    }
  } catch (e) {
    for (const [abs, was] of journal) {
      if (was === null) rmSync(abs, { force: true });
      else writeFileAtomicSync(abs, was, "utf8");
    }
    throw e;
  }

  if (again.size) {
    await new Promise((done) => setTimeout(done, WATCH_MS));
    for (const abs of again) if (readFileSync(abs, "utf8") === written.get(abs)) writeFileAtomicSync(abs, written.get(abs)!, "utf8");
  }

  // The page can go on with what it has picked: the places that are still where they were, in the text there now.
  if (context && journal.size) {
    context.after = {};
    for (const [given, { at, offset }] of places) {
      if (!at.proven || offset === null || at.column === undefined || !journal.has(at.abs)) continue;
      const text = texts.get(at.abs)!;
      const { line, column } = locationOf(text, offset);
      const token = line === at.line && column === at.column ? makeSelectionToken(at.input, text, line, column) : null;
      if (token) context.after[splitSelectionToken(given)?.location ?? given] = token;
    }
  }

  const diffs: FileDiff[] = [];
  const dir = await mkdtemp(path.join(tmpdir(), "inspa-several-diff-"));
  try {
    for (const [abs, was] of journal) {
      const file = path.relative(path.resolve(root), abs).split(path.sep).join("/");
      const text = readFileSync(abs);
      if (was !== null && text.equals(Buffer.from(was))) continue;
      diffs.push(await buildFileDiff(dir, file, was === null ? null : Buffer.from(was), text));
    }
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => undefined);
  }
  return { files: diffs.map((d) => d.file), diffs, summaries: summaries.filter((s) => s !== undefined), refused: refused.sort((a, b) => a.index - b.index) };
}
