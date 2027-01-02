/** `inspa review`: which file an address opens, what each of the two names answers, and the command's words. The browser's half is e2e/reviewer.spec.ts. */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer, request } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import type { ReviewPackage } from "@inspa/core";
import { afterAll, describe, expect, it } from "vitest";
import { run } from "../index.js";
import { builtDataWorker } from "../proxy/data-worker.js";
import { parseReviewArgs, runReview } from "./command.js";
import { designFiles } from "./files.js";
import { startReviewer, withFirst } from "./server.js";

const dir = mkdtempSync(path.join(tmpdir(), "inspa-reviewer-"));
const uiDir = path.join(dir, "ui");
mkdirSync(path.join(uiDir, "assets"), { recursive: true });
writeFileSync(path.join(uiDir, "reviewer.html"), "the reviewer");
writeFileSync(path.join(uiDir, "index.html"), "the editor");
writeFileSync(path.join(uiDir, "assets", "a.js"), "1");
writeFileSync(path.join(dir, "secret.txt"), "secret");
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const design = (kind: ReviewPackage["manifest"]["kind"], files: Record<string, string>): ReviewPackage => ({
  manifest: {
    format: 1,
    id: "abcdefghij234567abcd",
    version: 1,
    title: "Calmer checkout",
    by: "Dana",
    at: "2026-05-04T10:00:00.000Z",
    kind,
    pages: [{ name: "Shop", src: "app/index.html", width: 1280, height: 800 }],
  },
  files: Object.entries(files).map(([p, text]) => ({ path: p, data: Buffer.from(text) })),
});
const ROOT = "/s/abcdefghij234567abcd-1/";

describe("which file an address opens", () => {
  const files = { "app/index.html": "", "app/cart/index.html": "", "app/about.html": "", "app/a b/é.png": "", "app/_next/x.js": "" };
  const opens = (kind: "spa" | "pages" | "next", address: string, asPage = true) => {
    const found = designFiles(design(kind, files))(new URL(address, "http://x"), asPage);
    return found && ("file" in found ? found.file.path : `→ ${found.redirect}`);
  };
  it.each([
    ["next", `${ROOT}app/`, "app/index.html"],
    ["next", `${ROOT}app/cart/`, "app/cart/index.html"],
    ["next", `${ROOT}app/cart?q=1`, `→ ${ROOT}app/cart/?q=1`],
    ["pages", `${ROOT}app/about`, "app/about.html"],
    ["pages", `${ROOT}app/a%20b/%C3%A9.png`, "app/a b/é.png"],
    // From the root, as a built app links.
    ["pages", "/", `→ ${ROOT}app/`],
    ["pages", "/about.html?q=1", `→ ${ROOT}app/about.html?q=1`],
    ["pages", "/cart", `→ ${ROOT}app/cart/`],
    ["next", "/_next/x.js", `→ ${ROOT}app/_next/x.js`],
    // One app answers every route.
    ["spa", "/team/7?tab=a", `→ ${ROOT}app/index.html?tab=a&inspa-route=%2Fteam%2F7`],
    ["spa", `${ROOT}app/team`, `→ ${ROOT}app/index.html?inspa-route=%2Fteam`],
    // Nothing there.
    ["pages", "/team", undefined],
    ["spa", "/gone.js", undefined],
    ["pages", `${ROOT}review.json`, undefined],
    ["pages", "/%", undefined],
    ["pages", `${ROOT}app/..%2f..%2fetc/passwd`, undefined],
  ] as const)("%s: %s", (kind, address, want) => expect(opens(kind, address)).toBe(want));
  it("a part of a page that isn't there is not answered with a page", () => expect(opens("spa", "/api/team", false)).toBeUndefined());
});

it("puts its own script first in a page, and in nothing else", () => {
  expect(withFirst("<html><HEAD lang=x><title>")).toMatch(/^<html><HEAD lang=x><script data-inspa-review>.*<\/script><title>$/);
  expect(withFirst("<header>a part</header>")).toBe("<header>a part</header>");
});

