/**
 * Fix with AI for a project that doesn't start, and taking a project over from another Inspa.
 *
 * - `POST /api/launcher/fix/start {path, reason, log}`: the person's AI works out why (../start-fix.ts says what it may
 *   change), Inspa makes the changes, installs the packages again when it says so, and starts the app: up to {@link FIXES}
 *   times. Changes that didn't help are taken back before the next. Answers at once; a second start joins the one that runs.
 * - `GET /api/launcher/fix?path=`: how it goes, {@link FixView}. `done`: the app runs, or can be opened again.
 * - `POST /api/launcher/fix/cancel {path}`: stop it, and take its changes back.
 * - `POST /api/launcher/fix/undo {path}`: take back the changes of the fix that worked. `{ ok: false }` when a file was
 *   changed again since; that file is left alone.
 * - `POST /api/launcher/take-over {path}`: stop the other Inspa that has the project open. Only a process that answers as
 *   that project's Inspa is ever stopped, and none while its agent works (409).
 */
import { spawnSync } from "node:child_process";
import path from "node:path";
import { dropProjectLock, isPidAlive } from "@inspa/core";
import { editAgentOf } from "../../data-api.js";
import { detectProject, nodeDetectFs } from "../../detect/index.js";
import { createRedactor, nodeProjectFiles } from "../../diagnose/index.js";
import { openElsewhere } from "../../lock-holder.js";
import { isStaticProject } from "../../static/project.js";
import type { LauncherContext, LauncherRoute } from "../server.js";
import { OpenError } from "../session.js";
import { applyEdits, askForStartFix, putBack, type Changed, type TriedStart } from "../start-fix.js";
import { agentWorking, folderOf, restartApp } from "./devserver.js";
import { installPackages } from "./install.js";

export interface FixView {
  status: "none" | "running" | "done" | "failed";
  /** The step it is at; what was wrong once `done`; why it couldn't be fixed once `failed`. */
  text: string;
  /** `done`: the files that were changed, inside the project. */
  files: string[];
}

interface Job {
  view: FixView;
  tried: TriedStart[];
  changed: Changed;
  stop: AbortController;
  ended: Promise<void>;
}

/** How often the AI is asked before Inspa gives up. */
const FIXES = 3;
const THINKING = "Working out what went wrong";
const NONE: FixView = { status: "none", text: "", files: [] };

function jobsOf(launcher: LauncherContext): Map<string, Job> {
  let jobs = launcher.state.get("fix") as Map<string, Job> | undefined;
  if (!jobs) {
    jobs = new Map();
    launcher.state.set("fix", jobs);
    const all = jobs;
    launcher.onClose(async () => {
      await Promise.all([...all.values()].map(cancel));
    });
  }
  return jobs;
}

async function cancel(job: Job): Promise<void> {
  if (job.view.status !== "running") return;
  job.stop.abort();
  await job.ended;
}

/** Does Inspa start this app itself? Else opening the project again is what shows whether the fix helped. */
const hasServer = (root: string): boolean => !isStaticProject(root) && !!detectProject(root, nodeDetectFs).devScript;

function begin(launcher: LauncherContext, root: string, tried: TriedStart[]): Job {
  const stop = new AbortController();
  const { signal } = stop;
  const redact = createRedactor({ files: nodeProjectFiles(root), env: process.env });
  const job: Job = { view: { status: "running", text: THINKING, files: [] }, tried, changed: new Map(), stop, ended: Promise.resolve() };
  const end = (status: "done" | "failed", text: string) => {
    if (status === "failed") putBack(job.changed);
    job.view = { status, text, files: status === "done" ? [...job.changed.keys()].map((f) => path.relative(root, f)) : [] };
  };
  const work = async (): Promise<void> => {
    const agent = editAgentOf(root);
    if (!agent?.planOpen) return end("failed", "No AI is connected. Go back to Home and sign in to one, then try again.");
    for (let n = 0; n < FIXES; n++) {
      job.view = { ...job.view, text: THINKING };
      const fix = await askForStartFix(agent, root, tried, signal);
      if (signal.aborted) return;
      if (fix.person) return end("failed", `${fix.why} ${fix.person}`);
      let failure: { reason: string; log: string } | null = null;
      try {
        job.changed = applyEdits(root, fix.edits);
      } catch (e) {
        failure = { reason: `The changes could not be made: ${(e as Error).message}`, log: "" };
      }
      if (!failure && fix.install) {
        job.view = { ...job.view, text: "Installing packages" };
        const why = await installPackages(launcher, root, signal);
        if (why) failure = { reason: `The packages could not be installed: ${why.what}`, log: "" };
      }
      if (signal.aborted) return;
      if (!failure && hasServer(root)) {
        job.view = { ...job.view, text: "Starting your app again" };
        failure = await restartApp(launcher, root, signal);
      }
      if (signal.aborted) return;
      if (!failure) return end("done", fix.why);
      putBack(job.changed);
      job.changed = new Map();
      tried.push({ fix, reason: failure.reason, log: redact(failure.log) });
    }
    end("failed", `AI tried ${FIXES} ways to start this project, and none worked.`);
  };
  job.ended = work()
    .catch((e: unknown) => {
      if (!signal.aborted) end("failed", `AI couldn't fix this: ${redact(e instanceof Error ? e.message : String(e))}`);
    })
    .then(() => {
      if (signal.aborted) end("failed", "You stopped the fix.");
    });
  return job;
}

