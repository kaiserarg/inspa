/** Which installs run no scripts: see part-packages.ts. */
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { writeLibrarySettings } from "@inspa/core";
import { installListed, notePartPackages, runsNoScripts } from "./part-packages.js";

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

it("still can't tell about the project after a copy without its old part gets one", async () => {
  const copy = path.join(dir, ".inspa/worktrees/designs/one/site");
  for (const root of [dir, copy]) list(root, { dependencies: { zod: "1" } });
  const copied = { "src/glow.tsx": { part: "glow", from: "https://parts.example/glow.json" } };
  writeLibrarySettings(dir, { notes: {}, notComponents: [], copied });
  await notePartPackages(copy, ["motion"]);
  expect(runsNoScripts(dir)).toBe(true);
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

it("knows them in a project that was set up on another computer, which has no .inspa", async () => {
  const settings = { notes: {}, notComponents: [] };
  const copied = { "src/glow.tsx": { part: "glow", from: "https://parts.example/glow.json" } };
  list(dir, { dependencies: { zod: "1", motion: "1" } });
  writeLibrarySettings(dir, settings);
  expect(runsNoScripts(dir)).toBe(false);
  writeLibrarySettings(dir, { ...settings, copied, partPackages: ["motion"] });
  expect(runsNoScripts(dir)).toBe(true);
  writeLibrarySettings(dir, { ...settings, copied, partPackages: [] });
  expect(runsNoScripts(dir)).toBe(false);
  // Copied by a version that wrote no names there: only the computer it was done on can tell, by its own list.
  writeLibrarySettings(dir, { ...settings, copied });
  expect(runsNoScripts(dir)).toBe(true);
  await notePartPackages(dir, ["other"]);
  expect(runsNoScripts(dir)).toBe(true);
  writeFileSync(saved(), '["other"]');
  expect(runsNoScripts(dir)).toBe(false);
});

it("is about every package of a workspace, since one install is", async () => {
  const [site, docs] = [path.join(dir, "apps/site"), path.join(dir, "apps/docs")];
  list(dir, { workspaces: ["apps/*"] });
  list(site, { dependencies: { motion: "1" } });
  list(docs, { dependencies: { zod: "1" } });
  expect(runsNoScripts(docs)).toBe(false);
  await notePartPackages(site, ["motion"]);
  for (const root of [dir, site, docs]) expect(runsNoScripts(root)).toBe(true);
});
