/**
 * The engine: how an agent works on this app. It says when a change is looked at again and what it must hold to, and it
 * can be swapped without touching the app. Three come with Inspa; a project's own are folders of plain text in its design
 * workspace (`design-workspace.ts`), which go with it through Git:
 *
 * ```
 * inspa/engine/          the project's own, and inspa/engines/<id>/ for more
 *   engine.json          { name?, review, off }: when a change is reviewed, and which parts are off
 *   DESIGN.md            the design rules (a DESIGN.md at the project's root is read when this one is missing)
 *   checks/*.md          what a page must hold to, in plain words, one file each
 *   skills/<name>/       SKILL.md folders, listed with the project's other skills (`@inspa/agents`, skills.ts)
 *   memory.md            what the team said yes to
 * ```
 *
 * Which one is in use is each person's own choice (`.inspa/engine.json`, never committed), as the agent and model are.
 * Design rules and memory are about the app, so an engine without its own uses those in `inspa/engine/`.
 *
 * Checks are words for the reviewing agent (`edit/review.ts`), never code: a folder that arrives through Git runs
 * nothing. Undo, the landing check, locks and ask first are not parts: no engine can turn them off.
 *
 * A file that can't be used is left out and named in `problems`.
 */
import { lstatSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { ENGINE_CHOICE_FILE, listSkills, usedEngine } from "@inspa/agents";
import { projectOf } from "./context-files.js";
import { DESIGN_DIR, ensureDesignWorkspace } from "./design-workspace.js";
import { ensureScratchDir } from "./scratch.js";

/** The project's own engine, root-relative. */
export const ENGINE_DIR = `${DESIGN_DIR}/engine`;
/** Where the project's other engines are, each in its own folder. */
export const ENGINES_DIR = `${DESIGN_DIR}/engines`;
/** The id of the one in `inspa/engine/`. */
export const PROJECT_ENGINE = "project";
/** Parts that can be turned off in engine.json. */
export const ENGINE_PARTS = ["design", "checks", "memory"] as const;
export type EnginePart = (typeof ENGINE_PARTS)[number];

/**
 * When an agent's change is compared with what was asked before it lands: `pages` (a new page, a screen, or a request
 * with nothing selected), `always`, or `off`.
 */
export const REVIEW_MODES = ["pages", "always", "off"] as const;
export type ReviewMode = (typeof REVIEW_MODES)[number];

export const MAX_DESIGN_CHARS = 8000;
export const MAX_MEMORY_CHARS = 3000;
export const MAX_CHECKS = 12;
export const MAX_CHECK_CHARS = 600;
const MAX_NAME = 40;
const ENGINE_ID = /^[a-z0-9][a-z0-9-]{0,59}$/;

/** A text part: where it was read from, and what it says. */
export interface EngineText {
  /** Root-relative. */
  file: string;
  text: string;
  /** It was longer than an agent is given. */
  truncated: boolean;
}

export interface EngineCheck extends EngineText {
  /** Its heading, or its file's name. */
  name: string;
}

/** An engine that can be used. */
export interface EngineInfo {
  id: string;
  name: string;
  /** What it does, in one line. */
  line: string;
  /** Its folder, root-relative; the ones that come with Inspa have none. */
  dir?: string;
}

export interface Engine {
  id: string;
  name: string;
  review: ReviewMode;
  off: EnginePart[];
  design?: EngineText;
  memory?: EngineText;
  checks: EngineCheck[];
  /** What in the folder could not be used, in plain words. */
  problems: string[];
}

/** A regular file's text, without a byte-order mark; undefined when it is missing, empty, or a link to somewhere else. */
function readText(root: string, file: string, max: number): EngineText | undefined {
  try {
    const abs = path.join(root, file);
    if (!lstatSync(abs).isFile()) return undefined;
    const full = readFileSync(abs, "utf8")
      .replace(/^\uFEFF/, "")
      .trim();
    if (!full) return undefined;
    const truncated = full.length > max;
    return { file, text: truncated ? full.slice(0, max).trimEnd() : full, truncated };
  } catch {
    return undefined;
  }
}

/** The DESIGN.md format's front matter names colors, type or parts. Without it, a DESIGN.md at the root may be about anything. */
const DESIGN_FRONT = /^---\r?\n[\s\S]*?^(?:colors|typography|spacing|rounded|components)\s*:[\s\S]*?^---\s*$/m;

function readDesign(root: string, dir: string): EngineText | undefined {
  const own = readText(root, `${dir}/DESIGN.md`, MAX_DESIGN_CHARS) ?? readText(root, `${ENGINE_DIR}/DESIGN.md`, MAX_DESIGN_CHARS);
  if (own) return own;
  const shared = readText(root, "DESIGN.md", MAX_DESIGN_CHARS);
  return shared && DESIGN_FRONT.test(shared.text) ? shared : undefined;
}

function readChecks(root: string, dir: string, problems: string[]): EngineCheck[] {
  let names: string[];
  try {
    names = readdirSync(path.join(root, dir, "checks"))
      .filter((n) => n.toLowerCase().endsWith(".md") && n.toLowerCase() !== "readme.md")
      .sort();
  } catch {
    return [];
  }
  const checks = names.flatMap((n): EngineCheck[] => {
    const read = readText(root, `${dir}/checks/${n}`, MAX_CHECK_CHARS);
    if (!read) return [];
    if (read.truncated) problems.push(`${read.file} is longer than ${MAX_CHECK_CHARS} characters, so only its start is used.`);
    const heading = /^#+[ \t]+(.+)$/m.exec(read.text);
    const text = (heading ? read.text.replace(heading[0], "") : read.text).replace(/\s+/g, " ").trim();
    const name = heading?.[1]?.trim() ?? n.slice(0, -3).replace(/[-_]+/g, " ");
    return [{ ...read, name, text: text || name }];
  });
  if (checks.length > MAX_CHECKS) problems.push(`There are ${checks.length} checks; only the first ${MAX_CHECKS} are used.`);
  return checks.slice(0, MAX_CHECKS);
}

function readSettings(root: string, dir: string, problems: string[]): Pick<Engine, "review" | "off"> & { name?: string } {
  const file = `${dir}/engine.json`;
  const out: Pick<Engine, "review" | "off"> & { name?: string } = { review: "pages", off: [] };
  let source: string;
  try {
    source = readFileSync(path.join(root, file), "utf8");
  } catch {
    return out;
  }
  let raw: unknown;
  try {
    raw = JSON.parse(source.replace(/^\uFEFF/, ""));
  } catch {
    raw = undefined;
  }
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    problems.push(`${file} isn't valid JSON, so Inspa's defaults are used.`);
    return out;
  }
  const { name, review, off } = raw as { name?: unknown; review?: unknown; off?: unknown };
  if (typeof name === "string" && name.trim()) out.name = name.trim().slice(0, MAX_NAME);
  if ((REVIEW_MODES as readonly unknown[]).includes(review)) out.review = review as ReviewMode;
  else if (review !== undefined) problems.push(`"review" in ${file} must be ${REVIEW_MODES.map((m) => `"${m}"`).join(", ")}.`);
  const isPart = (p: unknown): p is EnginePart => (ENGINE_PARTS as readonly unknown[]).includes(p);
  if (Array.isArray(off)) out.off = ENGINE_PARTS.filter((p) => off.includes(p));
  if (off !== undefined && (!Array.isArray(off) || !off.every(isPart)))
    problems.push(`"off" in ${file} is a list of parts to turn off: ${ENGINE_PARTS.map((p) => `"${p}"`).join(", ")}.`);
  return out;
}

