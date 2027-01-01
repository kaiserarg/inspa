/**
 * One use of a component, no agent:
 *
 *   POST /api/instance { src, sites? }  →  { component, places, pages, list, overrides }
 *   POST /api/instance-reset { src, sites, props?, title?, route? }  →  { ok: true, files, diffs, props, message, step? }
 *
 * The first says what the Design panel shows over a picked element: its component, how far a change to that reaches, and
 * the properties this use has for itself (core `instanceInfo`); it changes nothing. The second gives them back to the
 * component as one `inspector` step. The writes themselves go through `/api/tailwind-edit` and `/api/style-edit`.
 */
import type { IncomingMessage, ServerResponse } from "node:http";
import { checkpoint, detectTailwind, handEditedFiles, historyStep, instanceInfo, isEditRunning, parseSites, resetInstance } from "@inspa/core";
import { parseRoute, type EditApiOptions } from "./edit-api.js";
import { bodyErrorStatus, readJsonBody, sendJson } from "./http.js";
import { failure } from "./scope-refusal.js";
import { parseDirect } from "./style-edit-api.js";

const MAX_BODY = 32 * 1024;

export function createInstanceApi(opts: EditApiOptions) {
  let busy = false;
  opts.session?.alsoBusyWhen(() => busy);
  const theme = () => detectTailwind(opts.root)?.theme ?? null;

  async function place(req: IncomingMessage): Promise<{ raw: Record<string, unknown>; src: string; sites: string[] }> {
    const raw = (await readJsonBody(req, { maxBytes: MAX_BODY })) as Record<string, unknown>;
    if (typeof raw?.src !== "string" || !raw.src.trim()) throw new Error("`src` is required.");
    const sites = parseSites(raw.sites);
    if (sites === null) throw new Error("`sites` must be source locations.");
    return { raw, src: raw.src, sites: sites ?? [] };
  }

  async function read(req: IncomingMessage, res: ServerResponse): Promise<void> {
    let at;
    try {
      at = await place(req);
    } catch (e) {
      return sendJson(res, bodyErrorStatus(e), { ok: false, error: (e as Error).message, reason: "invalid" });
    }
    const info = await instanceInfo(opts.root, at.src, at.sites, theme());
    sendJson(res, 200, info ?? { component: null, places: 0, pages: [], list: false, overrides: [] });
  }

  async function reset(req: IncomingMessage, res: ServerResponse): Promise<void> {
    let at;
    let props: string[];
    let route: string | undefined;
    let title: string | undefined;
    try {
      at = await place(req);
      props = Array.isArray(at.raw.props) ? at.raw.props.filter((p): p is string => typeof p === "string") : [];
      route = parseRoute(at.raw.route);
      title = parseDirect(at.raw.title);
    } catch (e) {
      return sendJson(res, bodyErrorStatus(e), { ok: false, error: (e as Error).message, reason: "invalid" });
    }
    if (busy || isEditRunning(opts.root) || opts.session?.isBusy())
      return sendJson(res, 409, { ok: false, error: "Another edit is still running. Wait for it to finish.", reason: "busy" });
    busy = true;
    try {
      const session = await opts.session?.ensure().catch(() => undefined);
      if (session) {
        try {
          if ((await handEditedFiles(session)).length) await checkpoint(session, { kind: "manual", summary: "Edits made outside Inspa" });
        } catch {
          /* best effort */
        }
      }
      const done = await resetInstance(opts.root, at.src, at.sites, props, theme());
      if (!done) return sendJson(res, 422, { ok: false, reason: "unchanged", error: "Nothing to reset on this instance." });
      const files = done.files.map((f) => f.file);
      const message = `Back to the component: ${done.props.join(", ")}`;
      const prompt = title ?? message;
      opts.history?.add(historyStep({ prompt, src: at.src, summary: message, files, diffs: done.diffs }));
      let step: number | undefined;
      if (session) {
        try {
          await checkpoint(session, { kind: "inspector", prompt, summary: message, src: at.src, ...(route ? { route } : {}) });
          step = session.cur;
        } catch {
          /* the files are changed; it just isn't a step */
        }
      }
      sendJson(res, 200, { ok: true, files, diffs: done.diffs, props: done.props, message, ...(step !== undefined ? { step } : {}) });
    } finally {
      busy = false;
    }
  }

  return (req: IncomingMessage, res: ServerResponse, path: string): boolean => {
    if (path !== "/api/instance" && path !== "/api/instance-reset") return false;
    if (req.method !== "POST") {
      res.writeHead(405, { allow: "POST", "content-type": "application/json" });
      res.end(JSON.stringify({ error: "Use POST" }));
      return true;
    }
    (path === "/api/instance" ? read : reset)(req, res).catch((e: unknown) => {
      if (!res.headersSent) sendJson(res, ...failure(e, { ok: false, error: (e as Error).message, reason: "failed" }));
    });
    return true;
  };
}
