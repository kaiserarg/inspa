import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createLinkCommand, designLinkCommand, readLinkCommand, shareStateCommand, type ShareState } from "@inspa/protocol";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { type FakeCloud, LINK, startFakeCloud } from "../../../../e2e/fake-cloud.js";
import { designLink } from "../design-link.js";
import { choosePlace, sharePlace } from "../share-place.js";
import { shareRoutes } from "./share.js";
import type { RouteContext } from "./types.js";

let dir: string;
let root: string;
let cloud: FakeCloud;
let daemon: Server;
let base: string;
let now: () => number;

beforeEach(async () => {
  now = Date.now;
  dir = mkdtempSync(join(tmpdir(), "inspa-share-"));
  // A design's own copy of the project: links belong to the project.
  root = join(dir, "shop", ".inspa", "worktrees", "blue");
  mkdirSync(root, { recursive: true });
  writeFileSync(join(root, "index.html"), "<!doctype html><html><head><title>Shop</title></head><body><h1>Shop</h1></body></html>");
  writeFileSync(join(root, "about.html"), "<!doctype html><html><head></head><body>About</body></html>");
  cloud = await startFakeCloud();
  const route = shareRoutes({ env: { INSPA_CONFIG_DIR: join(dir, "config"), INSPA_CLOUD_URL: cloud.url } })({ projectRoot: root } as RouteContext);
  daemon = createServer((req, res) => void (route(req, res, req.url!.split("?")[0]!) || res.writeHead(404).end()));
  await new Promise<void>((r) => daemon.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${(daemon.address() as AddressInfo).port}`;
});
afterEach(async () => {
  Date.now = now;
  await call("POST", "/sign-in", { action: "cancel" });
  daemon.close();
  cloud.close();
  rmSync(dir, { recursive: true, force: true });
});

async function call(method: string, path = "", body?: unknown): Promise<{ status: number; json: Record<string, unknown> }> {
  const res = await fetch(`${base}/api/share${path}`, {
    method,
    ...(body === undefined ? {} : { headers: { "content-type": "application/json" }, body: JSON.stringify(body) }),
  });
  return { status: res.status, json: (await res.json()) as Record<string, unknown> };
}
const state = async () => shareStateCommand.response.parse((await call("GET")).json) as ShareState;

async function signIn(): Promise<void> {
  await call("POST", "/sign-in", { action: "start" });
  cloud.allowed = true;
  // The daemon asks Cloud at most once per interval: the clock moves instead of the test waiting.
  Date.now = () => now() + 5000;
  expect((await state()).account).toEqual({ name: "Bo", email: "bo@inspa.invalid" });
}

const page = (route: string, name = "Home") => ({ name, route, width: 1280, height: 800 });

describe("share links", () => {
  it("keeps two folders of one name to their own links, and shows both the ones made by name alone", async () => {
    await signIn();
    await call("POST", "/links", { pages: [page("/")] });
    const other = join(dir, "elsewhere", "shop");
    mkdirSync(other, { recursive: true });
    const route = shareRoutes({ env: { INSPA_CONFIG_DIR: join(dir, "config"), INSPA_CLOUD_URL: cloud.url } })({ projectRoot: other } as RouteContext);
    const second = createServer((req, res) => void (route(req, res, req.url!.split("?")[0]!) || res.writeHead(404).end()));
    await new Promise<void>((r) => second.listen(0, "127.0.0.1", r));
    const theirs = async () =>
      shareStateCommand.response.parse(await (await fetch(`http://127.0.0.1:${(second.address() as AddressInfo).port}/api/share`)).json());
    try {
      expect((await state()).links).toMatchObject([{ id: LINK }]);
      expect((await state()).links[0]!.byNameOnly).toBeUndefined();
      expect(await theirs()).toMatchObject({ project: "shop", links: [] });
      // As one made before: kept under the folder's name.
      cloud.versions[0]!.project = "shop";
      for (const links of [(await state()).links, (await theirs()).links]) expect(links).toMatchObject([{ id: LINK, byNameOnly: true }]);
      expect((await call("GET", `/links/${LINK}`)).json.byNameOnly).toBe(true);
    } finally {
      second.close();
    }
  }, 120_000);

  it("signs in on Cloud's own page, and the token never leaves the daemon", async () => {
    expect(await state()).toEqual({ project: "shop", buildsWithData: false, account: null, waiting: null, problem: null, links: [] });
    const started = await call("POST", "/sign-in", { action: "start" });
    expect(started.json.waiting).toEqual({ url: `${cloud.url}/allow` });
    await signIn();
    expect(JSON.stringify((await call("GET")).json)).not.toContain(cloud.token);
    expect(readFileSync(join(dir, "config", "credentials.json"), "utf8")).toContain(cloud.token);
    await call("POST", "/sign-in", { action: "sign-out" });
    expect((await state()).account).toBeNull();
  });

  it("makes nothing while signed out", async () => {
    const r = await call("POST", "/links", { pages: [page("/")] });
    expect([r.status, r.json]).toEqual([401, { error: "Sign in to Inspa Cloud first." }]);
  });

  it("sends the built files once: an update sends what changed", async () => {
    await signIn();
    const made = await call("POST", "/links", { pages: [page("/"), page("/about?state=x", "About"), page("/gone", "Gone")], title: "Shop", comments: true });
    expect(made.status).toBe(200);
    const { link, leftOut } = createLinkCommand.response.parse(made.json);
    expect(link.url).toBe(`${cloud.url}/p/${LINK}`);
    expect(leftOut).toEqual(["Gone"]);
    const [version] = cloud.versions;
    expect(version).toMatchObject({
      // The folder's name, and a tag that is its own.
      project: expect.stringMatching(/^shop #[0-9a-f]{10}$/),
      kind: "pages",
      pages: [
        { name: "Home", src: "app/index.html" },
        { name: "About", src: "app/about.html?state=x" },
      ],
    });
    for (const f of version!.files as Array<{ sha: string; size: number }>) {
      const data = cloud.blobs.get(f.sha)!;
      expect([createHash("sha256").update(data).digest("hex"), data.length]).toEqual([f.sha, f.size]);
    }
    expect(cloud.blobs.size).toBe(2);
    writeFileSync(join(root, "about.html"), "<!doctype html><html><head></head><body>About us</body></html>");
    await call("POST", "/links", { pages: [page("/")], link: LINK, note: "Warmer" });
    expect(cloud.blobs.size).toBe(3);
    expect(cloud.published[1]).toEqual({ share: LINK, note: "Warmer" });
    expect((await state()).links).toHaveLength(1);
  });

  it("remembers which pages each version was made of, and takes Cloud's word for one made elsewhere", async () => {
    await signIn();
    const pagesNow = async () => readLinkCommand.response.parse((await call("GET", `/links/${LINK}`)).json).pages;
    expect(await pagesNow()).toBeUndefined();
    const made = createLinkCommand.response.parse((await call("POST", "/links", { pages: [page("/about?state=x", "About"), page("/gone", "Gone")] })).json);
    // The choice is kept, also the page the link couldn't hold.
    const chosen = [
      { name: "About", route: "/about?state=x" },
      { name: "Gone", route: "/gone" },
    ];
    expect([made.link.pages, await pagesNow()]).toEqual([chosen, chosen]);
    // A version this computer didn't make.
    cloud.published.push({});
    expect(await pagesNow()).toBeUndefined();
    cloud.pages = [{ name: "Home", route: "/", width: 1280 }];
    expect(await pagesNow()).toEqual([{ name: "Home", route: "/" }]);
    cloud.pages = "nonsense";
    expect(await pagesNow()).toBeUndefined();
    cloud.published.pop();
    expect(await pagesNow()).toEqual(chosen);
    await call("DELETE", `/links/${LINK}`);
    expect(await pagesNow()).toBeUndefined();
  });

  it("says why a design can't be shared, and sends nothing", async () => {
    await signIn();
    const key = ["sk", "live", "x".repeat(4), "9f8e7d6c5b4a39281706f5e4"].join("_");
    writeFileSync(join(root, "pay.js"), `const k = "${key}";\n`);
    const r = await call("POST", "/links", { pages: [page("/")] });
    expect(r.status).toBe(409);
    expect(r.json.error).toMatch(/what looks like a key[\s\S]*app\/pay\.js:1/);
    expect(r.json.error).not.toContain(key);
    expect([cloud.versions, cloud.blobs.size]).toEqual([[], 0]);
  });

  it("reads and answers comments, and passes on Cloud's own words", async () => {
    await signIn();
    expect(readLinkCommand.response.parse((await call("GET", `/links/${LINK}`)).json).thread[0]).toMatchObject({ author: "Ana", place: { what: "Shop" } });
    await call("POST", `/links/${LINK}/comments`, { parent: "c1", body: "Done" });
    expect(cloud.comments).toEqual([{ parent: "c1", body: "Done" }]);
    expect(await call("GET", "/links/zzzzzzzzzz")).toEqual({ status: 404, json: { error: "This link is gone." } });
    expect((await call("PATCH", `/links/${LINK}`, { password: "abcde" })).status).toBe(400);
    await call("PATCH", `/links/${LINK}`, { version: 1, expiresAt: null });
    expect(cloud.changed).toEqual([{ version: 1, expiresAt: null }]);
  });

  it("asks for a new sign-in when this one has ended", async () => {
    await signIn();
    cloud.token = "another";
    expect(await state()).toMatchObject({ account: null, problem: "You've been signed out of Inspa Cloud. Sign in again." });
  });

  it("sends what people should look at, and an update that says nothing keeps it", async () => {
    await signIn();
    cloud.about = "";
    const made = await call("POST", "/links", { pages: [page("/")], about: "The checkout" });
    expect(made.json.link).toMatchObject({ about: "The checkout" });
    expect(cloud.published[0]).toMatchObject({ about: "The checkout" });
    await call("POST", "/links", { pages: [page("/")], link: LINK, note: "Warmer" });
    expect(cloud.published[1]).not.toHaveProperty("about");
    expect((await state()).links[0]!.about).toBe("The checkout");
    expect((await call("PATCH", `/links/${LINK}`, { about: "" })).json.about).toBe("");
    expect(cloud.changed).toEqual([{ about: "" }]);
    expect((await call("PATCH", `/links/${LINK}`, { about: "x".repeat(301) })).status).toBe(400);
  });

  it("hears nothing of it from a server that keeps none", async () => {
    await signIn();
    const made = await call("POST", "/links", { pages: [page("/")] });
    expect(made.json.link).not.toHaveProperty("about");
    expect(cloud.published[0]).not.toHaveProperty("about");
  });
});

