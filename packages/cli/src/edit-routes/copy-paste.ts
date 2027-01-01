/**
 * Copy and paste on the canvas, no agent.
 *
 *   POST /api/copy { srcs, drawn?, cut? }  →  { ok: true, clip }
 *   POST /api/paste { target, clip, hints?, route? }  →  { ok: true, file, src, srcs, files, diffs, message, step }
 *
 * The editor keeps the clip: every design has its own server, and a copy can be pasted in another one. A paste is one
 * `insert` step (History, undo, Your edits). What can't be done answers 422 `{ ok: false, reason, error }` and changes no
 * file: core's `CopyError` and `PasteError` reasons. Busy is 409.
 */
import type { IncomingMessage, ServerResponse } from "node:http";
import { CopyError, copyJsxElements, PasteError, pasteJsxElements, pasteMessage, pasteStepPrompt } from "@inspa/core";
import { copyElementsCommand, pasteElementsCommand } from "@inspa/protocol";
import type { EditApiOptions } from "../edit-api.js";
import { failure } from "../scope-refusal.js";
import { stepRecorder } from "./record-step.js";
import { readBody, sendJson } from "./shared.js";

export function createCopyPasteApi(opts: EditApiOptions) {
  const step = stepRecorder(opts);

  async function copy(res: ServerResponse, raw: unknown): Promise<void> {
    const { srcs, drawn, cut } = copyElementsCommand.request.parse(raw);
    sendJson(res, 200, { ok: true, clip: await copyJsxElements(opts.root, { srcs, ...(drawn ? { drawn } : {}), ...(cut ? { cut } : {}) }) });
  }

  async function paste(res: ServerResponse, raw: unknown): Promise<void> {
    const { target, clip, hints, route } = pasteElementsCommand.request.parse(raw);
    await step(res, route, async () => {
      const r = await pasteJsxElements(opts.root, { target, clip, ...(hints ? { hints } : {}) });
      const src = r.srcs[0]!;
      const body = { file: r.file, src, srcs: r.srcs, diffs: [r.diff], message: pasteMessage(r) };
      return { kind: "insert", message: pasteStepPrompt(r), files: [r.file], component: r.tags[0]!, src, body };
    });
  }

  return function handle(req: IncomingMessage, res: ServerResponse, path: string): boolean {
    const run = path === "/api/copy" ? copy : path === "/api/paste" ? paste : null;
    if (!run) return false;
    if (req.method !== "POST") {
      res.writeHead(405, { allow: "POST", "content-type": "application/json" });
      res.end(JSON.stringify({ error: "Use POST" }));
      return true;
    }
    const answer = async () => {
      let raw: unknown;
      try {
        raw = JSON.parse(await readBody(req));
      } catch (e) {
        return sendJson(res, 400, { ok: false, error: e instanceof SyntaxError ? "Body must be JSON" : (e as Error).message, reason: "invalid-request" });
      }
      await run(res, raw);
    };
    answer().catch((e: unknown) => {
      if (res.headersSent) return;
      if (e instanceof CopyError || e instanceof PasteError) return sendJson(res, 422, { ok: false, error: e.message, reason: e.reason });
      sendJson(res, ...failure(e, { ok: false, error: (e as Error).message, reason: "paste-failed" }));
    });
    return true;
  };
}
