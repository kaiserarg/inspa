/**
 * When a limit ends, as the agent said it. Nothing is worked out that it didn't say: words that don't name a time give
 * none. The value is an ISO instant, or a bare date (`2027-01-15`) when only the day was named.
 */

/** What Claude Code's `rate_limit_event` says about a refused request. `resetsAt` is in unix seconds. */
export interface SeenLimit {
  resetsAt?: number;
  rateLimitType?: string;
}

/** The refused limit a Claude message reports, else what was already seen. */
export function seenLimit(msg: unknown, before?: SeenLimit): SeenLimit | undefined {
  const m = msg as { type?: string; rate_limit_info?: SeenLimit & { status?: string } } | undefined;
  if (m?.type !== "rate_limit_event" || m.rate_limit_info?.status !== "rejected") return before;
  const { resetsAt, rateLimitType } = m.rate_limit_info;
  return { ...(typeof resetsAt === "number" ? { resetsAt } : {}), ...(rateLimitType ? { rateLimitType } : {}) };
}

/** `err` carrying the limit its run saw, for `toAgentError` to read. */
export function withSeenLimit(err: unknown, limit: SeenLimit | undefined): unknown {
  if (limit && err instanceof Error && err.name !== "AbortError") Object.assign(err, { seenLimit: limit });
  return err;
}

/** The limit carried by `err` or one of its causes. */
export function limitOf(err: unknown): SeenLimit | undefined {
  let e = err as { seenLimit?: SeenLimit; cause?: unknown } | undefined;
  for (let i = 0; i < 4 && e; i++) {
    if (e.seenLimit) return e.seenLimit;
    e = e.cause as typeof e;
  }
  return undefined;
}

export function instantFromSeconds(seconds: number): string | undefined {
  const d = new Date(seconds * 1000);
  return seconds > 0 && !Number.isNaN(d.getTime()) ? d.toISOString() : undefined;
}

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const DAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
/** A clock time said a moment ago still means today's, not tomorrow's. */
const GRACE_MS = 5 * 60_000;

/** `resets 3:45pm (Europe/Paris)`, `resets Mon 12:00am`, `try again at Apr 30th, 2026 11:21 AM`. */
const AT = new RegExp(
  String.raw`\b(?:resets?(?: at)?|try again at)\s+` +
    String.raw`(?:(?<weekday>sun|mon|tue|wed|thu|fri|sat)[a-z]*,?\s+|(?<month>jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+(?<day>\d{1,2})(?:st|nd|rd|th)?,?\s+(?:(?<year>\d{4}),?\s+)?)?` +
    String.raw`(?:at\s+)?(?<hour>\d{1,2})(?::(?<minute>\d{2}))?\s*(?<half>[ap])\.?m\b\.?` +
    String.raw`(?:\s*\((?<zone>[A-Za-z]+(?:/[A-Za-z0-9_+-]+)*)\))?`,
  "i",
);

interface Wall {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
}

/** The wall clock in `zone` at `ms`; without a zone, this computer's (the agent runs on it). Throws on an unknown zone. */
function wallAt(ms: number, zone: string | undefined): Wall {
  const parts = new Intl.DateTimeFormat("en-US", {
    ...(zone ? { timeZone: zone } : {}),
    hourCycle: "h23",
    year: "numeric",
    month: "numeric",
    day: "numeric",
    hour: "numeric",
    minute: "numeric",
  }).formatToParts(ms);
  const n = (type: string) => Number(parts.find((p) => p.type === type)?.value);
  return { year: n("year"), month: n("month") - 1, day: n("day"), hour: n("hour"), minute: n("minute") };
}

const asUtc = (w: Wall) => Date.UTC(w.year, w.month, w.day, w.hour, w.minute);

/** The instant at which the clock in `zone` reads `w`. */
function instantOf(w: Wall, zone: string | undefined): number {
  const wanted = asUtc(w);
  let ms = wanted;
  // Twice: the first guess may sit on the other side of a clock change.
  for (let i = 0; i < 2; i++) ms += wanted - asUtc(wallAt(ms, zone));
  return ms;
}

function clockTime(g: Record<string, string | undefined>, now: number): number | undefined {
  const h = Number(g.hour);
  const minute = Number(g.minute ?? 0);
  if (h < 1 || h > 12 || minute > 59) return undefined;
  const hour = (h % 12) + (g.half!.toLowerCase() === "p" ? 12 : 0);
  const today = wallAt(now, g.zone);
  if (g.month) {
    const month = MONTHS.indexOf(g.month.toLowerCase());
    const at = (year: number) => instantOf({ year, month, day: Number(g.day), hour, minute }, g.zone);
    if (g.year) return at(Number(g.year));
    const thisYear = at(today.year);
    return thisYear > now - GRACE_MS ? thisYear : at(today.year + 1);
  }
  for (let add = 0; add <= 7; add++) {
    const date = new Date(Date.UTC(today.year, today.month, today.day + add));
    if (g.weekday && DAYS[date.getUTCDay()] !== g.weekday.toLowerCase()) continue;
    const ms = instantOf({ year: date.getUTCFullYear(), month: date.getUTCMonth(), day: date.getUTCDate(), hour, minute }, g.zone);
    if (ms > now - GRACE_MS) return ms;
  }
  return undefined;
}

const UNIT_MS: Record<string, number> = { d: 86_400_000, h: 3_600_000, m: 60_000, s: 1000 };
const AMOUNT = String.raw`\d+\s*(?:days?|hours?|hrs?|minutes?|mins?|seconds?|secs?|[dhms])(?![a-z])`;
const IN = new RegExp(String.raw`\btry again in\s+(${AMOUNT}(?:[\s,]*(?:and\s+)?${AMOUNT})*)`, "i");

/** When the limit in `text` ends. `now` is when the agent said it. */
export function limitEndsFrom(text: string, now = Date.now()): string | undefined {
  const stamp = /limit reached\|(\d{10})\b/i.exec(text);
  if (stamp) return instantFromSeconds(Number(stamp[1]));
  const at = AT.exec(text)?.groups;
  if (at) {
    try {
      const ms = clockTime(at, now);
      return ms === undefined ? undefined : new Date(ms).toISOString();
    } catch {
      return undefined; // a time zone this computer doesn't know
    }
  }
  const wait = IN.exec(text)?.[1];
  if (wait) {
    let ms = 0;
    for (const [, n, unit] of wait.matchAll(/(\d+)\s*([dhms])[a-z]*/gi)) ms += Number(n) * UNIT_MS[unit!.toLowerCase()]!;
    return new Date(now + ms).toISOString();
  }
  // Cursor names a day: "…when your monthly cycle ends on 1/15/2027".
  const day = /\b(?:resets?|ends) on (\d{1,2})\/(\d{1,2})\/(\d{4})\b/i.exec(text);
  if (!day) return undefined;
  const [month, date, year] = [Number(day[1]), Number(day[2]), Number(day[3])];
  if (month < 1 || month > 12 || date < 1 || date > 31) return undefined;
  return `${year}-${String(month).padStart(2, "0")}-${String(date).padStart(2, "0")}`;
}
