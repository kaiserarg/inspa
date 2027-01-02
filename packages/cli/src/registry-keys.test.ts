/** Libraries that want a key: where it is kept, where it goes, and everywhere it must not turn up. Keys are made as the tests run. */
import { randomBytes } from "node:crypto";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { readLibrarySettings, readRegistryEntry } from "@inspa/core";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createLibraryApi } from "./library-api.js";
import { readCapped, requestPinned } from "./link-fetch.js";
import type { RegistryAnswer, RegistryGet } from "./registry.js";
import { covers, createRegistryKeys, KEY_REMOVED, keyAddress, readKey, withKeys } from "./registry-keys.js";
import { createSessionState } from "./session-state.js";

const SITE = "https://locked.example";
/** With signs that are written in another way in an address. */
const makeKey = () => `${randomBytes(9).toString("hex")}/+${randomBytes(4).toString("hex")}`;
const json = (body: unknown, status = 200): RegistryAnswer => ({ status, type: "application/json", body: JSON.stringify(body) });

describe("where a key goes", () => {
  it.each([
    ["https://a.example/r/{name}.json", "https://a.example/r/"],
    ["https://a.example/r/{style}/{name}.json?x=1", "https://a.example/r/"],
    ["https://a.example/api?item={name}", "https://a.example/"],
    ["https://a.example{style}/{name}.json", null],
    ["https://{name}.example/r.json", null],
    ["http://a.example/{name}.json", null],
  ])("%s", (template, address) => expect(keyAddress(template)).toBe(address));

  it.each([
    ["https://a.example/r/x.json", true],
    ["https://a.example/r/deep/x.json", true],
    ["http://a.example/r/x.json", false],
    ["https://a.example:8443/r/x.json", false],
    ["https://b.a.example/r/x.json", false],
    ["https://a.example.evil.example/r/x.json", false],
    ["https://a.example/rest/x.json", false],
    ["https://a.example/r/../other/x.json", false],
    ["https://a.example/r/%2e%2e/other/x.json", false],
    ["https://a.example/r/..%2fother/x.json", false],
  ])("%s: %s", (link, goes) => expect(covers("https://a.example/r/", link)).toBe(goes));

  it("reads what was typed", () => {
    const key = makeKey();
    const read = (raw: object, hint?: Parameters<typeof readKey>[2]) => readKey(`${SITE}/r/`, { key, in: "header", name: "Authorization", ...raw }, hint);
    expect(read({})).toMatchObject({ before: "Bearer ", key });
    expect(read({ key: `bearer ${key}` })).toMatchObject({ before: "Bearer ", key });
    expect(read({ key: `Basic ${key}` })).toMatchObject({ before: "", key: `Basic ${key}` });
    expect(read({ name: "X-API-Key" })).toMatchObject({ before: "", key });
    expect(read({ name: "X-Auth" }, { in: "header", name: "X-Auth", before: "Token " })).toMatchObject({ before: "Token ", key });
    for (const bad of [{ key: `${key}\r\nHost: x` }, { key: "short" }, { key: "${ACME_KEY}" }, { name: "Host" }, { name: "a b" }, { name: "" }])
      expect(() => read(bad)).toThrow();
  });

  it("is really in the request", async () => {
    const key = makeKey();
    const web = createServer((req, res) => void res.end(String(req.headers["x-key"])));
    await new Promise<void>((r) => web.listen(0, "127.0.0.1", r));
    const url = new URL(`http://127.0.0.1:${(web.address() as AddressInfo).port}/`);
    const res = await requestPinned(url, [{ address: "127.0.0.1", family: 4 }], AbortSignal.timeout(5000), { accept: "*/*", "X-Key": key });
    expect(await readCapped(res, 1000)).toBe(key);
    await new Promise<void>((r) => web.close(() => r()));
  });

  it("is taken out of answers and of where they lead", async () => {
    const key = makeKey();
    const k = { address: `${SITE}/r/`, in: "param" as const, name: "token", before: "", key };
    const ask = async (answer: (asked: URL) => RegistryAnswer) =>
      (await withKeys(
        async (u) => answer(u),
        () => k,
      )(new URL(`${SITE}/r/a.json`), 1e6, AbortSignal.timeout(5000)))!;
    const body = `{"a":"${key.replace("/", "\\/")}","b":"https://x/?token=${encodeURIComponent(key)}","c":1}`;
    expect(JSON.parse((await ask(() => ({ ...json({}), body }))).body)).toEqual({ a: KEY_REMOVED, b: `https://x/?token=${KEY_REMOVED}`, c: 1 });
    const to = async (location: string) => (await ask(() => ({ ...json({}, 302), location }))).location;
    expect(await to(`https://www.locked.example/r/a.json?token=${encodeURIComponent(key)}`)).toBe("https://www.locked.example/r/a.json");
    expect(await to(`https://evil.example/${encodeURIComponent(key)}`)).toBeUndefined();
    expect(await to("/other?sig=a%20b")).toBe(`${SITE}/other?sig=a%20b`);
  });
});

