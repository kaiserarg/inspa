/**
 * Changes to a pull request that was opened in Inspa go back to it: a design begun there knows it, Send adds to its
 * branch or makes a new pull request into it, and a fork works too. GitHub's repositories are local bare ones (git's
 * `url.<base>.insteadOf`), and `gh` writes down what it is asked.
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import * as core from "@inspa/core";
import { HandoffStatusSchema, PullNewsSchema, ReviewsSchema } from "@inspa/protocol";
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
/** Happens just before the next push: what was checked isn't what is there any more. */
let meanwhile: (() => void) | undefined;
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
  meanwhile = undefined;
});

afterEach(async () => {
  await api?.close();
  await new Promise<void>((r) => (server ? server.close(() => r()) : r()));
  api = server = undefined;
});

const run: core.CommandRunner = async (cmd, args, o) => {
  if (cmd === "git" && args[0] === "push") {
    pushes.push([...args]);
    meanwhile?.();
    meanwhile = undefined;
  }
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
    sessionHandoff: (s, o) => core.handoffSession(s, { ...o, run, screenshot: async () => [], buildCheck: async () => undefined }),
  });
  const mine = api;
  server = createServer((req, res) => void mine.handle(req, res).then((handled) => handled || res.writeHead(404).end()));
  await new Promise<void>((r) => server!.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  current = () => session.current()!;
}
let current: () => core.Session;