describe("where a project's designs are kept", () => {
  it("is asked once for the project, and with GitHub nothing is asked of Inspa Cloud or sent to it", async () => {
    await signIn();
    await call("POST", "/links", { pages: [page("/")] });
    expect(await state()).not.toHaveProperty("place");
    expect(shareStateCommand.response.parse((await call("POST", "/place", { place: "github" })).json)).toMatchObject({
      place: "github",
      account: null,
      links: [],
    });
    cloud.asked.length = 0;
    expect(await state()).toMatchObject({ place: "github", account: null, links: [] });
    expect((await call("GET", "/design-link")).json.link).toBeNull();
    const refused = await call("POST", "/links", { pages: [page("/")] });
    expect([refused.status, refused.json.error]).toEqual([409, expect.stringContaining("nothing was sent")]);
    expect(cloud.asked).toEqual([]);
    // Another design of the project has the same answer, and another project has none.
    const env = { INSPA_CONFIG_DIR: join(dir, "config") };
    expect(await sharePlace(env, join(dir, "shop", ".inspa", "worktrees", "green"))).toBe("github");
    mkdirSync(join(dir, "other"));
    expect(await sharePlace(env, join(dir, "other"))).toBeUndefined();

    await call("POST", "/place", { place: "cloud" });
    expect(await state()).toMatchObject({ place: "cloud", account: { name: "Bo" }, links: [{ id: LINK }] });
    expect((await call("POST", "/place", { place: "elsewhere" })).status).toBe(400);
  }, 60_000);

  it("stays when the project gets its address on GitHub", async () => {
    const env = { INSPA_CONFIG_DIR: join(dir, "config") };
    const project = join(dir, "shop");
    await choosePlace(env, project, "github");
    execFileSync("git", ["init", "-q"], { cwd: project });
    execFileSync("git", ["remote", "add", "origin", "https://github.com/acme/shop.git"], { cwd: project });
    expect(await sharePlace(env, project)).toBe("github");
  });
});

