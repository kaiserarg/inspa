/**
 * Serves one review package to look around in (`inspa review`): the reviewer's page, and the design's built pages.
 *
 * The design may be written by a stranger, so its code is kept away from everything else:
 *
 * - **An origin of its own.** One server answers under two names. `127.0.0.1` has the reviewer's page and nothing of the
 *   design. `<random>.localhost` has the design's files and nothing of Inspa's. A name, and not just a port, because
 *   cookies are shared between ports. It is new each time, so two designs never share storage either.
 * - **A sandboxed frame** (@inspa/editor, reviewer/DesignFrame.tsx): no new tabs, no dialogs, and it can't move the tab.
 * - **A Content-Security-Policy on both.** The design's own lets it talk to its own files only, so not to Inspa on
 *   another port. The reviewer's page lets its frames show this design only, so a page can't go to Inspa's address.
 * - **No service worker of the design's.** It could answer an address with a page it made up, which has no policy.
 *   Sample data needs one, so under that one's address Inspa answers with its own, never with what the file has there.
 *
 * Both names answer GET, from memory and from the built @inspa/ui. A design that came from somewhere has more, which only
 * the reviewer's page may ask for: its newest version ({@link DesignSource}), which then takes the place of the one
 * shown, under a new name; and the comments on it ({@link ReviewComments}).
 */
import { createReadStream, existsSync, readFileSync, statSync } from "node:fs";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { DATA_WORKER_FILE, newSnapshotId, type ReviewPackage, reviewPackagePath } from "@inspa/core";
import { allowedHosts, checkRequest, newSessionToken } from "../guard.js";
import { readJsonBody } from "../http.js";
import { builtDataWorker } from "../proxy/data-worker.js";
import { TYPES } from "../static/server.js";
import { designFiles } from "./files.js";
import { PAGE_SCRIPT } from "./page-script.js";

export const REVIEWER_PAGE = "reviewer.html";
/** What the reviewer's page reads about the design. */
export const DESIGN_JSON = "/design.json";
/** GET: `{ newer }`, for the version whose host is in `?shown=`. POST: get that one and show it; the page then loads again. */
export const NEWEST = "/newest";

/** The comments on the design: GET has them all, and a POST to a path under it does something with them. */
export const COMMENTS = "/comments";
/** Signing in where the comments go: POST starts it, GET says how it stands, DELETE stops it. */
export const SIGN_IN = "/sign-in";
const MAX_BODY = 64 * 1024;

const LOCAL = (port: number) => `http://127.0.0.1:${port} http://localhost:${port}`;

const SELF_ONLY = ["default-src 'self'", "style-src 'self' 'unsafe-inline'", "img-src 'self' data:", "font-src 'self' data:"];
const reviewerCsp = (design: string, framedBy?: number) =>
  [
    ...SELF_ONLY,
    // The page asks once whether this browser finds the design's address.
    `connect-src 'self' ${design}`,
    `frame-src ${design}`,
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
    `frame-ancestors ${framedBy ? LOCAL(framedBy) : "'none'"}`,
  ].join("; ");

/** Fonts, pictures and scripts from the web load, as in any page; `http:` is left out, which is where Inspa answers. */
const designCsp = (port: number, framedBy?: number) =>
  [
    "default-src 'self' https: data: blob: 'unsafe-inline' 'unsafe-eval'",
    "connect-src 'self' data: blob:",
    "worker-src 'self' blob:",
    "frame-src 'self' https: data: blob:",
    "object-src 'none'",
    "form-action 'self'",
    // The design's own pages may frame each other. The reviewer's third name, `[::1]`, is none a policy can hold.
    `frame-ancestors 'self' ${LOCAL(port)}${framedBy ? ` ${LOCAL(framedBy)}` : ""}`,
  ].join("; ");

export function withFirst(html: string): string {
  const head = /<head(?:\s[^>]*)?>/i.exec(html);
  return head ? html.slice(0, head.index + head[0].length) + PAGE_SCRIPT + html.slice(head.index + head[0].length) : html;
}

export interface Reviewer {
  url: string;
  port: number;
  /** Where the design's pages answer: `http://<random>.localhost:<port>`. */
  designOrigin: string;
  close(): Promise<void>;
}

/** Where a design came from, when a newer version can come from there too. */
export interface DesignSource {
  /** There is another version than the last one it gave. Never throws. */
  newer(): Promise<boolean>;
  /** The newest version. Throws an Error with a sentence for the person. */
  get(): Promise<ReviewPackage>;
}

