// Fix with AI for a project that doesn't start, against a real dev server of a tiny app; the AI is a stand-in.
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import * as dataApi from "../../data-api.js";
import { startLauncherServer, type LauncherServer } from "../server.js";
import { applyEdits, putBack } from "../start-fix.js";
import type { FixView } from "./fix.js";

const tmp = realpathSync(mkdtempSync(path.join(tmpdir(), "inspa-start-fix-")));
process.on("exit", () => rmSync(tmp, { recursive: true, force: true }));
const servers: LauncherServer[] = [];
afterEach(async () => {
  vi.restoreAllMocks();
  await Promise.all(servers.splice(0).map((s) => s.close()));
});

/** An app that stops at once while `broken` is in its settings. */
function project(name: string): string {
  const dir = path.join(tmp, name);
  mkdirSync(dir, { recursive: true });
  writeFileSync(path.join(dir, "vite.config.js"), 'export const mode = "broken";\n');
  writeFileSync(path.join(dir, "package.json"), JSON.stringify({ name, private: true, type: "module", scripts: { dev: "node dev.mjs" } }));
  writeFileSync(
    path.join(dir, "dev.mjs"),
    `import { createServer } from "node:http";
import { mode } from "./vite.config.js";
if (mode === "broken") { console.error("Error: odd mode"); process.exit(1); }
createServer((_q, r) => r.end("ok")).listen(Number(process.argv[process.argv.indexOf("--port") + 1]), "localhost");
`,
  );
  return dir;
}

async function run(dir: string, ...answers: object[]) {
  const prompts: string[] = [];
  vi.spyOn(dataApi, "editAgentOf").mockReturnValue({
    name: "claude",
    planOpen: async (_task: unknown, prompt: string) => {
      prompts.push(prompt);
      return `Here it is: ${JSON.stringify(answers.shift())}`;
    },
  } as never);
  const sessions = { open: () => Promise.reject(new Error("unused")), list: () => [], stop: async () => false, closeAll: async () => {} };
  const s = await startLauncherServer({ port: 0, sessions });
  servers.push(s);
  const post = async <T>(route: string) =>
    (await (
      await fetch(new URL(route, s.url), {
        method: "POST",
        headers: { "content-type": "application/json", "x-inspa-token": s.token },
        body: JSON.stringify({ path: dir, reason: "Your app stopped.", log: "Error: odd mode" }),
      })
    ).json()) as T;
  let view = await post<FixView>("/api/launcher/fix/start");
  expect(view).toMatchObject({ status: "running", text: "Working out what went wrong" });
  while (view.status === "running") {
    await new Promise((ok) => setTimeout(ok, 50));
    view = (await (await fetch(new URL(`/api/launcher/fix?path=${encodeURIComponent(dir)}`, s.url))).json()) as FixView;
  }
  return { view, prompts, post };
}
const settings = (dir: string) => readFileSync(path.join(dir, "vite.config.js"), "utf8");

describe("Fix with AI for a project that doesn't start", () => {
  it("takes back what didn't help, tells the AI, keeps what did, and can undo it", async () => {
    const dir = project("fixed");
    const { view, prompts, post } = await run(
      dir,
      { why: "Wrong guess.", edits: [{ file: "extra.js", replace: "// more\n" }] },
      { why: "Its settings had an unknown mode.", edits: [{ file: "vite.config.js", find: '"broken"', replace: '"fine"' }] },
    );
    expect(view).toEqual({ status: "done", text: "Its settings had an unknown mode.", files: ["vite.config.js"] });
    expect(existsSync(path.join(dir, "extra.js"))).toBe(false);
    expect(settings(dir)).toContain('"fine"');
    expect(prompts[0]).toContain("Error: odd mode");
    expect(prompts[1]).toContain("Wrong guess.");
    expect(await post("/api/launcher/fix/undo")).toEqual({ ok: true });
    expect(settings(dir)).toContain('"broken"');
  }, 60_000);

  it("says what only the person can do, and leaves the files alone when nothing works", async () => {
    const dir = project("stuck");
    const asked = await run(dir, { why: "It needs a license.", person: "Ask your team for the license key." });
    expect(asked.view).toMatchObject({ status: "failed", text: "It needs a license. Ask your team for the license key." });
    const bad = { why: "No.", edits: [{ file: "vite.config.js", find: '"broken"', replace: '"broken" ' }] };
    const { view } = await run(dir, { why: "No.", edits: [{ file: "../x.js", replace: "" }] }, bad, bad);
    expect(view).toMatchObject({ status: "failed", text: expect.stringContaining("tried 3 ways"), files: [] });
    expect(settings(dir)).toBe('export const mode = "broken";\n');
    expect(existsSync(path.join(tmp, "x.js"))).toBe(false);
  }, 60_000);
});

describe("applyEdits", () => {
  it("changes nothing outside the project, no secrets, and nothing when one change can't be made", () => {
    const dir = project("edits");
    for (const file of ["../a.js", ".env.local", ".git/config", "node_modules/a/index.js", path.join(tmp, "a.js")])
      expect(() => applyEdits(dir, [{ file, replace: "x" }]), file).toThrow("doesn't let it change");
    const good = { file: "vite.config.js", find: "broken", replace: "fine" };
    expect(() => applyEdits(dir, [good, { file: "dev.mjs", find: "nowhere", replace: "" }])).toThrow("exactly once");
    expect(settings(dir)).toContain("broken");
  });

  it("keeps a file's own line endings, and undo leaves a file that was changed again", () => {
    const dir = project("endings");
    const file = path.join(dir, "vite.config.js");
    writeFileSync(file, "a\r\nb\r\n");
    const changed = applyEdits(dir, [{ file: "vite.config.js", find: "a\nb", replace: "a\nc" }]);
    expect(settings(dir)).toBe("a\r\nc\r\n");
    writeFileSync(file, "mine");
    expect(putBack(changed)).toBe(false);
    expect(settings(dir)).toBe("mine");
  });
});
