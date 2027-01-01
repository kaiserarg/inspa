/**
 * A design's package (review-package.ts) in the project's own GitHub repository, and back:
 *
 *   const to = await reviewDestination({ root }, run); // show to.repo and to.notice, and wait for the person's press
 *   await sendReview({ root, to, pullRequest: 12, data, run });
 *   const design = await fetchReview({ from: { repo: "acme/app" }, pullRequest: 12, run }); // null: none there
 *   await removeReview({ root, pullRequest: 12, run });
 *
 * It is one commit without history under {@link reviewRef}, which is neither a branch nor a tag: a clone doesn't take
 * it along, and a workflow that runs on a push has nothing to run for. Sending again puts the new one in its place;
 * the last one sent wins. GitHub can keep a commit that was replaced or removed for a while, for who knows its id.
 *
 * Everything happens in a repository of its own in a temporary folder, so the project gets no objects, no references
 * and none of its hooks run. Git still signs in as it does in the project. `run` is what runs `git` and `gh`; the one
 * that knows Inspa's own GitHub sign-in is `githubRunner` in `@inspa/cli`.
 *
 * What comes back is code somebody else wrote: see review-package.ts for how to show it.
 */
import { spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { staysInside, UnzipError, type ZipEntry } from "../export/unzip.js";
import { type CommandResult, type CommandRunner, defaultRunner, githubRepoUrl, handoffProblem, type HandoffProblem } from "../handoff.js";
import { readReviewEntries, readReviewPackage, REVIEW_MANIFEST_FILE, REVIEW_PACKAGE_LIMITS, type ReviewPackage } from "./review-package.js";

/** `changed`: the repository, or who can see it, is not what the person was shown. `large`: a file GitHub won't take. */
export type ReviewGithubProblem = HandoffProblem | "changed" | "large";

const SENTENCES: Partial<Record<ReviewGithubProblem, string>> = {
  "no-remote": "This project isn't on GitHub yet. Put it there first.",
  "no-access": "Your GitHub account can't do this in this repository. Ask its owner for access.",
  "not-allowed": "The organization on GitHub hasn't let Inspa in yet. Ask one of its owners to approve it.",
  "sign-in": "Sign in to GitHub first.",
  refused: "A rule of this repository on GitHub doesn't allow this. Ask who looks after the repository.",
  offline: "Inspa can't reach GitHub. Check your internet connection, then try again.",
  changed: "The repository, or who can see it, has changed, so nothing was sent. Check it, then send again.",
  large: "A file in this design is larger than the 100 MB GitHub takes, so nothing was sent.",
};

/** Its message is a sentence for the person; `cause` has what git said. */
export class ReviewGithubError extends Error {
  override name = "ReviewGithubError";
  constructor(
    readonly problem: ReviewGithubProblem,
    said?: string,
  ) {
    super(SENTENCES[problem] ?? "That didn't work on GitHub. Try again.", said ? { cause: new Error(said.replace(/:\/\/[^@/\s]+@/g, "://")) } : {});
  }
}

export interface ReviewDestination {
  /** `owner/name`. */
  repo: string;
  /** `internal`: everyone in the company that owns it. `unknown`: GitHub didn't say. */
  visibility: "public" | "internal" | "private" | "unknown";
  /** Who else can see the design there, to show before it is sent. Missing for a private repository. */
  notice?: string;
}

/** A project's folder, for its `origin`; or a repository's `owner/name`, when there is no clone. */
export type ReviewPlace = { root: string } | { repo: string };

/** Where a pull request's design is kept. */
export function reviewRef(pullRequest: number): string {
  if (!Number.isSafeInteger(pullRequest) || pullRequest < 1) throw new TypeError("A pull request's number is a whole number from 1.");
  return `refs/inspa/review/${pullRequest}`;
}

const MAX_GITHUB_FILE = 100 * 1024 * 1024;
const HERE = "refs/review";
/** The settings that say how git reaches GitHub and signs in there. */
const SIGN_IN = /^(credential|http|https|url)\.|^core\.sshcommand$/;
/** Git sends one of these for every time it reads it. */
const HEADER = /^http\.(.*\.)?extraheader$/s;

interface Remote {
  repo: string;
  /** Git's settings for {@link inScratch}, with the address as `origin`. */
  config: [string, string][];
}

const isGithub = (url: string) => /^(https:\/\/([^@/]+@)?|ssh:\/\/git@|git@)github\.com[:/]/i.test(url);
const nameOf = (url: string | undefined) => (url && isGithub(url) ? githubRepoUrl(url)?.replace("https://github.com/", "") : undefined);

/** Git's settings as it reads them in `cwd`, in that order. */
async function settingsIn(cwd: string, run: CommandRunner, env?: Record<string, string>): Promise<[string, string][]> {
  const listed = await run("git", ["config", "--list", "-z"], { cwd, ...(env ? { env } : {}) });
  return listed.stdout.split("\0").flatMap((entry): [string, string][] => {
    const at = entry.indexOf("\n");
    return at < 0 ? [] : [[entry.slice(0, at), entry.slice(at + 1)]];
  });
}

async function remoteOf(place: ReviewPlace, run: CommandRunner): Promise<Remote> {
  if ("repo" in place) {
    if (!/^\w[\w.-]*\/[\w.-]+$/.test(place.repo)) throw new TypeError("A repository is named owner/name.");
    const ssh = (await run("gh", ["config", "get", "git_protocol", "--host", "github.com"], { cwd: tmpdir() })).stdout.trim() === "ssh";
    const url = ssh ? `git@github.com:${place.repo}.git` : `https://github.com/${place.repo}.git`;
    return { repo: place.repo, config: [["remote.origin.url", url]] };
  }
  const all = await settingsIn(place.root, run);
  const first = (key: string) => all.find(([k]) => k === key)?.[1];
  const url = first("remote.origin.url");
  const repo = nameOf(url);
  if (!url || !repo) throw new ReviewGithubError("no-remote");
  const config = all.filter(([key]) => SIGN_IN.test(key));
  config.push(["remote.origin.url", url]);
  // Some read over https and send over ssh. Another repository than the one the person is shown is never sent to.
  const pushUrl = first("remote.origin.pushurl");
  if (pushUrl && nameOf(pushUrl)?.toLowerCase() === repo.toLowerCase()) config.push(["remote.origin.pushurl", pushUrl]);
  return { repo, config };
}

/** Git with bytes in and out, which a {@link CommandRunner} doesn't have. Nothing here talks to GitHub. */
function gitBytes(cwd: string, args: string[], input: (string | Buffer)[]): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const child = spawn("git", args, { cwd, windowsHide: true, stdio: ["pipe", "pipe", "pipe"] });
    const out: Buffer[] = [];
    let said = "";
    child.stdout.on("data", (b: Buffer) => out.push(b));
    child.stderr.on("data", (b: Buffer) => (said += b.toString()));
    child.on("error", (e) => reject(new ReviewGithubError("failed", e.message)));
    child.on("close", (code) => (code === 0 ? resolve(Buffer.concat(out)) : reject(new ReviewGithubError("failed", said))));
    child.stdin.on("error", () => {}); // it stopped early: `close` says why
    for (const part of input) child.stdin.write(part);
    child.stdin.end();
  });
}

