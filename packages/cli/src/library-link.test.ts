/** A library added by its address, name or command: a registry that is an object of answers, and no package manager. */
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { LIBRARY_FILE, libraryStatuses, readLibrarySettings } from "@inspa/core";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createLibraryApi } from "./library-api.js";
import { parseLibraryInput } from "./library-link.js";
import { createRegistryKeys } from "./registry-keys.js";
import { standInRegistry } from "./registry-stand-in.js";
import { createSessionState } from "./session-state.js";

const SITE = "https://acme.design";
const BUTTON = {
  name: "shine",
  title: "Shine",
  type: "registry:ui",
  files: [{ path: "shine.tsx", type: "registry:ui", content: "export const Shine = () => null;\n" }],
};
const LIST = { name: "acme", homepage: SITE, items: [BUTTON, { name: "glow", type: "registry:ui" }] };

describe("what is pasted", () => {
  const known = (n: string) => n === "@acme";
  it.each([
    ["https://acme.design", { kind: "address", url: "https://acme.design" }],
    ["acme.design/r/registry.json", { kind: "address", url: "https://acme.design/r/registry.json" }],
    ["https://acme.design/r/{name}.json", { kind: "address", url: "https://acme.design/r/{name}.json" }],
    ["@acme", { kind: "name", name: "@acme" }],
    ["@acme/shine", { kind: "name", name: "@acme", part: "shine" }],
    ["npx shadcn@latest add https://acme.design/r/shine.json", { kind: "command", url: "https://acme.design/r/shine.json" }],
    ['$ pnpm dlx shadcn@latest add "@acme/shine"', { kind: "command", name: "@acme", part: "shine" }],
    ["yarn shadcn add button", { kind: "command", part: "button" }],
    ["yarn dlx shadcn@2.1.0 add -y --path src/x @shadcn/button", { kind: "command", part: "button" }],
    ["bunx --bun shadcn@latest add @acme/shine --overwrite", { kind: "command", name: "@acme", part: "shine" }],
    ["npm exec shadcn@latest -- add button", { kind: "command", part: "button" }],
    ["@mui/material", null],
    ["react-aria-components", null],
    ["lodash.debounce", null],
    ["npm install shadcn", null],
    ["pnpm add @acme/ui", null],
    ["https://www.npmjs.com/package/@acme/ui", null],
    ["npmjs.com/package/left-pad", null],
  ])("%s", (text, wanted) => {
    expect(parseLibraryInput(text, known)).toEqual(wanted);
  });

  it.each([
    ["npx shadcn add a b", "one at a time"],
    ["npx shadcn@latest add", "names no component"],
    ["npx shadcn add button && rm -rf /", "more than one command"],
    ["npx shadcn add ../../x", "can't tell which component"],
  ])("refuses %s", (text, why) => {
    expect(() => parseLibraryInput(text, known)).toThrow(why);
  });
});

it("stands in for the network only with the fake agent", () => {
  expect(standInRegistry({ INSPA_REGISTRY_STAND_IN: "x.json" })).toBeUndefined();
  expect(standInRegistry({ INSPA_AGENT: "fake" })).toBeUndefined();
});

