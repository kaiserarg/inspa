/**
 * Comments on a design that is kept beside a pull request, in reviewer mode: read from the pull request and sent to it
 * through GitHub's API, in the name of whoever is signed in to GitHub in Inspa.
 *
 * Each comment is a comment on the pull request, for people to read there. In front of it, in an HTML comment that
 * GitHub doesn't show, is its place in the design ({@link MARK}), so that it has a pin again in Inspa. **Looks good** and
 * **Needs changes** are a review, which can let the pull request be merged or hold it up. So they are one only while the
 * pull request's newest commit is the one the design was made from, and for that commit. Otherwise they are a comment too,
 * as they are when GitHub allows no review, for instance of one's own pull request.
 *
 * **Nothing is sent twice.** Every comment has an id of its own, in that first line. Before GitHub is asked to take one,
 * the draft is marked as tried. When the answer never comes, nobody knows if it arrived, so the next Send first
 * looks for its id on the pull request.
 *
 * What is read may be anybody's: a place is held to its schema, text is cleaned and cut, and nothing in it is followed.
 */
import { createHash, randomUUID } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import { reviewText } from "@inspa/core";
import {
  MAX_PIN_DRAFTS,
  type OutgoingComments,
  PinDraftSchema,
  PinIdSchema,
  type PinPlace,
  PinPlaceSchema,
  type PinnedComments,
  type PinnedRemark,
  placeWords,
  type Verdict,
  VERDICTS,
  VerdictSchema,
} from "@inspa/protocol";
import { z } from "zod";
import { configDir } from "../config-dir.js";
import { changeDrafts, draftsFile, type KeptDrafts, readDrafts } from "../reviewer/drafts.js";
import type { ReviewComments } from "../reviewer/server.js";
import { cleanText, type GithubDeps, githubHeaders, PullError, type PullLink } from "./pull-request.js";

const ANSWER_MS = 20_000;
/** How long what was read counts. Signed out, GitHub takes 60 questions an hour, and this asks two. */
const FRESH_MS = { signedIn: 10_000, signedOut: 300_000 };
/** GitHub can take this long to list a comment it has just taken. */
const LISTED_MS = 5_000;
const PER_PAGE = 100;
/** The newest this many hundred comments are read to be shown. */
const SHOWN_PAGES = 3;
const CHECKED_PAGES = 30;
const DAY_MS = 86_400_000;

// ---------------------------------------------------------------- a comment as GitHub has it

const MARK = /^<!-- inspa-review (\{.{2,8000}\}) -->\r?\n/;
const MarkSchema = z.object({
  id: PinIdSchema,
  v: z.number().int().positive(),
  place: PinPlaceSchema.optional(),
  is: VerdictSchema.optional(),
});
type Mark = z.infer<typeof MarkSchema>;

/** `-`, `<` and `>` are written as JSON escapes: nothing in it can end the HTML comment. */
const markLine = (mark: Mark) =>
  `<!-- inspa-review ${JSON.stringify(mark).replace(/[-<>]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`)} -->\n`;

/** What the design's page says, in a code span: there GitHub makes nothing of an `@name`, a `#12`, a link or HTML. */
const asCode = (s: string) => `\`${cleanText(s).replaceAll("`", "'") || "…"}\``;

