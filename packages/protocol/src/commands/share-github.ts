/**
 * Commands: Share, with the design kept in the project's own GitHub repository beside its pull request (cli
 * `share-github.ts` over core `pages/review-github.ts`). Nothing here talks to Inspa Cloud. Refusals are `{ error }`, a
 * sentence for the person.
 */
import { z } from "zod";
import { defineCommand, NoRequestSchema } from "./command.js";
import { SharedPagesSchema, SharePageSchema } from "./share.js";

const PullRequestNumber = z.number().int().positive();
const Visibility = z.enum(["public", "internal", "private", "unknown"]);

export const GithubShareSchema = z.object({
  /** `owner/name`, and who can see it; null: the project isn't on GitHub yet. */
  to: z.object({ repo: z.string(), visibility: Visibility, notice: z.string().optional() }).nullable(),
  /** Why a design can't be kept there. */
  problem: z.string().nullable(),
  /** The open design's pull request. */
  pr: z.object({ number: PullRequestNumber, url: z.string().url(), open: z.boolean() }).nullable(),
  /** What this computer sent for that pull request. */
  link: z
    .object({
      /** Opens it in Inspa; the same for every version. */
      url: z.string().url(),
      version: z.number().int().positive(),
      updatedAt: z.number(),
      pages: SharedPagesSchema,
    })
    .nullable(),
});
export type GithubShare = z.infer<typeof GithubShareSchema>;

export const githubShareCommand = defineCommand({
  name: "share.github",
  group: "share",
  method: "GET",
  path: "/api/session/github-link",
  summary: "The open design's pull request, who can see its repository, and the design kept there.",
  request: NoRequestSchema,
  response: GithubShareSchema,
});

export const sendGithubShareCommand = defineCommand({
  name: "share.githubSend",
  group: "share",
  method: "POST",
  path: "/api/session/github-link",
  summary: "Build the app with sample data, check it for keys, and keep it in the project's GitHub repository, beside the design's pull request.",
  request: z.object({
    pages: z.array(SharePageSchema).min(1).max(200),
    title: z.string().min(1).max(100).optional(),
    /** What changed, for the people who open it. */
    note: z.string().max(300).optional(),
    /** What the person was shown. When it is no longer so, nothing is sent. */
    pullRequest: PullRequestNumber,
    to: z.object({ repo: z.string().max(200), visibility: Visibility }),
  }),
  response: z.object({
    share: GithubShareSchema,
    /** Pages only the app's own server can draw, which it can't hold. */
    leftOut: z.array(z.string()),
  }),
});
export type SendGithubShare = z.infer<typeof sendGithubShareCommand.request>;

export const removeGithubShareCommand = defineCommand({
  name: "share.githubRemove",
  group: "share",
  method: "DELETE",
  path: "/api/session/github-link",
  summary: "Take the open design's pages out of the project's GitHub repository.",
  request: z.object({ pullRequest: PullRequestNumber }),
  response: GithubShareSchema,
});

export const githubShareCommands = [githubShareCommand, sendGithubShareCommand, removeGithubShareCommand] as const;