describe("components.json", () => {
  it.each([
    [
      { url: "https://a.example/{name}.json", headers: { Authorization: "Bearer ${T}" } },
      { in: "header", name: "Authorization", before: "Bearer ", variable: "T" },
    ],
    [
      { url: "https://a.example/{name}.json", params: { token: "${T}" } },
      { in: "param", name: "token", before: "", variable: "T" },
    ],
    ["https://a.example/{name}.json?token=${T}", { in: "param", name: "token", before: "", variable: "T" }],
  ])("%j", (entry, key) => expect(readRegistryEntry(entry)).toEqual({ url: "https://a.example/{name}.json", key, signIn: false }));
  it("keeps what isn't a key in the address, and can't send two keys", () => {
    expect(readRegistryEntry({ url: "https://a.example/{name}.json", params: { version: "latest", t: "${T}" } })).toMatchObject({
      url: "https://a.example/{name}.json?version=latest",
      key: { name: "t" },
      signIn: false,
    });
    expect(readRegistryEntry({ url: "https://a.example/{name}.json", headers: { A: "${A}", B: "${B}" } }).signIn).toBe(true);
    expect(readRegistryEntry("https://${HOST}/{name}.json").signIn).toBe(true);
  });
});

describe("through the routes", () => {
  let dir: string;
  let settings: string;
  let server: Server;
  let base: string;
  let key: string;
  let opens: (url: URL, headers?: Readonly<Record<string, string>>) => boolean;
  let pages: Record<string, unknown>;
  let asked: { url: string; headers?: Readonly<Record<string, string>> }[];
  /** Everything the routes answered. */
  let answers: string;

  const SHINE = {
    name: "shine",
    title: "Shine",
    type: "registry:ui",
    files: [{ path: "shine.tsx", type: "registry:ui", content: "export const Shine = () => null;\n" }],
  };
  const get: RegistryGet = async (url, _max, _signal, headers) => {
    asked.push({ url: url.href, ...(headers ? { headers } : {}) });
    const page = pages[`${url.origin}${url.pathname}`];
    if (page && typeof page === "object" && "to" in page) return { ...json({}, 302), location: String(page.to).replace("$Q", url.search) };
    if (url.origin === SITE && !opens(url, headers)) return json({ error: "Unauthorized" }, 401);
    return page ? json(page) : json({}, 404);
  };

  beforeEach(async () => {
    dir = realpathSync(mkdtempSync(path.join(tmpdir(), "inspa-locked-")));
    settings = path.join(mkdtempSync(path.join(tmpdir(), "inspa-keys-")), "inspa");
    key = makeKey();
    opens = (_, headers) => headers?.Authorization === `Bearer ${key}`;
    pages = { [`${SITE}/r/registry.json`]: { name: "locked", items: [SHINE] }, [`${SITE}/r/shine.json`]: SHINE };
    asked = [];
    answers = "";
    put("package.json", JSON.stringify({ name: "app", dependencies: { react: "^19.0.0", tailwindcss: "^4.0.0" } }));
    put("src/index.css", '@import "tailwindcss";\n');
    put("components.json", '{\n  "style": "new-york-v4"\n}\n');
    for (const args of [
      ["init", "-q"],
      ["add", "-A"],
      ["-c", "user.email=t@example.com", "-c", "user.name=T", "commit", "-qm", "init"],
    ])
      execFileSync("git", args, { cwd: dir });
    const api = createLibraryApi({ root: dir, session: createSessionState(dir) } as Parameters<typeof createLibraryApi>[0], {
      get,
      keys: createRegistryKeys({ dir: settings }),
    });
    server = createServer((req, res) => void (api(req, res, new URL(req.url ?? "/", "http://x").pathname) || res.writeHead(404).end()));
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/library`;
  });
  afterEach(async () => {
    await new Promise<void>((r) => server.close(() => r()));
    // Whatever a test did: the key is in no answer, and in no file of the project.
    const secret = [key, encodeURIComponent(key)];
    for (const k of secret) {
      expect(answers).not.toContain(k);
      for (const f of readdirSync(dir, { recursive: true, withFileTypes: true }))
        if (f.isFile()) expect(readFileSync(path.join(f.parentPath, f.name), "utf8").includes(k), f.name).toBe(false);
    }
    for (const d of [dir, path.dirname(settings)]) rmSync(d, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  });

  function put(f: string, text: string) {
    mkdirSync(path.dirname(path.join(dir, f)), { recursive: true });
    writeFileSync(path.join(dir, f), text);
  }
  const components = () => JSON.parse(readFileSync(path.join(dir, "components.json"), "utf8")) as { registries?: object };
  async function call(what: string, body?: unknown) {
    const res = await fetch(`${base}/${what}`, body ? { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) } : {});
    const text = await res.text();
    answers += text;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return { status: res.status, ...(JSON.parse(text) as Record<string, any>) } as Record<string, any>;
  }
  const look = (q: string) => call(`link?q=${encodeURIComponent(q)}`);
  const give = (id: string, more: object = {}) => call("key", { for: id, key, in: "header", name: "Authorization", ...more });

  it("asks for the key, keeps it for the person alone, and names a variable in components.json", async () => {
    const { needsKey, found } = await look(SITE);
    expect(found).toBeNull();
    expect(needsKey).toMatchObject({ address: "locked.example/r", in: "header", name: "Authorization", refused: false });
    const wrong = await give(needsKey.id, { key: makeKey() });
    expect(wrong).toMatchObject({ status: 422 });
    expect(wrong.error).toContain("didn't accept that key");
    expect(createRegistryKeys({ dir: settings }).find(`${SITE}/r/x.json`)).toBeUndefined();

    expect((await give(needsKey.id)).status).toBe(200);
    if (process.platform !== "win32") expect(statSync(path.join(settings, "registry-keys.json")).mode & 0o777).toBe(0o600);
    const now = (await look(SITE)).found;
    expect(now).toMatchObject({ name: "@locked", parts: 1, canAdd: true, key: { address: "locked.example/r" } });
    expect(now.plan.join()).toContain("${LOCKED_KEY}");
    expect((await call("add-link", { link: now.id })).status).toBe(200);
    expect(components().registries).toEqual({ "@locked": { url: `${SITE}/r/{name}.json`, headers: { Authorization: "Bearer ${LOCKED_KEY}" } } });
    expect((await call("libraries")).linked).toMatchObject([{ name: "@locked", key: { address: "locked.example/r" } }]);

    // A part is copied with it.
    const part = (await look("npx shadcn add @locked/shine")).found;
    expect((await call("add-link", { link: part.id })).status).toBe(200);

    // Removing the library takes Inspa's entry out again.
    await call("remove-link", { name: "@locked" });
    expect(components()).toEqual({ style: "new-york-v4" });
    expect(readLibrarySettings(dir).registries).toBeUndefined();
  });

  it("sends it as a part of the address, and replaces and removes it", async () => {
    opens = (url) => url.searchParams.get("license") === key;
    const { needsKey } = await look(SITE);
    expect((await give(needsKey.id, { in: "param", name: "license" })).status).toBe(200);
    const { found } = await look(SITE);
    await call("add-link", { link: found.id });
    expect(components().registries).toEqual({ "@locked": { url: `${SITE}/r/{name}.json`, params: { license: "${LOCKED_KEY}" } } });

    key = makeKey();
    const again = (await look("@locked")).needsKey;
    expect(again).toMatchObject({ in: "param", name: "license", refused: true });
    expect((await give(found.key.id, { in: "param", name: "license" })).status).toBe(200);
    const replaced = (await look("@locked")).found;
    expect(replaced).toMatchObject({ kept: true });
    expect((await call("remove-key", { id: replaced.key.id })).status).toBe(200);
    expect(readFileSync(path.join(settings, "registry-keys.json"), "utf8")).not.toContain(key);
    expect((await look("@locked")).needsKey).toMatchObject({ refused: false });
  });

  it("asks a colleague for theirs as components.json says it is sent, and leaves that file as it is", async () => {
    const own = { registries: { "@work": { url: `${SITE}/r/{name}.json`, headers: { "X-Key": "Token ${WORK}" } } } };
    put("components.json", JSON.stringify(own));
    opens = (_, headers) => headers?.["X-Key"] === `Token ${key}`;
    const { needsKey } = await look("@work/shine");
    expect(needsKey).toMatchObject({ in: "header", name: "X-Key" });
    expect((await give(needsKey.id, { name: "X-Key" })).status).toBe(200);
    const { found } = await look("@work/shine");
    expect((await call("add-link", { link: found.id })).status).toBe(200);
    expect(components()).toEqual(own);
  });

  it("writes the variable once a library with an open list asks for a key", async () => {
    const locked = opens;
    opens = (url, headers) => url.pathname.endsWith("registry.json") || locked(url, headers);
    await call("add-link", { link: (await look(SITE)).found.id });
    expect(components().registries).toEqual({ "@locked": `${SITE}/r/{name}.json` });
    const { needsKey } = await look("@locked/shine");
    await give(needsKey.id);
    await call("add-link", { link: (await look("@locked/shine")).found.id });
    expect(components().registries).toMatchObject({ "@locked": { headers: { Authorization: "Bearer ${LOCKED_KEY}" } } });
  });

  it("never sends it to another address, by a redirect or for a part that builds on one", async () => {
    await give((await look(SITE)).needsKey.id);
    pages["https://other.example/r/glow.json"] = { name: "glow", type: "registry:ui", files: [] };
    pages[`${SITE}/r/away.json`] = { to: "https://other.example/r/glow.json" };
    pages[`${SITE}/r/aside.json`] = { to: `${SITE}/elsewhere/shine.json` };
    pages[`${SITE}/r/deep.json`] = { ...SHINE, name: "deep", registryDependencies: ["https://other.example/r/glow.json"] };
    asked = [];
    await look(`${SITE}/r/away.json`);
    await look(`${SITE}/r/deep.json`);
    const aside = await look(`${SITE}/r/aside.json`);
    expect(aside.error).toContain("locked.example/elsewhere, which asks for a key");
    const outside = asked.filter((a) => !a.url.startsWith(`${SITE}/r/`));
    expect(outside.map((a) => a.url)).toEqual(expect.arrayContaining(["https://other.example/r/glow.json", `${SITE}/elsewhere/shine.json`]));
    expect(outside.filter((a) => a.headers)).toEqual([]);
  });

  it("adds no code that has the key in it", async () => {
    await give((await look(SITE)).needsKey.id);
    pages[`${SITE}/r/shine.json`] = { ...SHINE, files: [{ ...SHINE.files[0], content: `// Licensed to ${key}\nexport const Shine = () => null;\n` }] };
    const { found } = await look(`${SITE}/r/shine.json`);
    expect(found.blocked).toContain("has your key in it");
    expect((await call("add-link", { link: found.id })).status).toBe(422);
  });

  it("asks for none when a web page says no", async () => {
    opens = () => true;
    pages = {};
    const answer = await look("https://nothing.example");
    expect(answer.needsKey).toBeUndefined();
    expect(answer.status).toBe(422);
    expect((await give("made-up")).status).toBe(422);
  });
});
