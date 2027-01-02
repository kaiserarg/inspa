#!/usr/bin/env node
// The `check` of fleet.json: what must pass before a task lands on main.
//
// The fleet makes the one commit that will land, on top of the newest main, and names it in FLEET_COMMIT. This pushes
// exactly that commit to a branch fleet-check/<parent>-<lost>-<commit>, where GitHub's free runners run ci.yml and the workflows that
// watch the changed files, and waits for all of them.
//
//   exit 0    everything is green
//   exit 1    something is red: its log's end is printed
//   exit 75   main moved, so this commit can't land any more; the fleet takes main in and checks again
//
// Only one commit can land on each main, so every landing makes the others check again. To keep a slow one from losing
// every time, `lost` counts how often that happened to a task, and a green commit first lets those that lost more
// often, and are still being checked on the same main, finish.
//
// Told to stop (SIGTERM), it cancels its runs. Without FLEET_COMMIT (`fleet check` while working) it runs the quick
// checks here instead: lint, build, types and the tests of the changed files.
//
// The branch is named after commits, so every check is a new branch, and no task's name becomes public: GitHub compares
// a new branch with the commit before it, which is what the workflows' `paths` need. branch-cleanup.yml deletes old ones.
import { spawnSync } from "node:child_process";
import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

/** What `fleet land` reads as "the base moved". */
export const MOVED = 75;
const EVERY_MS = 20_000;
/** GitHub usually starts the runs within seconds. */
const START_MS = 5 * 60_000;
/** All runs of one push appear together; this long after the first, none is missing. */
const SETTLE_MS = 60_000;
/** How long a landing that is let first has, once its runs have ended, to get onto main. It may have died. */
const LAND_MS = 3 * 60_000;
/** Nobody waits for others beyond this: the fleet ends a check after the 45 minutes of fleet.json. */
const YIELD_MS = 38 * 60_000;
const GREEN = new Set(["success", "skipped", "neutral"]);

/** "owner/name" of a GitHub address. */
export function repoOf(address) {
  const found = /github\.com[/:]([^/]+\/[^/]+?)(?:\.git)?\/?$/.exec(address);
  if (!found) throw new Error("this clone's origin isn't on github.com");
  return found[1];
}

/** What a run's jobs say: "green", "red" (a step failed) or "lost" (cancelled, or never got a machine). */
export function verdict(run, jobs) {
  if (GREEN.has(run.conclusion)) return "green";
  // ci.yml cancels itself when `check` fails, so a cancelled run can still be red.
  const broke = jobs.some((j) => j.conclusion === "failure" || (j.steps ?? []).some((s) => s.conclusion === "failure"));
  return broke || run.conclusion === "failure" ? "red" : "lost";
}

/** The branch a commit is checked on. No "/" after the first: a landed commit's own branch may have its parent's name. */
export function branchOf({ parent, lost, commit }) {
  return `fleet-check/${parent.slice(0, 12)}-${lost}-${commit.slice(0, 12)}`;
}

/** The commits in the output of `git ls-remote` that are checked on the same parent and lost more often than `lost`. */
export function aheadOf(refs, { parent, lost }) {
  return refs.split("\n").flatMap((line) => {
    const found = /^(\w+)\trefs\/heads\/fleet-check\/(\w+)-(\d+)-\w+$/.exec(line);
    return found && found[2] === parent.slice(0, 12) && Number(found[3]) > lost ? [found[1]] : [];
  });
}

/** How often this copy's work lost its turn, kept in `file` between checks. A new parent means it lost once more. */
export function countLost(file, parent) {
  let before;
  try {
    before = JSON.parse(readFileSync(file, "utf8"));
  } catch {
    // The first check of this work.
  }
  const lost = before ? before.lost + (before.parent === parent ? 0 : 1) : 0;
  writeFileSync(file, JSON.stringify({ parent, lost }));
  return lost;
}

/** Waits for every run of `commit`. `io` is GitHub, git and the clock; the tests use their own. Returns the exit code. */
export async function watch({ commit, parent, io }) {
  const began = io.now();
  let firstSeen = 0;
  const retried = new Set();
  let green = false;
  let quietSince = 0;
  for (;;) {
    if (io.main() !== parent) {
      io.say("main moved, so this check stops.");
      io.cancel(io.runs(commit));
      return MOVED;
    }
    if (green) {
      // One that is red or cancelled is no longer in the way.
      const ahead = io
        .ahead()
        .map((other) => io.runs(other))
        .filter((runs) => runs.every((r) => r.status !== "completed" || GREEN.has(r.conclusion)));
      if (ahead.some((runs) => runs.some((r) => r.status !== "completed"))) quietSince = 0;
      else quietSince ||= io.now();
      // They land one after the other, so each gets its time.
      if (!ahead.length || (quietSince && io.now() - quietSince >= LAND_MS * ahead.length) || io.now() - began >= YIELD_MS) return 0;
      await io.sleep(EVERY_MS);
      continue;
    }
    const runs = io.runs(commit);
    if (runs.length && !firstSeen) {
      firstSeen = io.now();
      for (const run of runs) io.say(`${run.name}: ${run.html_url}`);
    }
    if (!runs.length && io.now() - began > START_MS) {
      io.say("GitHub started no check within 5 minutes. Are Actions on for this repository?");
      return 1;
    }
    for (const run of runs.filter((r) => r.status === "completed")) {
      const jobs = GREEN.has(run.conclusion) ? [] : io.jobs(run);
      const is = verdict(run, jobs);
      if (is === "green") continue;
      if (is === "lost" && !retried.has(run.id)) {
        retried.add(run.id);
        io.say(`${run.name} ended without a result (${run.conclusion}). Running it once more.`);
        io.rerun(run);
        continue;
      }
      // A retried run can still show its old result for a moment.
      if (is === "lost" && (run.run_attempt ?? 1) < 2) continue;
      io.say(`${run.name} is ${is === "red" ? "red" : `without a result again (${run.conclusion})`}: ${run.html_url}`);
      if (is === "red") io.explain(jobs);
      io.cancel(runs);
      return 1;
    }
    const settled = firstSeen && io.now() - firstSeen >= SETTLE_MS;
    if (settled && runs.every((r) => r.status === "completed" && GREEN.has(r.conclusion))) {
      io.say(`Green on GitHub: ${runs.map((r) => r.name).join(", ")}.`);
      green = true;
      if (io.ahead().length) io.say("Landings that lost their turn more often go first, if they are still being checked.");
      continue;
    }
    await io.sleep(EVERY_MS);
  }
}

