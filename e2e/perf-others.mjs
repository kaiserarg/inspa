// How much of the machine's CPU other programs took while a speed budget was measured (e2e/perf-fitness.ts).
//
// The load average can't say: it counts the test's own browser, daemon and dev server too, so an edit round read
// "busy" on a runner that ran nothing else. This counts the CPU time of every process that isn't the test's, plus the
// time the host gave to other virtual machines (steal). Linux only, from /proc; elsewhere there is no answer (null).
import { readdirSync, readFileSync } from "node:fs";

/** Set in the worker's environment, so a process it started is known as its own after its parent is gone. */
export const OWN_MARK = "INSPA_PERF_WORKER";

/** The kernel's thread parent: its threads work for whoever reads and writes, mostly the test. */
const KTHREADD = 2;

/**
 * One process from /proc/<pid>/stat: its parent, when it started, its own CPU time and that of its ended children, in
 * ticks. The name (field 2) may hold spaces and brackets, so the fields count from the last ")".
 */
export function parseStat(text) {
  const f = text.slice(text.lastIndexOf(")") + 2).split(" ");
  return { ppid: Number(f[1]), self: Number(f[11]) + Number(f[12]), children: Number(f[13]) + Number(f[14]), start: f[19] };
}

/** The `cpu` line of /proc/stat, ticks over all cores: `total`, and `steal`. Guest time is already in user time. */
export function parseCpu(text) {
  const n = text.slice(0, text.indexOf("\n")).trim().split(/\s+/).slice(1, 9).map(Number);
  return { total: n.reduce((a, b) => a + b, 0), steal: n[7] ?? 0 };
}

function read(path) {
  try {
    return readFileSync(path, "latin1");
  } catch {
    return null; // ended since it was listed, or another user's
  }
}

/** Every process now, and which are the test's: `root`, what descends from it, and what carries its mark. */
export function snapshot(root = process.pid) {
  const cpu = process.platform === "linux" ? read("/proc/stat") : null;
  if (!cpu) return null;
  const procs = new Map();
  for (const name of readdirSync("/proc")) {
    if (!/^\d+$/.test(name)) continue;
    const stat = read(`/proc/${name}/stat`);
    if (stat) procs.set(Number(name), parseStat(stat));
  }
  const mark = `${OWN_MARK}=${root}`;
  const known = new Map([[root, true]]);
  const isOwn = (pid) => {
    const seen = known.get(pid);
    if (seen !== undefined) return seen;
    const p = procs.get(pid);
    if (!p) return false;
    known.set(pid, false);
    const own = isOwn(p.ppid) || (read(`/proc/${pid}/environ`)?.split("\0").includes(mark) ?? false);
    known.set(pid, own);
    return own;
  };
  for (const [pid, p] of procs) p.own = isOwn(pid);
  return { at: performance.now(), root, rootParent: procs.get(root)?.ppid ?? 0, cpu: parseCpu(cpu), procs };
}

/**
 * The share of the whole machine's CPU (0 to 1) that went to other programs, or to other virtual machines, between
 * two snapshots. Programs that came and went in between count through the parent that waited for them. Not so for
 * init, which also inherits the test's orphans, nor for the test runner, whose ended children are earlier workers.
 */
export function othersShare(before, after) {
  const total = after.cpu.total - before.cpu.total;
  if (total <= 0) return 0;
  const same = (pid, p) => after.procs.get(pid)?.start === p.start;
  // What a process had used before it ended reaches its parent's count all at once: that part is not new. When the
  // parent has ended too, it went on to the nearest ancestor that hasn't.
  const ended = new Map();
  for (const [pid, p] of before.procs) {
    if (same(pid, p)) continue;
    let to = p.ppid;
    for (let up = before.procs.get(to); up && !same(to, up); up = before.procs.get(to)) to = up.ppid;
    ended.set(to, (ended.get(to) ?? 0) + p.self + p.children);
  }
  let ticks = Math.max(0, after.cpu.steal - before.cpu.steal);
  for (const [pid, p] of after.procs) {
    const old = before.procs.get(pid);
    const was = old?.start === p.start ? old : undefined;
    // `was.own`: the test's own process whose parent has ended since.
    if (p.own || was?.own || pid === KTHREADD || p.ppid === KTHREADD) continue;
    ticks += Math.max(0, p.self - (was?.self ?? 0));
    if (pid === 1 || pid === after.rootParent) continue;
    ticks += Math.max(0, p.children - (was?.children ?? 0) - (ended.get(pid) ?? 0));
  }
  return Math.min(1, ticks / total);
}
