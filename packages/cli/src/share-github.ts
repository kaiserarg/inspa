/**
 * Share without Inspa Cloud (protocol `commands/share-github.ts`): the open design's pages go into the project's own
 * GitHub repository beside the design's pull request (core `pages/review-github.ts`), and the link is the website's page
 * that opens that pull request in Inspa. The address says which pull request, so every version has the same one.
 */
import { execFile } from "node:child_process";
import type { IncomingMessage, ServerResponse } from "node:http";
import * as core from "@inspa/core";
import { type GithubShare, removeGithubShareCommand, type SendGithubShare, sendGithubShareCommand } from "@inspa/protocol";
import type { Env } from "./config-dir.js";
import { BadJsonError, BodyTooLargeError, bodyErrorStatus, readJsonBody, sendJson } from "./http.js";
import { projectName } from "./project-key.js";
import { framesOf, ShareError } from "./share.js";
import { shareData } from "./share-data.js";
import { keepOnGithub, keptOnGithub } from "./share-place.js";

export const GITHUB_LINK_PATH = "/api/session/github-link";
/** Where site/build.mjs says the website is. A link names a repository, so it only ever goes to an address of ours. */
const OPEN_PAGE = "https://kaiserarg.github.io/inspa/open.html";

const SIGN_IN = "Sign in to GitHub first: in Settings, open LLM connectors and GitHub.";
const ELSEWHERE = "This project isn't on GitHub but somewhere else, so its designs can't be kept there.";
const CHANGED = "This design's pull request has changed, so nothing was done. Check it, then try again.";

/** The repository and number in a pull request's address on GitHub. */
function pullRequestAt(url: string): { repo: string; number: number } | undefined {
  const [, repo, number] = /^https:\/\/github\.com\/([\w.-]+\/[\w.-]+)\/pull\/(\d+)/.exec(url) ?? [];
  return repo ? { repo, number: Number(number) } : undefined;
}

/** The page opens only what the app's own link takes (site/src/open-link.js); undefined for another name. */
export function openAddress(repo: string, pullRequest: number): string | undefined {
  const fine = /^(?!-)(?!.*--.*\/)[A-Za-z0-9-]{1,39}(?<!-)\/(?![.-])[\w.-]{1,100}(?<!\.git)$/.test(repo);
  return fine && pullRequest < 1e9 ? `${OPEN_PAGE}#${repo}/pull/${pullRequest}` : undefined;
}

const git = (cwd: string, ...args: string[]) =>
  new Promise<string>((done) => execFile("git", args, { cwd, windowsHide: true, timeout: 5000 }, (e, out) => done(e ? "" : out.trim())));

/** The sentence for the person; undefined for what nobody expected. */
function sentence(e: unknown): string | undefined {
  if (e instanceof core.ReviewGithubError) return e.problem === "sign-in" ? SIGN_IN : e.message;
  const known = [ShareError, core.ReviewPackageError, core.ExportError, core.SnapshotBuildError, core.SnapshotRefusedError];
  return known.some((kind) => e instanceof kind) ? (e as Error).message : undefined;
}

