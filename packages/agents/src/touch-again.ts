/**
 * The write the app's own dev server misses. Vite's watcher (chokidar) drops a `change` that comes within 50 ms of the
 * one before it for the same file, and the dropped one is the newer content: the page then keeps the older one until
 * the file changes again. Two writes land that close when an Undo follows the project's own token build or a formatter,
 * or when two edits follow each other. Inspa's Vite plugin looks again by itself (vite-plugin `trailing-change.ts`),
 * but most apps are opened without it, and then only the file can tell the dev server.
 *
 * So a write over a file that had just changed is followed by a touch (a new modification time, the same content) once
 * the watcher listens again.
 */
import type { Stats } from "node:fs";
import { stat, utimes } from "node:fs/promises";

/** A file that changed less than this before our write may still be in the watcher's 50 ms: more, for a busy machine. */
export const JUST_CHANGED_MS = 150;
/** Past the watcher's 50 ms, counted from our write. */
export const TOUCH_AGAIN_MS = 100;

type Stamp = Pick<Stats, "ino" | "mtimeMs">;

/** Call it right after a write, with the file's stats from before it and from after it. */
export function touchAgainIfJustChanged(file: string, before: Stamp | undefined, after: Stamp | undefined): void {
  if (!before || !after || after.mtimeMs - before.mtimeMs >= JUST_CHANGED_MS) return;
  const timer = setTimeout(() => void touch(file, after).catch(() => undefined), TOUCH_AGAIN_MS);
  timer.unref();
}

/** Only the file as we left it: one that was written since is somebody else's, or a later write of ours with its own touch. */
async function touch(file: string, ours: Stamp): Promise<void> {
  const now = await stat(file);
  if (now.ino !== ours.ino || now.mtimeMs !== ours.mtimeMs) return;
  await utimes(file, now.atime, new Date());
}