function sh(cmd, args, options = {}) {
  return spawnSync(cmd, args, { encoding: "utf8", maxBuffer: 64 * 1024 * 1024, ...options });
}

function git(...args) {
  const r = sh("git", args);
  if (r.status !== 0) throw new Error(`git ${args[0]}: ${r.stderr.trim()}`);
  return r.stdout.trim();
}

/** One GitHub REST call. A passing network problem is tried again. */
function gh(...args) {
  let r;
  for (let t = 0; t < 4; t++) {
    if (t) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, t * 3000);
    r = sh("gh", ["api", ...args]);
    if (r.status === 0) return r.stdout;
  }
  throw new Error(`GitHub: ${r.stderr.trim()}`);
}

function github(repo, address, place) {
  const json = (path) => JSON.parse(gh(path));
  return {
    now: Date.now,
    sleep: (ms) => new Promise((done) => setTimeout(done, ms)),
    say: (line) => console.log(line),
    main: () => git("ls-remote", address, "refs/heads/main").split(/\s/)[0],
    ahead: () => aheadOf(git("ls-remote", address, `refs/heads/fleet-check/${place.parent.slice(0, 12)}-*`), place),
    runs: (commit) => json(`repos/${repo}/actions/runs?head_sha=${commit}&event=push&per_page=100`).workflow_runs,
    jobs: (run) => json(`repos/${repo}/actions/runs/${run.id}/jobs?per_page=100`).jobs,
    rerun: (run) => gh("-X", "POST", `repos/${repo}/actions/runs/${run.id}/rerun-failed-jobs`),
    cancel(runs) {
      // One try each: after a SIGTERM there are only seconds.
      for (const run of runs) if (run.status !== "completed") sh("gh", ["api", "-X", "POST", `repos/${repo}/actions/runs/${run.id}/cancel`]);
    },
    explain(jobs) {
      for (const job of jobs) {
        const step = (job.steps ?? []).find((s) => s.conclusion === "failure");
        if (!step && job.conclusion !== "failure") continue;
        console.log(`\n${job.name}, step "${step?.name ?? "?"}": ${job.html_url}`);
        const log = sh("gh", ["api", `repos/${repo}/actions/jobs/${job.id}/logs`]).stdout ?? "";
        const lines = log.split("\n").map((l) => l.replace(/^\S+Z /, ""));
        const end = lines.findLastIndex((l) => l.startsWith("##[error]"));
        console.log(lines.slice(Math.max(0, end - 40), end + 1).join("\n"));
      }
    },
  };
}

/** The quick checks on this machine, for work that isn't landing yet. */
function here() {
  const tests = git("diff", "--name-only", "--diff-filter=d", "origin/main").split("\n");
  const fresh = git("ls-files", "--others", "--exclude-standard").split("\n");
  const code = [...tests, ...fresh].filter((f) => /\.(?:[cm]?[jt]s|[jt]sx)$/.test(f) && !f.endsWith(".spec.ts"));
  const steps = [
    ["npm", "run", "lint"],
    ["npm", "run", "build"],
    ["npm", "run", "typecheck:built"],
    ...(code.length ? [["npx", "vitest", "related", "--run", "--passWithNoTests", ...code]] : []),
  ];
  for (const [cmd, ...args] of steps) {
    const r = spawnSync(cmd, args, { stdio: "inherit", env: { ...process.env, INSPA_AGENT: "fake" } });
    if (r.status !== 0) return r.status ?? 1;
  }
  return 0;
}

async function main() {
  const commit = process.env.FLEET_COMMIT;
  if (!commit) return here();
  // A public app's clone has no push address, so that nothing leaves by accident. The fleet has read this commit
  // against the word guard before it started this.
  const address = git("config", "remote.origin.url");
  const repo = repoOf(address);
  const parent = git("rev-parse", `${commit}^`);
  // In the git folder of this copy alone: it goes with the copy when the work has landed.
  const file = join(git("rev-parse", "--absolute-git-dir"), "fleet-check.json");
  const lost = countLost(file, parent);
  const io = github(repo, address, { parent, lost });
  process.once("SIGTERM", () => {
    io.cancel(io.runs(commit));
    process.exit(143);
  });
  git("push", "-q", address, `${commit}:refs/heads/${branchOf({ parent, lost, commit })}`);
  const code = await watch({ commit, parent, io });
  // Red is not a lost turn: the repaired work starts as new.
  if (code === 1) rmSync(file, { force: true });
  return code;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  main().then(
    (code) => process.exit(code),
    (e) => {
      console.error(`fleet-check: ${e.message}`);
      process.exit(1);
    },
  );
}
