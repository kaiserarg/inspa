/**
 * Open a pull request's branch (#1668); the work is ../pull-request.ts, the screen with the confirmation is
 * packages/ui/src/launcher/screens/open-pull/.
 *
 * - `POST /api/launcher/pull/describe {host, owner, repo, pr?, branch?, headRepo?, headSha?}` answers what the
 *   confirmation shows: the pull request as GitHub has it (title, author, fork, branch, newest commit, `moved`,
 *   `canPush`), the clone it would use (`local: {path, dirty} | null`, else `cloneTo`), the folder of its own it
 *   would get (`worktree`), `trusted`, and which `warning` to show (`short` only for a trusted repository whose
 *   pull request GitHub confirmed is not from a fork; `full` whenever GitHub could not be asked). It clones,
 *   fetches, installs and runs nothing. `design`: its built pages are kept beside it, so it can be reviewed.
 * - `POST /api/launcher/pull/review {...same}` gets those pages, and nothing of the project, and answers
 *   `{ url, title }`: where they are open in reviewer mode (../pull-review.ts), for a tab of the window.
 *   `GET` answers `{ open }`, the addresses that still answer, and `DELETE {url}` closes one.
 * - `POST /api/launcher/pull/prepare {...same, confirmedSha?, mode?: "worktree" | "checkout"}` does it, after the
 *   person confirmed: one JSON object per line, `{ phase, text, percent? }` ending with
 *   `{ phase: "done", path, sha, moved, notes? }` or `{ phase: "failed", message }`. `confirmedSha` is the commit
 *   the confirmation showed: when what was downloaded is another commit, `notes` says so, and the page shows the
 *   notes before it opens `path` with the usual steps (install, env, dev server, editor). It deletes no folder:
 *   something else at the pull request's folder is a `failed` step that names it. A download is stopped with the
 *   existing `DELETE /api/launcher/clone {fullName}`.
 * - `POST /api/launcher/pull/trust {owner, repo, trusted}`: "Trust this repository", per repository, only
 *   when the person chose it. Answers `{ trusted }`.
 *
 * Every refusal is `{ error: <plain words> }` with a status. The request is checked field by field
 * (`parsePullLink`): a request cannot name a folder, a command, a flag, an env value or a token.
 */
import type { ServerResponse } from "node:http";
import type { Reviewer } from "../../reviewer/server.js";
import type { CloneRun } from "../clone.js";
import { projectsRoot } from "../clone.js";
import { githubEndpoints } from "../github-auth.js";
import { describePull, parsePullLink, preparePull, PullError, readPull, setTrusted, trustedPath, type PullStep } from "../pull-request.js";
import { openReview, reviewCommit } from "../pull-review.js";
import { recentsPath } from "../recents.js";
import type { LauncherContext, LauncherRoute } from "../server.js";
import { githubAuthOf, routes as githubRoutes } from "./github.js";
import { RECENTS_FILE_KEY } from "./recents.js";
import { launcherUiDir } from "./ui.js";

/** Tests point the trust list somewhere else with `launcher.state.set("pull.trustFile", path)`. */
export const TRUST_FILE_KEY = "pull.trustFile";

const recentsFile = (launcher: LauncherContext) => (launcher.state.get(RECENTS_FILE_KEY) as string | undefined) ?? recentsPath();
const trustFile = (launcher: LauncherContext) => (launcher.state.get(TRUST_FILE_KEY) as string | undefined) ?? trustedPath();

function github(launcher: LauncherContext): { api: string | null; token: string | null } {
  let token: string | null;
  try {
    token = githubAuthOf(launcher).token();
  } catch {
    token = null;
  }
  return { api: githubEndpoints()?.api ?? null, token };
}

/** The clone runs routes/repos.ts keeps, so its Cancel (`DELETE /api/launcher/clone`) stops a download started here. */
function clonesOf(launcher: LauncherContext): Map<string, CloneRun> {
  let runs = launcher.state.get("clone") as Map<string, CloneRun> | undefined;
  if (!runs) {
    runs = new Map();
    launcher.state.set("clone", runs);
    const made = runs;
    launcher.onClose(async () => void (await Promise.all([...made.values()].map((run) => run.cancel()))));
  }
  return runs;
}

