import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { designValues } from "./design-values.js";
import { snapLine } from "./edit/system-fix.js";
import { checkBranch, defaultRunner, designCheckSection } from "./handoff.js";

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

const git = (cwd: string, ...args: string[]) => execFileSync("git", args, { cwd, encoding: "utf8" }).trim();

/** A repository whose app is in `sub`, with a token file and one page; returns the app folder and both commits. */
function project(before: string, after: string, sub = "") {
  const repo = mkdtempSync(join(tmpdir(), "inspa-values-"));
  dirs.push(repo);
  const root = join(repo, sub);
  mkdirSync(join(root, "src"), { recursive: true });
  git(repo, "init", "-q", "-b", "main");
  git(repo, "config", "user.name", "t");
  git(repo, "config", "user.email", "t@localhost");
  git(repo, "config", "core.autocrlf", "false");
  writeFileSync(join(root, "src/tokens.css"), ":root {\n  --color-accent: #2b59ff;\n  --space-3: 12px;\n}\n");
  writeFileSync(join(root, "src/Page.tsx"), before);
  git(repo, "add", "-A");
  git(repo, "commit", "-q", "-m", "base", "--no-gpg-sign");
  const base = git(repo, "rev-parse", "HEAD");
  writeFileSync(join(root, "src/Page.tsx"), after);
  git(repo, "commit", "-qam", "change", "--no-gpg-sign");
  return { repo, root, base, head: git(repo, "rev-parse", "HEAD") };
}

const OLD = `export const Old = () => <p style={{ color: "#ff0000" }}>old</p>;\n`;
const NEW = `${OLD}export const New = () => <div style={{ padding: 12, color: "#2b59fe", margin: "13px" }} />;\n`;

describe("designValues", () => {
  it.each(["", "apps/web"])("lists only what the design added, named from the app's folder (%j)", async (sub) => {
    const p = project(OLD, NEW, sub);
    const values = await designValues(p);
    expect(values.map((v) => [v.file, v.line, v.value, v.token, v.usable])).toEqual([
      ["src/Page.tsx", 2, "12", "--space-3", true],
      ["src/Page.tsx", 2, "#2b59fe", "--color-accent", true],
      ["src/Page.tsx", 2, "13px", undefined, false],
    ]);
    expect(new Set(values.map((v) => v.id)).size).toBe(3);
  });

  it("lists nothing when the design added no such value", async () => {
    expect(await designValues(project(OLD, `${OLD}export const n = 1;\n`))).toEqual([]);
  });

  it("says in the pull request's text what was kept on purpose, also after lines above it moved", async () => {
    const p = project(OLD, NEW);
    const color = (await designValues(p)).find((v) => v.value === "#2b59fe")!;
    writeFileSync(join(p.root, "src/Page.tsx"), `// moved down\n${NEW}`);
    git(p.repo, "commit", "-qam", "moved", "--no-gpg-sign");
    const check = await checkBranch({
      root: p.root,
      branch: "HEAD",
      baseRef: p.base,
      base: p.base,
      remote: "origin",
      run: defaultRunner,
      onPurpose: [color.id],
    });
    const text = designCheckSection(check).join("\n");
    expect(text).toContain("2 hard-coded values added");
    expect(text).toContain("1 kept as written, on purpose:\n\n- `src/Page.tsx:3` color `#2b59fe`");
  });
});

describe("snapLine on what a design check flags", () => {
  it.each([
    ["style={{ padding: 12 }}", "12", "src/a.tsx", 'style={{ padding: "var(--t)" }}'],
    ["<p fontSize={13}>", "13", "src/a.tsx", '<p fontSize={"var(--t)"}>'],
    ["{ width: 12, marginTop: 12 }", "12", "src/a.ts", '{ width: 12, marginTop: "var(--t)" }'],
    ['padding: "12px 8px"', "12px", "src/a.tsx", 'padding: "var(--t) 8px"'],
    ['className="text-[13px]"', "13px", "src/a.tsx", 'className="text-[length:var(--t)]"'],
    ['className="bg-[#fff]"', "#fff", "src/a.tsx", 'className="bg-[var(--t)]"'],
  ])("writes the token in %j", (line, value, file, after) => {
    expect(snapLine(line, value, "--t", file)).toBe(after);
  });

  it.each([
    ["const size = 12;", "12", "src/a.tsx"],
    ["padding: 12", "12", "src/a.css"],
  ])("leaves %j alone", (line, value, file) => {
    expect(snapLine(line, value, "--t", file)).toBeNull();
  });
});
