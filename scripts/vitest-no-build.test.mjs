// The unit tests start on a clone that was never built, as vitest.config.ts says: a config that imports a package's
// dist/ stops every test there, and nobody with a built clone sees it. So this runs vitest in a copy without dist/.
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, expect, it } from "vitest";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
/** What the run below reads: the configs, and the packages its tests import. */
const COPIED = ["package.json", "tsconfig.base.json", "vitest.config.ts", "scripts", "packages", "examples/ledgerly"];
const LEFT_OUT = new Set(["dist", "node_modules", ".inspa", ".turbo"]);
/** One test file for each import that once needed a build: the Next loader's, and the plugin's of the overlay. */
const TESTS = ["packages/next/test/loader.test.ts", "packages/vite-plugin/test/plugin-revs.test.ts"];

const link = (from, to) => symlinkSync(from, to, process.platform === "win32" ? "junction" : undefined);

/** Links every installed package of `from` into `to`, except this repository's own. */
function linkModules(from, to) {
  mkdirSync(to, { recursive: true });
  for (const name of readdirSync(from)) {
    if (!name.startsWith(".") && name !== "@inspa") link(path.join(from, name), path.join(to, name));
  }
}

let copy;
afterEach(() => copy && rmSync(copy, { recursive: true, force: true }));

it("vitest starts and passes in a clone that was never built", () => {
  copy = realpathSync(mkdtempSync(path.join(tmpdir(), "inspa-unbuilt-")));
  for (const name of COPIED) {
    if (!existsSync(path.join(ROOT, name))) continue;
    cpSync(path.join(ROOT, name), path.join(copy, name), { recursive: true, filter: (from) => !LEFT_OUT.has(path.basename(from)) });
  }
  linkModules(path.join(ROOT, "node_modules"), path.join(copy, "node_modules"));
  mkdirSync(path.join(copy, "node_modules/@inspa"));
  for (const name of readdirSync(path.join(copy, "packages"))) {
    link(path.join(copy, "packages", name), path.join(copy, "node_modules/@inspa", name));
    const own = path.join(ROOT, "packages", name, "node_modules");
    if (existsSync(own)) linkModules(own, path.join(copy, "packages", name, "node_modules"));
  }

  // Not as a worker of this run.
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith("VITEST")));
  const run = spawnSync(process.execPath, [path.join(ROOT, "node_modules/vitest/vitest.mjs"), "run", ...TESTS], {
    cwd: copy,
    env: { ...env, NO_COLOR: "1" },
    encoding: "utf8",
  });
  const output = run.stdout + run.stderr;
  expect(run.status, output).toBe(0);
  expect(output).toMatch(/Test Files\s+2 passed/);
});
