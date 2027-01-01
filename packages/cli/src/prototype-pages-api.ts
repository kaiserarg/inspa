/**
 * The Prototype tag on a page of the app:
 *
 *   POST /api/prototype-pages { routes, on } -> { ok, pages }
 *
 * A tagged page works as before and stays out of the pull request and of an export (core session/prototype-pages.ts). It
 * is no step of the design, so it answers while an edit runs. All of the routes, or none.
 */
import type { IncomingMessage, ServerResponse } from "node:http";
import { designContents, PrototypeInUseError, PrototypePageError, readPrototypePages, setPrototypePage } from "@inspa/core";
import type { EditApiOptions } from "./edit-api.js";
import { readBody, sendJson } from "./edit-routes/shared.js";

export function createPrototypePagesApi(opts: EditApiOptions) {
  async function tag(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const body = JSON.parse((await readBody(req)) || "{}") as { routes?: unknown; on?: unknown };
    const routes = Array.isArray(body.routes) ? body.routes.filter((r): r is string => typeof r === "string" && r.startsWith("/")) : [];
    if (!routes.length || typeof body.on !== "boolean") return sendJson(res, 400, { ok: false, error: "Say which pages, and whether they are prototypes." });
    const before = readPrototypePages(opts.root);
    try {
      for (const route of routes) await setPrototypePage(opts.root, route, body.on);
      const session = await opts.session?.ensure().catch(() => undefined);
      const stuck = body.on && session ? (await designContents(session)).stuck : [];
      if (stuck.length) throw new PrototypePageError(new PrototypeInUseError(stuck).why);
    } catch (e) {
      for (const route of routes) await setPrototypePage(opts.root, route, before.includes(route)).catch(() => undefined);
      if (e instanceof PrototypePageError) return sendJson(res, 422, { ok: false, error: e.message });
      throw e;
    }
    sendJson(res, 200, { ok: true, pages: readPrototypePages(opts.root) });
  }

  return (req: IncomingMessage, res: ServerResponse, path: string): boolean => {
    if (path !== "/api/prototype-pages") return false;
    if (req.method !== "POST") {
      res.setHeader("allow", "POST");
      sendJson(res, 405, { ok: false, error: "Use POST" });
      return true;
    }
    tag(req, res).catch((e: unknown) => {
      if (!res.headersSent)
        sendJson(res, e instanceof SyntaxError ? 400 : 500, { ok: false, error: e instanceof SyntaxError ? "Not valid JSON" : (e as Error).message });
      else res.end();
    });
    return true;
  };
}
