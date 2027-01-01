/**
 * Context: what the agent should know while it builds (call transcripts, references, briefs, links, earlier chats).
 * It is kept on this computer, beside the project's other Inspa files, which git ignores: `.inspa/context/<file>`, under
 * the main project folder. Every design's runs read all of it. Files a team committed in `inspa/context/` are the
 * project's too, and only read.
 *
 * An agent may only read inside the folder it works in, and a design, an option or an agent in the background each work
 * in a git worktree of their own. So {@link contextForRun} copies the context there first, under the same name, and
 * answers those paths.
 *
 * No agent can watch a video, so one is kept with a picture of its moments beside it ({@link STILLS}), made when it was
 * added. That is what a run gets in its place; a video without it, and a recording, are for the person alone.
 */
import { closeSync, existsSync, openSync, readSync } from "node:fs";
import { copyFile, mkdir, readdir, rename, rm, stat, utimes } from "node:fs/promises";
import path from "node:path";
import type { ContextFile } from "@inspa/agents";
import { DESIGN_DIR } from "./design-workspace.js";
import { ensureScratchDir, SCRATCH_DIR } from "./scratch.js";

/** Moved to `@inspa/agents` (#200) with the edit prompt, which builds on it. */
export { describeContextFiles } from "@inspa/agents";
export type { ContextFile, ContextKind } from "@inspa/agents";

/** Most files a run's prompt names. */
export const MAX_CONTEXT_IN_PROMPT = 30;
/** How much of a text the prompt quotes, so the agent can tell whether to read it. */
const START_CHARS = 160;

/** Context a team committed with the project. */
export const COMMITTED_CONTEXT = `${DESIGN_DIR}/context`;

export const projectContextDir = (project: string): string => path.join(path.resolve(project), SCRATCH_DIR, "context");

/** What the name of a video's stills adds to the video's own. Never listed as a piece of its own. */
export const STILLS = ".frames.jpg";
export const VIDEO_FILE = /\.(mp4|m4v|mov|webm)$/i;
export const AUDIO_FILE = /\.(mp3|m4a|wav|ogg|aac|flac)$/i;

const WORKTREES = `${path.sep}${SCRATCH_DIR}${path.sep}worktrees${path.sep}`;

/** The project a folder Inspa works in belongs to: a design's, an option's or an agent's is a worktree under the project's `.inspa/worktrees/`. */
export function projectOf(root: string): string {
  const abs = path.resolve(root);
  const at = abs.indexOf(WORKTREES);
  return at < 0 ? abs : abs.slice(0, at);
}

/**
 * The project's context folder, for any folder Inspa works in. Before 2026-12-29 a design could keep context of its own,
 * in `.inspa/sessions/<session>/context/`: that is moved here.
 */
export async function contextDir(root: string): Promise<string> {
  const project = projectOf(root);
  const dir = projectContextDir(project);
  const sessions = path.join(project, SCRATCH_DIR, "sessions");
  for (const session of await readdir(sessions).catch(() => [])) {
    const own = path.join(sessions, session, "context");
    for (const name of await contextNames(own)) {
      const suffix = contextSuffix(name);
      let to = name;
      for (let n = 2; existsSync(path.join(dir, to)); n++) to = `${name.slice(0, name.length - suffix.length)} ${n}${suffix}`;
      await mkdir(dir, { recursive: true });
      // Another run may be moving it too.
      await rename(path.join(own, name), path.join(dir, to)).catch(gone);
      await rename(path.join(own, name + STILLS), path.join(dir, to + STILLS)).catch(gone);
    }
  }
  return dir;
}

const gone = (e: NodeJS.ErrnoException) => {
  if (e.code !== "ENOENT") throw e;
};

/** The end of a name that says its kind. */
export const contextSuffix = (name: string): string => /(\.(link|chat|transcript)\.md|\.[a-z0-9]{1,10})$/i.exec(name)?.[0] ?? "";

/** The kind is read back from the name. */
export function contextKind(file: string): ContextFile["kind"] {
  if (file.endsWith(".link.md")) return "link";
  if (file.endsWith(".chat.md")) return "chat";
  if (/\.(transcript\.md|vtt|srt)$/i.test(file)) return "transcript";
  if (/\.(md|txt)$/i.test(file)) return "doc";
  if (/\.(png|jpe?g|webp|gif|avif)$/i.test(file)) return "picture";
  if (VIDEO_FILE.test(file)) return "video";
  if (AUDIO_FILE.test(file)) return "audio";
  return "file";
}

