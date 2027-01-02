/**
 * Changes to a pull request that was opened in Inspa go back to it: a design begun there knows it, Send adds to its
 * branch or makes a new pull request into it, and a fork works too. GitHub's repositories are local bare ones (git's
 * `url.<base>.insteadOf`), and `gh` writes down what it is asked.
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import * as core from "@inspa/core";
import { HandoffStatusSchema, ReviewsSchema } from "@inspa/protocol";
import { afterAll, afterEach, beforeAll, beforeEach, expect, it } from "vitest";
import { createVariantsApi, type VariantsApi } from "./api.js";
import { parsePullLink, preparePull } from "./launcher/pull-request.js";
import { createSessionState } from "./session-state.js";

const tmp = realpathSync(mkdtempSync(path.join(tmpdir(), "inspa-opened-from-")));
const saved = { ...process.env };
const KEYS = ["GIT_CONFIG_GLOBAL", "GIT_CONFIG_NOSYSTEM", "INSPA_CONFIG_DIR"];
const URL_12 = "https://github.com/acme/app/pull/12";
const git = (cwd: string, ...args: string[]) => execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();

let n = 0;
let dir: string;
/** GitHub's copies. */
let acme: string;
let eve: string;
/** The other person's folder. */
let work: string;
let folder: string;
let server: Server | undefined;
let api: VariantsApi | undefined;
let base: string;
/** `gh pr create`, as asked. */
let created: string[][];
let pushes: string[][];
let state12: core.PullRequestState["state"];

function put(file: string, text: string, message: string, ...to: string[]) {
  writeFileSync(path.join(work, file), text);
  git(work, "add", ".");
  git(work, "commit", "-q", "-m", message);
  for (const t of to) git(work, "push", "-q", t, "HEAD:bolder");
}

beforeAll(() => {
  process.env.GIT_CONFIG_GLOBAL = path.join(tmp, "gitconfig");
  process.env.GIT_CONFIG_NOSYSTEM = "1";
  process.env.INSPA_CONFIG_DIR = path.join(tmp, "config");
});
afterAll(() => {
  for (const k of KEYS) {
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
  }
  rmSync(tmp, { recursive: true, force: true });
});

beforeEach(() => {
  dir = path.join(tmp, String(++n));
  process.env.INSPA_CONFIG_DIR = path.join(dir, "config");
  [acme, eve] = ["acme", "eve"].map((o) => path.join(dir, "github", o, "app.git")) as [string, string];
  work = path.join(dir, "work");
  for (const d of [acme, eve, work]) mkdirSync(d, { recursive: true });
  writeFileSync(
    process.env.GIT_CONFIG_GLOBAL!,
    `[user]\n\tname = Test\n\temail = test@inspa.invalid\n[url "file://${path.join(dir, "github")}/"]\n\tinsteadOf = https://github.com/\n[protocol "file"]\n\tallow = always\n`,
  );
  for (const d of [acme, eve]) git(d, "init", "-q", "--bare", "-b", "main");
  git(work, "init", "-q", "-b", "main");
  writeFileSync(path.join(work, ".gitignore"), ".inspa/\nnode_modules/\n");
  writeFileSync(path.join(work, "package.json"), '{"name":"app","private":true}\n');
  writeFileSync(path.join(work, "Header.tsx"), "export const Header = () => <h1>Invoices</h1>;\n");
  writeFileSync(path.join(work, "Footer.tsx"), "export const Footer = () => <p>Bye</p>;\n");
  git(work, "add", ".");
  git(work, "commit", "-q", "-m", "first");
  git(work, "push", "-q", acme, "main");
  git(work, "checkout", "-q", "-b", "bolder");
  created = [];
  pushes = [];
  state12 = "open";
});

afterEach(async () => {
  await api?.close();
  await new Promise<void>((r) => (server ? server.close(() => r()) : r()));
  api = server = undefined;
});

