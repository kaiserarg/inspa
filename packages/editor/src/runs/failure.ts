/**
 * What a message that didn't work says: what happened, where it leaves the page, and the one thing to do next. Pure, so
 * the card and its tests read the same words. No git, file or command words; the raw error is only behind "Details".
 */
import { saidWords } from "@inspa/protocol";
import type { ChatMessage } from "./chats.js";
import type { Run } from "./store.js";

export const ERROR_LINE_MAX = 160;

/** The error's first line, cut to {@link ERROR_LINE_MAX}. */
export function errorLine(error: string | undefined): string {
  const first = (error ?? "").split("\n").find((l) => l.trim()) ?? "";
  const line = first.trim();
  return line.length > ERROR_LINE_MAX ? `${line.slice(0, ERROR_LINE_MAX - 1)}…` : line;
}

export type FailureKind =
  | "not-installed"
  | "auth"
  | "no-credit"
  | "plan-limit"
  | "model-limit"
  | "rate-limited"
  | "model-unavailable"
  | "offline"
  | "timeout"
  | "lost"
  | "undone"
  | "crashed";
/** What the card's main button does. */
export type FailureNext = "agents" | "fix" | "retry";

const KNOWN: ReadonlySet<string> = new Set([
  "not-installed",
  "auth",
  "no-credit",
  "plan-limit",
  "model-limit",
  "rate-limited",
  "model-unavailable",
  "offline",
] satisfies FailureKind[]);

export interface Failed {
  kind?: string;
  reason?: string;
  error?: string;
  limitEnds?: string;
  /** Its change was taken back. */
  held?: boolean;
}

export function failureKind(f: Failed): FailureKind {
  if (f.kind && KNOWN.has(f.kind)) return f.kind as FailureKind;
  if (f.reason === "timeout" || /\btimed out\b|did not finish within/i.test(f.error ?? "")) return "timeout";
  // The browser's own words for Inspa not answering.
  if (/^(?:Failed to fetch|NetworkError|Load failed|network error)/i.test(f.error ?? "")) return "lost";
  return f.held ? "undone" : "crashed";
}

/** The failure of a run, or of a message read back after a reload. */
export const failedOf = (run: Run | undefined, m: ChatMessage | undefined): Failed => {
  const kind = run?.failKind ?? m?.errorKind;
  const reason = run?.failReason ?? m?.reason;
  const error = run?.error ?? m?.error;
  const limitEnds = run?.limitEnds ?? m?.limitEnds;
  return {
    ...(limitEnds ? { limitEnds } : {}),
    ...(kind ? { kind } : {}),
    ...(reason ? { reason } : {}),
    ...(error ? { error } : {}),
    ...(run?.held ? { held: true } : {}),
  };
};

export interface FailureWords {
  title: string;
  /** What to do about it. */
  todo: string;
  next: FailureNext;
  label: string;
  /** The raw error is worth keeping behind "Details". */
  details?: boolean;
  /** One line more: what still works meanwhile. */
  meanwhile?: string;
}

const BY_HAND = "You can still edit the page by hand.";

/** When a limit ends, in this person's own time, and whether that has passed. */
export interface LimitEnd {
  when: string;
  over: boolean;
}

/** `limitEnds` is an ISO instant, or a bare date when the agent named only the day. */
export function limitEnd(limitEnds: string | undefined, now = new Date(), locale?: string): LimitEnd | undefined {
  if (!limitEnds) return undefined;
  const dayOnly = /^(\d{4})-(\d{2})-(\d{2})$/.exec(limitEnds);
  const at = dayOnly ? new Date(Number(dayOnly[1]), Number(dayOnly[2]) - 1, Number(dayOnly[3])) : new Date(limitEnds);
  if (Number.isNaN(at.getTime())) return undefined;
  const day = at.toLocaleDateString(locale, { weekday: "long", month: "long", day: "numeric" });
  if (dayOnly) return { when: `on ${day}`, over: now.getTime() >= at.getTime() + 86_400_000 };
  const time = at.toLocaleTimeString(locale, { hour: "numeric", minute: "2-digit" });
  const when = at.toDateString() === now.toDateString() ? `at ${time}` : `on ${day} at ${time}`;
  return { when, over: now >= at };
}

