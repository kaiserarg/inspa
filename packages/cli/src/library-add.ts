/**
 * Adding a well-known library to a project: exactly what its own documentation asks for, and nothing that changes a
 * page that is there already. The parts of a library that restyle the whole app (its reset, its base styles) are left
 * out or go round new screens only (core `DESIGN_LIBRARIES` `setup`), which is what agents are told.
 *
 * Everything written is put back when a step fails, so a project is never left half set up.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync } from "node:fs";
import path from "node:path";
import { type DesignLibrary, libraryById, parsePackageInput, readLibrarySettings, resolveDraftImport, shadcnFolder, writeLibrarySettings } from "@inspa/core";
import { runInstall } from "./launcher/install.js";
import { runsNoScripts } from "./part-packages.js";
import { findPackage, hasComponents, missingPeers } from "./library-package.js";
import { type DetectedPackageManager, detectPackageManager, ensurePackageManager, MANAGER_NAMES, spawnLines } from "./launcher/package-manager.js";

/** What shadcn/ui's documentation installs before its parts are copied in, and what the `base-nova` style they come in is built on. */
const SHADCN_PACKAGES = ["@base-ui/react", "shadcn", "class-variance-authority", "cn", "lucide-react", "tw-animate-css"];
/** The parts copied in to start with; the rest are one `shadcn add` away. */
const SHADCN_PARTS = ["button", "card", "input", "label", "badge", "dialog", "select", "table", "tabs"];

export class LibraryAddError extends Error {}

export interface PackageInstall {
  pm: DetectedPackageManager;
  packages: string[];
  cwd: string;
  /** Only needed to build the project. */
  dev?: boolean;
  /** No package runs anything of its own while it is installed. */
  noScripts?: boolean;
}

/** Runs a package manager or a project's own command in `cwd`, with `env` on top of the usual one; resolves with why it failed, or null. */
export type Runner = (cmd: PackageInstall | { bin: string; args: string[]; cwd: string; env?: NodeJS.ProcessEnv }) => Promise<string | null>;

export const runTool: Runner = async (cmd) => {
  if ("bin" in cmd) {
    const last: string[] = [];
    const done = await spawnLines(cmd.bin, cmd.args, {
      cwd: cmd.cwd,
      env: { ...process.env, ...cmd.env },
      timeoutMs: 5 * 60_000,
      onLine: (l) => void (l.trim() && last.push(l.trim())),
    }).done;
    return done.code === 0 ? null : (done.spawnError?.message ?? (last.slice(-2).join(" ") || "The installer stopped before it finished."));
  }
  const tool = await ensurePackageManager(cmd.pm.name, { project: cmd.pm });
  if (!tool.ok) return `${MANAGER_NAMES[cmd.pm.name]} isn't on this computer, and Inspa couldn't download it.`;
  const args = [cmd.pm.name === "npm" || !cmd.packages.length ? "install" : "add", ...cmd.packages, ...installFlags(cmd, tool.version)];
  const result = await runInstall({ dir: cmd.cwd, pm: cmd.pm.name, bin: tool.bin, env: tool.env, args, flags: cmd.pm.flags }).result;
  return result.ok ? null : `${result.cause.what} ${result.cause.fix}`;
};

/** The options for {@link PackageInstall}'s `dev` and `noScripts`. `version` is the package manager's that runs. */
export function installFlags({ pm, dev, noScripts }: Pick<PackageInstall, "pm" | "dev" | "noScripts">, version: string | null): string[] {
  // Yarn 2 and newer have no --ignore-scripts.
  const off = isNewYarn(pm, version) ? "--mode=skip-build" : "--ignore-scripts";
  return [...(dev ? [pm.name === "npm" ? "--save-dev" : "-D"] : []), ...(noScripts ? [off] : [])];
}

const isNewYarn = (pm: DetectedPackageManager, version: string | null): boolean => pm.name === "yarn" && Number.parseInt(version ?? pm.version ?? "1", 10) >= 2;

/** The same as `noScripts`, for a tool that starts the package manager itself. Each Yarn has its own, and a new one stops at the old one's. */
export function noScriptsEnv(pm: DetectedPackageManager, version: string | null): Record<string, string> {
  const yarn: Record<string, string> = isNewYarn(pm, version) ? { YARN_ENABLE_SCRIPTS: "false" } : { YARN_IGNORE_SCRIPTS: "true" };
  return { npm_config_ignore_scripts: "true", ...(pm.name === "yarn" ? yarn : {}) };
}

