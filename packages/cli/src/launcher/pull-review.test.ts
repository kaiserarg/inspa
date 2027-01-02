/** Getting a design that is kept beside a pull request through GitHub's API: what is asked, with which sign-in, and every way it can fail. */
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { parsePullLink, type GithubDeps } from "./pull-request.js";
import { downloadReview, openReview, reviewCommit } from "./pull-review.js";

const dir = mkdtempSync(path.join(tmpdir(), "inspa-pull-review-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));
mkdirSync(path.join(dir, "ui"));
writeFileSync(path.join(dir, "ui", "reviewer.html"), "the reviewer");

const rest = { signIn: async () => ({ body: {} }), folder: path.join(dir, "settings") };
const link = parsePullLink({ owner: "acme", repo: "site", pr: 7 });
const sha = (c: string) => c.repeat(40);

/** A commit as GitHub zips it, by the same program: in a folder of its own, with its id as the zip's comment. */
function zipOf(name: string, files: Record<string, string>): Buffer {
  const repo = path.join(dir, name);
  for (const [file, text] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(repo, file)), { recursive: true });
    writeFileSync(path.join(repo, file), text);
  }
  const git = (...args: string[]) => execFileSync("git", ["-c", "user.name=a", "-c", "user.email=a@b.invalid", ...args], { cwd: repo });
  git("init", "-q");
  git("add", "-A");
  git("commit", "-q", "-m", "x", "--no-gpg-sign");
  return git("archive", "--format=zip", "--prefix=acme-site-aaaaaaa/", "HEAD");
}
const manifest = (version: number, format = 1) =>
  JSON.stringify({
    format,
    id: "abcdefghij234567abcd",
    version,
    title: "Calmer checkout",
    by: "Dana",
    at: "2026-05-04T10:00:00.000Z",
    kind: "pages",
    pages: [{ name: "Shop", src: "app/index.html", width: 1280, height: 800 }],
  });
const first = zipOf("first", { "review.json": manifest(1), "app/index.html": "Shop", "app/a b/é.txt": "x" });

type Answer = Response | Error;
/** GitHub with these answers, by the end of the address. */
function github(answers: Record<string, () => Answer>, token: string | null = null) {
  const asked: Array<{ path: string; auth: string | null }> = [];
  const deps: GithubDeps = {
    api: "https://api.example",
    token,
    fetch: (async (url: string, init: RequestInit) => {
      const at = url.replace("https://api.example/repos/acme/site", "");
      asked.push({ path: at, auth: new Headers(init.headers).get("authorization") });
      const a = answers[at]?.() ?? new Response("{}", { status: 404 });
      if (a instanceof Error) throw a;
      return a;
    }) as unknown as typeof fetch,
  };
  return { deps, asked };
}
const REF = "/git/ref/inspa/review/7";
const at = (commit: string) => () => Response.json({ object: { type: "commit", sha: commit } });
const zip = (data: Buffer) => () => new Response(new Uint8Array(data));

