/** Share with the design in the project's own GitHub, against a repository on this computer that git takes for GitHub's. */
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type CommandRunner, defaultRunner, fetchReview, type PullRequestState, type Session } from "@inspa/core";
import { githubShareCommand, type GithubShare, sendGithubShareCommand } from "@inspa/protocol";
import { afterEach, beforeEach, expect, it } from "vitest";
import { createGithubShare, GITHUB_LINK_PATH, openAddress } from "./share-github.js";

let dir: string;
let root: string;
let daemon: Server;
let visibility: string;
let state: PullRequestState["state"];
let prUrl: string | undefined;
let openedFrom: string | undefined;
/** What happens while the design is sent: GitHub's answers can change under it. */
let onFetch: () => void;
/** The pull request's newest commit, as GitHub says. */
let head: string;
/** The step the design is at, and the one that was sent. */
let step: { now: string; sent: string; left?: string[] };

const git = (cwd: string, ...args: string[]) => execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
const run: CommandRunner = async (cmd, args, opts) => {
  if (cmd === "gh" && args[0] === "pr") return { code: head ? 0 : 1, stdout: JSON.stringify({ headRefOid: head }), stderr: "" };
  if (cmd === "gh") return args[1] === "view" ? { code: 0, stdout: `${visibility}\n`, stderr: "" } : { code: 1, stdout: "", stderr: "no" };
  const done = await defaultRunner(cmd, args, opts);
  if (args[0] === "fetch") onFetch();
  return done;
};

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), "inspa-share-github-"));
  root = join(dir, "shop");
  mkdirSync(root);
  writeFileSync(join(root, "index.html"), "<!doctype html><html><head><title>Shop</title></head><body><h1>Shop</h1></body></html>");
  writeFileSync(join(root, "about.html"), "<!doctype html><html><head></head><body>About</body></html>");
  git(dir, "init", "-q", "--bare", "bare.git");
  git(root, "init", "-q");
  git(root, "config", "user.name", "Ana");
  git(root, "remote", "add", "origin", "https://github.com/acme/shop.git");
  git(root, "config", `url.${join(dir, "bare.git")}.insteadOf`, "https://github.com/acme/shop.git");
  visibility = "PRIVATE";
  state = "open";
  prUrl = "https://github.com/acme/shop/pull/12";
  openedFrom = undefined;
  onFetch = () => {};
  head = "";
  step = { now: "a", sent: "a" };
  const share = createGithubShare({
    root,
    env: { INSPA_CONFIG_DIR: join(dir, "config") },
    run,
    // Only what a hand-off leaves in a session counts here.
    session: () =>
      ({
        root,
        cur: 0,
        checkpoints: [{ sha: step.now }],
        ...(prUrl ? { handoff: { branch: "inspa/x", prUrl, prNumber: 12, step: 0, sha: step.sent, at: "", left: step.left } } : {}),
      }) as unknown as Session,
    openedFrom: async () => openedFrom,
    prReader: async (_root, ref) => ({ number: Number(/\d+$/.exec(ref)![0]), url: ref, state, approved: false }),
  });
  daemon = createServer((req, res) => void share.handle(req, res, req.url!).then((mine) => mine || res.writeHead(404).end()));
  await new Promise<void>((r) => daemon.listen(0, "127.0.0.1", r));
});
afterEach(() => {
  daemon.close();
  rmSync(dir, { recursive: true, force: true });
});

async function call(method: string, body?: unknown): Promise<{ status: number; json: Record<string, unknown> }> {
  const res = await fetch(`http://127.0.0.1:${(daemon.address() as AddressInfo).port}${GITHUB_LINK_PATH}`, {
    method,
    ...(body ? { headers: { "content-type": "application/json" }, body: JSON.stringify(body) } : {}),
  });
  return { status: res.status, json: (await res.json()) as Record<string, unknown> };
}
const now = async (): Promise<GithubShare> => githubShareCommand.response.parse((await call("GET")).json);
const page = (route: string, name = "Home") => ({ name, route, width: 1280, height: 800 });
const ask = { pages: [page("/")], title: "Calmer", pullRequest: 12, to: { repo: "acme/shop", visibility: "private" } };
const kept = () => fetchReview({ from: { root }, pullRequest: 12, run });

it("sends, updates and takes out the design, always under the pull request's own address", async () => {
  expect(await now()).toEqual({ to: { repo: "acme/shop", visibility: "private" }, problem: null, pr: { number: 12, url: prUrl, open: true }, link: null });
  const made = await call("POST", { ...ask, pages: [page("/"), page("/about", "About"), page("/gone", "Gone")] });
  const { share, leftOut } = sendGithubShareCommand.response.parse(made.json);
  expect(leftOut).toEqual(["Gone"]);
  expect(share.link).toMatchObject({ url: "https://kaiserarg.github.io/inspa/open.html#acme/shop/pull/12", version: 1 });
  expect(await now()).toEqual(share);
  const first = (await kept())!.manifest;
  expect(first).toMatchObject({ title: "Calmer", by: "Ana", version: 1, pages: [{ name: "Home" }, { name: "About" }] });

  // The next version goes on from what is there, also on a computer that didn't send it.
  rmSync(join(dir, "config"), { recursive: true });
  expect((await now()).link).toBeNull();
  const next = sendGithubShareCommand.response.parse((await call("POST", { ...ask, note: "Warmer" })).json);
  expect(next.share.link).toMatchObject({ url: share.link!.url, version: 2, pages: [{ name: "Home", route: "/" }] });
  expect((await kept())!.manifest).toMatchObject({ id: first.id, version: 2, note: "Warmer" });

  expect((await call("DELETE", { pullRequest: 12 })).json).toMatchObject({ link: null });
  expect([await kept(), (await now()).link]).toEqual([null, null]);
}, 60_000);