const run: core.CommandRunner = async (cmd, args, o) => {
  if (cmd === "git" && args[0] === "push") pushes.push([...args]);
  if (cmd !== "gh") return core.defaultRunner(cmd, args, o);
  const ok = (stdout: string) => ({ code: 0, stdout, stderr: "" });
  if (args[0] === "pr") created.push([...args]);
  return ok(args[0] === "pr" ? "https://github.com/acme/app/pull/13\n" : args[0] === "repo" ? "WRITE\n" : "");
};

/** Pull request 12, opened in Inspa: `fork` when its branch is in eve/app, and then whether eve lets acme's people push. */
async function openPull(fork?: "can push" | "no push"): Promise<void> {
  put("Header.tsx", "export const Header = () => <h1><b>Invoices</b></h1>;\n", "bolder", fork ? eve : acme);
  git(work, "push", "-q", acme, "HEAD:refs/pull/12/head");
  const link = parsePullLink({ owner: "acme", repo: "app", pr: 12 });
  const done = await preparePull({
    link,
    info: {
      owner: "acme",
      repo: "app",
      fullName: "acme/app",
      pr: 12,
      url: URL_12,
      title: "Bolder",
      author: "eve",
      fork: !!fork,
      headRepo: fork ? "eve/app" : "acme/app",
      branch: "bolder",
      headSha: null,
      baseBranch: "main",
      state: "open",
      moved: false,
      canPush: fork !== "no push",
      checked: true,
    },
    token: null,
    recentsFile: path.join(dir, "recents.json"),
    root: path.join(dir, "projects"),
    onStep: () => undefined,
  });
  expect(done.phase, done.message).toBe("done");
  folder = done.path!;
}