type Git = (...args: string[]) => Promise<CommandResult>;

/** `work` in an empty repository that is gone afterwards. The settings go through the environment: they can hold a key. */
async function inScratch<T>(remote: Remote, run: CommandRunner, work: (git: Git, dir: string) => Promise<T>): Promise<T> {
  const dir = await mkdtemp(path.join(tmpdir(), "inspa-review-"));
  try {
    const made = await run("git", ["init", "--quiet", "--bare", "--template=", "--object-format=sha1", dir], { cwd: dir });
    if (made.code !== 0) throw new ReviewGithubError("failed", made.stderr);
    // The person's own settings for all projects count here too. Their headers are left out, or each is sent twice.
    // An empty value, which makes git forget the earlier ones, would also drop a general header next to one for an address.
    const config = [...remote.config];
    for (const [key, value] of await settingsIn(dir, run, { GIT_CONFIG_COUNT: "0" })) {
      const at = HEADER.test(key) ? config.findIndex(([k, v]) => k === key && v === value) : -1;
      if (at >= 0) config.splice(at, 1);
    }
    const env: Record<string, string> = { GIT_CONFIG_COUNT: String(config.length) };
    config.forEach(([key, value], i) => {
      env[`GIT_CONFIG_KEY_${i}`] = key;
      env[`GIT_CONFIG_VALUE_${i}`] = value;
    });
    return await work((...args) => run("git", args, { cwd: dir, env }), dir);
  } finally {
    await rm(dir, { recursive: true, force: true, maxRetries: 3 });
  }
}

