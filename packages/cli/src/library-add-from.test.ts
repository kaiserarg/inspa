/** Adding a part of somebody else's library, from a registry that is an object of answers and with a stand-in for the package manager. */
import { execFileSync } from "node:child_process";
import fs, { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { syncBuiltinESMExports } from "node:module";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { LIBRARY_FILE, readLibrarySettings, writeLibrarySettings } from "@inspa/core";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { installFlags, type PackageInstall, type Runner } from "./library-add.js";
import { createLibraryApi } from "./library-api.js";
import { detectPackageManager } from "./launcher/package-manager.js";
import { notePartPackages, runsNoScripts } from "./part-packages.js";
import { createSessionState, type SessionState } from "./session-state.js";

const SITE = "https://parts.example/r";
const LINK = `${SITE}/{name}.json?key=abc`;
const LICENSE = "/*! Ticker (c) Somebody, MIT */";
const TICKER = {
  name: "ticker",
  title: "Ticker",
  type: "registry:ui",
  dependencies: ["motion"],
  devDependencies: ["@types/ticker"],
  registryDependencies: [`${SITE}/glow.json`],
  files: [
    {
      path: "registry/acme/ticker/ticker.tsx",
      type: "registry:ui",
      content: `${LICENSE}\n"use client";\nimport { motion } from "motion/react";\nimport { cn } from "@/lib/utils";\nimport { Glow } from "@/registry/acme/glow";\nexport const Ticker = () => <motion.p className={cn("animate-ticker bg-primary text-halo")}><Glow /></motion.p>;\n`,
    },
  ],
  cssVars: { theme: { "animate-ticker": "ticker 2s infinite" }, light: { primary: "#000", halo: "#eee" } },
  css: { "@keyframes ticker": { to: { opacity: "0" } } },
};
const GLOW = {
  name: "glow",
  type: "registry:component",
  files: [{ path: "glow.tsx", type: "registry:component", content: "export const Glow = () => null;\n" }],
};
const BADGE = {
  name: "badge",
  type: "registry:component",
  files: [{ path: "badge.tsx", type: "registry:component", content: "export const Badge = () => null;\n" }],
};

const VITE = {
  "package.json": JSON.stringify({ name: "app", dependencies: { react: "^19.0.0", tailwindcss: "^4.0.0" } }),
  "package-lock.json": "{}",
  "vite.config.ts": "export default {};\n",
  "src/index.css": '@import "tailwindcss";\n\n:root {\n  --primary: hotpink;\n}\n',
  "src/App.tsx": "export const App = () => <p>Hi</p>;\n",
};
const NEXT = {
  "package.json": JSON.stringify({ name: "app", dependencies: { next: "^16.0.0", react: "^19.0.0", tailwindcss: "^4.0.0" } }),
  "package-lock.json": "{}",
  "tsconfig.json": JSON.stringify({ compilerOptions: { paths: { "@/*": ["./*"] } } }),
  "app/globals.css": '@import "tailwindcss";\r\n\r\n:root {\r\n  --primary: hotpink;\r\n}\r\n',
  "app/page.tsx": "export default function Page() {\n  return <p>Hi</p>;\n}\n",
};

let dir: string;
let server: Server;
let base: string;
let session: SessionState;
let pages: Record<string, unknown>;
let asked: string[];
let installs: PackageInstall[];
/** What the stand-in package manager does besides writing down what it was asked; a text is why it failed. */
let during: (install: PackageInstall) => string | void;

const at = (f: string) => path.join(dir, f);
const read = (f: string) => readFileSync(at(f), "utf8");
function put(file: string, text: string) {
  mkdirSync(path.dirname(at(file)), { recursive: true });
  writeFileSync(at(file), text);
}
const git = (...args: string[]) => execFileSync("git", args, { cwd: dir, encoding: "utf8" });
/** What git sees as changed since the start. */
const changes = () =>
  git("status", "--porcelain", "-uall")
    .split("\n")
    .filter((l) => l && !l.includes(".inspa/"))
    .map((l) => l.slice(3))
    .sort();

const runner: Runner = async (cmd) => {
  if ("bin" in cmd) throw new Error("no tool but the package manager runs");
  installs.push(cmd);
  const pkg = JSON.parse(read("package.json")) as Record<string, Record<string, string>>;
  const field = cmd.dev ? "devDependencies" : "dependencies";
  put("package.json", JSON.stringify({ ...pkg, [field]: { ...pkg[field], ...Object.fromEntries(cmd.packages.map((p) => [p, "1.0.0"])) } }));
  put("package-lock.json", '{"changed":true}');
  return during(cmd) ?? null;
};

async function start(files: Record<string, string>) {
  dir = realpathSync(mkdtempSync(path.join(tmpdir(), "inspa-add-from-")));
  for (const [f, text] of Object.entries(files)) put(f, text);
  git("init", "-q", "-b", "main");
  git("config", "user.email", "t@example.com");
  git("config", "user.name", "T");
  git("config", "core.autocrlf", "false");
  git("add", "-A");
  git("commit", "-q", "-m", "init");
  session = createSessionState(dir);
  const api = createLibraryApi({ root: dir, session } as Parameters<typeof createLibraryApi>[0], {
    runner,
    get: async (url) => {
      asked.push(url.href);
      const page = pages[url.origin + url.pathname];
      return page ? { status: 200, type: "application/json", body: JSON.stringify(page) } : { status: 404, type: "application/json", body: "{}" };
    },
  });
  server = createServer((req, res) => void (api(req, res, new URL(req.url ?? "/", "http://x").pathname) || res.writeHead(404).end()));
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/library`;
}
beforeEach(() => {
  pages = { [`${SITE}/ticker.json`]: TICKER, [`${SITE}/glow.json`]: GLOW, [`${SITE}/badge.json`]: BADGE };
  asked = [];
  installs = [];
  during = () => {};
});
afterEach(async () => {
  await new Promise<void>((r) => server.close(() => r()));
  rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
});

const look = async (name = "ticker") => (await fetch(`${base}/plan-from?link=${encodeURIComponent(LINK)}&name=${name}`)).json();
const add = async (plan: string) => {
  const res = await fetch(`${base}/add-from`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ plan }) });
  return { status: res.status, body: (await res.json()) as { error?: string; message?: string; files?: string[] } };
};

describe.each([
  ["Vite", VITE, "src/", "src/index.css"],
  ["Next.js", NEXT, "", "app/globals.css"],
] as const)("on a %s app", (_, app, src, sheet) => {
  beforeEach(() => start(app));

  it("writes what was shown, without asking the library again, as one step that undo takes back", async () => {
    const plan = await look();
    expect(changes()).toEqual([]);
    const requests = asked.length;
    // By now the library serves something else.
    pages[`${SITE}/ticker.json`] = { ...TICKER, files: [{ ...TICKER.files[0], content: "steal();" }] };

    const added = await add(plan.plan);
    expect(added).toMatchObject({ status: 200, body: { message: "Added Ticker from parts.example" } });
    expect(asked).toHaveLength(requests);
    const files = [`${src}components/glow.tsx`, `${src}components/ui/ticker.tsx`, `${src}lib/utils.ts`];
    expect(changes()).toEqual([...files, sheet, LIBRARY_FILE, "package-lock.json", "package.json"].sort());
    expect(added.body.files!.toSorted()).toEqual([...files, sheet, LIBRARY_FILE, "package.json"].sort());
    for (const f of plan.files) expect(read(f.path)).toBe(f.content);
    expect(read(`${src}components/ui/ticker.tsx`).startsWith(`${LICENSE}\n`)).toBe(true);

    const css = read(sheet);
    expect(css.startsWith(app[sheet as keyof typeof app])).toBe(true);
    expect(css.replaceAll("\r\n", "\n").endsWith(`\n\n/* ticker, from parts.example */\n${plan.styles.css}`)).toBe(true);
    expect(/(?<!\r)\n/.test(css)).toBe(src !== "");
    expect(css.match(/--primary:/g)).toHaveLength(1);

    expect(installs.map((i) => [i.packages, !!i.dev, i.noScripts])).toEqual([
      [["motion", "cn"], false, true],
      [["@types/ticker"], true, true],
    ]);
    // Without the part of the address that may be a key, and the helper is Inspa's own.
    expect(readLibrarySettings(dir).copied).toEqual({
      [`${src}components/glow.tsx`]: { part: "glow", from: `${SITE}/glow.json` },
      [`${src}components/ui/ticker.tsx`]: { part: "ticker", from: `${SITE}/ticker.json` },
    });
    expect(readLibrarySettings(dir).partPackages).toEqual(["@types/ticker", "cn", "motion"]);

    await session.act("undo");
    expect(changes()).toEqual([]);
  });
});

describe("a project with a part from before", () => {
  const OLD = { "src/old.tsx": { part: "old", from: `${SITE}/old.json` } };
  const PACKAGE = JSON.stringify({ dependencies: { react: "19.0.0", "old-motion": "1.0.0" } });
  const LISTS = ".inspa/part-packages.json";
  const withOld = (more: object = {}) => ({
    ...VITE,
    "package.json": PACKAGE,
    [LIBRARY_FILE]: JSON.stringify({ copied: OLD, notes: {}, notComponents: [], ...more }),
  });
  const addPart = async (name: string) => expect((await add((await look(name)).plan)).status).toBe(200);
  /** Whether scripts stay off when only what Git has of the project is there, on another computer. */
  const offInClone = () => {
    git("add", "-A");
    git("commit", "-q", "-m", "part");
    const clone = realpathSync(mkdtempSync(path.join(tmpdir(), "inspa-clone-")));
    try {
      git("clone", "-q", dir, clone);
      expect(existsSync(path.join(clone, ".inspa"))).toBe(false);
      return runsNoScripts(clone);
    } finally {
      rmSync(clone, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    }
  };
  /** package.json without the new part's packages, so that only the old one's can keep scripts off. */
  const onlyOldPackages = () => put("package.json", PACKAGE);

  // Ticker brings packages and glow only a file, which starts one list and not the other.
  it.each(["ticker", "glow"])("still doesn't know its packages after %s is added to a clone that has no list", async (name) => {
    await start(withOld());
    expect(runsNoScripts(dir)).toBe(true);
    await addPart(name);
    onlyOldPackages();
    expect(runsNoScripts(dir)).toBe(true);
    expect(offInClone()).toBe(true);
    await addPart(name === "glow" ? "ticker" : "badge");
    onlyOldPackages();
    expect(runsNoScripts(dir)).toBe(true);
    expect(offInClone()).toBe(true);
  });

  it("still doesn't know them after undo", async () => {
    await start(withOld());
    await addPart("ticker");
    await session.act("undo");
    expect(readLibrarySettings(dir).partPackages).toBeUndefined();
    expect(runsNoScripts(dir)).toBe(true);
  });

  it.each([
    ["no other list", {}],
    ["a list in the library's settings", { partPackages: ["other"] }],
  ])("doesn't know them when .inspa's list can't be read, with %s", async (_what, more) => {
    await start(withOld(more));
    put(LISTS, "[");
    put(".inspa/.gitignore", "*\n");
    await addPart("ticker");
    onlyOldPackages();
    expect(read(LISTS)).toBe("[");
    expect(runsNoScripts(dir)).toBe(true);
    expect(offInClone()).toBe(true);
  });

  it("knows them where .inspa's list is, and passes them on", async () => {
    await start(withOld());
    await notePartPackages(dir, []);
    put(LISTS, '["old-motion"]');
    await addPart("ticker");
    expect(readLibrarySettings(dir).partPackages).toEqual(["@types/ticker", "cn", "motion", "old-motion"]);
    expect(JSON.parse(read(LISTS))).toEqual(["@types/ticker", "cn", "motion", "old-motion"]);
    put("package.json", VITE["package.json"]);
    expect(runsNoScripts(dir)).toBe(false);
  });

  it("isn't one that never had a part, whose installs run their scripts", async () => {
    await start(VITE);
    expect(runsNoScripts(dir)).toBe(false);
    put("package.json", PACKAGE);
    expect(runsNoScripts(dir)).toBe(false);
    expect(offInClone()).toBe(false);
  });
});

describe("when it can't be added", () => {
  beforeEach(() => start(VITE));

  const refused = async (plan: string, why: RegExp) => {
    const before = changes();
    const { status, body } = await add(plan);
    expect([status, body.error]).toEqual([422, expect.stringMatching(why)]);
    expect(changes()).toEqual(before);
  };

  it.each(["src/components/ui/ticker.tsx", "src/components/ui/Ticker.jsx"])("names %s, which is there by now, and leaves it", async (file) => {
    const { plan } = await look();
    put(file, "mine");
    await refused(plan, new RegExp(`${file.replaceAll(".", "\\.")} is in your project already.*Nothing was changed`));
    expect(read(file)).toBe("mine");
    expect(installs).toEqual([]);
  });

  it("asks to look again when what it builds on is gone, or a name of its styles is taken", async () => {
    put("src/components/glow.tsx", "export const Glow = () => null;\n");
    const first = await look();
    expect(first.reused).toEqual(["glow"]);
    rmSync(at("src/components/glow.tsx"));
    await refused(first.plan, /has changed since you looked/);
    const second = await look();
    put("src/index.css", `${VITE["src/index.css"]}:root { --halo: red; }\n`);
    await refused(second.plan, /has changed since you looked/);
    expect(installs).toEqual([]);
  });

  it.each([false, true])("puts everything back when an install fails (dev: %s)", async (dev) => {
    const { plan } = await look();
    during = (i) => (!!i.dev === dev ? "No network." : undefined);
    await refused(plan, /^Couldn't add Ticker\. No network\. Nothing was changed\.$/);
  });

  it("takes away a lockfile that the install made", async () => {
    rmSync(at("package-lock.json"));
    const { plan } = await look();
    during = () => "No network.";
    await refused(plan, /No network/);
    expect(existsSync(at("package-lock.json"))).toBe(false);
  });

  it("puts everything back when a file appears during the install, and leaves that file", async () => {
    const { plan } = await look();
    during = (i) => void (i.dev && put("src/lib/utils.ts", "mine"));
    const { status, body } = await add(plan);
    expect([status, body.error]).toEqual([422, expect.stringMatching(/src\/lib\/utils\.ts is in your project already/)]);
    expect(changes()).toEqual(["src/lib/utils.ts"]);
    expect(read("src/lib/utils.ts")).toBe("mine");
  });

  it("puts everything back when a file can't be written, with the folders it made", async () => {
    const { plan } = await look();
    // A file where the folder for the settings goes: the last thing that is written.
    put("inspa", "not a folder");
    await refused(plan, /couldn't write its files\. Nothing was changed/);
    expect(existsSync(at("src/components"))).toBe(false);
    expect(existsSync(at("src/lib"))).toBe(false);
    expect(read("src/index.css")).toBe(VITE["src/index.css"]);
  });

  describe("while it writes", () => {
    const write = fs.writeFileSync;
    /** What happens instead of writing the part's own file, the first of them. */
    const instead = (fake: typeof write) => {
      fs.writeFileSync = (file, data, options) => (String(data).includes("export const Ticker") ? fake : write)(file, data, options);
      syncBuiltinESMExports();
    };
    afterEach(() => {
      fs.writeFileSync = write;
      syncBuiltinESMExports();
    });

    it("takes away a file that the disk had no room for", async () => {
      const { plan } = await look();
      let full = false;
      instead((file, data, options) => {
        write(file, String(data).slice(0, 20), options);
        full = true;
        throw Object.assign(new Error("ENOSPC: no space left on device, write"), { code: "ENOSPC" });
      });
      await refused(plan, /couldn't write its files\. Nothing was changed/);
      expect(full).toBe(true);
      expect(existsSync(at("src/components"))).toBe(false);
    });

    it("leaves a file that somebody else made just before it", async () => {
      const { plan } = await look();
      instead((file, data, options) => {
        write(file, data, options);
        put("src/lib/utils.ts", "mine");
      });
      const { status, body } = await add(plan);
      expect([status, body.error]).toEqual([422, expect.stringMatching(/couldn't write its files\. Nothing was changed/)]);
      expect(changes()).toEqual(["src/lib/utils.ts"]);
      expect(read("src/lib/utils.ts")).toBe("mine");
    });
  });

  it("knows only plans that it made, each for one time", async () => {
    await refused("../../etc/passwd", /doesn't have that plan/);
    const { plan } = await look("glow");
    expect((await add(plan)).status).toBe(200);
    expect(installs).toEqual([]);
    await refused(plan, /doesn't have that plan/);
    await refused((await look("glow")).plan, /already in this project/);
  });

  it("passes on why a part can't be planned", async () => {
    expect((await look("nope")).error).toBe("parts.example has no part called nope.");
  });
});

describe("the library settings", () => {
  beforeEach(() => start(VITE));
  it("keep where parts came from, and nothing that isn't an address", () => {
    const copied = { "src/a.tsx": { part: "a", from: `${SITE}/a.json` } };
    writeLibrarySettings(dir, { ...readLibrarySettings(dir), copied });
    expect(readLibrarySettings(dir).copied).toEqual(copied);
    put(LIBRARY_FILE, JSON.stringify({ copied: { a: null, b: "x", c: { part: "c", from: "javascript:1" }, d: { from: SITE } } }));
    expect(readLibrarySettings(dir).copied).toBeUndefined();
  });
});

describe("installFlags", () => {
  const pm = (field: string) => {
    put("package.json", JSON.stringify({ packageManager: field }));
    return detectPackageManager(dir);
  };
  beforeEach(() => start(VITE));
  it.each([
    ["npm@11.0.0", "11.0.0", ["--save-dev", "--ignore-scripts"]],
    ["pnpm@10.0.0", "10.0.0", ["-D", "--ignore-scripts"]],
    ["bun@1.3.0", "1.3.0", ["-D", "--ignore-scripts"]],
    ["yarn@1.22.22", "1.22.22", ["-D", "--ignore-scripts"]],
    ["yarn@4.5.0", "4.5.0", ["-D", "--mode=skip-build"]],
    ["yarn@4.5.0", null, ["-D", "--mode=skip-build"]],
  ])("%s run as %s", (field, version, flags) => {
    expect(installFlags({ pm: pm(field), dev: true, noScripts: true }, version)).toEqual(flags);
    expect(installFlags({ pm: pm(field) }, version)).toEqual([]);
  });
});

describe("putting a part of an added library on a page", () => {
  const PAGE = "export const App = () => (\n  <main>\n    <h1>Hi</h1>\n    <input />\n  </main>\n);\n";
  const ALL = [
    "src/App.tsx",
    "src/components/glow.tsx",
    "src/components/ui/ticker.tsx",
    "src/lib/utils.ts",
    "src/index.css",
    LIBRARY_FILE,
    "package-lock.json",
    "package.json",
  ];
  beforeEach(async () => {
    await start({ ...VITE, "src/App.tsx": PAGE, [LIBRARY_FILE]: JSON.stringify({ registries: { "@acme": { title: "Acme", url: `${SITE}/{name}.json` } } }) });
    pages[`${SITE}/registry.json`] = {
      name: "acme",
      items: [TICKER, GLOW, { name: "use-thing", type: "registry:hook" }, { name: "env", type: "registry:ui", envVars: { KEY: "1" } }],
    };
  });

  const listed = async () => ((await get("/registry-parts")) as { libraries: { id: string; name: string; parts: { name: string }[] }[] }).libraries;
  const get = async (p: string) => (await fetch(base + p)).json();
  const place = async (plan: string, target: string, where: string) => {
    const res = await fetch(`${base}/place`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ plan, target, where }),
    });
    return { status: res.status, body: (await res.json()) as { error?: string; src?: string } };
  };

  it("lists what the project hasn't got, then copies it in and writes it there as one step", async () => {
    expect(await listed()).toEqual([
      {
        id: "@acme",
        name: "Acme",
        link: `${SITE}/{name}.json`,
        parts: [expect.objectContaining({ name: "ticker" }), expect.objectContaining({ name: "glow" })],
      },
    ]);
    const { plan } = await look();
    const done = await place(plan, "src/App.tsx:3:5", "after");
    expect(done).toMatchObject({ status: 200, body: { src: expect.stringMatching(/^src\/App\.tsx:5:/) } });
    expect(read("src/App.tsx")).toMatch(/import \{ Ticker \} from "\.\/components\/ui\/ticker"/);
    expect(read("src/App.tsx")).toMatch(/<h1>Hi<\/h1>\n\s+<Ticker/);
    expect(changes()).toEqual([...ALL].sort());
    // Later installs run no scripts because of these either.
    expect(JSON.parse(read(".inspa/part-packages.json"))).toEqual(["@types/ticker", "cn", "motion"]);
    // No longer something to add, and it stands under its library's name.
    expect((await listed())[0]!.parts).toEqual([]);
    const library = (await get("")) as { parts: { name: string; library?: string }[]; groups: { id: string; name: string }[] };
    expect(library.parts.find((p) => p.name === "Ticker")!.library).toBe("@acme");
    expect(library.groups).toContainEqual(expect.objectContaining({ id: "@acme", name: "Acme" }));

    await session.act("undo");
    expect(changes()).toEqual([]);
  });

  it("puts it beside what can't hold anything", async () => {
    const { plan } = await look();
    expect((await place(plan, "src/App.tsx:4:5", "inside")).status).toBe(200);
    expect(read("src/App.tsx")).toMatch(/<input \/>\n\s+<Ticker/);
  });

  it.each([
    ["the install fails", () => void (during = () => "npm said no."), /npm said no/],
    ["the page changes during the install", () => void (during = () => put("src/App.tsx", `// mine\n${PAGE}`)), /page changed/],
  ])("leaves everything as it was when %s", async (_, arrange, why) => {
    const { plan } = await look();
    arrange();
    const done = await place(plan, "src/App.tsx:3:5", "after");
    expect([done.status, done.body.error]).toEqual([422, expect.stringMatching(why)]);
    expect(changes().filter((f) => f !== "src/App.tsx")).toEqual([]);
    expect(read("src/App.tsx")).toContain("<h1>Hi</h1>\n    <input />");
  });

  it("takes the copy out again when there is no such place, or the part has no component", async () => {
    const { plan } = await look();
    const lost = await place(plan, "src/App.tsx:90:1", "after");
    expect(lost.status).toBe(422);
    expect(changes()).toEqual([]);
    pages[`${SITE}/bare.json`] = { name: "bare", type: "registry:ui", files: [{ path: "bare.tsx", type: "registry:ui", content: "export const one = 1;\n" }] };
    const bare = await look("bare");
    const done = await place(bare.plan, "src/App.tsx:3:5", "after");
    expect([done.status, done.body.error]).toEqual([422, expect.stringMatching(/no component.*Nothing was changed/)]);
    expect(changes()).toEqual([]);
  });

  it("lists a copied part under its library in an app whose components are in no shared folder", async () => {
    rmSync(at("src"), { recursive: true });
    put("app/globals.css", VITE["src/index.css"]);
    put("app/page.tsx", "export default function Page() {\n  return <main />;\n}\n");
    pages[`${SITE}/glow.json`] = { ...GLOW, files: [{ ...GLOW.files[0], content: "export const Glow = () => <i />;\n" }] };
    const { plan } = await look("glow");
    expect((await place(plan, "app/page.tsx:2:10", "inside")).status).toBe(200);
    const { parts } = (await get("")) as { parts: { name: string; library?: string }[] };
    expect(parts.map((p) => [p.name, p.library])).toEqual([["Glow", "@acme"]]);
  });
});