export function failureWords(kind: FailureKind, agent = "Claude", end?: LimitEnd): FailureWords {
  const retry = { next: "retry", label: "Try again" } as const;
  switch (kind) {
    case "not-installed":
      return { title: `${agent} isn't set up on this computer.`, todo: "Set it up once, then try again.", next: "agents", label: `Set up ${agent}` };
    case "auth":
      return { title: `You're signed out of ${agent}.`, todo: "Sign in, then try again.", next: "agents", label: "Sign in" };
    case "no-credit":
      return {
        title: `Your ${agent} account is out of credit.`,
        todo: "Add credit to it, or use another agent.",
        next: "agents",
        label: "Choose another agent",
      };
    case "plan-limit":
      return {
        title: `You've reached your ${agent} plan's limit.`,
        todo: !end
          ? "Try again once it resets, or use another agent."
          : end.over
            ? `It ended ${end.when}. Try again.`
            : `It ends ${end.when}. Your message is kept to send again then.`,
        meanwhile: BY_HAND,
        ...retry,
      };
    case "model-limit":
      return {
        title: `You've reached your ${agent} limit for this model.`,
        todo: !end
          ? "Pick another model, then try again."
          : end.over
            ? `It ended ${end.when}. Try again.`
            : `Pick another model, or wait: it ends ${end.when}.`,
        meanwhile: BY_HAND,
        next: "agents",
        label: "Choose another model",
      };
    case "rate-limited":
      return { title: `${agent} is busy right now.`, todo: "Try again in a moment.", meanwhile: BY_HAND, ...retry };
    case "model-unavailable":
      return { title: `Your ${agent} account can't use this model.`, todo: "Pick another one, then try again.", next: "agents", label: "Choose another model" };
    case "offline":
      return { title: `Couldn't reach ${agent}.`, todo: "Check your internet connection, then try again.", ...retry };
    case "timeout":
      return { title: "This took too long, so Inspa stopped it.", todo: "Try again, or ask for a smaller change.", ...retry };
    case "lost":
      return { title: "Inspa stopped responding.", todo: "Check that Inspa is still open, then try again.", ...retry };
    case "undone":
      return {
        title: "The change didn't work, so Inspa undid it.",
        todo: `${agent} can look at what went wrong and fix it.`,
        next: "fix",
        label: "Fix it",
        details: true,
      };
    case "crashed":
      return { title: `${agent} stopped before it finished.`, todo: "Try again.", ...retry, details: true };
  }
}

/** Where the page is after it. A change that was taken back says so in its title. */
export function failureWhere(r: Pick<Run, "left" | "held">): string {
  if (r.left?.length) return "It changed some of your app before it stopped.";
  return r.held ? "Your page hasn't changed." : "Nothing changed.";
}

/** A run that failed again after the agent's own one fix. */
export const TRIED_FIX_LINE = "It tried to fix the problem, but that didn't work.";

/** What a run says while the agent tries its one fix. */
export const TRYING_FIX = "Fixing a problem it ran into";

export function triedFixLine(r: Pick<Run, "triedFix">): string | null {
  return r.triedFix ? TRIED_FIX_LINE : null;
}

/** Fix it: a new run on the same element with the error attached. Chat shows it as "Fix what went wrong" (`saidWords`). */
export function fixPrompt(r: Pick<Run, "prompt" | "error">): string {
  const line = errorLine(r.error);
  const said = saidWords(r.prompt);
  return line ? `Fix this error from "${said}": ${line}` : `Fix what went wrong in "${said}"`;
}
