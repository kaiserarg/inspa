/**
 * Commands: handing a design to engineers. The session handoff and its design check (cli `api.ts`: one
 * `inspa/<session>` branch and draft PR from the ticked steps), the older one-option handoff of the board view, and
 * "Send to engineers" for an HTML/CSS project (`routes/static-handoff.ts`). Refusals are {@link ErrorReplySchema}:
 * 400 for a bad body or a handoff that can't be made, 409 with `files` when an unticked step is one a later step
 * builds on, 409 while an edit runs or before the session has a step.
 *
 * Schemas only, no exported types: `@inspa/ui` re-exports this package's types next to its own names (#60).
 */

import { z } from "zod";
import { defineCommand, NoRequestSchema } from "./command.js";
import { DecisionSchema } from "../decisions.js";

/** What a handoff made (core `HandoffResult`): the branch, the PR when `gh` opened one, else manual steps. */
export const HandoffResultSchema = z.looseObject({
  branch: z.string(),
  prUrl: z.string().nullable(),
  /** Screenshot paths (forward slashes), in `screenshotsRef`'s commit unless committed to the branch. */
  screenshots: z.array(z.string()),
  screenshotsRef: z.string().optional(),
  /** Exact steps to open the PR by hand, and why it wasn't opened. */
  manualSteps: z.string().optional(),
  manualReason: z.string().optional(),
  warning: z.string().optional(),
  /** Pushed with git when `gh` couldn't open the PR, or by a push-only hand-off: the host's "new pull request" page. */
  compareUrl: z.string().optional(),
  prTitle: z.string().optional(),
  prBody: z.string().optional(),
  /** On GitHub, which isn't connected: nothing was pushed. */
  needsGithub: z.enum(["install", "sign-in"]).optional(),
  /** The changes went onto this open pull request's branch. */
  addedToPr: z.string().optional(),
  /** The branch is on the remote and no PR was opened. */
  pushed: z.literal(true).optional(),
});

/** A session handoff's result (core `SessionHandoffResult`). Each `steps` entry is core's `SessionStep`. */
export const SessionHandoffResultSchema = HandoffResultSchema.extend({
  steps: z.array(z.looseObject({})),
  /** The step numbers left out, sorted. */
  excluded: z.array(z.number()),
  /** Pages (routes) left out of the branch. */
  left: z.array(z.string()).optional(),
  /** Pages earlier pull requests of this design have. */
  others: z.array(z.string()).optional(),
  /** The commits the branch was built from, oldest first; the last is its tip. */
  commits: z.array(z.string()),
  /** Prototype screens promoted to real pages. */
  promoted: z.array(z.looseObject({})),
  /** The picks the hand-off contains (#686, PN-10), as its Decisions section lists them. */
  decisions: z.array(DecisionSchema).optional(),
});

/** A flow run's report for the PR body (core `FlowReportInput`). */
export const HandoffFlowReportSchema = z.looseObject({
  name: z.string(),
  summary: z.looseObject({}).optional(),
  rows: z.array(z.looseObject({ step: z.string() })),
});

export const handOffSessionCommand = defineCommand({
  name: "handoff.session",
  group: "handoff",
  method: "POST",
  path: "/api/session/handoff",
  summary: "Build one branch and draft PR (or, with push, only push the branch) from the session's ticked steps; the files and the session never change.",
  request: z.object({
    /** Unticked steps. */
    exclude: z.array(z.number().int().positive()).nullish(),
    /** Unticked pages: they stay in the design. Default: the ones the last hand-off to this branch left out. */
    leave: z.array(z.string()).nullish(),
    /** A new branch and pull request for the pages no earlier one of this design has. */
    rest: z.boolean().optional(),
    notes: z.string().optional(),
    /** Unticked designer notes, by id. */
    excludeNotes: z.array(z.string()).optional(),
    /** One commit per step instead of one for the session. */
    commitPerStep: z.boolean().optional(),
    /** Push the branch and open no PR; a branch with an open PR is added to. */
    push: z.boolean().optional(),
    /** The PR's title; default the session's name. */
    title: z.string().optional(),
    /** Open the PR as a draft; default true. */
    draft: z.boolean().optional(),
    /** Take before and after pictures; default true. */
    pictures: z.boolean().optional(),
    /** Put the design's live share link into the pull request's text; default false. */
    shareLink: z.boolean().optional(),
    /**
     * Opened from a pull request (`handoff.status` `from`): `add` puts the changes on that one's branch, `new` opens one
     * of their own. A design's first hand-off has to say which. A design that has a pull request goes to that one; with
     * `new` all of it goes into another one.
     */
    pullRequest: z.enum(["add", "new"]).optional(),
    flowReports: z.array(HandoffFlowReportSchema).nullish(),
    /** Prototype screens to promote to real pages. */
    prototypes: z.array(z.object({ slug: z.string(), file: z.string(), route: z.string() })).optional(),
    /** Values off the design system kept as they are, by `handoff.values` id: the PR says they are on purpose. */
    onPurpose: z.array(z.string()).optional(),
  }),
  response: z.object({ handoff: SessionHandoffResultSchema, kept: z.string() }),
});

