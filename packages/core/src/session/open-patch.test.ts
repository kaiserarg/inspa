// Patches from someone else, on real git repos: one saved by Export, ones made by plain git, and ones made to do harm.
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { deflateSync } from "node:zlib";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { exportPatch } from "../export/project.js";
import { createDesign, listDesigns } from "./designs.js";
import { openPatch, patchName, planPatch } from "./open-patch.js";
import { checkpoint, undo } from "./session.js";

let dir: string;
let app: string;
const run = (cwd: string, args: string[], input?: string) =>
  execFileSync("git", ["-c", "user.name=T", "-c", "user.email=t@example.com", ...args], { cwd, maxBuffer: 1e9, ...(input === undefined ? {} : { input }) });
const git = (cwd: string, ...args: string[]) => run(cwd, args).toString();
const write = (root: string, files: Record<string, string | Buffer>) => {
  for (const [file, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, file)), { recursive: true });
    writeFileSync(join(root, file), text);
  }
};
const commit = (root: string, message = "start") => {
  git(root, "add", "-A");
  git(root, "commit", "-qm", message);
  return git(root, "rev-parse", "HEAD").trim();
};
const ten = (changed: Record<number, string> = {}) => Array.from({ length: 10 }, (_, i) => `${changed[i + 1] ?? `line ${i + 1}`}\n`).join("");
const clone = (name = "copy") => {
  const to = join(dir, name);
  git(dir, "clone", "-q", "-c", "core.autocrlf=false", app, to);
  return to;
};
/** What must be the same after a patch was looked at, refused or opened. */
const stateOf = (root: string) => ({
  head: git(root, "rev-parse", "HEAD"),
  status: git(root, "--no-optional-locks", "status", "--porcelain", "-uall"),
  app: readFileSync(join(root, "src/App.tsx"), "utf8"),
});
const objects = (root: string) => git(root, "count-objects", "-v");
/** The patch plain git makes of `files` in a copy. */
function plainPatch(files: Record<string, string | Buffer>, ...args: string[]): Buffer {
  const from = clone(`from-${Math.random()}`);
  write(from, files);
  git(from, "add", "-A", "-f");
  return run(from, ["diff", "--cached", ...args]);
}
const newFile = (file: string, text = "x", mode = "100644") =>
  Buffer.from(`diff --git a/${file} b/${file}\nnew file mode ${mode}\n--- /dev/null\n+++ b/${file}\n@@ -0,0 +1 @@\n+${text}\n`);

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "inspa patch-"));
  app = join(dir, "My shop");
  write(app, { "src/App.tsx": ten(), "src/[id].tsx": "id\n", "logo.bin": Buffer.from([0, 1, 2, 3]), ".gitignore": "node_modules\n.inspa\n.env\n" });
  git(app, "init", "-q", "-b", "main");
  git(app, "config", "core.autocrlf", "false");
  commit(app);
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

/** A design of the app with one change, as Export saves it. */
async function exported() {
  const s = await createDesign(app, { name: "Calmer header" });
  write(s.root, { "src/App.tsx": ten({ 2: "calm" }), "src/New.tsx": "new\n", "logo.bin": Buffer.from([0, 9, 9, 9, 0]) });
  rmSync(join(s.root, "src/[id].tsx"));
  await checkpoint(s, { kind: "text", summary: "edit", route: "/" });
  return exportPatch(s.root);
}

it("an exported patch becomes a design of one step, from the commit it was made on, and nothing else changes", async () => {
  const start = git(app, "rev-parse", "HEAD").trim();
  const { name, patch } = await exported();
  expect(patch.toString().split("\n")[0]).toBe(`base-commit: ${start}`);
  const copy = clone();
  write(copy, { "src/App.tsx": ten({ 2: "theirs" }) });
  commit(copy, "the same line, later");
  write(copy, { "src/App.tsx": ten({ 2: "theirs", 9: "not committed" }) });
  const other = await createDesign(copy, { name: "Mine" });
  const [before, had] = [stateOf(copy), objects(copy)];

  const plan = await planPatch(copy, patch);
  expect(plan).toEqual({
    base: start,
    older: true,
    files: [
      { file: "logo.bin", status: "changed" },
      { file: "src/App.tsx", status: "changed" },
      { file: "src/New.tsx", status: "added" },
      { file: "src/[id].tsx", status: "deleted" },
    ],
  });
  // Looking at it leaves nothing behind in the repo.
  expect(objects(copy)).toBe(had);

  const s = await openPatch(copy, { name: patchName(copy, name), file: name, patch });
  expect(s).toMatchObject({ name: "My shop calmer header", base: start, cur: 1, checkpoints: [{}, { summary: `Opened ${name}` }] });
  expect(readFileSync(join(s.root, "src/App.tsx"), "utf8")).toBe(ten({ 2: "calm" }));
  expect(readFileSync(join(s.root, "logo.bin"))).toEqual(Buffer.from([0, 9, 9, 9, 0]));
  expect(existsSync(join(s.root, "src/[id].tsx"))).toBe(false);
  expect(stateOf(copy)).toEqual(before);
  expect(readFileSync(join(other.root, "src/App.tsx"), "utf8")).toBe(ten({ 2: "theirs" }));
  // It goes on from there: the same patch comes out, and the step can be undone.
  expect((await exportPatch(s.root)).patch.equals(patch)).toBe(true);
  expect(await undo(s)).toBe(true);
  expect(readFileSync(join(s.root, "src/App.tsx"), "utf8")).toBe(ten());
});

