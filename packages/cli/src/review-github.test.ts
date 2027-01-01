/** A design sent to a GitHub that asks for a sign-in, and got back: git's own http server on this computer, which only lets Inspa's token in. */
import { execFileSync, spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { type CommandRunner, defaultRunner, fetchReview, removeReview, reviewDestination, sendReview, zipOf } from "@inspa/core";
import { readFile } from "node:fs/promises";
import { afterAll, beforeAll, expect, it } from "vitest";
import { createGithubRunner } from "./github-runner.js";
import { githubAuthPath, writeGithubAuth } from "./launcher/github-auth.js";
import { fakeSecret } from "../test-secrets.js";

const TOKEN = fakeSecret("github-oauth", "review0123456789review0123456789abcd");
const tmp = mkdtempSync(path.join(tmpdir(), "inspa-review-http-"));
const root = path.join(tmp, "project");
const served = path.join(tmp, "served");
const bare = path.join(served, "acme", "app.git");
const git = (cwd: string, ...args: string[]) =>
  execFileSync("git", args, { cwd, stdio: ["ignore", "pipe", "pipe"] })
    .toString()
    .trim();
const env: Record<string, string> = { INSPA_CONFIG_DIR: path.join(tmp, "config") };
const shown: string[] = [];
/** The X- headers of every request git made. */
const sent: string[][] = [];

/** No gh here, and nobody else's keychain. */
const base: CommandRunner = async (cmd, args, opts) => {
  shown.push(args.join(" "));
  if (cmd === "gh") return { code: 127, stdout: "", stderr: "spawn gh ENOENT" };
  return defaultRunner(cmd, args, { ...opts, env: { GIT_CONFIG_GLOBAL: path.join(tmp, "none"), GIT_CONFIG_NOSYSTEM: "1", ...opts.env } });
};
const run = createGithubRunner({ base, env });

let server: Server;
beforeAll(async () => {
  server = createServer((req, res) => {
    const url = new URL(req.url!, "http://localhost");
    if (url.pathname === "/repos/acme/app") {
      const known = req.headers.authorization === `Bearer ${TOKEN}`;
      res.writeHead(known ? 200 : 404).end(JSON.stringify(known ? { visibility: "public", permissions: { push: true } } : {}));
      return;
    }
    sent.push(req.rawHeaders.flatMap((h, i, all) => (i % 2 === 0 && h.startsWith("X-") ? [`${h}: ${all[i + 1]}`] : [])));
    if (req.headers.authorization !== `Basic ${Buffer.from(`x-access-token:${TOKEN}`).toString("base64")}`) {
      res.writeHead(401, { "www-authenticate": 'Basic realm="fake"' }).end();
      return;
    }
    const cgi = spawn("git", ["http-backend"], {
      env: {
        ...process.env,
        GIT_PROJECT_ROOT: served,
        GIT_HTTP_EXPORT_ALL: "1",
        REMOTE_USER: "ana",
        REMOTE_ADDR: "127.0.0.1",
        REQUEST_METHOD: req.method,
        PATH_INFO: url.pathname,
        QUERY_STRING: url.search.slice(1),
        CONTENT_TYPE: req.headers["content-type"] ?? "",
        HTTP_CONTENT_ENCODING: String(req.headers["content-encoding"] ?? ""),
        GIT_PROTOCOL: String(req.headers["git-protocol"] ?? ""),
        ...(req.headers["content-length"] ? { CONTENT_LENGTH: req.headers["content-length"] } : {}),
      },
      stdio: ["pipe", "pipe", "ignore"],
    });
    req.pipe(cgi.stdin).on("error", () => {});
    const out: Buffer[] = [];
    cgi.stdout.on("data", (b: Buffer) => out.push(b));
    cgi.on("close", () => {
      const all = Buffer.concat(out);
      const split = all.indexOf("\r\n\r\n");
      const headers = Object.fromEntries(
        all
          .subarray(0, split)
          .toString()
          .split("\r\n")
          .map((line) => line.split(/: (.*)/s).slice(0, 2)),
      ) as Record<string, string>;
      res.writeHead(Number.parseInt(headers.Status ?? "200", 10), headers).end(all.subarray(split + 4));
    });
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const web = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  env.INSPA_GITHUB_API = web;
  mkdirSync(bare, { recursive: true });
  mkdirSync(root);
  git(bare, "init", "-q", "--bare");
  git(root, "init", "-q");
  git(root, "remote", "add", "origin", "https://github.com/acme/app.git");
  git(root, "config", `url.${web}/.insteadOf`, "https://github.com/");
});
afterAll(async () => {
  await new Promise((done) => server.close(done));
  rmSync(tmp, { recursive: true, force: true });
});

it("signed out it stops; with Inspa's sign-in it is sent, got back and removed", async () => {
  const manifest = {
    format: 1,
    id: "abcdefghij234567abcd",
    version: 1,
    title: "Calmer checkout",
    by: "Ana",
    at: "2026-05-04T10:00:00.000Z",
    kind: "spa",
    pages: [{ name: "Shop", src: "app/index.html", width: 1280, height: 800 }],
  };
  // Larger than what git sends in one piece.
  const big = Buffer.from(Array.from({ length: 2_000_000 }, (_, i) => (i * i * 31 + (i >> 7)) & 255));
  const data = await zipOf(
    "",
    async (dir) => {
      mkdirSync(path.join(dir, "app"));
      writeFileSync(path.join(dir, "review.json"), JSON.stringify(manifest));
      writeFileSync(path.join(dir, "app/index.html"), "<p>Shop</p>");
      writeFileSync(path.join(dir, "app/big.bin"), big);
    },
    (file) => readFile(file),
  );
  const unknown = await reviewDestination({ root }, run);
  expect(unknown.visibility).toBe("unknown");
  await expect(sendReview({ root, to: unknown, pullRequest: 4, data, run })).rejects.toMatchObject({ problem: "sign-in" });

  writeGithubAuth(githubAuthPath(env), { token: TOKEN, login: "ana", avatarUrl: null, scopes: ["repo"], api: env.INSPA_GITHUB_API!, createdAt: "" });
  const to = await reviewDestination({ root }, run);
  expect(to).toMatchObject({ repo: "acme/app", visibility: "public" });
  const { ref, commit } = await sendReview({ root, to, pullRequest: 4, data, run });
  expect(git(bare, "for-each-ref", "--format=%(refname) %(objectname)")).toBe(`${ref} ${commit}`);

  const back = await fetchReview({ from: { root }, pullRequest: 4, run });
  expect(back?.manifest).toEqual(manifest);
  expect(back?.files.find((f) => f.path === "app/big.bin")?.data.equals(big)).toBe(true);

  await removeReview({ root, pullRequest: 4, run });
  expect(await fetchReview({ from: { root }, pullRequest: 4, run })).toBeNull();
  expect(shown.join("\n")).not.toContain(TOKEN);
});

it("a header the person set for git arrives once, wherever it is set", async () => {
  const file = path.join(tmp, "global");
  const withGlobal = createGithubRunner({ base: (cmd, args, opts) => base(cmd, args, { ...opts, env: { GIT_CONFIG_GLOBAL: file, ...opts.env } }), env });
  const forAddress = `http.${env.INSPA_GITHUB_API}/.extraHeader`;
  const arrived = async () => {
    sent.length = 0;
    await fetchReview({ from: { root }, pullRequest: 5, run: withGlobal }).catch(() => {}); // what it gets is not what this is about
    expect(sent.length).toBeGreaterThan(0);
    return [...new Set(sent.map((headers) => headers.join(", ")))];
  };
  git(tmp, "config", "--file", file, "http.extraHeader", "X-Everywhere: 1");
  expect(await arrived()).toEqual(["X-Everywhere: 1"]);
  // Both: a general header stays next to one for the address, as git does it in the project.
  git(root, "config", forAddress, "X-Project: 1");
  expect(await arrived()).toEqual(["X-Everywhere: 1, X-Project: 1"]);
  git(tmp, "config", "--file", file, "--add", forAddress, "X-Address: 1");
  expect(await arrived()).toEqual(["X-Everywhere: 1, X-Address: 1, X-Project: 1"]);
  // Only in the project; and a project that starts over with an empty value.
  rmSync(file);
  expect(await arrived()).toEqual(["X-Project: 1"]);
  git(tmp, "config", "--file", file, forAddress, "X-Address: 1");
  git(root, "config", "--replace-all", forAddress, "");
  git(root, "config", "--add", forAddress, "X-Project: 1");
  expect(await arrived()).toEqual(["X-Project: 1"]);
});