describe("the server", () => {
  const ask = (port: number, host: string, at: string, method = "GET", more: Record<string, string> = {}) =>
    new Promise<{ status: number; headers: Record<string, unknown>; body: string }>((ok, fail) => {
      // Not fetch: it sets Host itself, and tidies the path.
      const req = request({ host: "127.0.0.1", port, path: at, method, headers: { host, ...more } }, (res) => {
        let body = "";
        res.on("data", (d) => (body += d));
        res.on("end", () => ok({ status: res.statusCode!, headers: res.headers, body }));
      });
      req.on("error", fail).end();
    });

  it("answers under two names, each for its own half", async () => {
    const r = await startReviewer({ design: design("pages", { "app/index.html": "<head></head>Shop", "app/x.txt": "x" }), uiDir, port: 0 });
    try {
      const mine = `127.0.0.1:${r.port}`;
      const theirs = new URL(r.designOrigin).host;
      expect(theirs).toMatch(/^[a-z2-7]{20}\.localhost:\d+$/);

      const page = await ask(r.port, mine, "/");
      expect(page.body).toBe("the reviewer");
      expect(page.headers["content-security-policy"]).toContain(`frame-src ${r.designOrigin};`);
      expect(page.headers["content-security-policy"]).toContain("frame-ancestors 'none'");
      expect((await ask(r.port, mine, "/assets/a.js")).headers["content-type"]).toMatch(/javascript/);
      expect(JSON.parse((await ask(r.port, mine, "/design.json")).body)).toEqual({
        title: "Calmer checkout",
        by: "Dana",
        version: 1,
        updates: false,
        comments: false,
        pages: [{ name: "Shop", width: 1280, height: 800, src: "app/index.html", url: `${r.designOrigin}${ROOT}app/index.html` }],
      });

      const shop = await ask(r.port, theirs, `${ROOT}app/index.html`);
      expect(shop.body).toMatch(/Shop$/);
      const csp = String(shop.headers["content-security-policy"]);
      expect(csp).toContain("connect-src 'self' data: blob:;");
      expect(csp).not.toMatch(/http:(?!\/\/(127\.0\.0\.1|localhost):\d+)/);
      expect((await ask(r.port, theirs, `${ROOT}app/x.txt`)).headers["content-type"]).toMatch(/^text\/plain/);
      // A page that isn't there is held in as well.
      expect((await ask(r.port, theirs, "/gone")).headers["content-security-policy"]).toBe(csp);

      for (const [host, at, method, status] of [
        [mine, `${ROOT}app/index.html`, "GET", 404],
        [mine, "/index.html", "GET", 404],
        [mine, "/api/launcher/health", "GET", 404],
        [mine, "/assets", "GET", 404],
        [mine, "/../secret.txt", "GET", 404],
        [mine, "/..%2fsecret.txt", "GET", 404],
        [mine, "//evil.example/design.json", "GET", 404],
        [mine, "/", "POST", 405],
        // Only a design that came from somewhere has a newest version.
        [mine, "/newest", "GET", 404],
        [mine, "/newest", "POST", 405],
        // And only one with a pull request has comments.
        [mine, "/comments", "GET", 404],
        [mine, "/comments/send", "POST", 405],
        [theirs, "/design.json", "GET", 404],
        [theirs, "/assets/a.js", "GET", 404],
        [`evil.example:${r.port}`, "/", "GET", 403],
        [`other.localhost:${r.port}`, "/", "GET", 403],
        ["127.0.0.1:1", "/", "GET", 403],
      ] as const)
        expect([host, at, (await ask(r.port, host, at, method)).status]).toEqual([host, at, status]);
    } finally {
      await r.close();
    }
  });

  it("has comments for its own page alone", async () => {
    const heard: unknown[] = [];
    const comments = {
      read: async () => ({ drafts: [] }),
      acts: {
        draft: (body: unknown) => void heard.push(body),
        send: () => Promise.reject(Object.assign(new Error("A sentence."), { status: 409 })),
        remove: () => {
          throw new Error("/home/ana/.config is full");
        },
      },
      signIn: async (method: string) => ({ status: 503, body: { method } }),
    };
    const r = await startReviewer({ design: design("pages", { "app/index.html": "" }), uiDir, port: 0, comments });
    try {
      const mine = `127.0.0.1:${r.port}`;
      const theirs = new URL(r.designOrigin).host;
      const post = (at: string, body: string, more: Record<string, string> = {}, host = mine) =>
        new Promise<[number, string]>((ok, fail) => {
          const headers = { host, origin: `http://${mine}`, "content-type": "application/json", ...more };
          const req = request({ host: "127.0.0.1", port: r.port, path: at, method: "POST", headers }, (res) => {
            let text = "";
            res.on("data", (d) => (text += d));
            res.on("end", () => ok([res.statusCode!, text]));
          });
          req.on("error", fail).end(body);
        });
      expect((await ask(r.port, mine, "/comments")).body).toBe('{"drafts":[]}');
      expect(await post("/comments/draft", '{"a":1}')).toEqual([200, "{}"]);
      expect(await post("/comments/send", "{}")).toEqual([409, '{"error":"A sentence."}']);
      // What went wrong inside is not for the page.
      expect(await post("/comments/remove", "{}")).toEqual([500, `{"error":"That didn't work. Try again."}`]);
      expect(await post("/sign-in", "{}")).toEqual([503, '{"method":"POST"}']);
      // The design's pages, another site, a form, too much, and what isn't there.
      expect((await post("/comments/draft", "{}", {}, theirs))[0]).toBe(405);
      expect((await ask(r.port, theirs, "/comments")).status).toBe(404);
      for (const origin of [r.designOrigin, "https://evil.example", "null"]) expect((await post("/comments/draft", "{}", { origin }))[0]).toBe(403);
      expect((await post("/comments/draft", "{}", { "content-type": "text/plain" }))[0]).toBe(415);
      expect((await post("/comments/draft", `"${"x".repeat(70_000)}"`))[0]).toBe(413);
      for (const at of ["/comments/constructor", "/comments/", "/comments/other"]) expect((await post(at, "{}"))[0]).toBe(404);
      expect(heard).toEqual([{ a: 1 }]);
    } finally {
      await r.close();
    }
  });

  it.each([{ "service-worker": "script" }, { "sec-fetch-dest": "serviceworker" }])("gives no service worker of the design's: %o", async (asked) => {
    const file = "app/inspa-data-sw.js";
    const r = await startReviewer({ design: design("pages", { "app/index.html": "", "app/sw.js": "theirs", [file]: "theirs" }), uiDir, port: 0 });
    try {
      const theirs = new URL(r.designOrigin).host;
      const page = await ask(r.port, theirs, `${ROOT}app/index.html`);
      for (const at of [`${ROOT}app/sw.js`, "/sw.js", "/inspa-data-sw.js", `${ROOT}app/index.html`]) {
        const refused = await ask(r.port, theirs, at, "GET", asked);
        expect([at, refused.status]).toEqual([at, 403]);
        expect(refused.body).not.toContain("theirs");
        expect(refused.headers["content-security-policy"]).toBe(page.headers["content-security-policy"]);
      }
      // The one for sample data is Inspa's, whatever the file has there, and is held in as well.
      const data = await ask(r.port, theirs, `${ROOT}${file}?static=inspa-data/fixtures.json`, "GET", asked);
      expect(data.status).toBe(200);
      expect(data.body).toBe(readFileSync(builtDataWorker()!, "utf8"));
      expect(data.headers["content-security-policy"]).toBe(page.headers["content-security-policy"]);

      // Any other use of a script is as before, and the browser keeps the two apart.
      for (const dest of ["script", "worker", "sharedworker"]) {
        const script = await ask(r.port, theirs, `${ROOT}app/sw.js`, "GET", { "sec-fetch-dest": dest });
        expect([dest, script.status, script.body, script.headers.vary]).toEqual([dest, 200, "theirs", "Service-Worker, Sec-Fetch-Dest"]);
      }
    } finally {
      await r.close();
    }
  });

  it("shows a newer version on a press, to its own page alone, and keeps the old one when that fails", async () => {
    const files = { "app/index.html": "<head></head>Shop" };
    const second = design("pages", files);
    second.manifest.version = 2;
    let there: ReviewPackage | Error | undefined;
    const r = await startReviewer({
      design: design("pages", files),
      uiDir,
      port: 0,
      framedBy: 4400,
      source: {
        newer: async () => !!there,
        get: async () => {
          const got = there;
          if (!got || got instanceof Error) throw got;
          there = undefined;
          return got;
        },
      },
    });
    try {
      const mine = `127.0.0.1:${r.port}`;
      const first = new URL(r.designOrigin).host;
      const json = { "content-type": "application/json" };
      const own = { ...json, origin: `http://${mine}` };
      const newer = async (shown: string) => JSON.parse((await ask(r.port, mine, `/newest?shown=${shown}`)).body).newer;
      const shown = async () => JSON.parse((await ask(r.port, mine, "/design.json")).body);
      expect(await shown()).toMatchObject({ version: 1, updates: true });
      expect(await newer(first)).toBe(false);

      there = new Error("Can't reach GitHub.");
      expect(await newer(first)).toBe(true);
      const failed = await ask(r.port, mine, "/newest", "POST", own);
      expect([failed.status, JSON.parse(failed.body)]).toEqual([502, { error: "Can't reach GitHub." }]);
      expect((await shown()).version).toBe(1);

      there = second;
      // Another site, the design itself, and a request no page is behind.
      for (const from of [{ ...json, origin: "https://evil.example" }, { ...json, origin: r.designOrigin }, json])
        expect((await ask(r.port, mine, "/newest", "POST", from)).status).toBe(403);
      expect((await ask(r.port, first, "/newest", "POST", own)).status).toBe(405);
      expect((await shown()).version).toBe(1);

      const both = await Promise.all([1, 2].map(() => ask(r.port, mine, "/newest", "POST", own)));
      expect(both.map((a) => a.status)).toEqual([200, 200]);
      expect((await shown()).version).toBe(2);
      // It is on a new name, and a window that still has the old one is told.
      expect(new URL(r.designOrigin).host).not.toBe(first);
      expect((await ask(r.port, first, `${ROOT}app/index.html`)).status).toBe(403);
      expect(await newer(first)).toBe(true);
      expect(await newer(new URL(r.designOrigin).host)).toBe(false);

      // Inspa's window may have both in a frame, and nobody else.
      const csp = async (host: string, at: string) =>
        /frame-ancestors [^;]*/.exec(String((await ask(r.port, host, at)).headers["content-security-policy"]))![0];
      const window = "http://127.0.0.1:4400 http://localhost:4400";
      expect(await csp(mine, "/")).toBe(`frame-ancestors ${window}`);
      expect(await csp(new URL(r.designOrigin).host, "/")).toBe(`frame-ancestors 'self' http://127.0.0.1:${r.port} http://localhost:${r.port} ${window}`);
    } finally {
      await r.close();
    }
  });

  it("takes the next port when one is busy, and a new name each time", async () => {
    const busy = createServer();
    await new Promise<void>((ok) => busy.listen(0, "127.0.0.1", ok));
    const { port } = busy.address() as AddressInfo;
    const d = design("pages", { "app/index.html": "" });
    const [a, b] = [await startReviewer({ design: d, uiDir, port }), await startReviewer({ design: d, uiDir, port: 0 })];
    expect(a.port).toBeGreaterThan(port);
    expect(new URL(a.designOrigin).hostname).not.toBe(new URL(b.designOrigin).hostname);
    await Promise.all([a.close(), b.close(), new Promise((ok) => busy.close(ok))]);
  });
});