/** The reviewer's words outside of code. GitHub would leave out a `<Button>` as HTML it doesn't know. */
const outsideCode = (text: string, change: (part: string) => string) =>
  text
    .split(/(```[\s\S]*?```|`[^`\n]+`)/)
    .map((part, i) => (i % 2 ? part : change(part)))
    .join("");
const escaped = (text: string) => outsideCode(text, (t) => t.replace(/&(?=#?\w+;)/g, "&amp;").replaceAll("<", "&lt;"));
const unescaped = (text: string) => outsideCode(text, (t) => t.replaceAll("&lt;", "<").replaceAll("&amp;", "&"));

const ofVersion = (version: number) => `version ${version} of the design`;
const whereLine = (place: PinPlace, version: number) => `On ${placeWords(place, asCode, asCode)} (${ofVersion(version)})`;
const verdictText = (is: Verdict, version: number) => `${VERDICTS[is]}: ${ofVersion(version)}`;

export const commentBody = (d: { id: string; place: PinPlace; version: number; text: string }): string =>
  `${markLine({ id: d.id, v: d.version, place: d.place })}${whereLine(d.place, d.version)}\n\n${escaped(d.text)}`;
export const verdictBody = (v: { id: string; is: Verdict; version: number }): string =>
  `${markLine({ id: v.id, v: v.version, is: v.is })}${verdictText(v.is, v.version)}`;

function markOf(body: string): { mark: Mark; rest: string } | undefined {
  const found = MARK.exec(body);
  if (!found) return undefined;
  try {
    return { mark: MarkSchema.parse(JSON.parse(found[1]!)), rest: body.slice(found[0].length) };
  } catch {
    return undefined;
  }
}

interface Row {
  id?: unknown;
  body?: unknown;
  html_url?: unknown;
  created_at?: unknown;
  submitted_at?: unknown;
  user?: { login?: unknown } | null;
}

const str = (v: unknown) => (typeof v === "string" ? v : "");
const bodyOf = (row: Row) => str(row?.body);

const idsIn = (rows: readonly Row[]) => new Set(rows.flatMap((r) => markOf(bodyOf(r))?.mark.id ?? []));

/** A comment of reviewer mode's; undefined for any other. */
export function remarkOf(row: Row, kind: "comment" | "review"): PinnedRemark | undefined {
  const found = markOf(bodyOf(row));
  const at = str(row.created_at) || str(row.submitted_at);
  if (!found || (typeof row.id !== "number" && typeof row.id !== "string") || Number.isNaN(Date.parse(at))) return undefined;
  const { mark, rest } = found;
  // The line with the place, for people on GitHub, is a pin here.
  const said = mark.place ? rest.replace(/^On `[^\n]*(?:\r?\n|$)\s*/, "") : rest;
  const text = unescaped(reviewText(said));
  if (!text || (!mark.place && !mark.is)) return undefined;
  const url = str(row.html_url);
  const { place, is } = mark;
  return {
    id: `${kind}-${row.id}`,
    author:
      str(row.user?.login)
        .replace(/[^\w[\]-]/g, "")
        .slice(0, 100) || "Someone",
    text,
    at,
    url: url.startsWith("https://github.com/") ? url : "",
    version: mark.v,
    ...(place
      ? {
          place: {
            ...place,
            page: cleanText(place.page) || "…",
            ...(place.at ? { at: cleanText(place.at) } : {}),
            ...(place.part ? { part: { ...place.part, text: cleanText(place.part.text) } } : {}),
          },
        }
      : {}),
    ...(is ? { verdict: is } : {}),
  };
}

// ---------------------------------------------------------------- GitHub

const LOST = "The connection to GitHub was lost. Press Send again when it is back. What has arrived already isn't sent twice.";

export interface PullCommentsOptions {
  link: PullLink & { pr: number };
  /** Asked each time, as somebody may sign in or out meanwhile. */
  github: () => GithubDeps;
  /** The version of the design that is shown. `head`: the commit it was made from, if its package says. */
  shown: () => { version: number; head: string | null };
  /** There is a newer version than that one. */
  newer: () => Promise<boolean>;
  signIn: ReviewComments["signIn"];
  /** Inspa's settings folder. */
  folder?: string;
  now?: () => number;
  /** See {@link LISTED_MS}. */
  listedMs?: number;
}

/** The files being sent from, by any window of this program. */
const sending = new Set<string>();

