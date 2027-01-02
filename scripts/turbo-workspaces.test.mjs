// A browser test run that is stopped leaves its copy of the demo in examples/.e2e-*. Turbo's workspace globs match dot
// folders (npm's don't), so without an exclusion every later build stops at a second package named "ledgerly".
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, expect, it } from "vitest";

const repo = join(import.meta.dirname, "..");
const root = mkdtempSync(join(tmpdir(), "inspa-turbo-workspaces-"));
afterAll(() => rmSync(root, { recursive: true, force: true }));

it("turbo takes the demo and ignores copies of it that a stopped browser test run left", () => {
  const { packageManager, workspaces } = JSON.parse(readFileSync(join(repo, "package.json"), "utf8"));
  const write = (file, value) => {
    mkdirSync(join(root, file, ".."), { recursive: true });
    writeFileSync(join(root, file), JSON.stringify(value));
  };
  write("package.json", { name: "root", private: true, packageManager, workspaces });
  write("package-lock.json", { name: "root", lockfileVersion: 3, requires: true, packages: {} });
  write("turbo.json", { tasks: { build: {} } });
  for (const dir of ["ledgerly", ".e2e-editor-overlay-abc123"]) write(`examples/${dir}/package.json`, { name: "ledgerly", version: "0.0.0" });

  const turbo = join(repo, "node_modules", "turbo", "bin", "turbo");
  const r = spawnSync(process.execPath, [turbo, "ls", "--output=json"], {
    cwd: root,
    encoding: "utf8",
    env: { ...process.env, TURBO_TELEMETRY_DISABLED: "1", TURBO_NO_UPDATE_NOTIFIER: "1" },
  });
  expect(r.status, r.stderr).toBe(0);
  const paths = JSON.parse(r.stdout).packages.items.map((p) => p.path.replaceAll("\\", "/"));
  expect(paths).toEqual(["examples/ledgerly"]);
}, 30_000);
