import { spawn } from "node:child_process";
import { afterEach, describe, expect, it } from "vitest";
import { othersShare, OWN_MARK, parseCpu, parseStat, snapshot } from "./perf-others.mjs";

const proc = (ppid, self, children = 0, more = {}) => ({ ppid, self, children, start: "1", own: false, ...more });
const snap = (total, procs, steal = 0) => ({
  at: 0,
  root: 50,
  rootParent: 40,
  cpu: { total, steal },
  procs: new Map(Object.entries(procs).map(([k, v]) => [Number(k), v])),
});

describe("e2e/perf-others.mjs: the CPU other programs took during a measurement", () => {
  it("reads a process whose name holds spaces and brackets, and the cpu line without guest time", () => {
    const stat = "77 (a) b (c) S 40 77 77 0 -1 4194560 1 2 3 4 10 20 30 40 20 0 1 0 9999 0 0";
    expect(parseStat(stat)).toEqual({ ppid: 40, self: 30, children: 70, start: "9999" });
    expect(parseCpu("cpu  1 2 3 4 5 6 7 8 9 10\ncpu0 1 1 1 1 1 1 1 1 1 1\n")).toEqual({ total: 36, steal: 8 });
  });

  const own = { own: true };
  const cases = [
    ["the test's own work is not counted", { 50: proc(40, 0, 0, own), 51: proc(50, 0, 0, own) }, { 50: proc(40, 200, 0, own), 51: proc(50, 700, 90, own) }, 0],
    ["another program's is", { 60: proc(1, 100) }, { 60: proc(1, 400) }, 0.3],
    ["a program that started since counts whole", {}, { 60: proc(1, 250) }, 0.25],
    ["a program that came and went counts through its parent", { 60: proc(1, 0) }, { 60: proc(1, 0, 300) }, 0.3],
    ["what it used before it ended does not", { 60: proc(1, 0), 61: proc(60, 900) }, { 60: proc(1, 0, 950) }, 0.05],
    ["nor when its parent ended with it", { 60: proc(1, 0), 61: proc(60, 10), 62: proc(61, 900) }, { 60: proc(1, 0, 960) }, 0.05],
    ["a pid used again is another program", { 60: proc(1, 900) }, { 60: proc(1, 100, 0, { start: "2" }) }, 0.1],
    [
      "orphans init waited for and the runner's earlier workers do not count",
      { 1: proc(0, 0), 40: proc(30, 0) },
      { 1: proc(0, 10, 500), 40: proc(30, 10, 500) },
      0.02,
    ],
    ["the test's process stays its own when its parent ends", { 52: proc(51, 0, 0, own) }, { 52: proc(1, 500) }, 0],
    ["kernel threads do not count", { 9: proc(2, 0) }, { 9: proc(2, 500) }, 0],
  ];
  it.each(cases)("%s", (_, before, after, share) => {
    expect(othersShare(snap(0, before), snap(1000, after))).toBeCloseTo(share, 5);
  });

  it("time the host gave to other virtual machines counts, and no time at all is no share", () => {
    expect(othersShare(snap(0, {}), snap(1000, {}, 400))).toBeCloseTo(0.4, 5);
    expect(othersShare(snap(5, {}), snap(5, {}))).toBe(0);
  });

  describe.runIf(process.platform === "linux")("on this machine", () => {
    const started = [];
    afterEach(() => started.splice(0).forEach((c) => c.kill("SIGKILL")));
    const start = (code, env = {}) => {
      const child = spawn(process.execPath, ["-e", code], { stdio: "ignore", env: { ...process.env, ...env } });
      started.push(child);
      return child;
    };
    const SPIN = "for (;;);";
    const IDLE = "setInterval(() => {}, 1e6)";

    it("a busy process is the test's by descent or by its mark, and another program's otherwise", async () => {
      const idle = start(IDLE);
      const spin = start(SPIN);
      const marked = start(SPIN, { [OWN_MARK]: String(idle.pid) });
      // The environment is the new program's only once it has started.
      await expect.poll(() => snapshot(idle.pid).procs.get(marked.pid)?.own).toBe(true);
      const ofTest = snapshot();
      const ofIdle = snapshot(idle.pid);
      expect(ofTest.procs.get(spin.pid).own).toBe(true);
      expect(ofIdle.procs.get(spin.pid).own).toBe(false);
      await new Promise((r) => setTimeout(r, 1000));
      const after = snapshot(idle.pid);
      const spun = after.procs.get(spin.pid).self - ofIdle.procs.get(spin.pid).self;
      expect(spun).toBeGreaterThan(0);
      expect(othersShare(ofIdle, after)).toBeGreaterThanOrEqual(spun / (after.cpu.total - ofIdle.cpu.total) - 1e-9);
    });
  });
});
