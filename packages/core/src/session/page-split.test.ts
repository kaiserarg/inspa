import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { defaultRunner, type CommandRunner } from "../handoff.js";
import { buildProblem } from "./build-check.js";
import { handoffSession, type SessionHandoffOptions } from "./handoff.js";
import { choosePages, previewPages } from "./page-split.js";
import { checkpoint, createSession, recordHandoff, type Session } from "./session.js";

const sh = (cwd: string, ...args: string[]) => execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();

let dir: string;
let root: string;
let s: Session;

const write = (f: string, text: string) => {
  mkdirSync(path.dirname(path.join(root, f)), { recursive: true });
  writeFileSync(path.join(root, f), text);
};
const onBranch = (branch: string, f: string) => sh(root, "show", `${branch}:${f}`);
const changedOn = (branch: string) => sh(root, "diff", "--name-only", "origin/main", branch).split("\n").sort();

const card = (label: string) => `export const Card = () => <div>${label}</div>;\n`;
const page = (name: string, title: string) =>
  `import { Card } from "../Card";\nexport const ${name} = () => (\n  <main>\n    <h1>${title}</h1>\n    <Card />\n  </main>\n);\n`;
const app = (more = "", route = "") =>
  `import { Route, Routes } from "react-router-dom";\nimport { Home } from "./pages/Home";\nimport { Settings } from "./pages/Settings";\n${more}export const App = () => (\n  <Routes>\n    <Route path="/" element={<Home />} />\n    <Route path="/settings" element={<Settings />} />\n${route}  </Routes>\n);\n`;
const css = (ink: string) => `:root {\n  --ink: ${ink};\n}\n`;
/** A build that fails on an import that leads nowhere. */
const BUILD = `const fs = require("fs"), path = require("path");
for (const f of fs.readdirSync("src", { recursive: true })) {
  if (!f.endsWith(".tsx")) continue;
  for (const [, spec] of fs.readFileSync(path.join("src", f), "utf8").matchAll(/from "(\\.[^"]+)"/g))
    if (!fs.existsSync(path.join("src", path.dirname(f), spec) + ".tsx")) { console.error("missing " + spec + " in " + f); process.exit(1); }
}
`;

beforeEach(async () => {
  dir = mkdtempSync(path.join(tmpdir(), "inspa-page-split-"));
  const bare = path.join(dir, "remote.git");
  root = path.join(dir, "work");
  execFileSync("git", ["init", "--quiet", "--bare", "-b", "main", bare]);
  execFileSync("git", ["init", "--quiet", "-b", "main", root]);
  sh(root, "config", "user.email", "designer@example.com");
  sh(root, "config", "user.name", "Dee Signer");
  sh(root, "config", "commit.gpgsign", "false");
  write(".gitignore", ".inspa/\n");
  write("package.json", JSON.stringify({ name: "a", private: true, scripts: { build: "node build.js" } }));
  write("build.js", BUILD);
  write("src/App.tsx", app());
  write("src/Card.tsx", card("Card"));
  write("src/pages/Home.tsx", page("Home", "Home"));
  write("src/pages/Settings.tsx", page("Settings", "Settings"));
  write("src/theme.css", css("black"));
  sh(root, "add", ".");
  sh(root, "commit", "--quiet", "-m", "init");
  sh(root, "remote", "add", "origin", bare);
  sh(root, "push", "--quiet", "-u", "origin", "main");
  s = await createSession(root, { name: "Two pages" });
});

afterEach(() => rmSync(dir, { recursive: true, force: true }));

const step = (route: string, summary: string) => checkpoint(s, { kind: "prompt", prompt: summary, route });

/** One step on each page; the one on `/` changes the component both use. */
async function twoPages() {
  write("src/pages/Home.tsx", page("Home", "Welcome"));
  write("src/Card.tsx", card("Rounder card"));
  await step("/", "welcome");
  write("src/pages/Settings.tsx", page("Settings", "Preferences"));
  await step("/settings", "rename settings");
}

const run: CommandRunner = async (cmd, args, opts) => (cmd === "gh" ? { code: 127, stdout: "", stderr: "spawn gh ENOENT" } : defaultRunner(cmd, args, opts));
const send = (opts: Partial<SessionHandoffOptions> = {}) => handoffSession(s, { baseRef: "origin/main", run, pictures: false, ...opts });
const record = (r: Awaited<ReturnType<typeof send>>) => recordHandoff(s, { branch: r.branch, left: r.left, others: r.others });