const check = (name: string, text: string): EngineCheck => ({ name, text, file: "", truncated: false });
const CONTROLS = check(
  "Controls work",
  "Every button, link and field that was added does something when it's used. One that can't work yet says so on the page.",
);
const EMPTY = check(
  "Empty and long content",
  "A list or table that was added still looks right with no items, and with names twice as long as the sample ones.",
);
const FITS = check("Fits in", "What was added is made of the parts this app already has, and looks like it was always there.");

/** The engines that come with Inspa. The first is used when nothing else is chosen. */
const BUILT_IN: ReadonlyArray<EngineInfo & Pick<Engine, "review" | "checks">> = [
  { id: "standard", name: "Standard", line: "Looks again at new pages and bigger changes", review: "pages", checks: [] },
  { id: "careful", name: "Careful", line: "Looks again at every change, with stricter checks. Slower", review: "always", checks: [CONTROLS, EMPTY, FITS] },
  { id: "quick", name: "Quick", line: "Shows you the first try, without a second look", review: "off", checks: [] },
];

const isDir = (abs: string) => {
  try {
    return lstatSync(abs).isDirectory();
  } catch {
    return false;
  }
};

/** An engine's folder by its id; undefined when the project has none by that id. An id is a folder's name, never a path. */
function folderOf(root: string, id: string): string | undefined {
  const dir = id === PROJECT_ENGINE ? ENGINE_DIR : ENGINE_ID.test(id) ? `${ENGINES_DIR}/${id}` : undefined;
  return dir && isDir(path.join(root, dir)) ? dir : undefined;
}