/** Installs what `root`'s package.json lists, after a change to it landed; resolves with why it failed, or null. */
export async function installPackages(root: string, install: Runner = runTool, noScripts = false): Promise<string | null> {
  const why = await install({ pm: detectPackageManager(root), packages: [], cwd: root, ...(noScripts ? { noScripts } : {}) });
  if (!why) restartBundler(root);
  return why;
}

/**
 * The running app still knows the packages where they were (a design shares its project's until its first install), so a
 * page would load two Reacts. Vite and Next restart, on the same address, when their config file is touched.
 * shortcut: an app without a config file, or on another bundler, needs Restart app; use the app control for those.
 */
export function restartBundler(root: string): void {
  rmSync(path.join(root, "node_modules/.vite"), { recursive: true, force: true });
  const now = new Date();
  for (const f of readdirSync(root)) if (/^(vite|next)\.config\.[cm]?[jt]s$/.test(f)) utimesSync(path.join(root, f), now, now);
}

const readJson = (file: string): Record<string, unknown> => JSON.parse(readFileSync(file, "utf8")) as Record<string, unknown>;

/** React 18 and older need Material UI's `react-is` pinned to the same version (its installation page). */
function reactIs(root: string, lib: DesignLibrary): string | null {
  if (lib.id !== "mui") return null;
  const deps = readJson(path.join(root, "package.json")).dependencies as Record<string, string> | undefined;
  const range = deps?.react ?? "";
  const major = Number(/\d+/.exec(range)?.[0] ?? 19);
  return major < 19 ? range : null;
}

