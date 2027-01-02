/**
 * Does what is about to be sent build? Checked on a copy of the commit (a worktree under `.inspa/`, removed after),
 * with the project's `build` script. A project without one has the imports of the changed files looked up instead.
 * A project that doesn't build without the change either is not held to it.
 */
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, readFile, rm } from "node:fs/promises";
import path from "node:path";
import ts = require("typescript");
import { draftImportResolver } from "../draft-imports.js";
import { repoPaths } from "../edit/git.js";
import { defaultRunner } from "../handoff.js";
import { importedFile } from "../library.js";
import { ensureScratchDir, SCRATCH_DIR } from "../scratch.js";
import { removeWorktree } from "../worktree.js";
import { prepareDesign } from "./designs.js";

const BUILD_TIMEOUT_MS = 10 * 60_000;

/** `npm run build` in `cwd`: whether it worked, and the end of what it printed. */
function build(cwd: string): Promise<{ ok: boolean; output: string }> {
  return new Promise((done) => {
    const windows = process.platform === "win32";
    const child = spawn(windows ? "npm.cmd" : "npm", ["run", "build"], {
      cwd,
      shell: windows,
      windowsHide: true,
      stdio: ["ignore", "pipe", "pipe"],
      detached: !windows,
    });
    let output = "";
    const keep = (d: Buffer) => (output = (output + d.toString()).slice(-4000));
    child.stdout?.on("data", keep);
    child.stderr?.on("data", keep);
    const stop = setTimeout(() => {
      output += "\nThe build took too long.";
      try {
        if (windows || !child.pid) child.kill();
        else process.kill(-child.pid, "SIGKILL");
      } catch {
        child.kill();
      }
    }, BUILD_TIMEOUT_MS);
    const end = (ok: boolean) => {
      clearTimeout(stop);
      done({ ok, output });
    };
    child.on("error", (e) => {
      output += e.message;
      end(false);
    });
    child.on("close", (code) => end(code === 0));
  });
}

/** The first relative import of the changed files that leads nowhere in `app`. */
async function missingImport(app: string, files: readonly string[]): Promise<string | undefined> {
  const resolve = draftImportResolver(app);
  for (const file of files) {
    if (!/\.[cm]?[jt]sx?$/.test(file) || !existsSync(path.join(app, file))) continue;
    for (const f of ts.preProcessFile(await readFile(path.join(app, file), "utf8"), true, true).importedFiles) {
      // `?raw` and the like are the bundler's, not part of the file's name.
      const spec = f.fileName.replace(/[?#].*$/, "");
      if (spec.startsWith(".") && !importedFile(app, resolve, spec, file)) return `${file} imports ${f.fileName}, which isn't there.`;
    }
  }
  return undefined;
}

/** Runs `check` in a copy of the project at `commit`. */
async function inCopy<T>(root: string, commit: string, check: (app: string) => Promise<T>): Promise<T> {
  const { top, prefix } = await repoPaths(root);
  const dir = path.join(path.resolve(root), SCRATCH_DIR, "worktrees", `build-check-${randomUUID()}`);
  await ensureScratchDir(root);
  await mkdir(path.dirname(dir), { recursive: true });
  const added = await defaultRunner("git", ["worktree", "add", "--detach", "--quiet", dir, commit], { cwd: top });
  if (added.code !== 0) throw new Error(`git worktree add failed: ${added.stderr.trim()}`);
  try {
    const app = path.resolve(dir, prefix);
    await mkdir(app, { recursive: true });
    await prepareDesign(root, app, dir);
    return await check(app);
  } finally {
    await removeWorktree(top, dir).catch(() => undefined);
    await rm(dir, { recursive: true, force: true }).catch(() => undefined);
  }
}

const hasBuild = async (app: string) => {
  try {
    return typeof (JSON.parse(await readFile(path.join(app, "package.json"), "utf8")) as { scripts?: { build?: unknown } }).scripts?.build === "string";
  } catch {
    return false;
  }
};

/** Why `commit` doesn't build, or undefined when it does. `start`: what it was made from. `files`: the changed ones. */
export async function buildProblem(root: string, commit: string, start: string, files: readonly string[]): Promise<string | undefined> {
  const failed = await inCopy(root, commit, async (app) => {
    if (!(await hasBuild(app))) return missingImport(app, files);
    const r = await build(app);
    return r.ok ? undefined : r.output.trim() || "The build failed.";
  });
  if (failed === undefined) return undefined;
  const before = await inCopy(root, start, async (app) => ((await hasBuild(app)) ? (await build(app)).ok : true));
  return before ? failed : undefined;
}