describe("the command", () => {
  const said = async (argv: string[], deps = {}) => {
    let [out, err] = ["", ""];
    const io = { out: (t: string) => void (out += t), err: (t: string) => void (err += t) };
    return { code: await runReview(argv, io, dir, { uiDir, ...deps }), out, err };
  };
  it("reads its arguments", () => {
    expect(parseReviewArgs(["a.zip"])).toEqual({ file: "a.zip", port: 4400, open: true, help: false });
    expect(parseReviewArgs(["--no-open", "--port=0", "a.zip"])).toEqual({ file: "a.zip", port: 0, open: false, help: false });
    for (const bad of [["--port"], ["--port", "x"], ["--port", "70000"], ["--agent"], ["a", "b"]]) expect(() => parseReviewArgs(bad)).toThrow();
  });
  it("says what it needs, and what is wrong with a file", async () => {
    expect(await said([])).toMatchObject({ code: 1, err: expect.stringContaining("needs the file of a design") });
    expect(await said(["gone.zip"])).toMatchObject({ code: 1, err: "inspa: Inspa couldn't open this file. Check that it's still there.\n" });
    expect(await said(["secret.txt"])).toMatchObject({ code: 1, err: expect.stringContaining("isn't a design from Inspa") });
    expect(await said(["secret.txt"], { uiDir: dir })).toMatchObject({ code: 1, err: expect.stringContaining("npm run build") });
  });
  it("is one of inspa's", async () => {
    let out = "";
    expect(await run(["review", "--help"], { out: (t) => void (out += t), err: () => {} })).toBe(0);
    expect(out).toContain("Usage: inspa review <file>");
  });
});