/** The first `max` bytes of a file as text; empty when it can't be read. */
export function readHead(file: string, max: number): string {
  let fd: number | undefined;
  try {
    fd = openSync(file, "r");
    const buf = Buffer.alloc(max);
    // A character cut by the bound decodes as U+FFFD at the very end.
    return buf
      .subarray(0, readSync(fd, buf, 0, max, 0))
      .toString("utf8")
      .replace(/\uFFFD+$/, "");
  } catch {
    return "";
  } finally {
    if (fd !== undefined) closeSync(fd);
  }
}

/** What a piece of context is called: a link's or a chat's own title, else its file's name. */
export function contextTitle(dir: string, name: string): string {
  const kind = contextKind(name);
  if (kind === "link" || kind === "chat") {
    const first = readHead(path.join(dir, name), 1024).split("\n", 1)[0]!;
    if (first.startsWith("# ")) return first.slice(2).trim();
  }
  return name.replace(/\.(link|chat|transcript)\.md$|\.[a-z0-9]{1,10}$/i, "") || name;
}

async function filesIn(dir: string): Promise<string[]> {
  const all = await readdir(dir, { withFileTypes: true }).catch(() => []);
  return all
    .filter((e) => e.isFile() && !e.name.startsWith(".") && !e.name.endsWith(".tmp"))
    .map((e) => e.name)
    .sort();
}

/** The names in a context folder, sorted. A missing folder has none. */
export async function contextNames(dir: string): Promise<string[]> {
  const names = await filesIn(dir);
  return names.filter((n) => !n.endsWith(STILLS) || !names.includes(n.slice(0, -STILLS.length)));
}

/** The files of a context folder an agent can read, each with the name of the piece it stands for. */
async function readable(dir: string): Promise<Array<{ file: string; name: string }>> {
  const files = await filesIn(dir);
  return (await contextNames(dir)).flatMap((name) => {
    const kind = contextKind(name);
    if (kind === "audio") return [];
    if (kind !== "video") return [{ file: name, name }];
    return files.includes(name + STILLS) ? [{ file: name + STILLS, name }] : [];
  });
}

/** Make `to` hold what `from` holds. A file that is the same already is left. */
async function mirror(from: string, names: readonly string[], to: string): Promise<void> {
  if (names.length) await mkdir(to, { recursive: true });
  for (const old of await filesIn(to)) if (!names.includes(old)) await rm(path.join(to, old), { force: true });
  for (const name of names) {
    const [now, was] = await Promise.all([stat(path.join(from, name)), stat(path.join(to, name)).catch(() => undefined)]);
    // Whole seconds: not every disk keeps more.
    if (was?.size === now.size && Math.floor(was.mtimeMs / 1000) === Math.floor(now.mtimeMs / 1000)) continue;
    await copyFile(path.join(from, name), path.join(to, name));
    await utimes(path.join(to, name), now.atime, now.mtime);
  }
}

/** The context a run in `root` may read, by its path there. */
export async function contextForRun(root: string): Promise<ContextFile[]> {
  const abs = path.resolve(root);
  const from = await contextDir(abs);
  const here = projectContextDir(abs);
  const saved = await readable(from);
  if (here !== from) {
    if (saved.length) await ensureScratchDir(abs);
    await mirror(
      from,
      saved.map((p) => p.file),
      here,
    );
    await rm(path.join(here, "this-design"), { recursive: true, force: true });
  }
  const committed = path.join(abs, COMMITTED_CONTEXT);
  const piece =
    (dir: string, at: string) =>
    ({ file: real, name }: (typeof saved)[number]) => {
      const kind = contextKind(name);
      const start =
        kind === "doc" || kind === "transcript"
          ? readHead(path.join(dir, name), START_CHARS * 4)
              .replace(/\s+/g, " ")
              .trim()
              .slice(0, START_CHARS)
          : "";
      return { path: `${at}/${real}`, kind, title: contextTitle(dir, name), ...(start ? { start } : {}) };
    };
  return [...saved.map(piece(here, `${SCRATCH_DIR}/context`)), ...(await readable(committed)).map(piece(committed, COMMITTED_CONTEXT))].slice(
    0,
    MAX_CONTEXT_IN_PROMPT,
  );
}
