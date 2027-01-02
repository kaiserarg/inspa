/** Commands: the open design's pull request, when someone else works on it too (cli `pull-news-api.ts`). */

import { z } from "zod";
import { defineCommand, NoRequestSchema } from "./command.js";

export const PullNewsSchema = z.object({
  /** The pull request the design is part of or was started from; null when there is none, or it can't be asked about. */
  pull: z
    .object({
      number: z.number().int(),
      url: z.string(),
      /**
       * `newer`: it has commits the design doesn't, which `handoff.pullGet` brings in. `apart`: it changed in a way that
       * can't be brought in. After `merged` and `closed` the design's changes need a new one.
       */
      state: z.enum(["current", "newer", "apart", "merged", "closed"]),
      commits: z.number().int().positive().optional(),
      /** The design has changes that are not in it. */
      unsent: z.boolean(),
    })
    .nullable(),
});
export type PullNews = z.infer<typeof PullNewsSchema>;

export const pullNewsCommand = defineCommand({
  name: "handoff.pull",
  group: "handoff",
  method: "GET",
  path: "/api/session/pull",
  summary: "Whether the open design's pull request has newer commits, or is merged or closed.",
  request: NoRequestSchema,
  response: PullNewsSchema,
});

export const pullGetCommand = defineCommand({
  name: "handoff.pullGet",
  group: "handoff",
  method: "POST",
  path: "/api/session/pull/get",
  summary:
    "Bring the pull request's newer commits in under the design's own changes. 409 `conflict` with `files` and `pages` when both changed the same lines: nothing is changed.",
  request: NoRequestSchema,
  response: z.object({ ok: z.literal(true), files: z.array(z.string()) }),
});
