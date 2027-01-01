import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { MOVED, repoOf, verdict, watch } from "./fleet-check.mjs";

const run = (over = {}) => ({ id: 1, name: "ci", status: "completed", conclusion: "success", run_attempt: 1, html_url: "u", ...over });

/** GitHub as a list of looks: each `runs` call sees the next one, and the last one stays. */
function fake({ looks, main = ["p"], jobs = [] }) {
  let clock = 0;
  const seen = { said: [], cancelled: 0, reruns: 0, explained: 0 };
  const next = (list) => (list.length > 1 ? list.shift() : list[0]);
  return {
    seen,
    now: () => clock,
    sleep: async (ms) => void (clock += ms),
    say: (l) => seen.said.push(l),
    main: () => next(main),
    runs: () => next(looks),
    jobs: () => jobs,
    rerun: () => seen.reruns++,
    cancel: () => seen.cancelled++,
    explain: () => seen.explained++,
  };
}
const go = (io) => watch({ commit: "c", parent: "p", io });

describe("fleet-check", () => {
  it("finds the repository in every form of address", () => {
    for (const a of ["https://github.com/o/r", "https://github.com/o/r.git", "git@github.com:o/r.git"]) expect(repoOf(a)).toBe("o/r");
    expect(() => repoOf("/tmp/r")).toThrow(/github/);
  });

  it("is green once every run is, and waits for runs that appear late", async () => {
    expect(await go(fake({ looks: [[], [run({ status: "queued", conclusion: null })], [run()]] }))).toBe(0);
    const late = run({ id: 2, name: "desktop", conclusion: "failure" });
    expect(await go(fake({ looks: [[run()], [run(), late]], jobs: [{ conclusion: "failure" }] }))).toBe(1);
  });

  it("stops everything and says why when a run is red", async () => {
    const io = fake({ looks: [[run({ conclusion: "failure" })]], jobs: [{ conclusion: "failure" }] });
    expect(await go(io)).toBe(1);
    expect(io.seen).toMatchObject({ cancelled: 1, reruns: 0, explained: 1 });
  });

  it("reads a run that cancelled itself after a failed step as red, not as lost", () => {
    const cancelled = run({ conclusion: "cancelled" });
    expect(verdict(cancelled, [{ conclusion: "cancelled", steps: [{ conclusion: "failure" }] }])).toBe("red");
    expect(verdict(cancelled, [{ conclusion: "cancelled", steps: [] }])).toBe("lost");
  });

  it("runs a lost run once more, and only once", async () => {
    const lost = run({ conclusion: "cancelled" });
    const good = fake({ looks: [[lost], [lost], [run({ run_attempt: 2 })]] });
    expect(await go(good)).toBe(0);
    expect(good.seen.reruns).toBe(1);
    const bad = fake({ looks: [[lost], [run({ conclusion: "cancelled", run_attempt: 2 })]] });
    expect(await go(bad)).toBe(1);
    expect(bad.seen.reruns).toBe(1);
  });

  it("stops with 75 when main moved", async () => {
    const io = fake({ looks: [[run({ status: "in_progress", conclusion: null })]], main: ["p", "q"] });
    expect(await go(io)).toBe(MOVED);
    expect(io.seen.cancelled).toBe(1);
  });

  it("gives up when GitHub starts nothing", async () => {
    expect(await go(fake({ looks: [[]] }))).toBe(1);
  });

  it("has every workflow that checks a pull request check a landing too, for the same files", () => {
    const dir = join(import.meta.dirname, "..", ".github", "workflows");
    const pathsAfter = (yml, event) => new RegExp(`^ {2}${event}:\\n(?:(?: {4,}.*| {2,}#.*)\\n)*?( {4}paths:.*\\n(?: {6}- .*\\n)*)`, "m").exec(yml)?.[1];
    let checked = 0;
    for (const file of readdirSync(dir)) {
      const yml = readFileSync(join(dir, file), "utf8").replaceAll("\r\n", "\n");
      if (!/^ {2}pull_request:/m.test(yml)) continue;
      checked++;
      expect(yml, file).toMatch(/^ {2}push:\n {4}branches: \[(?:main, )?"fleet-check\/\*\*"\]$/m);
      if (file !== "ci.yml") expect(pathsAfter(yml, "push"), file).toBe(pathsAfter(yml, "pull_request"));
      // Without a pull request's number a group named after it alone would make landings cancel each other.
      expect(yml, file).not.toMatch(/group: .*pull_request\.number \}\}/);
    }
    expect(checked).toBe(9);
  });

  it("is the check the fleet runs", () => {
    const fleet = JSON.parse(readFileSync(join(import.meta.dirname, "..", "fleet.json"), "utf8"));
    expect(fleet).toMatchObject({ check: "node scripts/fleet-check.mjs", land: "main", public: true });
  });
});
