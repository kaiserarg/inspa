/**
 * Looking at a design that is kept beside a pull request (core `pages/review-github.ts` puts it there), without the
 * project: only the design's built pages are downloaded, and they open in reviewer mode (../reviewer/server.ts).
 *
 * GitHub's API gives them as one zip, so this needs no git: whoever reviews may have nothing but Inspa. Signed out it
 * works for a public repository, and otherwise with Inspa's own GitHub sign-in, as the pull request itself is read.
 */
import { MAX_REVIEW_PACKAGE, readReviewArchive, type ReviewPackage, ReviewPackageError, reviewRef } from "@inspa/core";
import { type ReviewComments, type Reviewer, startReviewer } from "../reviewer/server.js";
import { pullComments } from "./pull-comments.js";
import { askGithub, type GithubDeps, PullError, type PullLink } from "./pull-request.js";

const ANSWER_MS = 15_000;
const DOWNLOAD_MS = 10 * 60_000;
/** How long an answer about a newer version counts. Signed out, GitHub takes 60 questions an hour. */
const FRESH_MS = { signedIn: 5_000, signedOut: 120_000 };

async function ask(link: PullLink, path: string, deps: GithubDeps, signal: AbortSignal): Promise<Response> {
  const offline = () => new PullError(502, "Can't reach GitHub. Check your internet connection, then try again.");
  if (!deps.api) throw offline();
  return askGithub(link, path, deps, signal).catch(() => {
    throw offline();
  });
}

/** What is wrong with an answer that isn't the one wanted. */
function refused({ status }: Response): PullError {
  return [401, 403, 404].includes(status)
    ? new PullError(403, "GitHub didn't let Inspa get this design. Open its link again to see why.")
    : new PullError(502, "GitHub couldn't send this design just now. Try again in a few minutes.");
}

/** The commit that has the pull request's design; null when there is none. */
export async function reviewCommit(link: PullLink, deps: GithubDeps): Promise<string | null> {
  if (link.pr === undefined) return null;
  const res = await ask(link, `/git/ref/${reviewRef(link.pr).replace("refs/", "")}`, deps, AbortSignal.timeout(ANSWER_MS));
  if (res.status === 404) return null;
  if (!res.ok) throw refused(res);
  const { object } = ((await res.json().catch(() => null)) ?? {}) as { object?: { sha?: unknown } };
  if (typeof object?.sha !== "string" || !/^[0-9a-f]{40}$/.test(object.sha)) throw new PullError(502, "GitHub gave an answer Inspa did not understand.");
  return object.sha;
}

/** The design in that commit, held to the rules of a package. */
export async function downloadReview(link: PullLink, commit: string, deps: GithubDeps, left?: AbortSignal): Promise<ReviewPackage> {
  const signal = AbortSignal.any([AbortSignal.timeout(DOWNLOAD_MS), ...(left ? [left] : [])]);
  const res = await ask(link, `/zipball/${commit}`, deps, signal);
  if (!res.ok || !res.body) throw refused(res);
  const parts: Uint8Array[] = [];
  let size = 0;
  try {
    for await (const part of res.body) {
      parts.push(part);
      // Too large already: what is read below says so.
      if ((size += part.length) > MAX_REVIEW_PACKAGE) break;
    }
  } catch {
    throw new PullError(502, "The download was interrupted. Try again.");
  }
  return readReviewArchive(Buffer.concat(parts)).catch((e: unknown) => {
    throw e instanceof ReviewPackageError ? new PullError(422, e.message) : e;
  });
}

export interface OpenReviewOptions {
  /** Asked each time, as somebody may sign in or out meanwhile. */
  github: () => GithubDeps;
  uiDir: string;
  signIn: ReviewComments["signIn"];
  /** Inspa's settings folder, where comments are kept until they are sent. */
  folder?: string;
  /** The launcher's port. */
  framedBy: number;
  /** Aborted when nobody waits for it any more. */
  left?: AbortSignal;
  now?: () => number;
}

/** Gets the design and serves it, until it is closed. Throws {@link PullError}. */
export async function openReview(
  link: PullLink,
  { github, signIn, folder, uiDir, framedBy, left, now = Date.now }: OpenReviewOptions,
): Promise<{ reviewer: Reviewer; title: string }> {
  let commit = "";
  let last = { commit: "", at: 0 };
  let shown: { version: number; head: string | null } = { version: 0, head: null };
  const get = async (signal?: AbortSignal) => {
    const newest = await reviewCommit(link, github());
    if (!newest) throw new PullError(404, "This design isn't in the repository any more. Ask the person who sent you the link.");
    const design = await downloadReview(link, newest, github(), signal);
    commit = newest;
    shown = { version: design.manifest.version, head: design.manifest.head ?? null };
    last = { commit, at: now() };
    return design;
  };
  const newer = async () => {
    const deps = github();
    if (now() - last.at > (deps.token ? FRESH_MS.signedIn : FRESH_MS.signedOut)) {
      // One that was deleted, or a GitHub that can't be asked, is no newer version.
      const there = await reviewCommit(link, deps).catch(() => null);
      last = { commit: there ?? commit, at: now() };
    }
    return last.commit !== commit;
  };
  const design = await get(left);
  const comments =
    link.pr === undefined
      ? undefined
      : pullComments({ link: { ...link, pr: link.pr }, github, shown: () => shown, newer, signIn, ...(folder ? { folder } : {}), now });
  const reviewer = await startReviewer({ design, uiDir, port: 0, framedBy, source: { newer, get: () => get() }, comments });
  return { reviewer, title: design.manifest.title };
}