describe("the commit that has the design", () => {
  it("is asked for with the sign-in there is, and is null without a design", async () => {
    const there = github({ [REF]: at(sha("a")) }, "t");
    expect(await reviewCommit(link, there.deps)).toBe(sha("a"));
    expect(there.asked).toEqual([{ path: REF, auth: "Bearer t" }]);
    const none = github({});
    expect(await reviewCommit(link, none.deps)).toBeNull();
    expect(none.asked).toEqual([{ path: REF, auth: null }]);
    expect(await reviewCommit(parsePullLink({ owner: "acme", repo: "site", branch: "x" }), none.deps)).toBeNull();
  });
  it.each([
    [() => new Response("{}", { status: 401 }), /didn't let Inspa/],
    [() => new Response("{}", { status: 403 }), /didn't let Inspa/],
    [() => new Response("{}", { status: 500 }), /in a few minutes/],
    [() => new Error("down"), /Can't reach GitHub/],
    [() => Response.json({ object: { sha: "../../x" } }), /did not understand/],
    [() => new Response("<html>"), /did not understand/],
  ] as const)("says what is wrong otherwise (%#)", async (answer, why) => {
    await expect(reviewCommit(link, github({ [REF]: answer }).deps)).rejects.toThrow(why);
  });
});

describe("the download", () => {
  const ZIP = `/zipball/${sha("a")}`;
  const get = (answer: () => Answer, left?: AbortSignal) => downloadReview(link, sha("a"), github({ [ZIP]: answer }).deps, left);

  it("is the whole package, out of the folder GitHub puts around it", async () => {
    const got = await get(zip(first));
    expect(got.manifest).toMatchObject({ title: "Calmer checkout", version: 1 });
    expect(got.files.map((f) => [f.path, f.data.toString()]).sort()).toEqual([
      ["app/a b/é.txt", "x"],
      ["app/index.html", "Shop"],
    ]);
  });
  it.each([
    ["no zip", () => new Response("no"), /isn't a design from Inspa/],
    ["half a zip", zip(first.subarray(0, first.length / 2)), /isn't a design from Inspa/],
    ["a page that isn't there", zip(zipOf("gone", { "review.json": manifest(1), "app/other.html": "" })), /isn't a design from Inspa/],
    ["a file beside the pages", zip(zipOf("beside", { "review.json": manifest(1), "app/index.html": "", "x.sh": "" })), /isn't a design from Inspa/],
    ["one a newer Inspa made", zip(zipOf("newer", { "review.json": manifest(1, 2) })), /Update Inspa/],
    ["no access", () => new Response("{}", { status: 404 }), /didn't let Inspa/],
    ["no connection", () => new Error("down"), /Can't reach GitHub/],
    ["a download that stops", () => new Response(new ReadableStream({ pull: (c) => c.error(new Error("cut")) })), /interrupted/],
  ] as const)("is refused with a sentence: %s", async (_what, answer, why) => {
    await expect(get(answer)).rejects.toThrow(why);
    await expect(get(answer)).rejects.toHaveProperty("status");
  });
});

describe("a design that is open", () => {
  it("hears of a newer version, without asking GitHub all the time, and not of one that was deleted", async () => {
    let now = 1_000_000;
    let ref: () => Answer = at(sha("a"));
    const second = zipOf("second", { "review.json": manifest(2), "app/index.html": "Shop 2" });
    const { deps, asked } = github({ [REF]: () => ref(), [`/zipball/${sha("a")}`]: zip(first), [`/zipball/${sha("b")}`]: zip(second) });
    const { reviewer, title } = await openReview(link, { ...rest, github: () => deps, uiDir: path.join(dir, "ui"), framedBy: 4400, now: () => now });
    try {
      expect(title).toBe("Calmer checkout");
      const shown = () => new URL(reviewer.designOrigin).host;
      const newer = async () => ((await (await fetch(`${reviewer.url}newest?shown=${shown()}`)).json()) as { newer: boolean }).newer;
      const press = () =>
        fetch(`${reviewer.url}newest`, { method: "POST", headers: { "content-type": "application/json", origin: new URL(reviewer.url).origin }, body: "{}" });
      const version = async () => ((await (await fetch(`${reviewer.url}design.json`)).json()) as { version: number }).version;

      const before = asked.length;
      ref = at(sha("b"));
      expect([await newer(), await newer()]).toEqual([false, false]);
      expect(asked.length).toBe(before);
      // Deleted, or GitHub doesn't answer: what is open stays.
      for (const r of [() => new Response("{}", { status: 404 }), () => new Error("down")]) {
        ref = r;
        now += 200_000;
        expect(await newer()).toBe(false);
      }
      ref = at(sha("b"));
      now += 200_000;
      expect(await newer()).toBe(true);
      expect(await version()).toBe(1);
      // Gone between the notice and the press.
      ref = () => new Response("{}", { status: 404 });
      const failed = await press();
      expect([failed.status, ((await failed.json()) as { error: string }).error]).toEqual([
        502,
        expect.stringContaining("Ask the person who sent you the link"),
      ]);
      expect(await version()).toBe(1);
      ref = at(sha("b"));
      expect((await press()).status).toBe(200);
      expect(await version()).toBe(2);
      expect(await newer()).toBe(false);
    } finally {
      await reviewer.close();
    }
  });
  it("is not served when there is none", async () => {
    const o = { ...rest, uiDir: path.join(dir, "ui"), framedBy: 4400 };
    await expect(openReview(link, { ...o, github: () => github({}).deps })).rejects.toThrow(/isn't in the repository any more/);
  });
});