export const HandoffStatusSchema = z.object({
  /** The branch a new pull request goes into. */
  into: z.string(),
  /**
   * The open pull request the project was opened from, until the design is sent: sending asks whether to add to it or to
   * make a new one. `canAdd`: its branch takes the changes. `fork`: its branch is in another repository, so a new one
   * has its changes too.
   */
  from: z.object({ number: z.number(), url: z.string(), canAdd: z.boolean(), fork: z.boolean() }).optional(),
  /** `owner/name` on GitHub; null for another host or no remote. */
  repo: z.string().nullable(),
  /** Whether the project is on GitHub or another host at all: without one there is nowhere to send a pull request. */
  hosted: z.boolean(),
  /** Not hosted, and `designs.publish` can put it on GitHub: a name for it there. */
  publishAs: z.string().optional(),
  /** The session's pull request, once it has one. `changed`: the session has changed since. */
  pr: z.object({ number: z.number(), url: z.string(), open: z.boolean(), changed: z.boolean() }).optional(),
  /** The hand-off that runs, or what came of the last one while the session is as it was; else null. */
  progress: z
    .object({
      state: z.enum(["running", "done", "failed"]),
      step: z.enum(["check", "pictures", "push", "open"]),
      branch: z.string(),
      /** What was chosen for a design opened from a pull request. */
      pullRequest: z.enum(["add", "new"]).optional(),
      /** It is opened as a draft. */
      draft: z.boolean(),
      /** How many lines it changes, once counted. */
      lines: z.number().optional(),
      /** Absent when none were asked for. */
      pictures: z.object({ done: z.number(), total: z.number() }).optional(),
      /** Git's last line while it pushes. */
      output: z.string().optional(),
      /** Why it `failed`. */
      error: z.string().optional(),
      result: z
        .object({
          prUrl: z.string().nullable(),
          /** The branch is on the remote. */
          pushed: z.boolean(),
          /** The changes went onto the pull request that was already open. */
          added: z.boolean().optional(),
          compareUrl: z.string().optional(),
          /** Why there is no pull request, and what git or `gh` said. */
          reason: z.string().optional(),
          details: z.string().optional(),
          /** The kind of reason (core `HandoffProblem`), e.g. `no-remote`. */
          problem: z.string().optional(),
          warning: z.string().optional(),
          needsGithub: z.enum(["install", "sign-in"]).optional(),
          picturesSkipped: z.string().optional(),
          /** The first page's pictures, as addresses under `/api/session/handoff/picture/`. */
          before: z.string().optional(),
          after: z.string().optional(),
          /** The changes as a patch, when nothing was pushed. */
          patch: z.string().optional(),
        })
        .optional(),
    })
    .nullable(),
  /** GitHub's sign-in, once started: the code to type at `url`. */
  connect: z
    .object({ state: z.enum(["waiting", "connected", "failed"]), code: z.string().optional(), url: z.string().optional(), message: z.string().optional() })
    .nullable(),
});
export type HandoffStatus = z.infer<typeof HandoffStatusSchema>;

export const handoffStatusCommand = defineCommand({
  name: "handoff.status",
  group: "handoff",
  method: "GET",
  path: "/api/session/handoff",
  summary: "Where the session's pull request goes, how far the one being created is, and what came of it.",
  request: NoRequestSchema,
  response: HandoffStatusSchema,
});