export function pullComments(o: PullCommentsOptions): ReviewComments {
  const { link, github, shown, now = Date.now, listedMs = LISTED_MS } = o;
  const file = draftsFile(o.folder ?? configDir(), link.fullName, link.pr);
  const home = `/repos/${link.owner}/${link.repo}`;

  /** Throws only when no answer came. */
  const call = (deps: GithubDeps, at: string, body?: object): Promise<Response> => {
    if (!deps.api) return Promise.reject(new Error("no GitHub"));
    return (deps.fetch ?? fetch)(`${deps.api}${at}`, {
      method: body ? "POST" : "GET",
      headers: { ...githubHeaders(deps.token), ...(body ? { "content-type": "application/json" } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}),
      redirect: "error",
      signal: AbortSignal.timeout(ANSWER_MS),
    });
  };

  /** A list's first page and its newest ones. `whole`: nothing between them was left out. */
  async function rows(deps: GithubDeps, at: string, max: number): Promise<{ rows: Row[]; whole: boolean }> {
    const page = async (n: number) => {
      const res = await call(deps, `${home}${at}${at.includes("?") ? "&" : "?"}per_page=${PER_PAGE}&page=${n}`);
      if (!res.ok) throw new Error(`GitHub answered ${res.status}`);
      const list: unknown = await res.json();
      if (!Array.isArray(list)) throw new Error("not a list");
      return { list: list as Row[], last: Number(/[?&]page=(\d+)[^>]*>; rel="last"/.exec(res.headers.get("link") ?? "")?.[1] ?? n) };
    };
    const { list, last } = await page(1);
    const from = Math.max(2, last - max + 2);
    for (let n = from; n <= last; n++) list.push(...(await page(n)).list);
    return { rows: list, whole: from === 2 };
  }
  const COMMENTS_AT = `/issues/${link.pr}/comments`;
  const REVIEWS_AT = `/pulls/${link.pr}/reviews`;

  let last: { at: number; token: string | null; read: Promise<{ remarks: PinnedRemark[]; ids: Set<string> }> } | undefined;
  /** The last answer stands while GitHub can't be reached. */
  let known: PinnedRemark[] = [];
  /** Sent from here. GitHub may not list them yet. */
  const mine = new Map<string, PinnedRemark>();

  const ask = async (deps: GithubDeps) => {
    const [comments, reviews] = await Promise.all([rows(deps, COMMENTS_AT, SHOWN_PAGES), rows(deps, REVIEWS_AT, SHOWN_PAGES)]);
    const remarks = [...comments.rows.map((r) => remarkOf(r, "comment")), ...reviews.rows.map((r) => remarkOf(r, "review"))].filter((r) => r !== undefined);
    return { remarks, ids: idsIn([...comments.rows, ...reviews.rows]) };
  };

  const isSent = (id: string) =>
    changeDrafts(file, (k) => {
      k.drafts = k.drafts.filter((d) => d.id !== id);
      if (k.verdict?.id === id) k.verdict = null;
      k.sent.push(id);
    });
  /** Those nobody knows of whether GitHub has them. */
  const asked = (k: KeptDrafts) => [...k.drafts, ...(k.verdict ? [k.verdict] : [])].filter((d) => d.tried !== undefined);

  async function read(): Promise<PinnedComments> {
    const deps = github();
    if (!last || last.token !== deps.token || now() - last.at > (deps.token ? FRESH_MS.signedIn : FRESH_MS.signedOut))
      last = { at: now(), token: deps.token, read: ask(deps) };
    const got = await last.read.catch(() => undefined);
    if (got) {
      known = got.remarks;
      for (const { id } of known) mine.delete(id);
      // One whose answer never came has arrived after all.
      if (!sending.has(file)) for (const d of asked(readDrafts(file))) if (got.ids.has(d.id)) isSent(d.id);
    }
    const remarks = [...new Map([...mine, ...known.map((r) => [r.id, r] as const)]).values()].sort((a, b) => a.at.localeCompare(b.at));
    const kept = readDrafts(file);
    return {
      repo: link.fullName,
      number: link.pr,
      url: `https://github.com/${link.fullName}/pull/${link.pr}`,
      signedIn: !!deps.token,
      remarks,
      drafts: kept.drafts.map(({ tried, ...d }) => (tried === undefined ? d : { ...d, tried: true as const })),
      verdict: verdictNow(kept),
      ...(got ? {} : { error: "Couldn't load the comments from GitHub. Inspa will keep trying." }),
    };
  }
  /** One for an earlier version says nothing about this one. */
  function verdictNow({ verdict: v }: KeptDrafts): PinnedComments["verdict"] {
    return v && v.version === shown().version ? { is: v.is, ...(v.tried === undefined ? {} : { tried: true as const }) } : null;
  }

  const change = (what: (kept: KeptDrafts) => void) => {
    if (sending.has(file)) throw new PullError(409, "Your comments are being sent. Wait until that is done.");
    changeDrafts(file, what);
  };
  const locked = () => new PullError(409, "This may be on GitHub already, so it can't be changed. Press Send again first.");
  const checked = <T>(schema: z.ZodType<T>, value: unknown): T => {
    const r = schema.safeParse(value);
    if (!r.success) throw new PullError(400, "This can't be kept. Write it again, a little shorter.");
    return r.data;
  };

  async function look(): Promise<{ out: OutgoingComments; deps: GithubDeps; kept: KeptDrafts }> {
    const deps = github();
    if (!deps.token) throw new PullError(401, "Sign in to GitHub first. Comments go there in your own name.");
    const [me, repo, pull, newer] = await Promise.all([call(deps, "/user"), call(deps, home), call(deps, `${home}/pulls/${link.pr}`), o.newer()]).catch(() => {
      throw new PullError(502, "Can't reach GitHub. Check your internet connection, then try again.");
    });
    if (me.status === 401) throw new PullError(401, "GitHub no longer accepts your sign-in. Sign in again.");
    const as = str(((await me.json().catch(() => null)) as { login?: unknown } | null)?.login);
    if (!me.ok || !/^[\w[\]-]+$/.test(as)) throw new PullError(502, "GitHub couldn't say who you are just now. Try again in a few minutes.");
    const said = repo.ok ? str(((await repo.json().catch(() => null)) as { visibility?: unknown } | null)?.visibility) : "";
    const visibility = (["public", "internal", "private"] as const).find((v) => v === said) ?? "unknown";

    const newest = pull.ok ? str(((await pull.json().catch(() => null)) as { head?: { sha?: unknown } } | null)?.head?.sha) : "";
    const { head } = shown();
    const how = newer
      ? ({ how: "comment", why: "newer" } as const)
      : !head || !newest
        ? ({ how: "comment", why: "unknown" } as const)
        : head === newest
          ? ({ how: "review", commit: head } as const)
          : ({ how: "comment", why: "changed" } as const);

    const kept = readDrafts(file);
    const verdict = verdictNow(kept) && kept.verdict!;
    const what: Omit<OutgoingComments, "digest"> = {
      repo: link.fullName,
      number: link.pr,
      as,
      visibility,
      comments: kept.drafts.map((d) => ({ id: d.id, where: `${placeWords(d.place)} (${ofVersion(d.version)})`, text: d.text })),
      verdict: verdict ? { is: verdict.is, text: verdictText(verdict.is, verdict.version), ...how } : null,
    };
    if (!what.comments.length && !what.verdict) throw new PullError(409, "There is nothing to send.");
    return { out: { ...what, digest: createHash("sha256").update(JSON.stringify(what)).digest("hex") }, deps, kept };
  }

  /** The ids of reviewer mode's comments on the pull request now. Throws when that can't be known. */
  async function idsThere(deps: GithubDeps, since: number): Promise<Set<string>> {
    // This computer's clock and GitHub's can differ.
    const from = new Date(since - DAY_MS).toISOString().replace(/\.\d+/, "");
    const lists = await Promise.all([rows(deps, `${COMMENTS_AT}?since=${from}`, CHECKED_PAGES), rows(deps, REVIEWS_AT, CHECKED_PAGES)]);
    if (!lists[0].whole) throw new Error("too many to look through");
    return idsIn(lists.flatMap((l) => l.rows));
  }

  /** Asks GitHub to take it. Throws a {@link Refused} when it certainly didn't, another error when nobody knows. */
  async function post(deps: GithubDeps, at: string, body: object, kind: "comment" | "review"): Promise<void> {
    const res = await call(deps, `${home}${at}`, body);
    if (res.ok) {
      const row = (await res.json().catch(() => null)) as Row | null;
      const remark = row && remarkOf(row, kind);
      if (remark) mine.set(remark.id, remark);
      return;
    }
    if (res.status >= 500 || res.status === 408) throw new Error(`GitHub answered ${res.status}`);
    const said = (await res.text().catch(() => "")).slice(0, 2000);
    throw new Refused(res.status, res.status === 429 || (res.status === 403 && (/rate limit/i.test(said) || !!res.headers.get("retry-after"))));
  }

  const refusal = (e: Refused, as: string) =>
    e.slow
      ? new PullError(429, "GitHub wants you to slow down. Send the rest in a few minutes.")
      : e.status === 401
        ? new PullError(401, "GitHub no longer accepts your sign-in. Sign in again.")
        : e.status === 403 || e.status === 404
          ? new PullError(
              403,
              `GitHub doesn't let ${as} comment on this pull request. Ask an owner of ${link.fullName} for access, or if the conversation is locked.`,
            )
          : new PullError(502, "GitHub didn't take this comment. Change it a little, then send again.");

  async function sendAll(digest: unknown): Promise<void> {
    const { out, deps, kept } = await look();
    if (digest !== out.digest) throw new PullError(409, "Something changed meanwhile, so nothing was sent. Look at it again.");

    const mark = (id: string, tried: number | undefined) =>
      changeDrafts(file, (k) => {
        for (const d of [...k.drafts, ...(k.verdict ? [k.verdict] : [])]) if (d.id === id) d.tried = tried;
      });

    const verdict = out.verdict && kept.verdict;
    const all = [...kept.drafts, ...(verdict ? [verdict] : [])];
    const tried = all.flatMap((d) => d.tried ?? []);
    const there = new Set<string>();
    if (tried.length) {
      // One that GitHub took a moment ago may not be in its lists yet.
      await sleep(Math.min(listedMs, Math.max(0, Math.max(...tried) + listedMs - now())));
      const ids = await idsThere(deps, Math.min(...tried)).catch(() => {
        throw new PullError(502, "Inspa couldn't check what is on GitHub already, so nothing was sent. Try again in a few minutes.");
      });
      for (const { id } of all)
        if (ids.has(id)) {
          there.add(id);
          isSent(id);
        }
    }

    /** With the draft marked while nobody knows. */
    const give = async (id: string, work: () => Promise<void>) => {
      if (there.has(id)) return;
      mark(id, now());
      try {
        await work();
      } catch (e) {
        if (!(e instanceof Refused)) throw new PullError(502, LOST);
        mark(id, undefined);
        throw refusal(e, out.as);
      }
      isSent(id);
    };
    for (const d of kept.drafts) await give(d.id, () => post(deps, COMMENTS_AT, { body: commentBody(d) }, "comment"));
    if (verdict)
      await give(verdict.id, async () => {
        const body = verdictBody(verdict);
        if (out.verdict?.how === "review")
          try {
            const event = verdict.is === "good" ? "APPROVE" : "REQUEST_CHANGES";
            return await post(deps, REVIEWS_AT, { body, event, commit_id: out.verdict.commit }, "review");
          } catch (e) {
            // Their own pull request, one that is merged, or no right to review.
            if (!(e instanceof Refused) || e.slow || ![403, 404, 422].includes(e.status)) throw e;
          }
        await post(deps, COMMENTS_AT, { body }, "comment");
      });
  }

  return {
    read,
    signIn: o.signIn,
    acts: {
      draft(body) {
        const draft = checked(PinDraftSchema, body);
        change((k) => {
          if (k.sent.includes(draft.id)) throw new PullError(409, "This comment was sent already.");
          const at = k.drafts.findIndex((d) => d.id === draft.id);
          if (at < 0 && k.drafts.length >= MAX_PIN_DRAFTS) throw new PullError(409, `Send these comments first. Inspa keeps ${MAX_PIN_DRAFTS} at a time.`);
          if (k.drafts[at]?.tried !== undefined) throw locked();
          if (at < 0) k.drafts.push(draft);
          else k.drafts[at] = draft;
        });
      },
      remove(body) {
        const { id } = checked(z.object({ id: PinIdSchema }), body);
        change((k) => {
          k.drafts = k.drafts.filter((d) => d.id !== id);
        });
      },
      verdict(body) {
        const { is } = checked(z.object({ is: VerdictSchema.nullable() }), body);
        const { version } = shown();
        change((k) => {
          if (is && k.verdict?.version === version && k.verdict.tried !== undefined) throw locked();
          if (!is || k.verdict?.is !== is || k.verdict.version !== version) k.verdict = is && { id: randomUUID(), is, version };
        });
      },
      outgoing: async () => (await look()).out,
      async send(body) {
        if (sending.has(file)) throw new PullError(409, "Your comments are being sent already.");
        sending.add(file);
        try {
          await sendAll((body as { digest?: unknown } | null)?.digest);
        } finally {
          sending.delete(file);
          last = undefined;
        }
      },
    },
  };
}

/** GitHub said no, so nothing is there. */
class Refused extends Error {
  constructor(
    readonly status: number,
    /** Only for now: too much at once. */
    readonly slow: boolean,
  ) {
    super(`GitHub answered ${status}`);
  }
}
