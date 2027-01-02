import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { readLibrarySettings } from "@inspa/core";
import { addLibrary, addParts, installPackages, noScriptsEnv, type Runner, withShadcnLines, withShadcnStyles } from "./library-add.js";
import { notePartPackages } from "./part-packages.js";

let dir: string;
const at = (f: string) => path.join(dir, f);
const read = (f: string) => readFileSync(at(f), "utf8");
const PKG = { name: "app", dependencies: { react: "^18.3.1", tailwindcss: "^4.0.0" } };
const CSS = `@import "tailwindcss";\n\n:root {\n  --primary: hotpink;\n}\n`;

beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), "inspa-library-add-"));
  mkdirSync(at("src"));
  writeFileSync(at("package.json"), JSON.stringify(PKG));
  writeFileSync(at("package-lock.json"), "{}");
  writeFileSync(at("src/index.css"), CSS);
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

/** A package manager that only writes down what it was asked. */
function fake(fail?: "install" | "command") {
  const asked: string[] = [];
  const run: Runner = async (cmd) => {
    if ("bin" in cmd) {
      asked.push(cmd.args.join(" "));
      mkdirSync(at("src/components/ui"), { recursive: true });
      writeFileSync(at("src/components/ui/button.tsx"), "export const Button = () => null;\n");
      return fail === "command" ? "The registry didn't answer." : null;
    }
    asked.push(`${cmd.pm.name} ${cmd.packages.join(" ")}`);
    writeFileSync(at("package-lock.json"), '{"changed":true}');
    return fail === "install" ? "No network." : null;
  };
  return { asked, run };
}

describe("adding a library", () => {
  it("installs what its guide says and makes it what new screens use", async () => {
    const { asked, run } = fake();
    await addLibrary(dir, "mui", run);
    expect(asked).toEqual(["npm @mui/material @emotion/react @emotion/styled"]);
    expect(JSON.parse(read("package.json")).overrides).toEqual({ "react-is": "^18.3.1" });
    expect(readLibrarySettings(dir).newScreens).toBe("mui");
  });

  it("copies shadcn/ui's parts in and keeps the project's own colors", async () => {
    const { asked, run } = fake();
    await addLibrary(dir, "shadcn", run);
    expect(asked[1]).toMatch(/^add button card .* --yes$/);
    expect(JSON.parse(read("components.json")).tailwind.css).toBe("src/index.css");
    const css = read("src/index.css");
    expect(css).toContain("--color-primary: var(--primary);");
    expect(css.match(/--primary:/g)).toHaveLength(1);
    expect(css).not.toContain("@layer base");
  });

  it.each(["install", "command"] as const)("puts every file back when the %s fails", async (at_) => {
    const { run } = fake(at_);
    await expect(addLibrary(dir, "shadcn", run)).rejects.toThrow("Nothing was changed.");
    expect(read("package.json")).toBe(JSON.stringify(PKG));
    expect(read("package-lock.json")).toBe("{}");
    expect(read("src/index.css")).toBe(CSS);
    for (const f of ["components.json", "src/lib/utils.ts", "src/components/ui/button.tsx"]) expect(() => read(f)).toThrow();
    expect(readLibrarySettings(dir).newScreens).toBeUndefined();
  });

  it("refuses shadcn/ui without Tailwind, and one it doesn't know", async () => {
    rmSync(at("src/index.css"));
    await expect(addLibrary(dir, "shadcn", fake().run)).rejects.toThrow("needs the stylesheet that loads Tailwind");
    await expect(addLibrary(dir, "a library", fake().run)).rejects.toThrow("Inspa can't add that library");
  });
});

describe("adding more of shadcn/ui", () => {
  const own = "export const Button = () => <b>mine</b>;\n";
  beforeEach(() => {
    writeFileSync(at("components.json"), JSON.stringify({ aliases: { ui: "@/components/ui", lib: "@/lib" } }));
    writeFileSync(at("tsconfig.json"), JSON.stringify({ compilerOptions: { paths: { "@/*": ["./src/*"] } } }));
    mkdirSync(at("src/components/ui"), { recursive: true });
    writeFileSync(at("src/components/ui/button.tsx"), own);
  });
  /** Its tool: writes the part, and over the button it builds on. */
  const tool =
    (fail: string | null = null): Runner =>
    async () => {
      writeFileSync(at("src/components/ui/pagination.tsx"), "export const Pagination = () => null;\n");
      writeFileSync(at("src/components/ui/button.tsx"), "export const Button = () => null;\n");
      writeFileSync(at("package.json"), "{}");
      return fail;
    };

  it("brings the new part and leaves the project's own as they were", async () => {
    expect(await addParts(dir, ["pagination"], tool())).toEqual(["src/components/ui/pagination.tsx", "package.json"]);
    expect(read("src/components/ui/button.tsx")).toBe(own);
  });

  it("puts everything back when it fails", async () => {
    await expect(addParts(dir, ["pagination"], tool("No network."))).rejects.toThrow("Nothing was changed.");
    expect(existsSync(at("src/components/ui/pagination.tsx"))).toBe(false);
    expect(read("src/components/ui/button.tsx")).toBe(own);
    expect(read("package.json")).toBe(JSON.stringify(PKG));
  });
});