export const handoffPagesCommand = defineCommand({
  name: "handoff.pages",
  group: "handoff",
  method: "GET",
  path: "/api/session/handoff/pages",
  summary:
    "The pages this design changes, which share files or can't be split, and how many files and lines go with `leave` (a query, once per page) left out. `rest=1`: for a new pull request of the others.",
  request: NoRequestSchema,
  response: z.object({
    pages: z.array(
      z.object({
        route: z.string(),
        /** Pages it changed the same lines as: they go together. */
        with: z.array(z.string()),
        /** Another change builds on it, so it can't stay out. */
        fixed: z.boolean(),
        /** Pages that share a changed file with it. */
        also: z.array(z.string()),
        /** An earlier pull request has it. */
        sent: z.boolean(),
      }),
    ),
    left: z.array(z.string()),
    /** Pages no pull request has yet, after one that left some out. */
    waiting: z.array(z.string()),
    /** The steps whose changes go. */
    steps: z.array(z.number().int().positive()),
    files: z.number().int().nonnegative(),
    lines: z.number().int().nonnegative(),
  }),
});

export const handoffValuesCommand = defineCommand({
  name: "handoff.values",
  group: "handoff",
  method: "GET",
  path: "/api/session/handoff/values",
  summary: "The hard-coded values on the lines this design changed, each with its nearest token.",
  request: NoRequestSchema,
  response: z.object({
    values: z.array(
      z.object({
        id: z.string(),
        file: z.string(),
        line: z.number().int().positive(),
        kind: z.string(),
        value: z.string(),
        token: z.string().optional(),
        /** The token can be written there with one click. */
        usable: z.boolean(),
        /** A page that draws the file. */
        route: z.string().optional(),
      }),
    ),
  }),
});

/** One error of a project check that wasn't there before the design's changes. */
export const ProjectCheckErrorSchema = z.object({
  /** From the app's folder; absent for an error about no file. */
  file: z.string().optional(),
  line: z.number().int().positive().optional(),
  message: z.string(),
  rule: z.string().optional(),
});
export type ProjectCheckError = z.infer<typeof ProjectCheckErrorSchema>;

/** One of the project's own check scripts and how it ended. `passed` also when every error was there before. */
export const ProjectCheckSchema = z.object({
  /** The script's name in package.json. */
  name: z.string(),
  /** What runs: the script's text. */
  command: z.string(),
  outcome: z.enum(["passed", "failed", "could-not-run", "timed-out", "skipped"]),
  /** Errors that were there before the changes, which don't count. */
  before: z.number().optional(),
  /** The new ones, the first of them. */
  errors: z.array(ProjectCheckErrorSchema),
  /** How many new ones `errors` leaves out. */
  more: z.number().optional(),
  /** Why, in words, when there is no list of errors to say it. */
  note: z.string().optional(),
});
export type ProjectCheck = z.infer<typeof ProjectCheckSchema>;

/** "lint: 2 new errors", the same words in the pop-up and the pull request. */
export function checkEnding(c: ProjectCheck): string {
  const were = c.before ? ` (${c.before} ${c.before === 1 ? "error" : "errors"} from before these changes)` : "";
  if (c.outcome === "passed") return c.before ? `no new errors${were}` : "passed";
  if (c.outcome === "skipped") return "skipped, not run";
  if (c.outcome === "failed" && c.errors.length) {
    const n = c.errors.length + (c.more ?? 0);
    return `${n} new ${n === 1 ? "error" : "errors"}${were}`;
  }
  return c.note ?? "failed";
}

export const ProjectChecksStatusSchema = z.object({
  /** The check scripts the design has; none: nothing is offered. */
  commands: z.array(z.object({ name: z.string(), command: z.string() })),
  /** "Run your project's checks first", as it was left for this project; off the first time. */
  on: z.boolean(),
  /** The run on the design as it is now; null when there is none, or it was cancelled. */
  run: z
    .discriminatedUnion("state", [
      z.object({ state: z.literal("running"), current: z.string() }),
      z.object({ state: z.literal("done"), checks: z.array(ProjectCheckSchema) }),
      z.object({ state: z.literal("failed"), error: z.string() }),
    ])
    .nullable(),
});
export type ProjectChecksStatus = z.infer<typeof ProjectChecksStatusSchema>;

export const projectChecksCommand = defineCommand({
  name: "handoff.checks",
  group: "handoff",
  method: "GET",
  path: "/api/session/handoff/checks",
  summary: "The project's lint and type check scripts, whether they run before a pull request, and how the last run ended.",
  request: NoRequestSchema,
  response: ProjectChecksStatusSchema,
});

export const setProjectChecksCommand = defineCommand({
  name: "handoff.setChecks",
  group: "handoff",
  method: "POST",
  path: "/api/session/handoff/checks",
  summary: "Remember for this project whether its checks run before a pull request.",
  request: z.object({ on: z.boolean() }),
  response: z.object({ ok: z.literal(true) }),
});