describe("a project that allows GitHub only", () => {
  const project = () => join(dir, "shop");
  const allow = (share: unknown, at = project()) => writeFileSync(join(at, "inspa.config.json"), JSON.stringify({ share }));
  /** Everything that puts something on Inspa Cloud, or changes what is there. */
  const SENDS: Array<[method: string, path: string, body: unknown]> = [
    ["POST", "/links", { pages: [page("/")] }],
    ["POST", "/links", { pages: [page("/")], link: LINK, note: "Newer" }],
    ["PATCH", `/links/${LINK}`, { title: "Renamed" }],
    ["PATCH", `/links/${LINK}`, { off: false }],
    ["PATCH", `/links/${LINK}`, { off: true, about: "Look here" }],
    ["PATCH", `/links/${LINK}`, { version: 1 }],
    ["POST", `/links/${LINK}/comments`, { parent: "c1", body: "Thanks" }],
    ["PATCH", `/links/${LINK}/comments/c1`, { resolved: true }],
  ];
  const sent = () => cloud.asked.filter((a) => !a.startsWith("GET "));

  it("sends nothing to Inspa Cloud, whatever is asked; earlier links can be read, turned off and deleted", async () => {
    await signIn();
    await call("POST", "/links", { pages: [page("/")] });
    await call("POST", "/place", { place: "cloud" });
    // In the project's own file: this design was made before, so its copy doesn't say it.
    allow("github");
    cloud.asked.length = 0;
    for (const [method, path, body] of SENDS) {
      const r = await call(method, path, body);
      expect([method, path, r.status, r.json.error]).toEqual([method, path, 409, expect.stringContaining("allows GitHub only. Nothing was sent")]);
    }
    expect((await call("POST", "/place", { place: "cloud" })).status).toBe(409);
    expect((await call("GET", "/design-link")).json.link).toBeNull();
    expect(cloud.asked).toEqual([]);

    expect(await state()).toMatchObject({
      place: "github",
      githubOnly: "inspa.config.json allows GitHub only.",
      account: { name: "Bo" },
      links: [{ id: LINK }],
    });
    expect((await call("GET", `/links/${LINK}`)).status).toBe(200);
    expect(sent()).toEqual([]);
    expect((await call("PATCH", `/links/${LINK}`, { off: true })).status).toBe(200);
    expect((await call("DELETE", `/links/${LINK}`, {})).json).toEqual({ ok: true });
    expect(sent()).toEqual([`PATCH /api/shares/${LINK}`, `DELETE /api/shares/${LINK}`]);
    expect(cloud.changed).toEqual([{ off: true }]);
  }, 60_000);

  it.each([
    ["while the app is built", "GET /api/me", []],
    ["before the files go", "POST /api/versions", ["POST /api/versions"]],
  ])(
    "holds from the moment the file says so: %s",
    async (_, when, went) => {
      await signIn();
      cloud.asked.length = 0;
      const push = cloud.asked.push.bind(cloud.asked);
      cloud.asked.push = (at: string) => {
        if (at === when) allow("github");
        return push(at);
      };
      expect((await call("POST", "/links", { pages: [page("/")] })).status).toBe(409);
      expect(sent()).toEqual(went);
      expect([cloud.blobs.size, cloud.published]).toEqual([0, []]);
    },
    60_000,
  );

  it.each([
    ["a value it doesn't know", '{ "share": "cloud" }', 'is "cloud", which Inspa doesn\'t know'],
    ["no value", '{ "share": null }', "is null, which Inspa doesn't know"],
    ["a file that is broken", '{ "share": "github", }', "can't read this project's inspa.config.json"],
    ["a file that isn't an object", "[]", "can't read this project's inspa.config.json"],
  ])("takes %s as GitHub only, and says so", async (_, text, why) => {
    await signIn();
    writeFileSync(join(project(), "inspa.config.json"), text);
    cloud.asked.length = 0;
    expect(await state()).toMatchObject({ place: "github", githubOnly: expect.stringContaining(why) });
    const r = await call("POST", "/links", { pages: [page("/")] });
    expect([r.status, r.json.error]).toEqual([409, expect.stringContaining(why)]);
    expect(sent()).toEqual([]);
  });

  it("counts the design's own file and the one at the top of the repository, and no file outside it", async () => {
    allow("github", root);
    expect((await state()).githubOnly).toBeDefined();
    rmSync(join(root, "inspa.config.json"));
    allow("github", dir);
    expect(await state()).not.toHaveProperty("githubOnly");
    mkdirSync(join(dir, ".git"));
    expect((await state()).githubOnly).toBeDefined();
    writeFileSync(join(dir, "inspa.config.json"), '{ "tokens": [] }');
    expect(await state()).not.toHaveProperty("githubOnly");
  });
});

