/**
 * "Run your project's checks first" in Create PR (protocol `commands/handoff.ts`): the design's lint and type check
 * scripts, run on a copy of the design as it would be sent and, when one fails, on the original, so that only errors the
 * changes brought count. Both copies are git worktrees inside the project, so they use its `node_modules`: nothing is
 * installed, no other script runs (not even a `pre` or `post` one), and nothing in the project or the design is written.
 *
 * - `GET /api/session/handoff/checks` → ProjectChecksStatus
 * - `POST /api/session/handoff/checks {on}`: remembered in `<project>/.inspa/checks.json`
 * - `POST /api/session/handoff/checks/run`, `POST …/cancel`
 */
import { execFile } from "node:child_process";
import { existsSync, readFileSync, realpathSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import type { IncomingMessage, ServerResponse } from "node:http";
import path from "node:path";
import * as core from "@inspa/core";
import type { ProjectCheck, ProjectCheckError, ProjectChecksStatus } from "@inspa/protocol";
import { readJsonBody, sendJson } from "./http.js";
import { spawnLines, type SpawnedLines } from "./launcher/package-manager.js";

export const CHECKS_PATH = "/api/session/handoff/checks";
/** For one script, on one copy. */
export const CHECK_TIMEOUT_MS = 2 * 60_000;
const MAX_OUTPUT_LINES = 5000;

const git = (cwd: string, args: string[]) =>
  new Promise<void>((done, fail) =>
    execFile("git", ["-c", "core.hooksPath=/dev/null", "-c", "core.longpaths=true", ...args], { cwd, windowsHide: true }, (e) => (e ? fail(e) : done())),
  );

interface Ran {
  code: number | null;
  timedOut: boolean;
  output: string;
}

/** The script's own text in a shell, as `npm run` would, with the project's tools on PATH and no way to fetch others. */
function environment(dir: string): NodeJS.ProcessEnv {
  const bins: string[] = [];
  for (let at = dir; ; at = path.dirname(at)) {
    bins.push(path.join(at, "node_modules", ".bin"));
    if (path.dirname(at) === at) break;
  }
  const pathKey = Object.keys(process.env).find((k) => k.toUpperCase() === "PATH") ?? "PATH";
  return {
    ...process.env,
    [pathKey]: [...bins, process.env[pathKey]].join(path.delimiter),
    CI: "true",
    NO_COLOR: "1",
    FORCE_COLOR: "0",
    npm_config_offline: "true",
    npm_config_yes: "false",
    npm_config_verify_deps_before_run: "false",
    COREPACK_ENABLE_NETWORK: "0",
    YARN_ENABLE_NETWORK: "false",
  };
}

interface Run {
  /** The session and step it is about. */
  of: string;
  status: NonNullable<ProjectChecksStatus["run"]>;
  cancelled: boolean;
  child?: SpawnedLines;
  done: Promise<void>;
}

export function createProjectChecks(o: {
  /** The project's folder, not a design's. */
  root: string;
  session: () => core.Session | undefined;
  /** An edit is being made: its result isn't in the session yet. */
  busy: () => boolean;
  timeoutMs?: number;
}) {
  let last: Run | undefined;
  const settingsFile = () => path.join(o.root, core.SCRATCH_DIR, "checks.json");
  const isOn = (): boolean => {
    try {
      return (JSON.parse(readFileSync(settingsFile(), "utf8")) as { runBeforePullRequest?: unknown }).runBeforePullRequest === true;
    } catch {
      return false;
    }
  };
  const commandsOf = (s: core.Session | undefined) => {
    try {
      return s ? core.checkScripts(readFileSync(path.join(s.root, "package.json"), "utf8")) : [];
    } catch {
      return [];
    }
  };
  const keyOf = (s: core.Session) => `${s.id}:${s.checkpoints[s.cur]!.sha}`;
  const current = () => {
    const s = o.session();
    return s && last?.of === keyOf(s) && !last.cancelled ? last : undefined;
  };

  async function runOne(run: Run, dir: string, command: string): Promise<Ran> {
    const lines: string[] = [];
    if (run.cancelled) return { code: null, timedOut: false, output: "" };
    const child = spawnLines(command, [], {
      cwd: dir,
      env: environment(dir),
      shell: true,
      timeoutMs: o.timeoutMs ?? CHECK_TIMEOUT_MS,
      onLine: (l) => {
        if (lines.push(l) > MAX_OUTPUT_LINES) lines.shift();
      },
    });
    run.child = child;
    const exit = await child.done;
    return { code: exit.code, timedOut: exit.stopped === "timeout", output: lines.join("\n") };
  }

  async function check(run: Run, s: core.Session, commands: { name: string; command: string }[]): Promise<ProjectCheck[]> {
    await core.ensureScratchDir(o.root);
    const home = path.join(o.root, core.SCRATCH_DIR, "worktrees");
    await mkdir(home, { recursive: true });
    const prefix = (await core.repoPaths(s.root)).prefix.replace(/\/+$/, "");
    const made: string[] = [];
    /** A copy of the app at `commit`. */
    const copy = async (side: "before" | "after", commit: string) => {
      const dir = path.join(home, `checks-${side}-${process.pid}`);
      if (existsSync(dir)) await core.removeWorktree(o.root, dir);
      await git(o.root, ["worktree", "add", "--quiet", "--detach", dir, commit]);
      made.push(dir);
      const app = prefix ? path.join(dir, prefix) : dir;
      await core.prepareDesign(o.root, app, dir);
      return { app, roots: [app, realpathSync(app)] };
    };
    try {
      const after = await copy("after", s.checkpoints[s.cur]!.sha);
      let before: Awaited<ReturnType<typeof copy>> | undefined;
      const results: ProjectCheck[] = [];
      for (const { name, command } of commands) {
        if (run.cancelled) break;
        run.status = { state: "running", current: name };
        const end = (outcome: ProjectCheck["outcome"], more: Partial<ProjectCheck> = {}) => results.push({ name, command, outcome, errors: [], ...more });
        const minutes = Math.max(1, Math.round((o.timeoutMs ?? CHECK_TIMEOUT_MS) / 60_000));
        const tooLong = `didn't finish in ${minutes} minute${minutes === 1 ? "" : "s"}, so it was stopped`;
        const now = await runOne(run, after.app, command);
        if (now.timedOut) end("timed-out", { note: tooLong });
        else if (now.code === 0) end("passed");
        else {
          before ??= await copy("before", s.base);
          const was = await runOne(run, before.app, command);
          // Drafts never go into the pull request.
          const parsed = (ran: Ran, roots: string[]) => core.parseCheckOutput(ran.output, roots).filter((e) => !e.file?.startsWith(`${core.DRAFTS_PATH}/`));
          const errors = parsed(now, after.roots);
          if (was.timedOut) end("could-not-run", { note: `failed, and ${tooLong} without your changes, so the errors couldn't be compared` });
          else if (errors.length) {
            const old = was.code === 0 ? [] : parsed(was, before.roots);
            const fresh = core.newCheckErrors(old, errors, { before: lineOf(before.app), after: lineOf(after.app) });
            const carried = errors.length - fresh.length;
            const counted = carried ? { before: carried } : {};
            if (!fresh.length) end("passed", counted);
            else
              end("failed", {
                ...counted,
                errors: fresh.slice(0, core.MAX_CHECK_ERRORS),
                ...(fresh.length > core.MAX_CHECK_ERRORS ? { more: fresh.length - core.MAX_CHECK_ERRORS } : {}),
              });
          } else {
            // No list of errors to compare: only whether it failed the same way without the changes.
            const said = (ran: Ran, roots: string[]) => roots.reduce((t, r) => t.split(r).join("."), ran.output).replace(/\d+(\.\d+)?\s*m?s\b/g, "");
            const tail = now.output
              .split("\n")
              .filter((l) => l.trim())
              .slice(-3)
              .join(" ")
              .slice(0, 300);
            if (was.code !== 0 && said(was, before.roots) === said(now, after.roots))
              end("could-not-run", { note: `couldn't run: it fails the same way without your changes. It said: ${tail}` });
            else end("failed", { note: `failed. It said: ${tail || `nothing, and ended with code ${now.code}`}` });
          }
        }
      }
      return results;
    } finally {
      for (const dir of made) await core.removeWorktree(o.root, dir).catch(() => undefined);
    }
  }

  /** The line of code an error is on, which stays the same when the lines above it change. */
  const lineOf = (app: string) => {
    const files = new Map<string, string[]>();
    return (e: ProjectCheckError): string => {
      if (!e.file || !e.line) return "";
      let lines = files.get(e.file);
      if (!lines) {
        try {
          lines = readFileSync(path.resolve(app, e.file), "utf8").split("\n");
        } catch {
          lines = [];
        }
        files.set(e.file, lines);
      }
      return lines[e.line - 1]?.trim() ?? "";
    };
  };

  async function cancel(): Promise<void> {
    const run = last;
    if (!run || run.status.state !== "running") return;
    run.cancelled = true;
    await run.child?.kill();
    await run.done;
  }

  async function start(): Promise<{ error: string } | null> {
    const s = o.session();
    const commands = commandsOf(s);
    if (!s || s.cur < 1 || !commands.length) return { error: "There is nothing to check." };
    if (o.busy()) return { error: "An edit is still running. Wait for it to finish, then try again." };
    if (current()?.status.state === "running") return null;
    await cancel();
    const run: Run = { of: keyOf(s), status: { state: "running", current: commands[0]!.name }, cancelled: false, done: Promise.resolve() };
    last = run;
    run.done = check(run, s, commands).then(
      (checks) => void (run.status = { state: "done", checks }),
      (e: unknown) => {
        console.warn(`[inspa] the project's checks could not be run: ${(e as Error).message}`);
        run.status = { state: "failed", error: "Couldn't run your project's checks." };
      },
    );
    return null;
  }

  return {
    status: (): ProjectChecksStatus => ({ commands: commandsOf(o.session()), on: isOn(), run: current()?.status ?? null }),
    /** What the pull request says about the checks of the design as it is: how they ended, or that they were skipped. */
    forPullRequest(leftOut: boolean): ProjectCheck[] {
      const status = current()?.status;
      if (!leftOut && status?.state === "done") return status.checks;
      return commandsOf(o.session()).map(({ name, command }) => ({ name, command, outcome: "skipped" as const, errors: [] }));
    },
    cancel,
    async handle(req: IncomingMessage, res: ServerResponse, at: string): Promise<boolean> {
      if (at === CHECKS_PATH && req.method === "GET") sendJson(res, 200, this.status());
      else if (at === CHECKS_PATH && req.method === "POST") {
        const body = (await readJsonBody(req, { maxBytes: 1000 }).catch(() => null)) as { on?: unknown } | null;
        if (typeof body?.on !== "boolean") sendJson(res, 400, { error: `"on" must be true or false` });
        else {
          await core.ensureScratchDir(o.root);
          await writeFile(settingsFile(), `${JSON.stringify({ runBeforePullRequest: body.on })}\n`);
          sendJson(res, 200, { ok: true });
        }
      } else if (at === `${CHECKS_PATH}/run` && req.method === "POST") {
        const refused = await start();
        sendJson(res, refused ? 409 : 200, refused ?? { ok: true });
      } else if (at === `${CHECKS_PATH}/cancel` && req.method === "POST") {
        await cancel();
        sendJson(res, 200, { ok: true });
      } else return false;
      return true;
    },
  };
}