export function createGithubShare(o: {
  root: string;
  env?: Env | undefined;
  run: core.CommandRunner;
  session: () => core.Session | undefined;
  /** The pull request the project was opened from, when the design's changes go on it. */
  openedFrom: () => Promise<string | undefined>;
  prReader: core.PrReader | null;
}) {
  const { root, env, run } = o;
  let busy = false;

  /** The design's own pull request, else the one it was opened from. */
  async function pullRequest(): Promise<GithubShare["pr"]> {
    const s = o.session();
    if (!s) return null;
    const { status, pr } = await core.sessionStatus(s, o.prReader);
    if (pr?.url) return { number: pr.number, url: pr.url, open: status !== "shipped" && status !== "closed" };
    const url = await o.openedFrom();
    const number = url && pullRequestAt(url)?.number;
    if (!number) return null;
    const now = await o.prReader?.(root, url);
    return { number, url, open: !now || now.state === "open" };
  }

  async function share(): Promise<GithubShare> {
    const none: GithubShare = { to: null, problem: null, pr: null, link: null };
    let to: core.ReviewDestination;
    try {
      to = await core.reviewDestination({ root }, run);
    } catch (e) {
      if (!(e instanceof core.ReviewGithubError) || e.problem !== "no-remote") throw e;
      return (await git(root, "config", "--get", "remote.origin.url")) ? { ...none, problem: ELSEWHERE } : none;
    }
    const pr = await pullRequest();
    if (!pr) return { ...none, to };
    const at = pullRequestAt(pr.url);
    if (at?.repo.toLowerCase() !== to.repo.toLowerCase())
      return {
        ...none,
        to,
        problem: `This design's pull request is in ${at?.repo ?? "another place"}, and the project is in ${to.repo}. A design is kept beside its pull request.`,
      };
    const url = openAddress(to.repo, pr.number);
    if (!url) return { ...none, to, problem: `Inspa can't make a link to a repository called ${to.repo}.` };
    const link = keptOnGithub(env, to.repo, pr.number);
    return { to, problem: null, pr, link: link && { ...link, url } };
  }

  /** The pull request and repository as they are now, when they are still what the person was shown. */
  async function agreed(number: number) {
    const now = await share();
    if (now.problem) throw new ShareError(now.problem);
    if (!now.to || now.pr?.number !== number) throw new ShareError(CHANGED);
    return { to: now.to, pr: now.pr };
  }

  /**
   * The pull request's newest commit, when it is the design as it is here: everything in the design was sent, and nobody
   * pushed since. Undefined otherwise, and when that can't be known.
   */
  async function headHere(url: string): Promise<string | undefined> {
    const s = o.session();
    if (!s) return undefined;
    const h = s.handoff;
    const own = h?.prUrl === url;
    if (own ? s.checkpoints[s.cur]?.sha !== h.sha || h.left?.length : s.cur !== 0) return undefined;
    const [asked, here] = await Promise.all([
      run("gh", ["pr", "view", url, "--json", "headRefOid"], { cwd: root }),
      git(root, "rev-parse", "--verify", "--quiet", own ? `refs/heads/${h.branch}` : "HEAD"),
    ]);
    try {
      const { headRefOid } = JSON.parse(asked.stdout) as { headRefOid?: unknown };
      return asked.code === 0 && here && headRefOid === here ? here : undefined;
    } catch {
      return undefined;
    }
  }

  async function send(asked: SendGithubShare): Promise<{ share: GithubShare; leftOut: string[] }> {
    const { to, pr } = await agreed(asked.pullRequest);
    if (!pr.open) throw new ShareError(`Pull request ${pr.number} is closed. Create a new one first.`);
    if (to.repo !== asked.to.repo || to.visibility !== asked.to.visibility) throw new core.ReviewGithubError("changed");
    // First, as a build takes a while: it also says whether GitHub lets this person in. The next version goes on from
    // what is there, which may be from another computer.
    const before = await core.fetchReview({ from: { root }, pullRequest: pr.number, run }).catch((e: unknown) => {
      // What can't be read is replaced, except for what a newer Inspa made.
      if (e instanceof core.ReviewPackageError && e.problem !== "newer") return null;
      throw e;
    });
    const head = await headHere(pr.url);
    const made = await core.writeReviewPackage({
      root,
      frames: framesOf(asked.pages),
      data: shareData(root),
      id: before?.manifest.id ?? core.newSnapshotId(),
      version: (before?.manifest.version ?? 0) + 1,
      title: asked.title ?? projectName(root),
      by: (await git(root, "config", "user.name")).slice(0, 200) || "Someone on your team",
      ...(asked.note ? { note: asked.note } : {}),
      // Still so after the build, which takes a while.
      ...(head ? { head: async () => ((await headHere(pr.url)) === head ? head : undefined) } : {}),
    });
    if (!made.ok) throw new ShareError(made.message);
    // It looks once more at who can see it there: a build takes long enough for that to change.
    await core.sendReview({ root, to: { repo: asked.to.repo, visibility: asked.to.visibility }, pullRequest: pr.number, data: made.data, run });
    const link = {
      url: openAddress(to.repo, pr.number)!,
      version: made.manifest.version,
      updatedAt: Date.parse(made.manifest.at),
      pages: asked.pages.map(({ name, route }) => ({ name, route })),
    };
    keepOnGithub(env, to.repo, pr.number, link);
    return { share: { to, problem: null, pr, link }, leftOut: made.leftOut };
  }

  async function remove(number: number): Promise<GithubShare> {
    const { to, pr } = await agreed(number);
    await core.removeReview({ root, pullRequest: number, run });
    keepOnGithub(env, to.repo, number, null);
    return { to, problem: null, pr, link: null };
  }

  /** One at a time: two at once would both be the same version. */
  async function alone<T>(work: () => Promise<T>): Promise<T> {
    if (busy) throw new ShareError("This design is already being sent. Wait for it to finish, then try again.");
    busy = true;
    try {
      return await work();
    } finally {
      busy = false;
    }
  }

  async function answer(req: IncomingMessage): Promise<unknown> {
    if (req.method === "GET") return share();
    const body = await readJsonBody(req, { maxBytes: 200_000, empty: {} });
    if (req.method === "POST") {
      const asked = sendGithubShareCommand.request.parse(body);
      return alone(() => send(asked));
    }
    const { pullRequest } = removeGithubShareCommand.request.parse(body);
    return alone(() => remove(pullRequest));
  }

  return {
    async handle(req: IncomingMessage, res: ServerResponse, path: string): Promise<boolean> {
      if (path !== GITHUB_LINK_PATH || !["GET", "POST", "DELETE"].includes(req.method ?? "")) return false;
      try {
        sendJson(res, 200, await answer(req));
      } catch (e) {
        const said = sentence(e);
        if (said) sendJson(res, e instanceof ShareError ? e.status : 409, { error: said });
        else if (e instanceof BodyTooLargeError || e instanceof BadJsonError || (e as Error).name === "ZodError")
          sendJson(res, bodyErrorStatus(e), { error: "Inspa couldn't read that request." });
        else {
          console.error("Share with GitHub failed:", (e as Error).message);
          sendJson(res, 500, { error: "Sharing didn't work. Try again." });
        }
      }
      return true;
    },
  };
}
