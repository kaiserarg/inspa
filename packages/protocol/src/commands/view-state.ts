/**
 * Commands: how the person left the canvas (cli `routes/view-state.ts`, ui `editor2/keptView.ts`). The browser keeps
 * this under the address it was served from, and every start has another port, so the server keeps it too.
 */
import { z } from "zod";
import { defineCommand, NoRequestSchema } from "./command.js";

const Values = z.record(z.string().max(300), z.string().max(500_000));
const Changes = z.record(z.string().max(300), z.string().max(500_000).nullable());
/** `rev` changes with every save: a page that has the same one holds nothing older than the server. */
const Record_ = z.object({ rev: z.string(), values: Values }).nullable();
const Saved = z.object({ was: z.string().nullable(), rev: z.string() }).optional();

export const readViewStateCommand = defineCommand({
  name: "view.read",
  group: "view",
  method: "GET",
  path: "/api/view-state",
  summary: "How this project's canvas was left, and what is kept for the person in every project.",
  request: NoRequestSchema,
  /** `id` names the project's folder; empty when nothing is kept. */
  response: z.object({ id: z.string(), name: z.string(), project: Record_, person: Record_ }),
});

export const saveViewStateCommand = defineCommand({
  name: "view.save",
  group: "view",
  method: "POST",
  path: "/api/view-state",
  summary: "Keep what changed on the canvas. A null value takes it out.",
  request: z.object({ id: z.string().max(100), project: Changes.optional(), person: Changes.optional() }),
  response: z.object({ project: Saved, person: Saved }),
});

const KeptDraftSchema = z
  .object({ attachments: z.array(z.object({ id: z.string().min(1).max(100), data: z.string().optional() }).passthrough()).max(20) })
  .passthrough();

export const readDraftsCommand = defineCommand({
  name: "view.drafts",
  group: "view",
  method: "GET",
  path: "/api/view-state/drafts",
  summary: "What isn't sent yet in this project's chats.",
  request: NoRequestSchema,
  response: z.object({ drafts: z.record(z.string(), KeptDraftSchema) }),
});

export const saveDraftCommand = defineCommand({
  name: "view.saveDraft",
  group: "view",
  method: "POST",
  path: "/api/view-state/drafts",
  summary: "Keep one chat's unsent message, or take it out (null). An attachment without data keeps what it had.",
  request: z.object({ key: z.string().min(1).max(200), draft: KeptDraftSchema.nullable() }),
  response: z.object({ ok: z.literal(true) }),
});

export const viewStateCommands = [readViewStateCommand, saveViewStateCommand, readDraftsCommand, saveDraftCommand] as const;