describe("sending some pages", () => {
  it("two pages that share a component: one goes with the component, and a second send has the other", async () => {
    await twoPages();
    const before = await previewPages(s, {});
    expect(before.pages.map((p) => [p.route, p.also, p.with])).toEqual([
      ["/", ["/settings"], []],
      ["/settings", ["/"], []],
    ]);
    expect(before).toMatchObject({ left: [], files: 3, lines: 3 });
    expect(await previewPages(s, { leave: ["/settings"] })).toMatchObject({ left: ["/settings"], files: 2, lines: 2, steps: [1] });

    const first = await send({ leave: ["/settings"] });
    expect(first.left).toEqual(["/settings"]);
    expect(first.steps.map((x) => x.n)).toEqual([1]);
    expect(changedOn(first.branch)).toEqual(["src/Card.tsx", "src/pages/Home.tsx"]);
    await record(first);
    expect((await previewPages(s, {})).waiting).toEqual(["/settings"]);

    // A later edit of a page that went is pushed to the same branch, and the other page still stays out.
    write("src/pages/Home.tsx", page("Home", "Hello"));
    await step("/", "hello");
    const again = await send({ push: true });
    expect(again.branch).toBe(first.branch);
    expect(again.left).toEqual(["/settings"]);
    expect(changedOn(again.branch)).toEqual(["src/Card.tsx", "src/pages/Home.tsx"]);
    await record(again);

    const second = await send({ rest: true });
    expect(second.branch).toBe(`${first.branch}-2`);
    expect(second).toMatchObject({ left: ["/"], others: ["/"] });
    // The shared file goes along, as the other page needs it to look as designed.
    expect(changedOn(second.branch)).toEqual(["src/Card.tsx", "src/pages/Settings.tsx"]);
    await record(second);
    expect((await previewPages(s, {})).waiting).toEqual([]);
  }, 120_000);

  it("a shared file changed on the page that stays out still goes with the page that needs it", async () => {
    write("src/pages/Home.tsx", page("Home", "Welcome"));
    await step("/", "welcome");
    write("src/pages/Settings.tsx", page("Settings", "Preferences"));
    write("src/Card.tsx", card("Wide card"));
    await step("/settings", "preferences");
    const r = await send({ leave: ["/settings"] });
    expect(changedOn(r.branch)).toEqual(["src/Card.tsx", "src/pages/Home.tsx"]);
  }, 60_000);

  it("a new page stays out with its route", async () => {
    write("src/pages/Home.tsx", page("Home", "Welcome"));
    await step("/", "welcome");
    write("src/pages/About.tsx", page("About", "About"));
    write("src/App.tsx", app('import { About } from "./pages/About";\n', '    <Route path="/about" element={<About />} />\n'));
    await step("/", "an about page");
    const r = await send({ leave: ["/about"] });
    expect(changedOn(r.branch)).toEqual(["src/pages/Home.tsx"]);
  }, 60_000);

  it("pages that changed the same lines go together", async () => {
    write("src/theme.css", css("navy"));
    write("src/pages/Home.tsx", page("Home", "Welcome"));
    await step("/", "navy");
    write("src/theme.css", css("teal"));
    write("src/pages/Settings.tsx", page("Settings", "Preferences"));
    await step("/settings", "teal");
    const plan = await previewPages(s, { leave: ["/"] });
    expect(plan.pages.map((p) => p.with)).toEqual([["/settings"], []]);
    expect(plan.left).toEqual(["/", "/settings"]);
    await expect(send({ leave: ["/"] })).rejects.toThrow("Every page is unticked");
    // The later one can stay out alone: nothing builds on it.
    const r = await send({ leave: ["/settings"] });
    expect(onBranch(r.branch, "src/theme.css")).toContain("navy");
  }, 60_000);

  it("sends nothing when what is ticked doesn't build", async () => {
    await twoPages();
    await expect(send({ leave: ["/settings"], buildCheck: async () => "Settings is missing" })).rejects.toThrow(/doesn't build[\s\S]*Settings is missing/);
    expect(sh(root, "for-each-ref", "refs/heads/inspa", "refs/remotes/origin/inspa")).toBe("");
  }, 60_000);

  it("builds a copy of the commit, and doesn't hold a project to a build that failed before", async () => {
    const start = sh(root, "rev-parse", "HEAD");
    write("src/pages/Home.tsx", `import { Gone } from "./Gone";\n${page("Home", "Home")}`);
    sh(root, "commit", "--quiet", "-am", "broken");
    const broken = sh(root, "rev-parse", "HEAD");
    expect(await buildProblem(root, broken, start, [])).toContain("missing ./Gone");
    expect(await buildProblem(root, start, start, [])).toBeUndefined();
    expect(await buildProblem(root, broken, broken, [])).toBeUndefined();
    // Without a build script the imports of the changed files are looked up.
    write("package.json", "{}");
    sh(root, "commit", "--quiet", "-am", "no build");
    expect(await buildProblem(root, "HEAD", start, ["src/pages/Home.tsx"])).toContain("./Gone");
    expect(sh(root, "worktree", "list").split("\n")).toHaveLength(1);
  }, 60_000);

  it("a push keeps what was left out; a new pull request takes what no earlier one has", () => {
    const plan = { pages: ["/a", "/b", "/c"].map((route) => ({ route, with: [], fixed: false, also: [] })) };
    expect(choosePages(plan, { left: ["/b"] }, {})).toEqual({ leave: ["/b"], others: [] });
    expect(choosePages(plan, { left: ["/b"] }, { leave: [] })).toEqual({ leave: [], others: [] });
    expect(choosePages(plan, { left: ["/b", "/c"] }, { rest: true, leave: ["/c"] })).toEqual({ leave: ["/c", "/a"], others: ["/a"] });
  });
});