/** The server of a design, as the designs API starts one. */
async function serve(design: core.Session): Promise<void> {
  const session = createSessionState(design.root, { baseRef: design.design!.baseRef });
  await session.ready();
  api = createVariantsApi({
    root: design.root,
    session,
    baseRef: design.design!.baseRef,
    prReader: async () => ({ number: 12, url: URL_12, state: state12, approved: false }),
    reviewReader: async () => ({
      open: true,
      comments: [{ id: "c1", said: [{ author: "bo", text: "Too bold" }], url: "", at: "2027-01-01T10:00:00Z", team: true, file: "Header.tsx" }],
    }),
    sessionHandoff: (s, o) => core.handoffSession(s, { ...o, run, screenshot: async () => [] }),
  });
  const mine = api;
  server = createServer((req, res) => void mine.handle(req, res).then((handled) => handled || res.writeHead(404).end()));
  await new Promise<void>((r) => server!.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  current = () => session.current()!;
}
let current: () => core.Session;

async function step(file: string, text: string) {
  writeFileSync(path.join(current().root, file), text);
  await core.checkpoint(current(), { kind: "prompt", prompt: `change ${file}` });
}
const send = async (body: unknown) => {
  const res = await fetch(`${base}/api/session/handoff`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  return { status: res.status, body: (await res.json()) as { error?: string; handoff: core.SessionHandoffResult } };
};
const status = async () => HandoffStatusSchema.parse(await (await fetch(`${base}/api/session/handoff`)).json());
const reviews = async () => ReviewsSchema.parse(await (await fetch(`${base}/api/session/reviews`)).json());
const flag = (args: string[], name: string) => args[args.indexOf(name) + 1];
/** The files that `branch` changes in the pull request into `into`, as GitHub shows them. */
const changed = (repo: string, into: string, branch: string) => git(repo, "diff", "--name-only", `${into}...${branch}`).split("\n").filter(Boolean);

async function designOn(fork?: "can push" | "no push") {
  await openPull(fork);
  const design = await core.createDesign(folder, { name: "Calmer footer" });
  await serve(design);
  await step("Footer.tsx", "export const Footer = () => <p>See you</p>;\n");
  return design;
}

it("a design begun on a pull request shows its comments, says where it can go, and sends nothing without an answer", async () => {
  await designOn();
  expect(await status()).toMatchObject({ into: "bolder", from: { number: 12, url: URL_12, canAdd: true, fork: false } });
  expect(await reviews()).toMatchObject({ pr: { number: 12, url: URL_12 }, from: true, others: 1, comments: [{ id: "c1" }] });
  const before = git(acme, "for-each-ref");
  for (const body of [{}, { push: true }]) {
    const no = await send(body);
    expect(no.status).toBe(409);
    expect(no.body.error).toContain("pull request 12");
  }
  expect((await send({ pullRequest: "both" })).status).toBe(400);
  expect(pushes).toEqual([]);
  expect(git(acme, "for-each-ref")).toBe(before);
});

it("adds to the pull request's branch, again with the next changes, and never forces", async () => {
  await designOn();
  const was = git(acme, "rev-parse", "bolder");
  const first = await send({ pullRequest: "add" });
  expect(first.body.handoff).toMatchObject({ addedToPr: URL_12, prUrl: URL_12 });
  expect(git(acme, "rev-parse", "bolder^")).toBe(was);
  expect(git(acme, "show", "bolder:Footer.tsx")).toContain("See you");
  expect(git(acme, "show", "bolder:Header.tsx")).toContain("<b>");
  // It is the design's own now: nothing is asked any more.
  expect(await status()).toMatchObject({ pr: { number: 12, open: true, changed: false } });
  expect((await status()).from).toBeUndefined();
  expect((await reviews()).from).toBeUndefined();

  await step("Footer.tsx", "export const Footer = () => <p>So long</p>;\n");
  expect((await send({ push: true })).body.handoff.addedToPr).toBe(URL_12);
  expect(git(acme, "rev-parse", "bolder~2")).toBe(was);
  expect(git(acme, "show", "bolder:Footer.tsx")).toContain("So long");

  // Someone else's commit is never written over.
  git(work, "fetch", "-q", acme, "bolder");
  git(work, "reset", "-q", "--hard", "FETCH_HEAD");
  put("Other.tsx", "export {};\n", "theirs", acme);
  const theirs = git(acme, "rev-parse", "bolder");
  await step("Footer.tsx", "export const Footer = () => <p>Later</p>;\n");
  expect((await send({ push: true })).body.handoff).toMatchObject({ prUrl: null, problem: "behind" });
  expect(git(acme, "rev-parse", "bolder")).toBe(theirs);

  expect(created).toEqual([]);
  expect(pushes.flat().filter((a) => /^(-f|--force.*|\+refs\/heads.*)$/.test(a))).toEqual([]);
});

it("once the pull request is opened again and the design updated from it, the next changes fit on someone else's", async () => {
  await designOn();
  await send({ pullRequest: "add" });
  git(work, "fetch", "-q", acme, "bolder");
  git(work, "reset", "-q", "--hard", "FETCH_HEAD");
  put("Other.tsx", "export {};\n", "theirs", acme);
  const theirs = git(acme, "rev-parse", "bolder");
  git(folder, "fetch", "-q", "origin", "bolder");
  git(folder, "merge", "-q", "--ff-only", "FETCH_HEAD");
  await core.updateDesign(current());
  await step("Header.tsx", "export const Header = () => <h1><b>All invoices</b></h1>;\n");
  expect((await send({ push: true })).body.handoff.addedToPr).toBe(URL_12);
  expect(git(acme, "rev-parse", "bolder^")).toBe(theirs);
  expect(git(acme, "ls-tree", "--name-only", "bolder")).toContain("Other.tsx");
  expect(git(acme, "show", "bolder:Header.tsx")).toContain("All invoices");
});

it("a new pull request goes into the first one's branch, with only the new changes", async () => {
  // A base branch chosen for the project doesn't take the design away from its pull request.
  put("inspa.config.json", '{"baseBranch":"main"}\n', "config");
  await designOn();
  const was = git(acme, "rev-parse", "bolder");
  const made = await send({ pullRequest: "new" });
  expect(made.body.handoff).toMatchObject({ prUrl: "https://github.com/acme/app/pull/13" });
  expect(made.body.handoff.addedToPr).toBeUndefined();
  expect(flag(created[0]!, "--base")).toBe("bolder");
  expect(flag(created[0]!, "--head")).toBe("inspa/calmer-footer");
  expect(changed(acme, "bolder", "inspa/calmer-footer")).toEqual(["Footer.tsx"]);
  expect(git(acme, "rev-parse", "bolder")).toBe(was);

  // The next changes stay with it.
  await step("Footer.tsx", "export const Footer = () => <p>So long</p>;\n");
  expect((await send({ push: true })).status).toBe(200);
  expect(git(acme, "show", "inspa/calmer-footer:Footer.tsx")).toContain("So long");
  expect(git(acme, "rev-parse", "bolder")).toBe(was);
});

it("leaves out commits of the user's own that the pull request doesn't have", async () => {
  await openPull();
  writeFileSync(path.join(folder, "mine.ts"), "export {};\n");
  git(folder, "add", ".");
  git(folder, "commit", "-q", "-m", "mine");
  await serve(await core.createDesign(folder, { name: "Calmer footer" }));
  await step("Footer.tsx", "export const Footer = () => <p>See you</p>;\n");
  expect((await send({ pullRequest: "add" })).body.handoff.addedToPr).toBe(URL_12);
  expect(git(acme, "ls-tree", "--name-only", "bolder")).not.toContain("mine.ts");
});

it("adds to a fork whose owner allows it", async () => {
  await designOn("can push");
  expect(await status()).toMatchObject({ into: "main", from: { canAdd: true, fork: true } });
  const main = git(acme, "rev-parse", "main");
  expect((await send({ pullRequest: "add" })).body.handoff.addedToPr).toBe(URL_12);
  expect(git(eve, "show", "bolder:Footer.tsx")).toContain("See you");
  await step("Footer.tsx", "export const Footer = () => <p>So long</p>;\n");
  expect((await send({ push: true })).body.handoff.addedToPr).toBe(URL_12);
  expect(git(eve, "show", "bolder:Footer.tsx")).toContain("So long");
  expect(git(acme, "rev-parse", "main")).toBe(main);
});

it.each(["can push", "no push"] as const)("a new pull request from a fork's goes where the first one goes, on top of its changes (%s)", async (fork) => {
  await designOn(fork);
  // On a line of the fork's own, which main doesn't have.
  await step("Header.tsx", "export const Header = () => <h1><b>All invoices</b></h1>;\n");
  expect((await status()).from).toMatchObject({ canAdd: fork === "can push", fork: true });
  if (fork === "no push") expect((await send({ pullRequest: "add" })).status).toBe(409);
  const was = git(eve, "rev-parse", "bolder");
  const made = await send({ pullRequest: "new" });
  expect(made.body.handoff).toMatchObject({ prUrl: "https://github.com/acme/app/pull/13" });
  expect(flag(created[0]!, "--base")).toBe("main");
  expect(changed(acme, "main", "inspa/calmer-footer").sort()).toEqual(["Footer.tsx", "Header.tsx"]);
  expect(git(acme, "show", "inspa/calmer-footer:Header.tsx")).toContain("<b>All invoices</b>");
  expect(git(acme, "log", "--format=%s", "main..inspa/calmer-footer")).toContain("bolder");
  expect(git(eve, "rev-parse", "bolder")).toBe(was);
});

it("adds nothing to a pull request that was closed: a new one goes into the branch that one went into", async () => {
  await designOn();
  state12 = "merged";
  const no = await send({ pullRequest: "add" });
  expect(no.status).toBe(409);
  expect(no.body.error).toContain("closed");
  const now = await status();
  expect(now.into).toBe("main");
  expect(now.from).toBeUndefined();
  expect((await send({})).status).toBe(200);
  expect(flag(created[0]!, "--base")).toBe("main");
});
