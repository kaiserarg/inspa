// ci.yml's `plan` job outputs (#1687): the same selection as each shard's and perf's own plan before, as job outputs.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { CI_SHARDS, ciPlan, perfPlan } from "./affected.mjs";
import { ciJobPlan, ciJobPlanOutput, shardMatrix } from "./ci-plan.mjs";

const parse = (out) => Object.fromEntries(out.split("\n").map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1)]));
const planOf = (files) => parse(ciJobPlanOutput(ciJobPlan(files)));

describe("shardMatrix", () => {
  it("lists the shards that run, none for 0", () => {
    expect(shardMatrix(0)).toEqual([]);
    expect(shardMatrix(1)).toEqual([1]);
    expect(shardMatrix(CI_SHARDS)).toEqual([1, 2, 3, 4, 5, 6]);
  });

  it("refuses a count outside 0-6", () => {
    expect(() => shardMatrix(7)).toThrow();
    expect(() => shardMatrix(-1)).toThrow();
    expect(() => shardMatrix(1.5)).toThrow();
  });
});

describe("ciJobPlanOutput", () => {
  // Each case: the shards and perf that ran before #1687 (each job's own `--ci-plan` / `--perf-plan`) must be the ones
  // the plan job starts now, with the same projects.
  const cases = {
    "no product file (.claude/ only)": [".claude/settings.json"],
    "docs only": ["docs/company.md"],
    "cli/core": ["packages/cli/src/index.ts", "packages/core/src/index.ts"],
    "packages/ui": ["packages/ui/src/App.tsx"],
    "this workflow": [".github/workflows/ci.yml"],
  };
  for (const [name, files] of Object.entries(cases)) {
    it(`plans the same shards, projects and perf as before: ${name}`, () => {
      const out = planOf(files);
      const e2e = ciPlan(files);
      const perf = perfPlan(files);
      expect(JSON.parse(out.matrix)).toEqual(Array.from({ length: e2e.shards }, (_, i) => i + 1));
      expect(Number(out.shards)).toBe(e2e.shards);
      expect(out.all).toBe(String(e2e.all));
      expect(out.projects).toBe(e2e.projects.map((p) => `--project=${p}`).join(" "));
      expect(out.perf).toBe(String(perf.run));
      expect(out.summary).toBe(e2e.summary);
      expect(out.perf_summary).toBe(perf.summary);
    });
  }

  it("starts no shard and no perf for a change with no product file", () => {
    const out = planOf([".claude/settings.json", ".claude/skills/engineer/SKILL.md"]);
    expect(out.matrix).toBe("[]");
    expect(out.shards).toBe("0");
    expect(out.perf).toBe("false");
  });

  it("runs every shard and perf when CI itself changed", () => {
    const out = planOf([".github/workflows/ci.yml"]);
    expect(out.matrix).toBe("[1,2,3,4,5,6]");
    expect(out.all).toBe("true");
    expect(out.projects).toBe("");
    expect(out.perf).toBe("true");
  });

  it("writes one line per key, so $GITHUB_OUTPUT reads each", () => {
    const lines = ciJobPlanOutput(ciJobPlan(["packages/ui/src/App.tsx"])).split("\n");
    expect(lines.map((l) => l.slice(0, l.indexOf("=")))).toEqual(["all", "shards", "projects", "summary", "matrix", "perf", "perf_summary"]);
  });
});

// A landing waits for all of ci.yml, so its two long jobs are split over runners. Nothing may fall between the parts.
describe("ci.yml's split jobs", () => {
  const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8").replaceAll("\r\n", "\n");
  const yml = read("../.github/workflows/ci.yml");
  const job = (name) => new RegExp(`^ {2}${name}:\\n(?:(?: {4,}.*| {2,}#.*|)\\n)*`, "m").exec(yml)?.[0] ?? "";

  it("runs every perf test in one of its two parts", () => {
    const part = job("perf-part");
    // One part takes the tests that match, the other all the rest.
    expect([...part.matchAll(/^ {12}grep: (.*)$/gm)].map((m) => m[1]).sort()).toEqual(["--grep", "--grep-invert"]);
    expect(part).toContain('npx playwright test --project perf ${{ matrix.grep }} "$PERF_SECOND"');
    const second = new RegExp(/PERF_SECOND: "(.*)"/.exec(part)[1]);
    const titles = [...read("./perf.spec.ts").matchAll(/^test\("(.*)",/gm)].map((m) => m[1]);
    // Neither part is empty, and the long budgets test has its runner to itself.
    expect(titles.filter((t) => !second.test(t))).toEqual(["the editor, the daemon and the edit loop stay within the speed budgets"]);
    expect(titles.filter((t) => second.test(t)).length).toBeGreaterThan(1);
  });

  it("has one `perf` job that fails unless every part passed", () => {
    const perf = job("perf");
    expect(perf).toContain("needs: [plan, perf-part]");
    expect(perf).toContain("PARTS: ${{ needs.perf-part.result }}");
    expect(perf).toContain('run: test "$PARTS" = success');
    expect(perf).not.toContain("continue-on-error");
  });

  it("runs every shard of the unit tests", () => {
    const unit = job("unit");
    const shards = /shard: \[([\d, ]+)\]/.exec(unit)[1].split(",").map(Number);
    expect(shards).toEqual(shards.map((_, i) => i + 1));
    expect(unit).toContain(`node e2e/affected.mjs --vitest --shard=\${{ matrix.shard }}/${shards.length}`);
  });
});
