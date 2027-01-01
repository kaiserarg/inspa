/**
 * Reading a stranger's library: what a plan has in it, and everything that is refused. No test uses the network: a
 * registry is an object of addresses and answers.
 */
import { existsSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { listRegistry, planPart, REGISTRY_LIMITS, type RegistryAnswer, RegistryError, type RegistryGet, registryLink } from "./registry.js";

const SITE = "https://parts.example/r";
const LINK = `${SITE}/{name}.json`;
const SHADCN = "https://ui.shadcn.com/r/styles/new-york-v4";

let dir: string;
const at = (f: string) => path.join(dir, f);
function put(file: string, text: string) {
  mkdirSync(path.dirname(at(file)), { recursive: true });
  writeFileSync(at(file), text);
}

beforeEach(() => {
  dir = realpathSync(mkdtempSync(path.join(tmpdir(), "inspa-registry-")));
  put("package.json", JSON.stringify({ name: "app", dependencies: { react: "^19.0.0", motion: "^12.0.0" } }));
  put("tsconfig.json", JSON.stringify({ compilerOptions: { paths: { "@/*": ["./src/*"] } } }));
  put("src/index.css", '@import "tailwindcss";\n:root { --primary: hotpink; }\n@keyframes drift { to { opacity: 0; } }\n');
  put("src/App.tsx", 'export const App = () => <div className="p-4 md:panel card">Hi</div>;\n');
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

/** Answers from a table of addresses, and keeps what was asked. */
function site(pages: Record<string, unknown>) {
  const asked: string[] = [];
  const get: RegistryGet = async (url, max) => {
    asked.push(url.href);
    const page = pages[url.href];
    if (page === undefined) return { status: 404, type: "text/html", body: "<html>Not found</html>" };
    if (page instanceof Error) throw page;
    const answer = page as Partial<RegistryAnswer>;
    const whole =
      typeof answer.status === "number"
        ? { type: "application/json", body: "", ...answer }
        : { status: 200, type: "application/json", body: JSON.stringify(page) };
    return { ...whole, body: whole.body!.slice(0, max) } as RegistryAnswer;
  };
  return { asked, get };
}

const file = (content = "export const Part = () => null;\n", more: object = {}) => ({ path: "registry/acme/part.tsx", type: "registry:ui", content, ...more });
const part = (more: object = {}) => ({ name: "part", title: "Part", type: "registry:ui", files: [file()], ...more });
const plan = (item: object, pages: Record<string, unknown> = {}) => planPart(dir, LINK, "part", { get: site({ [`${SITE}/part.json`]: item, ...pages }).get });

async function problem(run: Promise<unknown>): Promise<RegistryError> {
  const error = await run.then(
    () => null,
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(RegistryError);
  return error as RegistryError;
}

describe("registryLink", () => {
  it.each([
    [LINK, { template: LINK }],
    [`${SITE}/registry.json`, { template: LINK }],
    [`${SITE}/badge.json`, { template: LINK, part: "badge" }],
    ["https://parts.example/r/badge?v=2#top", { template: "https://parts.example/r/{name}?v=2", part: "badge" }],
  ])("%s", (link, expected) => expect(registryLink(link)).toEqual(expected));

  it.each([
    "http://parts.example/r/{name}.json",
    "file:///etc/{name}.json",
    "parts.example",
    "https://parts.example/",
    `https://${["me", "pw"].join(":")}@parts.example/r/a.json`,
  ])("refuses %s", (link) => expect(() => registryLink(link)).toThrow(RegistryError));
});

describe("listRegistry", () => {
  it("lists the parts, and says which can't be added", async () => {
    const { get } = site({
      [`${SITE}/registry.json`]: {
        name: "acme",
        homepage: "https://parts.example",
        include: ["more/registry.json"],
        items: [
          { name: "badge", type: "registry:ui", title: "Badge\n\u202e", description: "Small." },
          { name: "index", type: "registry:style" },
          { name: "maps", type: "registry:block", envVars: { MAPS_KEY: "" } },
          { name: "../../evil", type: "registry:ui" },
          "nonsense",
        ],
      },
      [`${SITE}/more/registry.json`]: { items: [{ name: "card", type: "registry:ui" }] },
    });
    const list = await listRegistry(LINK, { get });
    expect(list).toMatchObject({ name: "acme", homepage: "https://parts.example", more: false });
    expect(list.parts.map((p) => [p.name, p.title, p.kind, !!p.refused])).toEqual([
      ["badge", "Badge", "ui", false],
      ["index", "index", "style", true],
      ["maps", "maps", "block", true],
      ["card", "card", "ui", false],
    ]);
  });

  it("stays on the library's own site, and keeps no link that isn't https", async () => {
    const list = (data: object) => listRegistry(LINK, { get: site({ [`${SITE}/registry.json`]: data }).get });
    expect((await problem(list({ include: ["https://other.example/registry.json"] }))).problem).toBe("refused");
    expect((await list({ homepage: "javascript:alert(1)", items: [] })).homepage).toBe("");
  });
});

describe("what a site answers", () => {
  const ask = (page: unknown, more = {}) => problem(listRegistry(LINK, { get: site({ [`${SITE}/registry.json`]: page }).get, ...more }));

  it.each<[string, unknown, string, RegExp]>([
    ["a web page", { status: 200, type: "text/html; charset=utf-8", body: "<!doctype html>" }, "web-page", /web page instead of the library's data/],
    ["a web page that says it is data", { status: 200, body: "\n<!DOCTYPE html>" }, "web-page", /web page/],
    ["a check for robots", { status: 403, type: "text/html", body: "<html>" }, "web-page", /web page/],
    ["an error", { status: 500 }, "unreachable", /error \(500\)/],
    ["no data", { status: 200, body: "{oops" }, "format", /isn't a library/],
    ["another shape", [1, 2], "format", /isn't a library/],
    ["no list", { hello: 1 }, "format", /isn't a library/],
    ["no answer", new Error("ECONNRESET"), "unreachable", /couldn't reach/],
    ["plain http after a redirect", { status: 302, location: "http://parts.example/r/registry.json" }, "link", /https/],
    ["a redirect to itself", { status: 302, location: `${SITE}/registry.json` }, "unreachable", /another address/],
    ["too much", { status: 200, body: " ".repeat(REGISTRY_LIMITS.bytes + 1) }, "too-big", /more than/],
  ])("%s", async (_, page, kind, message) => {
    const e = await ask(page);
    expect([e.problem, e.message]).toEqual([kind, expect.stringMatching(message)]);
  });

  it("has to answer in time", async () => {
    const e = await problem(listRegistry(LINK, { get: () => new Promise(() => {}), timeoutMs: 20 }));
    expect(e.message).toBe("parts.example took too long to answer.");
  });

  it("is never on this computer or its network, whoever asks for it", async () => {
    for (const host of ["127.0.0.1", "localhost", "192.168.1.1", "[::1]", "169.254.169.254"])
      expect((await problem(planPart(dir, `https://${host}/r/part.json`))).message).toMatch(/public internet/);
    const get: RegistryGet = async (url) =>
      url.hostname === "10.0.0.1" ? null : { status: 200, type: "", body: JSON.stringify(part({ registryDependencies: ["https://10.0.0.1/r/a.json"] })) };
    expect((await problem(planPart(dir, LINK, "part", { get }))).problem).toBe("link");
  });
});

describe("planPart", () => {
  it("plans files, packages and styles with the parts it builds on, and writes nothing", async () => {
    const before = readdirSync(dir, { recursive: true }).sort();
    const { get, asked } = site({
      [`${SITE}/part.json`]: part({
        dependencies: ["motion", "cobe@^0.6.4"],
        devDependencies: ["@types/cobe"],
        registryDependencies: ["button", `${SITE}/glow.json`],
        files: [
          file(
            'import { cva } from "class-variance-authority";\nimport { Button } from "@/registry/acme/ui/button";\nimport { Glow } from "@/registry/acme/glow";\nimport { cn } from "@/lib/utils";\nimport { useOne } from "./use-one";\n',
          ),
          { path: "registry/acme/use-one.ts", type: "registry:hook", content: "export const useOne = () => 1;\n" },
        ],
        cssVars: { theme: { "animate-glow": "glow 2s infinite" }, light: { primary: "#000", halo: "240 5.9% 10%" }, dark: { halo: "#fff" } },
        css: { "@keyframes glow": { "0%, 50%": { opacity: 0 }, to: { opacity: "1" } } },
      }),
      // It names the part that asked for it: a circle ends.
      [`${SITE}/glow.json`]: {
        name: "glow",
        type: "registry:component",
        registryDependencies: [LINK.replace("{name}", "part")],
        files: [{ path: "glow.tsx", type: "registry:component", content: "export const Glow = 1;\n" }],
      },
      [`${SHADCN}/button.json`]: {
        name: "button",
        type: "registry:ui",
        dependencies: ["radix-ui"],
        files: [{ path: "registry/new-york-v4/ui/button.tsx", type: "registry:ui", content: "export const Button = 1;\n" }],
      },
    });
    const result = await planPart(dir, LINK, "part", { get });
    expect(result).toMatchObject({
      name: "part",
      title: "Part",
      parts: ["utils", "button", "glow", "part"],
      reused: [],
      packages: ["radix-ui", "cobe@^0.6.4", "class-variance-authority", "cn"],
      devPackages: ["@types/cobe"],
      kept: ["--primary"],
    });
    expect(result.files.map((f) => [f.part, f.path])).toEqual([
      ["button", "src/components/ui/button.tsx"],
      ["glow", "src/components/glow.tsx"],
      ["part", "src/components/ui/part.tsx"],
      ["part", "src/hooks/use-one.ts"],
      ["utils", "src/lib/utils.ts"],
    ]);
    expect(result.files[2]!.content).toBe(
      'import { cva } from "class-variance-authority";\nimport { Button } from "@/components/ui/button";\nimport { Glow } from "@/components/glow";\nimport { cn } from "@/lib/utils";\nimport { useOne } from "../../hooks/use-one";\n',
    );
    expect(result.styles).toEqual({
      file: "src/index.css",
      css: [
        "@theme inline {\n  --animate-glow: glow 2s infinite;\n  --color-primary: var(--primary);\n  --color-halo: var(--halo);\n}",
        ":root {\n  --halo: hsl(240 5.9% 10%);\n}",
        ".dark {\n  --halo: #fff;\n}",
        "@keyframes glow {\n  0%, 50% {\n    opacity: 0;\n  }\n  to {\n    opacity: 1;\n  }\n}\n",
      ].join("\n"),
    });
    expect(asked).toHaveLength(3);
    expect(readdirSync(dir, { recursive: true }).sort()).toEqual(before);
  });

  it("uses what the project has: its button isn't even looked up, and no file is planned over one that is there", async () => {
    put("src/components/ui/button/index.tsx", "export const Button = 1;\n");
    put("src/components/ui/Chip.jsx", "export const Chip = 1;\n");
    const chip = { name: "chip", type: "registry:ui", dependencies: ["left-pad"], css: { body: { color: "red" } }, files: [file("", { path: "chip.tsx" })] };
    const { get, asked } = site({ [`${SITE}/part.json`]: part({ registryDependencies: ["button", `${SITE}/chip.json`] }), [`${SITE}/chip.json`]: chip });
    const result = await planPart(dir, LINK, "part", { get });
    expect(result).toMatchObject({ parts: ["part"], reused: ["button", "chip"], packages: [], styles: null });
    expect(result.files.map((f) => f.path)).toEqual(["src/components/ui/part.tsx"]);
    expect(asked).toEqual([`${SITE}/part.json`, `${SITE}/chip.json`]);

    put("src/components/ui/part.tsx", "mine");
    expect(await plan(part())).toMatchObject({ parts: [], reused: ["part"], files: [] });
    const two = await plan(part({ files: [file(), file("export const two = 2;\n", { path: "two.ts" })] }));
    expect(two).toMatchObject({ reused: ["src/components/ui/part.tsx"], files: [{ path: "src/components/ui/two.ts" }] });
  });

  it("brings the colors of shadcn/ui that its code is drawn with and the project lacks", async () => {
    const colored = file('const a = "bg-primary/90 dark:text-muted-foreground my-border-card";\nconst b = "rounded-[calc(var(--radius)-2px)]";\n');
    expect((await plan(part({ files: [colored] }))).styles?.css).toBe(
      [
        "@theme inline {\n  --color-primary: var(--primary);\n  --color-muted-foreground: var(--muted-foreground);\n}",
        ":root {\n  --radius: 0.625rem;\n  --muted-foreground: oklch(0.556 0 0);\n}",
        ".dark {\n  --muted-foreground: oklch(0.708 0 0);\n}\n",
      ].join("\n"),
    );
    // Without Tailwind's stylesheet there is no place for them, and that alone is no reason to refuse.
    put("src/index.css", "@tailwind base;\n");
    expect((await plan(part({ files: [colored] }))).styles).toBe(null);
  });

  it("says where each file came from", async () => {
    const result = await plan(part({ files: [file('import { cn } from "@/lib/utils";\n')] }));
    expect(result.origins).toEqual({ "src/components/ui/part.tsx": `${SITE}/part.json` });
  });

  it("follows the project's own folders, style and package.json imports", async () => {
    put(
      "components.json",
      JSON.stringify({ style: "base-nova", aliases: { components: "#parts", ui: "#parts/ui", lib: "#lib", utils: "#lib/cn", hooks: "#hooks" } }),
    );
    put("package.json", JSON.stringify({ imports: { "#parts/*": "./src/parts/*.tsx", "#lib/*": "./src/lib/*.ts" } }));
    put("tsconfig.json", "{}");
    put("src/lib/cn.ts", "export const cn = 1;\n");
    const icon =
      'import { IconPlaceholder } from "@/app/(create)/components/icon-placeholder"\nconst a = <IconPlaceholder\n  lucide="XIcon"\n  tabler="IconX"\n  className="size-4"\n/>\n';
    const result = await plan(
      part({ registryDependencies: ["close"], files: [file('import { cn } from "@/lib/utils";\nimport { Close } from "@/components/ui/close";\n')] }),
      {
        "https://ui.shadcn.com/r/styles/base-nova/close.json": { name: "close", type: "registry:ui", files: [file(icon, { path: "ui/close.tsx" })] },
      },
    );
    expect(result.files).toEqual([
      { part: "close", path: "src/parts/ui/close.tsx", content: 'import { XIcon } from "lucide-react"\nconst a = <XIcon\n  className="size-4"\n/>\n' },
      { part: "part", path: "src/parts/ui/part.tsx", content: 'import { cn } from "../../lib/cn";\nimport { Close } from "./close";\n' },
    ]);
    expect(result.packages).toEqual(["lucide-react"]);
  });

  it("finds a part by a library's short name: the project's settings first, then the shared list", async () => {
    const other = (name: string) => ({ name, type: "registry:ui", files: [file("export {};\n", { path: `${name}.tsx` })] });
    const pages = {
      "https://ui.shadcn.com/r/registries.json": [{ name: "@acme", url: "https://acme.example/{name}" }],
      "https://acme.example/one": other("one"),
      "https://own.example/two.json": other("two"),
      [`${SITE}/three.json`]: other("three"),
    };
    put(
      "components.json",
      JSON.stringify({
        registries: { "@own": "https://own.example/{name}.json", "@paid": { url: "https://paid.example/{name}", headers: { a: "${KEY}", b: "${TEAM}" } } },
      }),
    );
    // "three" isn't one of shadcn/ui's, so it is the library's own.
    expect((await plan(part({ registryDependencies: ["@acme/one", "@own/two", "three"] }), pages)).parts).toEqual(["one", "two", "three", "part"]);
    expect((await problem(plan(part({ registryDependencies: ["@paid/x"] }), pages))).message).toMatch(/can't sign in there/);
    expect((await problem(plan(part({ registryDependencies: ["@nobody/x"] }), pages))).message).toMatch(/doesn't know that library/);
    expect((await problem(plan(part({ registryDependencies: ["gone"] }), pages))).message).toBe(
      "Part builds on gone, and parts.example has no part called gone.",
    );
  });

  const target = (to: string) => part({ files: [file("x", { target: to, type: "registry:file" })] });
  const OUTSIDE = /outside your component, lib and hook folders/;
  const SETTINGS = /a settings file/;
  const PACKAGES = /in a folder for installed packages/;
  it.each<[string, object, RegExp]>([
    ["a path that climbs out", target("components/../../../.bashrc"), OUTSIDE],
    ["a placeholder that climbs out", target("@ui/../../x.tsx"), OUTSIDE],
    ["a source path that climbs out", part({ files: [file("x", { path: "../../ui/x.tsx" })] }), OUTSIDE],
    ["backslashes", target("components\\..\\x.tsx"), OUTSIDE],
    ["an absolute path", target("/etc/passwd"), OUTSIDE],
    ["a page", target("app/login/page.tsx"), OUTSIDE],
    ["the project's root", target("~/vite.config.ts"), OUTSIDE],
    ["a folder that only starts like ours", target("components-old/x.tsx"), OUTSIDE],
    ["a file without a place", part({ files: [file("x", { type: "registry:file" })] }), OUTSIDE],
    [".env", target("components/.env"), SETTINGS],
    [".env.local", target("lib/.env.local"), SETTINGS],
    ["a hidden folder", target("lib/.git/x.ts"), SETTINGS],
    ["package.json", target("lib/package.json"), SETTINGS],
    ["a config", target("lib/vite.config.ts"), SETTINGS],
    ["a package in a target", target("lib/node_modules/react/index.js"), PACKAGES],
    ["a package in other capitals", target("@ui/x/Node_Modules/react/index.js"), PACKAGES],
    ["a package in a source path", part({ files: [file("x", { path: "registry/ui/NODE_MODULES/react/index.js" })] }), PACKAGES],
    ["a package in a source path that has a target", part({ files: [file("x", { path: "node_modules/react/index.js", target: "lib/x.js" })] }), PACKAGES],
    ["a script", target("lib/run.sh"), /isn't code or styles/],
    ["a name Windows keeps", target("lib/con.ts"), /name Inspa can't use/],
    ["a name with a stream", target("lib/a:b.ts"), /name Inspa can't use/],
    ["no code", part({ files: [{ path: "a.tsx", type: "registry:ui" }] }), /left out the code/],
    ["no files", part({ files: [] }), /no files/],
    ["environment variables", part({ envVars: { KEY: "1" } }), /environment variables/],
    ["a base", part({ type: "registry:base" }), /whole app/],
    ["a style", part({ type: "registry:style" }), /whole app/],
    ["a font", part({ type: "registry:font" }), /whole app/],
    ["a package from git", part({ dependencies: ["git+ssh://x/y"] }), /isn't a package from npm/],
    ["an option for the package manager", part({ dependencies: ["--global"] }), /isn't a package from npm/],
    ["another package under a name", part({ dependencies: ["react-x@npm:evil"] }), /isn't a package from npm/],
    ["Next.js", part({ files: [file('import Image from "next/image";')] }), /made for Next\.js/],
    ["code from the web", part({ files: [file('import x from "https://evil.example/x.js";')] }), /doesn't bring/],
    ["an import that leads nowhere", part({ files: [file('import x from "@/data/x";')] }), /needs @\/data\/x/],
    ["a file beside it that isn't there", part({ files: [file('import x from "./x";')] }), /needs \.\/x/],
    ["a part on this computer", part({ registryDependencies: ["./x.json"] }), /can't tell where that is/],
    ["a part from GitHub", part({ registryDependencies: ["a/b/c"] }), /can't tell where that is/],
    ["two different files in one place", part({ files: [file("1"), file("2")] }), /different src\/components\/ui\/part\.tsx/],
  ])("refuses %s", async (_, item, message) => {
    expect((await problem(plan(item))).message).toMatch(message);
  });

  it("refuses the same in a part it builds on", async () => {
    const pages = { [`${SITE}/b.json`]: { name: "b", title: "B", type: "registry:ui", envVars: { KEY: "" }, files: [] } };
    expect((await problem(plan(part({ registryDependencies: [`${SITE}/b.json`] }), pages))).message).toBe(
      "Inspa can't add B. It needs environment variables, and Inspa doesn't write those.",
    );
  });

  it("refuses a folder that is a link out of the project, and a page in Next.js's folder", async () => {
    const other = mkdtempSync(path.join(tmpdir(), "inspa-registry-other-"));
    symlinkSync(other, at("src/hooks"), "junction");
    expect((await problem(plan(part({ files: [file("x", { type: "registry:hook", path: "use-x.ts" })] })))).message).toMatch(OUTSIDE);
    rmSync(other, { recursive: true });

    put("components.json", JSON.stringify({ aliases: { components: "@/app/components" } }));
    expect((await problem(plan(part({ files: [file("x", { type: "registry:component", path: "route.ts" })] })))).message).toMatch(/add a page of its own/);
  });

  it.each([
    ...["sitemap.ts", "robots.ts", "manifest.ts", "manifest.json", "icon.tsx", "icon.svg", "icon1.tsx", "Icon2.svg"],
    ...["apple-icon.tsx", "apple-icon3.tsx", "opengraph-image.tsx", "opengraph-image1.tsx", "twitter-image.jsx"],
  ])("refuses %s in Next.js's folder, where it makes an address, and not elsewhere", async (name) => {
    const item = part({ files: [file("x", { type: "registry:component", path: name })] });
    expect((await plan(item)).files[0]!.path).toBe(`src/components/${name}`);
    put("components.json", JSON.stringify({ aliases: { components: "@/app/components" } }));
    expect((await problem(plan(item))).message).toMatch(/add a page of its own/);
  });

  it("plans a part with a name that only starts like an address of Next.js", async () => {
    put("components.json", JSON.stringify({ aliases: { components: "@/app/components" } }));
    const names = ["icon-button.tsx", "icons.tsx", "manifest-list.json"];
    const result = await plan(part({ files: names.map((path) => file("x", { type: "registry:component", path })) }));
    expect(result.files.map((f) => f.path)).toEqual(names.map((n) => `src/app/components/${n}`));
  });

  it.each([
    ["data.js", "data.json"],
    ["data.ts", "Data.mjs"],
    ["data.tsx", "data.mts"],
    ["data.js", "data.cjs"],
    ["data.js", "data.cts"],
    ["data.js", "data/index.mjs"],
    ["data/index.js", "data.json"],
    // Some tools look for .json before .jsx or .ts, and all of them before a folder.
    ["data.json", "data.jsx"],
    ["data.json", "data.ts"],
    ["data.json", "data.mjs"],
    ["data.json", "data.cjs"],
    ["data.json", "data/index.ts"],
  ])("plans no lib/%s beside the project's lib/%s, which `./data` may mean", async (planned, there) => {
    put(`src/lib/${there}`, "{}");
    const result = await plan(part({ files: [file("1", { target: `lib/${planned}` }), file("2", { target: "lib/other.ts" })] }));
    expect(result).toMatchObject({ reused: [`src/lib/${there}`], files: [{ path: "src/lib/other.ts" }] });
  });

  it("plans a stylesheet or a picture beside code with the same name", async () => {
    put("src/lib/data.ts", "");
    const result = await plan(part({ files: [file("", { target: "lib/data.css" }), file("", { target: "lib/data.svg" })] }));
    expect(result.files.map((f) => f.path)).toEqual(["src/lib/data.css", "src/lib/data.svg"]);
  });

  // Each took from 10 seconds to many minutes, in one go that no time limit can end.
  const css = (content: string) => part({ files: [file("x"), file(content, { path: "part.css" })] });
  const many = (n: number, one: (i: number) => string) => Array.from({ length: n }, (_, i) => one(i)).join("");
  it.each<[string, () => object]>([
    ["spaces in an icon", () => part({ files: [file(`<IconPlaceholder lucide="X"${" ".repeat(1e6)}/>`)] })],
    ["question marks in an import", () => part({ files: [file(`import "./part${"?".repeat(1e6)}\u2028"`)] })],
    ["steps up in an import", () => part({ files: [file(`import "./${"../".repeat(3e5)}"`)] })],
    ["a long path", () => part({ files: [file('import "./part";'.repeat(4e4), { path: `${"a/".repeat(1e6)}part.tsx`, target: "components/ui/other.tsx" })] })],
    ["imports", () => part({ files: [file('import "@/ui/part";'.repeat(4e4) + " ".repeat(2e5))] })],
    [
      "imports in many files",
      () => part({ files: Array.from({ length: 4 }, (_, i) => file('import "@/ui/part0";'.repeat(4e4), { path: `registry/acme/part${i}.tsx` })) }),
    ],
    ["brackets in styles", () => css("(".repeat(1e6))],
    ["brackets in a value", () => part({ cssVars: { light: { a: "(".repeat(1e6) } } })],
    ["values for one name", () => css(`:root{${many(8e4, (i) => `--a:${i};`)}}`)],
    ["animations in comments", () => css("/*@keyframes a{*/".repeat(5e4))],
    [
      "classes",
      () =>
        part({
          files: [
            file("z ".repeat(5e5)),
            file(
              many(6e4, (i) => `.q${i}{top:0}`),
              { path: "part.css" },
            ),
          ],
        }),
    ],
  ])(
    "isn't held up by %s",
    async (_, item) => {
      const page = item();
      // The processor's time, not the clock's: on a busy machine the clock also counts the time other programs take.
      const start = process.cpuUsage();
      await plan(page).catch((e: unknown) => expect(e).toBeInstanceOf(RegistryError));
      const { user, system } = process.cpuUsage(start);
      expect((user + system) / 1000).toBeLessThan(5000);
    },
    120_000,
  );

  it("changes imports in the order they stand", async () => {
    const result = await plan(part({ files: [file('declare module "@/ui/part" {}\nimport "@/registry/acme/part";\nexport {};\n')] }));
    expect(result.files[0]!.content).toBe('declare module "@/components/ui/part" {}\nimport "@/components/ui/part";\nexport {};\n');
  });

  it("stops at a limit of parts", async () => {
    const get: RegistryGet = async (url) => {
      const n = Number(/(\d+)\.json$/.exec(url.href)?.[1] ?? 0);
      return { status: 200, type: "", body: JSON.stringify(part({ registryDependencies: [`${SITE}/p${n + 1}.json`] })) };
    };
    expect((await problem(planPart(dir, LINK, "part", { get }))).problem).toBe("too-big");
  });

  it("refuses a list of too many files before it looks at any of them", async () => {
    const listed = (count: number, more: object = {}) =>
      part({ files: Array.from({ length: count }, (_, i) => ({ path: `f${i}.tsx`, type: "registry:ui", content: `export const F${i} = 1;\n`, ...more })) });
    expect((await plan(listed(REGISTRY_LIMITS.files))).files).toHaveLength(REGISTRY_LIMITS.files);
    // None of these files has code. Looking at the first one would end in another refusal.
    const e = await problem(plan(listed(REGISTRY_LIMITS.files + 1, { content: undefined })));
    expect([e.problem, e.message]).toEqual(["too-big", "Part brings more files than Inspa adds at once."]);
  });

  it("needs Tailwind's stylesheet only when there are styles for it", async () => {
    rmSync(at("src/index.css"));
    expect((await plan(part())).styles).toBeNull();
    expect((await problem(plan(part({ cssVars: { light: { halo: "red" } } })))).message).toMatch(/this project has none/);
    expect(existsSync(at("src/index.css"))).toBe(false);
  });
});
