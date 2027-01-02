/** Your edits: the changes made by hand, read from the session's steps, and which steps each undo takes back. */
import { stepsTaken } from "@inspa/protocol";
import { propWords, valueWords } from "../history/styleWords.js";
import { revertedSteps } from "../history/restore.js";
import { plainLine } from "../history/turns.js";
import type { Step } from "../session.js";

export interface HandEdit {
  /** The steps that made it, oldest first: the same property changed three times is one edit. */
  steps: number[];
  label: string;
  before: string | null;
  after: string | null;
  /** Where it was made: the element's place in the code, for the chat. */
  src?: string;
  route?: string;
  /** Inspa couldn't write it: these are not in the code, and wait to be sent to the chat (./handSet.ts). No `steps`. */
  waiting?: number[];
}

/** A change made by hand that Inspa can't write by itself. */
export interface WaitingEdit {
  id: number;
  /** What it is called (`editTitle`). */
  title: string;
  /** What the agent is told to do. */
  ask: string;
  src?: string;
  route?: string;
}

export interface EditGroup {
  /** "Button on Invoices". */
  title: string;
  edits: HandEdit[];
}

const BY_HAND = new Set(["inspector", "text", "move", "tokens", "insert", "swap", "duplicate", "delete", "component"]);

const byHand = (s: Step) => BY_HAND.has(s.kind ?? "");

/** Why an edit is back as it was. */
export function unsaved(e?: unknown): string {
  if ((e as { reason?: string } | undefined)?.reason === "busy") return "Another change is still being saved. Try again in a moment.";
  if ((e as { reason?: string } | undefined)?.reason === "value") return "That value doesn't work here, so it was undone.";
  // The daemon's own words: nothing was written, because the page would not have shown it.
  if ((e as { reason?: string } | undefined)?.reason === "hidden") return (e as Error).message;
  if (e instanceof TypeError) return "Inspa isn't responding, so the change wasn't saved.";
  return "Couldn't save the change, so it was undone.";
}

/** What a step made by hand is called, so its edit reads back as "Fill: brand to ink". */
export function editTitle(what: string, label: string, before: string | null, after: string | null): string {
  return [what, label, before === null && after === null ? null : `${before ?? "none"} → ${after ?? "none"}`].filter(Boolean).join(" · ");
}

function parse(s: Step): { what: string; label: string; before: string | null; after: string | null } {
  const text = s.prompt ?? s.summary ?? s.label;
  const own = /^(.+?) · (.+?)(?: · (.*) → (.*))?$/s.exec(text);
  if (own) return { what: own[1]!, label: own[2]!, before: own[3] ?? null, after: own[4] ?? null };
  const what = s.component ?? /([\w-]+)\.\w+:\d+/.exec(s.src ?? "")?.[1] ?? "Page";
  // A write with no name of its own: one declaration, as the daemon sums it up (".card width: 10px → 12px (Card.css)").
  const css = s.kind === "inspector" ? /^\S+ ([a-z-]+): (?:([^;]+?) → )?([^;]+?) \([^()]+\)$/.exec(text) : null;
  if (css) return { what, label: propWords(css[1]!), before: css[2] ? valueWords(css[2]) : null, after: valueWords(css[3]!) };
  return { what: s.kind === "tokens" ? "Library" : what, label: plainLine(text), before: null, after: null };
}

/** Made after `since` (ms since the epoch). A step with no time counts: only a store that keeps none has them. */
const isAfter = (s: Step, since: number) => s.at === undefined || s.at > since;

/** The hand edits made after `since` that are in the files now, and the ones waiting for the chat, by the thing and page they were made on. */
export function handEdits(
  steps: readonly Step[],
  cur: number,
  pageName: (route: string) => string | undefined,
  { since = 0, waiting = [] }: { since?: number; waiting?: readonly WaitingEdit[] } = {},
): EditGroup[] {
  const gone = revertedSteps(steps, cur);
  const groups = new Map<string, EditGroup>();
  const add = (s: Step, id?: number) => {
    const { what, ...said } = parse(s);
    const page = s.route ? pageName(s.route) : undefined;
    const title = page ? `${what} on ${page}` : what;
    const group = groups.get(title) ?? { title, edits: [] };
    groups.set(title, group);
    const same = said.after === null ? undefined : group.edits.find((e) => e.label === said.label && e.after !== null && !e.waiting === (id === undefined));
    if (same) {
      if (id === undefined) same.steps.push(s.n);
      else same.waiting!.push(id);
      same.after = said.after;
    } else
      group.edits.push({
        steps: id === undefined ? [s.n] : [],
        ...said,
        ...(s.src ? { src: s.src } : {}),
        ...(s.route ? { route: s.route } : {}),
        ...(id === undefined ? {} : { waiting: [id] }),
      });
  };
  for (const s of steps) if (s.n <= cur && !gone.has(s.n) && byHand(s) && isAfter(s, since)) add(s);
  for (const w of waiting) add({ n: 0, label: w.title, ...(w.src ? { src: w.src } : {}), ...(w.route ? { route: w.route } : {}) }, w.id);
  return [...groups.values()];
}

/** What the agent reads when the edits are sent to the chat as one set: what is in the code already, and what it still has to do. */
export function editsForChat(groups: readonly EditGroup[], waiting: readonly WaitingEdit[]): string {
  const line = (title: string, e: HandEdit) =>
    `- ${title}: ${e.label}${e.after === null ? "" : `, ${e.before ?? "none"} to ${e.after}`}${e.src ? ` (${e.src.split("#")[0]})` : ""}`;
  const written = groups.flatMap((g) => g.edits.filter((e) => !e.waiting).map((e) => line(g.title, e)));
  return [
    ...(written.length ? [`Changes I made by hand. They are in the code already:\n${written.join("\n")}`] : []),
    ...(waiting.length
      ? [
          `Changes I made by hand that are not in the code yet. Make each one, and nothing else on those elements:\n${waiting.map((w) => `- ${w.title}\n  ${w.ask.replaceAll("\n", "\n  ")}`).join("\n")}`,
        ]
      : []),
  ].join("\n\n");
}

/**
 * What Undo all takes back: every hand edit, and the undos made on the way. An undone edit can leave an empty rule or a
 * class that a later one still used; taking back the pair of them leaves the file as it was found. Only what was done after
 * `since`: what was kept stays.
 */
export function undoAllSteps(steps: readonly Step[], cur: number, live: readonly number[], since = 0): number[] {
  const all = new Set(live);
  const hand = new Set(steps.filter((s) => byHand(s) && isAfter(s, since)).map((s) => s.n));
  const taken = new Set(stepsTaken(steps, cur));
  for (const s of steps) {
    if (!taken.has(s.n) || !s.reverts?.length || !s.reverts.every((n) => hand.has(n))) continue;
    all.add(s.n);
    for (const n of s.reverts) all.add(n);
    hand.add(s.n);
  }
  return [...all].sort((a, b) => a - b);
}