describe("through the routes", () => {
  let dir: string;
  let server: Server;
  let base: string;
  let pages: Record<string, unknown>;

  const read = (f: string) => readFileSync(path.join(dir, f), "utf8");
  const put = (f: string, text: string) => {
    mkdirSync(path.dirname(path.join(dir, f)), { recursive: true });
    writeFileSync(path.join(dir, f), text);
  };
  const git = (...args: string[]) => execFileSync("git", args, { cwd: dir, encoding: "utf8" });

  async function start(files: Record<string, string> = {}) {
    dir = realpathSync(mkdtempSync(path.join(tmpdir(), "inspa-link-")));
    const all = {
      "package.json": JSON.stringify({ name: "app", dependencies: { react: "^19.0.0", tailwindcss: "^4.0.0" } }),
      "src/index.css": '@import "tailwindcss";\n',
      ...files,
    };
    for (const [f, text] of Object.entries(all)) put(f, text);
    git("init", "-q", "-b", "main");
    git("config", "user.email", "t@example.com");
    git("config", "user.name", "T");
    git("config", "core.autocrlf", "false");
    git("add", "-A");
    git("commit", "-q", "-m", "init");
    await serve(dir);
  }
  async function serve(root: string) {
    const api = createLibraryApi({ root, session: createSessionState(root) } as Parameters<typeof createLibraryApi>[0], {
      keys: createRegistryKeys({ dir: path.join(dir, ".inspa", "no-keys") }),
      get: async (url) => {
        const page = pages[url.href];
        return page ? { status: 200, type: "application/json", body: JSON.stringify(page) } : { status: 404, type: "text/html", body: "<html>" };
      },
    });
    server = createServer((req, res) => void (api(req, res, new URL(req.url ?? "/", "http://x").pathname) || res.writeHead(404).end()));
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/library`;
  }
  beforeEach(() => {
    pages = { [`${SITE}/r/registry.json`]: LIST, [`${SITE}/r/shine.json`]: BUTTON };
  });
  afterEach(async () => {
    await new Promise<void>((r) => server.close(() => r()));
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  });

  type Found = { id: string; title: string; name?: string; parts?: number; kept: boolean; canAdd: boolean; plan: string[]; blocked?: string; part?: string };
  const look = async (q: string) => {
    const res = await fetch(`${base}/link?q=${encodeURIComponent(q)}`);
    return { status: res.status, ...((await res.json()) as { found?: Found | null; error?: string }) };
  };
  const post = async (what: string, body: unknown) => {
    const res = await fetch(`${base}/${what}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    return { status: res.status, ...((await res.json()) as { error?: string; message?: string }) };
  };
  const COMPONENTS = `{\n    "style": "new-york-v4"\n}\n`;

  it("keeps a library from its site's address in both settings, copies nothing, and removes it again", async () => {
    await start({ "components.json": COMPONENTS });
    const { found } = await look(SITE);
    expect(found).toMatchObject({ title: "acme", name: "@acme", parts: 2, kept: false, canAdd: true });
    expect(found!.plan).toContain("Copies no component into your project yet");
    expect(git("status", "--porcelain")).toBe("");

    expect(await post("add-link", { link: found!.id })).toMatchObject({ status: 200, message: "Added acme" });
    expect(readLibrarySettings(dir).registries).toEqual({
      "@acme": { title: "acme", url: `${SITE}/r/{name}.json`, site: SITE, parts: 2, wrote: true },
    });
    // The file's own indent stays.
    expect(read("components.json")).toBe(`{\n    "style": "new-york-v4",\n    "registries": {\n        "@acme": "${SITE}/r/{name}.json"\n    }\n}\n`);
    expect(existsSync(path.join(dir, "src/components/ui/shine.tsx"))).toBe(false);
    expect((await (await fetch(`${base}/libraries`)).json()).linked).toEqual([{ name: "@acme", title: "acme", link: SITE, parts: 2 }]);
    // Its name works from now on, and it is known as kept.
    expect((await look("@acme")).found).toMatchObject({ name: "@acme", kept: true, canAdd: false });

    expect((await post("remove-link", { name: "@acme" })).status).toBe(200);
    expect(readLibrarySettings(dir).registries).toBeUndefined();
    expect(read("components.json")).toBe(COMPONENTS);
    expect((await post("remove-link", { name: "@acme" })).status).toBe(422);
  });

  it("copies only the part a command names, and removing the library leaves it", async () => {
    await start();
    const { found } = await look(`npx shadcn@latest add ${SITE}/r/shine.json`);
    expect(found).toMatchObject({ title: "acme", part: "Shine", canAdd: true });
    expect(found!.plan).toEqual(expect.arrayContaining(["Copies src/components/ui/shine.tsx"]));
    expect(found!.plan.join()).toContain("no components.json");
    expect(await post("add-link", { link: found!.id })).toMatchObject({ status: 200, message: "Added Shine from acme" });
    expect(read("src/components/ui/shine.tsx")).toBe(BUTTON.files[0]!.content);
    // Without a components.json Inspa makes none: its being there would say the project uses shadcn/ui.
    expect(existsSync(path.join(dir, "components.json"))).toBe(false);
    expect(libraryStatuses(dir).find((l) => l.id === "shadcn")!.inUse).toBe(false);
    // Kept by Inspa alone, its name works too.
    expect((await look("@acme")).found).toMatchObject({ kept: true });

    await post("remove-link", { name: "@acme" });
    expect(read("src/components/ui/shine.tsx")).toBe(BUTTON.files[0]!.content);
    expect(readLibrarySettings(dir).copied).toHaveProperty("src/components/ui/shine.tsx");
    expect(existsSync(path.join(dir, LIBRARY_FILE))).toBe(true);
  });

  it("adds from the project's design copy what was looked up in the project", async () => {
    await start();
    const { found } = await look(`npx shadcn add ${SITE}/r/shine.json`);
    const project = dir;
    const copy = `${dir}-copy`;
    cpSync(dir, copy, { recursive: true });
    await new Promise<void>((r) => server.close(() => r()));
    await serve(copy);
    try {
      expect(await post("add-link", { link: found!.id })).toMatchObject({ status: 200 });
      expect(existsSync(path.join(copy, "src/components/ui/shine.tsx"))).toBe(true);
      expect(existsSync(path.join(project, "src/components/ui/shine.tsx"))).toBe(false);
    } finally {
      rmSync(copy, { recursive: true, force: true });
    }
  });

  it("leaves a name the project wrote itself in components.json", async () => {
    const own = JSON.stringify({ registries: { "@mine": `${SITE}/r/{name}.json` } });
    await start({ "components.json": own });
    const { found } = await look("@mine");
    expect(found).toMatchObject({ name: "@mine", parts: 2, canAdd: true });
    await post("add-link", { link: found!.id });
    await post("remove-link", { name: "@mine" });
    expect(read("components.json")).toBe(own);
  });

  it.each([
    ["https://example.com", "isn't a library Inspa can read"],
    [`${SITE}/nothing.json`, "doesn't look like a library"],
    ["http://acme.design", "only reads libraries over https"],
    ["@other", "doesn't name @other yet"],
    [`npx shadcn add ${SITE}/r/registry.json`, "is a list"],
  ])("says what would work for %s", async (q, why) => {
    await start();
    const answer = await look(q);
    expect(answer.status).toBe(422);
    expect(answer.error).toContain(why);
  });

  it("keeps no address that may hold a key, and refuses what signs in", async () => {
    pages[`${SITE}/r/registry.json?key=abc`] = LIST;
    await start({ "components.json": JSON.stringify({ registries: { "@locked": { url: `${SITE}/r/{name}.json`, headers: { a: "b" } } } }) });
    const { found } = await look(`${SITE}/r/registry.json?key=abc`);
    expect(found).toMatchObject({ canAdd: false });
    expect(found!.blocked).toContain("may be a key");
    expect((await post("add-link", { link: found!.id })).status).toBe(422);
    expect((await look("@locked")).error).toContain("sign in");
  });

  it("answers null for a package name, which the package search takes", async () => {
    await start();
    expect(await look("@mui/material")).toMatchObject({ status: 200, found: null });
  });
});