const problemIn = (r: CommandResult) => new ReviewGithubError(handoffProblem(`${r.stderr}\n${r.stdout}`), r.stderr || r.stdout);
const PUSH = ["push", "--quiet", "--no-verify", "--no-signed", "--no-follow-tags", "--recurse-submodules=no"];

async function destinationOf({ repo }: Remote, run: CommandRunner): Promise<ReviewDestination> {
  const r = await run("gh", ["repo", "view", repo, "--json", "visibility", "--jq", ".visibility"], { cwd: tmpdir() });
  const answer = r.stdout.trim().toLowerCase();
  if (r.code !== 0 || !(answer === "public" || answer === "internal" || answer === "private"))
    return { repo, visibility: "unknown", notice: `Inspa couldn't check whether ${repo} is public. If it is, anyone can see this design there.` };
  if (answer === "public") return { repo, visibility: answer, notice: `${repo} is public, so anyone can see this design there.` };
  if (answer === "internal") return { repo, visibility: answer, notice: `Everyone in the company that owns ${repo} can see this design there.` };
  return { repo, visibility: answer };
}

/** Where the design of the project at `root` would go, and who can see it there. Sends nothing. */
export async function reviewDestination({ root }: { root: string }, run: CommandRunner = defaultRunner): Promise<ReviewDestination> {
  return destinationOf(await remoteOf({ root }, run), run);
}

export interface SendReviewOptions {
  root: string;
  /** What {@link reviewDestination} gave and the person agreed to. When it is no longer so, nothing is sent. */
  to: ReviewDestination;
  pullRequest: number;
  /** The package: its path or its bytes. */
  data: string | Uint8Array;
  run?: CommandRunner;
}

/**
 * Puts the package in the repository, in place of the one before. Only ever call it for the person's press.
 * Throws {@link ReviewGithubError}, or `ReviewPackageError` when `data` is no package.
 */
export async function sendReview({ root, to, pullRequest, data, run = defaultRunner }: SendReviewOptions): Promise<{ ref: string; commit: string }> {
  const ref = reviewRef(pullRequest);
  const { manifest, files } = await readReviewPackage(data);
  if (files.some((f) => f.data.length > MAX_GITHUB_FILE)) throw new ReviewGithubError("large");
  const remote = await remoteOf({ root }, run);
  const now = await destinationOf(remote, run);
  if (now.repo !== to.repo || now.visibility !== to.visibility) throw new ReviewGithubError("changed");

  // Nobody's name or address: the repository can be public. The manifest says who made the design.
  const message = `Design for review, version ${manifest.version}\n`;
  const stream: (string | Buffer)[] = [
    `commit ${HERE}\ncommitter Inspa <inspa@localhost> ${Math.max(0, Math.floor(Date.parse(manifest.at) / 1000))} +0000\n`,
    `data ${Buffer.byteLength(message)}\n${message}\n`,
  ];
  for (const f of [...files, { path: REVIEW_MANIFEST_FILE, data: Buffer.from(JSON.stringify(manifest, null, 2)) }])
    stream.push(`M 100644 inline "${f.path.replace(/["\\]/g, "\\$&")}"\ndata ${f.data.length}\n`, f.data, "\n");

  return inScratch(remote, run, async (git, dir) => {
    await gitBytes(dir, ["fast-import", "--quiet"], stream);
    const commit = (await git("rev-parse", "--verify", HERE)).stdout.trim();
    const sent = await git(...PUSH, "--force", "origin", `${HERE}:${ref}`);
    if (sent.code !== 0) throw problemIn(sent);
    return { ref, commit };
  });
}

