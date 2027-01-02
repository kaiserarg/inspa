/**
 * The open design's pull request, when someone else works on it too (core `session/pull-news.ts`):
 *
 * - `GET /api/session/pull`: whether it has newer commits, or is merged or closed. Asks GitHub each time.
 * - `POST /api/session/pull/get`: bring them in under the design's own changes. 409 with the pages when both changed
 *   the same lines; nothing is changed then.
 */
import type { IncomingMessage, ServerResponse } from "node:http";
import * as core from "@inspa/core";
import type { PullNews } from "@inspa/protocol";
import { sendJson } from "./http.js";
import type { OpenedFrom } from "./opened-from.js";
import type { ActionResult } from "./session-state.js";

export const PULL_PATH = "/api/session/pull";

/** The pull request a design is part of: its own once it was sent, else the one the project was opened from. */
function pullOf(s: core.Session, opened: OpenedFrom | null): { url: string; number: number; branch?: core.PullBranch } | undefined {
  const sent = s.handoff;
  if (sent && !sent.prUrl) return undefined;
  const url = sent?.prUrl ?? opened?.url;
  if (!url) return undefined;
  const number = Number(/\/(\d+)\/?$/.exec(url)?.[1] ?? 0);
  if (sent && url !== opened?.url) return { url, number, branch: { remote: "origin", ref: `refs/heads/${sent.branch}`, branch: sent.branch } };
  const to = opened!.existingPr;
  const ref = to ? `refs/heads/${to.branch}` : opened!.fork && opened!.number ? `refs/pull/${opened!.number}/head` : undefined;
  return {
    url,
    number,
    ...(ref ? { branch: { remote: to?.pushTo ?? "origin", ref, opened: opened!.head ? { head: opened!.head } : {} } } : {}),
  };
}

export function createPullNews(o: {
  session: () => core.Session | undefined;
  opened: () => Promise<OpenedFrom | null>;
  /** What GitHub says of it now; open when it can't be asked. */
  state: (url: string) => Promise<core.PullRequestState["state"]>;
  /** Runs through the design's History, which holds other changes off meanwhile. */
  act: (take: () => Promise<string[]>) => Promise<ActionResult>;
  /** It is being sent. */
  sending: (s: core.Session) => boolean;
  run: core.CommandRunner;
}) {
  async function news(): Promise<PullNews> {
    const s = o.session();
    const pull = s && pullOf(s, await o.opened());
    if (!s || !pull) return { pull: null };
    const about = { number: pull.number, url: pull.url, unsent: s.cur > 0 && s.checkpoints[s.cur]!.sha !== s.handoff?.sha };
    const state = await o.state(pull.url);
    if (state !== "open") return { pull: { ...about, state } };
    const got = pull.branch && (await core.pullNews(s, pull.branch, o.run));
    if (!got) return { pull: null };
    return { pull: { ...about, state: got.state, ...(got.state === "newer" ? { commits: got.commits } : {}) } };
  }

  const refuse = (res: ServerResponse, reason: string, error: string, more: object = {}) => sendJson(res, 409, { ok: false, reason, error, ...more });

  async function get(res: ServerResponse): Promise<void> {
    const s = o.session();
    const pull = s && pullOf(s, await o.opened());
    if (!s || !pull?.branch) return refuse(res, "no-pull", "This design has no pull request.");
    const name = `Pull request ${pull.number}`;
    if (o.sending(s)) return refuse(res, "busy", "This design is being sent. Wait for it to finish, then try again.");
    const state = await o.state(pull.url);
    if (state !== "open") return refuse(res, "over", `${name} was ${state}. Make a new one.`);
    const branch = pull.branch;
    let clash: core.PullConflictError | undefined;
    let none: string | undefined;
    const { status, body } = await o.act(async () => {
      const got = await core.pullNews(s, branch, o.run);
      if (got?.state !== "newer") {
        if (got?.state === "current") return [];
        none = got
          ? `${name} changed in a way that doesn't fit this design. Make a new one.`
          : "Couldn't reach GitHub. Check your internet connection, then try again.";
        return [];
      }
      return core.takePull(s, got, branch, o.run).catch((e: unknown) => {
        if (e instanceof core.PullConflictError) clash = e;
        throw e;
      });
    });
    if (none) return refuse(res, "no-news", none);
    if (clash)
      return refuse(res, "conflict", `${name} and this design changed the same lines, so nothing was changed.`, {
        files: clash.files,
        pages: await core.clashPages(s, clash.files),
      });
    if (status !== 200) return sendJson(res, status, body);
    sendJson(res, 200, { ok: true, files: body.files });
  }

  return {
    async handle(req: IncomingMessage, res: ServerResponse, path: string): Promise<boolean> {
      if (path === PULL_PATH && req.method === "GET") sendJson(res, 200, await news());
      else if (path === `${PULL_PATH}/get` && req.method === "POST") await get(res);
      else return false;
      return true;
    },
  };
}
