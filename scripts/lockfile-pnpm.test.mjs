import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  checkLock,
  differingLines,
  firstDifference,
  generate,
  importInputs,
  peerRaces,
  PNPM_VERSION,
  pnpmEnv,
  ROOT,
  workspaceDirs,
  workspaceDrift,
  workspacePatterns,
} from "./lockfile-pnpm.mjs";

const temps = [];
const tempRepo = (files) => {
  const dir = mkdtempSync(join(tmpdir(), "lockfile-pnpm-test-"));
  temps.push(dir);
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(join(dir, path, ".."), { recursive: true });
    writeFileSync(join(dir, path), text);
  }
  return dir;
};
afterEach(() => {
  for (const dir of temps.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe("pnpm-lock.yaml from package-lock.json (#8)", () => {
  it("pins an exact pnpm", () => {
    expect(PNPM_VERSION).toMatch(/^\d+\.\d+\.\d+$/);
  });

  it("reads the packages list of pnpm-workspace.yaml", () => {
    const yaml = [
      "# comment",
      "packages:",
      '  - "packages/*"',
      "  - 'apps/*'",
      "  - examples/* # demo",
      "",
      "linkWorkspacePackages: true",
      "  - not/this",
    ].join("\n");
    expect(workspacePatterns(yaml)).toEqual(["packages/*", "apps/*", "examples/*"]);
    expect(workspacePatterns("linkWorkspacePackages: true\n")).toEqual([]);
  });

  it("finds the folders with a package.json that the globs match", () => {
    const dir = tempRepo({
      "packages/b/package.json": "{}",
      "packages/a/package.json": "{}",
      "packages/no-manifest/README.md": "",
      "packages/.e2e-copy/package.json": "{}",
      "tools/package.json": "{}",
    });
    expect(workspaceDirs(dir, ["packages/*", "tools", "missing/*"])).toEqual(["packages/a", "packages/b", "tools"]);
    expect(workspaceDirs(dir, ["packages/*", "!packages/.*"])).toEqual(["packages/a", "packages/b"]);
    expect(() => workspaceDirs(dir, ["packages/*", "!packages/a"])).toThrow(/only exclusion supported/);
    expect(() => workspaceDirs(dir, ["packages/**"])).toThrow(/only "dir\/\*" and "dir"/);
  });

  it("copies only the manifests and package-lock.json into the import", () => {
    const dir = tempRepo({
      "package.json": JSON.stringify({ workspaces: ["packages/*"] }),
      "pnpm-workspace.yaml": 'packages:\n  - "packages/*"\n',
      "package-lock.json": "{}",
      "packages/a/package.json": "{}",
      "packages/a/src/index.ts": "",
    });
    expect(importInputs(dir)).toEqual(["package.json", "pnpm-workspace.yaml", "package-lock.json", "packages/a/package.json"]);
  });

  it("runs the pinned pnpm's import in a clean copy, without npm's config", () => {
    const dir = tempRepo({
      "package.json": JSON.stringify({ workspaces: ["packages/*"] }),
      "pnpm-workspace.yaml": 'packages:\n  - "packages/*"\n',
      "package-lock.json": "{}",
      "packages/a/package.json": "{}",
      "node_modules/x/package.json": "{}",
    });
    const calls = [];
    const run = (command, args, opts) => {
      calls.push({ command, args, opts });
      expect(readFileSync(join(opts.cwd, "packages/a/package.json"), "utf8")).toBe("{}");
      expect(() => readFileSync(join(opts.cwd, "node_modules/x/package.json"))).toThrow();
      writeFileSync(join(opts.cwd, "pnpm-lock.yaml"), "lockfileVersion: '9.0'\n");
      return { status: 0, stdout: "", stderr: "" };
    };
    expect(generate(dir, { run, version: "10.34.9" })).toBe("lockfileVersion: '9.0'\n");
    expect(calls).toHaveLength(1);
    expect(calls[0].command).toBe("npx");
    expect(calls[0].args).toEqual(["--yes", "pnpm@10.34.9", "import"]);
    expect(Object.keys(calls[0].opts.env).some((k) => /^npm_/i.test(k))).toBe(false);

    const failing = () => ({ status: 1, stdout: "", stderr: "ERR_PNPM_X boom" });
    expect(() => generate(dir, { run: failing, version: "10.34.9" })).toThrow(/pnpm@10.34.9 import failed:\nERR_PNPM_X boom/);
  });

  it("drops npm's config variables from pnpm's environment", () => {
    const env = pnpmEnv({ PATH: "/bin", npm_config_legacy_peer_deps: "true", NPM_CONFIG_CACHE: "/c", npm_command: "install" });
    expect(env).toEqual({ PATH: "/bin", COREPACK_ENABLE_STRICT: "0" });
  });

  it("points at the first differing line", () => {
    expect(firstDifference("a\nb\n", "a\nb\n")).toBe(0);
    expect(firstDifference("a\nb\n", "a\nc\n")).toBe(2);
    expect(firstDifference("a\n", "a\nb\n")).toBe(2);
  });

  it("shows the lines that differ", () => {
    expect(differingLines("a\nb\nc\n", "a\nx\nc\n")).toEqual(["- 2: b", "+ 2: x"]);
    expect(differingLines("a\nc\n", "a\nb\nc\n")).toEqual(["+ 2: b"]);
    expect(differingLines("a\nb\n", "c\nd\n", 3)).toEqual(["- 1: a", "+ 1: c", "- 2: b", "… and 1 more"]);
  });

  it("the check imports again when one comes out differently, and fails a stale file with its differing lines", () => {
    const makes = (...texts) => {
      const left = [...texts];
      return Object.assign(() => left.shift(), { left });
    };
    const once = makes("same\n", "never asked for\n");
    expect(checkLock("same\n", once)).toEqual([]);
    expect(once.left).toHaveLength(1);
    expect(checkLock("vitest(jiti)\n", makes("vitest(vite)\n", "vitest(jiti)\n"))).toEqual([]);
    const stale = checkLock("old\n", makes("new\n", "new\n", "new\n"));
    expect(stale[0]).toMatch(/is not what .* in 3 tries \(first difference at line 1\)/);
    expect(stale.slice(2)).toEqual(["- 1: old", "+ 1: new"]);
  });

  it("finds a package whose peers depend on which workspace package asks for it first", () => {
    const lock = (root, a) => ({
      packages: {
        "": { devDependencies: root },
        "packages/a": { devDependencies: a },
        "node_modules/a": { link: true },
        "node_modules/vitest": { dependencies: { vite: "^8" }, peerDependencies: { vite: "^8", jsdom: "*" } },
      },
    });
    expect(peerRaces(lock({ vitest: "^4" }, { vitest: "^4", vite: "^8" }))).toEqual(["vitest needs vite: add vite to the root"]);
    expect(peerRaces(lock({ vitest: "^4", vite: "^8" }, { vitest: "^4", vite: "^8" }))).toEqual([]);
    expect(peerRaces(lock({ vitest: "^4" }, { vitest: "^4" }))).toEqual([]);
  });

  it("this repo: no package's peers in pnpm-lock.yaml depend on a race", () => {
    expect(peerRaces(JSON.parse(readFileSync(join(ROOT, "package-lock.json"), "utf8")))).toEqual([]);
  });

  it("this repo: both workspace definitions list the same globs, and npm stays turbo's package manager", () => {
    const manifest = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8"));
    expect(workspaceDrift(manifest, readFileSync(join(ROOT, "pnpm-workspace.yaml"), "utf8"))).toEqual([]);
    expect(workspaceDrift({ workspaces: ["packages/*"] }, 'packages:\n  - "apps/*"\n')).toHaveLength(1);
    // Turborepo runs tasks through the package manager package.json names; CI has npm and no pnpm (PR #122).
    expect(manifest.packageManager).toMatch(/^npm@\d+\.\d+\.\d+$/);
    expect(manifest.scripts.postinstall).toContain("lockfile-pnpm.mjs --postinstall");
  });
});
