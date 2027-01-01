/** A design's package in a repository and back, against a git server on this computer: `origin` is a github.com address that git's own settings send to a bare repository. */
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { fakeCredentialUrl } from "../../test-secrets.js";
import { zipOf } from "../export/project.js";
import { type CommandRunner, defaultRunner } from "../handoff.js";
import { fetchReview, removeReview, reviewDestination, reviewRef, sendReview } from "./review-github.js";
import { REVIEW_MANIFEST_FILE, type ReviewManifest } from "./review-package.js";

const tmp = mkdtempSync(path.join(tmpdir(), "inspa-review-github-"));
afterAll(() => rmSync(tmp, { recursive: true, force: true }));
const git = (cwd: string, ...args: string[]) =>
  execFileSync("git", args, { cwd, stdio: ["ignore", "pipe", "pipe"] })
    .toString()
    .trim();
const who = ["-c", "user.name=Dana", "-c", "user.email=dana@example.test"];

let n = 0;
let root: string;
let server: string;
let visibility: string | null;
let ran: string[][];
/** What git is told to answer instead of running: for refusals a local server doesn't have. */
let refuse: (args: string[]) => string | undefined;
const run: CommandRunner = async (cmd, args, opts) => {
  ran.push([cmd, ...args]);
  if (cmd === "gh") {
    if (args[0] !== "repo" || !visibility) return { code: 127, stdout: "", stderr: "spawn gh ENOENT" };
    return { code: 0, stdout: `${visibility}\n`, stderr: "" };
  }
  const stderr = refuse(args);
  return stderr === undefined ? defaultRunner(cmd, args, opts) : { code: 1, stdout: "", stderr };
};
const objects = (dir: string) => git(dir, "count-objects", "-v");
const refs = (dir: string) => git(dir, "for-each-ref", "--format=%(refname)");

beforeEach(() => {
  const at = path.join(tmp, String(++n));
  root = path.join(at, "project");
  server = path.join(at, "served", "acme", "app.git");
  mkdirSync(root, { recursive: true });
  mkdirSync(server, { recursive: true });
  git(server, "init", "-q", "--bare", "-b", "main");
  git(root, "init", "-q", "-b", "main");
  writeFileSync(path.join(root, "source.ts"), "export const source = true;\n");
  git(root, "add", ".");
  git(root, ...who, "commit", "-q", "-m", "Start");
  git(root, "remote", "add", "origin", "https://github.com/acme/app.git");
  git(root, "config", `url.${path.join(at, "served")}/.insteadOf`, "https://github.com/");
  git(root, "push", "-q", "origin", "main");
  visibility = "PRIVATE";
  ran = [];
  refuse = () => undefined;
});

const BYTES = Buffer.from([0, 255, 10, 13, 10, 0, 128, 34]);
const manifest = (version = 1): ReviewManifest => ({
  format: 1,
  id: "abcdefghij234567abcd",
  version,
  title: "Calmer checkout",
  by: "Dana",
  at: "2026-05-04T10:00:00.000Z",
  kind: "spa",
  pages: [{ name: "Shop", src: "app/index.html", width: 1280, height: 800 }],
});
const pack = (version = 1, more: Record<string, string | Buffer> = {}) =>
  zipOf(
    "",
    async (dir) => {
      const files = { [REVIEW_MANIFEST_FILE]: JSON.stringify(manifest(version)), "app/index.html": `<p>${version}</p>\r\n`, ...more };
      for (const [name, data] of Object.entries(files)) {
        mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
        writeFileSync(path.join(dir, name), data);
      }
    },
    async (file) => readFileSync(file),
  );
const send = async (data: Uint8Array, pullRequest = 12) => sendReview({ root, to: await reviewDestination({ root }, run), pullRequest, data, run });
const fetched = (pullRequest = 12) => fetchReview({ from: { root }, pullRequest, run });