const nameOf = (id: string) => (id === PROJECT_ENGINE ? "This project's own" : id[0]!.toUpperCase() + id.slice(1).replace(/-/g, " "));

/** The engines there are: the project's own first, then the ones that come with Inspa. */
export function listEngines(folder: string): EngineInfo[] {
  const root = projectOf(folder);
  let more: string[] = [];
  try {
    more = readdirSync(path.join(root, ENGINES_DIR)).sort();
  } catch {
    // none
  }
  const own = [PROJECT_ENGINE, ...more].flatMap((id): EngineInfo[] => {
    const dir = folderOf(root, id);
    if (!dir) return [];
    const { name, review } = readSettings(root, dir, []);
    const checks = readChecks(root, dir, []).length;
    const again = { pages: "Looks again at new pages and bigger changes", always: "Looks again at every change", off: "No second look" }[review];
    const held = checks && review !== "off" ? `, with ${checks} ${checks === 1 ? "check" : "checks"}` : "";
    return [{ id, name: name ?? nameOf(id), line: again + held, dir }];
  });
  return [...own, ...BUILT_IN.map(({ id, name, line }) => ({ id, name, line }))];
}

/**
 * The engine in use, as it is now. Parts that are off are left out. Everything is read from the project itself, also for
 * a design (a worktree under `.inspa/`): a change to an engine counts at once in every design, before it is committed.
 * A design whose project has no engine reads the one it has.
 */
export function readEngine(folder: string): Engine {
  const project = projectOf(folder);
  const chosen = usedEngine(project);
  const root = project !== folder && !chosen && !isDir(path.join(project, ENGINE_DIR)) && isDir(path.join(folder, ENGINE_DIR)) ? folder : project;
  const problems: string[] = [];
  const builtIn = BUILT_IN.find((b) => b.id === chosen);
  const wanted = builtIn ? undefined : folderOf(root, chosen ?? PROJECT_ENGINE);
  if (chosen && !builtIn && !wanted) problems.push(`The engine "${chosen}" isn't in this project any more, so the usual one is used.`);
  const dir = wanted ?? (builtIn ? undefined : folderOf(root, PROJECT_ENGINE));
  const base = dir ? readSettings(root, dir, problems) : { ...(builtIn ?? BUILT_IN[0]!), off: [] };
  const id = dir ? (dir === ENGINE_DIR ? PROJECT_ENGINE : path.posix.basename(dir)) : (builtIn ?? BUILT_IN[0]!).id;
  const on = (p: EnginePart) => !base.off.includes(p);
  const design = on("design") ? readDesign(root, dir ?? ENGINE_DIR) : undefined;
  const memory = on("memory") ? (readMemory(root, dir ?? ENGINE_DIR) ?? readMemory(root, ENGINE_DIR)) : undefined;
  for (const t of [design, memory]) if (t?.truncated) problems.push(`${t.file} is longer than ${t.text.length} characters, so only its start is used.`);
  return {
    id,
    name: base.name ?? nameOf(id),
    review: base.review,
    off: base.off,
    ...(design ? { design } : {}),
    ...(memory ? { memory } : {}),
    checks: !on("checks") ? [] : dir ? readChecks(root, dir, problems) : [...(builtIn?.checks ?? [])],
    problems,
  };
}

const readMemory = (root: string, dir: string) => readText(root, `${dir}/memory.md`, MAX_MEMORY_CHARS);

/** An engine that can't be used or made, in plain words. */
export class EngineError extends Error {}

/** Uses another engine from the next request on, for this person only. */
export async function chooseEngine(folder: string, id: string): Promise<void> {
  const root = projectOf(folder);
  if (!listEngines(root).some((e) => e.id === id)) throw new EngineError(`There is no engine called "${id}" in this project.`);
  await ensureScratchDir(root);
  writeFileSync(path.join(root, ENGINE_CHOICE_FILE), `${JSON.stringify({ use: id }, null, 2)}\n`);
}

/**
 * A new engine of the project's own, called `name`, and used from now on. It starts as the one in use, so what worked so
 * far is kept: its checks are written out to be changed. Returns its id and its files, root-relative.
 */
