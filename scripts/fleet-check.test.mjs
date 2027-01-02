import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { aheadOf, branchOf, countLost, MOVED, repoOf, verdict, watch } from "./fleet-check.mjs";

const run = (over = {}) => ({ id: 1, name: "ci", status: "completed", conclusion: "success", run_attempt: 1, html_url: "u", ...over });

/** GitHub as a list of looks: each `runs` call sees the next one, and the last one stays. */
function fake({ looks, main = ["p"], jobs = [] }) {
  let clock = 1;
  const seen = { said: [], cancelled: 0, reruns: 0, explained: 0 };
  const next = (list) => (list.length > 1 ? list.shift() : list[0]);
  return {
    seen,
    now: () => clock,
    sleep: async (ms) => void (clock += ms),
    say: (l) => seen.said.push(l),
    main: () => next(main),
    ahead: () => [],
    runs: () => next(looks),
    jobs: () => jobs,
    rerun: () => seen.reruns++,
    cancel: () => seen.cancelled++,
    explain: () => seen.explained++,
  };
}

/**
 * Landings that all start again whenever one of them lands, like the fleet's. Each needs `minutes` for its checks.
 * With `fresh`, a new quick landing arrives after every one that lands. Returns the names in the order they landed.
 */
async function landings(tasks, { fresh, rounds }) {
  const order = [];
  let open = tasks.map((t) => ({ ...t, lost: 0 }));
  for (let round = 0; round < rounds && open.length; round++) {
    let clock = 0;
    let main = "p";
    let sleepers = [];
    const on = (t) => (!t.dead && clock >= t.minutes * 60_000 ? run() : run({ status: "in_progress", conclusion: null }));
    const refs = open.map((t) => `${t.name}\trefs/heads/${branchOf({ parent: "p", lost: t.lost, commit: t.name })}`).join("\n");
    let left = open.length;
    const ends = open.map(async (t) => {
      const io = {
        ...fake({ looks: [[]] }),
        now: () => clock,
        sleep: (ms) => new Promise((wake) => sleepers.push({ at: clock + ms, wake })),
        main: () => main,
        ahead: () => aheadOf(refs, { parent: "p", lost: t.lost }),
        runs: (commit) => [on(open.find((o) => o.name === commit))],
      };
      const code = await watch({ commit: t.name, parent: "p", io });
      if (code === 0 && main === "p") {
        main = t.name;
        order.push(t.name);
      }
      left--;
    });
    while (left) {
      await new Promise((done) => setImmediate(done));
      if (!sleepers.length) continue;
      clock = Math.min(...sleepers.map((s) => s.at));
      const due = sleepers.filter((s) => s.at === clock);
      sleepers = sleepers.filter((s) => s.at !== clock);
      for (const s of due) s.wake();
    }
    await Promise.all(ends);
    open = open.filter((t) => t.name !== main).map((t) => ({ ...t, lost: t.lost + 1 }));
    if (fresh) open.push({ name: `fresh${round}`, minutes: 5, lost: 0 });
  }
  return order;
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

  it("lets a slow landing finish while quick ones keep coming", async () => {
    const order = await landings(
      [
        { name: "slow", minutes: 15 },
        { name: "quick", minutes: 5 },
      ],
      { fresh: true, rounds: 6 },
    );
    expect(order.slice(0, 2)).toEqual(["quick", "slow"]);
    expect(order).toHaveLength(6);
  });

  it("waits for a landing that lost more often only while that one can still land", async () => {
    const minutes = async (theirs) => {
      const io = { ...fake({ looks: [[]] }), ahead: () => ["other"] };
      io.runs = (commit) => (commit === "c" ? [run()] : theirs(io.now()));
      expect(await go(io)).toBe(0);
      return Math.floor(io.now() / 60_000);
    };
    const going = run({ status: "in_progress", conclusion: null });
    // Red or cancelled: at once. Green, but it never lands: a few minutes. Never done: before the fleet's limit.
    expect(await minutes(() => [run({ conclusion: "failure" }), going])).toBe(1);
    expect(await minutes(() => [run({ conclusion: "cancelled" })])).toBe(1);
    expect(await minutes(() => [run()])).toBe(4);
    expect(await minutes((now) => [now < 10 * 60_000 ? going : run()])).toBe(13);
    expect(await minutes(() => [going])).toBeLessThan(40);
  });

  it("checks again when the landing it waited for is on main", async () => {
    const io = { ...fake({ looks: [[run()]], main: ["p", "p", "p", "p", "p", "p", "q"] }), ahead: () => ["other"] };
    expect(await go(io)).toBe(MOVED);
  });

  it("lets only those first that lost more often on the same main", () => {
    const parent = "a".repeat(40);
    const ref = (commit, lost, on = parent) => `${commit}\trefs/heads/${branchOf({ parent: on, lost, commit })}`;
    const refs = [ref("b1", 3), ref("b2", 2), ref("b3", 10), ref("b4", 9, "c".repeat(40)), "b5\trefs/heads/fleet-check/b5", ""].join("\n");
    expect(aheadOf(refs, { parent, lost: 2 })).toEqual(["b1", "b3"]);
    expect(aheadOf("", { parent, lost: 0 })).toEqual([]);
  });

  it("counts a lost turn once for each main it was checked on", () => {
    const dir = mkdtempSync(join(tmpdir(), "fleet-check-"));
    try {
      const file = join(dir, "lost.json");
      expect(["p", "p", "q", "q", "r"].map((parent) => countLost(file, parent))).toEqual([0, 0, 1, 1, 2]);
    } finally {
      rmSync(dir, { recursive: true });
    }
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