describe("sending a design and getting it back", () => {
  it("is the same files, in one commit that no branch, clone or project has", async () => {
    const before = [objects(root), refs(root), git(root, "status", "--porcelain")];
    // Names and settings that git would otherwise change on the way.
    git(root, "config", "core.autocrlf", "true");
    const more = { "app/a b/é 'x'.bin": BYTES, "app/empty.txt": "", "app/.gitattributes": "* text export-subst\n" };
    const { ref, commit } = await send(await pack(1, more));
    expect(ref).toBe("refs/inspa/review/12");
    expect(git(server, "rev-parse", ref)).toBe(commit);
    expect(git(server, "log", "--format=%P|%an|%ae|%s", ref)).toBe("|Inspa|inspa@localhost|Design for review, version 1");
    expect(refs(server)).toBe("refs/heads/main\nrefs/inspa/review/12");

    const back = await fetched();
    expect(back?.manifest).toEqual(manifest());
    expect(Object.fromEntries(back!.files.map((f) => [f.path, f.data.toString("latin1")]))).toEqual(
      Object.fromEntries(Object.entries({ "app/index.html": "<p>1</p>\r\n", ...more }).map(([k, v]) => [k, Buffer.from(v).toString("latin1")])),
    );
    expect([objects(root), refs(root), git(root, "status", "--porcelain")]).toEqual(before);
    expect(readdirSync(path.join(root, ".git"))).not.toContain("FETCH_HEAD");

    const clone = path.join(root, "..", "clone");
    git(tmp, "clone", "-q", "--no-local", server, clone);
    expect(() => git(clone, "cat-file", "-e", commit)).toThrow();
  });

  it("the next one takes the place of the one before, and each pull request has its own", async () => {
    await send(await pack(1, { "app/old.js": "old" }));
    await send(await pack(7), 13);
    const second = await send(await pack(2));
    expect(git(server, "rev-list", "--count", second.ref)).toBe("1");
    expect((await fetched())?.manifest.version).toBe(2);
    expect((await fetched())?.files.map((f) => f.path)).toEqual(["app/index.html"]);
    expect((await fetched(13))?.manifest.version).toBe(7);
  });

  it("can be removed, also when there is none", async () => {
    await send(await pack());
    await removeReview({ root, pullRequest: 12, run });
    expect(refs(server)).toBe("refs/heads/main");
    expect(await fetched()).toBeNull();
    await removeReview({ root, pullRequest: 12, run });
  });

  it("the project's own hooks don't run", async () => {
    const hooks = path.join(root, "hooks");
    mkdirSync(hooks);
    writeFileSync(path.join(hooks, "pre-push"), "#!/bin/sh\nexit 1\n", { mode: 0o755 });
    git(root, "config", "core.hooksPath", hooks);
    await send(await pack());
    expect(await fetched()).not.toBeNull();
  });

  it("without a clone, by the repository's name, the way gh is set to", async () => {
    const asked: string[] = [];
    const fake: CommandRunner = async (cmd, args, opts) => {
      if (cmd === "gh") return { code: 0, stdout: "ssh\n", stderr: "" };
      if (args[0] !== "fetch") return defaultRunner(cmd, args, opts);
      asked.push(opts.env!.GIT_CONFIG_VALUE_0!);
      return { code: 128, stdout: "", stderr: "fatal: couldn't find remote ref refs/inspa/review/3" };
    };
    expect(await fetchReview({ from: { repo: "acme/app" }, pullRequest: 3, run: fake })).toBeNull();
    expect(asked).toEqual(["git@github.com:acme/app.git"]);
    for (const repo of ["acme", "--x/app", "acme/app/more", "acme/app\n"])
      await expect(fetchReview({ from: { repo }, pullRequest: 3, run: fake })).rejects.toThrow(TypeError);
  });
});

describe("who can see it", () => {
  it.each([
    ["PUBLIC", "public", "acme/app is public, so anyone can see this design there."],
    ["INTERNAL", "internal", "Everyone in the company that owns acme/app can see this design there."],
    ["PRIVATE", "private", undefined],
    [null, "unknown", "Inspa couldn't check whether acme/app is public. If it is, anyone can see this design there."],
  ])("%s", async (answer, expected, notice) => {
    visibility = answer;
    expect(await reviewDestination({ root }, run)).toEqual({ repo: "acme/app", visibility: expected, ...(notice ? { notice } : {}) });
    expect(ran.some((c) => c.includes("push"))).toBe(false);
  });

  it("nothing is sent when it isn't what the person was shown", async () => {
    const to = await reviewDestination({ root }, run);
    const data = await pack();
    visibility = "PUBLIC";
    await expect(sendReview({ root, to, pullRequest: 12, data, run })).rejects.toMatchObject({ problem: "changed" });
    visibility = "PRIVATE";
    git(root, "remote", "set-url", "origin", "https://github.com/acme/other.git");
    await expect(sendReview({ root, to, pullRequest: 12, data, run })).rejects.toMatchObject({ problem: "changed" });
    expect(ran.some((c) => c.includes("push"))).toBe(false);
  });

  it("another address for sending is used only for the same repository", async () => {
    git(root, "config", "remote.origin.pushurl", "https://github.com/someone/else.git");
    await send(await pack());
    expect(refs(server)).toContain(reviewRef(12));
  });
});

