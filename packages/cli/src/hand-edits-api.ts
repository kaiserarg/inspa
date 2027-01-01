/**
 * One change by hand to several elements at once, no agent:
 *
 *   POST /api/hand-edits { edits: [{ kind: "style" | "tailwind" | "prop", … }], title?, route? }
 *        →  { ok: true, files, diffs, message, refused: [{ index, reason, error }], step? }
 *
 * Each entry is what `/api/style-edit`, `/api/tailwind-edit` (one item) or `/api/prop-edit` takes. They are written one
 * after another (core `editSeveral`) and recorded as one `inspector` step, so one Undo takes them all back. An entry its
 * writer refuses is left out and listed in `refused`; with none written, `files` is empty and there is no step.
 */
import type { IncomingMessage, ServerResponse } from "node:http";
import { checkpoint, detectTailwind, editSeveral, handEditedFiles, historyStep, isEditRunning, StaleSourceError, type SeveralEdit } from "@inspa/core";
import { findCommand } from "@inspa/protocol";
import { parseRoute, type EditApiOptions } from "./edit-api.js";
import { bodyErrorStatus, readJsonBody, sendJson } from "./http.js";
import { readTokens } from "./routes/tokens.js";
import { failure } from "./scope-refusal.js";
import { parseDirect } from "./style-edit-api.js";

const PATH = "/api/hand-edits";
const MAX_BODY = 512 * 1024;
const request = findCommand("POST", PATH)!.request;

export function createHandEditsApi(opts: EditApiOptions) {
  let busy = false;
  opts.session?.alsoBusyWhen(() => busy);

  async function apply(req: IncomingMessage, res: ServerResponse): Promise<void> {
    let edits: SeveralEdit[];
    let route: string | undefined;
    let title: string | undefined;
    try {
      const raw = (await readJsonBody(req, { maxBytes: MAX_BODY })) as Record<string, unknown>;
      const read = request.safeParse(raw);
      if (!read.success) throw new Error(`${PATH}: ${read.error.issues[0]?.message ?? "invalid"}`);
      edits = (read.data as { edits: SeveralEdit[] }).edits;
      route = parseRoute(raw.route);
      title = parseDirect(raw.title);
    } catch (e) {
      return sendJson(res, bodyErrorStatus(e), { ok: false, error: (e as Error).message, reason: "invalid" });
    }
    if (busy || isEditRunning(opts.root) || opts.session?.isBusy()) {
      return sendJson(res, 409, { ok: false, error: "Another edit is still running. Wait for it to finish.", reason: "busy" });
    }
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
      let tailwind: ReturnType<typeof detectTailwind> | undefined;
      const result = await editSeveral(opts.root, edits, {
        // Read again for each: an edit before it can have changed them.
        tokens: () => readTokens(opts.root).tokens,
        tailwind: () => (tailwind ??= detectTailwind(opts.root))?.theme ?? null,
      });
      const { files, diffs, refused } = result;
      const message = result.summaries.join("; ") || "Nothing to change";
      const reply = { ok: true, files, diffs, message, refused };
      if (!files.length) return sendJson(res, 200, reply);
      const prompt = title ?? message;
      const src = edits[0]!.src;
      opts.history?.add(historyStep({ prompt, src, summary: message, files, diffs }));
      let step: number | undefined;
      if (session) {
        try {
          await checkpoint(session, { kind: "inspector", prompt, summary: message, src, ...(route ? { route } : {}) });
          step = session.cur;
        } catch {
          /* the files are changed; it just isn't a step */
        }
      }
      return sendJson(res, 200, { ...reply, ...(step !== undefined ? { step } : {}) });
    } finally {
      busy = false;
    }
  }

  return (req: IncomingMessage, res: ServerResponse, path: string): boolean => {
    if (path !== PATH) return false;
    if (req.method !== "POST") {
      res.writeHead(405, { allow: "POST", "content-type": "application/json" });
      res.end(JSON.stringify({ error: "Use POST" }));
      return true;
    }
    apply(req, res).catch((e: unknown) => {
      if (res.headersSent) return;
      if (e instanceof StaleSourceError) return sendJson(res, 409, { ok: false, error: e.message, reason: e.reason, why: e.why, at: e.at });
      sendJson(res, ...failure(e, { ok: false, error: (e as Error).message, reason: "failed" }));
    });
    return true;
  };
}