/** The designs that are open in reviewer mode, by address. */
function reviewsOf(launcher: LauncherContext): Map<string, Reviewer> {
  let open = launcher.state.get("pull.reviews") as Map<string, Reviewer> | undefined;
  if (!open) {
    const made = (open = new Map<string, Reviewer>());
    launcher.state.set("pull.reviews", made);
    launcher.onClose(async () => void (await Promise.all([...made.values()].map((r) => r.close()))));
  }
  return open;
}

function write(res: ServerResponse, step: PullStep): void {
  if (!res.headersSent) res.writeHead(200, { "content-type": "application/x-ndjson; charset=utf-8", "cache-control": "no-store", "x-accel-buffering": "no" });
  res.write(`${JSON.stringify(step)}\n`);
}

export const routes: LauncherRoute[] = [
  {
    method: "POST",
    path: "/api/launcher/pull/describe",
    async handle({ json, launcher }) {
      const link = parsePullLink(await json());
      const deps = github(launcher);
      const body = await describePull(link, { ...deps, recentsFile: recentsFile(launcher), root: projectsRoot(), trustFile: trustFile(launcher) });
      // When only this question fails, Review is there and says why: without it, all that is left runs the project.
      const design =
        body.checked &&
        (await reviewCommit(link, deps).then(
          (commit) => commit !== null,
          () => true,
        ));
      return { body: { ...body, design } };
    },
  },
  {
    method: "POST",
    path: "/api/launcher/pull/review",
    async handle({ json, res, launcher }) {
      const link = parsePullLink(await json());
      const left = new AbortController();
      res.once("close", () => left.abort());
      const { reviewer, title } = await openReview(link, {
        github: () => github(launcher),
        signIn: async (method) =>
          (await githubRoutes.find((r) => r.path.endsWith("/login") && r.method === method)?.handle({ launcher })) ?? { status: 405, body: {} },
        uiDir: launcherUiDir(),
        framedBy: launcher.port,
        left: left.signal,
      });
      // Nobody waits for it any more.
      if (left.signal.aborted) return void (await reviewer.close());
      reviewsOf(launcher).set(reviewer.url, reviewer);
      return { body: { url: reviewer.url, title } };
    },
  },
  {
    method: "GET",
    path: "/api/launcher/pull/review",
    handle: ({ launcher }) => ({ body: { open: [...reviewsOf(launcher).keys()] } }),
  },
  {
    method: "DELETE",
    path: "/api/launcher/pull/review",
    async handle({ json, launcher }) {
      const { url } = (await json()) as { url?: unknown };
      if (typeof url !== "string") throw new PullError(400, 'Send the address as "url".');
      const open = reviewsOf(launcher);
      const reviewer = open.get(url);
      open.delete(url);
      await reviewer?.close();
      return { body: { closed: !!reviewer } };
    },
  },
  {
    method: "POST",
    path: "/api/launcher/pull/prepare",
    async handle({ json, res, launcher }) {
      const body = (await json()) as Record<string, unknown>;
      const link = parsePullLink(body);
      const mode = body.mode === undefined || body.mode === "worktree" ? "worktree" : body.mode === "checkout" ? "checkout" : null;
      if (!mode) throw new PullError(400, 'Send "mode" as "worktree" or "checkout".');
      const { api, token } = github(launcher);
      // GitHub is asked again here: what was confirmed is checked against GitHub, not taken from the page.
      const info = await readPull(link, { api, token });
      await preparePull({
        link,
        info,
        mode,
        token,
        recentsFile: recentsFile(launcher),
        root: projectsRoot(),
        clones: clonesOf(launcher),
        onStep: (step) => write(res, step),
      });
      res.end();
    },
  },
  {
    method: "POST",
    path: "/api/launcher/pull/trust",
    async handle({ json, launcher }) {
      const body = (await json()) as Record<string, unknown>;
      if (typeof body.trusted !== "boolean") throw new PullError(400, 'Send "trusted" as true or false.');
      const link = parsePullLink({ ...body, pr: body.pr ?? 1 });
      setTrusted(trustFile(launcher), link, body.trusted);
      return { body: { trusted: body.trusted } };
    },
  },
];