it("without that commit it starts from the current one, next to what changed there", async () => {
  const { patch } = await exported();
  const copy = clone();
  rmSync(join(copy, ".git"), { recursive: true });
  git(copy, "init", "-q", "-b", "main");
  git(copy, "config", "core.autocrlf", "false");
  commit(copy, "the same files, in another history");
  write(copy, { "src/App.tsx": ten({ 9: "theirs" }) });
  const head = commit(copy, "another line");
  expect(await planPatch(copy, patch)).toMatchObject({ base: head, older: false });
  const s = await openPatch(copy, { name: "Header", file: "header.patch", patch });
  expect(readFileSync(join(s.root, "src/App.tsx"), "utf8")).toBe(ten({ 2: "calm", 9: "theirs" }));
});

it("one that doesn't fit changes nothing and names the files that don't", async () => {
  const patch = plainPatch({ "src/App.tsx": ten({ 2: "calm" }), "src/New.tsx": "new\n" });
  write(app, { "src/App.tsx": ten({ 2: "mine" }) });
  commit(app, "mine");
  const before = stateOf(app);
  const wrong = { reason: "no-fit", files: ["src/App.tsx"] };
  await expect(planPatch(app, patch)).rejects.toMatchObject(wrong);
  await expect(openPatch(app, { name: "No", file: "no.patch", patch })).rejects.toMatchObject(wrong);
  // The file isn't here at all.
  git(app, "rm", "-q", "src/App.tsx");
  git(app, "commit", "-qm", "gone");
  await expect(planPatch(app, patch)).rejects.toMatchObject(wrong);
  git(app, "reset", "-q", "--hard", "HEAD~1");
  expect(stateOf(app)).toEqual(before);
  expect(await listDesigns(app)).toEqual([]);
  expect(existsSync(join(app, ".inspa", "worktrees"))).toBe(false);
});

it("plain git's patches work: with a rename, by mail, and with the base it writes at the end", async () => {
  const from = clone("from");
  const start = git(from, "rev-parse", "HEAD").trim();
  git(from, "mv", "src/[id].tsx", "src/[slug].tsx");
  write(from, { "src/App.tsx": ten({ 2: "calm" }) });
  commit(from, "Calm the header");
  const files = [
    { file: "src/App.tsx", status: "changed" },
    { file: "src/[id].tsx", status: "deleted" },
    { file: "src/[slug].tsx", status: "added" },
  ];
  expect(await planPatch(app, run(from, ["diff", "-M", "HEAD~1"]))).toMatchObject({ files });
  write(app, { "src/App.tsx": ten({ 2: "mine" }) });
  commit(app, "mine");
  const mail = run(from, ["format-patch", "--stdout", "--base=HEAD~1", "-1"]);
  expect(await planPatch(app, mail)).toEqual({ base: start, older: true, files });
  expect(patchName(app, "0001-Calm-the-header (1).patch")).toBe("Calm the header");
  expect(patchName(app, "My-shop-calmer-header.diff")).toBe("Calmer header");
  expect(patchName(app, ".patch")).toBe("Opened patch");
});

it("a commit that is here without the app's folder isn't started from", async () => {
  write(app, { "apps/web/index.html": "one\n" });
  const head = commit(app, "add the app");
  const web = join(app, "apps/web");
  const patch = Buffer.concat([Buffer.from(`base-commit: ${git(app, "rev-parse", "HEAD~1").trim()}\n`), newFile("apps/web/new.html")]);
  expect(await planPatch(web, patch)).toEqual({ base: head, older: false, files: [{ file: "new.html", status: "added" }] });
  // Another package of the workspace is outside this project.
  await expect(planPatch(web, newFile("src/New.tsx"))).rejects.toMatchObject({ reason: "refused", files: ["src/New.tsx"], message: /outside this project/ });
});

it("a project Inspa started keeps its work uncommitted", async () => {
  git(app, "commit", "-q", "--amend", "-m", "Start My shop with Inspa");
  const patch = plainPatch({ "src/New.tsx": "new\n" });
  write(app, { "src/App.tsx": ten({ 5: "in progress" }) });
  const before = stateOf(app);
  await openPatch(app, { name: "New", file: "new.patch", patch });
  expect(stateOf(app)).toEqual(before);
});