export const runProjectChecksCommand = defineCommand({
  name: "handoff.runChecks",
  group: "handoff",
  method: "POST",
  path: "/api/session/handoff/checks/run",
  summary: "Start the project's check scripts on a copy of the design; `handoff.checks` has how far they are. Installs nothing.",
  request: NoRequestSchema,
  response: z.object({ ok: z.literal(true) }),
});

export const cancelProjectChecksCommand = defineCommand({
  name: "handoff.cancelChecks",
  group: "handoff",
  method: "POST",
  path: "/api/session/handoff/checks/cancel",
  summary: "Stop the project's checks.",
  request: NoRequestSchema,
  response: z.object({ ok: z.literal(true) }),
});

export const handoffPictureCommand = defineCommand({
  name: "handoff.picture",
  group: "handoff",
  method: "GET",
  path: "/api/session/handoff/picture/:file",
  summary: "A before or after picture of the last hand-off, as `image/png`.",
  request: NoRequestSchema,
  response: z.instanceof(Uint8Array),
});

export const connectGithubCommand = defineCommand({
  name: "handoff.connect",
  group: "handoff",
  method: "POST",
  path: "/api/session/handoff/connect",
  summary: "Start signing in to GitHub; `handoff.status` has its code and whether it is done.",
  request: NoRequestSchema,
  response: z.object({ ok: z.literal(true) }),
});

export const handOffVariantCommand = defineCommand({
  name: "handoff.variant",
  group: "handoff",
  method: "POST",
  path: "/api/handoff",
  summary: "The older Pick and hand off: one live option on its own branch and PR; every other option is removed.",
  request: z.object({
    id: z.string().min(1),
    notes: z.string().optional(),
    prompt: z.string().optional(),
    /** The element for the close-up screenshots. */
    selector: z.string().optional(),
    /** The unmodified app, for the before screenshots. */
    beforeUrl: z.string().optional(),
  }),
  response: z.object({
    handoff: HandoffResultSchema,
    /** The option's branch, which stays. */
    kept: z.string(),
    uncommittedFiles: z.number().optional(),
    uncommittedNote: z.string().optional(),
  }),
});

const StaticHandoffMode = z.enum(["issue", "draft-pr"]);

export const staticHandoffStatusCommand = defineCommand({
  name: "handoff.staticStatus",
  group: "handoff",
  method: "GET",
  path: "/api/static/handoff",
  summary: "Whether this is an HTML/CSS project (Send to engineers shows only then), last time's repository and mode, and its pages.",
  request: NoRequestSchema,
  response: z.union([
    z.object({
      static: z.literal(true),
      engineersRepo: z.string().optional(),
      mode: StaticHandoffMode.optional(),
      pages: z.array(z.string()),
    }),
    z.object({ static: z.literal(false) }),
  ]),
});

export const sendStaticHandoffCommand = defineCommand({
  name: "handoff.sendStatic",
  group: "handoff",
  method: "POST",
  path: "/api/static/handoff",
  summary: "Build and commit an HTML/CSS hand-off package and tell the engineers with the designer's `gh`.",
  request: z.object({
    title: z.string().trim().min(1),
    notes: z.string().optional(),
    /** A note per page, by page path. */
    pageNotes: z.record(z.string(), z.string()).optional(),
    /** The engineers' repository, `owner/name`. */
    to: z
      .union([
        z.literal(""),
        z
          .string()
          .regex(/^[A-Za-z0-9-]+\/[A-Za-z0-9._-]+$/)
          .refine((v) => !v.includes("..")),
      ])
      .optional(),
    mode: StaticHandoffMode.optional(),
    /** Build and commit, but don't push or tell anyone. */
    noSend: z.boolean().optional(),
  }),
  response: z.object({
    /** The package folder, repo-relative. */
    rel: z.string(),
    commit: z.string().optional(),
    pushed: z.boolean(),
    /** The issue or PR that tells the engineers. */
    url: z.string().optional(),
    screenshotsSkipped: z.string().optional(),
  }),
});

/** Not `handoffCommands`: `@inspa/ui`'s palette has a function of that name. */
export const handoffApiCommands = [
  handOffSessionCommand,
  handoffStatusCommand,
  handoffPagesCommand,
  handoffValuesCommand,
  projectChecksCommand,
  setProjectChecksCommand,
  runProjectChecksCommand,
  cancelProjectChecksCommand,
  handoffPictureCommand,
  connectGithubCommand,
  handOffVariantCommand,
  staticHandoffStatusCommand,
  sendStaticHandoffCommand,
] as const;
