/** Which installs run no scripts: see part-packages.ts. */
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { installListed, notePartPackages } from "./part-packages.js";

let dir: string;
beforeEach(() => {
  dir = realpathSync(mkdtempSync(path.join(tmpdir(), "inspa-part-packages-")));
});
afterEach(() => rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }));

const list = (root: string, pkg: object | string) => {
  mkdirSync(root, { recursive: true });
  writeFileSync(path.join(root, "package.json"), typeof pkg === "string" ? pkg : JSON.stringify(pkg));
};
/** Whether an install in `root` runs no scripts; undefined when none ran. */
const noScripts = async (root = dir, files = ["package.json"]) => {
  let said: boolean | undefined;
  expect(await installListed(root, files, async (_root, none) => ((said = none), "why"))).toBe(said === undefined ? null : "why");
  return said;
};
const saved = () => path.join(dir, ".inspa/part-packages.json");

it("is about what package.json lists, whichever field it is in", async () => {
  list(dir, { dependencies: { zod: "1" } });
  expect(await noScripts()).toBe(false);
  await notePartPackages(dir, ["motion"]);
  await notePartPackages(dir, ["@types/glow", "motion"]);
  expect(JSON.parse(readFileSync(saved(), "utf8"))).toEqual(["@types/glow", "motion"]);
  expect(await noScripts()).toBe(false);
  for (const field of ["dependencies", "devDependencies"]) {
    list(dir, { dependencies: { zod: "1" }, [field]: { zod: "1", "@types/glow": "1" } });
    expect(await noScripts()).toBe(true);
  }
  expect(await noScripts(dir, ["src/App.tsx"])).toBeUndefined();
});

it("holds for the project and every copy of it, whichever the part was added in", async () => {
  const design = path.join(dir, ".inspa/worktrees/designs/one/site");
  const copy = path.join(design, ".inspa/worktrees/1234/site");
  for (const root of [dir, design, copy]) list(root, { dependencies: { motion: "1" } });
  await notePartPackages(copy, ["motion"]);
  for (const root of [dir, design, copy]) expect(await noScripts(root)).toBe(true);
});

it("runs no scripts when it can't tell", async () => {
  list(dir, { dependencies: { zod: "1" } });
  await notePartPackages(dir, ["motion"]);
  list(dir, "{");
  expect(await noScripts()).toBe(true);
  list(dir, { dependencies: { zod: "1" } });
  writeFileSync(saved(), "[");
  await notePartPackages(dir, ["other"]);
  expect(await noScripts()).toBe(true);
});