describe("the design's link, for its pull request", () => {
  const git = (...args: string[]) =>
    execFileSync("git", args, {
      cwd: root,
      env: { ...process.env, GIT_AUTHOR_NAME: "a", GIT_AUTHOR_EMAIL: "a@b", GIT_COMMITTER_NAME: "a", GIT_COMMITTER_EMAIL: "a@b" },
    });
  const ask = async () => designLinkCommand.response.parse((await call("GET", "/design-link")).json);
  beforeEach(() => {
    git("init", "-q");
    git("add", "-A");
    git("commit", "-qm", "start");
  });

  it("offers nothing without a sign-in or a link", async () => {
    expect(await ask()).toEqual({ link: null, add: false });
    await signIn();
    expect(await ask()).toEqual({ link: null, add: false });
  });

  it("offers the link made from this design, says when the design is newer, and forgets it when it is off", async () => {
    await signIn();
    await call("POST", "/links", { pages: [page("/")], note: "First" });
    expect((await ask()).link).toMatchObject({ id: LINK, url: `${cloud.url}/p/${LINK}`, version: 1, note: "First", password: false, stale: false });
    // Inspa's own files go into no link.
    mkdirSync(join(root, "inspa"), { recursive: true });
    writeFileSync(join(root, "inspa", "canvas.json"), "{}");
    expect((await ask()).link!.stale).toBe(false);
    writeFileSync(join(root, "new.html"), "<!doctype html><title>New</title>");
    expect((await ask()).link!.stale).toBe(true);
    await call("POST", "/links", { pages: [page("/")], link: LINK });
    expect((await ask()).link).toMatchObject({ version: 2, note: null, stale: false });
    await call("PATCH", `/links/${LINK}`, { off: true });
    expect((await ask()).link).toBeNull();
    await call("PATCH", `/links/${LINK}`, { off: false });
    await call("POST", "/sign-in", { action: "sign-out" });
    expect((await ask()).link).toBeNull();
  }, 60_000);

  it("keeps another design's link to itself, and remembers the choice for the project", async () => {
    await signIn();
    await call("POST", "/links", { pages: [page("/")] });
    expect((await call("POST", "/design-link", { add: true })).json).toEqual({ ok: true });
    const other = join(dir, "shop", ".inspa", "worktrees", "green");
    mkdirSync(other, { recursive: true });
    const deps = { env: { INSPA_CONFIG_DIR: join(dir, "config"), INSPA_CLOUD_URL: cloud.url } };
    expect(await designLink(deps, other)).toBeNull();
    expect(await designLink(deps, root)).toMatchObject({ id: LINK });
    expect((await ask()).add).toBe(true);
    await call("POST", "/design-link", { add: false });
    expect((await ask()).add).toBe(false);
  }, 60_000);

  it("offers nothing when Cloud doesn't answer", async () => {
    await signIn();
    await call("POST", "/links", { pages: [page("/")] });
    cloud.close();
    expect((await ask()).link).toBeNull();
  }, 60_000);
});
