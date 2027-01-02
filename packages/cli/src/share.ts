/**
 * Share links on Inspa Cloud (its repo: inspa-cloud, `docs/server.md`): sends a build of the app (core `pages/snapshot.ts`)
 * and gets back a link. Only files Cloud doesn't have yet are sent, so an update of a link is quick.
 */
import { createHash } from "node:crypto";
import { buildSnapshot, SnapshotBuildError, type SnapshotFrame, SnapshotRefusedError } from "@inspa/core";
import type { SharedLink, SharedLinkDetail, SharePage } from "@inspa/protocol";
import { api, CloudError, credentialsPath, readCredentials, type ApiReply, type CloudDeps } from "./cloud-auth.js";
import { projectKey, type ProjectKey, projectName } from "./project-key.js";
import { shareData } from "./share-data.js";
import { mayUseCloud } from "./share-policy.js";
import { keepMade, treeOf } from "./design-link.js";
import { forgetPages, keepPages, withPages } from "./share-pages.js";

/** Its message is a sentence for the person. */
export class ShareError extends Error {
  constructor(
    message: string,
    readonly status = 409,
  ) {
    super(message);
  }
}

export const SIGNED_OUT = "Sign in to Inspa Cloud first.";
export const NOT_ANSWERING = "Couldn't reach Inspa Cloud. Check your internet connection, then try again.";
const SENDING = 6;

/** One call to Cloud as the person signed in on this computer. */
export async function asPerson<T>(deps: CloudDeps, method: string, at: string, body?: unknown): Promise<T> {
  const who = readCredentials(credentialsPath(deps.env));
  if (!who) throw new ShareError(SIGNED_OUT, 401);
  let r: ApiReply;
  try {
    r = await api(deps, who.cloud, method, at, { token: who.token, body, timeoutMs: 30_000 });
  } catch (e) {
    if (e instanceof CloudError) throw new ShareError(NOT_ANSWERING, 502);
    throw e;
  }
  if (r.status === 401) throw new ShareError("You've been signed out of Inspa Cloud. Sign in again.", 401);
  if (r.status >= 400) {
    const said: unknown = r.body?.message;
    throw new ShareError(typeof said === "string" ? said : "Something went wrong in Inspa Cloud. Try again in a minute.", r.status < 500 ? r.status : 502);
  }
  return r.body as T;
}

/** One file of the project at `root`. */
export async function sendFile(deps: CloudDeps, root: string, sha: string, data: Buffer): Promise<void> {
  mayUseCloud(root);
  const who = readCredentials(credentialsPath(deps.env));
  if (!who) throw new ShareError(SIGNED_OUT, 401);
  let said: string | undefined;
  for (let attempt = 0; attempt < 3; attempt++) {
    if (attempt) await new Promise((r) => setTimeout(r, 500 * 2 ** attempt));
    const res = await (deps.fetch ?? fetch)(`${who.cloud}/api/blobs/${sha}`, {
      method: "PUT",
      headers: { authorization: `Bearer ${who.token}`, "content-type": "application/octet-stream" },
      body: new Uint8Array(data),
      signal: AbortSignal.timeout(120_000),
    }).catch(() => undefined);
    if (res?.ok) return;
    const { message } = ((await res?.json().catch(() => undefined)) ?? {}) as { message?: string };
    said = message;
    // A refusal stays one; only a hiccup is worth another try.
    if (res && res.status < 500 && res.status !== 429) break;
  }
  throw new ShareError(said ?? NOT_ANSWERING, 502);
}

/** `byNameOnly` on the ones made before projects of one name were told apart. */
const marked = <T extends SharedLink>(link: T & { project?: string }, { key, name }: ProjectKey): T =>
  link.project === name && key !== name ? { ...link, byNameOnly: true } : link;