const bodyOf = async (json: () => Promise<unknown>) => ((await json()) ?? {}) as { path?: unknown; reason?: unknown; log?: unknown };
const words = (v: unknown): string => (typeof v === "string" ? v.slice(-20_000) : "");

/** Stop `pid` and what it started: another Inspa stops its app itself when asked to end. */
async function stopInspa(pid: number): Promise<void> {
  if (process.platform === "win32") spawnSync("taskkill", ["/pid", String(pid), "/T", "/F"], { stdio: "ignore", windowsHide: true });
  else process.kill(pid, "SIGTERM");
  for (let i = 0; i < 150 && isPidAlive(pid); i++) await new Promise((ok) => setTimeout(ok, 100));
}

const BASE = "/api/launcher/fix";

export const routes: LauncherRoute[] = [
  {
    method: "GET",
    path: BASE,
    handle: ({ url, launcher }) => ({ body: jobsOf(launcher).get(folderOf(url.searchParams.get("path")))?.view ?? NONE }),
  },
  {
    method: "POST",
    path: `${BASE}/start`,
    async handle({ json, launcher }) {
      const body = await bodyOf(json);
      const root = folderOf(body.path);
      const jobs = jobsOf(launcher);
      const last = jobs.get(root);
      if (last?.view.status === "running") return { body: last.view };
      const redact = createRedactor({ files: nodeProjectFiles(root), env: process.env });
      const first = { fix: null, reason: redact(words(body.reason)) || "It stopped.", log: redact(words(body.log)) };
      // Asked again after it gave up: what was tried is not tried again.
      const job = begin(launcher, root, [...(last?.view.status === "failed" ? last.tried.slice(-FIXES) : []), first]);
      jobs.set(root, job);
      return { body: job.view };
    },
  },
  {
    method: "POST",
    path: `${BASE}/cancel`,
    async handle({ json, launcher }) {
      const job = jobsOf(launcher).get(folderOf((await bodyOf(json)).path));
      if (job) await cancel(job);
      return { body: job?.view ?? NONE };
    },
  },
  {
    method: "POST",
    path: `${BASE}/undo`,
    async handle({ json, launcher }) {
      const jobs = jobsOf(launcher);
      const root = folderOf((await bodyOf(json)).path);
      const job = jobs.get(root);
      if (job?.view.status !== "done") throw new OpenError(409, "There is no fix to undo.");
      jobs.delete(root);
      return { body: { ok: putBack(job.changed) } };
    },
  },
  {
    method: "POST",
    path: "/api/launcher/take-over",
    async handle({ json }) {
      const root = folderOf((await bodyOf(json)).path);
      const other = await openElsewhere(root);
      if (other) {
        if (await agentWorking(other.url))
          throw new OpenError(409, "An agent is still working on this project in the other Inspa. Wait for it to finish, then try again.");
        await stopInspa(other.pid);
        if (isPidAlive(other.pid)) throw new OpenError(500, "The other Inspa didn't close. Close it yourself, then try again.");
        dropProjectLock(root, other.pid);
      }
      return { body: { ok: true } };
    },
  },
];