/** The stylesheet that loads Tailwind: where shadcn/ui's colors go. */
export function tailwindCss(root: string): string | null {
  const look = (dir: string, depth: number): string | null => {
    let entries;
    try {
      entries = readdirSync(path.join(root, dir), { withFileTypes: true });
    } catch {
      return null;
    }
    for (const e of entries) {
      const rel = path.posix.join(dir, e.name);
      if (e.isFile() && e.name.endsWith(".css") && /@import\s+["']tailwindcss/.test(readFileSync(path.join(root, rel), "utf8"))) return rel;
    }
    for (const e of entries) {
      if (!e.isDirectory() || depth > 4 || e.name === "node_modules" || e.name.startsWith(".") || e.name === "dist") continue;
      const hit = look(path.posix.join(dir, e.name), depth + 1);
      if (hit) return hit;
    }
    return null;
  };
  return look("", 0);
}

/** The colors and corners shadcn/ui's parts are drawn with, as its manual installation lists them: [name, light, dark]. */
const SHADCN_COLORS: ReadonlyArray<readonly [string, string, string]> = [
  ["background", "oklch(1 0 0)", "oklch(0.145 0 0)"],
  ["foreground", "oklch(0.145 0 0)", "oklch(0.985 0 0)"],
  ["card", "oklch(1 0 0)", "oklch(0.205 0 0)"],
  ["card-foreground", "oklch(0.145 0 0)", "oklch(0.985 0 0)"],
  ["popover", "oklch(1 0 0)", "oklch(0.205 0 0)"],
  ["popover-foreground", "oklch(0.145 0 0)", "oklch(0.985 0 0)"],
  ["primary", "oklch(0.205 0 0)", "oklch(0.922 0 0)"],
  ["primary-foreground", "oklch(0.985 0 0)", "oklch(0.205 0 0)"],
  ["secondary", "oklch(0.97 0 0)", "oklch(0.269 0 0)"],
  ["secondary-foreground", "oklch(0.205 0 0)", "oklch(0.985 0 0)"],
  ["muted", "oklch(0.97 0 0)", "oklch(0.269 0 0)"],
  ["muted-foreground", "oklch(0.556 0 0)", "oklch(0.708 0 0)"],
  ["accent", "oklch(0.97 0 0)", "oklch(0.269 0 0)"],
  ["accent-foreground", "oklch(0.205 0 0)", "oklch(0.985 0 0)"],
  ["destructive", "oklch(0.577 0.245 27.325)", "oklch(0.704 0.191 22.216)"],
  ["border", "oklch(0.922 0 0)", "oklch(1 0 0 / 10%)"],
  ["input", "oklch(0.922 0 0)", "oklch(1 0 0 / 15%)"],
  ["ring", "oklch(0.708 0 0)", "oklch(0.556 0 0)"],
];

/**
 * The stylesheet with what shadcn/ui's parts need. A name the project defines already keeps the project's value, so the
 * parts take its colors. The base layer and the `dark` variant of the documentation are left out: both would change
 * pages that are there already.
 */
export function withShadcnStyles(css: string): string {
  const defined = (name: string) => new RegExp(`(^|[\\s{;])--${name}\\s*:`).test(css);
  const add = SHADCN_COLORS.filter(([n]) => !defined(n) && !defined(`color-${n}`));
  const theme = SHADCN_COLORS.filter(([n]) => !defined(`color-${n}`)).map(([n]) => `  --color-${n}: var(--${n});`);
  const imports = ["tw-animate-css", "shadcn/tailwind.css"].filter((i) => !css.includes(`"${i}"`) && !css.includes(`'${i}'`)).map((i) => `@import "${i}";`);
  const at = [...css.matchAll(/^@import[^;]+;[^\S\n]*$/gm)].pop();
  const head = at ? css.slice(0, at.index + at[0].length) : "";
  const block = [
    "",
    "/* shadcn/ui: the colors its parts are drawn with. */",
    ...(theme.length ? ["@theme inline {", ...theme, "}", ""] : []),
    ":root {",
    ...(defined("radius") ? [] : ["  --radius: 0.625rem;"]),
    ...add.map(([n, light]) => `  --${n}: ${light};`),
    "}",
    "",
    ".dark {",
    ...add.map(([n, , dark]) => `  --${n}: ${dark};`),
    "}",
    "",
  ];
  return `${head}${imports.length ? `\n${imports.join("\n")}` : ""}${css.slice(head.length).trimEnd()}\n${block.join("\n")}`;
}

/**
 * shadcn/ui's base rule for lines, for a project Inspa starts: without it a plain `border` is drawn in the text's color,
 * near black. Never added to a project that has pages, because it changes the lines on them.
 */
export function withShadcnLines(css: string): string {
  if (/\bborder-border\b/.test(css)) return css;
  return `${css.trimEnd()}\n\n@layer base {\n  * {\n    @apply border-border outline-ring/50;\n  }\n}\n`;
}

/**
 * The colors of shadcn/ui that `code` is drawn with and the project doesn't define, as CSS, or nothing. Like
 * {@link withShadcnStyles} a name the project defines keeps its value.
 */
export function partColors(code: string, defined: (name: string) => boolean): string {
  const used = new Set<string>();
  const CLASS =
    /(?<![\w-])(?:bg|text|border(?:-[trblxyse])?|divide|ring|ring-offset|inset-ring|outline|fill|stroke|from|via|to|shadow|accent|caret|decoration|placeholder)-([a-z]+(?:-foreground)?)(?![\w-])/g;
  for (const m of code.matchAll(CLASS)) used.add(m[1]!);
  for (const m of code.matchAll(/--(?:color-)?([a-z]+(?:-foreground)?)(?![\w-])/g)) used.add(m[1]!);
  const theme = SHADCN_COLORS.filter(([n]) => used.has(n) && !defined(`color-${n}`));
  const add = theme.filter(([n]) => !defined(n));
  const radius = used.has("radius") && !defined("radius") ? ["  --radius: 0.625rem;"] : [];
  const block = (head: string, lines: string[]) => (lines.length ? `${head} {\n${lines.join("\n")}\n}\n` : "");
  return (
    block(
      "@theme inline",
      theme.map(([n]) => `  --color-${n}: var(--${n});`),
    ) +
    block(":root", [...radius, ...add.map(([n, light]) => `  --${n}: ${light};`)]) +
    block(
      ".dark",
      add.map(([n, , dark]) => `  --${n}: ${dark};`),
    )
  );
}

/** What adding it does here, one plain line each, before anything is done. */
export function addPlan(root: string, lib: DesignLibrary): string[] {
  const pm = MANAGER_NAMES[detectPackageManager(root).name];
  if (lib.id === "shadcn") {
    return [
      `Copies ${SHADCN_PARTS.length} components into src/components/ui`,
      `Installs the packages they need with ${pm}`,
      `Adds its colors to ${tailwindCss(root) ?? "your stylesheet"}, next to yours`,
      "Your existing pages don't change",
    ];
  }
  return [`Installs ${lib.packages.join(", ")} with ${pm}`, "New pages and prototypes use it", "Your existing pages don't change"];
}

/** Copies more of shadcn/ui's parts in with its own tool, which installs what they need. Resolves with the files that are new. */
export async function addParts(root: string, names: readonly string[], runner: Runner = runTool): Promise<string[]> {
  const folder = shadcnFolder(root);
  if (!folder) throw new LibraryAddError("This project has no shadcn/ui yet. Add the library first.");
  const pm = detectPackageManager(root);
  const own = [path.join(root, "package.json"), path.join(root, "components.json"), ...(pm.lockfile ? [pm.lockfile] : []), ...sheetsOf(root)];
  const before = new Map(own.filter(existsSync).map((f) => [f, readFileSync(f)]));
  // The tool stops to ask when a part it builds on was changed here, so it may write over them, and they are put back.
  const list = () => sharedFiles(root, folder);
  const had = new Map(list().map((f) => [f, readFileSync(path.join(root, f))]));
  const npm = await ensurePackageManager("npm");
  const tool = await ensurePackageManager(pm.name, { project: pm });
  const why =
    npm.ok && tool.ok
      ? await runner({
          bin: npm.bin,
          args: ["exec", "--yes", "--", "shadcn@latest", "add", ...names, "--yes", "--overwrite"],
          cwd: root,
          env: { ...tool.env, ...(runsNoScripts(root) ? noScriptsEnv(pm, tool.version) : {}) },
        })
      : `${MANAGER_NAMES[npm.ok ? pm.name : "npm"]} isn't on this computer, and Inspa couldn't download it.`;
  const added = list().filter((f) => !had.has(f));
  for (const [f, was] of had) if (!was.equals(readFileSync(path.join(root, f)))) writeFileSync(path.join(root, f), was);
  if (why || !added.length) {
    for (const [file, was] of before) writeFileSync(file, was);
    for (const f of added) rmSync(path.join(root, f), { force: true });
    throw new LibraryAddError(`Couldn't add ${names.join(", ")}. ${why ?? "The shadcn/ui installer added nothing."} Nothing was changed.`);
  }
  restartBundler(root);
  return [...added, "package.json"];
}

/** The files shadcn/ui's tool may write: its parts, and the helpers and hooks they share. */
function sharedFiles(root: string, folder: string): string[] {
  const { aliases = {} } = readJson(path.join(root, "components.json")) as { aliases?: Record<string, string> };
  const dirs = [aliases.lib, aliases.hooks]
    .map((a) => a && resolveDraftImport(root, a, root))
    .map((d) => d && path.relative(root, d).split(path.sep).join("/"));
  return [...new Set([folder, ...dirs])].flatMap((dir) => {
    if (!dir || dir.startsWith("..") || !existsSync(path.join(root, dir)) || !statSync(path.join(root, dir)).isDirectory()) return [];
    return readdirSync(path.join(root, dir))
      .filter((f) => /\.[jt]sx?$/.test(f))
      .map((f) => `${dir}/${f}`);
  });
}

/** The stylesheet shadcn/ui's tool adds colors to. */
function sheetsOf(root: string): string[] {
  const css = tailwindCss(root);
  return css ? [path.join(root, css)] : [];
}

/** A library by its package name, as a {@link DesignLibrary} that only installs. */
async function named(root: string, input: string): Promise<DesignLibrary> {
  const asked = parsePackageInput(input);
  if (!asked) throw new LibraryAddError("Inspa can't add that library.");
  const found = await findPackage(root, input).catch((e: Error) => {
    throw new LibraryAddError(e.message);
  });
  if (found.blocked) throw new LibraryAddError(found.blocked);
  return { id: found.name, name: found.name, packages: [asked.spec], marker: found.name, docs: "" };
}

/** Adds the library and makes it what new screens use. Throws {@link LibraryAddError} with nothing changed. */
export async function addLibrary(
  root: string,
  id: string,
  runner: Runner = runTool,
  /** `fresh`: a project Inspa is starting, with no pages of its own that the library's base styles could change. */
  opts: { fresh?: boolean } = {},
): Promise<{ name: string }> {
  const lib = libraryById(id) ?? (await named(root, id));
  const pm = detectPackageManager(root);
  const noScripts = runsNoScripts(root);
  const install = (packages: string[]) => runner({ pm, packages, cwd: root, ...(noScripts ? { noScripts } : {}) });
  const manifest = path.join(root, "package.json");
  // Every file this may write, as it is now (null: not there), to put back when a step fails.
  const before = new Map<string, Buffer | null>();
  const keep = (file: string) => void (before.has(file) || before.set(file, existsSync(file) ? readFileSync(file) : null));
  const write = (file: string, text: string) => {
    keep(file);
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, text);
  };
  keep(manifest);
  if (pm.lockfile) keep(pm.lockfile);
  const ok = (why: string | null) => {
    if (why) throw new LibraryAddError(`Couldn't add ${lib.name}. ${why} Nothing was changed.`);
  };
  try {
    if (lib.id === "shadcn") {
      const css = tailwindCss(root);
      if (!css) throw new LibraryAddError("shadcn/ui needs the stylesheet that loads Tailwind, and this project has none. Nothing was changed.");
      const src = existsSync(path.join(root, "src")) ? "src/" : "";
      // The project's own `@/` when it has one, else the aliases package.json gives (both are in shadcn/ui's guide).
      const at = resolveDraftImport(root, "@/components", root);
      const alias = at && path.resolve(at) === path.resolve(root, `${src}components`) ? "@/" : "#";
      ok(await install(SHADCN_PACKAGES));
      if (alias === "#") {
        const pkg = readJson(manifest);
        const imports = { "#components/*": `./${src}components/*.tsx`, "#lib/*": `./${src}lib/*.ts`, "#hooks/*": `./${src}hooks/*.ts` };
        write(manifest, `${JSON.stringify({ ...pkg, imports: { ...imports, ...(pkg.imports as object | undefined) } }, null, 2)}\n`);
      }
      const utils = path.join(root, `${src}lib/utils.ts`);
      if (!existsSync(utils)) write(utils, 'export { cn } from "cn";\n');
      const sheet = path.join(root, css);
      const styled = withShadcnStyles(readFileSync(sheet, "utf8"));
      write(sheet, opts.fresh ? withShadcnLines(styled) : styled);
      const names = { components: "components", utils: "lib/utils", ui: "components/ui", lib: "lib", hooks: "hooks" };
      const config = {
        $schema: "https://ui.shadcn.com/schema.json",
        style: "base-nova",
        rsc: false,
        tsx: true,
        tailwind: { config: "", css, baseColor: "neutral", cssVariables: true, prefix: "" },
        aliases: Object.fromEntries(Object.entries(names).map(([k, v]) => [k, `${alias}${v}`])),
        iconLibrary: "lucide",
      };
      write(path.join(root, "components.json"), `${JSON.stringify(config, null, 2)}\n`);
      const ui = path.join(root, `${src}components/ui`);
      const parts = SHADCN_PARTS.filter((p) => !existsSync(path.join(ui, `${p}.tsx`)));
      for (const p of parts) keep(path.join(ui, `${p}.tsx`));
      const bin = path.join(root, "node_modules/.bin", process.platform === "win32" ? "shadcn.cmd" : "shadcn");
      if (parts.length) {
        // It installs what the parts need by itself.
        const tool = noScripts ? await ensurePackageManager(pm.name, { project: pm }) : null;
        const env = tool ? { env: noScriptsEnv(pm, tool.ok ? tool.version : null) } : {};
        ok(await runner({ bin, args: ["add", ...parts, "--yes"], cwd: root, ...env }));
      }
    } else {
      const react = reactIs(root, lib);
      if (react) {
        const pkg = readJson(manifest);
        // npm and Bun read `overrides`; pnpm and Yarn read `resolutions`.
        const field = pm.name === "npm" || pm.name === "bun" ? "overrides" : "resolutions";
        write(manifest, `${JSON.stringify({ ...pkg, [field]: { ...(pkg[field] as object | undefined), "react-is": react } }, null, 2)}\n`);
      }
      ok(await install([...lib.packages]));
    }
    const settings = readLibrarySettings(root);
    const byName = !libraryById(lib.id);
    if (byName) {
      const peers = missingPeers(root, lib.id);
      if (peers.length) ok(await install(peers));
      if (!hasComponents(root, lib.id)) throw new LibraryAddError(`${lib.name} isn't a React library: it has no components. Nothing was changed.`);
    }
    writeLibrarySettings(root, { ...settings, ...(byName ? { added: [...new Set([...(settings.added ?? []), lib.id])] } : {}), newScreens: lib.id });
    restartBundler(root);
    return { name: lib.name };
  } catch (e) {
    for (const [file, was] of before) {
      if (was) writeFileSync(file, was);
      else rmSync(file, { force: true });
    }
    throw e;
  }
}
