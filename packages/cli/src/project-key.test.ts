import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { plainRemote, projectKey } from "./project-key.js";

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), "inspa-key-"));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const folder = (...parts: string[]) => {
  const at = path.join(dir, ...parts);
  mkdirSync(at, { recursive: true });
  return at;
};
const repo = (at: string, remote: string) => {
  execFileSync("git", ["init", "-q"], { cwd: at });
  execFileSync("git", ["remote", "add", "origin", remote], { cwd: at });
  return at;
};
const keyOf = async (root: string) => (await projectKey(root)).key;

// Built at run time: nothing here may be shaped like a credential.
const signedIn = (rest: string) => `https://${["someone", "word"].join(":")}@${rest}`;

describe("what a project is kept under in Cloud", () => {
  it("tells two folders of one name apart, and stays with a folder that moves or is renamed", async () => {
    const one = folder("a", "app");
    const first = await projectKey(one);
    expect(first).toEqual({ key: expect.stringMatching(/^app #[0-9a-f]{10}$/), earlier: [], name: "app" });
    expect(await keyOf(folder("b", "app"))).not.toBe(first.key);
    const moved = path.join(folder("c"), "renamed");
    renameSync(one, moved);
    expect(await projectKey(moved)).toEqual(first);
  });

  it("is the same for a design's own copy, whichever looks first", async () => {
    const root = folder("app");
    const copy = folder("app", ".inspa", "worktrees", "blue");
    const key = await keyOf(copy);
    expect(await keyOf(root)).toBe(key);
    // Git sees nothing of it.
    expect(readFileSync(path.join(root, ".inspa", ".gitignore"), "utf8")).toContain("\n*\n");
  });

  it("is the same on a second computer, and differs between repositories and between folders of one", async () => {
    const here = repo(folder("here", "app"), "git@Example.com:team/app.git");
    const there = repo(folder("there", "app"), signedIn("example.com/team/app"));
    const other = repo(folder("other", "app"), "https://example.com/team/other.git");
    const key = await keyOf(here);
    expect(await keyOf(there)).toBe(key);
    expect(await keyOf(other)).not.toBe(key);
    const one = repo(folder("mono"), "https://example.com/team/mono.git");
    expect(await keyOf(folder("mono", "shop", "app"))).not.toBe(await keyOf(folder("mono", "admin", "app")));
    expect(await keyOf(one)).toMatch(/^mono #/);
  });

  it("keeps reading what it had when it gains an address or changes it", async () => {
    const root = folder("app");
    const random = await keyOf(root);
    repo(root, "https://example.com/team/app.git");
    const hosted = await projectKey(root);
    expect(hosted).toMatchObject({ earlier: [random], name: "app" });
    // A second computer, where the project was cloned, comes to the same one.
    expect(await keyOf(repo(folder("there", "app"), "git@example.com:team/app.git"))).toBe(hosted.key);
    execFileSync("git", ["remote", "set-url", "origin", "https://example.com/new/app.git"], { cwd: root });
    expect((await projectKey(root)).earlier).toEqual([random, hosted.key]);
    execFileSync("git", ["remote", "remove", "origin"], { cwd: root });
    expect((await projectKey(root)).earlier).toEqual([random, hosted.key]);
  });

  it.each([
    ["git@example.com:team/app.git", "example.com/team/app"],
    ["ssh://git@Example.com:22/team/app.git", "example.com/team/app"],
    [signedIn("example.com/team/app/"), "example.com/team/app"],
  ])("reads %s as one address", (url, plain) => expect(plainRemote(url)).toBe(plain));

  it("keeps a long name within what Cloud takes, tag and all", async () => {
    const key = await keyOf(folder("a".repeat(120)));
    expect(key).toHaveLength(100);
    expect(key).toMatch(/ #[0-9a-f]{10}$/);
  });

  it("stays the bare name when a random tag couldn't be kept", async () => {
    const root = folder("app");
    writeFileSync(path.join(root, ".inspa"), "a file where the folder would be");
    expect(await projectKey(root)).toEqual({ key: "app", earlier: [], name: "app" });
    const copy = folder("copy");
    cpSync(root, copy, { recursive: true });
    repo(copy, "https://example.com/team/app.git");
    expect(await keyOf(copy)).toBe(await keyOf(copy));
    expect(await keyOf(copy)).toMatch(/^copy #/);
  });
});