describe("in a project that lists a package of a part", () => {
  /** What each command was told about install scripts. */
  const told = (then: Runner) => {
    const off: unknown[] = [];
    const run: Runner = async (cmd) => {
      off.push("bin" in cmd ? cmd.env?.npm_config_ignore_scripts === "true" : !!cmd.noScripts);
      return then(cmd);
    };
    return { off, run };
  };

  it.each([true, false])("runs no install scripts, and does in another one (%s)", async (lists) => {
    if (lists) await notePartPackages(dir, ["tailwindcss"]);
    const mui = told(fake().run);
    await addLibrary(dir, "mui", mui.run);
    expect(mui.off).toEqual([lists]);
    const shadcn = told(fake().run);
    await addLibrary(dir, "shadcn", shadcn.run);
    expect(shadcn.off).toEqual([lists, lists]);
    writeFileSync(at("tsconfig.json"), JSON.stringify({ compilerOptions: { paths: { "@/*": ["./src/*"] } } }));
    const part = told(async () => (writeFileSync(at("src/components/ui/pagination.tsx"), ""), null));
    await addParts(dir, ["pagination"], part.run);
    expect(part.off).toEqual([lists]);
  });

  it("says it to a tool in the words of the package manager that the tool starts", () => {
    const env = (name: string, version: string | null) => noScriptsEnv({ name, version: null } as Parameters<typeof noScriptsEnv>[0], version);
    const all = { npm_config_ignore_scripts: "true" };
    for (const name of ["npm", "pnpm", "bun"]) expect(env(name, "10.0.0")).toEqual(all);
    for (const old of ["1.22.22", null]) expect(env("yarn", old)).toEqual({ ...all, YARN_IGNORE_SCRIPTS: "true" });
    // Yarn 2 and newer stop at a setting they don't know.
    expect(env("yarn", "4.6.0")).toEqual({ ...all, YARN_ENABLE_SCRIPTS: "false" });
  });
});

describe("withShadcnStyles", () => {
  it("puts its imports with the others and changes nothing that is there", () => {
    const out = withShadcnStyles(CSS);
    expect(out.indexOf("tw-animate-css")).toBeLessThan(out.indexOf(":root"));
    expect(out).toContain("--primary: hotpink;");
    expect(withShadcnStyles(out)).not.toMatch(/tw-animate-css[\s\S]*tw-animate-css/);
  });

  it("gives plain lines the library's color only in a project Inspa starts", async () => {
    expect(withShadcnLines(withShadcnLines(CSS)).match(/@apply border-border/g)).toHaveLength(1);
    await addLibrary(dir, "shadcn", fake().run);
    expect(readFileSync(at("src/index.css"), "utf8")).not.toContain("@apply border-border");
    rmSync(at("components.json"), { force: true });
    await addLibrary(dir, "shadcn", fake().run, { fresh: true });
    expect(readFileSync(at("src/index.css"), "utf8")).toContain("@apply border-border");
  });
});

it("restarts the running app on the packages it installed, and leaves it alone when that fails", async () => {
  const old = new Date(2020, 0, 1);
  writeFileSync(at("vite.config.ts"), "export default {};\n");
  utimesSync(at("vite.config.ts"), old, old);
  mkdirSync(at("node_modules/.vite/deps"), { recursive: true });
  expect(await installPackages(dir, async () => "offline")).toBe("offline");
  expect(existsSync(at("node_modules/.vite"))).toBe(true);
  expect(await installPackages(dir, async () => null)).toBe(null);
  expect(existsSync(at("node_modules/.vite"))).toBe(false);
  expect(statSync(at("vite.config.ts")).mtimeMs).toBeGreaterThan(old.getTime());
});