export async function newEngine(folder: string, name: string): Promise<{ id: string; files: string[] }> {
  const root = projectOf(folder);
  const title = name.replace(/\s+/g, " ").trim().slice(0, MAX_NAME);
  const id = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  if (!ENGINE_ID.test(id)) throw new EngineError("Use at least one letter or number in the name.");
  if (id === PROJECT_ENGINE || listEngines(root).some((e) => e.id === id || e.name.toLowerCase() === title.toLowerCase()))
    throw new EngineError(`There is already an engine called "${title}".`);
  const from = readEngine(root);
  const dir = `${ENGINES_DIR}/${id}`;
  const files = writeNew(root, dir, {
    "README.md": README,
    "engine.json": `${JSON.stringify({ name: title, review: from.review, off: from.off }, null, 2)}\n`,
    ...checkFiles(from.checks.length ? from.checks : [CONTROLS, EMPTY]),
  });
  await chooseEngine(root, id);
  return { id, files };
}

/** What the design rules and the memory add to the house rules every agent is given (`rules.ts`); undefined with neither. */
export function engineRules(engine: Pick<Engine, "design" | "memory">): string | undefined {
  const part = (title: string, t: EngineText | undefined) => (t ? [`${title} (${t.file}${t.truncated ? ", its start" : ""}):\n${t.text}`] : []);
  const parts = [...part("The project's design rules", engine.design), ...part("What the team already said yes to", engine.memory)];
  return parts.length ? parts.join("\n\n") : undefined;
}

const README = `# An engine

How agents work on this app in Inspa. Everything here is plain text, and nothing in it runs as code.

- \`engine.json\`: \`review\` says when Inspa compares a change with what you asked for, before you see it: \`"pages"\`
  (new pages and bigger changes), \`"always"\` or \`"off"\`. \`off\` turns parts off: \`["design", "checks", "memory"]\`.
- \`DESIGN.md\`: your design rules. Every agent reads them.
- \`checks/\`: one file for each thing a page must hold to, in your own words.
- \`skills/\`: one folder with a \`SKILL.md\` for each skill.
- \`memory.md\`: what you already decided, so you don't have to say it again.

Undo, locks and asking you first always stay on.
`;

/** The checks as files. Their names are the project's, so they are made safe to write. */
function checkFiles(checks: readonly EngineCheck[]): Record<string, string> {
  return Object.fromEntries(
    checks.map((c, i) => {
      const slug = c.name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "")
        .slice(0, 60);
      return [`checks/${slug || `check-${i + 1}`}.md`, `# ${c.name}\n\n${c.text}\n`];
    }),
  );
}

/** Writes `files` under `dir`; a file that is already there is kept. Returns the new ones, root-relative. */
function writeNew(root: string, dir: string, files: Readonly<Record<string, string>>): string[] {
  ensureDesignWorkspace(root);
  const made: string[] = [];
  for (const [name, text] of Object.entries(files)) {
    const file = `${dir}/${name}`;
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    try {
      writeFileSync(path.join(root, file), text, { encoding: "utf8", flag: "wx" });
      made.push(file);
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e;
    }
  }
  return made;
}

/** Writes the project's own engine to start from. Returns the files that are new, root-relative. */
export function createEngine(folder: string): string[] {
  return writeNew(projectOf(folder), ENGINE_DIR, {
    "README.md": README,
    "engine.json": `${JSON.stringify({ review: "pages", off: [] }, null, 2)}\n`,
    ...checkFiles([CONTROLS, EMPTY]),
  });
}

/** The engine in a few plain lines, for `inspa engine`. */
export function describeEngine(root: string, engine: Engine = readEngine(root)): string[] {
  const off = (p: EnginePart) => engine.off.includes(p);
  const skills = listSkills(root);
  const names = (list: readonly string[]) => list.join(", ");
  return [
    `Engine        ${engine.name}`,
    `Review        ${{ pages: "new pages and bigger changes", always: "every change", off: "off" }[engine.review]}`,
    `Design rules  ${off("design") ? "off" : (engine.design?.file ?? "none")}`,
    `Checks        ${off("checks") ? "off" : names(engine.checks.map((c) => c.name)) || "none of your own"}`,
    `Skills        ${names(skills.map((s) => s.name)) || "none"}`,
    `Memory        ${off("memory") ? "off" : (engine.memory?.file ?? "nothing yet")}`,
    ...engine.problems.map((p) => `Problem       ${p}`),
  ];
}
