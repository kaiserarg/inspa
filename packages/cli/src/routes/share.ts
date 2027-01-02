/**
 * Share (protocol `commands/share.ts`): signing in to Inspa Cloud, putting the app at a link, and the comments people
 * leave there. The token stays in this process; the editor only hears who is signed in.
 */
import type { IncomingMessage } from "node:http";
import { snapshotKindOf } from "@inspa/core";
import {
  answerCommentCommand,
  changeLinkCommand,
  chooseDesignLinkCommand,
  createLinkCommand,
  resolveCommentCommand,
  sharePlaceCommand,
  shareSignInCommand,
  type ShareState,
} from "@inspa/protocol";
import type { CloudDeps } from "../cloud-auth.js";
import { changeSignIn, signInState } from "../cloud-sign-in.js";
import { chooseLink, designLink, linkChoice } from "../design-link.js";
import { BadJsonError, BodyTooLargeError, bodyErrorStatus, readJsonBody, sendJson } from "../http.js";
import { projectName } from "../project-key.js";
import { choosePlace, sharePlace } from "../share-place.js";
import { githubOnly, mayUseCloud, SharePolicyError } from "../share-policy.js";
import { createLink, onLink, readLinks, ShareError } from "../share.js";
import { reply, type RouteFactory } from "./types.js";

async function stateOf(deps: CloudDeps, root: string): Promise<ShareState> {
  const place = await sharePlace(deps.env, root);
  const only = githubOnly(root);
  const state: ShareState = {
    ...(place ? { place } : {}),
    ...(only ? { githubOnly: only.why } : {}),
    project: projectName(root),
    buildsWithData: ["next", "react-router", "tanstack-start"].includes(snapshotKindOf(root)),
    account: null,
    waiting: null,
    problem: null,
    links: [],
  };
  // Cloud isn't asked anything, not even for the links from before. A project that leaves no choice still lists those, so
  // that they can be turned off.
  if (place === "github" && !only) return state;
  const signedIn = await signInState(deps);
  Object.assign(state, signedIn);
  if (!signedIn.account) return state;
  try {
    return { ...state, links: await readLinks(deps, root) };
  } catch (e) {
    if (!(e instanceof ShareError)) throw e;
    return { ...state, problem: e.message, ...(e.status === 401 ? { account: null } : {}) };
  }
}

export const createShareRoutes = shareRoutes();

export function shareRoutes(deps: CloudDeps = {}): RouteFactory {
  return ({ projectRoot: root }) => {
    const answer = async (req: IncomingMessage, path: string): Promise<unknown> => {
      const read = () => readJsonBody(req, { maxBytes: 200_000, empty: {} });
      if (path === "/api/share" && req.method === "GET") return stateOf(deps, root!);
      if (path === "/api/share/place" && req.method === "POST") {
        const { place } = sharePlaceCommand.request.parse(await read());
        if (place === "cloud") mayUseCloud(root!);
        // A sign-in that still waits is for nothing now.
        if (place === "github") await changeSignIn(deps, "cancel");
        await choosePlace(deps.env, root!, place);
        return stateOf(deps, root!);
      }
      if (path === "/api/share/sign-in" && req.method === "POST") {
        await changeSignIn(deps, shareSignInCommand.request.parse(await read()).action);
        return stateOf(deps, root!);
      }
      if (path === "/api/share/design-link" && req.method === "GET") {
        // Cloud not answering only means there is no link to offer.
        const link = await designLink(deps, root!).catch((e: unknown) => {
          if (e instanceof ShareError) return null;
          throw e;
        });
        return { link, add: await linkChoice(deps, root!) };
      }
      if (path === "/api/share/design-link" && req.method === "POST") {
        await chooseLink(deps, root!, chooseDesignLinkCommand.request.parse(await read()).add);
        return { ok: true };
      }
      if (path === "/api/share/links" && req.method === "POST") {
        const asked = createLinkCommand.request.parse(await read());
        mayUseCloud(root!);
        // Another window may still show what was chosen before.
        if ((await sharePlace(deps.env, root!)) === "github")
          throw new ShareError("This project's designs are kept in its GitHub, so nothing was sent. To use Inspa Cloud, choose it under Share.");
        return createLink(deps, root!, asked);
      }
      if (!path.startsWith("/api/share/links/")) return undefined;
      const m = /^([a-z2-7]{8,40})(\/comments(?:\/(\w{1,40}))?)?$/.exec(path.slice("/api/share/links/".length));
      if (!m) return undefined;
      const [, id, comments, comment] = m;
      const on = (body?: unknown) => onLink(deps, root!, req.method!, `${id}${comments ?? ""}`, body);
      if (comment) return req.method === "PATCH" ? on(resolveCommentCommand.request.parse(await read())) : undefined;
      if (comments) return req.method === "POST" ? on(answerCommentCommand.request.parse(await read())) : undefined;
      if (req.method === "GET") return on();
      if (req.method === "PATCH") return on(changeLinkCommand.request.parse(await read()));
      if (req.method === "DELETE") {
        await on();
        return { ok: true };
      }
      return undefined;
    };
    return (req, res, path) => {
      if (path !== "/api/share" && !path.startsWith("/api/share/")) return false;
      if (!root) return reply(res, { error: "no project root" }, 404);
      answer(req, path).then(
        (body) => (body === undefined ? sendJson(res, 404, { error: "not found" }) : sendJson(res, 200, body)),
        (e: unknown) => {
          if (e instanceof ShareError || e instanceof SharePolicyError) return sendJson(res, e.status, { error: e.message });
          if (e instanceof BodyTooLargeError || e instanceof BadJsonError || (e as Error).name === "ZodError")
            return sendJson(res, bodyErrorStatus(e), { error: "Inspa couldn't read that request." });
          console.error("Share failed:", (e as Error).message);
          sendJson(res, 500, { error: "Sharing didn't work. Try again." });
        },
      );
      return true;
    };
  };
}
