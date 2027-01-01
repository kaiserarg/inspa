/**
 * `GET`/`POST /api/view-state` (protocol `commands/view-state.ts`): how the canvas was left, kept across starts.
 * `INSPA_KEEP_VIEW=0` keeps nothing, for tests that expect a fresh canvas.
 */
import type { IncomingMessage } from "node:http";
import { saveViewStateCommand } from "@inspa/protocol";
import type { Env } from "../config-dir.js";
import { BadJsonError, BodyTooLargeError, bodyErrorStatus, readJsonBody, sendJson } from "../http.js";
import { projectId, readKeptView, saveKeptView, viewFile } from "../view-state.js";
import { projectName } from "./meta.js";
import { isRead, reply, type RouteFactory } from "./types.js";

const NOTHING = { id: "", name: "", project: null, person: null };

export function viewStateRoutes(env: Env = process.env): RouteFactory {
  return ({ projectRoot: root }) => {
    const keeps = !!root && env.INSPA_KEEP_VIEW !== "0";
    const save = async (req: IncomingMessage) => {
      const { id, project, person } = saveViewStateCommand.request.parse(await readJsonBody(req, { maxBytes: 2_000_000, empty: {} }));
      // A page left open from another project, on a port that is now this one's.
      if (!keeps || id !== projectId(root!)) return [409, { error: "That belongs to another project." }] as const;
      return [
        200,
        {
          ...(project ? { project: saveKeptView(viewFile(env, id), project) } : {}),
          ...(person ? { person: saveKeptView(viewFile(env, "person"), person) } : {}),
        },
      ] as const;
    };
    return (req, res, path) => {
      if (path !== "/api/view-state") return false;
      if (isRead(req)) {
        if (!keeps) return reply(res, NOTHING);
        const id = projectId(root!);
        return reply(res, {
          id,
          name: projectName(root!) ?? "",
          project: readKeptView(viewFile(env, id)),
          person: readKeptView(viewFile(env, "person")),
        });
      }
      if (req.method !== "POST") return reply(res, { error: "method not allowed" }, 405);
      save(req).then(
        ([status, body]) => sendJson(res, status, body),
        (e: unknown) => {
          if (e instanceof BodyTooLargeError || e instanceof BadJsonError || (e as Error).name === "ZodError")
            return sendJson(res, bodyErrorStatus(e), { error: "Inspa couldn't read that request." });
          console.error("Keeping the view failed:", (e as Error).message);
          sendJson(res, 500, { error: "Inspa couldn't keep that." });
        },
      );
      return true;
    };
  };
}