async function step(file: string, text: string, route?: string) {
  writeFileSync(path.join(current().root, file), text);
  await core.checkpoint(current(), { kind: "prompt", prompt: `change ${file}`, ...(route ? { route } : {}) });
}
const send = async (body: unknown) => {
  const res = await fetch(`${base}/api/session/handoff`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  return { status: res.status, body: (await res.json()) as { error?: string; handoff: core.SessionHandoffResult } };
};
const status = async () => HandoffStatusSchema.parse(await (await fetch(`${base}/api/session/handoff`)).json());
const reviews = async () => ReviewsSchema.parse(await (await fetch(`${base}/api/session/reviews`)).json());
const pull = async () => PullNewsSchema.parse(await (await fetch(`${base}/api/session/pull`)).json()).pull;
const getThem = async () => {
  const res = await fetch(`${base}/api/session/pull/get`, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
  return { status: res.status, body: (await res.json()) as { error?: string; reason?: string; files?: string[]; pages?: string[] } };
};
/** Someone else's commit on `branch`, on top of what is there. */
function theirs(files: Record<string, string>, repo = acme, branch = "bolder"): string {
  git(work, "fetch", "-q", repo, branch);
  git(work, "reset", "-q", "--hard", "FETCH_HEAD");
  for (const [file, text] of Object.entries(files)) writeFileSync(path.join(work, file), text);
  git(work, "add", ".");
  git(work, "commit", "-q", "-m", "theirs");
  git(work, "push", "-q", repo, `HEAD:${branch}`);
  return git(work, "rev-parse", "HEAD");
}
const inDesign = (file: string) => readFileSync(path.join(current().root, file), "utf8");
/** Everything a design is, to see that nothing of it changed. */
const whole = () =>
  JSON.stringify([
    current().base,
    current().cur,
    current().checkpoints,
    git(current().root, "rev-parse", "HEAD"),
    git(current().root, "status", "--porcelain"),
  ]);
const forced = () => pushes.flat().filter((a) => /^(-f|--force.*|\+refs\/heads.*)$/.test(a));
const FOOTER = "export const Footer = () => <p>See you</p>;\n";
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

it("brings the newer commits in under the design's own changes, before the first send and after it", async () => {
  await designOn();
  expect(await pull()).toMatchObject({ number: 12, state: "current", unsent: true });
  const one = theirs({ "Other.tsx": "export {};\n" });
  expect(await pull()).toMatchObject({ state: "newer", commits: 1 });
  expect((await send({ pullRequest: "add" })).body.handoff).toMatchObject({ prUrl: null, problem: "behind" });
  expect((await status()).progress?.result).toMatchObject({ pushed: false, problem: "behind" });
  expect(git(acme, "rev-parse", "bolder")).toBe(one);

  expect(await getThem()).toMatchObject({ status: 200, body: { files: ["Other.tsx"] } });
  expect(inDesign("Other.tsx")).toBe("export {};\n");
  expect(inDesign("Footer.tsx")).toBe(FOOTER);
  expect(await pull()).toMatchObject({ state: "current", unsent: true });
  expect((await send({ pullRequest: "add" })).body.handoff.addedToPr).toBe(URL_12);
  expect(git(acme, "rev-parse", "bolder^")).toBe(one);
  expect(changed(acme, "bolder^", "bolder")).toEqual(["Footer.tsx"]);

  // They build on what the design sent, in the same line, and the design has changed another part since.
  const two = theirs({ "Footer.tsx": "export const Footer = () => <p>See you soon</p>;\n" });
  await step("Header.tsx", "export const Header = () => <h1><b>All invoices</b></h1>;\n");
  expect(await getThem()).toMatchObject({ status: 200, body: { files: ["Footer.tsx"] } });
  expect(inDesign("Footer.tsx")).toContain("See you soon");
  expect(inDesign("Header.tsx")).toContain("All invoices");
  // The steps are still there to go back to.
  expect(git(current().root, "show", `${current().checkpoints[0]!.sha}:Footer.tsx`)).toContain("Bye");
  expect((await send({ push: true })).body.handoff.addedToPr).toBe(URL_12);
  expect(git(acme, "rev-parse", "bolder^")).toBe(two);
  expect(changed(acme, "bolder^", "bolder")).toEqual(["Header.tsx"]);

  // The same line again, now with theirs in it.
  await step("Footer.tsx", "export const Footer = () => <p>So long</p>;\n");
  const three = theirs({ "Other.tsx": "export const a = 1;\n" });
  expect((await getThem()).status).toBe(200);
  expect((await send({ push: true })).body.handoff.addedToPr).toBe(URL_12);
  expect(git(acme, "rev-parse", "bolder^")).toBe(three);
  expect(git(acme, "show", "bolder:Footer.tsx")).toContain("So long");
  expect(git(acme, "show", "bolder:Other.tsx")).toContain("a = 1");
  expect(forced()).toEqual([]);
});

it("with nothing new of its own, the design is still in the pull request after it got theirs", async () => {
  await designOn();
  await send({ pullRequest: "add" });
  theirs({ "Other.tsx": "export {};\n" });
  expect(await pull()).toMatchObject({ state: "newer", unsent: false });
  expect((await getThem()).status).toBe(200);
  expect(await status()).toMatchObject({ pr: { number: 12, open: true, changed: false } });
  expect(await pull()).toMatchObject({ state: "current", unsent: false });
});

it.each([false, true])("changes nothing when both changed the same lines, and a new pull request has the design's (sent before: %s)", async (sent) => {
  await designOn();
  if (sent) {
    await send({ pullRequest: "add" });
    await step("Footer.tsx", "export const Footer = () => <p>So long</p>;\n", "/bye");
  }
  const mine = inDesign("Footer.tsx");
  const tip = theirs({ "Footer.tsx": "export const Footer = () => <p>Farewell</p>;\n" });
  const before = whole();
  expect(await getThem()).toMatchObject({ status: 409, body: { reason: "conflict", files: ["Footer.tsx"], pages: sent ? ["/bye"] : [] } });
  expect(whole()).toBe(before);
  expect(inDesign("Footer.tsx")).toBe(mine);

  expect((await send({ pullRequest: "new" })).body.handoff).toMatchObject({ prUrl: "https://github.com/acme/app/pull/13" });
  expect(flag(created[0]!, "--base")).toBe("bolder");
  expect(git(acme, "show", "inspa/calmer-footer:Footer.tsx")).toBe(mine.trim());
  expect(changed(acme, "bolder", "inspa/calmer-footer")).toEqual(["Footer.tsx"]);
  expect(git(acme, "rev-parse", "bolder")).toBe(tip);
  // The next changes stay with the new one.
  await step("Header.tsx", "export const Header = () => <h1><b>All invoices</b></h1>;\n");
  expect((await send({ push: true })).status).toBe(200);
  expect(git(acme, "show", "inspa/calmer-footer:Header.tsx")).toContain("All invoices");
  expect(git(acme, "rev-parse", "bolder")).toBe(tip);
  expect(forced()).toEqual([]);
});

it("a commit that lands while it is being sent is kept: nothing goes, and it can be brought in", async () => {
  await designOn();
  let tip = "";
  meanwhile = () => void (tip = theirs({ "Other.tsx": "export {};\n" }));
  expect((await send({ pullRequest: "add" })).body.handoff).toMatchObject({ prUrl: null, problem: "behind" });
  expect(git(acme, "rev-parse", "bolder")).toBe(tip);
  expect((await getThem()).status).toBe(200);
  expect((await send({ pullRequest: "add" })).body.handoff.addedToPr).toBe(URL_12);
  expect(git(acme, "rev-parse", "bolder^")).toBe(tip);

  // Between git's own look at the branch and its write, which the server notices.
  const old = git(acme, "rev-parse", "bolder");
  const late = git(acme, "commit-tree", "bolder^{tree}", "-p", "bolder", "-m", "late");
  const hook = path.join(acme, "hooks", "pre-receive");
  writeFileSync(hook, `#!/bin/sh\nunset GIT_QUARANTINE_PATH\ngit update-ref refs/heads/bolder ${late} ${old}\n`, { mode: 0o755 });
  await step("Header.tsx", "export const Header = () => <h1><b>All invoices</b></h1>;\n");
  expect((await send({ push: true })).body.handoff).toMatchObject({ prUrl: null, problem: "behind" });
  rmSync(hook);
  expect(git(acme, "rev-parse", "bolder")).toBe(late);
  expect((await getThem()).status).toBe(200);
  expect((await send({ push: true })).body.handoff.addedToPr).toBe(URL_12);
  expect(git(acme, "rev-parse", "bolder^")).toBe(late);
  expect(forced()).toEqual([]);
});

/** A design with a pull request of its own, 13, into the first one's branch. */
async function ownPull() {
  await designOn();
  await send({ pullRequest: "new" });
}
const OWN = "inspa/calmer-footer";

it("a pull request the design made: gets someone else's commits too, also once git fetched them", async () => {
  await ownPull();
  const tip = theirs({ "Other.tsx": "export {};\n" }, acme, OWN);
  await step("Footer.tsx", "export const Footer = () => <p>So long</p>;\n");
  // An editor's own fetch moves the remote-tracking branch; their commit is still not written over.
  git(folder, "fetch", "-q", "origin");
  expect((await send({ push: true })).body.handoff).toMatchObject({ problem: "behind" });
  expect(git(acme, "rev-parse", OWN)).toBe(tip);

  expect(await pull()).toMatchObject({ number: 13, state: "newer", commits: 1 });
  expect((await getThem()).status).toBe(200);
  expect(inDesign("Other.tsx")).toBe("export {};\n");
  expect((await send({ push: true })).status).toBe(200);
  expect(git(acme, "rev-parse", `${OWN}^`)).toBe(tip);
  expect(git(acme, "ls-tree", "--name-only", OWN)).toContain("Other.tsx");
  expect(git(acme, "show", `${OWN}:Footer.tsx`)).toContain("So long");

  // The branch the design started from moves on as well: an update from it keeps theirs.
  writeFileSync(path.join(folder, "Base.tsx"), "export {};\n");
  git(folder, "add", ".");
  git(folder, "commit", "-q", "-m", "base");
  git(folder, "push", "-q", "origin", "HEAD:bolder");
  expect(await core.updateDesign(current())).toEqual(["Base.tsx"]);
  expect(inDesign("Other.tsx")).toBe("export {};\n");
  expect((await send({ push: true })).status).toBe(200);
  expect(git(acme, "ls-tree", "--name-only", OWN).split("\n")).toEqual(expect.arrayContaining(["Base.tsx", "Other.tsx"]));
  expect(changed(acme, "bolder", OWN).sort()).toEqual(["Footer.tsx", "Other.tsx"]);

  // Someone merges that branch into the pull request and goes on: what both have already is no conflict.
  git(work, "fetch", "-q", acme, "bolder");
  git(work, "branch", "-f", "into", "FETCH_HEAD");
  git(work, "fetch", "-q", acme, OWN);
  git(work, "reset", "-q", "--hard", "FETCH_HEAD");
  git(work, "merge", "-q", "--no-ff", "-m", "merge", "into");
  git(work, "push", "-q", acme, `HEAD:${OWN}`);
  const on = theirs({ "Other.tsx": "export const a = 2;\n" }, acme, OWN);
  expect((await getThem()).status).toBe(200);
  expect(inDesign("Other.tsx")).toContain("a = 2");
  await step("Footer.tsx", "export const Footer = () => <p>Later</p>;\n");
  expect((await send({ push: true })).status).toBe(200);
  expect(git(acme, "rev-parse", `${OWN}^`)).toBe(on);
  expect(forced()).toEqual([]);
});

it("a pull request the design made, with the same lines changed: all of it goes into another one, on a branch of its own", async () => {
  await ownPull();
  await step("Footer.tsx", "export const Footer = () => <p>So long</p>;\n");
  const tip = theirs({ "Footer.tsx": "export const Footer = () => <p>Farewell</p>;\n" }, acme, OWN);
  expect((await getThem()).body.reason).toBe("conflict");
  expect((await send({ pullRequest: "new" })).body.handoff).toMatchObject({ branch: `${OWN}-2` });
  expect(git(acme, "show", `${OWN}-2:Footer.tsx`)).toContain("So long");
  expect(git(acme, "rev-parse", OWN)).toBe(tip);
  await step("Header.tsx", "export const Header = () => <h1><b>All invoices</b></h1>;\n");
  expect((await send({ push: true })).body.handoff.branch).toBe(`${OWN}-2`);
  expect(git(acme, "rev-parse", OWN)).toBe(tip);
});

it("a pull request whose commits were replaced is left alone", async () => {
  await designOn();
  await send({ pullRequest: "add" });
  git(work, "reset", "-q", "--hard", "main");
  put("Header.tsx", "export const Header = () => <h1>Other</h1>;\n", "again");
  git(work, "push", "-q", "--force", acme, "HEAD:bolder");
  expect(await pull()).toMatchObject({ state: "apart" });
  const before = whole();
  expect((await getThem()).status).toBe(409);
  expect(whole()).toBe(before);
});

it("keeps commits of the user's own in the design and out of the pull request", async () => {
  await openPull();
  writeFileSync(path.join(folder, "mine.ts"), "export {};\n");
  git(folder, "add", ".");
  git(folder, "commit", "-q", "-m", "mine");
  await serve(await core.createDesign(folder, { name: "Calmer footer" }));
  await step("Footer.tsx", FOOTER);
  const tip = theirs({ "Other.tsx": "export {};\n" });
  expect((await getThem()).status).toBe(200);
  expect(inDesign("mine.ts")).toBe("export {};\n");
  expect((await send({ pullRequest: "add" })).body.handoff.addedToPr).toBe(URL_12);
  expect(git(acme, "rev-parse", "bolder^")).toBe(tip);
  expect(changed(acme, "bolder^", "bolder")).toEqual(["Footer.tsx"]);
});

it.each(["can push", "no push"] as const)("gets a fork's newer commits (%s)", async (fork) => {
  await designOn(fork);
  const tip = theirs({ "Other.tsx": "export {};\n" }, eve);
  git(work, "push", "-q", acme, "HEAD:refs/pull/12/head");
  expect((await getThem()).status).toBe(200);
  const made = await send({ pullRequest: fork === "can push" ? "add" : "new" });
  expect(made.body.handoff.prUrl).not.toBeNull();
  const [repo, branch] = fork === "can push" ? [eve, "bolder"] : [acme, OWN];
  expect(git(repo, "rev-parse", `${branch}^`)).toBe(tip);
  expect(changed(repo, `${branch}^`, branch)).toEqual(["Footer.tsx"]);
});

it("says when the pull request was merged or closed, and sends nothing more to it", async () => {
  await designOn();
  state12 = "closed";
  expect(await pull()).toMatchObject({ state: "closed", unsent: true });
  state12 = "open";
  await send({ pullRequest: "add" });
  await step("Footer.tsx", "export const Footer = () => <p>So long</p>;\n");
  const tip = git(acme, "rev-parse", "bolder");
  state12 = "merged";
  expect(await pull()).toMatchObject({ state: "merged", unsent: true });
  expect((await getThem()).status).toBe(409);
  const no = await send({ push: true });
  expect(no).toMatchObject({ status: 409, body: { error: expect.stringContaining("merged") } });
  expect((await send({})).body.handoff.prUrl).toBe("https://github.com/acme/app/pull/13");
  expect(flag(created[0]!, "--base")).toBe("main");
  expect(git(acme, "show", `${OWN}:Footer.tsx`)).toContain("So long");
  expect(git(acme, "rev-parse", "bolder")).toBe(tip);
});

it("says nothing when GitHub can't be reached", async () => {
  await designOn();
  rmSync(acme, { recursive: true });
  expect(await pull()).toBeNull();
});

it("names the pages of a conflict, and keeps a page that was left out for later", async () => {
  const page = (text: string) => `export default function Page() {\n  return <p>${text}</p>;\n}\n`;
  for (const at of ["app", "app/about"]) mkdirSync(path.join(work, at), { recursive: true });
  writeFileSync(path.join(work, "app/page.tsx"), page("Home"));
  writeFileSync(path.join(work, "package.json"), '{"name":"app","private":true,"dependencies":{"next":"15.0.0"}}\n');
  put("app/about/page.tsx", page("About"), "pages");
  await openPull();
  await serve(await core.createDesign(folder, { name: "Calmer footer" }));
  await step("app/page.tsx", page("My home"), "/");
  await step("app/about/page.tsx", page("My about"), "/about");
  expect((await send({ pullRequest: "new", leave: ["/about"] })).body.handoff.left).toEqual(["/about"]);
  expect(git(acme, "show", `${OWN}:app/about/page.tsx`)).toContain("<p>About");

  const tip = theirs({ "app/page.tsx": page("Their home"), "Other.tsx": "export {};\n" }, acme, OWN);
  expect((await getThem()).status).toBe(200);
  expect(inDesign("app/page.tsx")).toContain("Their home");
  expect(inDesign("app/about/page.tsx")).toContain("My about");
  expect((await send({ leave: [] })).body.handoff.prUrl).not.toBeNull();
  expect(git(acme, "rev-parse", `${OWN}^`)).toBe(tip);
  expect(changed(acme, `${OWN}^`, OWN)).toEqual(["app/about/page.tsx"]);

  await step("app/about/page.tsx", page("My own about"), "/about");
  theirs({ "app/about/page.tsx": page("Their about") }, acme, OWN);
  expect((await getThem()).body).toMatchObject({ reason: "conflict", pages: ["/about"] });
});

it("the pages left out go into a pull request of their own, without what the first one got", async () => {
  const page = (text: string) => `export default function Page() {\n  return <p>${text}</p>;\n}\n`;
  for (const at of ["app", "app/about"]) mkdirSync(path.join(work, at), { recursive: true });
  writeFileSync(path.join(work, "app/page.tsx"), page("Home"));
  put("app/about/page.tsx", page("About"), "pages");
  await openPull();
  await serve(await core.createDesign(folder, { name: "Calmer footer" }));
  await step("app/page.tsx", page("My home"), "/");
  await step("app/about/page.tsx", page("My about"), "/about");
  await send({ pullRequest: "new", leave: ["/about"] });
  theirs({ "Other.tsx": "export {};\n" }, acme, OWN);
  expect((await getThem()).status).toBe(200);
  const rest = (await send({ rest: true })).body.handoff;
  expect(rest.branch).toBe(`${OWN}-2`);
  expect(changed(acme, "bolder", `${OWN}-2`)).toEqual(["app/about/page.tsx"]);
  // That one can't get newer commits, and never writes over them either.
  const tip = theirs({ "More.tsx": "export {};\n" }, acme, `${OWN}-2`);
  expect(await pull()).toMatchObject({ state: "apart" });
  await step("app/about/page.tsx", page("My own about"), "/about");
  expect((await send({ push: true })).body.handoff.problem).toBe("behind");
  expect(git(acme, "rev-parse", `${OWN}-2`)).toBe(tip);
});
