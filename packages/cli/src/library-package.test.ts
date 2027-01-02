import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { libraryGroups, libraryParts, libraryRules, packageComponents, parsePackageInput, readLibrarySettings } from "@inspa/core";
import { addLibrary, type Runner } from "./library-add.js";
import { findPackage, reactFits } from "./library-package.js";

/** A stand-in registry: what `npm view` asks it for, and nothing else. */
const PACKAGES: Record<string, Record<string, unknown>> = {
  "@acme/ui": { version: "2.1.0", description: "Acme's parts", license: "MIT", peerDependencies: { react: "^18.0.0 || ^19.0.0" } },
  "old-kit": { version: "1.0.0", peerDependencies: { react: "^16.0.0" } },
  "windy-kit": { version: "1.0.0", peerDependencies: { react: ">=18", tailwindcss: "^4.0.0" } },
  "left-pad": { version: "1.3.0", description: "Pads a string" },
  "react-tool": { version: "1.0.0", peerDependencies: { react: ">=18" } },
};
let registry: Server;
let url = "";
let dir = "";
const at = (f: string) => path.join(dir, f);
const put = (f: string, text: string) => {
  mkdirSync(path.dirname(at(f)), { recursive: true });
  writeFileSync(at(f), text);
};

beforeAll(async () => {
  registry = createServer((req, res) => {
    const name = decodeURIComponent((req.url ?? "").slice(1).split("?")[0]!);
    const found = PACKAGES[name];
    res.writeHead(found ? 200 : 404, { "content-type": "application/json" });
    const version = found?.version as string;
    res.end(JSON.stringify(found ? { name, "dist-tags": { latest: version }, versions: { [version]: { name, ...found } } } : { error: "Not found" }));
  });
  await new Promise<void>((done) => registry.listen(0, "127.0.0.1", done));
  url = `http://127.0.0.1:${(registry.address() as AddressInfo).port}/`;
});
afterAll(() => registry.close());

const PKG = JSON.stringify({ name: "app", dependencies: { react: "^19.1.0" } });
beforeEach(() => {
  if (dir) rmSync(dir, { recursive: true, force: true });
  dir = mkdtempSync(path.join(tmpdir(), "inspa-library-package-"));
  put("package.json", PKG);
  put("package-lock.json", "{}");
  // The project's own .npmrc names the registry, as a company's does.
  put(".npmrc", `registry=${url}\ncache=${at(".cache")}\n`);
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));

/** Installs the stand-in `name`: its package.json and types, as a package manager would leave them. */
function installs(name: string, types: string): Runner {
  return async (cmd) => {
    if ("bin" in cmd) return "not expected";
    put(`node_modules/${name}/package.json`, JSON.stringify({ name, version: "2.1.0", types: "index.d.ts" }));
    put(`node_modules/${name}/index.d.ts`, types);
    return null;
  };
}

const TYPES = `
export declare function Button(props: { children?: string; tone?: "a" | "b" }): null;
export declare function Chart(props: { data: number[] }): null;
export declare const Badge: (props: {}) => null;
export declare function useThing(): void;
export declare function ThemeProvider(props: {}): null;
export declare const SIZES: string[];
export declare function Format(value: number): string;
export interface ButtonProps { tone?: string }
`;

describe("what names a package", () => {
  it.each([
    ["@acme/ui", "@acme/ui"],
    ["antd@5.2.0", "antd@5.2.0"],
    ["npm install @acme/ui", "@acme/ui"],
    ["pnpm add -D antd react-dom", "antd"],
    ["yarn add @acme/ui@next", "@acme/ui@next"],
    ["https://www.npmjs.com/package/@acme/ui", "@acme/ui"],
    ["npmjs.com/package/antd/v/5.2.0?activeTab=readme", "antd@5.2.0"],
  ])("%s", (input, spec) => expect(parsePackageInput(input)?.spec).toBe(spec));

  it.each(["", "a button", "--registry=http://x", "npm install -g", "https://example.com/antd", "../ui", "antd@$(id)"])("refuses %j", (input) =>
    expect(parsePackageInput(input)).toBeNull(),
  );

  it.each([
    ["^18.0.0 || ^19.0.0", 19, true],
    [">=16.8", 19, true],
    ["^16.0.0", 19, false],
    [">=17 <19", 19, false],
    ["16.8.0 - 18", 18, true],
    ["*", 19, true],
  ])("React %s with %i", (range, major, fits) => expect(reactFits(range, major)).toBe(fits));
});

describe("looking a package up", () => {
  it("asks the registry the project's .npmrc names", async () => {
    expect(await findPackage(dir, "npm i @acme/ui")).toMatchObject({
      name: "@acme/ui",
      version: "2.1.0",
      description: "Acme's parts",
      license: "MIT",
      needs: ["react ^18.0.0 || ^19.0.0"],
      inUse: false,
    });
  }, 30_000);

  it.each([
    ["old-kit", "old-kit needs React ^16.0.0. This project has 19."],
    ["windy-kit", "windy-kit needs Tailwind, which this project doesn't use."],
    ["left-pad", "left-pad isn't a React library."],
  ])("says why %s can't be added", async (name, why) => expect((await findPackage(dir, name)).blocked).toBe(why), 30_000);

  it("says so when there is no such package", async () => {
    await expect(findPackage(dir, "no-such-kit")).rejects.toThrow("There is no package called no-such-kit");
  }, 30_000);
});

describe("adding a package", () => {
  it("installs it, keeps it, uses it for new pages and shows its parts before a page has one", async () => {
    await addLibrary(dir, "@acme/ui", installs("@acme/ui", TYPES));
    expect(readLibrarySettings(dir)).toMatchObject({ added: ["@acme/ui"], newScreens: "@acme/ui" });
    expect(libraryRules(dir)).toContain('imported from "@acme/ui"');
    expect(packageComponents(dir, "@acme/ui")).toEqual([
      { name: "Badge", takesChildren: false, needsProps: false },
      { name: "Button", takesChildren: true, needsProps: false },
      { name: "Chart", takesChildren: false, needsProps: true },
    ]);
    const parts = libraryParts(dir);
    expect(parts.map((p) => [p.name, p.library, p.uses, p.snippet?.jsx, !!p.example])).toEqual([
      ["Badge", "@acme/ui", 0, "<Badge />", true],
      ["Button", "@acme/ui", 0, "<Button>Button</Button>", true],
      ["Chart", "@acme/ui", 0, "<Chart />", false],
    ]);
    expect(libraryGroups(dir, parts).map((g) => g.id)).toEqual(["@acme/ui"]);
  }, 60_000);

  it.each([
    ["one without components", installs("react-tool", "export declare function useThing(): void;"), "react-tool isn't a React library"],
    ["a failed install", (async () => "No network.") as Runner, "Couldn't add react-tool. No network."],
  ])(
    "changes nothing after %s",
    async (_, run, why) => {
      await expect(addLibrary(dir, "react-tool", run)).rejects.toThrow(why);
      expect(readFileSync(at("package.json"), "utf8")).toBe(PKG);
      expect(existsSync(at("inspa/library.json"))).toBe(false);
    },
    60_000,
  );

  it("installs nothing it refused", async () => {
    let ran = false;
    await expect(addLibrary(dir, "left-pad", async () => ((ran = true), null))).rejects.toThrow("isn't a React library");
    expect(ran).toBe(false);
  }, 30_000);
});