describe("refused, with nothing written", () => {
  const big = Buffer.alloc(20_000_001, "a").toString();
  const base85 = (bytes: Buffer) => {
    const abc = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz!#$%&()*+-;<=>?@^_`{|}~";
    let out = "";
    for (let i = 0; i < bytes.length; i += 52) {
      const part = bytes.subarray(i, i + 52);
      const padded = Buffer.concat([part, Buffer.alloc((4 - (part.length % 4)) % 4)]);
      out += part.length <= 26 ? String.fromCharCode(64 + part.length) : String.fromCharCode(70 + part.length);
      for (let j = 0; j < padded.length; j += 4) {
        let n = padded.readUInt32BE(j);
        let five = "";
        for (let k = 0; k < 5; k++, n = Math.floor(n / 85)) five = abc[n % 85] + five;
        out += five;
      }
      out += "\n";
    }
    return out;
  };
  const binary = (size: number, bytes: Buffer) =>
    Buffer.from(
      `diff --git a/a.bin b/a.bin\nnew file mode 100644\nindex ${"0".repeat(40)}..${"1".repeat(40)}\nGIT binary patch\nliteral ${size}\n${base85(deflateSync(bytes))}\nliteral 0\nHcmV?d00001\n\n`,
    );
  it.each<[string, () => Buffer, RegExp]>([
    ["a folder above", () => newFile("../evil.txt"), /outside/],
    ["a folder above, from inside", () => newFile("src/../../evil.txt"), /outside/],
    ["git's folder", () => newFile(".git/hooks/post-checkout"), /Git or Inspa/],
    ["git's folder in a folder", () => newFile("src/.git/config"), /Git or Inspa/],
    ["git's folder as Windows and macOS read it", () => newFile(".GIT./config"), /Git or Inspa/],
    ["git's short name on Windows", () => newFile("git~1/config"), /Git or Inspa/],
    ["Inspa's folder", () => newFile(".inspa/settings.json"), /Git or Inspa/],
    ["Inspa's folder in capitals", () => newFile(".Inspa/settings.json"), /Git or Inspa/],
    ["a new link", () => newFile("src/link", "/etc/passwd\n\\ No newline at end of file", "120000"), /links/],
    ["the person's own env file", () => newFile(".env", "A=1"), /passwords or keys/],
    ["a huge file", () => newFile("big.txt", big), /over 20 MB/],
    ["a few bytes that unpack to a huge file", () => binary(200_000_000, Buffer.alloc(200_000_000)), /over 20 MB/],
    ["a patch that is too long", () => Buffer.alloc(30_000_001, "a"), /over 30 MB/],
    ["something else", () => Buffer.from("hello\n"), /can't read/],
    ["nothing", () => Buffer.alloc(0), /can't read/],
  ])("%s", { timeout: 60_000 }, async (_, patch, says) => {
    const [before, had] = [stateOf(app), objects(app)];
    await expect(planPatch(app, patch())).rejects.toThrow(says);
    await expect(openPatch(app, { name: "Bad", file: "bad.patch", patch: patch() })).rejects.toThrow(says);
    expect(stateOf(app)).toEqual(before);
    expect(objects(app)).toBe(had);
    expect(readdirSync(dir)).toEqual(["My shop"]);
    expect(existsSync(join(app, ".inspa", "worktrees"))).toBe(false);
  });

  it("a small binary file is fine", async () => {
    expect((await planPatch(app, plainPatch({ "a.bin": Buffer.from([0, 1, 0, 1]) }, "--binary"))).files).toEqual([{ file: "a.bin", status: "added" }]);
  });

  it("a file through a link that is in the project, also when the patch takes the link away", async () => {
    symlinkSync(dir, join(app, "out"));
    commit(app, "a link");
    const removed = Buffer.from(
      `diff --git a/out b/out\ndeleted file mode 120000\n--- a/out\n+++ /dev/null\n@@ -1 +0,0 @@\n-${dir}\n\\ No newline at end of file\n`,
    );
    await expect(planPatch(app, Buffer.concat([removed, newFile("out/evil.txt")]))).rejects.toMatchObject({ reason: "refused" });
    await expect(planPatch(app, newFile("OUT/evil.txt"))).rejects.toMatchObject({ reason: "refused", files: ["OUT/evil.txt"] });
    await expect(planPatch(app, newFile("out/evil.txt"))).rejects.toThrow();
    expect(readdirSync(dir)).toEqual(["My shop"]);
  });

  it("a patch the project has already", async () => {
    const patch = plainPatch({ "src/New.tsx": "new\n" });
    write(app, { "src/New.tsx": "new\n" });
    commit(app, "same");
    await expect(planPatch(app, patch)).rejects.toMatchObject({ reason: "no-change" });
  });
});