/** What the reviewer's page can do with comments. An error with a `status` has a sentence for the person. */
export interface ReviewComments {
  read(): Promise<unknown>;
  /** What is under {@link COMMENTS}, by its name. */
  acts: Readonly<Record<string, (body: unknown) => unknown>>;
  signIn(method: string): Promise<{ status?: number; body: unknown }>;
}

export interface ReviewerOptions {
  design: ReviewPackage;
  /** The built @inspa/ui. */
  uiDir: string;
  /** 0 picks a free port; a busy one the next free one. */
  port: number;
  source?: DesignSource;
  comments?: ReviewComments;
  /** The port of Inspa's window, which has this in a tab. Nothing else may put it in a frame. */
  framedBy?: number;
}

export async function startReviewer({ design, uiDir, port: wanted, source, comments, framedBy }: ReviewerOptions): Promise<Reviewer> {
  const ui = path.resolve(uiDir);
  const show = (d: ReviewPackage) => ({ manifest: d.manifest, answer: designFiles(d), name: `${newSnapshotId()}.localhost` });
  let shown = show(design);
  const workerFile = builtDataWorker();
  /** Answers the design's `fetch()` and XHR with its sample data, and never a page. */
  const dataWorker = workerFile && existsSync(workerFile) ? readFileSync(workerFile) : undefined;
  let port = -1;
  const designOrigin = () => `http://${shown.name}:${port}`;
  const token = newSessionToken();

  const refuse = (res: ServerResponse, status: number, text: string) =>
    void res.writeHead(status, { "content-type": "text/plain; charset=utf-8", "x-content-type-options": "nosniff" }).end(text);

  const json = (res: ServerResponse, status: number, body: unknown) =>
    void res
      .writeHead(status, {
        "content-type": "application/json; charset=utf-8",
        "x-content-type-options": "nosniff",
        "cross-origin-resource-policy": "same-origin",
        "cache-control": "no-store",
      })
      .end(JSON.stringify(body));

  const serveComments = async (req: IncomingMessage, res: ServerResponse, url: URL, c: ReviewComments) => {
    const denied = checkRequest(req, port, token);
    if (denied) {
      req.resume();
      return json(res, denied.status, { error: denied.error });
    }
    try {
      const body = req.method === "POST" ? await readJsonBody(req, { maxBytes: MAX_BODY, empty: {} }) : void req.resume();
      if (url.pathname === SIGN_IN) {
        const a = await c.signIn(req.method ?? "GET");
        return json(res, a.status ?? 200, a.body);
      }
      const name = url.pathname.slice(COMMENTS.length + 1);
      if (!name && req.method === "GET") return json(res, 200, await c.read());
      if (!name || req.method !== "POST" || !Object.hasOwn(c.acts, name)) return json(res, 404, { error: "Not found" });
      json(res, 200, (await c.acts[name]!(body)) ?? {});
    } catch (e) {
      const { status } = e as { status?: unknown };
      if (typeof status === "number") json(res, status, { error: (e as Error).message });
      else json(res, 500, { error: "That didn't work. Try again." });
    }
  };

  let getting: Promise<void> | undefined;
  const serveNewest = async (req: IncomingMessage, res: ServerResponse, url: URL, from: DesignSource) => {
    req.resume();
    if (req.method !== "POST") {
      const passed = url.searchParams.get("shown") !== new URL(designOrigin()).host;
      return json(res, 200, { newer: passed || (await from.newer()) });
    }
    const denied = checkRequest(req, port, token);
    if (denied) return json(res, denied.status, { error: denied.error });
    // Two windows that ask at once, or one after the other, get the same one.
    getting ??= (async () => {
      if (await from.newer()) shown = show(await from.get());
    })().finally(() => (getting = undefined));
    try {
      await getting;
      json(res, 200, {});
    } catch (e) {
      json(res, 502, { error: (e as Error).message });
    }
  };

  const serveDesign = (req: IncomingMessage, res: ServerResponse, url: URL) => {
    const { manifest, answer } = shown;
    const headers = {
      "content-security-policy": designCsp(port, framedBy),
      "x-content-type-options": "nosniff",
      "referrer-policy": "no-referrer",
      "origin-agent-cluster": "?1",
      // The name is new each time, so what the browser keeps is never another design's.
      "cache-control": "private, max-age=3600",
      // So that a browser never registers the copy it kept of a script that a page loaded before.
      vary: "Service-Worker, Sec-Fetch-Dest",
    };
    // The browser says so itself, and a page can't keep it from doing that. Other workers have their page's policy or this one.
    if (req.headers["service-worker"] === "script" || req.headers["sec-fetch-dest"] === "serviceworker") {
      const own = url.pathname === `${reviewPackagePath(manifest)}app/${DATA_WORKER_FILE}` && dataWorker;
      if (!own) return void res.writeHead(403, { ...headers, "content-type": "text/plain; charset=utf-8" }).end("A design can't have a service worker here.");
      return void res.writeHead(200, { ...headers, "content-type": TYPES[".js"], "content-length": own.length }).end(req.method === "HEAD" ? undefined : own);
    }
    const asPage = /^(iframe|document|frame)$/.test(String(req.headers["sec-fetch-dest"] ?? "")) || !!req.headers.accept?.includes("text/html");
    const found = answer(url, asPage);
    if (!found) {
      res.writeHead(404, { ...headers, "content-type": "text/plain; charset=utf-8" }).end("This design has no page here.");
      return;
    }
    if ("redirect" in found) return void res.writeHead(307, { ...headers, location: found.redirect }).end();
    const type = TYPES[path.posix.extname(found.file.path).toLowerCase()] ?? "application/octet-stream";
    const body = type.startsWith("text/html") ? Buffer.from(withFirst(found.file.data.toString("utf8"))) : found.file.data;
    res.writeHead(200, { ...headers, "content-type": type, "content-length": body.length }).end(req.method === "HEAD" ? undefined : body);
  };

  const serveReviewer = (req: IncomingMessage, res: ServerResponse, url: URL) => {
    const headers = {
      "content-security-policy": reviewerCsp(designOrigin(), framedBy),
      "x-content-type-options": "nosniff",
      "referrer-policy": "no-referrer",
      "cross-origin-resource-policy": "same-origin",
      "cache-control": "no-store",
    };
    if (url.pathname === DESIGN_JSON) {
      const { manifest } = shown;
      const { title, by, version, pages } = manifest;
      const at = designOrigin() + reviewPackagePath(manifest);
      const body = {
        title,
        by,
        version,
        pages: pages.map((p) => ({ name: p.name, width: p.width, height: p.height, src: p.src, url: at + p.src })),
        updates: !!source,
        comments: !!comments,
      };
      return void res.writeHead(200, { ...headers, "content-type": "application/json; charset=utf-8" }).end(JSON.stringify(body));
    }
    // Of the built UI only this page, and the files that pages load. The editor's page isn't here.
    const file = path.join(ui, url.pathname === "/" ? REVIEWER_PAGE : path.normalize(url.pathname));
    const own = file.startsWith(ui + path.sep) && (url.pathname === "/" || path.extname(file) !== ".html");
    if (!own || !existsSync(file) || !statSync(file).isFile()) return refuse(res, 404, "Not found");
    res.writeHead(200, { ...headers, "content-type": TYPES[path.extname(file)] ?? "application/octet-stream" });
    if (req.method === "HEAD") return void res.end();
    createReadStream(file)
      .on("error", () => res.destroy())
      .pipe(res);
  };

  const server = createServer((req, res) => {
    const host = (req.headers.host ?? "").toLowerCase();
    const mine = allowedHosts(port).includes(host);
    // A name that isn't one of these two was pointed at this computer by somebody else.
    if (!mine && host !== `${shown.name}:${port}`) return refuse(res, 403, "Forbidden: unknown Host");
    let url: URL;
    try {
      // `//elsewhere/x` is a path here, not another host.
      url = new URL(`http://${host}${req.url?.startsWith("/") ? req.url : "/"}`);
    } catch {
      return refuse(res, 400, "Bad address");
    }
    if (mine && source && url.pathname === NEWEST) return void serveNewest(req, res, url, source);
    if (mine && comments && (url.pathname === SIGN_IN || url.pathname === COMMENTS || url.pathname.startsWith(`${COMMENTS}/`)))
      return void serveComments(req, res, url, comments);
    if (req.method !== "GET" && req.method !== "HEAD") return refuse(res, 405, "Only GET");
    (mine ? serveReviewer : serveDesign)(req, res, url);
  });

  for (let p = wanted; ; p++) {
    try {
      await new Promise<void>((ok, fail) => {
        server.once("error", fail);
        server.listen(p, "127.0.0.1", () => {
          server.off("error", fail);
          ok();
        });
      });
      break;
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "EADDRINUSE" || p >= wanted + 100 || p >= 65535) throw e;
    }
  }
  port = (server.address() as AddressInfo).port;
  return {
    url: `http://127.0.0.1:${port}/`,
    port,
    get designOrigin() {
      return designOrigin();
    },
    close: () =>
      new Promise((ok) => {
        server.close(() => ok());
        server.closeAllConnections();
      }),
  };
}