/** The files of the commit in `dir`, held to the rules of a package before one is read. */
function filesIn(dir: string, listed: CommandResult): ZipEntry[] {
  if (listed.code !== 0) throw new UnzipError("broken"); // also a list too long to be a package's
  const names = new Set<string>();
  let total = 0;
  const found = listed.stdout
    .split("\0")
    .filter(Boolean)
    .map((line) => {
      const [, mode, id, bytes, name] = /^(\d+) \w+ ([0-9a-f]+) +(\d+|-)\t(.*)$/s.exec(line) ?? [];
      if (!name || names.has(name)) throw new UnzipError("broken");
      if (!staysInside(name)) throw new UnzipError("path");
      if (mode !== "100644") throw new UnzipError("link");
      names.add(name);
      total += Number(bytes);
      return { path: name, id: id!, size: Number(bytes) };
    });
  if (found.length > REVIEW_PACKAGE_LIMITS.files || total > REVIEW_PACKAGE_LIMITS.bytes) throw new UnzipError("large");

  let all: Promise<Buffer[]> | undefined;
  const readAll = async () => {
    const out = await gitBytes(dir, ["cat-file", "--batch"], [found.map((f) => `${f.id}\n`).join("")]);
    let at = 0;
    return found.map(({ size }) => {
      const from = out.indexOf("\n", at) + 1; // after "<id> blob <size>"
      at = from + size + 1;
      return Buffer.from(out.subarray(from, from + size));
    });
  };
  return found.map(({ path: name, size }, i) => ({ path: name, size, read: async () => (await (all ??= readAll()))[i]! }));
}

/**
 * The design of a pull request; null when there is none. Gets that one commit, and nothing of the project.
 * Throws {@link ReviewGithubError}, or `ReviewPackageError` when what is there is no whole, safe package.
 */
export async function fetchReview(o: { from: ReviewPlace; pullRequest: number; run?: CommandRunner }): Promise<ReviewPackage | null> {
  const ref = reviewRef(o.pullRequest);
  const run = o.run ?? defaultRunner;
  return inScratch(await remoteOf(o.from, run), run, async (git, dir) => {
    const got = await git("fetch", "--quiet", "--depth=1", "--no-tags", "--no-recurse-submodules", "origin", `+${ref}:${HERE}`);
    if (/couldn't find remote ref/i.test(got.stderr)) return null;
    if (got.code !== 0) throw problemIn(got);
    const listed = await git("ls-tree", "-r", "-l", "-z", "--full-tree", HERE);
    return readReviewEntries(() => filesIn(dir, listed));
  });
}

/** Takes the design of a pull request out of the repository. Fine when there is none. Throws {@link ReviewGithubError}. */
export async function removeReview(o: { root: string; pullRequest: number; run?: CommandRunner }): Promise<void> {
  const ref = reviewRef(o.pullRequest);
  const run = o.run ?? defaultRunner;
  await inScratch(await remoteOf({ root: o.root }, run), run, async (git) => {
    const gone = await git(...PUSH, "origin", `:${ref}`);
    if (gone.code !== 0 && !/remote ref does not exist/i.test(gone.stderr)) throw problemIn(gone);
  });
}
