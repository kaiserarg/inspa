/**
 * Keeps the Claude Code that Inspa runs new enough to know the newest models: its list of them is built into the
 * program. When the one in use has fallen behind, Inspa fetches the newest into its own folder (agent-fetch.ts) and
 * runs that one. The person's own install is never changed, and is used again once it has changed itself.
 *
 * Looked at every few hours while someone uses the chat. A version made within two days of the newest is left alone,
 * because a new one comes out most days and each is a 300 MB download.
 */
import { execFile } from "node:child_process";
import { closeSync, mkdirSync, openSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { claudeCodeMade, fetchClaudeCode, latestClaudeCode, type FetchClaudeOptions } from "./agent-fetch.js";

const DAY = 24 * 3_600_000;
const LOOK_AGAIN = 6 * 3_600_000;
const TRY_AGAIN = 30 * 60_000;
const CLOSE_ENOUGH = 2 * DAY;
/** A download that has held the lock this long was cut off. */
const LOCK_OLD = 30 * 60_000;

interface UpdateState {
  /** When to ask for the newest version again, in ms. */
  next?: number;
  /** The person's own install that Inspa's copy is newer than, as it was then. */
  behind?: { path: string; stamp: string };
  /** A version that didn't run on this computer: not fetched again. */
  broken?: string;
}

const folder = (dataDir: string) => join(dataDir, "claude");
const stateFile = (dataDir: string) => join(folder(dataDir), "update.json");

function readState(dataDir: string): UpdateState {
  try {
    const s = JSON.parse(readFileSync(stateFile(dataDir), "utf8")) as UpdateState | null;
    return s && typeof s === "object" ? s : {};
  } catch {
    return {};
  }
}

/** Changes when the program at `path` is updated. */
function stampOf(path: string): string | undefined {
  const s = statSync(path, { throwIfNoEntry: false });
  return s && `${s.size}:${s.mtimeMs}`;
}

/** The person's Claude Code at `path` is older than Inspa's copy, and hasn't changed since that was found. */
export function isBehind(dataDir: string, path: string): boolean {
  const { behind } = readState(dataDir);
  return !!behind && behind.path === path && behind.stamp === stampOf(path);
}

/** `path`'s own version, such as "2.1.358"; undefined when it doesn't say. */
export function claudeCodeVersion(path: string, env: NodeJS.ProcessEnv = process.env): Promise<string | undefined> {
  const [bin, args] = /\.[cm]?js$/.test(path) ? [process.execPath, [path, "--version"]] : [path, ["--version"]];
  return new Promise((done) => {
    execFile(bin, args, { timeout: 20_000, windowsHide: true, env }, (err, out) => done(err ? undefined : /^\d+\.\d+\.\d+/.exec(String(out).trim())?.[0]));
  });
}

const older = (a: string, b: string): boolean => a.localeCompare(b, "en", { numeric: true }) < 0;

export interface UpdateClaudeOptions extends Pick<FetchClaudeOptions, "dataDir" | "baseUrl" | "platform" | "fetch"> {
  /** The Claude Code in use. */
  path: string;
  env?: NodeJS.ProcessEnv;
  /** A download has begun. */
  onDownload?: () => void;
}

/** Fetch a newer Claude Code when the one in use has fallen behind. True: `findAgentExecutable` now finds the newer one. */
export async function updateClaudeCode(o: UpdateClaudeOptions): Promise<boolean> {
  const env = o.env ?? process.env;
  // Someone chose this one, or said that Claude Code must not update itself (its own setting).
  if (env.INSPA_CLAUDE_PATH?.trim() || /^(1|true)$/i.test(env.DISABLE_AUTOUPDATER?.trim() ?? "")) return false;
  const before = readState(o.dataDir);
  if ((before.next ?? 0) > Date.now()) return false;
  const unlock = lock(o.dataDir);
  if (!unlock) return false;
  const save = (s: UpdateState) => writeFileSync(stateFile(o.dataDir), JSON.stringify(s));
  const signal = AbortSignal.timeout(LOCK_OLD - 60_000);
  try {
    save({ ...before, next: Date.now() + TRY_AGAIN });
    const from = { ...o, env, signal };
    const now = await claudeCodeVersion(o.path, env);
    const latest = await latestClaudeCode(from);
    const done = { ...before, next: Date.now() + LOOK_AGAIN };
    if (!now || latest === before.broken || !older(now, latest)) {
      save(done);
      return false;
    }
    const [mine, newest] = await Promise.all([claudeCodeMade(now, from), claudeCodeMade(latest, from)]);
    if (mine && newest && newest - mine < CLOSE_ENOUGH) {
      save(done);
      return false;
    }

    o.onDownload?.();
    const got = await fetchClaudeCode(from);
    if ((await claudeCodeVersion(got.path, env)) !== got.version) {
      // It doesn't run on this computer: stay on the one that does.
      rmSync(dirname(got.path), { recursive: true, force: true });
      save({ ...done, broken: got.version });
      return false;
    }
    const stamp = o.path.startsWith(folder(o.dataDir)) ? undefined : stampOf(o.path);
    save({ next: done.next, ...(stamp ? { behind: { path: o.path, stamp } } : before.behind ? { behind: before.behind } : {}) });
    dropOlder(o.dataDir, got.version);
    return true;
  } finally {
    unlock();
  }
}

/** One download at a time on this computer; undefined when another Inspa has it. */
function lock(dataDir: string): (() => void) | undefined {
  const file = join(folder(dataDir), "update.lock");
  mkdirSync(folder(dataDir), { recursive: true });
  const held = statSync(file, { throwIfNoEntry: false });
  if (held && Date.now() - held.mtimeMs > LOCK_OLD) rmSync(file, { force: true });
  try {
    closeSync(openSync(file, "wx"));
  } catch {
    return undefined;
  }
  return () => rmSync(file, { force: true });
}

/** Inspa's earlier copies. One that is still running can't be deleted on Windows: it goes the next time. */
function dropOlder(dataDir: string, keep: string): void {
  for (const v of readdirSync(folder(dataDir))) {
    if (!/^\d+(\.\d+)*$/.test(v) || v === keep) continue;
    try {
      rmSync(join(folder(dataDir), v), { recursive: true, force: true });
    } catch {
      // In use.
    }
  }
}
