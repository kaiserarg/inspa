import { describe, expect, it } from "vitest";
import { checkScripts, newCheckErrors, parseCheckOutput, projectChecksSection } from "./project-checks.js";

describe("the project's check scripts", () => {
  it("takes lint and type check scripts only, linting first", () => {
    const pkg = { scripts: { build: "vite build", typecheck: "tsc --noEmit", prelint: "x", lint: "eslint .", "lint:fix": "eslint --fix", test: "vitest" } };
    expect(checkScripts(JSON.stringify(pkg))).toEqual([
      { name: "lint", command: "eslint ." },
      { name: "typecheck", command: "tsc --noEmit" },
    ]);
    expect(checkScripts("{ not json")).toEqual([]);
    expect(checkScripts('{"scripts":{"lint":"  ","dev":"vite"}}')).toEqual([]);
  });
});

describe("what the tools print", () => {
  const roots = ["/tmp/copy"];
  const cases: [string, string, unknown[]][] = [
    ["tsc", "src/a.tsx(3,7): error TS2322: Type 'x' is wrong.", [{ file: "src/a.tsx", line: 3, message: "Type 'x' is wrong.", rule: "TS2322" }]],
    ["tsc, pretty", "src/a.tsx:3:7 - error TS2322: Type 'x' is wrong.", [{ file: "src/a.tsx", line: 3, message: "Type 'x' is wrong.", rule: "TS2322" }]],
    ["tsc, no file", "error TS18003: No inputs were found.", [{ message: "No inputs were found.", rule: "TS18003" }]],
    [
      "ESLint, with a warning that doesn't fail it",
      "\n/tmp/copy/src/a.tsx\n  3:7   error    'x' is never used  no-unused-vars\n  9:1   warning  Console  no-console\n\n✖ 2 problems",
      [{ file: "src/a.tsx", line: 3, message: "'x' is never used", rule: "no-unused-vars" }],
    ],
    [
      "warnings alone, which a script can fail on",
      "/tmp/copy/src/a.tsx\n  9:1  warning  Console  no-console",
      [{ file: "src/a.tsx", line: 9, message: "Console", rule: "no-console" }],
    ],
    [
      "Next's lint",
      "./src/a.tsx\n3:7  Error: Do not use <img>.  @next/next/no-img-element",
      [{ file: "src/a.tsx", line: 3, message: "Do not use <img>.", rule: "@next/next/no-img-element" }],
    ],
    ["unix", "/tmp/copy/src/a.js:4:2: Missing semicolon.", [{ file: "src/a.js", line: 4, message: "Missing semicolon." }]],
    [
      "Biome",
      "src/a.ts:2:5 lint/suspicious/noDoubleEquals  FIXABLE  ━━━━━\n\n  × Use === instead of ==.\n",
      [{ file: "src/a.ts", line: 2, message: "Use === instead of ==.", rule: "lint/suspicious/noDoubleEquals" }],
    ],
    ["nothing it knows", "Segmentation fault", []],
  ];
  it.each(cases)("%s", (_, output, errors) => {
    expect(parseCheckOutput(output, roots)).toEqual(errors);
  });

  it("reads Windows paths", () => {
    expect(parseCheckOutput("C:\\copy\\src\\a.ts(1,1): error TS1: no", ["C:\\copy"])).toMatchObject([{ file: "src/a.ts" }]);
  });
});

describe("which errors are new", () => {
  const e = (line: number, message = "bad") => ({ file: "a.ts", line, message });
  it("ignores lines that moved, and picks the new one of two alike by its code", () => {
    const code = { before: () => "old()", after: (x: { line?: number }) => (x.line === 12 ? "old()" : "fresh()") };
    expect(newCheckErrors([e(10)], [e(3), e(12)], code)).toEqual([e(3)]);
    expect(newCheckErrors([e(10)], [e(11)], code)).toEqual([]);
    expect(newCheckErrors([e(10)], [e(12), e(12, "worse")], code)).toEqual([e(12, "worse")]);
    expect(newCheckErrors([], [e(1)], code)).toEqual([e(1)]);
  });
});

describe("the pull request's words", () => {
  it("says how each ended, also skipped, and keeps text from the tool from pinging or breaking out", () => {
    const body = projectChecksSection([
      { name: "lint", command: "eslint `x`", outcome: "failed", before: 2, errors: [{ file: "a.ts", line: 3, message: "@ana <b> `", rule: "r" }], more: 4 },
      { name: "typecheck", command: "tsc", outcome: "passed", errors: [] },
      { name: "tsc", command: "tsc", outcome: "skipped", errors: [] },
    ]).join("\n");
    expect(body).toContain("## Project checks");
    expect(body).toContain("- `lint` (`eslint 'x'`): 5 new errors (2 errors from before these changes)");
    expect(body).toContain("- `typecheck` (`tsc`): passed");
    expect(body).toContain("- `tsc` (`tsc`): skipped, not run");
    expect(body).toContain("…and 4 more");
    expect(body).not.toContain("@ana");
    expect(body).not.toContain("<b>");
    expect(projectChecksSection([])).toEqual([]);
  });
});
