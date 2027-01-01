/**
 * Whether the process in a project's `.inspa/lock` is an Inspa that has the project open. A process number alone doesn't
 * say so: an Inspa that was ended by force (on Windows every closed project's is) leaves its lock behind, and the system
 * gives its number to another program, which Inspa must neither wait for nor stop.
 */
import { execFile } from "node:child_process";
import { realpathSync } from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import { isPidAlive, readProjectLock, SCRATCH_DIR, type LockInfo } from "@inspa/core";
import { launcherUrlOf } from "./launcher/reach.js";

/** The longest an Inspa takes to say its address: the longest start of an app, and some. */
const STARTING_MS = 15 * 60_000;

/** The name of the program that runs as `pid`; null when the system doesn't say. */
async function programOf(pid: number): Promise<string | null> {
  const [cmd, args] = process.platform === "win32" ? ["tasklist", ["/FI", `PID eq ${pid}`, "/FO", "CSV", "/NH"]] : ["ps", ["-p", String(pid), "-o", "comm="]];
  try {
    const { stdout } = await promisify(execFile)(cmd as string, args as string[], { timeout: 5000, windowsHide: true });
    const said = process.platform === "win32" ? /^"([^"]+)"/m.exec(stdout)?.[1] : stdout.trim();
    return said ? path.basename(said).toLowerCase() : null;
  } catch {
    return null;
  }
}

/** `p` in one spelling: links followed, and no capitals where the disk doesn't tell them apart. */
function samePlace(p: string): string {
  let real = path.resolve(p);
  try {
    real = realpathSync(real);
  } catch {
    // Gone: as it is written.
  }
  return process.platform === "linux" ? real : real.toLowerCase();
}

/** What answers at `url`: this project's Inspa, something else (or nothing), or no answer in time. */
async function answers(url: string, root: string): Promise<"inspa" | "other" | "late"> {
  try {
    const res = await fetch(new URL("api/config", url), { signal: AbortSignal.timeout(3000), redirect: "error" });
    const at = ((await res.json()) as { root?: unknown } | null)?.root;
    if (typeof at !== "string") return "other";
    // While a design is open, its folder answers, which is inside the project's `.inspa`.
    const project = samePlace(root);
    return samePlace(at) === project || samePlace(at).startsWith(path.join(project, SCRATCH_DIR) + path.sep) ? "inspa" : "other";
  } catch (e) {
    return (e as Error).name === "TimeoutError" ? "late" : "other";
  }
}

export async function holderIsInspa(root: string, holder: LockInfo, program: typeof programOf = programOf): Promise<boolean> {
  const url = launcherUrlOf(holder.url);
  const said = url ? await answers(url, root) : "late";
  if (said !== "late") return said === "inspa";
  const name = await program(holder.pid);
  if (name && !/node|bun|inspa/.test(name)) return false;
  return url !== null || Date.now() - Date.parse(holder.startedAt) < STARTING_MS;
}

/** The other Inspa that has the project open and answers for it; null when there is none. */
export async function openElsewhere(root: string): Promise<{ pid: number; url: string } | null> {
  const holder = readProjectLock(root);
  const url = launcherUrlOf(holder?.url);
  if (!holder || !url || holder.pid === process.pid || !isPidAlive(holder.pid)) return null;
  if ((await answers(url, root)) !== "inspa") return null;
  const name = await programOf(holder.pid);
  return name && /node|bun|inspa/.test(name) ? { pid: holder.pid, url } : null;
}