it("says which commit the pages are made from, only when they are", async () => {
  const commit = (text: string) => {
    writeFileSync(join(root, "about.html"), `<!doctype html><html><head></head><body>${text}</body></html>`);
    git(root, "add", ".");
    git(root, "-c", "user.email=a@b.invalid", "commit", "-q", "--no-gpg-sign", "-m", "x");
    return git(root, "rev-parse", "HEAD");
  };
  const sent = commit("One");
  git(root, "branch", "inspa/x");
  const said = async () => {
    expect((await call("POST", ask)).status).toBe(200);
    return (await kept())!.manifest.head;
  };
  head = sent;
  expect(await said()).toBe(sent);
  // GitHub doesn't say, or somebody else pushed.
  for (head of ["", "c".repeat(40)]) expect(await said()).toBeUndefined();
  head = sent;
  // The design has changes that weren't sent, or pages were left out.
  step = { now: "b", sent: "a" };
  expect(await said()).toBeUndefined();
  step = { now: "a", sent: "a", left: ["/about"] };
  expect(await said()).toBeUndefined();
  // The pull request it was opened from: the project's folder is what counts.
  prUrl = undefined;
  openedFrom = "https://github.com/acme/shop/pull/12";
  expect(await said()).toBe(sent);
  commit("Two");
  expect(await said()).toBeUndefined();
}, 120_000);

it("sends nothing when the repository, who can see it or the pull request is not what was shown", async () => {
  visibility = "PUBLIC";
  expect((await now()).to).toMatchObject({ visibility: "public", notice: expect.stringContaining("anyone can see") });
  const refused = async (body: object, why: RegExp) => {
    const r = await call("POST", body);
    expect([r.status, r.json.error]).toEqual([409, expect.stringMatching(why)]);
    expect(git(join(dir, "bare.git"), "for-each-ref")).toBe("");
  };
  await refused(ask, /who can see it, has changed/);
  await refused({ ...ask, pullRequest: 11 }, /pull request has changed/);
  state = "merged";
  await refused({ ...ask, to: { repo: "acme/shop", visibility: "public" } }, /is closed/);
  // It turns public while the app is built.
  state = "open";
  visibility = "PRIVATE";
  onFetch = () => (visibility = "PUBLIC");
  await refused(ask, /who can see it, has changed/);
  onFetch = () => {};
  visibility = "PRIVATE";
  const key = ["sk", "live", "x".repeat(4), "9f8e7d6c5b4a39281706f5e4"].join("_");
  writeFileSync(join(root, "pay.js"), `const k = "${key}";\n`);
  await refused(ask, /looks like a key/);
  expect((await call("POST", { ...ask, pages: [] })).status).toBe(400);
}, 60_000);

it("a closed pull request's design can still be taken out", async () => {
  await call("POST", ask);
  state = "closed";
  expect(await now()).toMatchObject({ pr: { open: false }, link: { version: 1 } });
  expect((await call("DELETE", { pullRequest: 12 })).status).toBe(200);
  expect(await kept()).toBeNull();
}, 60_000);

it("says what is missing: a pull request, GitHub, or a repository of its own", async () => {
  prUrl = undefined;
  expect(await now()).toMatchObject({ pr: null, problem: null, to: { repo: "acme/shop" } });
  openedFrom = "https://github.com/acme/shop/pull/7";
  expect(await now()).toMatchObject({ pr: { number: 7, open: true } });
  openedFrom = "https://github.com/other/shop/pull/7";
  expect(await now()).toMatchObject({ pr: null, problem: expect.stringContaining("other/shop") });
  git(root, "remote", "set-url", "origin", "https://gitlab.com/acme/shop.git");
  expect(await now()).toMatchObject({ to: null, problem: expect.stringContaining("somewhere else") });
  git(root, "remote", "remove", "origin");
  expect(await now()).toEqual({ to: null, problem: null, pr: null, link: null });
});

it.each([
  ["acme/shop", true],
  ["a-b/shop.js_2", true],
  ["acme/.github", false],
  ["acme/-x", false],
  ["a--b/shop", false],
  ["acme-/shop", false],
  ["acme/shop.git", false],
])("makes an address for %s: %s", (repo, fine) => {
  expect(openAddress(repo, 3)).toBe(fine ? `https://kaiserarg.github.io/inspa/open.html#${repo}/pull/3` : undefined);
});
