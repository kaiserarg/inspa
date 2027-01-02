// "Run your project's checks first": real scripts on copies of a real repository, one that passes, one whose changes
// bring errors, one that hangs.
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import * as core from "@inspa/core";
import { afterEach, describe, expect, it } from "vitest";
import { createProjectChecks } from "./project-checks.js";

const dirs: string[] = [];
afterEach(() => dirs.splice(0).forEach((d) => rmSync(d, { recursive: true, force: true, maxRetries: 5 })));

/** Prints ESLint's list for each line of src/a.js that says BAD, and fails when there is one. */
const LINT = `import { readFileSync } from "node:fs";
const bad = readFileSync("src/a.js", "utf8").split("\\n").flatMap((l, i) => (l.includes("BAD") ? [i + 1] : []));
if (bad.length) console.log(process.cwd() + "/src/a.js\\n" + bad.map((n) => "  " + n + ":1  error  That is bad  no-bad").join("\\n"));
process.exit(bad.length ? 1 : 0);
`;

async function project(scripts: Record<string, string>, before: string, after: string, timeoutMs?: number) {
  const root = realpathSync(mkdtempSync(path.join(tmpdir(), "inspa-checks-")));
  dirs.push(root);
  const git = (...args: string[]) => execFileSync("git", args, { cwd: root, encoding: "utf8" });
  git("init", "-q", "-b", "main");
  git("config", "user.email", "a@inspa.invalid");
  git("config", "user.name", "A");
  mkdirSync(path.join(root, "src"));
  writeFileSync(path.join(root, "package.json"), JSON.stringify({ scripts }));
  writeFileSync(path.join(root, "lint.mjs"), LINT);
  writeFileSync(path.join(root, "src/a.js"), before);
  git("add", "-A");
  git("commit", "-qm", "start");
  const session = await core.createSession(root, { name: "S" });
  writeFileSync(path.join(root, "src/a.js"), after);
  const patch = execFileSync("git", ["diff"], { cwd: root });
  git("checkout", "--", "src/a.js");
  await core.applyStep(session, patch, { kind: "prompt", prompt: "change" });
  const checks = createProjectChecks({ root, session: () => session, busy: () => false, ...(timeoutMs ? { timeoutMs } : {}) });
  const call = async (method: string, at: string) => {
    let status = 0;
    const res = { writeHead: (s: number) => ((status = s), res), setHeader: () => res, end: () => res };
    await checks.handle({ method, headers: {} } as never, res as never, `/api/session/handoff/checks${at}`);
    return status;
  };
  const finished = async () => {
    await expect.poll(() => checks.status().run?.state, { timeout: 30_000, interval: 50 }).toBe("done");
    const run = checks.status().run!;
    if (run.state !== "done") throw new Error(run.state);
    return run.checks;
  };
  const leftBehind = () => {
    const at = path.join(root, ".inspa/worktrees");
    return existsSync(at) ? readdirSync(at) : [];
  };
  return { root, git, checks, call, finished, leftBehind };
}

describe("the project's checks before a pull request", () => {
  it("passes, runs no other script, and writes nothing in the project", async () => {
    const p = await project({ prelint: 'node -e "process.exit(1)"', lint: "node lint.mjs", build: "exit 1" }, "one();\n", "two();\n");
    expect(p.checks.status()).toMatchObject({ commands: [{ name: "lint", command: "node lint.mjs" }], on: false, run: null });
    expect(p.checks.forPullRequest(false)).toMatchObject([{ name: "lint", outcome: "skipped" }]);
    expect(await p.call("POST", "/run")).toBe(200);
    expect(await p.finished()).toEqual([{ name: "lint", command: "node lint.mjs", outcome: "passed", errors: [] }]);
    expect(p.checks.forPullRequest(false)).toMatchObject([{ outcome: "passed" }]);
    // With steps left out, what was checked isn't what is sent.
    expect(p.checks.forPullRequest(true)).toMatchObject([{ outcome: "skipped" }]);
    expect(p.leftBehind()).toEqual([]);
    expect(p.git("status", "--porcelain")).toBe(" M src/a.js\n"); // the step, and nothing else
    expect(p.git("worktree", "list").trim().split("\n")).toHaveLength(1);
  });

  it("lists only the errors the changes brought, with their file and line", async () => {
    const p = await project({ lint: "node lint.mjs" }, "BAD old;\n", "BAD fresh;\nok();\nBAD old;\n");
    await p.call("POST", "/run");
    expect(await p.finished()).toEqual([
      { name: "lint", command: "node lint.mjs", outcome: "failed", before: 1, errors: [{ file: "src/a.js", line: 1, message: "That is bad", rule: "no-bad" }] },
    ]);
  });

  it("passes when every error was there before, though it moved", async () => {
    const p = await project({ lint: "node lint.mjs" }, "BAD old;\n", "more();\nBAD old;\n");
    await p.call("POST", "/run");
    expect(await p.finished()).toMatchObject([{ outcome: "passed", before: 1, errors: [] }]);
  });

  it("says a program that isn't installed couldn't run, and installs nothing", async () => {
    const p = await project({ typecheck: "no-such-checker --strict" }, "a\n", "b\n");
    await p.call("POST", "/run");
    const [check] = await p.finished();
    expect(check).toMatchObject({ outcome: "could-not-run" });
    expect(check!.note).toContain("fails the same way without your changes");
    expect(existsSync(path.join(p.root, "node_modules"))).toBe(false);
  });

  it("stops a hanging script at the time limit", async () => {
    const p = await project({ lint: 'node -e "setTimeout(()=>{}, 60000)"' }, "a\n", "b\n", 500);
    await p.call("POST", "/run");
    expect(await p.finished()).toMatchObject([{ outcome: "timed-out", note: expect.stringContaining("stopped") }]);
    expect(p.leftBehind()).toEqual([]);
  });

  it("is stopped by Cancel, which leaves the checks not run", async () => {
    const p = await project({ lint: 'node -e "setTimeout(()=>{}, 60000)"' }, "a\n", "b\n");
    await p.call("POST", "/run");
    expect(p.checks.status().run).toMatchObject({ state: "running", current: "lint" });
    const asked = Date.now();
    await p.call("POST", "/cancel");
    expect(Date.now() - asked).toBeLessThan(10_000);
    expect(p.checks.status().run).toBeNull();
    expect(p.checks.forPullRequest(false)).toMatchObject([{ outcome: "skipped" }]);
    expect(p.leftBehind()).toEqual([]);
  });

  it("offers nothing without such a script", async () => {
    const p = await project({ build: "exit 0" }, "a\n", "b\n");
    expect(p.checks.status().commands).toEqual([]);
    expect(p.checks.forPullRequest(false)).toEqual([]);
    expect(await p.call("POST", "/run")).toBe(409);
    expect(readFileSync(path.join(p.root, "src/a.js"), "utf8")).toBe("b\n");
  });
});