describe("what goes wrong", () => {
  it.each([undefined, "https://gitlab.com/acme/app.git", "https://example.test/github.com/acme/app.git"])("origin %s is not on GitHub", async (url) => {
    if (url) git(root, "remote", "set-url", "origin", url);
    else git(root, "remote", "remove", "origin");
    await expect(reviewDestination({ root }, run)).rejects.toMatchObject({ problem: "no-remote" });
  });

  it("a repository that refuses the reference: nothing goes to a branch instead", async () => {
    refuse = (args) =>
      args[0] === "push" ? "! [remote rejected] refs/review -> refs/inspa/review/12 (push declined due to repository rule violations)" : undefined;
    await expect(send(await pack())).rejects.toMatchObject({ problem: "refused" });
    expect(ran.filter((c) => c[1] === "push")).toHaveLength(1);
    expect(refs(server)).toBe("refs/heads/main");
  });

  it("signed out is not the same as no design, and a password in an address is not passed on", async () => {
    const url = fakeCredentialUrl("https", "dana", "pw", "github.com/acme/app.git");
    refuse = (args) => (args[0] === "fetch" ? `fatal: Authentication failed for '${url}'` : undefined);
    const error = (await fetched().catch((e: unknown) => e)) as Error;
    expect(error).toMatchObject({ problem: "sign-in", message: "Sign in to GitHub first." });
    expect(String(error.cause)).toContain("://github.com/acme/app.git");
  });

  it("no package is sent that couldn't be opened", async () => {
    await expect(send(Buffer.from("no zip"))).rejects.toMatchObject({ problem: "broken" });
    expect(refs(server)).toBe("refs/heads/main");
  });

  it.each([0, -1, 1.5, Number.NaN])("%s is no pull request", (number) => {
    expect(() => reviewRef(number)).toThrow(TypeError);
  });
});

describe("what somebody else put there", () => {
  const put = (write: (dir: string) => void) => {
    const dir = path.join(root, "..", "theirs");
    mkdirSync(path.join(dir, "app"), { recursive: true });
    git(dir, "init", "-q");
    writeFileSync(path.join(dir, REVIEW_MANIFEST_FILE), JSON.stringify(manifest()));
    writeFileSync(path.join(dir, "app", "index.html"), "<p>1</p>");
    write(dir);
    git(dir, "add", "-A");
    git(dir, ...who, "commit", "-q", "-m", "x");
    git(dir, "push", "-q", server, "HEAD:refs/inspa/review/12");
  };

  it("the project's source is no design", async () => {
    git(root, "push", "-q", "origin", "main:refs/inspa/review/12");
    await expect(fetched()).rejects.toMatchObject({ name: "ReviewPackageError", problem: "broken" });
  });

  it.skipIf(process.platform === "win32")("a link and a name that leaves the folder", async () => {
    put((dir) => symlinkSync("/etc/passwd", path.join(dir, "app", "link")));
    await expect(fetched()).rejects.toMatchObject({ problem: "unsafe" });
    git(server, "update-ref", "-d", "refs/inspa/review/12");
    rmSync(path.join(root, "..", "theirs"), { recursive: true });
    put((dir) => writeFileSync(path.join(dir, "app", "..\\x"), ""));
    await expect(fetched()).rejects.toMatchObject({ problem: "unsafe" });
  });

  it("one from a newer Inspa says so", async () => {
    put((dir) => writeFileSync(path.join(dir, REVIEW_MANIFEST_FILE), JSON.stringify({ format: 2 })));
    await expect(fetched()).rejects.toMatchObject({ problem: "newer" });
  });

  it("more files than a design has", async () => {
    put((dir) => {
      for (let i = 0; i < 5_001; i++) writeFileSync(path.join(dir, "app", `${i}.txt`), "");
    });
    await expect(fetched()).rejects.toMatchObject({ problem: "large" });
  });
});