/** This project's links, and those under its bare name, which may be another folder's: shown, and said to be. */
export async function readLinks(deps: CloudDeps, root: string): Promise<SharedLink[]> {
  const project = await projectKey(root);
  const lists = await Promise.all(
    [...new Set([project.key, ...project.earlier, project.name])].map((p) =>
      asPerson<{ shares: SharedLink[] }>(deps, "GET", `/api/shares?project=${encodeURIComponent(p)}`),
    ),
  );
  const links = new Map(lists.flatMap((l) => l.shares).map((s) => [s.id, marked(s, project)]));
  return [...links.values()].sort((a, b) => b.updatedAt - a.updatedAt);
}

/** What may still be done to a link once the project allows GitHub only: read it, turn it off, delete it. */
const takesBack = (method: string, link: string, body: unknown) =>
  method === "GET" || (!link.includes("/") && (method === "DELETE" || (method === "PATCH" && JSON.stringify(body) === '{"off":true}')));

/** One link, or its comments (`/comments`, `/comments/<id>`). */
export async function onLink(deps: CloudDeps, root: string, method: string, link: string, body?: unknown): Promise<SharedLinkDetail> {
  if (!takesBack(method, link, body)) mayUseCloud(root);
  const got = await asPerson<SharedLinkDetail>(deps, method, `/api/shares/${link}`, body);
  if (method === "DELETE" && !link.includes("/")) forgetPages(deps.env, link);
  return got?.id ? marked(withPages(deps.env, got), await projectKey(root)) : got;
}

export interface CreateLink {
  pages: SharePage[];
  /** The link this is the next version of. */
  link?: string;
  title?: string;
  password?: string;
  comments?: boolean;
  /** What changed, for the people who open it. */
  note?: string;
  /** What people should look at. */
  about?: string;
}

/** The pages the person picked, as a build takes them. */
export const framesOf = (pages: readonly SharePage[]): SnapshotFrame[] =>
  pages.map(({ route, ...page }) => {
    const url = new URL(route, "http://app");
    return { ...page, route: url.pathname, search: url.search };
  });

export async function createLink(deps: CloudDeps, root: string, opts: CreateLink): Promise<{ link: SharedLinkDetail; leftOut: string[] }> {
  mayUseCloud(root);
  // First: a build takes a while, and is for nothing without a sign-in.
  const { filesOrigin } = await asPerson<{ filesOrigin: string }>(deps, "GET", "/api/me");
  // What the build is made from, for the design's pull request (design-link.ts).
  const tree = await treeOf(root);
  const made = await buildSnapshot({
    root,
    siteUrl: filesOrigin,
    frames: framesOf(opts.pages),
    data: shareData(root),
  }).catch((e: unknown) => {
    if (e instanceof SnapshotBuildError || e instanceof SnapshotRefusedError) throw new ShareError(e.message);
    throw e;
  });
  if (!made.ok) throw new ShareError(made.message);

  const project = await projectKey(root);
  const files = made.files.map((f) => {
    const data = typeof f.data === "string" ? Buffer.from(f.data) : f.data;
    return { path: f.path, data, sha: createHash("sha256").update(data).digest("hex") };
  });
  // The build took a while: the project may have changed its mind.
  mayUseCloud(root);
  const { missing } = await asPerson<{ missing: string[] }>(deps, "POST", "/api/versions", {
    id: made.id,
    kind: made.kind,
    project: project.key,
    title: opts.title ?? projectName(root),
    pages: made.pages,
    files: files.map((f) => ({ path: f.path, sha: f.sha, size: f.data.length })),
  });
  const bySha = new Map(files.map((f) => [f.sha, f.data]));
  const left = [...missing];
  await Promise.all(
    Array.from({ length: SENDING }, async () => {
      for (let sha = left.pop(); sha; sha = left.pop()) await sendFile(deps, root, sha, bySha.get(sha)!);
    }),
  );
  mayUseCloud(root);
  const link = await asPerson<SharedLinkDetail>(deps, "POST", `/api/versions/${made.id}/publish`, {
    share: opts.link,
    title: opts.title,
    password: opts.password,
    comments: opts.comments,
    note: opts.note,
    about: opts.about,
  });
  keepPages(deps.env, link, opts.pages);
  keepMade(deps.env, link, root, tree);
  return { link: marked(withPages(deps.env, link), project), leftOut: made.leftOut };
}
